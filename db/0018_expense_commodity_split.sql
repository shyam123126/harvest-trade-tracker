ALTER TABLE public.deal_expenses
  ADD COLUMN share_commodity_ids uuid[],
  ADD COLUMN split_basis text NOT NULL DEFAULT 'value';
ALTER TABLE public.deal_expenses
  ADD CONSTRAINT deal_expenses_split_basis_chk CHECK (split_basis IN ('value', 'quantity'));
COMMENT ON COLUMN public.deal_expenses.share_commodity_ids IS 'Commodities of the deal that share this expense in product-wise profit; NULL = all commodities';
COMMENT ON COLUMN public.deal_expenses.split_basis IS 'How the expense is divided between the sharing commodities: value or quantity';

CREATE OR REPLACE VIEW public.expense_report WITH (security_invoker = true) AS
 SELECT e.id,
    e.deal_id,
    e.side,
    e.category_id,
    e.payee_party_id,
    e.expense_date,
    e.description,
    e.amount,
    e.gst_applicable,
    e.gst_pct,
    e.gst_type,
    e.tax_inclusive,
    e.invoice_no,
    e.invoice_date,
    e.created_at,
    e.updated_at,
    c.name AS category_name,
    d.deal_no,
    d.deal_date,
    d.commodity_id,
    pa.name AS payee_name,
    g.taxable,
    g.tax,
    g.taxable + g.tax AS total,
    e.paid_by,
    e.payer,
    e.share_commodity_ids,
    e.split_basis
   FROM deal_expenses e
     JOIN expense_categories c ON c.id = e.category_id
     JOIN deals d ON d.id = e.deal_id
     LEFT JOIN parties pa ON pa.id = e.payee_party_id
     CROSS JOIN LATERAL gst_split(e.amount, e.gst_applicable, e.gst_pct, e.tax_inclusive) g(taxable, tax);