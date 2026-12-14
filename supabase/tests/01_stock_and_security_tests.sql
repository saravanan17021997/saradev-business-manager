-- TEST ONLY: end-to-end checks of stock, money and security rules.
-- Run on a scratch database after 00_supabase_stub.sql + all migrations.
\set ON_ERROR_STOP on
\pset footer off
\pset tuples_only on
\o /dev/null

create schema tests;
grant usage on schema tests to authenticated, anon;

create function tests.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FAIL: %', label; end if;
  raise notice 'PASS: %', label;
end $$;

create function tests.eq(actual numeric, expected numeric, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
  raise notice 'PASS: % = %', label, actual;
end $$;

create function tests.err(p_sql text, p_like text, label text) returns void language plpgsql as $$
declare v_failed boolean := false; v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    v_failed := true; v_msg := sqlerrm;
  end;
  if not v_failed then raise exception 'FAIL: % (expected an error, none raised)', label; end if;
  if v_msg not ilike p_like then raise exception 'FAIL: % (wrong error: %)', label, v_msg; end if;
  raise notice 'PASS: % -> "%"', label, v_msg;
end $$;

create function tests.login(p_id uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(p_id::text, ''), false) $$;

grant execute on all functions in schema tests to authenticated, anon;

-- ---------------------------------------------------------------- users
-- owner, girlfriend (staff later) and a random AI-chat-site sign-up
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@saradev.test'),
  ('00000000-0000-0000-0000-00000000000b', 'second@saradev.test'),
  ('00000000-0000-0000-0000-00000000000c', 'chatuser@gmail.test');

select tests.eq((select count(*) from saradev.members), 0, 'new logins never get SaraDev access automatically');

-- one-time owner setup (same SQL as supabase/setup_owner.sql)
insert into saradev.members (user_id, email, full_name, role)
select id, email, email, 'owner' from auth.users where lower(email) = lower('OWNER@saradev.test')
on conflict (user_id) do update set role = 'owner';
select tests.ok((select role from saradev.members where email = 'owner@saradev.test') = 'owner', 'setup_owner makes the owner');

-- other app untouched
select tests.ok(has_table_privilege('authenticated', 'public.chat_messages', 'INSERT'), 'other app tables keep their permissions');
select tests.ok(has_table_privilege('anon', 'public.profiles', 'SELECT'), 'other app profiles table untouched');

-- ------------------------------------------------- non-member locked out
set role authenticated;
select tests.login('00000000-0000-0000-0000-00000000000c');
select tests.err($$select saradev.create_product('{"name":"X"}'::jsonb, 1)$$, '%Not authorised%',
                 'chat-site user cannot create products');
select tests.eq((select count(*) from saradev.business_settings), 0, 'chat-site user sees no settings');
select tests.eq((select count(*) from saradev.members), 0, 'chat-site user cannot list members');
select tests.err($$select saradev.add_member('chatuser@gmail.test', 'owner')$$, '%Only the owner%',
                 'chat-site user cannot make themselves owner');
select tests.login('00000000-0000-0000-0000-00000000000b');
select tests.err($$select saradev.create_product('{"name":"X"}'::jsonb, 1)$$, '%Not authorised%',
                 'login without membership cannot create products');

-- ------------------------------------------------------- owner master data
select tests.login('00000000-0000-0000-0000-00000000000a');
insert into saradev.categories (id, name) values ('10000000-0000-0000-0000-000000000001', 'Artificial Jewellery');
insert into saradev.categories (id, name) values ('10000000-0000-0000-0000-000000000002', 'Kitchen Accessories');
select tests.err($$insert into saradev.categories (name) values ('  artificial jewellery ')$$, '%duplicate%',
                 'category names are unique (case-insensitive)');
insert into saradev.suppliers (id, name, city) values ('20000000-0000-0000-0000-000000000001', 'Prabhat Fancy Stores', 'Bengaluru');

-- ---------------------------------------------- product with opening stock
-- Earrings: purchase 30, NLC 32 (includes purchase + transport), packing 8
select saradev.create_product(
  '{"name":"Oxidised Jhumka Earrings","category_id":"10000000-0000-0000-0000-000000000001",
    "supplier_id":"20000000-0000-0000-0000-000000000001","purchase_price":"30","nlc_per_piece":"32",
    "packing_cost_per_piece":"8","mrp":"299","offline_price":"120","meesho_price":"149",
    "meesho_expense_per_unit":"70","min_stock_alert":"3"}'::jsonb, 10) as earrings_id \gset

select tests.eq((select purchased_qty from saradev.products where id = :'earrings_id'), 10, 'opening stock recorded');
select tests.eq((select available_qty from saradev.products where id = :'earrings_id'), 10, 'available = 10');
select tests.ok((select sku from saradev.products where id = :'earrings_id') = 'SDE-00001', 'SKU auto-generated');
select tests.eq((select unit_cost from saradev.v_products where id = :'earrings_id'), 40, 'unit cost = NLC 32 + packing 8');
select tests.eq((select est_profit_meesho from saradev.v_products where id = :'earrings_id'), 39, 'Meesho est profit = 149-40-70');
select tests.eq((select est_profit_offline from saradev.v_products where id = :'earrings_id'), 88, 'offline est profit = 120 - 32 (no offline packing set)');
select tests.eq((select unit_cost_offline from saradev.v_products where id = :'earrings_id'), 32, 'offline unit cost = NLC + offline packing (0)');
select tests.eq((select margin_meesho_pct from saradev.v_products where id = :'earrings_id'), 26.2, 'Meesho margin % = 39/149');
select tests.eq((select est_total_profit from saradev.v_products where id = :'earrings_id'), 390, 'est total profit = 39 x 10');
select tests.eq((select total_purchase_cost from saradev.v_products where id = :'earrings_id'), 300, 'total purchase cost = 10 x 30');
select tests.eq((select count(*) from saradev.stock_movements where product_id = :'earrings_id' and movement_type = 'opening'), 1,
                'opening movement written');

-- ---------------------------------------------- browser cannot tamper stock
select tests.err(format($$update saradev.products set sold_qty = 0 where id = %L$$, :'earrings_id'), '%permission denied%',
                 'stock counters cannot be edited directly');
select tests.err($$insert into saradev.sales (channel) values ('offline')$$, '%permission denied%',
                 'sales cannot be inserted directly');
select tests.err($$delete from saradev.categories$$, '%permission denied%', 'master data cannot be deleted');
-- editable fields still work
update saradev.products set mrp = 249 where id = :'earrings_id';
select tests.eq((select mrp from saradev.products where id = :'earrings_id'), 249, 'product pricing is editable');

-- ---------------------------------------------- purchase bill + linked items
select saradev.create_purchase(
  '{"supplier_id":"20000000-0000-0000-0000-000000000001","purchase_date":"2026-12-13",
    "expected_total_amount":"6954","expected_line_count":"31","expected_total_qty":"122"}'::jsonb) as bill_id \gset
select tests.eq((select total_qty from saradev.v_purchases where id = :'bill_id'), 0, 'empty bill created for progress tracking');

select saradev.create_product(
  '{"name":"Vegetable Chopper","category_id":"10000000-0000-0000-0000-000000000002","purchase_price":"40",
    "nlc_per_piece":"42","packing_cost_per_piece":"8","meesho_price":"149","meesho_expense_per_unit":"70"}'::jsonb,
  5, :'bill_id') as chopper_id \gset

