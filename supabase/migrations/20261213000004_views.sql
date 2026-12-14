-- =====================================================================
-- SaraDev Business Manager — 004 Reporting views
-- security_invoker = true -> each view obeys the RLS of the person
-- reading it (only approved members see data).
-- =====================================================================

-- ---------------------------------------------------------------------
-- v_products: product + all cost / profit calculations
-- ---------------------------------------------------------------------
create or replace view saradev.v_products
with (security_invoker = true) as
with base as (
  select
    p.*,
    c.name as category_name,
    s.name as supplier_name,
    saradev.calc_unit_cost(p.nlc_per_piece, p.purchase_price, p.additional_purchase_expenses,
                          p.initial_qty, p.packing_cost_per_piece) as unit_cost
  from saradev.products p
  left join saradev.categories c on c.id = p.category_id
  left join saradev.suppliers  s on s.id = p.supplier_id
)
select
  b.*,
  round(b.purchased_qty * b.purchase_price, 2)            as total_purchase_cost,
  round(b.purchased_qty * b.nlc_per_piece, 2)             as total_nlc,
  round(b.purchased_qty * b.packing_cost_per_piece, 2)    as total_packing_cost,
  round(b.available_qty * b.unit_cost, 2)                 as stock_value_at_cost,

  -- per channel: price - unit cost - your selling-expense estimate
  round(b.offline_price  - b.unit_cost - b.offline_expense_per_unit, 2)  as est_profit_offline,
  round(b.meesho_price   - b.unit_cost - b.meesho_expense_per_unit, 2)   as est_profit_meesho,
  round(b.flipkart_price - b.unit_cost - b.flipkart_expense_per_unit, 2) as est_profit_flipkart,
  round((b.offline_price  - b.unit_cost - b.offline_expense_per_unit)  / nullif(b.offline_price, 0)  * 100, 1) as margin_offline_pct,
  round((b.meesho_price   - b.unit_cost - b.meesho_expense_per_unit)   / nullif(b.meesho_price, 0)   * 100, 1) as margin_meesho_pct,
  round((b.flipkart_price - b.unit_cost - b.flipkart_expense_per_unit) / nullif(b.flipkart_price, 0) * 100, 1) as margin_flipkart_pct,

  -- "primary" price used for sorting/cards: Meesho first, then offline, then Flipkart
  case when b.meesho_price is not null then 'meesho'
       when b.offline_price is not null then 'offline'
       when b.flipkart_price is not null then 'flipkart' end as primary_channel,
  coalesce(b.meesho_price, b.offline_price, b.flipkart_price) as primary_price,
  round(coalesce(b.meesho_price   - b.unit_cost - b.meesho_expense_per_unit,
                 b.offline_price  - b.unit_cost - b.offline_expense_per_unit,
                 b.flipkart_price - b.unit_cost - b.flipkart_expense_per_unit), 2) as est_profit_per_piece,
  round(coalesce(b.meesho_price   - b.unit_cost - b.meesho_expense_per_unit,
                 b.offline_price  - b.unit_cost - b.offline_expense_per_unit,
                 b.flipkart_price - b.unit_cost - b.flipkart_expense_per_unit)
        / nullif(coalesce(b.meesho_price, b.offline_price, b.flipkart_price), 0) * 100, 1) as est_margin_pct,
  round(coalesce(b.meesho_price   - b.unit_cost - b.meesho_expense_per_unit,
                 b.offline_price  - b.unit_cost - b.offline_expense_per_unit,
                 b.flipkart_price - b.unit_cost - b.flipkart_expense_per_unit)
        * greatest(b.available_qty, 0), 2) as est_total_profit,

  case when b.available_qty <= 0 then 'out'
       when b.available_qty <= b.min_stock_alert then 'low'
       else 'ok' end as stock_status
from base b;

