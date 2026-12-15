-- Sample data covers every feature: mixed-commodity deals, counted units, GST, quality parameters, expense sharing,
-- direct settlements (single, truck, split, cancelled), cancelled payment, draft and cancelled deals, opening balance.
CREATE OR REPLACE FUNCTION public.generate_sample_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  sup uuid[] := '{}'; buy uuid[] := '{}'; trn uuid[] := '{}';
  pid uuid; did uuid; tid uuid; r jsonb; t jsonb; e jsonb; s record; amt numeric; ddate date; first_deal uuid;
  maize uuid; paddy uuid; cash uuid := acct('CASH'); bank uuid; v_mode text; n_deals int := 0; n_trucks int := 0; n_pay int := 0;
  dids uuid[] := '{}'; mixed uuid; bagdeal uuid; dual uuid; bags uuid; bag_ok boolean; it_paddy uuid; it_bags uuid; t2 uuid; par uuid; sid uuid; n_set int := 0; n_adj int := 1;
  plist jsonb := '[
    {"n":"Sri Basaveshwara Traders","c":"Davangere","s":"Karnataka","r":"supplier"},
    {"n":"Venkateshwara Agro Suppliers","c":"Nizamabad","s":"Telangana","r":"supplier"},
    {"n":"Raghavendra Grain Merchants","c":"Karimnagar","s":"Telangana","r":"supplier"},
    {"n":"Kongu Poultry Feeds","c":"Namakkal","s":"Tamil Nadu","r":"buyer","ob":45000,"obt":"dr"},
    {"n":"Godavari Rice Exports","c":"Kakinada","s":"Andhra Pradesh","r":"buyer"},
    {"n":"Deccan Starch Industries","c":"Hyderabad","s":"Telangana","r":"buyer"},
    {"n":"Sri Maruthi Roadlines","c":"Davangere","s":"Karnataka","r":"transporter"},
    {"n":"Balaji Lorry Transport","c":"Nizamabad","s":"Telangana","r":"transporter"}]';
  spec jsonb := '[
    {"days":78,"com":"Maize","sup":1,"buy":1,"pr":2150,"pu":"quintal","sr":23800,"su":"mt","from":"Davangere","to":"Namakkal","qty":51000,"sp":1,"br":1,"trp":1,"done":true,
     "trucks":[{"v":"KA17C4521","tr":1,"s":25340,"b":25290,"f":38000,"st":"delivered"},{"v":"KA17D9034","tr":1,"s":26110,"b":26050,"f":39000,"st":"delivered"}],
     "exp":[{"side":"supplier","cat":"Loading","amt":2600},{"side":"supplier","cat":"Hamali","amt":1800},{"side":"buyer","cat":"Unloading","amt":2400},{"side":"other","cat":"Commission","amt":5000}]},
    {"days":61,"com":"Paddy","sup":2,"buy":2,"pr":2280,"pu":"quintal","sr":2420,"su":"quintal","from":"Nizamabad","to":"Kakinada","qty":75000,"sp":1,"br":0.7,"trp":1,"done":false,
     "trucks":[{"v":"TS16UB7712","tr":2,"s":24860,"b":24860,"f":21000,"st":"delivered"},{"v":"TS16UC3308","tr":2,"s":25420,"b":25330,"f":21500,"st":"delivered"},{"v":"AP05TX6641","tr":2,"s":24990,"b":24930,"f":21000,"st":"delivered"}],
     "exp":[{"side":"supplier","cat":"Loading","amt":3600},{"side":"supplier","cat":"Weighbridge","amt":900},{"side":"buyer","cat":"Unloading","amt":3300}]},
    {"days":40,"com":"Maize","sup":3,"buy":3,"pr":21800,"pu":"mt","sr":2290,"su":"quintal","from":"Karimnagar","to":"Hyderabad","qty":53000,"sp":0.5,"br":0.4,"trp":0.5,"done":false,
     "trucks":[{"v":"TS02UD1187","tr":2,"s":27150,"b":27060,"f":16500,"st":"delivered"},{"v":"TS02UE5520","tr":2,"s":26480,"b":26480,"f":16000,"st":"delivered"}],
     "exp":[{"side":"supplier","cat":"Loading","amt":2700},{"side":"buyer","cat":"Unloading","amt":2300}]},
    {"days":19,"com":"Paddy","sup":1,"buy":2,"pr":2310,"pu":"quintal","sr":24500,"su":"mt","from":"Davangere","to":"Kakinada","qty":51000,"sp":0.3,"br":0,"trp":0,"done":false,
     "trucks":[{"v":"KA17F2260","tr":1,"s":25200,"b":25110,"f":36000,"st":"delivered"},{"v":"KA17G7781","tr":1,"s":25640,"f":36500,"st":"in_transit"}],
     "exp":[{"side":"supplier","cat":"Loading","amt":2500}]},
    {"days":6,"com":"Maize","sup":2,"buy":1,"pr":2175,"pu":"quintal","sr":2360,"su":"quintal","from":"Nizamabad","to":"Namakkal","qty":78000,"sp":0.15,"br":0,"trp":0,"done":false,
     "trucks":[{"v":"TS16UF4410","tr":2,"s":26030,"f":41000,"st":"in_transit"},{"v":"TS16UG9052","tr":2,"s":25710,"f":41000,"st":"in_transit"},{"v":"TS16UH3376","tr":1,"s":25980,"f":41500,"st":"loaded"}],
     "exp":[{"side":"supplier","cat":"Loading","amt":3900}]},
    {"days":2,"com":"Maize","sup":3,"buy":3,"pr":21900,"pu":"mt","sr":2300,"su":"quintal","from":"Karimnagar","to":"Hyderabad","qty":50000,"sp":0,"br":0,"trp":0,"done":false,"trucks":[],"exp":[]}]';