select tests.eq((select total_qty from saradev.v_purchases where id = :'bill_id'), 5, 'linked product added to bill');
select tests.eq((select items_total from saradev.v_purchases where id = :'bill_id'), 200, 'bill total = 5 x 40');

select saradev.add_purchase_items(:'bill_id',
  format('[{"product_id":"%s","quantity":"4","purchase_rate":"30","nlc_per_piece":"32"}]', :'earrings_id')::jsonb);
select tests.eq((select available_qty from saradev.products where id = :'earrings_id'), 14, 'purchase adds stock (10+4)');
select tests.eq((select line_count from saradev.v_purchases where id = :'bill_id'), 2, 'bill has 2 lines');
select tests.eq((select nlc_per_piece from saradev.products where id = :'earrings_id'), 32, 'purchase never changes entered NLC');

-- ---------------------------------------------------------------- sales
select saradev.create_sale(
  '{"order_date":"2026-12-14","order_id":"MSH-1001","channel":"meesho","shipping_expense":"140","order_status":"shipped"}'::jsonb,
  format('[{"product_id":"%s","quantity":"2","unit_price":"149"}]', :'earrings_id')::jsonb) as sale1 \gset

select tests.eq((select available_qty from saradev.products where id = :'earrings_id'), 12, 'sale reduces stock (14-2)');
select tests.eq((select net_revenue from saradev.v_sales where id = :'sale1'), 298, 'sale revenue 2 x 149');
select tests.eq((select effective_cost from saradev.v_sales where id = :'sale1'), 80, 'cost of goods 2 x 40');
select tests.eq((select net_profit from saradev.v_sales where id = :'sale1'), 78, 'net profit = 298 - 80 - 140');
select tests.ok((select profit_state from saradev.v_sales where id = :'sale1') = 'expected', 'shipped order = expected profit');

