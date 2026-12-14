-- =====================================================================
-- SaraDev Business Manager — 003 Stock & money functions
-- Every operation that changes stock runs inside ONE database
-- transaction (a Postgres function), locks the product rows it touches,
-- and writes a stock_movements ledger row. If any check fails, nothing
-- is saved.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Unit cost from YOUR manually entered NLC.
-- Adds only what the NLC does NOT already include (see business_settings).
-- Returns NULL when NLC has not been entered — the app never invents NLC.
-- ---------------------------------------------------------------------
create or replace function saradev.calc_unit_cost(
  p_nlc              numeric,
  p_purchase_price   numeric,
  p_additional_total numeric,
  p_initial_qty      int,
  p_packing          numeric
)
returns numeric
language sql
stable
set search_path = saradev, pg_temp
as $$
  select case
    when p_nlc is null then null
    else round(
      p_nlc
      + case when s.nlc_includes_purchase_price then 0 else coalesce(p_purchase_price, 0) end
      + case when s.nlc_includes_inward_charges then 0
             else case when coalesce(p_initial_qty, 0) > 0
                       then coalesce(p_additional_total, 0) / p_initial_qty else 0 end
        end
      + case when s.nlc_includes_packing then 0 else coalesce(p_packing, 0) end
    , 2)
  end
  from saradev.business_settings s
  where s.id = 1;
$$;

-- small json helpers (empty string -> NULL)
create or replace function saradev._jtext(p jsonb, k text)
returns text language sql immutable set search_path = saradev, pg_temp as
$$ select nullif(trim(p ->> k), '') $$;

create or replace function saradev._jnum(p jsonb, k text)
returns numeric language sql immutable set search_path = saradev, pg_temp as
$$ select nullif(trim(p ->> k), '')::numeric $$;

create or replace function saradev._jint(p jsonb, k text)
returns int language sql immutable set search_path = saradev, pg_temp as
$$ select nullif(trim(p ->> k), '')::int $$;

create or replace function saradev._require_member()
returns void language plpgsql stable security definer set search_path = saradev, pg_temp as
$$
begin
  if not saradev.is_member() then
    raise exception 'Not authorised. Ask the owner to approve your account.' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- create_product: add a product and (optionally) its first stock.
--   p_initial_qty  pieces received now
--   p_purchase_id  link the pieces to an existing purchase bill
--                  (otherwise recorded as 'opening' stock)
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
    purchase_price, nlc_per_piece, initial_qty, additional_purchase_expenses, packing_cost_per_piece,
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
-- add_purchase_items: add received products to an existing purchase bill
--   p_items: [{product_id, quantity, purchase_rate, nlc_per_piece}]
-- ---------------------------------------------------------------------
create or replace function saradev.add_purchase_items(p_purchase_id uuid, p_items jsonb)
returns int
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
declare
  v_item  jsonb;
  v_pid   uuid;
  v_qty   int;
  v_rate  numeric;
  v_count int := 0;
  v_prod  saradev.products;
