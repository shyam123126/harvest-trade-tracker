<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->
## Project rules
- Pages gate on sign-in through `AppShell` and read data with `useQuery` inside a body component rendered as its child, not in route loaders: row-level security needs the browser session, which SSR loaders do not have.
- Query definitions live in `src/lib/db.ts` (`q.*`); after any write call `queryClient.invalidateQueries()` because one change moves deal, party, ledger and cash figures together.
- Money and weight rules live in the database (views + posting triggers); the UI only displays view columns and never recomputes profit or balances, so numbers cannot drift from the ledger.
- Async handlers must not `return toast.x()`: `noImplicitReturns` is on; call the toast, then `return;`.
- A remixed backend lacks the signup trigger on `auth.users` and the starting rows (commodities, system accounts, expense categories); `drizzle/migrations/0000_*` restores them.
- A payment made by one party to another on our behalf is a `party_settlements` row posted through `create_settlement` (no cash account); when it links two different deals it posts one entry per deal through the `SETTLE` clearing account so each deal ledger shows only its own side.
- `psql` in the sandbox cannot execute the posting functions; rollback-only checks in `db/tests` that call them must run through a signed-in session or the SQL data tool.
- Commodity parameters (`commodity_parameters`) and expense categories are removed by deleting when unused and by setting `active = false` when records reference them, so past deals and expenses keep their values.
- Multi-deal other-party payments use `create_settlement_batch` with allocations for both sides; it pairs them atomically through `create_settlement` to prevent partial posting. Truck settlements identify the transporter and truck, and database views include net posted settlements in freight/deal dues; cancellation excludes them and reverses their ledger entries.
- `src/lib/settlement-allocations.ts` validates client allocation amounts and provides party-specific deal/truck choices; database posting remains authoritative for membership and truck unpaid-freight limits.
- Split-payment segments appear individually in Direct settlements; "Cancel allocation" reverses only that segment, explicitly preserving the others so existing per-settlement cancellation semantics stay clear.
- Payment allocation lists share `DealSummaryToggle` for compact inline deal context; purchase/sale totals are read from `deal_summary` and opening details never changes allocation amounts.
- Commodity `quantity_unit` is a default snapshotted on each deal; existing deals keep their unit so Settings changes cannot reinterpret posted amounts. Only kg/quintal/mt use canonical kilogram fields and conversion; all other units use `supplier_quantity`/`buyer_quantity` and per-unit prices, with database views and posting sharing `deal_trade_amount`.
- Standard and custom measuring-unit metadata lives in `src/lib/measurement-units.ts`; parameter unit suggestions are not an allow-list. Reports group quantities by unit and never sum unlike units into one total.
- Commodities can be deleted only when no deal uses them (admins only); otherwise they are switched off so past deals keep their commodity.

- AppShell owns the global payment dialog and mounts it only while open; page-specific dialogs are reserved for presets, avoiding duplicate entry controls and unnecessary data requests.
- Documents are read through the `document_details` view (deal_ids/party_ids arrays) so a deal's or party's Documents tab also lists proofs attached to payments and settlements linked to it; uploads go through `src/lib/documents.ts`, which mirrors the bucket's 2 MB / file-type limits.

- Party categories are historical metadata only: never require or edit them in party entry, or gate deal/payment selection on them; transaction sides and allocation membership determine trading roles.

- Partial drafts persist in deals with nullable trading-party/commodity fields; deal_summary uses left joins, drafts resume through DealForm, and activation validation runs in both form and database without changing settled records.

- A deal's own columns hold its first commodity; additional commodities live in `deal_items` (own unit, rates, GST %, HSN) and their per-truck loads in `truck_items`, both in the commodity's own unit. `deal_summary` money columns and `sync_deal_postings` include them via `deal_extra_totals`; per-commodity figures are read from `deal_item_summary`, and lines are saved atomically through `set_deal_items` so the UI never recomputes them.
- Product-wise reports and the dashboard by-commodity table are built from `productRows` in `src/lib/deal-lines.ts` (one row per `deal_item_summary` line); it is the only place a deal's shared costs, payments and dues are apportioned between commodities, so every report splits them the same way and totals still equal the deal views. Freight follows weight, each expense follows its own `share_commodity_ids` (null = all) and `split_basis`, and the remainder follows sales value; these fields never change deal totals or postings.

- `deal_trucks.transport_by` (us/supplier/buyer) says who arranges a truck; for supplier/buyer the `trucks_arranged_by` trigger forces zero freight and matching borne/paid-by, so such trucks are details-only and the UI just hides freight fields instead of computing anything.

- Ledger "Particulars" text is rendered through `particulars()` in `ledger-table.tsx` (screen and export): one journal entry's description is shared by both parties' lines, so line-specific wording is applied there, never to amounts.

- `truck_deductions` holds named deductions per truck, side and optional deal item; truck quantity columns stay the chargeable figure, so weighed = chargeable + deductions and views/postings are unchanged.

- Freight by rate uses `freight_qty_kg` when typed, else the seller's weighed load before deductions (`truck_freight_added_kg`); the UI shows `truck_summary.freight_default_kg` and never adds weights itself.

- `src/lib/eway-bill.ts` only formats the e-Way Bill file; amounts come from `truck_eway_lines`.

- Daybook per-account opening/in/out/closing come from the `daybook_accounts(_day)` database function (same-day cancelled entries netted out); the page only adds the total line, so it cannot drift from the ledger.
