-- =====================================================================
-- SaraDev Business Manager — 006 Separate packing cost: online vs offline
--   packing_cost_per_piece          = ONLINE packing (Meesho / Flipkart)
--   offline_packing_cost_per_piece  = OFFLINE packing (shop / direct sale)
-- Unit cost, estimated profit and each sale's cost use the packing for
-- that channel. Old sales keep their saved cost (nothing is rewritten).
-- Safe to run once on an existing install. Touches only the saradev schema.
-- =====================================================================

alter table saradev.products
  add column if not exists offline_packing_cost_per_piece numeric(12,2) not null default 0
  check (offline_packing_cost_per_piece >= 0);

grant update (offline_packing_cost_per_piece) on saradev.products to authenticated;

-- ---------------------------------------------------------------------
-- create_product: also accepts offline_packing_cost_per_piece
-- ---------------------------------------------------------------------
create or replace function saradev.create_product(
  p_product     jsonb,
  p_initial_qty int  default 0,
  p_purchase_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
declare
  v_id   uuid;
  v_sku  text;
  v_set  saradev.business_settings;
  v_qty  int := coalesce(p_initial_qty, 0);
  v_pp   numeric := coalesce(saradev._jnum(p_product, 'purchase_price'), 0);
  v_nlc  numeric := saradev._jnum(p_product, 'nlc_per_piece');
begin
  perform saradev._require_member();

  if saradev._jtext(p_product, 'name') is null then
    raise exception 'Product name is required';
  end if;
  if v_qty < 0 then
    raise exception 'Quantity cannot be negative';
  end if;
  if p_purchase_id is not null then
    if v_qty = 0 then
      raise exception 'Enter the quantity received to link this product to a purchase';
    end if;
    perform 1 from saradev.purchases where id = p_purchase_id and status = 'active' for update;
    if not found then
      raise exception 'Purchase not found or already reversed';
    end if;
  end if;

  select * into v_set from saradev.business_settings where id = 1;
  v_sku := coalesce(saradev._jtext(p_product, 'sku'),
                    'SDE-' || lpad(nextval('saradev.product_sku_seq')::text, 5, '0'));

  insert into saradev.products (
    sku, name, category_id, supplier_id, description, color, size, hsn_code, gst_rate_pct, purchase_date,
    purchase_price, nlc_per_piece, initial_qty, additional_purchase_expenses,
    packing_cost_per_piece, offline_packing_cost_per_piece,
    mrp, offline_price, meesho_price, flipkart_price, target_margin_pct,
    meesho_expense_per_unit, flipkart_expense_per_unit, offline_expense_per_unit,
    min_stock_alert, purchased_qty
  ) values (
    v_sku,
    saradev._jtext(p_product, 'name'),
    saradev._jtext(p_product, 'category_id')::uuid,
    saradev._jtext(p_product, 'supplier_id')::uuid,
    saradev._jtext(p_product, 'description'),
    saradev._jtext(p_product, 'color'),
    saradev._jtext(p_product, 'size'),
    saradev._jtext(p_product, 'hsn_code'),
    saradev._jnum(p_product, 'gst_rate_pct'),
    coalesce(saradev._jtext(p_product, 'purchase_date')::date, current_date),
    v_pp,
    v_nlc,
    v_qty,
    coalesce(saradev._jnum(p_product, 'additional_purchase_expenses'), 0),
    coalesce(saradev._jnum(p_product, 'packing_cost_per_piece'), 0),
    coalesce(saradev._jnum(p_product, 'offline_packing_cost_per_piece'), 0),
    saradev._jnum(p_product, 'mrp'),
    saradev._jnum(p_product, 'offline_price'),
    saradev._jnum(p_product, 'meesho_price'),
    saradev._jnum(p_product, 'flipkart_price'),
    saradev._jnum(p_product, 'target_margin_pct'),
    coalesce(saradev._jnum(p_product, 'meesho_expense_per_unit'),   v_set.default_meesho_expense),
    coalesce(saradev._jnum(p_product, 'flipkart_expense_per_unit'), v_set.default_flipkart_expense),
    coalesce(saradev._jnum(p_product, 'offline_expense_per_unit'),  v_set.default_offline_expense),
    coalesce(saradev._jint(p_product, 'min_stock_alert'),           v_set.default_min_stock_alert),
    v_qty
  )
  returning id into v_id;

  if v_qty > 0 then
    if p_purchase_id is not null then
      insert into saradev.purchase_items (purchase_id, product_id, quantity, purchase_rate, nlc_per_piece)
      values (p_purchase_id, v_id, v_qty, v_pp, v_nlc);
      insert into saradev.stock_movements (product_id, movement_type, quantity, reference_type, reference_id, note)
      values (v_id, 'purchase', v_qty, 'purchase', p_purchase_id, 'Received with new product');
    else
      insert into saradev.stock_movements (product_id, movement_type, quantity, reference_type, reference_id, note)
      values (v_id, 'opening', v_qty, 'product', v_id, 'Opening stock when product was added');
    end if;
  end if;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- create_sale: cost snapshot uses the packing for the sale's channel
-- ---------------------------------------------------------------------
create or replace function saradev.create_sale(
  p_header          jsonb,
  p_items           jsonb,
  p_override        boolean default false,
  p_override_reason text    default null
)
returns uuid
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
declare
  v_id      uuid;
  v_status  text := coalesce(saradev._jtext(p_header, 'order_status'), 'pending');
  v_channel text := saradev._jtext(p_header, 'channel');
  v_item    jsonb;
  v_prod    saradev.products;
  v_cost    numeric;
  v_pack    numeric;
  r         record;
begin
  perform saradev._require_member();

  if coalesce(p_override, false) then
    if not saradev.is_owner() then
      raise exception 'Only the owner can sell more than the available stock' using errcode = '42501';
    end if;
    if coalesce(trim(p_override_reason), '') = '' then
      raise exception 'Please give a reason for the stock override';
    end if;
  end if;

  if v_status not in ('pending', 'shipped', 'delivered') then
    raise exception 'A new sale must be pending, shipped or delivered. Record it first, then mark it cancelled/returned.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one product to the sale';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if saradev._jtext(v_item, 'product_id') is null then raise exception 'Each item needs a product'; end if;
    if coalesce(saradev._jint(v_item, 'quantity'), 0) <= 0 then raise exception 'Quantity must be more than 0'; end if;
    if coalesce(saradev._jnum(v_item, 'unit_price'), -1) < 0 then raise exception 'Enter a valid selling price'; end if;
  end loop;

  for r in
    select (e ->> 'product_id')::uuid as product_id, sum((e ->> 'quantity')::int)::int as qty
    from jsonb_array_elements(p_items) e
    group by 1 order by 1
  loop
    select * into v_prod from saradev.products where id = r.product_id for update;
    if not found then raise exception 'Product not found'; end if;
    if v_prod.is_archived then raise exception '% is archived and cannot be sold', v_prod.name; end if;
    if v_prod.nlc_per_piece is null then
      raise exception 'Enter the NLC for % (%) before recording a sale, so profit can be calculated',
        v_prod.name, v_prod.sku;
    end if;
    if not coalesce(p_override, false) and v_prod.available_qty < r.qty then
      raise exception 'Not enough stock for %: available %, requested %', v_prod.name, v_prod.available_qty, r.qty;
    end if;
  end loop;

  insert into saradev.sales (
    order_date, order_id, channel, customer_name, discount, shipping_expense, marketplace_charges,
    other_expenses, payment_status, order_status, stock_override, override_reason, notes
  ) values (
    coalesce(saradev._jtext(p_header, 'order_date')::date, current_date),
    saradev._jtext(p_header, 'order_id'),
    v_channel,
    saradev._jtext(p_header, 'customer_name'),
    coalesce(saradev._jnum(p_header, 'discount'), 0),
    coalesce(saradev._jnum(p_header, 'shipping_expense'), 0),
    coalesce(saradev._jnum(p_header, 'marketplace_charges'), 0),
    coalesce(saradev._jnum(p_header, 'other_expenses'), 0),
    coalesce(saradev._jtext(p_header, 'payment_status'), 'pending'),
    v_status,
    coalesce(p_override, false),
    case when coalesce(p_override, false) then p_override_reason end,
    saradev._jtext(p_header, 'notes')
  ) returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_prod from saradev.products where id = (v_item ->> 'product_id')::uuid;
    v_pack := case when v_channel = 'offline' then v_prod.offline_packing_cost_per_piece
                   else v_prod.packing_cost_per_piece end;
    v_cost := saradev.calc_unit_cost(v_prod.nlc_per_piece, v_prod.purchase_price,
                                     v_prod.additional_purchase_expenses, v_prod.initial_qty, v_pack);

    insert into saradev.sale_items (sale_id, product_id, quantity, unit_price, unit_cost_snapshot, nlc_snapshot, packing_snapshot)
    values (v_id, v_prod.id, saradev._jint(v_item, 'quantity'), saradev._jnum(v_item, 'unit_price'),
            v_cost, v_prod.nlc_per_piece, v_pack);
  end loop;

  for r in
    select product_id, sum(quantity)::int as qty from saradev.sale_items
    where sale_id = v_id group by product_id order by product_id
  loop
    update saradev.products set sold_qty = sold_qty + r.qty where id = r.product_id;
    insert into saradev.stock_movements (product_id, movement_type, quantity, reference_type, reference_id, note)
    values (r.product_id, 'sale', -r.qty, 'sale', v_id, null);
  end loop;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- v_products: online unit cost (Meesho/Flipkart) and offline unit cost
-- ---------------------------------------------------------------------
drop view if exists saradev.v_products;

create view saradev.v_products
with (security_invoker = true) as
with base as (
  select
    p.*,
    c.name as category_name,
    s.name as supplier_name,
    saradev.calc_unit_cost(p.nlc_per_piece, p.purchase_price, p.additional_purchase_expenses,
                           p.initial_qty, p.packing_cost_per_piece) as unit_cost,
    saradev.calc_unit_cost(p.nlc_per_piece, p.purchase_price, p.additional_purchase_expenses,
                           p.initial_qty, p.offline_packing_cost_per_piece) as unit_cost_offline
  from saradev.products p
  left join saradev.categories c on c.id = p.category_id
  left join saradev.suppliers  s on s.id = p.supplier_id
), est as (
  select
    b.*,
    round(b.offline_price  - b.unit_cost_offline - b.offline_expense_per_unit, 2) as est_profit_offline,
    round(b.meesho_price   - b.unit_cost - b.meesho_expense_per_unit, 2)          as est_profit_meesho,
    round(b.flipkart_price - b.unit_cost - b.flipkart_expense_per_unit, 2)        as est_profit_flipkart
  from base b
)
select
  e.*,
  round(e.purchased_qty * e.purchase_price, 2)                  as total_purchase_cost,
  round(e.purchased_qty * e.nlc_per_piece, 2)                   as total_nlc,
  round(e.purchased_qty * e.packing_cost_per_piece, 2)          as total_packing_cost,
  round(e.purchased_qty * e.offline_packing_cost_per_piece, 2)  as total_offline_packing_cost,
  round(e.available_qty * e.unit_cost, 2)                       as stock_value_at_cost,
  round(e.est_profit_offline  / nullif(e.offline_price, 0)  * 100, 1) as margin_offline_pct,
  round(e.est_profit_meesho   / nullif(e.meesho_price, 0)   * 100, 1) as margin_meesho_pct,
  round(e.est_profit_flipkart / nullif(e.flipkart_price, 0) * 100, 1) as margin_flipkart_pct,
  case when e.meesho_price is not null then 'meesho'
       when e.offline_price is not null then 'offline'
       when e.flipkart_price is not null then 'flipkart' end as primary_channel,
  coalesce(e.meesho_price, e.offline_price, e.flipkart_price) as primary_price,
  coalesce(e.est_profit_meesho, e.est_profit_offline, e.est_profit_flipkart) as est_profit_per_piece,
  round(coalesce(e.est_profit_meesho, e.est_profit_offline, e.est_profit_flipkart)
        / nullif(coalesce(e.meesho_price, e.offline_price, e.flipkart_price), 0) * 100, 1) as est_margin_pct,
  round(coalesce(e.est_profit_meesho, e.est_profit_offline, e.est_profit_flipkart)
        * greatest(e.available_qty, 0), 2) as est_total_profit,
  case when e.available_qty <= 0 then 'out'
       when e.available_qty <= e.min_stock_alert then 'low'
       else 'ok' end as stock_status
from est e;

revoke all on saradev.v_products from public, anon, authenticated;
grant select on saradev.v_products to authenticated;

-- ask the API to pick up the new column
notify pgrst, 'reload schema';