begin
  if not (coalesce(auth.role(),'') in ('','service_role') or has_role(auth.uid(),'admin')) then raise exception 'Only administrators can add sample data'; end if;
  if exists(select 1 from parties where is_sample) or exists(select 1 from deals where is_sample) then
    raise exception 'Sample data is already loaded. Remove it before adding it again.'; end if;
  select id into maize from commodities where lower(name) = 'maize' limit 1;
  if maize is null then insert into commodities(name, hsn_code) values ('Maize','1005') returning id into maize; end if;
  select id into paddy from commodities where lower(name) = 'paddy' limit 1;
  if paddy is null then insert into commodities(name, hsn_code) values ('Paddy','1006') returning id into paddy; end if;
  select id into bank from accounts where kind = 'bank' and active order by created_at limit 1;
  v_mode := case when bank is null then 'cash' else 'bank_transfer' end;
  bank := coalesce(bank, cash);

  for r in select * from jsonb_array_elements(plist) loop
    insert into parties(name, city, state, notes, is_sample, contact_person, mobile, opening_balance, opening_balance_type)
    values ((r->>'n') || ' (Sample)', r->>'c', r->>'s', 'Sample party', true, 'Accounts desk', '98480' || lpad((abs(hashtext(r->>'n')) % 100000)::text, 5, '0'),
      coalesce((r->>'ob')::numeric, 0), coalesce(r->>'obt', 'dr')::public.balance_type) returning id into pid;
    insert into party_roles(party_id, role) values (pid, (r->>'r')::public.party_role);
    if r->>'r' = 'supplier' then sup := sup || pid; elsif r->>'r' = 'buyer' then buy := buy || pid; else trn := trn || pid; end if;
  end loop;

  -- starting money, so the sample payments do not push cash below zero
  insert into parties(name, city, notes, is_sample) values ('Proprietor Capital (Sample)', 'Davangere', 'Sample party', true) returning id into pid;
  insert into party_roles(party_id, role) values (pid, 'other');
  perform create_payment(jsonb_build_object('payment_type','other_receipt','party_id',pid,'amount',3000000,
    'payment_date', current_date - 80, 'mode', v_mode, 'account_id', bank, 'remarks', 'Capital introduced', 'is_sample', true), '[]'::jsonb);

  for r in select * from jsonb_array_elements(spec) loop
    ddate := current_date - (r->>'days')::int;
    insert into deals(deal_date, commodity_id, supplier_id, buyer_id, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit,
      loading_location, delivery_location, expected_qty_kg, status, is_sample, remarks, supplier_payment_terms, buyer_payment_terms)
    values (ddate, case when r->>'com' = 'Maize' then maize else paddy end, sup[(r->>'sup')::int], buy[(r->>'buy')::int],
      (r->>'pr')::numeric, (r->>'pu')::public.rate_unit, (r->>'sr')::numeric, (r->>'su')::public.rate_unit,
      r->>'from', r->>'to', (r->>'qty')::numeric, 'confirmed', true, 'Sample deal', 'Within 7 days of loading', 'Within 15 days of delivery')
    returning id into did;
    n_deals := n_deals + 1;
    if first_deal is null then first_deal := did; end if;
    dids := dids || did;

    for t in select * from jsonb_array_elements(r->'trucks') loop
      insert into deal_trucks(deal_id, vehicle_no, transporter_id, lr_no, loading_date, delivery_date, supplier_net_kg, buyer_net_kg, freight_amount, status)
      values (did, t->>'v', trn[(t->>'tr')::int], 'LR' || (1000 + n_trucks)::text, ddate + 1,
        case when t->>'st' = 'delivered' then ddate + 3 end, (t->>'s')::numeric, (t->>'b')::numeric, (t->>'f')::numeric, (t->>'st')::public.truck_status)
      returning id into tid;
      n_trucks := n_trucks + 1;
      amt := round((t->>'f')::numeric * (r->>'trp')::numeric, -2);
      if amt > 0 and t->>'st' = 'delivered' then
        perform create_payment(jsonb_build_object('payment_type','transporter_payment','party_id',trn[(t->>'tr')::int],'amount',amt,
          'payment_date', least(ddate + 5, current_date), 'mode', v_mode, 'account_id', bank, 'remarks', 'Freight ' || (t->>'v'), 'is_sample', true),
          jsonb_build_array(jsonb_build_object('deal_id', did, 'truck_id', tid, 'amount', amt)));
        n_pay := n_pay + 1;
      end if;
    end loop;

    for e in select * from jsonb_array_elements(r->'exp') loop
      insert into deal_expenses(deal_id, side, category_id, expense_date, description, amount)
      values (did, (e->>'side')::public.expense_side,
        coalesce((select id from expense_categories where name = e->>'cat' limit 1), (select id from expense_categories order by name limit 1)),
        ddate + 1, (e->>'cat') || ' charges', (e->>'amt')::numeric);
    end loop;

    select purchase_total, sales_total into s from deal_summary where id = did;
    if (r->>'sp')::numeric > 0 then
      amt := case when (r->>'sp')::numeric >= 1 then s.purchase_total else round(s.purchase_total * (r->>'sp')::numeric, -3) end;
      if amt > 0 then
        perform create_payment(jsonb_build_object('payment_type','supplier_payment','party_id',sup[(r->>'sup')::int],'amount',amt,
          'payment_date', least(ddate + 4, current_date), 'mode', v_mode, 'account_id', bank, 'remarks', 'Against purchase', 'is_sample', true),
          jsonb_build_array(jsonb_build_object('deal_id', did, 'amount', amt)));
        n_pay := n_pay + 1;
      end if;
    end if;
    if (r->>'br')::numeric > 0 then
      amt := case when (r->>'br')::numeric >= 1 then s.sales_total else round(s.sales_total * (r->>'br')::numeric, -3) end;
      if amt > 0 then
        perform create_payment(jsonb_build_object('payment_type','buyer_receipt','party_id',buy[(r->>'buy')::int],'amount',amt,
          'payment_date', least(ddate + 9, current_date), 'mode', v_mode, 'account_id', bank, 'remarks', 'Against sale', 'is_sample', true),
          jsonb_build_array(jsonb_build_object('deal_id', did, 'amount', amt)));
        n_pay := n_pay + 1;
      end if;
    end if;
    if (r->>'done')::boolean then update deals set status = 'completed', is_finalized = true where id = did; end if;
  end loop;

  -- one advance kept on account and one adjustment, so those screens have something to show
  perform create_payment(jsonb_build_object('payment_type','supplier_payment','party_id',sup[3],'amount',100000,
    'payment_date', current_date - 1, 'mode', 'cash', 'account_id', cash, 'remarks', 'Advance for next lot', 'is_sample', true), '[]'::jsonb);
  perform create_adjustment(jsonb_build_object('party_id', buy[2], 'deal_id', (select id from deals where is_sample and buyer_id = buy[2] order by deal_date limit 1),
    'treatment', 'credit', 'amount', 3500, 'adj_date', current_date - 30, 'description', 'Quality discount – moisture above 14%', 'is_sample', true));

  -- ===== Showcase records: one of every feature =====
  -- A commodity counted in bags (not weighed) and quality parameters for Maize
  select id into bags from commodities where lower(name) = 'gunny bags' limit 1;
  if bags is null then insert into commodities(name, hsn_code, quantity_unit) values ('Gunny Bags', '6305', 'bag') returning id into bags; end if;
  bag_ok := not weight_unit((select quantity_unit from commodities where id = bags));
  if not exists(select 1 from commodity_parameters where commodity_id = maize and lower(name) = 'moisture') then
    insert into commodity_parameters(commodity_id, name, unit) values (maize, 'Moisture', '%'); end if;
  if not exists(select 1 from commodity_parameters where commodity_id = maize and lower(name) = 'broken grains') then
    insert into commodity_parameters(commodity_id, name, unit) values (maize, 'Broken grains', '%'); end if;

  -- 1. One deal with several commodities, each with its own unit, rates and GST; mixed loads on each truck
  ddate := current_date - 12;
  insert into deals(deal_date, commodity_id, supplier_id, buyer_id, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit,
    loading_location, delivery_location, expected_qty_kg, status, is_sample, remarks, supplier_payment_terms, buyer_payment_terms, p_invoice_no, p_invoice_date, s_invoice_no, s_invoice_date)
  values (ddate, maize, sup[1], buy[3], 2200, 'quintal', 2390, 'quintal', 'Davangere', 'Hyderabad', 50000, 'confirmed', true,
    'Sample deal – several commodities in one deal', 'Within 7 days of loading', 'Within 15 days of delivery', 'SBT/118', ddate + 1, 'GC/2041', ddate + 3)
  returning id into mixed;
  n_deals := n_deals + 1;
  perform set_deal_items(mixed, jsonb_build_array(
    jsonb_build_object('commodity_id', paddy, 'expected_quantity', 100, 'purchase_rate', 2300, 'purchase_rate_unit', 'quintal',
      'selling_rate', 24800, 'selling_rate_unit', 'mt', 'p_gst_pct', 5, 's_gst_pct', 5, 'p_hsn', '1006', 's_hsn', '1006'))
    || case when bag_ok then jsonb_build_array(jsonb_build_object('commodity_id', bags, 'expected_quantity', 600, 'purchase_rate', 38,
      'selling_rate', 45, 'p_gst_pct', 12, 's_gst_pct', 12, 's_tax_inclusive', true, 'p_hsn', '6305', 's_hsn', '6305')) else '[]'::jsonb end);
  select id into it_paddy from deal_items where deal_id = mixed and commodity_id = paddy;
  select id into it_bags from deal_items where deal_id = mixed and commodity_id = bags;
  -- truck 1: freight by rate on the unloaded weight, borne and paid by us
  insert into deal_trucks(deal_id, vehicle_no, transporter_id, driver_name, driver_mobile, lr_no, loading_date, delivery_date, supplier_net_kg, buyer_net_kg, freight_rate, freight_rate_unit, status, remarks)
  values (mixed, 'KA25AB1432', trn[1], 'Manjunath', '9845012345', 'LR2101', ddate + 1, ddate + 3, 24800, 24730, 150, 'quintal', 'delivered', 'Mixed load')
  returning id into tid;
  insert into truck_items(truck_id, deal_item_id, supplier_quantity, buyer_quantity) values (tid, it_paddy, 60, 59.5);
  if it_bags is not null then insert into truck_items(truck_id, deal_item_id, supplier_quantity, buyer_quantity) values (tid, it_bags, 300, 300); end if;
  -- truck 2: freight is the buyer's cost but we pay the transporter and recover it
  insert into deal_trucks(deal_id, vehicle_no, transporter_id, driver_name, driver_mobile, lr_no, loading_date, delivery_date, supplier_net_kg, buyer_net_kg, freight_rate, freight_rate_unit, status, paid_by, payer)
  values (mixed, 'KA25AC8890', trn[1], 'Suresh', '9845067890', 'LR2102', ddate + 2, ddate + 4, 25150, 25150, 1500, 'mt', 'delivered', 'buyer', 'us')
  returning id into t2;
  insert into truck_items(truck_id, deal_item_id, supplier_quantity, buyer_quantity) values (t2, it_paddy, 40, 40);
  if it_bags is not null then insert into truck_items(truck_id, deal_item_id, supplier_quantity, buyer_quantity) values (t2, it_bags, 300, 298); end if;
  n_trucks := n_trucks + 2;
  -- expenses: shared by all or by chosen commodities, split by value or quantity, with every borne-by / paid-by combination
  insert into deal_expenses(deal_id, side, category_id, expense_date, description, amount, split_basis, share_commodity_ids, paid_by, payer, gst_applicable, gst_pct, invoice_no, invoice_date, payee_party_id)
  select mixed, x.side::public.expense_side, coalesce((select id from expense_categories where name = x.cat limit 1), (select id from expense_categories order by name limit 1)),
    ddate + x.d, x.descr, x.amt, x.basis, x.ids, x.borne, x.payer, x.gst > 0, x.gst, case when x.gst > 0 then 'INV/77' end, case when x.gst > 0 then ddate + x.d end, x.payee
  from (values
    ('supplier', 'Loading',     1, 'Loading – all commodities, split by quantity',   4200::numeric, 'quantity', null::uuid[],            'us',       'us',       0::numeric,  null::uuid),
    ('supplier', 'Hamali',      1, 'Hamali – Paddy only',                            1500,          'value',    array[paddy],            'us',       'us',       0,           null),
    ('supplier', 'Weighbridge', 1, 'Weighbridge – Maize and Paddy, by quantity',      900,          'quantity', array[maize, paddy],     'us',       'supplier', 0,           null),
    ('buyer',    'Unloading',   3, 'Unloading – buyer''s cost, paid by us',          3000,          'value',    null,                    'buyer',    'us',       0,           null),
    ('buyer',    'Labour',      3, 'Labour – seller''s cost, paid by the buyer',     1200,          'value',    null,                    'supplier', 'buyer',    0,           null),
    ('transport','Transportation', 2, 'Toll and halting charges',                    1800,          'quantity', null,                    'us',       'us',       0,           trn[1]),
    ('other',    'Commission',  4, 'Brokerage with GST – all commodities, by value', 6000,          'value',    null,                    'us',       'us',       18,          null)
  ) as x(side, cat, d, descr, amt, basis, ids, borne, payer, gst, payee);
  -- quality parameters agreed and found on both sides
  for par in select id from commodity_parameters where commodity_id = maize and lower(name) in ('moisture', 'broken grains') loop
    insert into deal_parameters(deal_id, parameter_id, side, agreed_value, actual_value)
    select mixed, par, v.side, case when lower(p.name) = 'moisture' then '14' else '2' end,
      case when lower(p.name) = 'moisture' then v.m else v.b end
    from commodity_parameters p, (values ('supplier', '13.6', '1.8'), ('buyer', '14.2', '2.1')) as v(side, m, b) where p.id = par
    on conflict do nothing;
  end loop;
  perform create_payment(jsonb_build_object('payment_type','buyer_receipt','party_id',buy[3],'amount',600000,
    'payment_date', least(ddate + 6, current_date), 'mode', v_mode, 'account_id', bank, 'remarks', 'Part receipt – mixed deal', 'is_sample', true),
    jsonb_build_array(jsonb_build_object('deal_id', mixed, 'amount', 600000)));
  perform create_payment(jsonb_build_object('payment_type','transporter_payment','party_id',trn[1],'amount',30000,
    'payment_date', least(ddate + 5, current_date), 'mode', 'cash', 'account_id', cash, 'remarks', 'Freight advance KA25AB1432', 'is_sample', true),
    jsonb_build_array(jsonb_build_object('deal_id', mixed, 'truck_id', tid, 'amount', 30000)));
  -- one payment spread over two deals of the same supplier
  perform create_payment(jsonb_build_object('payment_type','supplier_payment','party_id',sup[1],'amount',450000,
    'payment_date', least(ddate + 7, current_date), 'mode', v_mode, 'account_id', bank, 'remarks', 'One payment against two deals', 'is_sample', true),
    jsonb_build_array(jsonb_build_object('deal_id', dids[4], 'amount', 200000), jsonb_build_object('deal_id', mixed, 'amount', 250000)));
  n_pay := n_pay + 3;

  -- 2. A deal in a counted unit (bags) with GST, inter-state sale and invoice numbers
  if bag_ok then
    ddate := current_date - 15;
    insert into deals(deal_date, commodity_id, supplier_id, buyer_id, purchase_rate, selling_rate, loading_location, delivery_location, expected_quantity, status, is_sample, remarks,
      p_gst_applicable, p_gst_pct, p_hsn, p_invoice_no, p_invoice_date, s_gst_applicable, s_gst_pct, s_gst_type, s_hsn, s_invoice_no, s_invoice_date)
    values (ddate, bags, sup[2], buy[1], 38, 44, 'Nizamabad', 'Namakkal', 5000, 'confirmed', true, 'Sample deal – counted in bags with GST',
      true, 12, '6305', 'VAS/342', ddate + 1, true, 12, 'inter', '6305', 'GC/2038', ddate + 3)
    returning id into bagdeal;
    insert into deal_trucks(deal_id, vehicle_no, transporter_id, lr_no, loading_date, delivery_date, supplier_quantity, buyer_quantity, freight_amount, status)
    values (bagdeal, 'TS16UK2204', trn[2], 'LR2103', ddate + 1, ddate + 3, 5000, 4980, 9000, 'delivered');
    n_deals := n_deals + 1; n_trucks := n_trucks + 1;
    select purchase_total into amt from deal_summary where id = bagdeal;
    perform create_payment(jsonb_build_object('payment_type','supplier_payment','party_id',sup[2],'amount',amt,
      'payment_date', least(ddate + 4, current_date), 'mode', v_mode, 'account_id', bank, 'remarks', 'Bags – paid in full with GST', 'is_sample', true),
      jsonb_build_array(jsonb_build_object('deal_id', bagdeal, 'amount', amt)));
    n_pay := n_pay + 1;
  end if;

  -- 3. A party that is a buyer elsewhere acts as the seller here, and is paid directly by this deal's buyer
  ddate := current_date - 9;
  insert into deals(deal_date, commodity_id, supplier_id, buyer_id, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit,
    loading_location, delivery_location, expected_qty_kg, status, is_sample, remarks)
  values (ddate, paddy, buy[2], buy[3], 2290, 'quintal', 2440, 'quintal', 'Kakinada', 'Hyderabad', 25000, 'confirmed', true, 'Sample deal – our buyer is the seller here')
  returning id into dual;
  insert into deal_trucks(deal_id, vehicle_no, transporter_id, lr_no, loading_date, delivery_date, supplier_net_kg, buyer_net_kg, freight_amount, status)
  values (dual, 'AP05TY2217', trn[2], 'LR2104', ddate + 1, ddate + 2, 25000, 24950, 18000, 'delivered');
  n_deals := n_deals + 1; n_trucks := n_trucks + 1;
  perform create_settlement(jsonb_build_object('from_party_id', buy[3], 'to_party_id', buy[2], 'from_deal_id', dual, 'to_deal_id', dual, 'amount', 300000,
    'settlement_date', least(ddate + 4, current_date), 'description', 'Buyer paid the seller directly', 'reference', 'NEFT 88214', 'is_sample', true));
  -- a buyer pays a transporter's truck freight directly
  select t.id into tid from deal_trucks t where t.deal_id = dids[4] and t.vehicle_no = 'KA17F2260';
  perform create_settlement(jsonb_build_object('from_party_id', buy[2], 'to_party_id', trn[1], 'from_deal_id', dids[4], 'to_deal_id', dids[4], 'to_truck_id', tid, 'amount', 20000,
    'settlement_date', least(current_date - 14, current_date), 'description', 'Buyer paid the lorry freight at unloading', 'is_sample', true));
  -- one direct payment split over two of the payer's deals
  perform create_settlement_batch(jsonb_build_object('from_party_id', buy[3], 'to_party_id', sup[3], 'amount', 150000, 'settlement_date', current_date - 3,
    'description', 'Buyer paid our supplier directly against two deals', 'client_ref', gen_random_uuid(), 'is_sample', true),
    jsonb_build_array(jsonb_build_object('deal_id', dids[3], 'amount', 100000), jsonb_build_object('deal_id', mixed, 'amount', 50000)),
    jsonb_build_array(jsonb_build_object('deal_id', dids[3], 'amount', 150000)));
  -- a direct payment entered against the wrong deal and cancelled
  sid := create_settlement(jsonb_build_object('from_party_id', buy[3], 'to_party_id', buy[2], 'from_deal_id', dual, 'to_deal_id', dual, 'amount', 25000,
    'settlement_date', current_date - 2, 'description', 'Entered by mistake', 'is_sample', true));
  perform cancel_settlement(sid, 'Entered against the wrong deal');
  select count(*) into n_set from party_settlements where is_sample;

  -- 4. A cancelled receipt, a draft deal still being filled in, and a cancelled deal
  pid := create_payment(jsonb_build_object('payment_type','buyer_receipt','party_id',buy[1],'amount',50000,
    'payment_date', current_date - 4, 'mode', 'cash', 'account_id', cash, 'remarks', 'Entered twice by mistake', 'is_sample', true), '[]'::jsonb);
  perform cancel_payment(pid, 'Duplicate entry');
  n_pay := n_pay + 1;
  insert into deals(deal_date, commodity_id, supplier_id, purchase_rate, selling_rate, loading_location, expected_qty_kg, status, is_sample, remarks)
  values (current_date, maize, sup[2], 0, 0, 'Nizamabad', 40000, 'draft', true, 'Sample draft – buyer and rates still to be agreed');
  insert into deals(deal_date, commodity_id, supplier_id, buyer_id, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit, loading_location, delivery_location, expected_qty_kg, status, is_sample, remarks)
  values (current_date - 25, maize, sup[2], buy[1], 2160, 'quintal', 2330, 'quintal', 'Nizamabad', 'Namakkal', 30000, 'confirmed', true, 'Sample deal – cancelled before loading')
  returning id into did;
  update deals set status = 'cancelled' where id = did;
  n_deals := n_deals + 2;

  -- a second adjustment: a debit to a supplier
  perform create_adjustment(jsonb_build_object('party_id', sup[2], 'deal_id', dids[5], 'treatment', 'debit', 'amount', 2000,
    'adj_date', current_date - 3, 'description', 'Penalty for late loading', 'is_sample', true));
  n_adj := n_adj + 1;
  return jsonb_build_object('parties', jsonb_array_length(plist) + 1, 'deals', n_deals, 'trucks', n_trucks, 'payments', n_pay + 2, 'adjustments', n_adj, 'settlements', n_set);
