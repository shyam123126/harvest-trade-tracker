-- Several commodities per deal. The deal's own columns stay as commodity #1;
-- deal_items holds the additional commodities and truck_items their load on each truck.

CREATE TABLE public.deal_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  commodity_id uuid NOT NULL REFERENCES public.commodities(id),
  quantity_unit text NOT NULL DEFAULT 'quintal',
  expected_quantity numeric,
  purchase_rate numeric NOT NULL DEFAULT 0,
  purchase_rate_unit text,
  selling_rate numeric NOT NULL DEFAULT 0,
  selling_rate_unit text,
  p_gst_pct numeric NOT NULL DEFAULT 0,
  p_tax_inclusive boolean NOT NULL DEFAULT false,
  p_hsn text,
  s_gst_pct numeric NOT NULL DEFAULT 0,
  s_tax_inclusive boolean NOT NULL DEFAULT false,
  s_hsn text,
  sort_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deal_items_deal_id_idx ON public.deal_items (deal_id, sort_order);
CREATE INDEX deal_items_commodity_id_idx ON public.deal_items (commodity_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_items TO authenticated;
GRANT ALL ON public.deal_items TO service_role;
ALTER TABLE public.deal_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read" ON public.deal_items FOR SELECT TO authenticated USING ((select public.is_staff()));
CREATE POLICY "staff insert" ON public.deal_items FOR INSERT TO authenticated WITH CHECK ((select public.is_staff()));
CREATE POLICY "staff update" ON public.deal_items FOR UPDATE TO authenticated USING ((select public.is_staff())) WITH CHECK ((select public.is_staff()));
CREATE POLICY "staff delete" ON public.deal_items FOR DELETE TO authenticated USING ((select public.is_staff()));

CREATE TABLE public.truck_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  truck_id uuid NOT NULL REFERENCES public.deal_trucks(id) ON DELETE CASCADE,
  deal_item_id uuid NOT NULL REFERENCES public.deal_items(id) ON DELETE CASCADE,
  supplier_quantity numeric NOT NULL DEFAULT 0,
  buyer_quantity numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (truck_id, deal_item_id)
);
CREATE INDEX truck_items_deal_item_id_idx ON public.truck_items (deal_item_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.truck_items TO authenticated;
GRANT ALL ON public.truck_items TO service_role;
ALTER TABLE public.truck_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read" ON public.truck_items FOR SELECT TO authenticated USING ((select public.is_staff()));
CREATE POLICY "staff insert" ON public.truck_items FOR INSERT TO authenticated WITH CHECK ((select public.is_staff()));
CREATE POLICY "staff update" ON public.truck_items FOR UPDATE TO authenticated USING ((select public.is_staff())) WITH CHECK ((select public.is_staff()));
CREATE POLICY "staff delete" ON public.truck_items FOR DELETE TO authenticated USING ((select public.is_staff()));

-- Rate for one of the commodity's own units (weight commodities may be priced per kg, quintal or MT).
CREATE FUNCTION public.item_unit_rate(_rate numeric, _rate_unit text, _unit text) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  select case when weight_unit(_unit) then _rate * quantity_scale(_unit) / quantity_scale(coalesce(nullif(_rate_unit,''), _unit)) else _rate end
$$;

CREATE FUNCTION public.deal_item_quantity(_item uuid, _side text, _paired boolean DEFAULT false) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  select coalesce(sum(case _side when 'supplier' then ti.supplier_quantity else ti.buyer_quantity end),0)
  from truck_items ti join deal_trucks t on t.id = ti.truck_id
  where ti.deal_item_id = _item and t.status <> 'cancelled' and (not _paired or ti.buyer_quantity is not null)
$$;

CREATE FUNCTION public.deal_item_amount(_item uuid, _side text) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  select round(deal_item_quantity(i.id, _side) * case _side
    when 'supplier' then item_unit_rate(i.purchase_rate, i.purchase_rate_unit, i.quantity_unit)
    else item_unit_rate(i.selling_rate, i.selling_rate_unit, i.quantity_unit) end, 2)
  from deal_items i where i.id = _item
$$;

CREATE FUNCTION public.deal_extra_totals(_deal uuid)
RETURNS TABLE(p_gross numeric, p_taxable numeric, p_tax numeric, s_gross numeric, s_taxable numeric, s_tax numeric, est_margin numeric, item_count bigint)
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  select coalesce(sum(x.pa),0), coalesce(sum(pg.taxable),0), coalesce(sum(pg.tax),0),
         coalesce(sum(x.sa),0), coalesce(sum(sg.taxable),0), coalesce(sum(sg.tax),0),
         coalesce(sum(round(coalesce(x.expected_quantity,0) * (item_unit_rate(x.selling_rate, x.selling_rate_unit, x.quantity_unit) - item_unit_rate(x.purchase_rate, x.purchase_rate_unit, x.quantity_unit)),2)),0),
         count(*)
  from (select i.*, deal_item_amount(i.id,'supplier') as pa, deal_item_amount(i.id,'buyer') as sa from deal_items i where i.deal_id = _deal) x
  cross join lateral gst_split(x.pa, x.p_gst_pct > 0, x.p_gst_pct, x.p_tax_inclusive) pg(taxable, tax)
  cross join lateral gst_split(x.sa, x.s_gst_pct > 0, x.s_gst_pct, x.s_tax_inclusive) sg(taxable, tax)
$$;

CREATE FUNCTION public.deal_extra_note(_deal uuid, _side text) RETURNS text
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  select coalesce(string_agg(' + ' || c.name || ' ' || deal_item_quantity(i.id,_side) || ' ' || i.quantity_unit || ' × ' ||
    case _side when 'supplier' then i.purchase_rate else i.selling_rate end, '' order by i.sort_order, i.created_at), '')
  from deal_items i join commodities c on c.id = i.commodity_id where i.deal_id = _deal
$$;

CREATE FUNCTION public.deal_commodity_names(_deal uuid) RETURNS text
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  select string_agg(x.name, ' + ' order by x.o1, x.o2, x.o3) from (
    select c.name, 0 as o1, 0 as o2, d.created_at as o3 from deals d join commodities c on c.id = d.commodity_id where d.id = _deal
    union all
    select c.name, 1, i.sort_order, i.created_at from deal_items i join commodities c on c.id = i.commodity_id where i.deal_id = _deal) x
$$;

-- Kilograms of the additional weight commodities on a truck (freight by rate follows total weight).
CREATE FUNCTION public.truck_extra_kg(_truck uuid, _side text) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  select coalesce(sum(coalesce(case _side when 'supplier' then ti.supplier_quantity else ti.buyer_quantity end,0) * quantity_scale(i.quantity_unit)),0)
  from truck_items ti join deal_items i on i.id = ti.deal_item_id
  where ti.truck_id = _truck and weight_unit(i.quantity_unit)
$$;

CREATE OR REPLACE FUNCTION public.truck_freight_from_rate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
begin
  if new.freight_rate is not null then
    new.freight_amount := round(
      new.freight_rate * coalesce(new.freight_qty_kg, coalesce(new.buyer_net_kg, 0) + truck_extra_kg(new.id, 'buyer'))
      / quantity_scale(new.freight_rate_unit::text), 2);
  end if;
  return new;
end $$;

CREATE FUNCTION public.guard_deal_item() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
declare st public.deal_status;
begin
  if TG_OP = 'INSERT' or new.commodity_id is distinct from old.commodity_id then
    if TG_OP = 'UPDATE' and exists(select 1 from truck_items where deal_item_id = old.id and (supplier_quantity <> 0 or coalesce(buyer_quantity,0) <> 0)) then
      raise exception 'The commodity cannot change after truck quantities are recorded for it';
    end if;
    new.quantity_unit := coalesce((select quantity_unit from commodities where id = new.commodity_id), 'quintal');
  else
    new.quantity_unit := old.quantity_unit;
  end if;
  if weight_unit(new.quantity_unit) then
    if coalesce(new.purchase_rate_unit,'') not in ('kg','quintal','mt') then new.purchase_rate_unit := new.quantity_unit; end if;
    if coalesce(new.selling_rate_unit,'') not in ('kg','quintal','mt') then new.selling_rate_unit := new.quantity_unit; end if;
  else
    new.purchase_rate_unit := new.quantity_unit; new.selling_rate_unit := new.quantity_unit;
  end if;
  select status into st from deals where id = new.deal_id;
  if st not in ('draft','cancelled') and (new.purchase_rate <= 0 or new.selling_rate <= 0) then
    raise exception 'Enter purchase and selling rates for every commodity';
  end if;
  new.updated_at := now();
  return new;
end $$;

CREATE FUNCTION public.trg_deal_item_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
begin
  perform sync_deal_postings(case when tg_op = 'DELETE' then old.deal_id else new.deal_id end);
  return null;
end $$;

CREATE FUNCTION public.guard_truck_item() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
begin
  if not exists(select 1 from deal_trucks t join deal_items i on i.deal_id = t.deal_id where t.id = new.truck_id and i.id = new.deal_item_id) then
    raise exception 'This commodity does not belong to the truck''s deal';
  end if;
  if new.supplier_quantity < 0 or coalesce(new.buyer_quantity,0) < 0 then raise exception 'Quantities cannot be negative'; end if;
  new.updated_at := now();
  return new;
end $$;

-- Touching the truck recalculates its freight and re-posts the deal.
CREATE FUNCTION public.trg_truck_item_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
begin
  update deal_trucks set updated_at = now() where id = case when tg_op = 'DELETE' then old.truck_id else new.truck_id end;
  return null;
end $$;

CREATE TRIGGER deal_items_guard BEFORE INSERT OR UPDATE ON public.deal_items FOR EACH ROW EXECUTE FUNCTION public.guard_deal_item();
CREATE TRIGGER deal_items_post AFTER INSERT OR UPDATE OR DELETE ON public.deal_items FOR EACH ROW EXECUTE FUNCTION public.trg_deal_item_changed();
CREATE TRIGGER audit_deal_items AFTER INSERT OR UPDATE OR DELETE ON public.deal_items FOR EACH ROW EXECUTE FUNCTION public.trg_audit();
CREATE TRIGGER truck_items_guard BEFORE INSERT OR UPDATE ON public.truck_items FOR EACH ROW EXECUTE FUNCTION public.guard_truck_item();
CREATE TRIGGER truck_items_post AFTER INSERT OR UPDATE OR DELETE ON public.truck_items FOR EACH ROW EXECUTE FUNCTION public.trg_truck_item_changed();
CREATE TRIGGER audit_truck_items AFTER INSERT OR UPDATE OR DELETE ON public.truck_items FOR EACH ROW EXECUTE FUNCTION public.trg_audit();

CREATE OR REPLACE FUNCTION public.validate_deal_activation() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF new.status NOT IN ('draft','cancelled') AND (TG_OP='INSERT' OR old.status='draft') THEN
    IF new.commodity_id IS NULL THEN RAISE EXCEPTION 'Choose a commodity before confirming the deal'; END IF;
    IF new.supplier_id IS NULL THEN RAISE EXCEPTION 'Choose a supplier before confirming the deal'; END IF;
    IF new.buyer_id IS NULL THEN RAISE EXCEPTION 'Choose a buyer before confirming the deal'; END IF;
    IF new.purchase_rate <= 0 OR new.selling_rate <= 0 THEN RAISE EXCEPTION 'Enter purchase and selling rates before confirming the deal'; END IF;
    IF EXISTS (SELECT 1 FROM deal_items WHERE deal_id = new.id AND (purchase_rate <= 0 OR selling_rate <= 0)) THEN
      RAISE EXCEPTION 'Enter purchase and selling rates for every commodity before confirming the deal'; END IF;
  END IF;
  RETURN new;
END $$;

CREATE OR REPLACE VIEW public.deal_summary WITH (security_invoker=true) AS
 WITH tk AS (
         SELECT deal_trucks.deal_id,
            count(*) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status) AS truck_count,
            count(*) FILTER (WHERE deal_trucks.status = 'delivered'::truck_status) AS delivered_trucks,
            count(*) FILTER (WHERE deal_trucks.status = 'in_transit'::truck_status) AS in_transit_trucks,
            COALESCE(sum(deal_trucks.supplier_net_kg) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status), 0::numeric) AS loaded_kg,
            COALESCE(sum(deal_trucks.buyer_net_kg) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status), 0::numeric) AS delivered_kg,
            COALESCE(sum(deal_trucks.supplier_net_kg - deal_trucks.buyer_net_kg) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status AND deal_trucks.buyer_net_kg IS NOT NULL), 0::numeric) AS shortage_kg,
            COALESCE(sum(deal_trucks.supplier_net_kg) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status AND deal_trucks.buyer_net_kg IS NOT NULL), 0::numeric) AS loaded_kg_of_delivered,
            COALESCE(sum(deal_trucks.freight_amount) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status), 0::numeric) AS freight_total,
            COALESCE(sum(deal_trucks.freight_amount) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status AND deal_trucks.paid_by = 'supplier'::text AND deal_trucks.payer <> 'supplier'::text), 0::numeric) - COALESCE(sum(deal_trucks.freight_amount) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status AND deal_trucks.payer = 'supplier'::text AND deal_trucks.paid_by <> 'supplier'::text), 0::numeric) AS supplier_freight_recovery,
            COALESCE(sum(deal_trucks.freight_amount) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status AND deal_trucks.paid_by = 'buyer'::text AND deal_trucks.payer <> 'buyer'::text), 0::numeric) - COALESCE(sum(deal_trucks.freight_amount) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status AND deal_trucks.payer = 'buyer'::text AND deal_trucks.paid_by <> 'buyer'::text), 0::numeric) AS buyer_freight_recovery,
            COALESCE(sum(deal_trucks.freight_amount) FILTER (WHERE deal_trucks.status <> 'cancelled'::truck_status AND deal_trucks.payer = 'us'::text), 0::numeric) AS freight_we_owe
           FROM deal_trucks
          GROUP BY deal_trucks.deal_id
        ), ex AS (
         SELECT e.deal_id,
            COALESCE(sum(g.taxable) FILTER (WHERE e.side = 'supplier'::expense_side AND e.paid_by = 'us'::text), 0::numeric) AS loading_exp,
            COALESCE(sum(g.taxable) FILTER (WHERE e.side = 'buyer'::expense_side AND e.paid_by = 'us'::text), 0::numeric) AS unloading_exp,
            COALESCE(sum(g.taxable) FILTER (WHERE e.side = 'transport'::expense_side AND e.paid_by = 'us'::text), 0::numeric) AS transport_exp_other,
            COALESCE(sum(g.taxable) FILTER (WHERE e.side = 'other'::expense_side AND e.paid_by = 'us'::text), 0::numeric) AS other_exp,
            COALESCE(sum(g.taxable + g.tax) FILTER (WHERE e.payer = 'us'::text), 0::numeric) AS expense_payable,
            COALESCE(sum(g.taxable + g.tax) FILTER (WHERE e.side = 'supplier'::expense_side), 0::numeric) AS supplier_side_exp_total,
            COALESCE(sum(g.taxable + g.tax) FILTER (WHERE e.side = 'buyer'::expense_side), 0::numeric) AS buyer_side_exp_total,
            COALESCE(sum(g.taxable + g.tax) FILTER (WHERE e.paid_by = 'supplier'::text AND e.payer <> 'supplier'::text), 0::numeric) - COALESCE(sum(g.taxable + g.tax) FILTER (WHERE e.payer = 'supplier'::text AND e.paid_by <> 'supplier'::text), 0::numeric) AS supplier_expense_recovery,
            COALESCE(sum(g.taxable + g.tax) FILTER (WHERE e.paid_by = 'buyer'::text AND e.payer <> 'buyer'::text), 0::numeric) - COALESCE(sum(g.taxable + g.tax) FILTER (WHERE e.payer = 'buyer'::text AND e.paid_by <> 'buyer'::text), 0::numeric) AS buyer_expense_recovery
           FROM deal_expenses e
             CROSS JOIN LATERAL gst_split(e.amount, e.gst_applicable, e.gst_pct, e.tax_inclusive) g(taxable, tax)
          GROUP BY e.deal_id
        ), al AS (
         SELECT a.deal_id,
            COALESCE(sum(a.amount) FILTER (WHERE p.payment_type = 'supplier_payment'::payment_type), 0::numeric) AS supplier_paid,
            COALESCE(sum(a.amount) FILTER (WHERE p.payment_type = 'buyer_receipt'::payment_type), 0::numeric) AS buyer_received,
            COALESCE(sum(a.amount) FILTER (WHERE p.payment_type = 'transporter_payment'::payment_type), 0::numeric) AS transport_paid,
            COALESCE(sum(a.amount) FILTER (WHERE p.payment_type = 'other_payment'::payment_type), 0::numeric) AS other_paid
           FROM payment_allocations a
             JOIN payments p ON p.id = a.payment_id AND p.status = 'posted'::text
          GROUP BY a.deal_id
        ), base AS (
         SELECT d.id,
            d.deal_no,
            d.deal_date,
            d.commodity_id,
            d.supplier_id,
            d.buyer_id,
            d.purchase_rate,
            d.purchase_rate_unit,
            d.selling_rate,
            d.selling_rate_unit,
            d.loading_location,
            d.delivery_location,
            d.expected_qty_kg,
            d.expected_delivery_date,
            d.purchase_date,
            d.delivery_date,
            d.supplier_payment_terms,
            d.buyer_payment_terms,
            d.remarks,
            d.status,
            d.is_finalized,
            d.p_gst_applicable,
            d.p_gst_pct,
            d.p_gst_type,
            d.p_tax_inclusive,
            d.p_hsn,
            d.p_invoice_no,
            d.p_invoice_date,
            d.s_gst_applicable,
            d.s_gst_pct,
            d.s_gst_type,
            d.s_tax_inclusive,
            d.s_hsn,
            d.s_invoice_no,
            d.s_invoice_date,
            d.is_sample,
            d.created_by,
            d.created_at,
            d.updated_at,
            deal_commodity_names(d.id) AS commodity_name,
            s.name AS supplier_name,
            b.name AS buyer_name,
            rate_per_kg(d.purchase_rate, d.purchase_rate_unit) * 100::numeric AS purchase_rate_qtl,
            rate_per_kg(d.purchase_rate, d.purchase_rate_unit) * 1000::numeric AS purchase_rate_mt,
            rate_per_kg(d.selling_rate, d.selling_rate_unit) * 100::numeric AS selling_rate_qtl,
            rate_per_kg(d.selling_rate, d.selling_rate_unit) * 1000::numeric AS selling_rate_mt,
            COALESCE(tk.truck_count, 0::bigint) AS truck_count,
            COALESCE(tk.delivered_trucks, 0::bigint) AS delivered_trucks,
            COALESCE(tk.in_transit_trucks, 0::bigint) AS in_transit_trucks,
            COALESCE(tk.loaded_kg, 0::numeric) AS loaded_kg,
            COALESCE(tk.delivered_kg, 0::numeric) AS delivered_kg,
            COALESCE(tk.shortage_kg, 0::numeric) AS shortage_kg,
                CASE
                    WHEN COALESCE(tk.loaded_kg_of_delivered, 0::numeric) = 0::numeric THEN 0::numeric
                    ELSE round(tk.shortage_kg / tk.loaded_kg_of_delivered * 100::numeric, 3)
                END AS shortage_pct,
            COALESCE(tk.freight_total, 0::numeric) AS freight_total,
            deal_trade_amount(d.id, 'supplier'::text) AS purchase_gross,
            deal_trade_amount(d.id, 'buyer'::text) AS sales_gross,
            COALESCE(ex.loading_exp, 0::numeric) AS loading_exp,
            COALESCE(ex.unloading_exp, 0::numeric) AS unloading_exp,
            COALESCE(ex.transport_exp_other, 0::numeric) AS transport_exp_other,
            COALESCE(ex.other_exp, 0::numeric) AS other_exp,
            COALESCE(ex.expense_payable, 0::numeric) AS expense_payable,
            COALESCE(al.supplier_paid, 0::numeric) AS supplier_paid,
            COALESCE(al.buyer_received, 0::numeric) AS buyer_received,
            COALESCE(al.transport_paid, 0::numeric) + COALESCE(( SELECT sum(ss.amount) AS sum
                   FROM party_settlements ss
                  WHERE ss.to_deal_id = d.id AND ss.to_truck_id IS NOT NULL AND ss.status = 'posted'::text), 0::numeric) - COALESCE(( SELECT sum(ss.amount) AS sum
                   FROM party_settlements ss
                  WHERE ss.from_deal_id = d.id AND ss.from_truck_id IS NOT NULL AND ss.status = 'posted'::text), 0::numeric) AS transport_paid,
            COALESCE(al.other_paid, 0::numeric) AS other_paid
           FROM deals d
             LEFT JOIN commodities c ON c.id = d.commodity_id
             LEFT JOIN parties s ON s.id = d.supplier_id
             LEFT JOIN parties b ON b.id = d.buyer_id
             LEFT JOIN tk ON tk.deal_id = d.id
             LEFT JOIN ex ON ex.deal_id = d.id
             LEFT JOIN al ON al.deal_id = d.id
        ), calc AS (
         SELECT base.id,
            base.deal_no,
            base.deal_date,
            base.commodity_id,
            base.supplier_id,
            base.buyer_id,
            base.purchase_rate,
            base.purchase_rate_unit,
            base.selling_rate,
            base.selling_rate_unit,
            base.loading_location,
            base.delivery_location,
            base.expected_qty_kg,
            base.expected_delivery_date,
            base.purchase_date,
            base.delivery_date,
            base.supplier_payment_terms,
            base.buyer_payment_terms,
            base.remarks,
            base.status,
            base.is_finalized,
            base.p_gst_applicable,
            base.p_gst_pct,
            base.p_gst_type,
            base.p_tax_inclusive,
            base.p_hsn,
            base.p_invoice_no,
            base.p_invoice_date,
            base.s_gst_applicable,
            base.s_gst_pct,
            base.s_gst_type,
            base.s_tax_inclusive,
            base.s_hsn,
            base.s_invoice_no,
            base.s_invoice_date,
            base.is_sample,
            base.created_by,
            base.created_at,
            base.updated_at,
            base.commodity_name,
            base.supplier_name,
            base.buyer_name,
            base.purchase_rate_qtl,
            base.purchase_rate_mt,
            base.selling_rate_qtl,
            base.selling_rate_mt,
            base.truck_count,
            base.delivered_trucks,
            base.in_transit_trucks,
            base.loaded_kg,
            base.delivered_kg,
            base.shortage_kg,
            base.shortage_pct,
            base.freight_total,
            base.purchase_gross,
            base.sales_gross,
            base.loading_exp,
            base.unloading_exp,
            base.transport_exp_other,
            base.other_exp,
            base.expense_payable,
            base.supplier_paid,
            base.buyer_received,
            base.transport_paid,
            base.other_paid,
            pg.taxable + xt.p_taxable AS purchase_amount,
            pg.tax + xt.p_tax AS purchase_tax,
            pg.taxable + pg.tax + xt.p_taxable + xt.p_tax AS purchase_total,
            sg.taxable + xt.s_taxable AS sales_amount,
            sg.tax + xt.s_tax AS sales_tax,
            sg.taxable + sg.tax + xt.s_taxable + xt.s_tax AS sales_total,
            xt.p_gross AS x_p_gross,
            xt.s_gross AS x_s_gross,
            xt.est_margin AS x_est,
            xt.item_count AS x_items,
            COALESCE(( SELECT sum(t.freight_amount) AS sum
                   FROM deal_trucks t
                  WHERE t.deal_id = base.id AND t.status <> 'cancelled'::truck_status AND t.paid_by = 'us'::text), 0::numeric) + base.transport_exp_other AS transport_exp
           FROM base
             CROSS JOIN LATERAL gst_split(base.purchase_gross, base.p_gst_applicable, base.p_gst_pct, base.p_tax_inclusive) pg(taxable, tax)
             CROSS JOIN LATERAL gst_split(base.sales_gross, base.s_gst_applicable, base.s_gst_pct, base.s_tax_inclusive) sg(taxable, tax)
             CROSS JOIN LATERAL deal_extra_totals(base.id) xt
        ), adj AS (
         SELECT a.deal_id,
            sum(
                CASE a.treatment
                    WHEN 'debit'::text THEN a.amount
                    ELSE - a.amount
                END) AS net,
            COALESCE(sum(
                CASE a.treatment
                    WHEN 'debit'::text THEN a.amount
                    ELSE - a.amount
                END) FILTER (WHERE a.party_id = dd.supplier_id), 0::numeric) AS sup,
            COALESCE(sum(
                CASE a.treatment
                    WHEN 'debit'::text THEN a.amount
                    ELSE - a.amount
                END) FILTER (WHERE a.party_id = dd.buyer_id AND a.party_id <> dd.supplier_id), 0::numeric) AS buy
           FROM adjustments a
             JOIN deals dd ON dd.id = a.deal_id
          WHERE a.status = 'posted'::text
          GROUP BY a.deal_id
        ), rec AS (
         SELECT d.id AS deal_id,
            COALESCE(tk.supplier_freight_recovery, 0::numeric) + COALESCE(ex.supplier_expense_recovery, 0::numeric) AS supplier_recovery,
            COALESCE(tk.buyer_freight_recovery, 0::numeric) + COALESCE(ex.buyer_expense_recovery, 0::numeric) AS buyer_recovery,
            COALESCE(tk.freight_we_owe, 0::numeric) AS freight_we_owe
           FROM deals d
             LEFT JOIN tk ON tk.deal_id = d.id
             LEFT JOIN ex ON ex.deal_id = d.id
        ), st AS (
         SELECT dd.id AS deal_id,
            COALESCE(( SELECT sum(s.amount) AS sum
                   FROM party_settlements s
                  WHERE s.status = 'posted'::text AND s.to_deal_id = dd.id AND s.to_party_id = dd.supplier_id AND s.to_truck_id IS NULL), 0::numeric) - COALESCE(( SELECT sum(s.amount) AS sum
                   FROM party_settlements s
                  WHERE s.status = 'posted'::text AND s.from_deal_id = dd.id AND s.from_party_id = dd.supplier_id AND s.from_truck_id IS NULL), 0::numeric) AS to_supplier,
            COALESCE(( SELECT sum(s.amount) AS sum
                   FROM party_settlements s
                  WHERE s.status = 'posted'::text AND s.from_deal_id = dd.id AND s.from_party_id = dd.buyer_id AND s.from_truck_id IS NULL AND dd.buyer_id <> dd.supplier_id), 0::numeric) - COALESCE(( SELECT sum(s.amount) AS sum
                   FROM party_settlements s
                  WHERE s.status = 'posted'::text AND s.to_deal_id = dd.id AND s.to_party_id = dd.buyer_id AND s.to_truck_id IS NULL AND dd.buyer_id <> dd.supplier_id), 0::numeric) AS from_buyer
           FROM deals dd
        )
 SELECT calc.id,
    calc.deal_no,
    calc.deal_date,
    calc.commodity_id,
    calc.supplier_id,
    calc.buyer_id,
    calc.purchase_rate,
    calc.purchase_rate_unit,
    calc.selling_rate,
    calc.selling_rate_unit,
    calc.loading_location,
    calc.delivery_location,
    calc.expected_qty_kg,
    calc.expected_delivery_date,
    calc.purchase_date,
    calc.delivery_date,
    calc.supplier_payment_terms,
    calc.buyer_payment_terms,
    calc.remarks,
    calc.status,
    calc.is_finalized,
    calc.p_gst_applicable,
    calc.p_gst_pct,
    calc.p_gst_type,
    calc.p_tax_inclusive,
    calc.p_hsn,
    calc.p_invoice_no,
    calc.p_invoice_date,
    calc.s_gst_applicable,
    calc.s_gst_pct,
    calc.s_gst_type,
    calc.s_tax_inclusive,
    calc.s_hsn,
    calc.s_invoice_no,
    calc.s_invoice_date,
    calc.is_sample,
    calc.created_by,
    calc.created_at,
    calc.updated_at,
    calc.commodity_name,
    calc.supplier_name,
    calc.buyer_name,
    calc.purchase_rate_qtl,
    calc.purchase_rate_mt,
    calc.selling_rate_qtl,
    calc.selling_rate_mt,
    calc.truck_count,
    calc.delivered_trucks,
    calc.in_transit_trucks,
    calc.loaded_kg,
    calc.delivered_kg,
    calc.shortage_kg,
    calc.shortage_pct,
    calc.freight_total,
    calc.purchase_gross + calc.x_p_gross AS purchase_gross,
    calc.sales_gross + calc.x_s_gross AS sales_gross,
    calc.loading_exp,
    calc.unloading_exp,
    calc.transport_exp_other,
    calc.other_exp,
    calc.expense_payable,
    calc.supplier_paid,
    calc.buyer_received,
    calc.transport_paid,
    calc.other_paid,
    calc.purchase_amount,
    calc.purchase_tax,
    calc.purchase_total,
    calc.sales_amount,
    calc.sales_tax,
    calc.sales_total,
    calc.transport_exp,
    calc.sales_amount - calc.purchase_amount AS gross_margin,
    calc.sales_amount - calc.purchase_amount - calc.loading_exp - calc.unloading_exp - calc.transport_exp - calc.other_exp + COALESCE(adj.net, 0::numeric) AS net_profit,
        CASE
            WHEN calc.delivered_kg > 0::numeric THEN round((calc.sales_amount - calc.purchase_amount - calc.loading_exp - calc.unloading_exp - calc.transport_exp - calc.other_exp + COALESCE(adj.net, 0::numeric)) / (calc.delivered_kg / 100::numeric), 2)
            ELSE NULL::numeric
        END AS profit_per_qtl,
        CASE
            WHEN calc.sales_amount > 0::numeric THEN round((calc.sales_amount - calc.purchase_amount - calc.loading_exp - calc.unloading_exp - calc.transport_exp - calc.other_exp + COALESCE(adj.net, 0::numeric)) / calc.sales_amount * 100::numeric, 2)
            ELSE NULL::numeric
        END AS margin_pct,
    round(
        CASE
            WHEN weight_unit(meta.quantity_unit) THEN COALESCE(calc.expected_qty_kg, 0::numeric) * (rate_per_kg(calc.selling_rate, calc.selling_rate_unit) - rate_per_kg(calc.purchase_rate, calc.purchase_rate_unit))
            ELSE COALESCE(meta.expected_quantity, 0::numeric) * (calc.selling_rate - calc.purchase_rate)
        END, 2) + calc.x_est - calc.loading_exp - calc.unloading_exp - calc.transport_exp - calc.other_exp AS estimated_profit,
    calc.truck_count > 0 AND calc.delivered_trucks = calc.truck_count AND (calc.status = ANY (ARRAY['delivered'::deal_status, 'completed'::deal_status])) AS is_final,
    GREATEST(calc.purchase_total - calc.supplier_paid - COALESCE(adj.sup, 0::numeric) - COALESCE(rec.supplier_recovery, 0::numeric) - COALESCE(st.to_supplier, 0::numeric), 0::numeric) AS supplier_balance,
    GREATEST(calc.sales_total + COALESCE(rec.buyer_recovery, 0::numeric) - calc.buyer_received + COALESCE(adj.buy, 0::numeric) - COALESCE(st.from_buyer, 0::numeric), 0::numeric) AS buyer_balance,
    GREATEST(COALESCE(rec.freight_we_owe, 0::numeric) - calc.transport_paid, 0::numeric) AS transport_balance,
        CASE
            WHEN calc.status = 'cancelled'::deal_status THEN 'unsettled'::text
            WHEN (calc.supplier_paid + calc.buyer_received + calc.transport_paid + calc.other_paid) = 0::numeric AND COALESCE(st.to_supplier, 0::numeric) = 0::numeric AND COALESCE(st.from_buyer, 0::numeric) = 0::numeric THEN 'unsettled'::text
            WHEN (calc.supplier_paid + COALESCE(adj.sup, 0::numeric) + COALESCE(rec.supplier_recovery, 0::numeric) + COALESCE(st.to_supplier, 0::numeric)) >= calc.purchase_total AND (calc.buyer_received - COALESCE(adj.buy, 0::numeric) + COALESCE(st.from_buyer, 0::numeric)) >= (calc.sales_total + COALESCE(rec.buyer_recovery, 0::numeric)) AND calc.transport_paid >= COALESCE(rec.freight_we_owe, 0::numeric) AND (calc.purchase_total + calc.sales_total) > 0::numeric THEN 'settled'::text
            ELSE 'partially_settled'::text
        END AS payment_status,
    COALESCE(adj.net, 0::numeric) AS adjustment_net,
    COALESCE(rec.supplier_recovery, 0::numeric) AS supplier_recovery,
    COALESCE(rec.buyer_recovery, 0::numeric) AS buyer_recovery,
    COALESCE(st.to_supplier, 0::numeric) AS supplier_settled_direct,
    COALESCE(st.from_buyer, 0::numeric) AS buyer_settled_direct,
    meta.quantity_unit,
    meta.expected_quantity,
    deal_quantity(calc.id, 'supplier'::text) AS loaded_quantity,
    deal_quantity(calc.id, 'buyer'::text) AS delivered_quantity,
    deal_quantity(calc.id, 'supplier'::text, true) - deal_quantity(calc.id, 'buyer'::text) AS shortage_quantity,
    calc.x_items::integer + CASE WHEN calc.commodity_id IS NULL THEN 0 ELSE 1 END AS commodity_count,
    ARRAY( SELECT x.cid FROM ( SELECT calc.commodity_id AS cid WHERE calc.commodity_id IS NOT NULL UNION SELECT i.commodity_id FROM deal_items i WHERE i.deal_id = calc.id) x) AS commodity_ids
   FROM calc
     CROSS JOIN LATERAL ( SELECT dd.quantity_unit,
            dd.expected_quantity
           FROM deals dd
          WHERE dd.id = calc.id) meta
     LEFT JOIN adj ON adj.deal_id = calc.id
     LEFT JOIN rec ON rec.deal_id = calc.id
     LEFT JOIN st ON st.deal_id = calc.id;

