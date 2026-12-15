-- Kilograms added to a truck's own chargeable loading weight to get the weighed load of all its weight commodities:
-- the seller-side deductions plus the other weight commodities carried (their chargeable load and deductions).
CREATE FUNCTION public.truck_freight_added_kg(_truck uuid) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  select public.truck_extra_kg(_truck, 'supplier')
    + coalesce((select sum(x.quantity) from truck_deductions x join deal_trucks t on t.id = x.truck_id join deals d on d.id = t.deal_id
        where x.truck_id = _truck and x.side = 'supplier' and x.deal_item_id is null and weight_unit(d.quantity_unit)), 0)
    + coalesce((select sum(x.quantity * quantity_scale(i.quantity_unit)) from truck_deductions x join deal_items i on i.id = x.deal_item_id
        where x.truck_id = _truck and x.side = 'supplier' and weight_unit(i.quantity_unit)), 0)
$$;
REVOKE EXECUTE ON FUNCTION public.truck_freight_added_kg(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.truck_freight_added_kg(uuid) TO authenticated, service_role;

-- Freight by rate is charged on the weight typed for freight, else on the seller's weighed quantity before deductions.
CREATE OR REPLACE FUNCTION public.truck_freight_from_rate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.freight_rate is not null then
    new.freight_amount := round(
      new.freight_rate * coalesce(new.freight_qty_kg, coalesce(new.supplier_net_kg, 0) + truck_freight_added_kg(new.id))
      / quantity_scale(new.freight_rate_unit::text), 2);
  end if;
  return new;
end $function$;

-- A changed deduction changes the weighed quantity, so the truck's freight is worked out again.
CREATE FUNCTION public.trg_truck_deduction_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
begin
  update deal_trucks set updated_at = now() where id = case when tg_op = 'DELETE' then old.truck_id else new.truck_id end;
  return null;
end $$;
REVOKE EXECUTE ON FUNCTION public.trg_truck_deduction_changed() FROM public, anon, authenticated;
CREATE TRIGGER truck_deductions_post AFTER INSERT OR UPDATE OR DELETE ON public.truck_deductions FOR EACH ROW EXECUTE FUNCTION public.trg_truck_deduction_changed();

CREATE OR REPLACE VIEW public.truck_summary WITH (security_invoker = true) AS
 SELECT t.id,
    t.deal_id,
    t.vehicle_no,
    t.transporter_id,
    t.driver_name,
    t.driver_mobile,
    t.lr_no,
    t.loading_date,
    t.delivery_date,
    t.supplier_net_kg,
    t.buyer_net_kg,
    t.freight_amount,
    t.status,
    t.remarks,
    t.created_at,
    t.updated_at,
    t.freight_rate,
    t.freight_rate_unit,
    p.name AS transporter_name,
        CASE
            WHEN t.buyer_net_kg IS NULL THEN NULL::numeric
            ELSE t.supplier_net_kg - t.buyer_net_kg
        END AS shortage_kg,
        CASE
            WHEN t.buyer_net_kg IS NULL OR t.supplier_net_kg = 0::numeric THEN NULL::numeric
            ELSE round((t.supplier_net_kg - t.buyer_net_kg) / t.supplier_net_kg * 100::numeric, 2)
        END AS shortage_pct,
    COALESCE(( SELECT sum(a.amount) AS sum
           FROM payment_allocations a
             JOIN payments py ON py.id = a.payment_id
          WHERE a.truck_id = t.id AND py.status = 'posted'::text), 0::numeric) + COALESCE(( SELECT sum(s.amount) AS sum
           FROM party_settlements s
          WHERE s.to_truck_id = t.id AND s.status = 'posted'::text), 0::numeric) - COALESCE(( SELECT sum(s.amount) AS sum
           FROM party_settlements s
          WHERE s.from_truck_id = t.id AND s.status = 'posted'::text), 0::numeric) AS freight_paid,
    t.freight_qty_kg,
    t.paid_by,
    t.payer,
    t.supplier_quantity,
    t.buyer_quantity,
        CASE
            WHEN t.buyer_quantity IS NULL THEN NULL::numeric
            ELSE COALESCE(t.supplier_quantity, 0::numeric) - t.buyer_quantity
        END AS shortage_quantity,
    t.transport_by,
    COALESCE(t.supplier_net_kg, 0::numeric) + truck_freight_added_kg(t.id) AS freight_default_kg
   FROM deal_trucks t
     LEFT JOIN parties p ON p.id = t.transporter_id;