begin
  perform saradev._require_member();

  perform 1 from saradev.purchases where id = p_purchase_id and status = 'active' for update;
  if not found then
    raise exception 'Purchase not found or already reversed';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Items must be a list';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid  := saradev._jtext(v_item, 'product_id')::uuid;
    v_qty  := saradev._jint(v_item, 'quantity');
    v_rate := coalesce(saradev._jnum(v_item, 'purchase_rate'), 0);

    if v_pid is null then raise exception 'Each item needs a product'; end if;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
    if v_rate < 0 then raise exception 'Purchase rate cannot be negative'; end if;

    select * into v_prod from saradev.products where id = v_pid for update;
    if not found then raise exception 'Product not found'; end if;
    if v_prod.is_archived then raise exception 'Product % is archived', v_prod.name; end if;

    insert into saradev.purchase_items (purchase_id, product_id, quantity, purchase_rate, nlc_per_piece)
    values (p_purchase_id, v_pid, v_qty, v_rate, saradev._jnum(v_item, 'nlc_per_piece'));

    update saradev.products set purchased_qty = purchased_qty + v_qty where id = v_pid;

    insert into saradev.stock_movements (product_id, movement_type, quantity, reference_type, reference_id, note)
    values (v_pid, 'purchase', v_qty, 'purchase', p_purchase_id, null);

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- ---------------------------------------------------------------------
-- create_purchase: purchase bill header + items in one transaction.
-- Items may be empty (create the bill first, add products later).
-- ---------------------------------------------------------------------
create or replace function saradev.create_purchase(p_header jsonb, p_items jsonb default '[]'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
declare
  v_id uuid;
begin
  perform saradev._require_member();

  insert into saradev.purchases (
    supplier_id, purchase_date, invoice_number, payment_status, amount_paid, additional_charges,
    expected_total_amount, expected_line_count, expected_total_qty, invoice_image_path, notes
  ) values (
    saradev._jtext(p_header, 'supplier_id')::uuid,
    coalesce(saradev._jtext(p_header, 'purchase_date')::date, current_date),
    saradev._jtext(p_header, 'invoice_number'),
    coalesce(saradev._jtext(p_header, 'payment_status'), 'unpaid'),
    coalesce(saradev._jnum(p_header, 'amount_paid'), 0),
    coalesce(saradev._jnum(p_header, 'additional_charges'), 0),
    saradev._jnum(p_header, 'expected_total_amount'),
    saradev._jint(p_header, 'expected_line_count'),
    saradev._jint(p_header, 'expected_total_qty'),
    saradev._jtext(p_header, 'invoice_image_path'),
    saradev._jtext(p_header, 'notes')
  ) returning id into v_id;

  if p_items is not null and jsonb_array_length(p_items) > 0 then
    perform saradev.add_purchase_items(v_id, p_items);
  end if;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- reverse_purchase (owner): undo a wrongly entered purchase.
-- Refuses if the stock from it has already been sold.
-- The bill stays in history with status 'reversed'.
-- ---------------------------------------------------------------------
create or replace function saradev.reverse_purchase(p_purchase_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
declare
  r      record;
  v_prod saradev.products;
begin
  if not saradev.is_owner() then
    raise exception 'Only the owner can reverse a purchase' using errcode = '42501';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Please give a reason for the reversal';
  end if;

  perform 1 from saradev.purchases where id = p_purchase_id and status = 'active' for update;
  if not found then
    raise exception 'Purchase not found or already reversed';
  end if;

  for r in
    select product_id, sum(quantity)::int as qty
    from saradev.purchase_items where purchase_id = p_purchase_id
    group by product_id order by product_id
  loop
    select * into v_prod from saradev.products where id = r.product_id for update;
    if v_prod.available_qty < r.qty then
      raise exception 'Cannot reverse: % has only % in stock but this purchase added % (some were sold or damaged)',
        v_prod.name, v_prod.available_qty, r.qty;
    end if;
    update saradev.products set purchased_qty = purchased_qty - r.qty where id = r.product_id;
    insert into saradev.stock_movements (product_id, movement_type, quantity, reference_type, reference_id, note)
    values (r.product_id, 'purchase_reversal', -r.qty, 'purchase', p_purchase_id, p_reason);
  end loop;

  update saradev.purchases
     set status = 'reversed', reversed_at = now(), reversal_reason = p_reason
   where id = p_purchase_id;
end;
$$;

-- ---------------------------------------------------------------------
-- create_sale: record an order, reduce stock, snapshot cost.
--   p_items: [{product_id, quantity, unit_price}]
--   p_override: owner only — allow selling more than available stock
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
  v_id     uuid;
  v_status text := coalesce(saradev._jtext(p_header, 'order_status'), 'pending');
  v_item   jsonb;
  v_prod   saradev.products;
  v_cost   numeric;
  r        record;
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

  -- validate items
  for v_item in select * from jsonb_array_elements(p_items) loop
    if saradev._jtext(v_item, 'product_id') is null then raise exception 'Each item needs a product'; end if;
    if coalesce(saradev._jint(v_item, 'quantity'), 0) <= 0 then raise exception 'Quantity must be more than 0'; end if;
    if coalesce(saradev._jnum(v_item, 'unit_price'), -1) < 0 then raise exception 'Enter a valid selling price'; end if;
  end loop;

  -- lock products in a fixed order and check stock for the TOTAL quantity per product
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
    saradev._jtext(p_header, 'channel'),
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
    v_cost := saradev.calc_unit_cost(v_prod.nlc_per_piece, v_prod.purchase_price,
                                    v_prod.additional_purchase_expenses, v_prod.initial_qty,
                                    v_prod.packing_cost_per_piece);

    insert into saradev.sale_items (sale_id, product_id, quantity, unit_price, unit_cost_snapshot, nlc_snapshot, packing_snapshot)
    values (v_id, v_prod.id, saradev._jint(v_item, 'quantity'), saradev._jnum(v_item, 'unit_price'),
            v_cost, v_prod.nlc_per_piece, v_prod.packing_cost_per_piece);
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
-- update_sale_status: move an order through pending -> shipped -> delivered,
-- or cancel / return / RTO it. Cancelling puts stock back (restock = true)
-- or into damaged stock (restock = false). A cancelled order can't be
-- re-opened — record a new sale instead (keeps history honest).
-- ---------------------------------------------------------------------
create or replace function saradev.update_sale_status(
  p_sale_id uuid,
  p_status  text,
  p_restock boolean default true,
  p_note    text    default null
)
returns void
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
declare
  v_sale saradev.sales;
  r      record;
begin
  perform saradev._require_member();

  if p_status not in ('pending', 'shipped', 'delivered', 'cancelled', 'returned', 'rto') then
    raise exception 'Invalid order status %', p_status;
  end if;

  select * into v_sale from saradev.sales where id = p_sale_id for update;
  if not found then raise exception 'Sale not found'; end if;
  if v_sale.order_status = p_status then return; end if;

  if v_sale.order_status in ('cancelled', 'returned', 'rto') then
    raise exception 'This order is already %. Record a new sale instead.', v_sale.order_status;
  end if;

  if p_status in ('cancelled', 'returned', 'rto') then
    for r in
      select product_id, sum(quantity)::int as qty from saradev.sale_items
      where sale_id = p_sale_id group by product_id order by product_id
    loop
      perform 1 from saradev.products where id = r.product_id for update;
      update saradev.products set sold_qty = sold_qty - r.qty where id = r.product_id;
      insert into saradev.stock_movements (product_id, movement_type, quantity, reference_type, reference_id, note)
      values (r.product_id, 'sale_reversal', r.qty, 'sale', p_sale_id, 'Order ' || p_status);

      if not coalesce(p_restock, true) then
        update saradev.products set damaged_qty = damaged_qty + r.qty where id = r.product_id;
        insert into saradev.stock_movements (product_id, movement_type, quantity, reference_type, reference_id, note)
        values (r.product_id, 'damage', -r.qty, 'sale', p_sale_id, 'Returned item not resaleable');
      end if;
    end loop;

    update saradev.sales
       set order_status = p_status, restocked = coalesce(p_restock, true), status_note = p_note
     where id = p_sale_id;
  else
    update saradev.sales set order_status = p_status, status_note = coalesce(p_note, status_note)
     where id = p_sale_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- record_damage: move pieces from available stock to damaged
-- ---------------------------------------------------------------------
create or replace function saradev.record_damage(p_product_id uuid, p_qty int, p_note text default null)
returns void
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
declare
  v_prod saradev.products;
begin
  perform saradev._require_member();
  if coalesce(p_qty, 0) <= 0 then raise exception 'Quantity must be more than 0'; end if;

  select * into v_prod from saradev.products where id = p_product_id for update;
  if not found then raise exception 'Product not found'; end if;
  if v_prod.available_qty < p_qty then
    raise exception 'Only % pieces of % are available', v_prod.available_qty, v_prod.name;
  end if;

  update saradev.products set damaged_qty = damaged_qty + p_qty where id = p_product_id;
  insert into saradev.stock_movements (product_id, movement_type, quantity, reference_type, reference_id, note)
  values (p_product_id, 'damage', -p_qty, 'product', p_product_id, p_note);
end;
$$;

-- ---------------------------------------------------------------------
-- adjust_stock (owner): correct a stock count after a physical check
-- ---------------------------------------------------------------------
create or replace function saradev.adjust_stock(p_product_id uuid, p_delta int, p_note text)
returns void
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
declare
  v_prod saradev.products;
begin
  if not saradev.is_owner() then
    raise exception 'Only the owner can adjust stock' using errcode = '42501';
  end if;
  if coalesce(p_delta, 0) = 0 then raise exception 'Adjustment cannot be 0'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Please give a reason for the adjustment'; end if;

  select * into v_prod from saradev.products where id = p_product_id for update;
  if not found then raise exception 'Product not found'; end if;
  if v_prod.available_qty + p_delta < 0 then
    raise exception 'Adjustment would make stock negative (available %)', v_prod.available_qty;
  end if;

  update saradev.products set adjusted_qty = adjusted_qty + p_delta where id = p_product_id;
  insert into saradev.stock_movements (product_id, movement_type, quantity, reference_type, reference_id, note)
  values (p_product_id, 'adjustment', p_delta, 'product', p_product_id, p_note);
end;
$$;

-- ---------------------------------------------------------------------
-- grants
-- ---------------------------------------------------------------------
revoke execute on function saradev.calc_unit_cost(numeric, numeric, numeric, int, numeric) from public, anon, authenticated;
revoke execute on function saradev._jtext(jsonb, text) from public, anon, authenticated;
revoke execute on function saradev._jnum(jsonb, text)  from public, anon, authenticated;
revoke execute on function saradev._jint(jsonb, text)  from public, anon, authenticated;
revoke execute on function saradev._require_member()   from public, anon, authenticated;
revoke execute on function saradev.create_product(jsonb, int, uuid) from public, anon, authenticated;
revoke execute on function saradev.add_purchase_items(uuid, jsonb) from public, anon, authenticated;
revoke execute on function saradev.create_purchase(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function saradev.reverse_purchase(uuid, text) from public, anon, authenticated;
revoke execute on function saradev.create_sale(jsonb, jsonb, boolean, text) from public, anon, authenticated;
revoke execute on function saradev.update_sale_status(uuid, text, boolean, text) from public, anon, authenticated;
revoke execute on function saradev.record_damage(uuid, int, text) from public, anon, authenticated;
revoke execute on function saradev.adjust_stock(uuid, int, text) from public, anon, authenticated;

grant execute on function saradev.calc_unit_cost(numeric, numeric, numeric, int, numeric) to authenticated;
grant execute on function saradev.create_product(jsonb, int, uuid) to authenticated;
grant execute on function saradev.add_purchase_items(uuid, jsonb) to authenticated;
grant execute on function saradev.create_purchase(jsonb, jsonb) to authenticated;
grant execute on function saradev.reverse_purchase(uuid, text) to authenticated;
grant execute on function saradev.create_sale(jsonb, jsonb, boolean, text) to authenticated;
grant execute on function saradev.update_sale_status(uuid, text, boolean, text) to authenticated;
grant execute on function saradev.record_damage(uuid, int, text) to authenticated;
grant execute on function saradev.adjust_stock(uuid, int, text) to authenticated;
