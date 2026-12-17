-- e-Way Bill file export: our own business details, party PIN code, per-truck document details,
-- and a view giving each truck's sale lines (quantity loaded at the seller, at the sale rate).
create table public.business_profile (
  id boolean primary key default true check (id),
  trade_name text, gstin text, address text, address2 text, place text, pincode text,
  updated_at timestamptz not null default now()
);
insert into public.business_profile default values;
grant select, update on public.business_profile to authenticated;
grant all on public.business_profile to service_role;
alter table public.business_profile enable row level security;
create policy "staff read" on public.business_profile for select to authenticated using ((select public.is_staff()));
create policy "staff update" on public.business_profile for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create trigger business_profile_touch before update on public.business_profile for each row execute function public.touch_updated_at();

alter table public.parties add column pincode text;
alter table public.deal_trucks
  add column distance_km integer check (distance_km is null or distance_km between 0 and 4000),
  add column eway_doc_no text,
  add column eway_doc_date date,
  add column eway_bill_no text;

create view public.truck_eway_lines with (security_invoker = true) as
select x.truck_id, x.deal_id, x.sort_order, x.product_name, x.hsn_code, x.quantity_unit, x.quantity,
       g.taxable as taxable_amount, case when x.gst_on then x.gst_pct else 0 end as gst_pct, x.gst_type, g.tax as tax_amount
from (
  select t.id as truck_id, d.id as deal_id, 0 as sort_order, c.name as product_name,
         coalesce(nullif(trim(d.s_hsn),''), c.hsn_code) as hsn_code, d.quantity_unit,
         case when weight_unit(d.quantity_unit) then t.supplier_net_kg / quantity_scale(d.quantity_unit) else coalesce(t.supplier_quantity,0) end as quantity,
         round(case when weight_unit(d.quantity_unit) then t.supplier_net_kg * rate_per_kg(d.selling_rate, d.selling_rate_unit)
                    else coalesce(t.supplier_quantity,0) * d.selling_rate end, 2) as gross,
         d.s_gst_applicable as gst_on, d.s_gst_pct as gst_pct, d.s_tax_inclusive as incl, d.s_gst_type::text as gst_type
  from deal_trucks t join deals d on d.id = t.deal_id join commodities c on c.id = d.commodity_id
  union all
  select ti.truck_id, i.deal_id, i.sort_order + 1, c.name,
         coalesce(nullif(trim(i.s_hsn),''), c.hsn_code), i.quantity_unit, coalesce(ti.supplier_quantity,0),
         round(coalesce(ti.supplier_quantity,0) * item_unit_rate(i.selling_rate, i.selling_rate_unit, i.quantity_unit), 2),
         i.s_gst_pct > 0, i.s_gst_pct, i.s_tax_inclusive, d.s_gst_type::text
  from truck_items ti join deal_items i on i.id = ti.deal_item_id join deals d on d.id = i.deal_id join commodities c on c.id = i.commodity_id
) x cross join lateral gst_split(x.gross, x.gst_on, x.gst_pct, x.incl) g(taxable, tax)
where x.quantity > 0;
grant select on public.truck_eway_lines to authenticated;
grant select on public.truck_eway_lines to service_role;
