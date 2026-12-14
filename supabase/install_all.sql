-- =====================================================================
-- SaraDev Business Manager — ONE-CLICK INSTALL (self-hosted / shared Supabase)
-- Paste this whole file into Studio → SQL Editor and click Run ONCE.
-- It runs as one transaction: if any step fails, NOTHING is changed.
--
--  1. Safety check (stops if an old SaraDev version or an existing install is found)
--  2. Creates everything in its own "saradev" schema (migrations 001-005)
--  3. Makes the owner (email set at the bottom)
--  4. Tells the API (PostgREST) to also serve the "saradev" schema
-- Your other apps' tables, users, sign-up settings and triggers are not touched.
-- =====================================================================

do $guard$
begin
  if to_regclass('saradev.members') is not null then
    raise exception 'SaraDev is already installed here. Do not run this again — only run setup_owner.sql if you need to change the owner.';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'business_settings' and column_name = 'nlc_includes_packing'
  ) or exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'handle_new_user'
      and pg_get_functiondef(p.oid) like '%role = ''owner''%' and pg_get_functiondef(p.oid) like '%pending%'
  ) then
    raise exception 'An OLD SaraDev version was found in the public schema. Nothing was changed. Send this message to Claude for the cleanup script.';
  end if;
  if not exists (select 1 from auth.users where lower(email) = lower('saravanan17021997@gmail.com')) then
    raise exception 'No login found for saravanan17021997@gmail.com. Create it in Authentication → Users first. Nothing was changed.';
  end if;
end
$guard$;


-- ######################## 20261213000001_core_schema.sql ########################
-- =====================================================================
-- SaraDev Business Manager — 001 Core schema
-- Everything lives in its OWN schema "saradev", so it can share a Supabase
-- instance with other apps (e.g. the AI Chat site) without touching their
-- tables, users or permissions.
-- Tables, sequences, updated_at triggers and indexes.
-- Stock counters on products are changed ONLY by the server-side
-- functions in migration 003 (never directly from the browser).
-- =====================================================================