select tests.err(format($$select saradev.create_sale('{"channel":"meesho","order_id":"msh-1001"}'::jsonb,
  '[{"product_id":"%s","quantity":"1","unit_price":"149"}]'::jsonb)$$, :'earrings_id'), '%duplicate%',
  'same marketplace order id cannot be entered twice');

select tests.err(format($$select saradev.create_sale('{"channel":"offline"}'::jsonb,
  '[{"product_id":"%s","quantity":"100","unit_price":"120"}]'::jsonb)$$, :'earrings_id'), '%Not enough stock%',
  'cannot sell more than available');

-- same product split across two lines must also respect stock
select tests.err(format($$select saradev.create_sale('{"channel":"offline"}'::jsonb,
  '[{"product_id":"%1$s","quantity":"7","unit_price":"120"},{"product_id":"%1$s","quantity":"7","unit_price":"120"}]'::jsonb)$$,
  :'earrings_id'), '%Not enough stock%', 'stock check uses total across duplicate lines');

select tests.err(format($$select saradev.create_sale('{"channel":"offline","order_status":"returned"}'::jsonb,
  '[{"product_id":"%s","quantity":"1","unit_price":"120"}]'::jsonb)$$, :'earrings_id'), '%must be pending%',
  'new sale cannot start as returned');

-- product without NLC cannot be sold
select saradev.create_product('{"name":"Wall Hanging","purchase_price":"30"}'::jsonb, 3) as hanging_id \gset
select tests.ok((select unit_cost from saradev.v_products where id = :'hanging_id') is null, 'no NLC -> unit cost stays empty (not invented)');
select tests.err(format($$select saradev.create_sale('{"channel":"offline"}'::jsonb,
  '[{"product_id":"%s","quantity":"1","unit_price":"129"}]'::jsonb)$$, :'hanging_id'), '%Enter the NLC%',
  'sale blocked until NLC is entered');

-- deliver -> realized
select saradev.update_sale_status(:'sale1', 'delivered');
select tests.ok((select profit_state from saradev.v_sales where id = :'sale1') = 'realized', 'delivered order = realized profit');

-- offline sale then customer return (restocked)
select saradev.create_sale('{"channel":"offline","discount":"10","order_status":"delivered"}'::jsonb,
  format('[{"product_id":"%s","quantity":"3","unit_price":"120"}]', :'earrings_id')::jsonb) as sale2 \gset