end $function$;

CREATE OR REPLACE FUNCTION public.remove_sample_data()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (coalesce(auth.role(),'') in ('','service_role') or has_role(auth.uid(),'admin')) then raise exception 'Only admins can remove sample data'; end if;
  if exists(select 1 from payments where not is_sample and party_id in (select id from parties where is_sample))
     or exists(select 1 from deals where not is_sample and (supplier_id in (select id from parties where is_sample) or buyer_id in (select id from parties where is_sample)))
     or exists(select 1 from adjustments where not is_sample and party_id in (select id from parties where is_sample) and deal_id is null) then
    raise exception 'Some of your own deals or payments use a sample party. Remove or change those first.';
  end if;
  create temp table _sample_settlements on commit drop as
    select id from party_settlements where is_sample
      or from_party_id in (select id from parties where is_sample) or to_party_id in (select id from parties where is_sample)
      or from_deal_id in (select id from deals where is_sample) or to_deal_id in (select id from deals where is_sample);
  create temp table _sample_entries on commit drop as
    select id from journal_entries where
      deal_id in (select id from deals where is_sample) or payment_id in (select id from payments where is_sample)
      or (source_type='opening' and source_id in (select id from parties where is_sample))
      or (source_type='adjustment' and source_id in (select id from adjustments where is_sample or deal_id in (select id from deals where is_sample)))
      or (source_type in ('settlement','settlement_out') and source_id in (select id from _sample_settlements));
  perform set_config('app.allow_journal_update','on',true);
  alter table journal_lines disable trigger journal_lines_guard;
  alter table journal_entries disable trigger journal_entries_guard;
  delete from journal_lines where entry_id in (select id from _sample_entries);
  delete from journal_entries where id in (select id from _sample_entries);
  alter table journal_lines enable trigger journal_lines_guard;
  alter table journal_entries enable trigger journal_entries_guard;
  delete from adjustments where is_sample or deal_id in (select id from deals where is_sample);
  delete from party_settlements where id in (select id from _sample_settlements);
  delete from payments where is_sample;
  alter table deals disable trigger deals_bd;
  alter table deal_trucks disable trigger trucks_post;
  alter table deal_expenses disable trigger expenses_post;
  alter table deal_items disable trigger deal_items_post;
  alter table truck_items disable trigger truck_items_post;
  delete from deals where is_sample;
  alter table deals enable trigger deals_bd;
  alter table deal_trucks enable trigger trucks_post;
  alter table deal_expenses enable trigger expenses_post;
  alter table deal_items enable trigger deal_items_post;
  alter table truck_items enable trigger truck_items_post;
  delete from parties where is_sample;
  -- numbering restarts only where nothing real is left
  if not exists(select 1 from deals) then delete from number_counters where scope like 'DL/%'; end if;
  if not exists(select 1 from payments) then delete from number_counters where scope like 'PY/%' or scope like 'RC/%'; end if;
  if not exists(select 1 from party_settlements) then delete from number_counters where scope like 'ST/%'; end if;
  if not exists(select 1 from adjustments) then delete from number_counters where scope like 'AJ/%'; end if;
  if not exists(select 1 from journal_entries) then delete from number_counters where scope like 'JV/%'; end if;
end $function$;
