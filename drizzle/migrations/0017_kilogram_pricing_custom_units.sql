alter type public.rate_unit add value if not exists 'kg';
create or replace function public.rate_per_kg(_rate numeric, _unit public.rate_unit) returns numeric
language sql immutable as $$ select _rate / case _unit::text when 'quintal' then 100 when 'kg' then 1 else 1000 end $$;
alter table public.commodities drop constraint if exists commodities_quantity_unit_check;
alter table public.commodities add constraint commodities_quantity_unit_check check(length(btrim(quantity_unit)) > 0);
alter table public.deals drop constraint if exists deals_quantity_unit_check;
alter table public.deals add constraint deals_quantity_unit_check check(length(btrim(quantity_unit)) > 0);