select tests.eq((select net_profit from saradev.v_sales where id = :'sale2'), 254, 'offline sale uses offline packing: 360 - 10 - 3x32');
select tests.eq((select max(packing_snapshot) from saradev.sale_items where sale_id = :'sale2'), 0, 'offline sale saved offline packing');
update saradev.products set offline_packing_cost_per_piece = 5 where id = :'earrings_id';
select tests.eq((select unit_cost_offline from saradev.v_products where id = :'earrings_id'), 37, 'offline packing 5 -> offline unit cost 37');
select tests.eq((select unit_cost from saradev.v_products where id = :'earrings_id'), 40, 'online unit cost unchanged (NLC 32 + online packing 8)');
select tests.eq((select net_profit from saradev.v_sales where id = :'sale2'), 254, 'old offline sale keeps its saved cost');
select tests.eq((select available_qty from saradev.products where id = :'earrings_id'), 9, 'stock after offline sale');

-- Meesho RTO with shipping loss, goods restocked
select saradev.create_sale('{"channel":"meesho","order_id":"MSH-1002","shipping_expense":"70"}'::jsonb,
  format('[{"product_id":"%s","quantity":"1","unit_price":"149"}]', :'chopper_id')::jsonb) as sale3 \gset
select tests.eq((select available_qty from saradev.products where id = :'chopper_id'), 4, 'chopper sold 1');
select saradev.update_sale_status(:'sale3', 'rto', true, 'customer refused');
select tests.eq((select available_qty from saradev.products where id = :'chopper_id'), 5, 'RTO puts stock back');
select tests.eq((select net_profit from saradev.v_sales where id = :'sale3'), -70, 'RTO loss = shipping only');
select tests.ok((select profit_state from saradev.v_sales where id = :'sale3') = 'loss', 'RTO counted as loss');
select tests.err(format($$select saradev.update_sale_status(%L, 'pending')$$, :'sale3'), '%already rto%',
                 'cancelled/RTO order cannot be re-opened');

-- return that is damaged (not restocked)
select saradev.create_sale('{"channel":"meesho","order_id":"MSH-1003","shipping_expense":"70"}'::jsonb,
  format('[{"product_id":"%s","quantity":"1","unit_price":"149"}]', :'chopper_id')::jsonb) as sale4 \gset
select saradev.update_sale_status(:'sale4', 'returned', false, 'broken in transit');
select tests.eq((select damaged_qty from saradev.products where id = :'chopper_id'), 1, 'damaged return moves to damaged');
select tests.eq((select available_qty from saradev.products where id = :'chopper_id'), 4, 'damaged return not resaleable');
select tests.eq((select net_profit from saradev.v_sales where id = :'sale4'), -120, 'damaged return loss = goods 50 + shipping 70');

-- --------------------------------------------------------- damage & adjust
select tests.err(format($$select saradev.record_damage(%L, 50, 'x')$$, :'chopper_id'), '%Only 4 pieces%',
                 'cannot damage more than available');
select saradev.record_damage(:'chopper_id', 1, 'cracked lid');
select tests.eq((select available_qty from saradev.products where id = :'chopper_id'), 3, 'damage reduces stock');
select saradev.adjust_stock(:'chopper_id', 1, 'found 1 extra in stock check');
select tests.eq((select available_qty from saradev.products where id = :'chopper_id'), 4, 'owner adjustment');

-- ------------------------------------------------- staff limits & overrides
reset role;
-- owner approves second user as staff
set role authenticated;
select saradev.add_member('Second@saradev.test', 'staff');
select tests.ok((select role from saradev.members where email = 'second@saradev.test') = 'staff', 'owner adds member by email');
select tests.err($$select saradev.add_member('nobody@saradev.test')$$, '%No login exists%', 'cannot add an email with no login');
select tests.err($$select saradev.set_member_role('00000000-0000-0000-0000-00000000000a', 'staff')$$, '%own owner access%',
                 'owner cannot demote self');
select tests.err($$select saradev.remove_member('00000000-0000-0000-0000-00000000000a')$$, '%cannot remove yourself%',
                 'owner cannot remove self');

select tests.login('00000000-0000-0000-0000-00000000000b');
select tests.eq((select count(*) from saradev.products), 3, 'approved staff can see products');
select tests.err(format($$select saradev.create_sale('{"channel":"offline"}'::jsonb,
  '[{"product_id":"%s","quantity":"50","unit_price":"120"}]'::jsonb, true, 'urgent')$$, :'earrings_id'), '%Only the owner%',
  'staff cannot override stock');
