-- =====================================================================
-- OPTIONAL demo data. Run in a DEV / TEST Supabase project only.
-- Do NOT run on the club's real project: products that have sales can never be deleted.
-- Run AFTER schema.sql. Runs fine in the SQL editor (no login needed).
-- =====================================================================
do $$
declare
  r      record;
  v_cat  uuid;
  v_id   uuid;
begin
  for r in
    select * from (values
      ('Beer',        'Tusker Lager 500ml',  300, 210, 48, 12),
      ('Beer',        'Tusker Malt 500ml',   320, 225, 24, 12),
      ('Beer',        'White Cap 500ml',     300, 210, 36, 12),
      ('Beer',        'Guinness 500ml',      350, 250, 24, 12),
      ('Spirits',     'Gilbeys Gin (tot)',   150,  70, 40, 10),
      ('Spirits',     'Smirnoff Vodka (tot)',150,  75, 40, 10),
      ('Spirits',     'Johnnie Walker Red (tot)', 250, 130, 30, 10),
      ('Soft drinks', 'Coca-Cola 300ml',      80,  45, 60, 12),
      ('Soft drinks', 'Fanta Orange 300ml',   80,  45, 60, 12),
      ('Soft drinks', 'Water 500ml',          50,  25, 60, 12),
      ('Snacks',      'Crisps',               50,  30, 30,  6),
      ('Snacks',      'Nyama Choma (plate)', 600, 380, 20,  5)
    ) as t(cat, pname, price, cost, qty, thr)
  loop
    insert into public.categories (name) values (r.cat) on conflict (name) do nothing;
    select id into v_cat from public.categories where name = r.cat;

    insert into public.products (category_id, name, price, low_stock_threshold)
    values (v_cat, r.pname, r.price, r.thr)
    returning id into v_id;

    insert into public.product_costs (product_id, cost_price) values (v_id, r.cost);

    insert into public.stock_movements (product_id, movement_type, quantity, reason)
    values (v_id, 'opening', r.qty, 'Demo opening stock');
  end loop;
end $$;

insert into public.customers (name, phone) values
  ('Walk-in regular (demo)', '0700000000')
on conflict do nothing;
