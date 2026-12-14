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