create schema if not exists extensions;
create schema if not exists saradev;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------
-- updated_at helper
-- ---------------------------------------------------------------------
create or replace function saradev.set_updated_at()
returns trigger
language plpgsql
set search_path = saradev, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- members: the ONLY people who can use SaraDev. Nobody is added
-- automatically — other apps' users (e.g. AI Chat sign-ups) have no row
-- here and therefore no access. The owner adds members by email.
--   owner = full access (incl. stock overrides, adjustments, members)
--   staff = can enter products, purchases, sales, expenses
-- ---------------------------------------------------------------------
create table saradev.members (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text,
  role        text not null default 'staff' check (role in ('owner', 'staff')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- business_settings: single row. Tells the app what YOUR manually
-- entered NLC already contains, so nothing is counted twice.
-- ---------------------------------------------------------------------
create table saradev.business_settings (
  id                          int primary key default 1 check (id = 1),
  business_name               text not null default 'SaraDev Enterprises',
  -- Does the NLC you type already include the purchase price? (normally YES)
  nlc_includes_purchase_price boolean not null default true,
  -- Does it already include transport/inward charges? (normally YES)
  nlc_includes_inward_charges boolean not null default true,
  -- Does it already include packing? (normally NO -> packing added separately)
  nlc_includes_packing        boolean not null default false,
  -- Default per-unit selling expense estimates (shipping + fees) for new products
  default_meesho_expense      numeric(12,2) not null default 0 check (default_meesho_expense >= 0),
  default_flipkart_expense    numeric(12,2) not null default 0 check (default_flipkart_expense >= 0),
  default_offline_expense     numeric(12,2) not null default 0 check (default_offline_expense >= 0),
  default_min_stock_alert     int not null default 5 check (default_min_stock_alert >= 0),
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);
insert into saradev.business_settings (id) values (1);

-- ---------------------------------------------------------------------
-- categories & suppliers
-- ---------------------------------------------------------------------
create table saradev.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  is_archived boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index categories_name_unique on saradev.categories (lower(trim(name)));

create table saradev.suppliers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  phone       text,
  email       text,
  address     text,
  city        text,
  gstin       text,
  notes       text,
  is_archived boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index suppliers_name_unique on saradev.suppliers (lower(trim(name)));

-- ---------------------------------------------------------------------
-- products
-- ---------------------------------------------------------------------
create sequence saradev.product_sku_seq start 1;

create table saradev.products (
  id                           uuid primary key default gen_random_uuid(),
  sku                          text not null unique
                               default ('SDE-' || lpad(nextval('saradev.product_sku_seq')::text, 5, '0')),
  name                         text not null check (length(trim(name)) > 0),
  category_id                  uuid references saradev.categories (id),
  supplier_id                  uuid references saradev.suppliers (id),
  description                  text,
  color                        text,
  size                         text,
  hsn_code                     text,
  gst_rate_pct                 numeric(5,2) check (gst_rate_pct is null or (gst_rate_pct >= 0 and gst_rate_pct <= 28)),
  purchase_date                date,

  -- purchase information (per piece unless stated)
  purchase_price               numeric(12,2) not null default 0 check (purchase_price >= 0),
  nlc_per_piece                numeric(12,2) check (nlc_per_piece is null or nlc_per_piece >= 0), -- NULL = not entered yet
  initial_qty                  int not null default 0 check (initial_qty >= 0),
  additional_purchase_expenses numeric(12,2) not null default 0 check (additional_purchase_expenses >= 0), -- total for the first lot

  -- packing
  packing_cost_per_piece       numeric(12,2) not null default 0 check (packing_cost_per_piece >= 0),

  -- pricing
  mrp                          numeric(12,2) check (mrp is null or mrp >= 0),
  offline_price                numeric(12,2) check (offline_price is null or offline_price >= 0),
  meesho_price                 numeric(12,2) check (meesho_price is null or meesho_price >= 0),
  flipkart_price               numeric(12,2) check (flipkart_price is null or flipkart_price >= 0),
  target_margin_pct            numeric(6,2),

  -- your own estimate of extra selling cost per unit for each channel
  -- (shipping deducted, fees, expected return loss). Kept separate from NLC.
  meesho_expense_per_unit      numeric(12,2) not null default 0 check (meesho_expense_per_unit >= 0),
  flipkart_expense_per_unit    numeric(12,2) not null default 0 check (flipkart_expense_per_unit >= 0),
  offline_expense_per_unit     numeric(12,2) not null default 0 check (offline_expense_per_unit >= 0),

  -- inventory counters (maintained by server functions only)
  min_stock_alert              int not null default 5 check (min_stock_alert >= 0),
  purchased_qty                int not null default 0 check (purchased_qty >= 0),
  sold_qty                     int not null default 0 check (sold_qty >= 0),
  damaged_qty                  int not null default 0 check (damaged_qty >= 0),
  adjusted_qty                 int not null default 0,
  available_qty                int generated always as (purchased_qty - sold_qty - damaged_qty + adjusted_qty) stored,

  primary_image_url            text,
  is_archived                  boolean not null default false,
  created_by                   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now()
);

create index products_name_trgm  on saradev.products using gin (name extensions.gin_trgm_ops);
create index products_category   on saradev.products (category_id);
create index products_supplier   on saradev.products (supplier_id);
create index products_archived   on saradev.products (is_archived);
create index products_name_lower on saradev.products (lower(name));

create table saradev.product_images (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references saradev.products (id) on delete cascade,
  storage_path text not null,
  url          text not null,
  sort_order   int not null default 0,
  is_primary   boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index product_images_product on saradev.product_images (product_id, sort_order);
create unique index product_images_one_primary on saradev.product_images (product_id) where is_primary;

-- ---------------------------------------------------------------------
-- purchases
-- ---------------------------------------------------------------------
create sequence saradev.purchase_no_seq start 1;

create table saradev.purchases (
  id                    uuid primary key default gen_random_uuid(),
  purchase_no           text not null unique
                        default ('PUR-' || lpad(nextval('saradev.purchase_no_seq')::text, 5, '0')),
  supplier_id           uuid references saradev.suppliers (id),
  purchase_date         date not null default current_date,
  invoice_number        text,
  payment_status        text not null default 'unpaid' check (payment_status in ('unpaid', 'partial', 'paid')),
  amount_paid           numeric(12,2) not null default 0 check (amount_paid >= 0),
  additional_charges    numeric(12,2) not null default 0 check (additional_charges >= 0),
  -- optional: what the supplier bill/estimate says, to track data-entry progress
  expected_total_amount numeric(12,2) check (expected_total_amount is null or expected_total_amount >= 0),
  expected_line_count   int check (expected_line_count is null or expected_line_count >= 0),
  expected_total_qty    int check (expected_total_qty is null or expected_total_qty >= 0),
  invoice_image_path    text,
  notes                 text,
  status                text not null default 'active' check (status in ('active', 'reversed')),
  reversed_at           timestamptz,
  reversal_reason       text,
  created_by            uuid default auth.uid() references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index purchases_date     on saradev.purchases (purchase_date desc);
create index purchases_supplier on saradev.purchases (supplier_id);
create index purchases_invoice  on saradev.purchases (lower(invoice_number));

create table saradev.purchase_items (
  id            uuid primary key default gen_random_uuid(),
  purchase_id   uuid not null references saradev.purchases (id),
  product_id    uuid not null references saradev.products (id),
  quantity      int not null check (quantity > 0),
  purchase_rate numeric(12,2) not null check (purchase_rate >= 0),
  nlc_per_piece numeric(12,2) check (nlc_per_piece is null or nlc_per_piece >= 0),
  line_total    numeric(14,2) generated always as (quantity * purchase_rate) stored,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index purchase_items_purchase on saradev.purchase_items (purchase_id);
create index purchase_items_product  on saradev.purchase_items (product_id);

-- ---------------------------------------------------------------------
-- sales
-- ---------------------------------------------------------------------
create sequence saradev.sale_no_seq start 1;

create table saradev.sales (
  id                  uuid primary key default gen_random_uuid(),
  sale_no             text not null unique
                      default ('SAL-' || lpad(nextval('saradev.sale_no_seq')::text, 5, '0')),
  order_date          date not null default current_date,
  order_id            text,  -- marketplace / bill number
  channel             text not null check (channel in ('meesho', 'flipkart', 'offline')),
  customer_name       text,
  discount            numeric(12,2) not null default 0 check (discount >= 0),
  shipping_expense    numeric(12,2) not null default 0 check (shipping_expense >= 0),
  marketplace_charges numeric(12,2) not null default 0 check (marketplace_charges >= 0),
  other_expenses      numeric(12,2) not null default 0 check (other_expenses >= 0),
  payment_status      text not null default 'pending'
                      check (payment_status in ('pending', 'partial', 'received', 'refunded')),
  order_status        text not null default 'pending'
                      check (order_status in ('pending', 'shipped', 'delivered', 'cancelled', 'returned', 'rto')),
  restocked           boolean, -- set when an order is cancelled/returned/RTO
  stock_override      boolean not null default false,
  override_reason     text,
  notes               text,
  status_note         text,
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index sales_date    on saradev.sales (order_date desc);
create index sales_channel on saradev.sales (channel);
create index sales_status  on saradev.sales (order_status);
-- the same marketplace order cannot be entered twice
create unique index sales_channel_order_unique on saradev.sales (channel, lower(order_id)) where order_id is not null and order_id <> '';

create table saradev.sale_items (
  id                 uuid primary key default gen_random_uuid(),
  sale_id            uuid not null references saradev.sales (id),
  product_id         uuid not null references saradev.products (id),
  quantity           int not null check (quantity > 0),
  unit_price         numeric(12,2) not null check (unit_price >= 0),
  -- cost snapshot at the moment of sale (so later NLC edits never rewrite history)
  unit_cost_snapshot numeric(12,2) not null check (unit_cost_snapshot >= 0),
  nlc_snapshot       numeric(12,2),
  packing_snapshot   numeric(12,2),
  line_revenue       numeric(14,2) generated always as (quantity * unit_price) stored,
  line_cost          numeric(14,2) generated always as (quantity * unit_cost_snapshot) stored,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index sale_items_sale    on saradev.sale_items (sale_id);
create index sale_items_product on saradev.sale_items (product_id);

-- ---------------------------------------------------------------------
-- expenses (general business expenses, NOT the per-order charges that
-- are already recorded on a sale)
-- ---------------------------------------------------------------------
create table saradev.expenses (
  id              uuid primary key default gen_random_uuid(),
  expense_date    date not null default current_date,
  category        text not null check (category in
                  ('packing_material', 'transport', 'delivery', 'advertising', 'marketplace_charges', 'other')),
  description     text,
  amount          numeric(12,2) not null check (amount > 0),
  product_id      uuid references saradev.products (id),
  receipt_path    text,
  is_archived     boolean not null default false,
  archived_reason text,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index expenses_date     on saradev.expenses (expense_date desc);
create index expenses_category on saradev.expenses (category);

-- ---------------------------------------------------------------------
-- stock_movements: append-only ledger of every stock change
--   quantity is signed: + stock in, - stock out
-- ---------------------------------------------------------------------
create table saradev.stock_movements (
  id             uuid primary key default gen_random_uuid(),
  product_id     uuid not null references saradev.products (id),
  movement_type  text not null check (movement_type in
                 ('opening', 'purchase', 'purchase_reversal', 'sale', 'sale_reversal', 'damage', 'adjustment')),
  quantity       int not null check (quantity <> 0),
  reference_type text,
  reference_id   uuid,
  note           text,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index stock_movements_product on saradev.stock_movements (product_id, created_at desc);
create index stock_movements_ref     on saradev.stock_movements (reference_type, reference_id);

-- ---------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'members','business_settings','categories','suppliers','products','product_images',
    'purchases','purchase_items','sales','sale_items','expenses','stock_movements'
  ] loop
    execute format(
      'create trigger %I before update on saradev.%I for each row execute function saradev.set_updated_at()',
      t || '_set_updated_at', t);
  end loop;
end;
$$;

-- ######################## 20261213000002_security.sql ########################
-- =====================================================================
-- SaraDev Business Manager — 002 Security
-- Safe to run on a Supabase instance shared with other apps:
--  * Only the "saradev" schema is touched. Other schemas, tables, users,
--    auth settings and sign-up rules are left exactly as they are.
--  * No trigger on auth.users and no automatic owner. Logins created for
--    other apps get NO access here. You make yourself owner once with
--    supabase/setup_owner.sql, then add members by email in the app.
--  * Stock and financial records cannot be inserted/edited/deleted from the
--    browser directly — only through the checked server functions (003).
--  * Nothing financial can be deleted. Archive or reverse instead.
-- =====================================================================

-- ---------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------
create or replace function saradev.is_member()
returns boolean
language sql
stable
security definer
set search_path = saradev, pg_temp
as $$
  select exists (select 1 from saradev.members where user_id = auth.uid());
$$;

create or replace function saradev.is_owner()
returns boolean
language sql
stable
security definer
set search_path = saradev, pg_temp
as $$
  select exists (select 1 from saradev.members where user_id = auth.uid() and role = 'owner');
$$;

-- ---------------------------------------------------------------------
-- member management (owner only)
-- The person must already have a login (Studio → Authentication → Add user).
-- ---------------------------------------------------------------------
create or replace function saradev.add_member(p_email text, p_role text default 'staff')
returns uuid
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
declare
  v_user auth.users;
begin
  if not saradev.is_owner() then
    raise exception 'Only the owner can add members' using errcode = '42501';
  end if;
  if p_role not in ('owner', 'staff') then
    raise exception 'Role must be owner or staff';
  end if;
  select * into v_user from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if not found then
    raise exception 'No login exists for %. Create it first in Supabase Studio → Authentication → Add user.', p_email;
  end if;
  insert into saradev.members (user_id, email, full_name, role)
  values (v_user.id, v_user.email, coalesce(v_user.raw_user_meta_data ->> 'full_name', v_user.email), p_role)
  on conflict (user_id) do update set role = excluded.role;
  return v_user.id;
end;
$$;

create or replace function saradev.set_member_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
begin
  if not saradev.is_owner() then
    raise exception 'Only the owner can change access' using errcode = '42501';
  end if;
  if p_role not in ('owner', 'staff') then
    raise exception 'Role must be owner or staff';
  end if;
  if p_user_id = auth.uid() and p_role <> 'owner' then
    raise exception 'You cannot remove your own owner access';
  end if;
  update saradev.members set role = p_role where user_id = p_user_id;
end;
$$;

create or replace function saradev.remove_member(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = saradev, pg_temp
as $$
begin
  if not saradev.is_owner() then
    raise exception 'Only the owner can remove members' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot remove yourself';
  end if;
  -- only access is removed; their past entries stay in the records
  delete from saradev.members where user_id = p_user_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------
alter table saradev.members           enable row level security;
alter table saradev.business_settings enable row level security;
alter table saradev.categories        enable row level security;
alter table saradev.suppliers         enable row level security;
alter table saradev.products          enable row level security;
alter table saradev.product_images    enable row level security;
alter table saradev.purchases         enable row level security;
alter table saradev.purchase_items    enable row level security;
alter table saradev.sales             enable row level security;
alter table saradev.sale_items        enable row level security;
alter table saradev.expenses          enable row level security;
alter table saradev.stock_movements   enable row level security;

-- ---------------------------------------------------------------------
-- Privileges — saradev schema only. anon (not logged in) gets nothing.
-- ---------------------------------------------------------------------
revoke all on schema saradev from public, anon;
grant usage on schema saradev to authenticated, service_role;
revoke all on all tables    in schema saradev from public, anon, authenticated;
revoke all on all sequences in schema saradev from public, anon, authenticated;
grant all on all tables    in schema saradev to service_role;
grant all on all sequences in schema saradev to service_role;
alter default privileges in schema saradev revoke all on tables    from public, anon, authenticated;
alter default privileges in schema saradev revoke all on sequences from public, anon, authenticated;
alter default privileges in schema saradev revoke execute on functions from public, anon, authenticated;

-- read access (RLS still filters to members)
grant select on
  saradev.members, saradev.business_settings, saradev.categories, saradev.suppliers,
  saradev.products, saradev.product_images, saradev.purchases, saradev.purchase_items,
  saradev.sales, saradev.sale_items, saradev.expenses, saradev.stock_movements
to authenticated;

-- master data: members may add and edit, never delete (archive instead)
grant insert, update on saradev.categories, saradev.suppliers to authenticated;

-- settings: update only (single row exists)
grant update (
  business_name, nlc_includes_purchase_price, nlc_includes_inward_charges, nlc_includes_packing,
  default_meesho_expense, default_flipkart_expense, default_offline_expense, default_min_stock_alert
) on saradev.business_settings to authenticated;

-- products: created via create_product(); only descriptive/pricing columns are editable.
-- Stock counters (purchased/sold/damaged/adjusted) are NOT in this list.
grant update (
  sku, name, category_id, supplier_id, description, color, size, hsn_code, gst_rate_pct, purchase_date,
  purchase_price, nlc_per_piece, additional_purchase_expenses, packing_cost_per_piece,
  mrp, offline_price, meesho_price, flipkart_price, target_margin_pct,
  meesho_expense_per_unit, flipkart_expense_per_unit, offline_expense_per_unit,
  min_stock_alert, primary_image_url, is_archived
) on saradev.products to authenticated;

-- product images are not financial: full control for members
grant insert, update, delete on saradev.product_images to authenticated;

-- purchases: header details editable, but items/stock only via functions
grant update (supplier_id, purchase_date, invoice_number, payment_status, amount_paid,
              additional_charges, expected_total_amount, expected_line_count, expected_total_qty,
              invoice_image_path, notes)
  on saradev.purchases to authenticated;

-- sales: only non-financial fields editable directly; status changes via update_sale_status()
grant update (customer_name, payment_status, notes) on saradev.sales to authenticated;

-- expenses: add and edit, archive instead of delete
grant insert on saradev.expenses to authenticated;
grant update (expense_date, category, description, amount, product_id, receipt_path, is_archived, archived_reason)
  on saradev.expenses to authenticated;

-- ---------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------
-- members: see yourself; owner sees everyone. Changes go through the functions above.
create policy members_select on saradev.members
  for select to authenticated
  using (user_id = auth.uid() or saradev.is_owner());

create policy settings_select on saradev.business_settings
  for select to authenticated using (saradev.is_member());
create policy settings_update on saradev.business_settings
  for update to authenticated using (saradev.is_owner()) with check (saradev.is_owner());

do $$
declare t text;
begin
  foreach t in array array['categories','suppliers','products','product_images','purchases',
                           'purchase_items','sales','sale_items','expenses','stock_movements'] loop
    execute format('create policy %I on saradev.%I for select to authenticated using (saradev.is_member())',
                   t || '_select', t);
  end loop;

  foreach t in array array['categories','suppliers','product_images','expenses'] loop
    execute format('create policy %I on saradev.%I for insert to authenticated with check (saradev.is_member())',
                   t || '_insert', t);
  end loop;

  foreach t in array array['categories','suppliers','products','product_images','purchases','sales','expenses'] loop
    execute format('create policy %I on saradev.%I for update to authenticated using (saradev.is_member()) with check (saradev.is_member())',
                   t || '_update', t);
  end loop;
end;
$$;

create policy product_images_delete on saradev.product_images
  for delete to authenticated using (saradev.is_member());

-- ---------------------------------------------------------------------
-- Function grants
-- ---------------------------------------------------------------------
revoke execute on function saradev.set_updated_at() from public, anon, authenticated;
revoke execute on function saradev.is_member() from public, anon, authenticated;
revoke execute on function saradev.is_owner()  from public, anon, authenticated;
revoke execute on function saradev.add_member(text, text) from public, anon, authenticated;
revoke execute on function saradev.set_member_role(uuid, text) from public, anon, authenticated;
revoke execute on function saradev.remove_member(uuid) from public, anon, authenticated;
grant  execute on function saradev.is_member() to authenticated;
grant  execute on function saradev.is_owner()  to authenticated;
grant  execute on function saradev.add_member(text, text) to authenticated;
grant  execute on function saradev.set_member_role(uuid, text) to authenticated;
grant  execute on function saradev.remove_member(uuid) to authenticated;

-- ######################## 20261213000003_stock_functions.sql ########################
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

-- ######################## 20261213000004_views.sql ########################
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

-- ######################## 20261213000005_storage.sql ########################
-- =====================================================================
-- SaraDev Business Manager — 005 Storage
--   saradev-product-images : product photos. Public READ by URL (so photos load
--                    fast and the URL can be stored in the database);
--                    only approved members can upload / replace / delete.
--   saradev-documents      : purchase invoices & expense receipts. PRIVATE —
--                    only approved members can view (via signed links).
--                    Never deleted (financial evidence).
-- Limits: images only (jpeg/png/webp), 5 MB per file.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('saradev-product-images', 'saradev-product-images', true,  5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('saradev-documents',      'saradev-documents',      false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- product-images
create policy "saradev product images: members list"
  on storage.objects for select to authenticated
  using (bucket_id = 'saradev-product-images' and saradev.is_member());

create policy "saradev product images: members upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'saradev-product-images' and saradev.is_member());

create policy "saradev product images: members replace"
  on storage.objects for update to authenticated
  using (bucket_id = 'saradev-product-images' and saradev.is_member())
  with check (bucket_id = 'saradev-product-images' and saradev.is_member());

create policy "saradev product images: members delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'saradev-product-images' and saradev.is_member());

-- documents (no delete policy on purpose)
create policy "saradev documents: members read"
  on storage.objects for select to authenticated
  using (bucket_id = 'saradev-documents' and saradev.is_member());

create policy "saradev documents: members upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'saradev-documents' and saradev.is_member());


-- ######################## 20261214000006_channel_packing.sql ########################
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


-- ######################## owner ########################
insert into saradev.members (user_id, email, full_name, role)
select id, email, email, 'owner'
from auth.users
where lower(email) = lower('saravanan17021997@gmail.com')
on conflict (user_id) do update set role = 'owner';

-- ######################## let the API serve the saradev schema ########################
-- Keeps the default schemas (public, storage, graphql_public) for your other apps
-- and adds saradev. To undo: alter role authenticator reset pgrst.db_schemas;
do $api$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_schemas = ''public, storage, graphql_public, saradev''';
    perform pg_notify('pgrst', 'reload config');
    perform pg_notify('pgrst', 'reload schema');
  end if;
end
$api$;

-- ######################## done ########################
select email, role, 'SaraDev installed successfully' as status from saradev.members;
