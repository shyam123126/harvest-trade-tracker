ALTER TABLE public.deals ALTER COLUMN commodity_id DROP NOT NULL, ALTER COLUMN supplier_id DROP NOT NULL, ALTER COLUMN buyer_id DROP NOT NULL;
CREATE OR REPLACE FUNCTION public.validate_deal_activation() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF new.status NOT IN ('draft','cancelled') AND (TG_OP='INSERT' OR old.status='draft') THEN
    IF new.commodity_id IS NULL THEN RAISE EXCEPTION 'Choose a commodity before confirming the deal'; END IF;
    IF new.supplier_id IS NULL THEN RAISE EXCEPTION 'Choose a supplier before confirming the deal'; END IF;
    IF new.buyer_id IS NULL THEN RAISE EXCEPTION 'Choose a buyer before confirming the deal'; END IF;
    IF new.purchase_rate <= 0 OR new.selling_rate <= 0 THEN RAISE EXCEPTION 'Enter purchase and selling rates before confirming the deal'; END IF;
  END IF;
  RETURN new;
END $$;
CREATE TRIGGER deals_validate_activation BEFORE INSERT OR UPDATE ON public.deals FOR EACH ROW EXECUTE FUNCTION public.validate_deal_activation();
DO $$ DECLARE definition text; BEGIN
  SELECT pg_get_viewdef('public.deal_summary'::regclass,true) INTO definition;
  IF position('JOIN commodities c ON c.id = d.commodity_id' in definition)=0 THEN RAISE EXCEPTION 'Expected commodity join not found'; END IF;
  definition:=replace(definition,'JOIN commodities c ON c.id = d.commodity_id','LEFT JOIN commodities c ON c.id = d.commodity_id');
  definition:=replace(definition,'JOIN parties s ON s.id = d.supplier_id','LEFT JOIN parties s ON s.id = d.supplier_id');
  definition:=replace(definition,'JOIN parties b ON b.id = d.buyer_id','LEFT JOIN parties b ON b.id = d.buyer_id');
  EXECUTE 'CREATE OR REPLACE VIEW public.deal_summary WITH (security_invoker=true) AS ' || definition;
  SELECT pg_get_functiondef('public.create_payment(jsonb,jsonb)'::regprocedure) INTO definition;
  definition:=replace(definition,'if d is null then raise exception ''Deal not found for allocation''; end if;', 'if d is null then raise exception ''Deal not found for allocation''; end if; if d.status = ''draft'' then raise exception ''Confirm the draft deal before allocating a payment''; end if;');
  EXECUTE definition;
  SELECT pg_get_functiondef('public.create_settlement(jsonb)'::regprocedure) INTO definition;
  definition:=replace(definition, 'status <> ''cancelled'' and (v_from', 'status not in (''draft'',''cancelled'') and (v_from');
  definition:=replace(definition, 'status <> ''cancelled'' and (v_to', 'status not in (''draft'',''cancelled'') and (v_to');
  EXECUTE definition;
  SELECT pg_get_functiondef('public.create_adjustment(jsonb)'::regprocedure) INTO definition;
  definition:=replace(definition, 'if d.status = ''cancelled'' then', 'if d.status = ''draft'' then raise exception ''Confirm the draft deal before posting an adjustment''; end if; if d.status = ''cancelled'' then');
  EXECUTE definition;
END $$;