-- ---------------------------------------------------------------------
-- v_sales: one row per order with money worked out
--   cancelled / returned / RTO:
--     revenue = 0; cost of goods = 0 if restocked (goods came back),
--     otherwise the goods are a loss; selling expenses still count.
-- ---------------------------------------------------------------------
create or replace view saradev.v_sales
with (security_invoker = true) as
with items as (
  select sale_id,
         count(*)::int         as line_count,
         sum(quantity)::int    as total_qty,
         sum(line_revenue)     as gross_revenue,
         sum(line_cost)        as cost_of_goods
  from saradev.sale_items
  group by sale_id
), calc as (
  select
    s.*,
    coalesce(i.line_count, 0)       as line_count,
    coalesce(i.total_qty, 0)        as total_qty,
    coalesce(i.gross_revenue, 0)    as gross_revenue,
    coalesce(i.cost_of_goods, 0)    as cost_of_goods,
    (s.order_status in ('cancelled', 'returned', 'rto')) as is_void
  from saradev.sales s
  left join items i on i.sale_id = s.id
)
select
  c.*,
  case when c.is_void then 0 else c.gross_revenue - c.discount end                          as net_revenue,
  case when c.is_void and coalesce(c.restocked, true) then 0 else c.cost_of_goods end       as effective_cost,
  (case when c.is_void then 0 else c.gross_revenue - c.discount end)
    - (case when c.is_void and coalesce(c.restocked, true) then 0 else c.cost_of_goods end) as gross_profit,
  c.shipping_expense + c.marketplace_charges + c.other_expenses                              as selling_expenses,
  (case when c.is_void then 0 else c.gross_revenue - c.discount end)
    - (case when c.is_void and coalesce(c.restocked, true) then 0 else c.cost_of_goods end)
    - (c.shipping_expense + c.marketplace_charges + c.other_expenses)                        as net_profit,
  case when c.is_void then 'loss'
       when c.order_status = 'delivered' then 'realized'
       else 'expected' end                                                                    as profit_state
from calc c;

create or replace view saradev.v_sale_items
with (security_invoker = true) as
select
  si.*,
  p.name          as product_name,
  p.sku           as product_sku,
  p.category_id   as category_id,
  s.sale_no,
  s.order_date,
  s.order_id,
  s.channel,
  s.order_status,
  s.restocked,
  (s.order_status in ('cancelled', 'returned', 'rto')) as is_void
from saradev.sale_items si
join saradev.sales    s on s.id = si.sale_id
join saradev.products p on p.id = si.product_id;

-- ---------------------------------------------------------------------
-- purchases
-- ---------------------------------------------------------------------
create or replace view saradev.v_purchases
with (security_invoker = true) as
with items as (
  select purchase_id,
         count(*)::int      as line_count,
         sum(quantity)::int as total_qty,
         sum(line_total)    as items_total
  from saradev.purchase_items
  group by purchase_id
)
select
  pu.*,
  su.name                                                 as supplier_name,
  coalesce(i.line_count, 0)                               as line_count,
  coalesce(i.total_qty, 0)                                as total_qty,
  coalesce(i.items_total, 0)                              as items_total,
  coalesce(i.items_total, 0) + pu.additional_charges      as grand_total,
  coalesce(i.items_total, 0) + pu.additional_charges - pu.amount_paid as balance_due
from saradev.purchases pu
left join saradev.suppliers su on su.id = pu.supplier_id
left join items i on i.purchase_id = pu.id;

create or replace view saradev.v_purchase_items
with (security_invoker = true) as
select
  pi.*,
  p.name          as product_name,
  p.sku           as product_sku,
  pu.purchase_no,
  pu.purchase_date,
  pu.invoice_number,
  pu.status       as purchase_status,
  su.name         as supplier_name
from saradev.purchase_items pi
join saradev.purchases pu on pu.id = pi.purchase_id
join saradev.products  p  on p.id  = pi.product_id
left join saradev.suppliers su on su.id = pu.supplier_id;

create or replace view saradev.v_stock_movements
with (security_invoker = true) as
select sm.*, p.name as product_name, p.sku as product_sku
from saradev.stock_movements sm
join saradev.products p on p.id = sm.product_id;

create or replace view saradev.v_expenses
with (security_invoker = true) as
select e.*, p.name as product_name
from saradev.expenses e
left join saradev.products p on p.id = e.product_id;

revoke all on saradev.v_products, saradev.v_sales, saradev.v_sale_items, saradev.v_purchases,
              saradev.v_purchase_items, saradev.v_stock_movements, saradev.v_expenses
  from anon, authenticated;
grant select on saradev.v_products, saradev.v_sales, saradev.v_sale_items, saradev.v_purchases,
               saradev.v_purchase_items, saradev.v_stock_movements, saradev.v_expenses
  to authenticated;
