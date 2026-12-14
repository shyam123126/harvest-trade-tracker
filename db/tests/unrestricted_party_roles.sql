-- All test rows roll back inside the exception block, including posting entries.
DO $$
DECLARE a uuid; b uuid; c uuid; commodity uuid; cash uuid; d uuid; reversed uuid; pid uuid; kind text;
BEGIN
  BEGIN
    SELECT id INTO commodity FROM public.commodities ORDER BY id LIMIT 1;
    SELECT id INTO cash FROM public.accounts WHERE code = 'CASH';
    IF commodity IS NULL OR cash IS NULL THEN RAISE EXCEPTION 'Starter records missing'; END IF;
    INSERT INTO public.parties(name) VALUES ('Role regression A') RETURNING id INTO a;
    INSERT INTO public.parties(name) VALUES ('Role regression B') RETURNING id INTO b;
    INSERT INTO public.parties(name) VALUES ('Role regression no category') RETURNING id INTO c;
    INSERT INTO public.party_roles(party_id,role) VALUES (a,'buyer'), (b,'supplier');
    INSERT INTO public.deals(commodity_id,supplier_id,buyer_id,purchase_rate,selling_rate)
      VALUES (commodity,a,b,100,110) RETURNING id INTO d;
    INSERT INTO public.deals(commodity_id,supplier_id,buyer_id,purchase_rate,selling_rate)
      VALUES (commodity,b,a,100,110) RETURNING id INTO reversed;
    INSERT INTO public.deals(commodity_id,supplier_id,buyer_id,purchase_rate,selling_rate)
      VALUES (commodity,c,a,100,110);
    IF d IS NULL OR reversed IS NULL THEN RAISE EXCEPTION 'Either trading side must save'; END IF;
    FOREACH kind IN ARRAY ARRAY['supplier_payment','buyer_receipt','transporter_payment','other_payment','other_receipt'] LOOP
      pid := public.create_payment(jsonb_build_object('payment_type',kind,'party_id',c,'amount',1,'account_id',cash,'mode','cash'));
      IF pid IS NULL THEN RAISE EXCEPTION 'Uncategorised payment % did not save', kind; END IF;
    END LOOP;
    pid := public.create_payment(jsonb_build_object('payment_type','supplier_payment','party_id',a,'amount',1,'account_id',cash,'mode','cash'),jsonb_build_array(jsonb_build_object('deal_id',d,'amount',1)));
    IF pid IS NULL THEN RAISE EXCEPTION 'Cross-category allocated payment failed'; END IF;
    BEGIN
      PERFORM public.create_payment(jsonb_build_object('payment_type','supplier_payment','party_id',b,'amount',1,'account_id',cash,'mode','cash'),jsonb_build_array(jsonb_build_object('deal_id',d,'amount',1)));
      RAISE EXCEPTION 'Unrelated deal allocation was accepted';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'Deal % does not belong to this supplier' THEN RAISE; END IF;
    END;
    RAISE EXCEPTION USING ERRCODE='P9001', MESSAGE='PASS: unrestricted parties and allocation ownership';
  EXCEPTION WHEN SQLSTATE 'P9001' THEN
    RAISE NOTICE '% (all test rows rolled back)', SQLERRM;
  END;
END $$;
