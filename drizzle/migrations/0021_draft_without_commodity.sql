create or replace function public.guard_deal_quantity_unit()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
 if TG_OP='INSERT' then
   new.quantity_unit := coalesce((select quantity_unit from commodities where id=new.commodity_id), nullif(btrim(new.quantity_unit),''), 'quintal');
 elsif new.quantity_unit is distinct from old.quantity_unit and exists(select 1 from deal_trucks where deal_id=old.id) then raise exception 'The measuring unit cannot change after quantities or trucks are recorded';
 end if;
 return new;
end $function$;