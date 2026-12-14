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
