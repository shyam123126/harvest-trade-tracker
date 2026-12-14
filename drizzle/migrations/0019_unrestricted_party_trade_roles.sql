CREATE OR REPLACE FUNCTION public.deals_before_ins() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if new.deal_no is null then new.deal_no := public.next_number('DL', new.deal_date); end if;
  return new;
end $$;
DO $migration$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('public.create_payment(jsonb,jsonb)'::regprocedure) INTO definition;
  IF position('raise exception ''This party is not set up as a %''' in definition) = 0 THEN
    RAISE EXCEPTION 'Expected payment role validation was not found';
  END IF;
  definition := replace(definition, '  if need_role is not null and not exists(select 1 from party_roles where party_id = p.party_id and role = need_role) then
    raise exception ''This party is not set up as a %'', need_role; end if;', '  -- Party categories do not restrict payments; allocation membership remains enforced.');
  EXECUTE definition;
END $migration$;