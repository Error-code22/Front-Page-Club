-- =====================================================================
-- Product image storage bucket
-- Run in the SQL Editor after schema.sql.
-- Public read (anyone can view product images), authenticated write
-- (staff can upload via the app).
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5_000_000, -- 5 MB max
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
) on conflict (id) do nothing;

-- Folder structure: product-images/{productId}/{filename}
create policy product_images_select on storage.objects
  for select
  using (bucket_id = 'product-images');

create policy product_images_insert on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'product-images' and auth.uid() is not null);

create policy product_images_update on storage.objects
  for update
  to authenticated
  using (bucket_id = 'product-images' and auth.uid() is not null);

create policy product_images_delete on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'product-images' and auth.uid() is not null);
