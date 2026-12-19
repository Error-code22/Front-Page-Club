-- =====================================================================
-- OPTIONAL demo data. Run in a DEV / TEST Supabase project only.
-- Do NOT run on the club's real project: products that have sales can never be deleted.
-- Run AFTER schema.sql. Runs fine in the SQL editor (no login needed).
-- =====================================================================
-- Images: expects files at public/products/<slug>.jpg (you add these files).
-- Sales / tab payments require auth users (profiles.id), which cannot be
-- created via plain SQL — create them via the app: Sell → Tab sale → Settle tab.
-- Staff accounts: create via the create-staff edge function or Supabase Auth.
-- =====================================================================

do $$
declare
  r      record;
  v_cat  uuid;
  v_id   uuid;
begin
  for r in
    select * from (values
      -- Beer
      ('Beer',        'Tusker Lager 500ml',        300, 210, 48, 12, 'tusker-lager-500ml'),
      ('Beer',        'Tusker Malt 500ml',          320, 225, 24, 12, 'tusker-malt-500ml'),
      ('Beer',        'White Cap 500ml',            300, 210, 36, 12, 'white-cap-500ml'),
      ('Beer',        'Guinness 500ml',             350, 250, 24, 10, 'guinness-500ml'),
      ('Beer',        'Pilsner 500ml',              280, 190, 60, 12, 'pilsner-500ml'),
      -- Spirits
      ('Spirits',     'Gilbeys Gin (tot)',          150,  70, 40, 10, 'gilbeys-gin-tot'),
      ('Spirits',     'Smirnoff Vodka (tot)',       150,  75, 40, 10, 'smirnoff-vodka-tot'),
      ('Spirits',     'Johnnie Walker Red (tot)',   250, 130, 30, 10, 'johnnie-walker-red-tot'),
      ('Spirits',     'Bacardi Rum (tot)',          180,  90, 25, 10, 'bacardi-rum-tot'),
      ('Spirits',     'Jameson Whiskey (tot)',      400, 260, 15,  6, 'jameson-whiskey-tot'),
      -- Soft drinks
      ('Soft drinks', 'Coca-Cola 300ml',             80,  45, 60, 12, 'coca-cola-300ml'),
      ('Soft drinks', 'Fanta Orange 300ml',          80,  45, 55, 12, 'fanta-orange-300ml'),
      ('Soft drinks', 'Sprite 300ml',                80,  45, 50, 12, 'sprite-300ml'),
      ('Soft drinks', 'Water 500ml',                 50,  25, 90, 24, 'water-500ml'),
      ('Soft drinks', 'Soda 500ml',                  60,  30, 40, 12, 'soda-500ml'),
      -- Snacks
      ('Snacks',      'Crisps',                      50,  30, 30,  6, 'crisps'),
      ('Snacks',      'Peanuts',                     40,  20, 50, 10, 'peanuts'),
      ('Snacks',      'Chocolate Bar',               60,  35, 25, 10, 'chocolate-bar'),
      ('Snacks',      'Nyama Choma (plate)',        600, 380, 20,  5, 'nyama-choma-plate')
    ) as t(cat, pname, price, cost, qty, thr, slug)
  loop
    insert into public.categories (name) values (r.cat) on conflict (name) do nothing;
    select id into v_cat from public.categories where name = r.cat;

    insert into public.products (
      category_id, name, price, low_stock_threshold, image_url
    ) values (
      v_cat, r.pname, r.price, r.thr,
      '/products/' || r.slug || '.jpg'
    ) returning id into v_id;

    insert into public.product_costs (product_id, cost_price) values (v_id, r.cost);

    insert into public.stock_movements (product_id, movement_type, quantity, reason)
    values (v_id, 'opening', r.qty, 'Demo opening stock');
  end loop;
end $$;

-- Customers (tabs can be opened against these in the Sell screen)
insert into public.customers (name, phone, is_active) values
  ('John Mwangi', '+254700123456', true),
  ('Sarah Akinyi', '+254700234567', true),
  ('David Ochieng', '+254700345678', true),
  ('Grace Wanjiku', '+254700456789', true),
  ('Peter Kamau', '+254700567890', true)
on conflict do nothing;
