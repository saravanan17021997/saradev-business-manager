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