CREATE OR REPLACE FUNCTION public.sync_deal_postings(_deal_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d record; xt record; kg numeric; amt numeric; g record; t record; x record; active boolean; party_acct uuid; lines jsonb;
begin
  select * into d from deals where id = _deal_id;
  if d is null then
    for x in select id from journal_entries where deal_id = _deal_id and not is_reversal and reversed_by_id is null loop
      perform reverse_entry(x.id, 'deal removed');
    end loop;
    return;
  end if;
  active := d.status not in ('draft','cancelled');
  select * into xt from deal_extra_totals(d.id);

  select coalesce(sum(supplier_net_kg),0) into kg from deal_trucks where deal_id = d.id and status <> 'cancelled';
  amt := deal_trade_amount(d.id,'supplier');
  select * into g from gst_split(amt, d.p_gst_applicable, d.p_gst_pct, d.p_tax_inclusive);
  g.taxable := g.taxable + xt.p_taxable; g.tax := g.tax + xt.p_tax;
  lines := case when active then jsonb_build_array(
    jsonb_build_object('account', acct('PURCHASE'), 'debit', g.taxable, 'credit', 0),
    jsonb_build_object('account', acct('GST_IN'), 'debit', g.tax, 'credit', 0),
    jsonb_build_object('account', acct('AP'), 'party', d.supplier_id, 'debit', 0, 'credit', g.taxable + g.tax)) else '[]'::jsonb end;
  perform sync_entry('purchase', d.id, coalesce(d.purchase_date, d.deal_date), d.id, null,
    'Purchase ' || d.deal_no || ' – ' || case when weight_unit(d.quantity_unit) then round(kg/quantity_scale(d.purchase_rate_unit::text),3) || ' ' || d.purchase_rate_unit else deal_quantity(d.id,'supplier') || ' ' || d.quantity_unit end || ' × ' || d.purchase_rate || deal_extra_note(d.id,'supplier'), lines);

  select coalesce(sum(buyer_net_kg),0) into kg from deal_trucks where deal_id = d.id and status <> 'cancelled' and buyer_net_kg is not null;
  amt := deal_trade_amount(d.id,'buyer');
  select * into g from gst_split(amt, d.s_gst_applicable, d.s_gst_pct, d.s_tax_inclusive);
  g.taxable := g.taxable + xt.s_taxable; g.tax := g.tax + xt.s_tax;
  lines := case when active then jsonb_build_array(
    jsonb_build_object('account', acct('AR'), 'party', d.buyer_id, 'debit', g.taxable + g.tax, 'credit', 0),
    jsonb_build_object('account', acct('SALES'), 'debit', 0, 'credit', g.taxable),
    jsonb_build_object('account', acct('GST_OUT'), 'debit', 0, 'credit', g.tax)) else '[]'::jsonb end;
  perform sync_entry('sale', d.id, coalesce(d.delivery_date, d.deal_date), d.id, null,
    'Sale ' || d.deal_no || ' – ' || case when weight_unit(d.quantity_unit) then round(kg/quantity_scale(d.selling_rate_unit::text),3) || ' ' || d.selling_rate_unit else deal_quantity(d.id,'buyer') || ' ' || d.quantity_unit end || ' × ' || d.selling_rate || deal_extra_note(d.id,'buyer'), lines);

  -- Freight remains payable to the transporter. Seller/buyer responsibility is recovered from that party instead of charged to profit.
  for t in select * from deal_trucks where deal_id = d.id loop
    lines := case when active and t.status <> 'cancelled' and t.freight_amount > 0 and not (t.paid_by = t.payer and t.payer <> 'us') then
      jsonb_build_array(
        case t.paid_by
          when 'supplier' then jsonb_build_object('account', acct('AP'), 'party', d.supplier_id, 'debit', t.freight_amount, 'credit', 0)
          when 'buyer' then jsonb_build_object('account', acct('AR'), 'party', d.buyer_id, 'debit', t.freight_amount, 'credit', 0)
          else jsonb_build_object('account', acct('FREIGHT'), 'debit', t.freight_amount, 'credit', 0) end,
        case t.payer
          when 'supplier' then jsonb_build_object('account', acct('AP'), 'party', d.supplier_id, 'debit', 0, 'credit', t.freight_amount)
          when 'buyer' then jsonb_build_object('account', acct('AR'), 'party', d.buyer_id, 'debit', 0, 'credit', t.freight_amount)
          else jsonb_build_object('account', case when t.transporter_id is null then acct('EXP_PAYABLE') else acct('AP') end,
            'party', t.transporter_id, 'debit', 0, 'credit', t.freight_amount) end)
      else '[]'::jsonb end;
    perform sync_entry('freight', t.id, coalesce(t.loading_date, d.deal_date), d.id, null,
      'Freight ' || t.vehicle_no || ' (' || d.deal_no || ')' || public.cost_note(t.paid_by, t.payer), lines);
  end loop;

  -- Other charges follow the same responsibility rule; GST input is claimed only for our own expenses.
  for x in select e.*, c.name as cat from deal_expenses e join expense_categories c on c.id = e.category_id where e.deal_id = d.id loop
    select * into g from gst_split(x.amount, x.gst_applicable, x.gst_pct, x.tax_inclusive);
    party_acct := case when x.payee_party_id is null then acct('EXP_PAYABLE') else acct('AP') end;
    lines := case when active and not (x.paid_by = x.payer and x.payer <> 'us') then
      (case x.paid_by
        when 'supplier' then jsonb_build_array(jsonb_build_object('account', acct('AP'), 'party', d.supplier_id, 'debit', g.taxable + g.tax, 'credit', 0))
        when 'buyer' then jsonb_build_array(jsonb_build_object('account', acct('AR'), 'party', d.buyer_id, 'debit', g.taxable + g.tax, 'credit', 0))
        else jsonb_build_array(
          jsonb_build_object('account', case when x.side = 'transport' then acct('FREIGHT') else acct('DIRECT_EXP') end, 'debit', g.taxable, 'credit', 0),
          jsonb_build_object('account', acct('GST_IN'), 'debit', g.tax, 'credit', 0)) end)
      || jsonb_build_array(case x.payer
        when 'supplier' then jsonb_build_object('account', acct('AP'), 'party', d.supplier_id, 'debit', 0, 'credit', g.taxable + g.tax)
        when 'buyer' then jsonb_build_object('account', acct('AR'), 'party', d.buyer_id, 'debit', 0, 'credit', g.taxable + g.tax)
        else jsonb_build_object('account', party_acct, 'party', x.payee_party_id, 'debit', 0, 'credit', g.taxable + g.tax) end)
      else '[]'::jsonb end;
    perform sync_entry('expense', x.id, x.expense_date, d.id, null,
      x.cat || ' expense' || coalesce(' – ' || x.description, '') || ' (' || d.deal_no || ')' || public.cost_note(x.paid_by, x.payer), lines);
  end loop;
end $function$;

-- Saves a deal's additional commodities in one step: updates kept lines, adds new ones, removes the rest.
CREATE FUNCTION public.set_deal_items(_deal uuid, _items jsonb) RETURNS void
LANGUAGE plpgsql SET search_path TO 'public' AS $$
declare it jsonb; keep uuid[] := '{}'; iid uuid; pos int := 0;
begin
  for it in select * from jsonb_array_elements(coalesce(_items, '[]'::jsonb)) loop
    pos := pos + 1; iid := null;
    if nullif(it->>'id','') is not null then
      update deal_items set commodity_id = (it->>'commodity_id')::uuid,
        expected_quantity = nullif(it->>'expected_quantity','')::numeric,
        purchase_rate = coalesce(nullif(it->>'purchase_rate','')::numeric, 0), purchase_rate_unit = it->>'purchase_rate_unit',
        selling_rate = coalesce(nullif(it->>'selling_rate','')::numeric, 0), selling_rate_unit = it->>'selling_rate_unit',
        p_gst_pct = coalesce(nullif(it->>'p_gst_pct','')::numeric, 0), p_tax_inclusive = coalesce((it->>'p_tax_inclusive')::boolean, false), p_hsn = nullif(btrim(it->>'p_hsn'),''),
        s_gst_pct = coalesce(nullif(it->>'s_gst_pct','')::numeric, 0), s_tax_inclusive = coalesce((it->>'s_tax_inclusive')::boolean, false), s_hsn = nullif(btrim(it->>'s_hsn'),''),
        sort_order = pos
      where id = (it->>'id')::uuid and deal_id = _deal returning id into iid;
      if iid is null then raise exception 'A commodity line of this deal could not be found'; end if;
    else
      insert into deal_items(deal_id, commodity_id, expected_quantity, purchase_rate, purchase_rate_unit, selling_rate, selling_rate_unit,
        p_gst_pct, p_tax_inclusive, p_hsn, s_gst_pct, s_tax_inclusive, s_hsn, sort_order)
      values (_deal, (it->>'commodity_id')::uuid, nullif(it->>'expected_quantity','')::numeric,
        coalesce(nullif(it->>'purchase_rate','')::numeric, 0), it->>'purchase_rate_unit',
        coalesce(nullif(it->>'selling_rate','')::numeric, 0), it->>'selling_rate_unit',
        coalesce(nullif(it->>'p_gst_pct','')::numeric, 0), coalesce((it->>'p_tax_inclusive')::boolean, false), nullif(btrim(it->>'p_hsn'),''),
        coalesce(nullif(it->>'s_gst_pct','')::numeric, 0), coalesce((it->>'s_tax_inclusive')::boolean, false), nullif(btrim(it->>'s_hsn'),''), pos)
      returning id into iid;
    end if;
    keep := keep || iid;
  end loop;
  if exists(select 1 from deal_items i join truck_items ti on ti.deal_item_id = i.id
            where i.deal_id = _deal and not (i.id = any(keep)) and (ti.supplier_quantity <> 0 or coalesce(ti.buyer_quantity,0) <> 0)) then
    raise exception 'Clear the truck quantities of a commodity before removing it from the deal';
  end if;
  delete from deal_items where deal_id = _deal and not (id = any(keep));
end $$;
REVOKE EXECUTE ON FUNCTION public.set_deal_items(uuid, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_deal_items(uuid, jsonb) TO authenticated, service_role;

-- One row per commodity of a deal (line 0 is the deal's first commodity).
CREATE VIEW public.deal_item_summary WITH (security_invoker=true) AS
 SELECT d.id AS deal_id, NULL::uuid AS item_id, 0 AS line_no, d.commodity_id, c.name AS commodity_name, d.quantity_unit,
    CASE WHEN weight_unit(d.quantity_unit) THEN d.expected_qty_kg / quantity_scale(d.quantity_unit) ELSE d.expected_quantity END AS expected_quantity,
    d.purchase_rate, CASE WHEN weight_unit(d.quantity_unit) THEN d.purchase_rate_unit::text ELSE d.quantity_unit END AS purchase_rate_unit,
    d.selling_rate, CASE WHEN weight_unit(d.quantity_unit) THEN d.selling_rate_unit::text ELSE d.quantity_unit END AS selling_rate_unit,
    CASE WHEN d.p_gst_applicable THEN d.p_gst_pct ELSE 0 END AS p_gst_pct, d.p_tax_inclusive, d.p_hsn,
    CASE WHEN d.s_gst_applicable THEN d.s_gst_pct ELSE 0 END AS s_gst_pct, d.s_tax_inclusive, d.s_hsn,
    deal_quantity(d.id, 'supplier') AS loaded_quantity, deal_quantity(d.id, 'buyer') AS delivered_quantity,
    deal_quantity(d.id, 'supplier', true) - deal_quantity(d.id, 'buyer') AS shortage_quantity,
    pg.taxable AS purchase_amount, pg.tax AS purchase_tax, sg.taxable AS sales_amount, sg.tax AS sales_tax
   FROM deals d
     JOIN commodities c ON c.id = d.commodity_id
     CROSS JOIN LATERAL gst_split(deal_trade_amount(d.id, 'supplier'), d.p_gst_applicable, d.p_gst_pct, d.p_tax_inclusive) pg(taxable, tax)
     CROSS JOIN LATERAL gst_split(deal_trade_amount(d.id, 'buyer'), d.s_gst_applicable, d.s_gst_pct, d.s_tax_inclusive) sg(taxable, tax)
 UNION ALL
 SELECT i.deal_id, i.id, (row_number() OVER (PARTITION BY i.deal_id ORDER BY i.sort_order, i.created_at))::integer, i.commodity_id, c.name, i.quantity_unit,
    i.expected_quantity, i.purchase_rate, i.purchase_rate_unit, i.selling_rate, i.selling_rate_unit,
    i.p_gst_pct, i.p_tax_inclusive, i.p_hsn, i.s_gst_pct, i.s_tax_inclusive, i.s_hsn,
    deal_item_quantity(i.id, 'supplier'), deal_item_quantity(i.id, 'buyer'),
    deal_item_quantity(i.id, 'supplier', true) - deal_item_quantity(i.id, 'buyer'),
    pg.taxable, pg.tax, sg.taxable, sg.tax
   FROM deal_items i
     JOIN commodities c ON c.id = i.commodity_id
     CROSS JOIN LATERAL gst_split(deal_item_amount(i.id, 'supplier'), i.p_gst_pct > 0, i.p_gst_pct, i.p_tax_inclusive) pg(taxable, tax)
     CROSS JOIN LATERAL gst_split(deal_item_amount(i.id, 'buyer'), i.s_gst_pct > 0, i.s_gst_pct, i.s_tax_inclusive) sg(taxable, tax);
GRANT SELECT ON public.deal_item_summary TO authenticated, service_role;

-- Each additional commodity's quantity on each truck.
CREATE VIEW public.truck_item_details WITH (security_invoker=true) AS
 SELECT ti.id, ti.truck_id, ti.deal_item_id, ti.supplier_quantity, ti.buyer_quantity, t.deal_id, t.vehicle_no,
    i.commodity_id, c.name AS commodity_name, i.quantity_unit
   FROM truck_items ti
     JOIN deal_trucks t ON t.id = ti.truck_id
     JOIN deal_items i ON i.id = ti.deal_item_id
     JOIN commodities c ON c.id = i.commodity_id;
GRANT SELECT ON public.truck_item_details TO authenticated, service_role;