select tests.err(format($$select saradev.adjust_stock(%L, 5, 'x')$$, :'earrings_id'), '%Only the owner%',
                 'staff cannot adjust stock');
select tests.err(format($$select saradev.reverse_purchase(%L, 'x')$$, :'bill_id'), '%Only the owner%',
                 'staff cannot reverse purchases');
select tests.err($$select saradev.add_member('chatuser@gmail.test', 'staff')$$, '%Only the owner%',
                 'staff cannot add members');
-- RLS silently ignores updates from non-owners; verify nothing changed
update saradev.business_settings set nlc_includes_packing = true;
select tests.ok((select nlc_includes_packing from saradev.business_settings) = false, 'staff update of settings has no effect');

select tests.login('00000000-0000-0000-0000-00000000000a');
select tests.err(format($$select saradev.create_sale('{"channel":"offline"}'::jsonb,
  '[{"product_id":"%s","quantity":"10","unit_price":"120"}]'::jsonb, true, '')$$, :'earrings_id'), '%reason%',
  'override needs a reason');

-- ------------------------------------------------------- purchase reversal
select tests.err(format($$select saradev.reverse_purchase(%L, 'wrong bill')$$, :'bill_id'), '%Cannot reverse%',
  'reversal refused when that stock was already sold');

select saradev.create_purchase(
  format('{"invoice_number":"INV-9"}')::jsonb,
  format('[{"product_id":"%s","quantity":"6","purchase_rate":"30","nlc_per_piece":"32"}]', :'earrings_id')::jsonb) as bill2 \gset
select tests.eq((select available_qty from saradev.products where id = :'earrings_id'), 15, 'second bill adds 6 (9+6)');
select saradev.reverse_purchase(:'bill2', 'entered twice by mistake');
select tests.eq((select available_qty from saradev.products where id = :'earrings_id'), 9, 'reversal removes the 6 again');
select tests.ok((select status from saradev.purchases where id = :'bill2') = 'reversed', 'reversed bill kept in history');
select tests.err(format($$select saradev.reverse_purchase(%L, 'again')$$, :'bill2'), '%already reversed%',
  'cannot reverse twice');

-- ------------------------------------------------- settings change NLC meaning
update saradev.business_settings set nlc_includes_packing = true;
select tests.eq((select unit_cost from saradev.v_products where id = :'earrings_id'), 32,
                'if NLC already includes packing, packing is not added again');
select tests.eq((select net_profit from saradev.v_sales where id = :'sale1'), 78,
                'old sales keep their cost snapshot after settings change');
update saradev.business_settings set nlc_includes_packing = false;

-- -------------------------------------------------------- ledger invariant
select tests.eq(
  (select count(*) from saradev.products p
    where p.available_qty <> coalesce((select sum(quantity) from saradev.stock_movements m where m.product_id = p.id), 0)),
  0, 'stock ledger sum equals available stock for every product');

-- ------------------------------------------------------- no deletes, anon
select tests.err($$delete from saradev.sales$$, '%permission denied%', 'sales can never be deleted');
select tests.err($$delete from saradev.stock_movements$$, '%permission denied%', 'stock history can never be deleted');
select tests.err($$update saradev.sales set discount = 0$$, '%permission denied%', 'sale money fields cannot be edited directly');

reset role;
set role anon;
select tests.login(null);
select tests.err($$select * from saradev.products$$, '%permission denied%', 'logged-out visitors see nothing');
select tests.err($$select saradev.create_sale('{}'::jsonb, '[]'::jsonb)$$, '%permission denied%', 'logged-out visitors cannot call functions');
reset role;
-- removing a member takes away access immediately
set role authenticated;
select tests.login('00000000-0000-0000-0000-00000000000a');
select saradev.remove_member('00000000-0000-0000-0000-00000000000b');
select tests.login('00000000-0000-0000-0000-00000000000b');
select tests.eq((select count(*) from saradev.products), 0, 'removed member sees nothing');
reset role;

\o
\echo '==== ALL DATABASE TESTS PASSED ===='
