-- Named deductions from a truck's weighed quantity. The truck's own quantity columns keep the chargeable
-- (weighed minus deductions) figure, so views and postings need no change.
CREATE TABLE public.truck_deductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  truck_id uuid NOT NULL REFERENCES public.deal_trucks(id) ON DELETE CASCADE,
  deal_item_id uuid REFERENCES public.deal_items(id) ON DELETE CASCADE,
  side text NOT NULL CHECK (side IN ('supplier','buyer')),
  name text NOT NULL CHECK (btrim(name) <> ''),
  quantity numeric NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.truck_deductions.quantity IS 'Kilograms for the deal''s first commodity when it is weighed; otherwise the commodity''s own unit';
CREATE INDEX truck_deductions_truck_id_idx ON public.truck_deductions (truck_id);
CREATE INDEX truck_deductions_deal_item_id_idx ON public.truck_deductions (deal_item_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.truck_deductions TO authenticated;
GRANT ALL ON public.truck_deductions TO service_role;
ALTER TABLE public.truck_deductions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read" ON public.truck_deductions FOR SELECT TO authenticated USING ((select public.is_staff()));
CREATE POLICY "staff insert" ON public.truck_deductions FOR INSERT TO authenticated WITH CHECK ((select public.is_staff()));
CREATE POLICY "staff update" ON public.truck_deductions FOR UPDATE TO authenticated USING ((select public.is_staff())) WITH CHECK ((select public.is_staff()));
CREATE POLICY "staff delete" ON public.truck_deductions FOR DELETE TO authenticated USING ((select public.is_staff()));
CREATE TRIGGER audit_truck_deductions AFTER INSERT OR UPDATE OR DELETE ON public.truck_deductions FOR EACH ROW EXECUTE FUNCTION public.trg_audit();