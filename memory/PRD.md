# Simcoe Mobile Wash — Product Notes

## Latest changes (2026-02 — Wash Report on Forms)
- **What**: New "Wash Report" tab on the Forms page lets owners pick a date range and see every vehicle actually cleaned. Shows one row per cleaned unit (Date, Customer, Vehicle Type, Unit #, Tech, Form). Skips options the tech didn't tick, per the user's requirement.
- **Files**:
  - `backend/server.py` — new `GET /api/form-submissions/wash-report?start=&end=&customer_id=` (registered BEFORE `/{sid}` so path doesn't collide). Walks each submission's `form_snapshot`, finds `toggle_grid` fields, emits one row per OPTION present in `data[field_id]`. Service date pulled from first `date` field in the snapshot (fallback to `submitted_at`).
  - `frontend/src/pages/dashboard/Forms.jsx` — new third tab "Wash Report", mounts the new `WashReportTab` component. Date pickers with presets (7/30/90/365 days), customer filter, summary cards (Total + top 3 vehicle types), detail table, CSV export.
- **Verified**: curl returned 39 cleaned units (37 Straight Trucks + 2 Work performed) across 23 submissions in the DB; narrow date filter (Feb 2026) returned 36 as expected. UI screenshot confirmed all pieces render correctly.


## Latest changes (2026-02 — Marketing campaigns for seasonal deals)
- **What**: Owner can create, test-send, and broadcast CASL-compliant email campaigns to a filtered segment of SMW customers. Audience filters: customer kind (residential/commercial/fleet), skip-outstanding-balance toggle, tag match. Each send is stored with sent/failed counts; status chip updates live (polling every 15 s).
- **Files**:
  - `backend/routes/marketing.py` — new router. Endpoints: `GET/POST /api/marketing/campaigns`, `GET/PUT/DELETE /api/marketing/campaigns/{cid}`, `POST /api/marketing/campaigns/{cid}/audience/preview`, `POST /api/marketing/campaigns/{cid}/test-send`, `POST /api/marketing/campaigns/{cid}/send`, and the public `GET /api/unsubscribe?cid=&token=` (HMAC-signed, HTML response).
  - `backend/server.py` — mount `marketing_router` + `marketing_public_router`.
  - `frontend/src/pages/dashboard/Marketing.jsx` — campaigns list + full-featured editor modal (name/subject/preview/body/audience + preview + test send + send-to-all).
  - `frontend/src/App.js` — `/dashboard/marketing` route.
  - `frontend/src/components/dashboard/DashboardLayout.jsx` — new "Marketing" sidebar link (SMW workspace only, hidden on Scoop It via `smwOnly` flag).
- **Compliance**: Branded email shell adds mailing address + Unsubscribe link to every send; unsubscribes flip `email_opt_out=true` on the customer and are honored on every subsequent campaign (verified: 611 → 610 after one test unsubscribe).
- **Tenant lock**: All endpoints 403 unless `active_tenant_id == "smw"`; recipient query is pinned to `tenant_id=smw` + `email_opt_out != true`.
- **Collections**: new `campaigns` collection (schema: id, owner_id, tenant_id, name, subject, preview_text, body_html, audience, status, recipient_count, sent_count, failed_count, created_at, sent_at). Customer gets optional `email_opt_out` + `email_opt_out_at` fields.
- **Verified**: curl create → audience preview returned 611 matching customers → unsubscribe flow → audience dropped to 610 → playwright screenshot confirmed editor and audience preview render correctly.


## Latest changes (2026-02 — Email Customer Statement)
- **What**: New "Email Statement" action on the Customer Profile page. Owner picks a date range (YTD default; presets for Last 90 days, Last 12 months, All time), toggles "Outstanding only", optionally overrides the recipient email, then previews the branded PDF or sends it via Microsoft Graph.
- **Files**:
  - `backend/statement_pdf.py` — new branded statement PDF (reuses `pdf_common` for consistent SMW/Scoop It look). Renders header/party blocks, invoice list (Invoice / Date / Due / Status / Amount / Balance), and a summary block (Invoices count, Billed, Paid, Balance due).
  - `backend/server.py` — new endpoints: `GET /api/customers/{cid}/statement/pdf` (admin preview, inline PDF) and `POST /api/customers/{cid}/statement/send` (queues Microsoft Graph email with PDF attached, stamps `last_statement_sent_at/to` on the customer doc).
  - `frontend/src/components/dashboard/EmailStatementModal.jsx` — new modal with presets, date pickers, outstanding-only toggle, recipient override, Preview PDF (blob → new tab), Send.
  - `frontend/src/pages/dashboard/CustomerProfile.jsx` — new "Email statement" button in header, wired to modal.
- **Tenant-aware**: uses `_branding_for` / `_hst_for_doc` / `_doc_brand_slug` so SMW customers get SMW branding + HST, Scoop It customers get Scoop It branding, no HST leakage.
- **Verified**: curl smoke test returned 200 with a 135 KB PDF; send endpoint returned `{ok:true, invoice_count, balance}`. Modal opens cleanly on customer profile (playwright screenshot).


## Latest changes (2026-07-06 — Work Order "not scheduled" status)
- **Symptom**: WOs auto-created from approved leads without a date (`scheduled_at=None`) were showing status="scheduled" in the WO list — misleading, since they still need a date + staff assigned.
- **Fix**:
  - Frontend (`Jobs.jsx`): new `"unscheduled"` status pill (amber "not scheduled" label). Display derives from `!scheduled_at && status==="scheduled"` so **existing** rows in the DB display correctly without a data migration. `STATUSES` dropdown now offers "unscheduled" as a manual option too.
  - Backend (`server.py`): `_create_work_order_from_lead` and `_create_work_order_from_estimate` now stamp `status="unscheduled"` when there's no `scheduled_at`.
  - `PUT /jobs/{id}` auto-flips `unscheduled ↔ scheduled` when the admin adds/removes a date (completed/cancelled states are preserved).
  - Copy update: WO page subtitle now reads *"Approved quotes land here as **not scheduled** — assign staff, set a date, and they flip to **scheduled**."*
- **Verified in preview**: 6 undated approved WOs correctly show the amber "not scheduled" pill; 16 dated WOs still show "scheduled". All 24 existing workorder tests pass.


## Latest changes (2026-07-06 — Discount flow-through: Quote PDF, Work Order PDF, WO line-items)
- **Symptoms** (from user PDFs):
  1. **Quote PDF** (SimcoeMobileWash-Quote-*.pdf): subtotal was reduced by the promo but **no "Discount − $X"** line was rendered — customer sees a mystery reduction.
  2. **Work Order PDF** (SMW-Work-Order-WO-116.pdf): line totals showed **$684,500** and **$342,250** — the PDF was multiplying `qty × price` where `qty=1850 sqft` and `price=$370` (already the total for that service line).
  3. WO didn't show the promo/bundle discount at all.
- **Root causes**:
  1. `build_quote_pdf` only rendered the discount row when `bundle_label` was set — when the promo won, `bundle_label=None` so the row was suppressed even though `discount > 0`.
  2. Quote-shape line items (`{label, unit, qty, price=line_total}`) were copied verbatim into Job records. Work Order PDF assumed invoice-shape (`{name, qty, price=unit, line_total}`) and computed `qty × price`, inflating the totals ~1850×.
  3. The Job document didn't carry `discount` / `discount_label` / `subtotal` / `tax` from the lead.
- **Fixes**:
  - `quote_pdf.py`: added `discount_label` param; renders "Promo NB2026 − $X" or "Bundle applied — X" whenever `discount > 0`.
  - `server.py::_create_work_order_from_lead`: normalizes each quote line into invoice-shape (`{name, description="1,850 sqft", qty=1, price=line_total, line_total=line_total}`), then appends a **negative discount line** (`{name: "Promo NB2026", price: -$83.25, line_total: -$83.25}`) so the WO PDF's line sum equals the true subtotal. Job doc now stores `subtotal`, `tax`, `discount`, `discount_label`.
  - `work_order_pdf.py`: supports both `name` and `label` fields; renders **Subtotal → Discount (labeled) → HST → Total** instead of just a flat Total. Description sub-line shows "1,850 sqft" hint when unit/qty are present.
  - `_build_lead_pdf_bytes` now passes `discount_label` to the PDF builder.
- **Verified**: end-to-end curl → residential quote with promo → approve → WO PDF now shows `House Washing $370 · Window Cleaning $185 · Promo TEST83 −$83.25 · Subtotal $471.75 · HST $61.33 · Total $533.08` (previously $684k+ math errors and no discount line).
- **Tests**: 34/34 pass across `test_public_quote_discount`, `test_workorders`, `test_wo_pdfs_iter21`, `test_job_line_items_validation`.


## Latest changes (2026-07-05 — Online quote promo/bundle discount fix)
- **Symptoms** (production):
  1. Promo code accepted on Step 1 ("NB2026 — will be applied to your quote") but the final estimate never reflects any reduction.
  2. Bundle discount never applied either.
  3. Business rule: only ONE discount should apply — the LARGEST — never both.
- **Root cause**: `POST /public/quote/residential` stored `promo_code` on the lead but **never applied the discount** to subtotal/tax/total. Bundle discount only applied when `bundle_key` was passed AND all bundle services were chosen — the customer never got that state without accepting the bundle offer.
- **Fix (server.py)**:
  - New helper `_resolve_promo_for_public(tenant, code, subtotal)` — public lookup that returns the dollar amount for a valid, active, unexpired, non-maxed code.
  - Residential quote now computes BOTH candidates (bundle discount, promo discount) against the pre-tax subtotal, applies **only the larger**, then recomputes tax + total. The losing candidate is discarded (`bundle_valid=False` or `promo_applied=False`).
  - Lead doc now stores: `discount`, `discount_source` (`"bundle"|"promo"|""`), `discount_label`, `promo_code`, `promo_applied`, `promo_amount`, `promo_discount_type`, `promo_discount_value`.
  - Auto-created draft estimate + customer email carry the promo snapshot through so office copy and PDF match what the customer saw.
- **Fix (Quote.jsx)**: Result screen now renders the actual discount source — "Promo NB2026 — saved $X" for promo, "Bundle applied: …" for bundle. New test IDs `quote-promo-applied-summary`, `quote-bundle-applied`, `quote-discount-row`.
- **Regression tests**: `tests/test_public_quote_discount.py` (4 cases) covers: promo actually reduces total, bundle beats smaller promo, promo beats smaller bundle, invalid promo silently ignored. **13/13 pass** (with existing discount code suite).


## Latest changes (2026-07-04 — Work Order save "Something went wrong" fix)
- **Symptom**: On production, saving a new work order (even with valid line items) errored with "Something went wrong. Please try again."
- **Root cause**: The previous session added `_validate_job_lines(doc)` calls in `create_job` and `update_job` but **never defined the helper**. Every save hit `NameError: name '_validate_job_lines' is not defined` → FastAPI returned HTTP 500 → the frontend's `formatApiError(null)` fell back to the generic "Something went wrong" toast.
- **Fix**: Implemented `_validate_job_lines(doc)` in `server.py`:
  - If `line_items` is provided, require at least one entry with a non-empty label AND positive computed total (`line_total` or `qty*price`); otherwise 400 with a clear "add at least one priced line item…" message.
  - Backward compat: if `line_items` is empty/missing but the flat `price > 0`, allow it — keeps the recurring-generator and lead-approval paths working (they pass a lump-sum `price`, not itemized lines).
- **Regression tests**: New `tests/test_job_line_items_validation.py` (5 cases) + all existing `tests/test_workorders.py` (15 cases) → **20/20 pass**. Covers: valid item ok, empty items rejected, unpriced item rejected, legacy flat price allowed, PUT enforces same rule.
- **Verified in preview**: POST /jobs with real payload → 200, empty → 400 with helpful detail, delete → 200.


## Latest changes (2026-07-04 — Customers page hang fix)
- **Symptom**: Production customer list froze/hung when user opened `/dashboard/customers` (~2000 customers).
- **Root cause**: `GET /customers` dumped every full doc (nested addresses, contacts, form data, notes) — ~1.4 MB payload — then the React table rendered all 2000 rows in one shot and re-filtered on every keystroke.
- **Backend fix** (`server.py:list_customers`): Switched to aggregation pipeline with slim projection (`id`, `name`, `email`, `phone`, `phone_alt`, `kind`, `business_name`, `billing_address.city`, slim `additional_contacts`, `service_addresses_count` via `$size`, `created_at`). Payload down to ~800 KB (~45% smaller), endpoint now returns in ~300 ms.
- **Frontend fix** (`Customers.jsx`):
  - 180 ms debounce on the search input (no more per-keystroke re-filter on 2000 rows).
  - Cap rendered rows at 200 with a "Showing X of Y customers. Load 200 more" bar (`data-testid="customers-load-more-bar"` / `customers-load-more-btn`). Auto-resets when search changes.
  - Backward-compat: `service_addresses_count ?? service_addresses?.length ?? 0` so older callers keep working.
- **Indexes**: Added `customers.tenant_owner_created` (tenant_id, owner_id, created_at desc) and `customers.customer_id_1` (id) on startup — makes list + profile lookups O(index) instead of O(n).
- **Verified**: 1966-customer workspace loads in 1.36 s, renders 200 rows, search "smith" returns 12 rows instantly, load-more button visible.


## Latest changes (2026-07-04 — Discount code system)
- **New collection `discount_codes`** (tenant-scoped) with fields: `code` (uppercase, unique per tenant), `discount_type` (percent|amount), `discount_value`, `expiry_date`, `max_uses`, `used_count`, `active`.
- **New router `/api/discount-codes`**: `GET`, `POST`, `PUT`, `DELETE`, plus `POST /validate` returning `{valid, reason}` for `unknown`/`expired`/`inactive`/`maxed`/`invalid`.
- **Estimates**: accept `discount_code`/`discount_code_type`/`discount_code_value`; `_compute_estimate_totals()` applies the discount to the pre-tax subtotal (after markup, before tax), prorates tax on the discounted subtotal, and stores a frozen `discount_code_amount` so later code edits never mutate historical estimates.
- **Convert-to-invoice**: promo snapshot travels through to the invoice; `used_count` is bumped on the code.
- **PDFs**: both Estimate and Invoice PDFs now include a `Promo <CODE> (10% off)  -$XX.XX` line above the grand total.
- **Frontend**: New admin page `/dashboard/discount-codes` (list + editor). New inline "Promo code" input in the Estimate editor totals sidebar with Apply/Remove buttons. Applied code shows a chip with reason detail and live-updated dollar reduction.
- **Nav**: Promo Codes added under Share Links in the sidebar.
- **Verified**: 9/9 pytest pass — `compute_discount_amount` math (percent/amount/clamps), `_compute_estimate_totals` proration, POST /discount-codes shape validation, duplicate rejection, full validate lifecycle (unknown/expired/inactive).

## Previous changes (2026-07-03 — UTM share links per city)
- **New page**: `/dashboard/share-links` — pick a landing page (any SMW city, any Scoop It city, or Homepage) and get 11 pre-built UTM-tagged URLs ready to paste into Google Business posts, Facebook / Instagram / Google Ads / Meta Ads, email signature / newsletter, yard signs, truck wraps, and print flyers. Plus a "Custom channel" builder.
- **Campaign name auto-default**: `{brand}_{city}_{yyyy_mm}` (editable). Optional `utm_content` field for A/B-testing (`hero_cta`, `post_1`, etc.).
- **QR codes**: One-click QR modal for offline media (yard signs, truck wraps) with SVG download.
- **Ties back to Analytics**: Every UTM-tagged visit shows up on the Sources card in `/dashboard/analytics` with its own conversion rate — so you can compare "google_business" vs "facebook" ROI per city.
- **Nav**: Share Links added under Analytics in the sidebar.

## Previous changes (2026-07-03 — Website analytics: GA4 + built-in tracker)
- **New**: Cookie-consent-gated GA4 for both brands (SMW `G-SW3XEWGXHS`, Scoop It `G-GY2D080B55`) + a first-party analytics stack (`pageviews`, `analytics_events` collections) that runs regardless of consent (aggregate, no PII).
- **New**: Public endpoints `POST /api/analytics/pageview`, `POST /api/analytics/event`. Admin endpoints `GET /api/analytics/{overview,timeseries,funnel,sources,session/:sid}` — tenant scoped by slug (`smw`|`scoopit`).
- **Conversion attribution**: `analytics_session_id` added to `ResidentialQuoteIn`, `CommercialQuoteIn`, `DemoRequestIn`; stamped on the lead so `/analytics/sources` shows per-source conversion rate ("Organic Search: 50%") and single sessions can be replayed via `/analytics/session/{sid}`.
- **New page**: `/dashboard/analytics` — KPI cards, daily/weekly area chart, top landing pages, source list with top referrer hosts, and a 5-step conversion funnel (visited → quote page → started → submitted → approved). Tenant toggle + 7d/30d/90d date range. All wired with `data-testid`s.
- **Cookie banner** (`CookieBanner.jsx`) shows only on public routes, never on `/dashboard`, `/tech`, `/login`, `/register`. Accept injects the GA4 script; Decline blocks it. Choice persists in localStorage.
- **Verified iter 30**: 20/20 backend pytests + all frontend flows PASS.

## Previous changes (2026-07-03 — Phone Quote address auto-fill fix)
- **Bug fixed**: Phone Quote (`/dashboard/phone-quote`) — selecting an address from the Google Places dropdown was not auto-filling the City / Postal Code fields, and could wipe previously-typed contact fields.
- **Root cause**: `AddressAutocomplete` registers `gmp-select` + `input` listeners inside a one-time `useEffect(() => {}, [])`, so it captured stale `onSelect`/`onChange` closures over the initial `contact` object. Every subsequent selection called `setContact({...contact, ...})` with stale `contact` data.
- **Fix**: In `PhoneQuote.jsx` `ContactFields`, switched to functional updater form `setContact(prev => ({ ...prev, street_address, city, postal_code }))` on both `onSelect` and `onChange`, and on the City / Postal input handlers. The stale closure no longer matters because `prev` is always the latest state.
- **Verified iter 29**: 3/3 Playwright frontend flows PASS — SMW (Barrie / L4M 3B3), Scoop It (Toronto / M5B 1L2), and typing-without-select. All previously typed contact fields (First/Last/Phone/Email) survive the Places selection.
- **Latent orthogonal issue flagged** (not part of this fix): Places new API can ship `<gmp-place-autocomplete>` with a CLOSED shadow root, so `el.shadowRoot?.querySelector('input')` returns null and typed-but-not-selected addresses never propagate to React state. Deferred — the select path (happy path) works.

## Original problem statement
1. Build a site similar to https://www.getjobber.com/industries/pressure-washing-software/
2. Pivoted: rebuild the public-facing site as the user's real business website (https://www.simcoemobilewash.com — currently offline). Dashboard remains the owner's private back-office.
3. Multi-tenancy added: second business "scoopit.dog" (Scoop It — pet waste removal) operating from the same dashboard with distinct branding and a shared schedule.

## Latest changes (2026-07-15 — Invoice send: contact backfill fix)
- **Bug (production)**: resending invoice SMW-2026-0488 errored "no email or phone" although the customer profile had an email — the invoice record itself lacked contact fields and the new guard only checked the invoice.
- **Fix**: `POST /invoices/{iid}/send` now backfills `customer_email`/`customer_phone` from the linked customer (`customer_id`), or by unique case-insensitive exact name match within the tenant (also persists the found `customer_id`), before erroring. 400 only when no contact exists anywhere.
- **Verified**: 3 curl scenarios (linked-id backfill 200, name-match backfill 200, truly-no-contact 400) + 6 regressions. Also added `import re` to server.py. **Redeploy needed.**

## Latest changes (2026-07-15 — Estimate PDF e-Transfer address fix)
- Estimate/quote PDF "Accepted Payment Methods" line showed `e-Transfer (info@simcoemobilewash.com)` — now shows the per-tenant address (`etransfer@simcoemobilewash.com` / `etransfer@scoopit.dog`) via `etransfer_email` param on `build_estimate_pdf` (3 call sites in server.py). `info@` remains only as business contact in headers (correct). Verified via live PDF text extraction + 18 regressions. **Redeploy needed.**

## Latest changes (2026-07-15 — Full contact + work order info on invoices)
- **PDF enrichment** (`_enrich_invoice_for_pdf` in server.py, applied at all 3 build sites incl. email dispatch & public PDF): pulls email/phone/billing_address from the linked customer, work_order_no + service address from the linked job (fallback: estimate's service_address). Works retroactively for old invoices with linked ids.
- **PDF layout** (`invoice_pdf.py`): BILL TO now includes phone + billing address lines; new third column "SERVICE LOCATION" (Work Order #, address label, street, city/prov/postal) when available.
- **Verified**: pypdf assertions on all fields + visual render + 21 endpoint regressions pass. **Redeploy needed.**

## Latest changes (2026-07-15 — PAY NOW button on invoice PDF)
- Invoice PDF's "Pay online: <raw url>" replaced with a centered clickable orange **PAY NOW →** button (ReportLab `<link>` inside rounded orange table cell; verified 1 link annotation, no URL text). Emails already had a button.
- Verified: pypdf (no raw URL, working link) + visual render + invoice pytest 2/2. **Redeploy needed.**

## Latest changes (2026-07-15 — Itemized invoice PDFs + per-brand e-Transfer emails)
- **E-Transfer routing**: SMW → `etransfer@simcoemobilewash.com`, Scoop It → `etransfer@scoopit.dog` (map `ETRANSFER_EMAILS` + `_etransfer_email_for()` in server.py). Shown on: invoice PDFs ("Accepted Payment Methods"), invoice pay-link emails, invoice SMS (also brand-corrected: Scoop It invoices no longer say "Simcoe Mobile Wash"), and the public /invoice/:id pay page (`etransfer_email` added to public payload).
- **Invoice PDF redesign** (`invoice_pdf.py`, modeled on user's Markate example): items table now has Item / Qty / Price / Discount / Tax(%) / Total columns; totals block shows Subtotal (without tax) → Discounts → Taxes (HST) → promo code → **Grand Total**. Legacy amount-only invoices keep a single "Amount due" line (no invented tax split) but still show the correct e-transfer address.
- **Verified**: generated itemized PDF matches Markate example math ($600 subtotal, $78 HST, -$40.68 promo, $637.32 grand) + rendered visually + 10 pytest regressions pass.
- NOTE: user must **redeploy to production**. User's message contained a typo ("simcemobilewash") — implemented as `etransfer@simcoemobilewash.com` per their real domain/attachment; flagged for confirmation.

## Latest changes (2026-07-15 — Send / resend estimates & invoices)
- **Estimates**: "Send to customer" button on the saved estimate header (flips to "Resend to customer" once sent; sets status draft→sent + sent_at) + Send icon on every list row (except converted). Uses existing `POST /estimates/{eid}/send` (email w/ approve link + SMS).
- **Invoices**: list Send button no longer hidden when the invoice lacks contact info, and shows "Resend pay link" title after first send; still hidden for paid invoices.
- **Backend guards**: `POST /estimates/{eid}/send` and `POST /invoices/{iid}/send` now 400 with a clear message when the customer has no email/phone (previously the estimate send silently no-op'd).
- **Verified**: curl flow (400 no-contact, send flips to sent + sent_at, resend ok, invoice 400 no-contact) + 11 pytest regressions + Playwright UI.
- NOTE: user must **redeploy to production**.

## Latest changes (2026-07-14 — One-click "Approve → Work order" button)
- **UX gap fix**: Admin previously had to use the status dropdown + save (or convert to invoice) — now there's an explicit approve action.
- **Backend**: `POST /api/estimates/{eid}/approve` — sets status approved, stamps `approved_at`, creates the unscheduled WO idempotently, returns `work_order_no`.
- **Frontend** (`Estimates.jsx`): green "Approve → Work order" button on the saved estimate view (navigates to Work Orders after; shows "Work order →" if already approved) + emerald ClipboardCheck icon on draft/sent rows in the estimates list.
- **Verified**: pytest 5/5 (`test_estimate_owner_approval_wo.py` incl. new one-click + idempotency test) + Playwright e2e (approve → lands on Work Orders with "not scheduled" pill, correct $226 total).
- NOTE: user must **redeploy to production**.

## Latest changes (2026-07-11 — Scoop It monthly auto-billing via Stripe subscriptions)
- **Feature (P1 complete)**: Owner sets a monthly amount on a Scoop It customer → generates a Stripe Checkout link (mode=subscription) → customer saves card once → auto-charged on the **1st of every month** (America/Toronto anchor, `create_prorations` charges the partial month at signup). 13% HST added on top of the pre-tax amount.
- **SEPARATE STRIPE ACCOUNT**: Scoop It uses its own key — `SCOOPIT_STRIPE_API_KEY` (falls back to `STRIPE_API_KEY` in preview; passed per-request via `api_key=` so it never clashes with the SMW key). **User must add `SCOOPIT_STRIPE_API_KEY` (Scoop It's live sk_live_) in Deploy → Secrets.** Placeholder key routes via `stripe.api_base = integrations.emergentagent.com/stripe`.
- **Backend** (`routes/subscriptions.py`, collection `scoopit_subscriptions`): POST `/api/scoopit/subscriptions` (create link, supersedes old pending), GET list (live status refresh from Stripe — no webhook dependency), GET `/customer/{id}`, POST `/{id}/cancel` (immediate), POST `/{id}/send-link` (email via MS Graph / SMS via Twilio), public GET `/api/public/subscribe/status/{session_id}` (activates on completion; polled by thanks page).
- **Frontend**: `MonthlyBillingCard.jsx` on Scoop It customer profiles (amount input w/ live HST total, Copy/Email/Text link, status pills: Awaiting card/Active/Payment failed/Canceled, cancel), `ScoopitBilling.jsx` at `/dashboard/monthly-billing` (sidebar item visible in Scoop It workspace only), public `/subscribe/thanks` polling page (+ `/subscribe/cancelled`).
- **Verified**: pytest 6/6 (`test_scoopit_subscriptions.py`: auth, validation, checkout session creation w/ correct HST math, supersede, cancel, public status) + Playwright (profile card, sidebar, billing table). Test data purged.
- Statuses: pending_card → active → past_due/canceled; `superseded` hidden from lists.
- NOTE: user must **redeploy** + add the `SCOOPIT_STRIPE_API_KEY` secret.

## Latest changes (2026-07-08 — Scoop It → GoHighLevel webhook)
- **Integration**: Every Scoop It website form submission (`POST /api/public/demo-request` with tenant scoopit) is now mirrored to the user's GHL/LeadConnector inbound webhook via a fire-and-forget background task (`_forward_scoopit_lead_to_ghl` in server.py). Payload: name/first/last, email, phone, address/city/postal, dogs, frequency, deodorize, billing_preference, message, promo_code, referral_slug, lead_id, created_at.
- URL in `backend/.env` → `GHL_SCOOPIT_WEBHOOK_URL` (services.leadconnectorhq.com/hooks/rhu6j3eHpBqkBObuY8W9/...). Delivery status tracked on the lead: `ghl_forwarded`, `ghl_status_code`, `ghl_error`. GHL outages never break the form.
- **Verified live**: test submission delivered to GHL with HTTP 200; test lead/customer cleaned from preview DB.
- NOTE: user must **redeploy**; if GHL doesn't receive production submissions, add `GHL_SCOOPIT_WEBHOOK_URL` in Deploy → Secrets.

## Latest changes (2026-07-08 — Scoop It monthly-only billing)
- **Billing model change (per owner)**: NO per-visit billing for Scoop It recurring plans — always monthly (annualized ×52/12 or ×26/12). One-time deep cleans stay flat.
- **Public quote** (`ScoopitQuote.jsx`): removed the "How would you like to be billed?" selector; recurring shows "$??/mo · billed monthly"; `billing_preference` = "monthly" or "one_time".
- **Phone Quote** (`PhoneQuote.jsx` ScoopitPhoneQuote): removed Billing dropdown; now fetches the LIVE pricing config (was hardcoded + outdated — deodorize $5 vs $10); headline shows monthly or one-time flat.
- **Backend**: shared module `core/scoopit_pricing.py` (defaults, `get_scoopit_pricing_doc`, `scoopit_compute`, `fmt_price`) used by server.py pricing endpoints AND `routes/phone_quote.py` `_scoopit_compute_quote` (now async, config-driven, ignores `billing_preference` input).
- **Marketing copy** (`ScoopitLanding.jsx` + quote meta): "$25/visit" mentions replaced with "from $108/month" framing; pricing card badge "Billed monthly".
- **Leads badge**: added "One-time job" chip for `billing_preference === "one_time"` (legacy per_visit chip kept for old leads).
- **Verified**: pytest 7/7 (incl. per_visit input ignored → monthly, live add-on prices, one-time flat $115 for 2 dogs) + Playwright on public quote and phone-quote ($108.33/month headline).
- **GOTCHA seen twice**: search_replace occasionally reports success but doesn't persist — ALWAYS re-grep the file after critical edits.
- NOTE: user must **redeploy to production**.

## Latest changes (2026-07-08 — Scoop It annualized monthly formula)
- **Formula change (per owner)**: monthly price = per-visit × 52 ÷ 12 for weekly, × 26 ÷ 12 for bi-weekly. Config field renamed `visits_per_month` → `visits_per_year` (52 / 26 / 0); existing DB docs auto-migrate on read. Monthly rounded to cents (`formatMoney` trims ".00"). Example: $25 weekly → $108.33/month. Visits/month display now shows ~4.3.
- Admin card shows "Visits / year" + formula explanation; example line shows ×52÷12 math.
- **Verified**: pytest 4/4 (incl. visits_per_year field + no legacy field) + Playwright e2e reveal shows $108.33/month.
- NOTE: user must **redeploy to production**.

## Latest changes (2026-07-08 — Editable Scoop It pricing)
- **Feature**: Scoop It's quote rates are no longer hardcoded. New config doc `pricing_config {id: "scoopit"}`: per-frequency `base`, `per_extra_dog`, `visits_per_month` (weekly/biweekly/onetime) + `addons` (deodorize, takeaway).
- **Backend**: `GET /api/public/scoopit/pricing` (public, auto-seeds defaults: weekly $25/+$5, biweekly $28/+$5, onetime $100/+$15, deodorize $10, takeaway $5), `PUT /api/scoopit/pricing` (admin, merges partial updates, invalid/negative values fall back to current).
- **Admin UI**: Dashboard → Quote Pricing now shows `ScoopitPricingCard` when the **Scoop It workspace** is active (SMW workspace still gets the power-washing config). Live example line ("2 dogs weekly = $X/visit · $Y/month").
- **Quote form** (`ScoopitQuote.jsx`): fetches live pricing on mount (defaults as fallback), dynamic add-on price labels; gated reveal still applies.
- **Verified**: `/app/backend/tests/test_scoopit_pricing.py` 4/4 + Playwright e2e (changed weekly base to $30 in admin → public quote revealed $120/month, then restored to $25).
- NOTE: user must **redeploy to production** for this to take effect.

## Latest changes (2026-07-07 — External API: create customers from other programs)
- **Feature**: API-key-secured endpoint `POST /api/external/customers` lets outside programs (user's custom Nexel Automation) create customers. Per-workspace keys (`{tenant}_live_<token>` in `api_keys` collection) decide which business the customer lands in; sent via `X-API-Key` header.
- **Dedupe**: matches existing customers by email (case-insensitive) or phone (last-10-digits, format-agnostic) within the tenant — returns the existing record with `"created": false` instead of duplicating.
- **Key management**: `GET /api/settings/api-keys`, `POST /api/settings/api-keys/{tenant_id}/regenerate` (rotate invalidates old), `DELETE .../{tenant_id}` (revoke). New Settings → "API Access" card (`ApiAccessCard.jsx`): per-workspace generate/reveal/copy/regenerate/revoke, last-used stamp, collapsible curl usage docs for developers.
- **Payload**: `ExternalCustomerIn` (models.py) — name OR first/last OR business_name required; supports billing_address, service_addresses, additional_contacts, notes, source (defaults "api"). Created customers get owner_id from the key's owner and flow into Zoho sync via `schedule_customer_sync`.
- **Verified**: `/app/backend/tests/test_external_api_customers.py` 6/6 (auth 401s, create, email+phone dedupe, name validation, rotate invalidates old key + tenant routing, revoke) + customers regression 14/14 + Playwright on the Settings card.
- NOTE: user must **redeploy to production**; the docs card shows the production endpoint URL automatically there.

## Latest changes (2026-07-07 — Return to profile after WO/estimate/invoice creation)
- **UX consistency**: Creating a **work order**, **estimate**, or **invoice** from a customer profile ("New work order" / "New estimate" / "New invoice" buttons) now returns to that customer's profile after saving, instead of leaving you on the respective list page. Creating from the list pages directly is unchanged.
- Implementation: `Jobs.jsx` + `Invoices.jsx` track `returnToProfileId` when the modal opens via `?new=1&customer_id=X` (cleared on modal close); `Estimates.jsx` tracks it from the `?customer_id=` prefill; each navigates to `/dashboard/customers/{id}` on save success.
- **Verified via Playwright**: all three flows land back on the profile after save; new records visible in profile tabs. Test records cleaned up.
- NOTE: user must **redeploy to production** for this to take effect.

## Latest changes (2026-07-07 — Stay on customer profile after edit)
- **UX fix**: Editing a customer from their profile ("Edit details" → add address/contact → Save) now returns to the **customer profile** instead of dumping the user back on the customer list. Cancel/back does the same, and the back button reads "Back to customer". Edits started from the list's pencil icon still return to the list.
- Implementation: `Customers.jsx` tracks `returnToProfileId` when opened via the `?edit={id}` deep-link and navigates to `/dashboard/customers/{id}` on save/close; `Editor` accepts a `backLabel` prop.
- **Verified via Playwright**: profile → Edit → add service address → Save lands on profile with new address visible; Cancel also returns to profile.
- NOTE: user must **redeploy to production** for this to take effect.

## Latest changes (2026-07-06 — Owner-side estimate approval → unscheduled WO)
- **Feature/gap fix**: Setting an estimate's status to "approved" in the dashboard (or creating one already approved) now auto-creates an **unscheduled** work order — mirroring the customer's public approve link. Previously only the public flow created the WO.
- **Backend** (`server.py`): `PUT /estimates/{eid}` detects the draft/sent→approved flip, stamps `approved_at`, and calls the idempotent `_create_work_order_from_estimate` (returns `work_order_id`/`work_order_no` in the response only when newly created). `POST /estimates` handles status=approved on create. Also `_build_estimate_doc` now preserves `lead_id`, `invoice_id`, `approved_at`, `signature_name`, `selected_tier_*`, `source`, `sent_at` on edit (replace_one previously dropped them).
- **Frontend** (`Estimates.jsx`): toast "Work order WO-XXXX created — find it under Work Orders (not scheduled)." when approval creates the WO.
- **Verified**: `/app/backend/tests/test_estimate_owner_approval_wo.py` 4/4 (PUT approve creates unscheduled WO with correct price; no duplicate on re-save; approved_at preserved; POST-approved creates WO; sent/declined don't) + 40/40 estimates/WO/invoice/numbering regression + Playwright e2e (toast + "not scheduled" pill in WO list).
- Cleaned all leftover TEST_* work orders/estimates from the preview DB.
- NOTE: user must **redeploy to production** for this to take effect.

## Latest changes (2026-07-06 — Service address pickers empty on new quotes/estimates/WOs)
- **Bug (production)**: When creating a new estimate the "Job Location" dropdown only showed the billing address (city only) — no service addresses could be chosen. Same trimmed-list regression as the customer-edit bug, affecting three pages that built address pickers/prefills from the slim `GET /api/customers` list row.
- **Fixes (frontend only)**:
  - `Estimates.jsx` — fetches full record (`GET /customers/{id}`) whenever `form.customer_id` changes; `locations` dropdown built from that. `onCustomer` + `?customer_id=` prefill use a `pendingDefaultRef` so the billing address is auto-selected only after the full record arrives (never clobbers a saved location when editing an existing estimate).
  - `Jobs.jsx` — same pattern for the work-order modal's Service location picker + `?new=1&customer_id=` prefill; address field auto-fills from full billing address.
  - `PhoneQuote.jsx` — `pick()` now awaits the full record so street/postal prefill correctly.
- **Verified via Playwright**: new estimate shows "Billing — Tiny / Cottage — Innisfil / Shop — Barrie" with billing auto-selected; WO modal same + flat address auto-filled; editing an existing estimate keeps its saved location key. Note: workspace tenancy is `localStorage.active_tenant_id` → `X-Tenant-Id` header.
- NOTE: user must **redeploy to production** for this fix to take effect.

## Latest changes (2026-07-06 — Customer address save bug fix)
- **Bug (production)**: Saving billing / extra service addresses did not persist to the customer profile. Root cause was two-fold, both regressions of the earlier list-payload performance trim:
  1. The edit form (`Customers.jsx`) was populated from the **trimmed** `GET /api/customers` list row (no full `billing_address`, no `service_addresses`), so it opened empty and `PUT` overwrote the profile with blanks. **Fix**: `openEdit()` now always fetches the full record via `GET /api/customers/{id}` before opening the editor (both the pencil button and the `?edit={id}` deep-link).
  2. `PUT /api/customers/{id}` used `body.model_dump()` (all fields incl. defaults) with `$set`, so partial payloads (e.g. Forms page saving `form_recipient_email`) reset addresses to `None`/`[]`. **Fix**: now uses `model_dump(exclude_unset=True)` — only fields actually sent are updated; explicit clears still work.
- **Verified**: New suite `/app/backend/tests/test_customer_address_persistence.py` (4/4 pass: save, partial-PUT-no-wipe, intentional clear, detail endpoint completeness) + full customers/forms suites 14/14 pass + Playwright confirmed edit form loads populated billing address. Also fixed stale assertion in `test_forms.py` that expected `form` in the trimmed list payload (now checks detail endpoint).
- NOTE: user must **redeploy to production** for this fix to take effect.

## Latest changes (2026-07-02 — "5 min away" + live GPS pin)
- **Tech "5 min away" button** — Second, smaller (emerald) button in the PWA under "On my way". Uses `navigator.geolocation.getCurrentPosition()` to capture the tech's live lat/lng and sends `POST /api/tech/jobs/{jid}/arriving-now {lat,lng}`. Customer gets a brand-aware SMS + email with a `https://www.google.com/maps?q=LAT,LNG` link they can tap to see exactly where the truck is. Persists `arriving_now_sent_at`, `arriving_now_sent_channels`, `arriving_now_last_location{lat,lng,at}` on the job. 15-minute rate limit (distinct from on-the-way's 60-min). Falls back gracefully if geolocation denied/timeout — endpoint still fires with `maps_url:null` and toast.info tells the tech.
- **Verified iter 28**: 11/11 backend pytest + Playwright pass — covers with-coords / without-coords / bad-string-coords / 15-min rate limit / independent from on-the-way window / 404 unassigned / 400 no-contact / SMW branding / Scoop It branding / no-coord SMS-body variant / no-coord email-body variant. Suite: `/app/backend/tests/test_arriving_now.py`.

## Latest changes (2026-07-02 — "On my way" notification)
- **Tech "On my way" button** — PWA button on job detail sends SMS + email to the customer: "Your {tenant} tech is on the way and will arrive in about 30 minutes." Brand-aware (Scoop It vs SMW), 60-minute rate limit to prevent spam. Endpoint `POST /api/tech/jobs/{jid}/on-the-way` returns `{ok, sent_channels}`, stamps `on_the_way_sent_at` + `on_the_way_sent_channels` on the job. Button shows "sent ✓" pill after firing, hidden when job is completed or has no contact info.
- **Verified iter 27**: 10/10 backend pytest + frontend Playwright pass. Covers happy path / rate-limit / 404 unassigned / 400 no-contact / SMW+Scoop It branding / partial-channel failure / total failure 502. Suite: `/app/backend/tests/test_tech_on_the_way.py`.

## Latest changes (2026-07-02 — Customer merge)
- **Merge two customers into one.** New `POST /api/customers/merge {keeper_id, loser_id}` — keeper values always win, loser's populated fields fill any blanks on the keeper (handles both `None`/`''` and structurally-empty nested Address dicts), all dependent records (jobs, estimates, invoices, leads, form_submissions, doc_views) reassigned via `update_many`, notes get an audit line ("Merged from <name> (<id[:8]>) on <date>"), loser is hard-deleted. Rejects: same-id (400), unknown id (404), cross-tenant (400).
- **UI**: When exactly 2 customers are checked in `/dashboard/customers`, a blue bar appears above the delete bar: "2 customers selected — merge into one?" → "Merge these 2" → dialog with radio picker for keeper → Confirm.
- **Verified iter 26**: 6/6 backend pytest + all frontend Playwright checks pass. Suite: `/app/backend/tests/test_customers_merge.py`.

## Latest changes (2026-06-30 — Lifecycle automation pass)
- **5 Best-Practice automations live (all stages: Lead → Estimate → WO → Invoice).**
  - **Lead auto-responder (commercial)** — `POST /api/public/quote/commercial` now fires customer email + SMS confirmation in addition to owner alert. Residential already had this.
  - **Tech "Complete Job" → Draft Invoice** — New `_create_draft_invoice_from_job(job)` helper. Called from BOTH paths: admin `PUT /api/jobs/{id}` (when status transitions to completed) AND tech `POST /api/tech/jobs/{id}/complete`. Status=draft, line_items + price + customer all copied, `auto_created_source` flag indicates where it came from. Idempotent via job_id link + estimate→invoice back-ref check. Tech endpoint returns `invoice_id` so PWA can deep-link.
  - **Photo gate** — New per-tenant `require_completion_photos` flag (OFF by default). When ON, `POST /tech/jobs/{id}/complete` rejects with 400 ("Upload required before/after photo(s)…") unless at least 1 'before' AND 1 'after' photo exist on the job. Configurable in Settings → Companies → "Field operations" panel. Tech PWA toast surfaces the backend's detail.
  - **Invoice payment reminders** — Extended `_reminder_loop` with `_process_invoice_payment_reminders`: scans unpaid/overdue invoices with `due_date`, fires email + SMS reminder at day-3-overdue (sets `reminder_3d_sent_at`) and day-7-overdue (`reminder_7d_sent_at`). Each step is idempotent; brand-aware (tenant name + phone in subject/body).
  - **Good / Better / Best tiered estimates** — Estimate model gets optional `tiers: [{label, badge, description, line_items}]`. Public approval page renders a 3-card selector when tiers exist; customer picks one before signing. Backend (`approve_public_estimate`) recomputes totals server-side from the chosen tier and locks them into the estimate's main `line_items` / `grand_total` so the auto-generated WO + invoice carry the correct scope. New `TierEditor` component in the estimate editor lets admins enable tiers and edit label/badge/description/price for each.
- **Verified iter 25**: 7/7 backend pytest pass (commercial auto-responder / admin-complete invoice / tech-complete invoice / photo gate / 3d+7d reminders + idempotency / GBB approve flow) + frontend Playwright pass for the two new UI panels. Test file: `/app/backend/tests/test_best_practices_iter25.py`.

## Latest changes (2026-06-30 — Customer view tracking)
- **Track when customers open estimates and invoices.** New `db.doc_views` collection + denormalized counters (`view_count`, `first_viewed_at`, `last_viewed_at`) on parent docs.
  - `POST /api/public/views {doc_type, doc_id, token}` — fired from `PublicEstimate.jsx` and `Invoice.jsx` on mount. Validates the public token, parses UA (lightweight regex → `device` + `browser`), records the event, increments parent counters. Repeat opens from the same (device, browser) within 10 minutes are flagged `dedup_session:true` and do NOT bump `view_count` (so refresh / StrictMode double-mount doesn't inflate the count). Privacy: **no IP stored** (per user choice 5b).
  - Owner email fires **once** on first view via existing `_send_owner_email` background task. Subject: "Estimate EST-1234 viewed by Jane Doe".
  - Admin endpoints: `GET /api/estimates/{id}/views` + `GET /api/invoices/{id}/views` return chronological timeline.
  - Frontend: new `<ViewActivity>` component renders a compact `Viewed 3x · 2h ago` / `Not opened` badge under the Status cell in both Estimates and Invoices tables; click opens a dialog (`data-testid='view-history-dialog'`) with full per-device timeline. Same badge surfaces in the Estimate editor header.
  - StrictMode `useRef` sentinel in public pages ensures one POST per mount even in dev.
- **Verified iter 24**: 14/14 backend pytest pass (contract / sequence / privacy-no-IP / admin endpoints / list-surfaces-fields / owner-email-once) + Playwright frontend pass. Test file: `/app/backend/tests/test_doc_views_iter24.py`.

## Latest changes (2026-06-30 - Scoop It branding pass)
- **Per-tenant PDF branding (Scoop It no longer shows SMW chrome).** Root cause: PDF builders + payment instructions hardcoded SMW logo/phone/email and used `or SMW_DEFAULT` fallbacks even when tenant branding was supplied. Fixes:
  - New `brand_logo(branding, height_inches)` in `pdf_assets.py` — fetches `branding.logo_url` with `httpx` + `lru_cache`, decodes via PIL, scales preserving aspect ratio. Falls back to bundled `smw_logo()` only when remote fetch fails OR no URL is configured.
  - `estimate_pdf.py`, `invoice_pdf.py`, `work_order_pdf.py` all use `brand_logo(...)` instead of `smw_logo()`.
  - When `branding` is supplied, the SMW phone/email/address fallback is suppressed (blank tenant fields render as omitted rows, not SMW values). Payment-methods line and footer now filter out empty parts. Hardcoded `info@simcoemobilewash.com` in payment line removed — uses branding email or generic text.
  - `GET /api/public/estimate/{eid}` now embeds `branding{name, logo_url, phone, phone_e164, email, address_l1, address_l2}` so the React public approve page renders the correct chrome.
  - `PublicEstimate.jsx` uses `est.branding` for logo (`<img src=...>`) + company name + phone link. When the tenant has no phone configured, the link is omitted (never falls back to SMW phone).
  - `_doc_brand_slug` rewritten to use the tenant's `slug` field — short slugs upper-cased (SMW), longer ones use stripped display name (ScoopIt). PDF filenames: `SMW-Estimate-EST-2478.pdf` / `ScoopIt-Estimate-EST-2470.pdf` / `ScoopIt-Work-Order-WO-1000.pdf`.
  - Customer estimate email subject + body + SMS prefix now use brand name + phone from the est's tenant.
- **Verified iter 23**: 9/9 backend pytest pass (strict no-leak), frontend public-approve flow works end-to-end on Scoop It estimate (signed → status=approved → 'Approved — work order created' shown).

## Latest changes (2026-06-30)
- **Per-tenant Document Numbering.** Admins can now set starting numbers for Estimates, Work Orders and Invoices independently per company. Backend: `_next_estimate_no` / `_next_invoice_no` / new `_next_work_order_no` honor `tenants.starting_numbers.{estimate|work_order|invoice}` floors; new `GET /api/tenants/{id}/number-state` exposes `{current_max, starting_numbers}`; `PUT /api/tenants/{id}` validates that any new floor is strictly greater than the current highest issued number for that tenant; `POST /api/tenants` sanitizes incoming `starting_numbers`. Every new job is stamped `work_order_no` (and children of a recurrence inherit the parent WO#). Frontend: Settings → Companies card has a new "Document numbering" section (`StartingNumberField` with live "current highest" helper + red-error state if value ≤ current_max); same fields in the Add Company modal. Jobs table has a new WO# column. Verified iter 20: 14/14 backend pytest pass + 7/7 frontend acceptance pass.
- **WO# surfacing across Schedule + PDFs + new Work Order PDF.** Schedule Day/Week/Month rows now show a mono WO# badge next to each job (`schedule-job-<id>-wo`, `schedule-week-job-<id>-wo`). Jobs row gets a Printer icon (`jobs-print-<id>`) opening a brand-new Work-Order PDF at `GET /api/jobs/{id}/pdf` (built in `work_order_pdf.py` — large WO# header, customer/site/staff/line-items/sign-off block). Invoice + Estimate PDFs now print cross-refs ("Work order: WO-####" and/or "Estimate: EST-####") whenever the linked doc exists; `_attach_doc_refs(doc, kind)` hydrates the refs from MongoDB on every render path (admin + token-gated public). Convert-estimate-to-invoice now auto-backfills `invoice.job_id` from any work order created off the source estimate so the cross-ref flows naturally. Verified iter 21: 10/10 backend pytest + all 5 UI checks pass.

## Latest changes (2026-06-30 - earlier)
- **FormFiller pill UI for legacy `checkbox` fields.** Forms using `checkbox` fields (one checkbox per unit, e.g. FK Machinery, ZZZ ActiveFleet) now render in the same compact pill style as `toggle_grid` forms (e.g. Barrie Welding). In `FormFiller.jsx`:
  - `FieldRenderer` for `checkbox` already rendered a pill with the label inside the chip; the parent section loop now groups consecutive `checkbox` fields into a single `.pill-grid` flex-wrap row and suppresses the duplicate big label above (the label is inside each pill).
  - Non-checkbox fields render unchanged with their labels.
  - Verified by `testing_agent_v3_fork` iteration 19: 4/4 scenarios pass — pill render + toggle state, mixed `checkbox + toggle_grid` form, Barrie Welding toggle_grid regression, end-to-end Submit → success → reset.

## Latest changes (2026-06-29)
- **Bug fix: `/dashboard/forms` was empty on the Scoop It workspace.** The Forms screen previously called the tenant-scoped `GET /api/customers`, so when the admin's active workspace was Scoop It (zero fleet/commercial customers) the table read "No customers yet" even though SMW had 1369 fleet customers under the same owner. Fixed by:
  - **New endpoint `GET /api/customers/all-tenants`** — owner-scoped, returns customers across every tenant in `user.tenant_ids`, each decorated with `tenant_name` + `tenant_brand_color`.
  - `Forms.jsx` now calls that endpoint and renders a brand-colored tenant chip next to each customer name, so a SMW fleet customer is clearly labeled even when surfacing it from the Scoop It workspace.
  - Verified by `testing_agent_v3_fork` (iteration_18): 7/7 new backend tests pass + full 9/9 prior auto-customer-link regression pass + Playwright frontend flow confirms 1370 fleet/commercial rows render while workspace is Scoop It, each with the SIMCOE MOBILE WASH chip.

## Latest changes (2026-06-28)
- **Auto-create Customer record + link customer_id everywhere a lead is born.** Every lead intake path (admin Phone Quote SMW/Scoopit + public Quote wizard residential/commercial + public Scoop It demo-request) now produces a real Customer record stamped with `source: web_quote_residential | web_quote_commercial | web_quote_scoopit | phone_quote`, with the resolved `customer_id` written onto the lead doc AND propagated into any auto-generated Estimate. Shared helper: `backend/core/customers.py`:`ensure_customer_for_lead(...)`.
  - **Dedupe by email** (case-insensitive) → reuse existing customer.
  - **Dedupe by phone-digits** tolerates legacy formatted phones like `(705) 800-1234` via `$expr + $regexFindAll` at query time; new inserts also store a `phone_digits` field for future fast lookups.
  - **Public-intake owner resolution**: unauthenticated paths look up an admin/owner user whose `tenant_ids` contains the tenant and stamp that user as `owner_id` on the new Customer so it remains visible to owner-scoped queries.
- **GET /api/customers/{id} broadened** from strict `owner_id == user.id` to `owner_id == user.id OR tenant_id IN user.tenant_ids` so cross-tenant profile clicks (e.g. SMW customer profile from the Scoop It workspace) and intake-orphan customers stay visible.
- **All phone estimates now require full contact info.** Frontend `PhoneQuote.jsx` marks every contact field required and the `validateContact` helper toasts the exact missing fields before allowing preview.
- **Customer picker in Schedule Edit Job dialog** — combobox loads /customers in the JOB's tenant (cross-tenant safe via the `lib/api.js` interceptor fix), select → orange "LINKED" badge → "OPEN PROFILE" link activates.
- **Customer Profile page** at `/dashboard/customers/:id` with header, 5 stat cards, contact panel + Maps deeplinks, Notes, tabs for Jobs/Estimates/Invoices/Leads/Form submissions.
- **Clickable customer names** everywhere they're rendered: Customers list, Schedule JobRow + Edit dialog, Jobs table, Invoices table, Leads list, Forms (Customers + Submissions tabs).
- Regression suite added: `/app/backend/tests/test_auto_customer_link.py` (9 backend cases) — see `/app/test_reports/iteration_17.json`.


  - Frontend (`PhoneQuote.jsx`): every contact field is required (First name, Last name, Phone, Email, Street address, City, Postal code), each shows a `*` and the input has `required`. New `validateContact` helper blocks the "Preview Email + SMS" button and toasts a list of missing fields ("Missing required customer info: First name, Email, …"). Applied to both the SMW and Scoop It Phone Quote flows.
  - Backend (`routes/phone_quote.py` → new `_ensure_customer_for_phone_quote`): when the rep didn't pick an existing customer from the search, the endpoint dedupes by phone-digits OR email within the same tenant and reuses an existing record, otherwise creates a fresh `customers` row with full info + `source: "phone_quote"`. The resolved `customer_id` is stamped on the lead AND propagated to the auto-generated `EstimateIn` so the resulting `EST-XXXX` is permanently linked to a real Customer record. Verified e2e: sending a Jane Doe phone quote created Customer + Estimate `EST-2475` linked by `customer_id`; sending a second quote for the same Jane Doe reused the same customer (count stays at 1).

- **Customer picker in the Schedule Edit Job dialog.** The freeform Customer field is now a combobox: focusing it pops a dropdown of up to 12 matching customer records (filtered live as you type), pulled via the job's own tenant (so a SMW job clicked from the Scoop It workspace still loads SMW's customers). Selecting an option fills the name, sets `customer_id` on the job (so the existing "OPEN PROFILE" link activates), auto-fills the Address if empty, and shows a "LINKED" badge inside the input. Freeform names still save cleanly.
  - Bug fix needed for this: `lib/api.js` interceptor now respects an explicit `X-Tenant-Id` header passed by callers instead of unconditionally overwriting it with the active workspace from localStorage. Lets cross-tenant surfaces query the right tenant.
  - The pop-out uses `onMouseDown={e => e.preventDefault()}` to swallow the focus shift so the dropdown doesn't blur-close before the user can click an option. The earlier embedded "Search…" sub-input was removed (its `autoFocus` was the root cause of the close-on-open bug).
- **Customer Profile page + clickable customer names everywhere.** New `/dashboard/customers/:id` route (`CustomerProfile.jsx`) showing header (name + FLEET/COMMERCIAL/RESIDENTIAL badge + Edit details deep-link), 5 stat cards (Jobs/Estimates/Invoices/Revenue/Outstanding), Contact panel (email/phone/billing-address as clickable links + Maps deep-link + additional contacts + service locations), Notes + Forms-recipient panel, and a tab strip (Overview / Jobs / Estimates / Invoices / Leads / Form submissions). Each customer reference across CRM is now a `<Link>` to the profile:
  - `Customers.jsx` table row name column
  - `Schedule.jsx` JobRow customer name + Edit Job dialog "Open profile" link
  - `Jobs.jsx` table row customer column
  - `Invoices.jsx` table row customer column
  - `Leads.jsx` lead name header
  - `Forms.jsx` Customers tab + Submissions tab
  - **Backend**: added owner-scoped `GET /api/customers/{id}` so the profile resolves cross-tenant (e.g. clicking a SMW job's customer from the All-Companies schedule while in the Scoop It workspace still loads).
  - `?edit=<id>` query param added to `Customers.jsx` so the profile's "Edit details" button deep-opens the existing editor.
  - New `CustomerLink` reusable component (`components/CustomerLink.jsx`) for future surfaces.

- **FormFiller redesign — premium pastel "Apple-form" treatment.** Rewrote `frontend/src/pages/FormFiller.jsx` (the public form techs fill at `/forms?customer=…`) to match the user-supplied reference image while staying on the SMW palette (orange `#FF7139` + deep navy `#0A192F` + blue `#0060DF`). Cream-to-peach radial gradient backdrop with blue + orange corner blur washes and SVG grain in `index.css`. Glass card (`backdrop-blur-xl`), bold display-font section/field labels with orange `*` for required, toggle-grid pills filled navy when selected (auto-wider for long codes like `CA30455`/`Cube 21`), underline-only notes textarea, calendar-iconed date pill, full-width orange submit CTA. All `data-testid`s and submit logic preserved.

## Older entries (2026-06-24)

  - **Backdrop:** Cream-to-peach radial gradient with blue + orange corner washes (large `blur-3xl` decorative blobs) and a subtle SVG grain (`.form-filler-bg::before` mix-blend-multiply at 35%) — added in `index.css`. Reads as "premium paper", not flat white.
  - **Card:** `bg-white/85 backdrop-blur-xl` with soft `shadow-[0_20px_60px_-20px]`, rounded-3xl. Section context strip uses an orange→blue gradient tint.
  - **Section + field labels:** large `font-display font-extrabold text-2xl` (sections) / `text-xl` (fields) with an orange asterisk for required — matches the reference's bold typographic hierarchy.
  - **Toggle-grid pills:** white pill, 2-px deep-navy border, hover orange; selected = filled navy + white text + subtle scale (mirrors the reference's filled-black selected). Long-code options (e.g. `CA30455`, `Cube 21`) auto-widen.
  - **Date input:** rounded white pill with right-aligned calendar icon overlay.
  - **Notes textarea:** underline-only treatment (border-b) so it feels native and unobtrusive, matching the reference exactly.
  - **Submit button:** full-width orange CTA with shadow glow.
  - All `data-testid`s, form logic, validation, and submit endpoint preserved — no behaviour change. Verified e2e: created Barrie Welding fleet customer + form, selected unit "70" → computed background is `rgb(10, 25, 47)` (navy), white text, rest of card matches the reference layout.

 New `frontend/src/lib/maps.js` with `mapsSearchUrl()` (search/pin view) and `mapsDirectionsUrl()` (turn-by-turn — triggers the native Google Maps app on iOS/Android). Wired into:
  - **Admin Schedule** — every Day-view `JobRow` shows a small map-pin icon next to the time; every Week-view tile shows a hover-revealed pin icon; the Edit Job dialog has an "Open in Google Maps" link next to the Address field. Uses `mapsSearchUrl` so admin opens to the pin (good for verifying the address).
  - **Tech PWA** — every job card (Day/Week/Month list) shows a green Navigation icon button on the right; the job detail page replaced the address-as-link with a prominent green "Get directions" CTA. Uses `mapsDirectionsUrl` so techs get turn-by-turn nav. Buttons stop propagation so they don't accidentally open the job detail.
  - Both helpers also accept an optional `place_id` for exact-pin accuracy; the underlying `Lead` / `Job` records don't store it yet (a future improvement), so links currently use the address text — works on every existing job, not just new ones.

- **Address autocomplete on Online Quote + Phone Quote.** Replaced the plain "Street address" text input on both `/quote` (public wizard) and `/dashboard/phone-quote` (admin call screen) with Google's new `PlaceAutocompleteElement` (Places API New). Country restricted to Canada, biased to a southern Ontario viewport (Simcoe County / GTA / Niagara). Selecting a prediction auto-fills the city + postal code fields so the rep/customer never has to re-type. Added:
  - `frontend/src/lib/loadGoogleMaps.js` — Google's official inline bootstrap (`importLibrary`) so the dynamic library API works.
  - `frontend/src/components/AddressAutocomplete.jsx` — reusable, fails gracefully back to a plain `<input>` if the script can't load or the API is blocked, so quote forms never break.
  - `::part(input)` / `::part(prediction-item)` CSS in `index.css` to match the form aesthetic.
  - `REACT_APP_GOOGLE_MAPS_API_KEY` added to `frontend/.env`.
  Production note: customer needs to enable **Places API (New)** (separate SKU from legacy Places API) on the Google Cloud project and add it to the API key's allowed APIs list. Without this, the widget still renders but predictions 403 and the input falls back to plain text.

- **Bug fix: Timezone display on Schedule (and Tech PWA).** Job times stored as UTC ISO were being rendered by slicing the raw string (`scheduled_at.slice(11, 16)`), so a job booked at 8 AM EDT displayed as 12:00. Fixed by introducing `frontend/src/lib/dates.js` with `localDayKey`, `fmtLocalTime`, `fmtLocalDate`, `localHour`, `toDatetimeLocalInput`, `toDateInput` — all use the browser's local timezone. Applied across `Schedule.jsx` (time pills, day bucketing, hour bands, edit-dialog `datetime-local` round-trip), `Jobs.jsx` (edit form), `Overview.jsx` (upcoming jobs list), and `TechApp.jsx` (Day/Week/Month bucketing). Verified e2e: creating a job at 08:00 local now shows 08:00 in Day view's 8 AM hour band and round-trips correctly through the edit dialog.

- **Schedule — inline Edit & Assign.** Every job card on the Schedule (Day, Week, and Month views) is now clickable and opens an Edit Job dialog (`data-testid="schedule-edit-job-dialog"`).
  - Editable fields: title, customer name, scheduled date/time, address, price, status, assigned staff (multi-select chips), notes.
  - Staff picker is tenant-aware: filters to the job's own tenant so a SMW job clicked from the Scoop It workspace still shows SMW techs only.
  - Save → `PUT /api/jobs/{id}`; Delete → `DELETE /api/jobs/{id}` (with confirm, cascades recurring children).
  - Unassigned jobs now show a yellow "UNASSIGNED" pill on every card across all three views so admin can spot them at a glance.
  - **New backend endpoint** `GET /api/staff/all-tenants` mirrors the existing `/jobs/all-tenants` pattern — returns staff across every tenant the owner has, each decorated with `tenant_name` + `tenant_brand_color`. Schedule loads it instead of `/staff` when the "All companies" toggle is on.
  - Verified e2e via Playwright: edited a Scoop It job title, assigned a tech, saved, re-opened to confirm persistence; same flow for SMW jobs from the Scoop It workspace.
- **Field Tech PWA — Weekly & Monthly schedule views.** `TechApp.jsx`'s `TechToday` now exposes a Day / Week / Month toggle mirroring the admin Schedule pattern.
  - Day view: today's jobs + next 10 upcoming (unchanged).
  - Week view: next 7 days, one section per day, each section labelled `Wed, Jun 24 · Today · N`, empty days show a dash. `showDate={false}` on `JobCard` keeps the per-day section visually clean.
  - Month view: next 30 days grouped by ISO-week (Mon-anchored) with `Week of Jun 22–Jun 28 · N jobs` headers and full date+time on each card.
  - Verified end-to-end via Playwright with the seeded tech account: all three views render, switching works, the seeded "Tomorrow's Demo Job" appears in the correct buckets.


## Latest changes (2026-06-23)
- **Phone Quote (admin "call screen") added.** New page at `/dashboard/phone-quote` (sidebar item + "+ New phone quote" button on `/dashboard/leads`) lets the office build a quote on the phone using the same wizard the customer would self-serve, then one-tap send by email + SMS:
  - Brand toggle at the top (Simcoe Mobile Wash vs Scoop It).
  - Customer search picker — autocompletes against `/api/customers`, picks an existing customer to prefill name/email/phone/address, or admin can fill in a fresh contact (creates a lead, no customer record).
  - SMW path uses the live pricing engine — same line items, bundles, min-quote and tax math as the public residential wizard. Live total in a sticky card.
  - Scoop It path mirrors the public Scoop It calculator (dogs, frequency, deodorize, take-away, monthly vs per-visit billing).
  - **Phone is required, email is optional.** When email is blank the customer gets an SMS-only quote (the Send button label switches from "Send Email + SMS" to "Send SMS"). When email is provided, the same branded PDF + Approve link goes out as the self-serve flow, and Twilio still fires for the SMS.
  - Lead is stamped `source: "phone_call"`, `created_by_user_id`, `created_by_name`. Leads dashboard shows an orange "ADMIN · PHONE CALL · {first_name}" pill on every phone-quote so Steve can tell the channel apart at a glance.
  - Backend: new `routes/phone_quote.py` with `POST /api/admin/phone-quote/smw` and `/scoopit`, both auth-required; SMW route reuses `compute_service_price`, `find_bundle`, `apply_bundle_discount`, `_build_lead_pdf_bytes`, `_customer_quote_html`, `_sms_safe_for_lead` from `server.py` (no logic duplication). Verified end-to-end via curl: SMW quote with house+gutter on 1800 sqft → $711.90 with PDF emailed + SMS fired; Scoop It quote 2 dogs weekly + deodorizer monthly → $140/month headline, lead created in the scoopit tenant pool.

- **Field Tech PWA — Phase 2 complete.** Built on top of Phase 1's login + schedule + clock in/out:
  - **Three-state photo capture** on the job detail screen — Before / During / After buttons each open the device camera (`capture=environment`), upload to `POST /api/tech/jobs/{id}/photos` as base64-in-Mongo, and thumbnail back into a 3-column grid with the kind chip overlay.
  - **Reusable Job Checklist** — surfaces the existing `customer.form` template (the same one used by the public Form Filler) inside the tech app:
    - `GET /api/tech/jobs/{id}/checklist` returns `{form, submission, customer_id, customer_name}`. If the tech has previously saved a submission for THIS job, it's pre-loaded so they can resume.
    - `POST /api/tech/jobs/{id}/checklist/submit` writes a `form_submissions` doc tagged with `job_id`, `staff_id`, `tenant_id`, `source: "tech_app"` so admin sees it in `/dashboard/forms` alongside other submissions and the existing PDF route works unchanged.
    - Frontend `ChecklistCard` renders all 5 field types (text/textarea/date/checkbox/toggle_grid), validates `required` client-side, shows a "Saved HH:MM" badge after the first submit, and allows further "Save as new submission".
  - **PWA shell polish** — new `frontend/public/tech-sw.js` service worker scoped to `/tech/` (network-first for API + SPA navigation, stale-while-revalidate for assets). Registered + manifest link injected by `useTechPwa()` hook inside `TechShell` so it only runs on the tech app, not on the marketing site. Helmet `<title>` bug fixed (was throwing "Helmet expects a string as a child of `<title>`" because of JSX expression+string mix).
  - **Seed script** `/app/backend/scripts/seed_tech_user.py` — upserts `tech@simcoemobilewash.com / Tech1234!` user + linked staff record + two demo jobs (today + tomorrow) + attaches a "Daily Job Checklist" form to a customer so the whole loop is QA-exercisable in one command. Credentials persisted to `/app/memory/test_credentials.md`.
- **Bug fix: Scoop It city pages were 100% broken.** All 8 `/dog-waste-removal-{slug}` URLs were redirecting to the SMW landing page because `App.js` registered them as static paths (no `:slug` placeholder) but the component called `useParams().slug`. Caught by testing agent. Fixed by passing `staticSlug={c.slug}` as a prop, mirroring the working CityPage pattern. Confirmed end-to-end: `/dog-waste-removal-barrie` now renders correctly with 3 JSON-LD scripts and Scoop It branding.
- **Testing gap closed.** 18/18 backend pytests pass in `/app/backend/tests/test_tech_and_referral.py` (auth, schedule, clock-in/out, day timer, photo upload+fetch, checklist GET+submit, complete job, public partner lookup). Frontend Tech PWA + Scoop It marketing + city pages verified end-to-end via testing_agent_v3_fork iteration 15.

## Latest changes (2026-06-22)
- **Scoop It monthly billing option.** The Scoop It quote calculator now defaults to monthly billing (4 visits/month for weekly, 2/month for bi-weekly) and offers an in-flow toggle between Monthly and Per-visit. One-time service forces per-visit. Lead submission persists `billing_preference` so Steve can see at a glance which prospects prefer auto-billed monthly invoices vs e-transfer per-visit. Landing-page pricing card updated with a "Monthly billing available" badge and `~$100/month all-in` callout. Leads dashboard cards show colored pills for dogs / frequency / billing preference.
- **Scoop It per-city SEO landing pages.** 8 hand-written, city-specific landing pages at `/dog-waste-removal-{slug}` targeting Barrie, Innisfil, Orillia, Bradford, Newmarket, Wasaga Beach, Midland, Collingwood. Each page has ~300 words of unique local content (neighbourhoods, FAQs, route-day callouts) plus JSON-LD LocalBusiness + BreadcrumbList + FAQPage schema for rich-result eligibility. Internal links: landing-page service-area pills now link to the matching city page; each city page links to all 7 others (good for crawl depth + topical authority).
  - `src/constants/scoopitCities.js` — content store with helpers (`getScoopitCityBySlug`, `SCOOPIT_CITIES`).
  - `src/pages/scoopit/ScoopitCityPage.jsx` — shared component, params-driven.
  - `App.js` registers all 8 routes from `SCOOPIT_CITIES.map(...)`.
- **scoopit.dog frontend (full marketing site, same codebase).** New hostname-based router serves two brands from one React app:
  - `src/lib/site.js` — `getActiveSite()` reads `window.location.hostname` (or `?site=` query for preview testing) and returns SMW or Scoop It branding.
  - `src/pages/scoopit/ScoopitLanding.jsx` — full 11-section landing page mirroring the original scoopit.dog: hero with $25/scoop callout, trust badges, How It Works, 3 service cards, Why Scoop It, Service Areas (19 cities), Pricing tiers, Who We Serve, FAQ (accordion), Testimonials, footer with Owner Login link.
  - `src/pages/scoopit/ScoopitQuote.jsx` — 2-step quote wizard with an instant pricing calculator (dogs × frequency × deodorize/take-away add-ons). Submits to `/api/public/demo-request` with `tenant_slug: "scoopit"`.
  - `App.js` routes `/` and `/quote` conditionally based on `getActiveSite()`.
  - **Backend:** `/api/public/demo-request` now accepts `tenant_slug` and validates it against the tenants collection; leads are stamped with the correct tenant_id so Scoop It leads stay in the Scoop It dashboard view. Also captures `dogs`, `frequency`, `deodorize`, `address` fields and tags lead `type: pet_waste`.
  - **Verified end-to-end via curl:** Scoop It quote → lead stamped `tenant_id: scoopit, type: pet_waste, dogs: 2, frequency: weekly`, correctly visible in Scoop It dashboard, not visible in SMW.
  - **To go live:** point `scoopit.dog` DNS at this Emergent deployment + add it as a custom domain. Hostname resolver kicks in automatically.

## Latest changes (2026-06-16)
- **Auto-sync items on Pricing save.** Saving Pricing config now propagates to the Items catalog automatically (via `sync_items_for_all_user_tenants`) — no need to remember to click the manual button. Sync runs for every tenant the saving user has access to.
- **Items ↔ Pricing services sync.** The 8 services exposed on the public Quote Wizard (House Washing, Gutter Cleaning, Window Cleaning, Roof Cleaning, Concrete/Driveway, Dryer Vent, Deck Cleaning, Fence Cleaning) are now available in the Items catalog so they can be picked when building Estimates.
  - New backend endpoint `POST /api/items/sync-from-pricing` (admin) — idempotent, mirrors each pricing service into the items catalog with `source_service_key` set. Re-running only updates synced items, never touches manual ones.
  - Frontend: "Sync from pricing" button in Items page header; synced items show a small blue "From Quote" badge in the table so they're distinguishable from manual entries.
  - Ran sync for both tenants — SMW: 8 added on top of 3 manual = 11 items. Scoop It: 8 added.
- **Quotes deprecated, removed end-to-end.** Quotes were a vestigial CRUD that overlapped with Estimates (which already has full PDF + public approve + work-order auto-creation + convert-to-invoice). Removed:
  - Backend `/api/quotes` POST/PUT/DELETE handlers (kept GET as 410 Gone with a clear deprecation message)
  - Frontend `dashboard/Quotes.jsx` page, App.js route, sidebar nav entry
  - `QuoteIn` model + unused `FileText` icon import
  - The public **"Quote Wizard"** at `/quote` (customer intake form) is unrelated and stays — it creates a *lead*, not a "quote".
- **Estimate approval flow now stamps tenant_id on auto-created work order.** Bug: `_create_work_order_from_estimate` and `_create_work_order_from_lead` were not stamping `tenant_id`, so a Scoop It estimate approval would have created a job that defaulted to no tenant (then later migrated to `smw`). Fixed — verified end-to-end that an SMW estimate creates an SMW job, a Scoop It estimate creates a Scoop It job, with no cross-contamination.
- **Backend refactor — shared infrastructure + 4 router modules extracted.** server.py: 3,111 → 2,486 lines (-20%, -625 LOC). New layout:
  - `core/state.py` — Mongo client, JWT settings, branding/HST caches, constants
  - `core/security.py` — bcrypt, JWT helpers, cookies, `get_current_user`, `require_admin`, `_scope`
  - `core/email_branding.py` — `_email_signature`, `_branding_for`, `_send_owner_email`, `_send_customer_email`, MS Graph token
  - `models.py` — all Pydantic input models
  - `routes/auth.py`, `routes/items.py`, `routes/staff.py`, `routes/partners.py` — extracted handlers, mounted via `api.include_router(...)`. Remaining domains (customers, jobs, invoices, estimates, leads, public-quote, payments, notifications, dashboard, pricing) can follow the same pattern in a future pass — server.py still loads fine and zero behavior changed; this is groundwork.
- **Multi-tenancy Phase 3 — Shared "All Schedules" overlay (P1 done).** New backend endpoint `GET /api/jobs/all-tenants` returns jobs across every tenant the user has access to, decorated with `tenant_name` + `tenant_brand_color` for color-coding. Schedule page now has an "All companies" toggle (only visible if the user owns 2+ tenants) that swaps the data source. When active: a tenant legend appears below the header, the calendar dot modifier highlights any day that has jobs, and each job card's left bar is painted with the owning tenant's brand color plus a tenant badge underneath the customer line. Default view stays scoped to the active tenant — toggle is opt-in. Two demo jobs (SMW + Scoop It) created in preview for visual verification.
- **Referral Partners system (P1).** Full end-to-end agent referral pipeline:
  - **Backend** `partners` collection (tenant-scoped via `_scope`, stamped in `TENANTED_COLLECTIONS`). New routes: `GET/POST /api/partners`, `PUT/DELETE /api/partners/{id}` (admin), `GET /api/public/partners/{slug}` (public lookup). Slug auto-generated/normalized. Each partner doc decorated with `lead_count` in the admin list.
  - **Public quote endpoints** (`/public/quote/residential`, `/public/quote/commercial`, `/public/demo-request`) now accept `referral_slug`, snapshot the partner's name to `referral_name` (so attribution survives later renames), and stamp `tenant_id: smw` on the resulting lead.
  - **Dashboard: Partners page** (`/dashboard/partners`) — admin CRUD with inline edit, active toggle, copy-link, open-in-new-tab, and live preview of the rate-card URL. Lead counts shown per partner. New sidebar nav entry "Partners".
  - **Rate card** (`/partners/:slug`) now fetches from `GET /api/public/partners/{slug}` so dashboard changes take effect immediately (static `constants/partners.js` kept as a build-time fallback). Added "Get a Quote" orange button (pre-tags `?ref={slug}`) alongside "Save as PDF". Unknown slug → home redirect.
  - **Quote wizard** reads `?ref=` query param, shows a "You've been referred by a partner" banner, and forwards `referral_slug` on submission.
  - **Leads dashboard** shows a "Referred by {name}" pill on each lead card so the office can prioritize and Steve can track which agents convert.
  - **Multi-tenancy Phase 2 complete — `scoopit` tenant initialized.** Created the second tenant via `POST /api/tenants` with slug `scoopit`, name "Scoop It", brand color `#16a34a`, logo from uploaded asset (`22.png`), website `https://scoopit.dog`. Admin `steve@simcoemobilewash.com` was auto-granted access (creator gets `tenant_ids` updated).
  - **Tenant-isolation hardening:** fixed three Phase-2 gaps where lists were `owner_id`-only: `GET /api/customers`, `GET /api/staff`, overview "upcoming_jobs". Added `staff` and `partners` to `TENANTED_COLLECTIONS`. Made invoice + estimate numbering per-tenant (`{TENANT}-YYYY-####` and `EST-####` scoped to tenant_id) so each company keeps its own sequence. CSV-import dedup is now per-tenant.

## Latest changes (2026-06-14)
- **Per-city SEO pages (P2 done):** 18 city landing pages at `/power-washing-{slug}` (barrie, orillia, collingwood, innisfil, gravenhurst, wasaga-beach, penetanguishene, midland, tay, bradford, stroud, alcona, big-bay-point, lefroy, bradford-west-gwillimbury, alliston, tecumseth, georgina). Each page: city-specific hook, neighborhoods, service highlights, FAQ, CTA to `/quote?city={Name}` (pre-fills the city), and Nearby Cities cross-links. Full SEO stack: per-page `<title>`/`<meta>`/canonical/og tags via `react-helmet-async`, `LocalBusiness` + `BreadcrumbList` JSON-LD per page, `/sitemap.xml` (20 URLs) and `/robots.txt` shipped in `frontend/public/`. Homepage `ServiceArea` grid now links each city name to its dedicated page. Unknown `/power-washing-*` slugs redirect to home via a global catch-all `*` route. Files: `frontend/src/constants/cities.js`, `frontend/src/pages/CityPage.jsx`, `frontend/src/components/marketing/ServiceArea.jsx`, `frontend/src/App.js`, `frontend/public/sitemap.xml`, `frontend/public/robots.txt`.
- Backend `CORSMiddleware` switched from `FRONTEND_URL` to `CORS_ORIGINS` env var (supports `*` or comma-separated origins).

## Latest changes (2026-06-13)
- **Bulk delete** added to 9 dashboard pages: Customers, Quotes, Estimates, Invoices, Work Orders, Leads, Items, Staff, Form Submissions. New reusable hook `useBulkSelection` (`/app/frontend/src/hooks/useBulkSelection.js`) and `<BulkDeleteBar>` component (`/app/frontend/src/components/dashboard/BulkDeleteBar.jsx`) using shadcn AlertDialog for the confirm modal. Frontend loops the existing `DELETE /api/{resource}/{id}` endpoints — no backend changes. Sticky orange floating bar shows selection count + Clear + Delete. Per-row checkboxes have testIds `{prefix}-select-{id}`; select-all is `{prefix}-select-all`; bar/dialog testIds under `{prefix}-bulk-*`. Pricing/Billing/Forms-customers tab excluded (no list-of-records delete pattern). Tested via testing_agent_v3_fork — 10/10 pages pass after fixing a partial overwrite on Jobs.jsx.
- "Pressure washing" → "Power washing" rebrand across backend PDFs, server defaults, marketing HTML/meta/title, business constants, and Hero/Nav/Footer/Register copy. Deployed.

## Latest changes (2026-06-12)
- Quote wizard: deck & concrete now require their own sqft input, fence requires linear-ft input (customer-entered, required to continue). House/windows/gutters/roof still derive from master property sqft. Bundles that add an unmeasured deck/concrete/fence service show "from $min" pricing and route the customer back to step 2 to enter the missing measurement.
- Customer CSV import (Markate export format): `POST /api/customers/import` + "Import CSV" button on Customers page. Supports residential/commercial/fleet kinds (Company → commercial, Group contains "fleet" → fleet), multi-line Additional Contacts per commercial customer, up to 16 service addresses, Group stored on record. Duplicate-safe (skips by email or name, idempotent re-import). Search box added to Customers list. Imported 1,925 customers into preview.
- Form submissions: added `DELETE /api/form-submissions/{sid}` + delete button in dashboard Submissions tab. Deleted all preview form templates (4) + submissions (2) per user request.
- Removed "Made with Emergent" badge from `frontend/public/index.html`.
- Production deployed at https://service-dispatch-50.emergent.host, custom domain simcoemobilewash.com linked and serving (www → apex 308 redirect).

## Latest changes (2026-06-10)
- **Single property-sqft input** drives every service price. The Quote wizard's Step 2 now asks for ONE number — your house / property square footage — and that value is automatically used as the qty for every selected sqft- and linear_ft-based service (Window Cleaning, Gutter Cleaning, Concrete, Deck, Roof, Fence). No more per-service measurements, no more $0 prices on the bundle screen, no more bouncing back to step 2 after picking a bundle.
- **Per-service minimum price** added. Each service in `pricing_config.services` now has a `min_price` field. Backend `compute_service_price` floors the per-service total at `min_price` whenever that service is actually billed (sqft-mode with qty > 0, or fixed). Admin → Quote Pricing has a new "Minimum price ($)" input next to "Price per sqft ($)". Existing pricing docs auto-migrate, seeding `min_price` from the service's previous `fixed_price`. The Quote wizard's live preview mirrors the same floor.
- **Quote "Thank You" page** — added one-click **Approve now** button that calls `POST /api/public/quote/{id}/approve`, which flips the lead to `booked` and auto-creates a work order. On approval, the screen switches to a success state: "Thank you, {first name}! We will be in contact to schedule the service." with a **Back to main page** button.
- **Approve token** is now returned by `POST /api/public/quote/residential` so the success page can self-approve.
- **Window Cleaning $0 bug fixed**: when a customer accepted a bundle that added new measured services (e.g., window/gutter to a House-only selection), measurements were never collected so prices showed $0. `acceptBundle` now routes back to step 2 if any newly-added service still needs a measurement.

## What's been implemented
- **Public marketing website** for Simcoe Mobile Wash (Barrie, ON · 705-431-6653)
  - Sections: Hero, Service-area marquee, Services bento (Residential, Fleet, Heavy Equipment, Commercial + 10 specialty), Testimonials (Yellow Pages reviews), Service Area (18 cities + stats), FAQ accordion, Quote form, Footer.
  - Quote form posts to `POST /api/public/demo-request`.
  - No public sign-up. Owner login is a tiny link in the footer.
- **Owner dashboard** (auth-gated, JWT cookies + Bearer fallback)
  - Overview (stats, 6-month revenue chart, upcoming jobs)
  - Leads (incoming quote requests; status pipeline: new → contacted → quoted → booked → lost)
  - Customers, Jobs, Quotes, Invoices (full CRUD)
  - Schedule (calendar view of jobs)
  - Billing (Stripe checkout for owner-side plan upgrades)
  - Settings (profile + Twilio SMS test form + Microsoft 365 email test form)
- **Backend** (FastAPI + MongoDB)
  - JWT auth (bcrypt, httpOnly cookies, Bearer fallback)
  - Customers/Jobs/Quotes/Invoices/Leads CRUD
  - Dashboard aggregates (`/api/dashboard/overview`)
  - Stripe via `emergentintegrations` (`/api/payments/checkout`, `/api/payments/status/{sid}`, `/api/webhook/stripe`)
  - Twilio SMS scaffold (`/api/notifications/sms`)
  - Microsoft Graph / Office 365 email scaffold (`/api/notifications/email`)
  - Public quote intake (`/api/public/demo-request`)
  - **Branded PDF quote sheet** generator (`reportlab`) — auto-attached to the customer M365 email and downloadable from both the public approval page (`GET /api/public/quote/{id}/pdf?token=...`) and the admin Leads page (`GET /api/leads/{id}/pdf`, auth required).
  - **Twilio SMS triggers (LIVE)** wired into the lead lifecycle: quote sent, quote approved by customer, work order scheduled (job.scheduled_at change), job completed, invoice sent, payment received. Helper: `backend/notifications.py::send_sms_safe`. Twilio account `ACe7f14d...a7ec`, from `+17059994646`.
  - **Invoice-first Stripe payment flow** (default = postpay):
    - Admin can request **full prepay** or **deposit** on any approved quote → `POST /api/leads/{lead_id}/payment-request {kind, percent?}` → generates a deposit/prepay invoice tied to the lead.
    - Default deposit % is editable in Settings → Payments (`pricing_config.default_deposit_percent`, default 25%).
    - Each invoice gets an `invoice_no` (SMW-YYYY-####) + a `public_token` and a public page **`/invoice/{id}?token=...`** with a Stripe Pay-now button.
    - Stripe Checkout session via `emergentintegrations.payments.stripe.checkout`. Success page polls `GET /api/public/invoice/{id}/payment/status` and flips invoice to paid + fires SMS receipt + admin email + Stripe webhook (`/api/webhook/stripe`) for redundancy.
    - Admin Invoices page has Send (re-emails + SMSs the public pay link) and Copy-link actions; admin can also create manual invoices that auto-generate `invoice_no` + `public_token`.
  - **Markate-themed Invoice PDFs** (`invoice_pdf.py`) — same look as estimates with SMW logo, FROM/BILL TO blocks, line items, big "Amount due" totals, orange "Pay online" callout linking to `/invoice/:id?token=…`. Auto-attached to every invoice email (standard/deposit/prepay). Endpoints: `GET /api/invoices/{id}/pdf` (admin) and `GET /api/public/invoice/{id}/pdf?token=…` (public).
  - **One-click Convert Estimate → Invoice** — `POST /api/estimates/{id}/convert-to-invoice` clones the line items + customer + grand total into a new `SMW-2026-####` invoice (kind=standard), emails the customer with the Stripe Pay-now link, flips the estimate to `status=converted` and stores `invoice_id` for linkage. Idempotent. Surfaced as an orange **Convert to invoice** button in the EstimateEditor header.
  - **Items catalog + Estimates module** (Markate-style):
    - `/dashboard/items` — services/products catalog with type, price, tax%, discount%, cost, vendor, customer-group.
    - `/dashboard/estimates` list + builder at `/dashboard/estimates/new` and `/dashboard/estimates/:id`. Customer picker auto-populates Job Location (Billing + each Service address, with access-code chip). Line items pull from the Items catalog with autocomplete; per-line totals + Subtotal / Markup% / Tax / Adjustment / Grand Total compute client-side and server-side.
    - Estimate # auto-assigned (`EST-2470, EST-2471, …`), expiry defaults to +28 days. Save / "Save & send" (email to customer with PDF + SMS pay link to phone).
    - **Branded Markate-style PDF** generator (`estimate_pdf.py`): FROM/TO blocks, JOB / JOB LOCATION with access code, line-item table (Services · Qty · Price · Discount · Tax · Total), totals, Page 2 acceptance + signature.
    - **Public approval page** at `/estimate/:id?token=...` with Download PDF + Approve (typed-name digital signature).
    - **Auto-draft on residential public quote**: every `POST /api/public/quote/residential` also seeds a draft Estimate, tied via `lead_id` and stamped `notes="Auto-imported from public quote …"` — admin can polish & re-issue from the new flow.
  - **Service-address-on-jobs**: When a job is created/edited and a customer is picked, a "Service location" dropdown lists the customer's Billing + each Service Address; the selected location is **snapshotted** into `job.service_address` (so future customer-record edits don't change historical jobs) and the legacy flat `job.address` is auto-derived. When a job's `scheduled_at` is set/changed, the customer SMS now includes `Location: <street, city, prov, postal> · Access: <access_code>` if present.
  - **Rich Customer model** — each customer is residential or commercial; carries `first_name`/`last_name`, mobile + alt phone, notification prefs (email/SMS), additional contacts (multi), a structured **Billing Address** (street/suite/city/postal/province/access_code) and an optional list of **Service Addresses** (each with its own label + access code). Legacy `name`/`address` fields are auto-derived on save so older surfaces (jobs/invoices) keep working. Editor is a clean inline full-page form (not a modal) matching the user's reference.
  - **Fleet form builder & data collection tool**:
    - Per-customer embedded form template (`customer.form`) — admin builds in `/dashboard/forms` (sections → fields → "Add field"). Field types: date, text, textarea, checkbox, toggle_grid (multi-select chips like unit numbers).
    - Public **`/forms`** page — technician picks a customer, the form loads, submits → PDF emailed to `forms@simcoemobilewash.com` and CC'd to the customer's stored `form_recipient_email` + the technician's entered email.
    - Submissions persisted in `form_submissions` with a snapshot of the template at submit time; admin can view + download each submission as a branded PDF.
    - Customer model extended with `kind` (fleet/residential/commercial) and `form_recipient_email`.

## Credentials
- Owner login: `steve@simcoemobilewash.com` / `Harman68#` (in `/app/memory/test_credentials.md`)

## Env vars to fill in to enable integrations
- Twilio: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
- Microsoft Graph: `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_FROM_ADDRESS`
- Stripe: already set (`STRIPE_API_KEY=sk_test_emergent`)

## Backlog (P0/P1)
- P1: Replace native `<input type=date>` in EstimateEditor (and `<input type=datetime-local>` in Jobs.jsx) with the shadcn Calendar — flagged iters 11 & 12.
- P1: Re-theme invoice PDFs to match the Markate estimate look (consistency).
- P1: Refactor `server.py` (~2120 lines) into routers (`leads.py`, `payments.py`, `invoices.py`, `forms.py`, `jobs.py`, `customers.py`, `estimates.py`, `items.py`).
- P1: Pre-job SMS reminders auto-fired 24h before scheduled jobs (Twilio + scheduler).
- P1: Delete or update stale pytest files — `test_quote_pricing.py`, `test_bundles.py`, `test_measurements.py`, `backend_test.py`.
- P1: Admin "Re-send PDF quote" one-click on Leads row.
- P1: Public service detail pages (per city + per service for local SEO).
- P1: Gallery of before/after photos.
- P2: "Convert estimate → invoice" one-click on approved estimates.
- P2: Bulk-add items dialog inside the EstimateEditor.
- P2: Form builder enhancements — drag-drop section/field reordering, photo upload field, signature field.
- P2: `JobUpdate` partial-update model so PATCH /api/jobs/{id} can carry just `{scheduled_at}` or `{status}`.
- P2: Customer-side public quote view shows a calendar of available slots so they can self-schedule after approval.
- P2: Invoice "balance" billing — after a deposit is paid, one-click "Send balance invoice".
- P2: Calendar drag-and-drop to reschedule jobs.
- P2: Map view of service area with route optimization.

## 2026-06 — Code Quality Recommendations Report (COMPLETE)
Applied the user's full code-quality audit (Critical + Important) with regression testing (pytest + testing agent iterations 31–32, all green):
- **Circular imports resolved**: new `backend/core/registry.py` — server.py binds itself (`registry.bind`) before mounting routers; `routes/tech.py` and `routes/phone_quote.py` resolve server helpers at call time via `registry.get`/`get_many` (no more `from server import …`). `_branding_for`/`_send_customer_email` import directly from `core.email_branding`. Monkeypatching `server.*` in tests still works (live getattr).
- **Hardcoded placeholder token removed** in `routes/phone_quote.py` preview (now `secrets.token_urlsafe(8)`).
- **Unused vars removed**: `quote_pdf.py h1`, `routes/analytics.py bucket_len`. No undefined vars or `is`-literal comparisons exist (audit items were stale).
- **PDF generators refactored**: new shared `backend/pdf_common.py` (resolve_business, make_styles, header_band, from_block, payment_methods_text, footer). `invoice_pdf.py` & `estimate_pdf.py` decomposed into `_header_lines/_party_table/_items_table/_totals_table/_pay_now_block/_acceptance_page`; `form_pdf.py` field rendering extracted (`_toggle_grid_row`, `_plain_field_row`); `core/customers.py` dedupe extracted to `_find_existing_customer`. Output byte-identical structure; 57 PDF/doc tests pass.
- **React hooks fixed** (eslint react-hooks now ZERO warnings; config at `frontend/eslint.config.mjs`): useCallback for load fns in TechApp.jsx (3x), Schedule.jsx fetchJobs, MonthlyBillingCard; useMemo for Quote enabledServices, PhoneQuote f/addons, Schedule dayJobs, Leads visible/counts, Analytics promoTotals; CompaniesCard dep fixed to [activeTenant].
- **Stable list keys**: `frontend/src/lib/uid.js newKey()`; `_k` keys on Estimates/Jobs line items and Customers contacts/addresses (stripped from payloads before save — verified via API). Content keys on Scoopit FAQ/testimonials/highlights.
- **Oversized components split**: `pages/dashboard/estimates/EstimateParts.jsx` (LineItemRow/PromoCodeRow/TierEditor), `pages/dashboard/JobLineItemsEditor.jsx` (+round2), `components/dashboard/TenantFields.jsx`, `components/quote/QuoteParts.jsx` (Step/QuotePromoField). Estimates 729→555 lines, Jobs 530→430, Quote 984→916, CompaniesCard 389→347.
- **Empty catches logged** (PhoneQuote scoopit pricing load, DiscountCodes clipboard); nested ternaries simplified (Schedule hourLabel, PhoneQuote unitPriceLabel).
- **localStorage auth**: kept per user's explicit choice (option a — minimal safeguards; admin token already 12h expiry).
- Fixed stale test credentials in `tests/backend_test.py`, `test_quote_pricing.py`, `test_bundles.py` (were admin@bluecollariq.com).

### Known pre-existing test-suite issues (NOT regressions, documented for next agent)
- Cross-file pytest runs hit `RuntimeError: Event loop is closed` (Motor client bound to first TestClient loop) — each file passes standalone.
- `test_measurements/test_bundles/test_quote_pricing` assert hardcoded prices that drifted from live owner-edited pricing config.
- `test_jobs_service_address`/`test_jobs_sms_access_code` create jobs without line items (newer validation rejects).
- Cosmetic console warnings: Recharts min-size on Analytics first paint; "<span> in <option>" hydration warning (not found in source; likely portal-derived).

## 2026-06 — Simplified Scoop It web form (Nexel lead hand-off)
- Public Scoop It `/quote` now collects ONLY: name, street address + city, mobile, email, number of dogs, frequency. No price shown, no add-on checkboxes — pure lead capture with "we'll get back to you with your quote" success screen.
- Submission → `POST /api/public/demo-request` (unchanged) → stores lead (type pet_waste), creates CRM customer, and forwards to Nexel via `GHL_SCOOPIT_WEBHOOK_URL` (verified live, status 200).
- **Quoting infrastructure preserved**: full instant-quote form kept at `frontend/src/pages/scoopit/ScoopitQuoteFull.jsx` (unrouted). To restore, swap the ScoopitQuote import in App.js. Backend pricing config, admin pricing panel, phone quote, and Stripe subscriptions untouched.
- Tested: testing agent iteration 33 — all 5 checks pass (form fields, no price, submit, validation toast, SMW wizard unaffected).

## 2026-06 — Square payments integration (SMW invoices)
- **Simcoe Mobile Wash invoices now pay through Square hosted checkout** (SANDBOX active); Scoop It tenant keeps Stripe (subscriptions + invoice checkout untouched).
- New `backend/square_payments.py`: `create_invoice_payment_link` (Checkout API quick_pay, CAD cents, idempotency keys, email prefill w/ INVALID_EMAIL fallback) + `get_order_payment_state` (order lookup + authoritative `payments.get` fallback — required for sandbox Testing Panel tender.type=OTHER).
- `POST /api/public/invoice/{iid}/pay` routes tenant==smw → Square link (stores square_order_id/payment_link on invoice + payment_transactions provider=square); scoopit → Stripe (unchanged).
- `GET /api/public/invoice/{iid}/payment/status` accepts `provider=square` (polls order state, marks paid via `_mark_invoice_paid`, persists square_payment_id). InvoiceSuccess.jsx polls with provider=square (redirect has no session_id).
- `POST /api/webhook/square` implemented with HMAC-SHA256 verification — returns 503 until `SQUARE_WEBHOOK_SIGNATURE_KEY` + `SQUARE_WEBHOOK_NOTIFICATION_URL` are set (owner must create the webhook subscription in Square Developer Console; polling covers payment detection meanwhile).
- Env (backend/.env): SQUARE_ENVIRONMENT=sandbox, SQUARE_ACCESS_TOKEN (sandbox), SQUARE_APPLICATION_ID, SQUARE_LOCATION_ID=LWK3BSQ25N321 (CAD Ottawa test location). **GO-LIVE: set SQUARE_ENVIRONMENT=production + production access token + production location id.**
- Removed "via Stripe" wording from invoice page fine print, invoice email, and PDF pay note (tenant-neutral).
- Tests: `tests/test_square_payments.py` 4/4 pass; testing agent iterations 34–35 — full browser E2E (pay with sandbox test payment → success page shows paid → invoice status=paid) GREEN.

## 2026-06 — Square GO-LIVE (production)
- backend/.env switched: SQUARE_ENVIRONMENT=production, production access token + app id (sq0idp-3hh88XNu3Ndl2hK0z_Y3rg), SQUARE_LOCATION_ID=LKC9WKCH28PM7 (active "SMW" location, CAD, card processing enabled). Sandbox creds preserved as SQUARE_SANDBOX_* keys — to test again, swap SQUARE_ENVIRONMENT=sandbox + sandbox token/location back into the main keys.
- Verified live: token authenticates, locations list returns active SMW location, backend boots with production config.
- tests/test_square_payments.py: payment-link creation tests auto-SKIP when SQUARE_ENVIRONMENT=production (never create live links from tests); 2 security tests still pass.
- ⚠️ SMW invoice PAY NOW now charges REAL cards. User must REDEPLOY for production app to pick up the new env.

## 2026-06 — GST/HST number + small invoice tweaks
- HST number **767261811RT0001** saved in pricing_config (via PUT /api/pricing/config, admin-editable) — renders as "GST/HST: 767261811RT0001" in the FROM block on all SMW invoice AND estimate PDFs (verified via pdfminer text extraction).
- New `_hst_for_doc(doc)` helper in server.py: HST prints ONLY on SMW-tenant documents (never leaks onto Scoop It-branded PDFs). Removed redundant pricing fetches at PDF call sites.
- Invoice payment success page note changed from "We'll be in touch about scheduling" to just "Thank you!" (InvoiceSuccess.jsx).

## 2026-06 — Invoice creation mirrors the estimate flow
- New full-page **InvoiceEditor** (`/dashboard/invoices/new`, `/dashboard/invoices/{id}/edit`) mirroring the estimate editor: customer picker (auto-fills email/phone), invoice type (standard/deposit/prepay), due date, status, itemized line items from Items catalog (shared LineItemRow), promo code (shared PromoCodeRow), live subtotal → promo → HST → computed Amount Due (no manual amount entry), notes, Save draft / Save & send, Preview PDF, Send/Resend.
- Invoices list: modal dialog removed — New invoice + pencil edit navigate to the editor; legacy `?new=1&customer_id` deep-link forwards; CustomerProfile "New invoice" → `/dashboard/invoices/new?customer_id=X`.
- Legacy amount-only invoices open with a seeded "Service" line equal to the old amount (totals unchanged on save).
- Backend: new `GET /api/invoices/{iid}`; InvoiceIn gained discount_code/type/value/amount fields (persist + render on PDF); **fixed** POST /invoices/{iid}/send to flip draft/unpaid → sent + set sent_at (mirrors estimates; found by testing agent iter 36); revenue_outstanding metric now includes "sent" invoices.
- Tested: testing agent iteration 36 (editor math, promo, save, PDF, legacy invoices, estimates regression — all pass) + curl verification of the send-status fix.

## 2026-06 — Nexel inbound webhook: approved quote → unscheduled Work Order
- New endpoint `POST /api/external/scoopit/approved-quote` (X-API-Key auth, same per-tenant keys from Settings → API Access — Nexel must use the **Scoop It** workspace key).
- Payload: name (or first_name/last_name), email, phone, address, city, postal_code, dogs, frequency (weekly/biweekly/onetime), notes, pricing (aliases accepted: price/total/monthly_total).
- Creates, in one call: (1) deduped **Customer** (source=nexel), (2) **Lead** in demo_requests (type pet_waste, status=approved, source=nexel — NOT echoed back to GHL to avoid loops), (3) **unscheduled Work Order** with WO number, line item ("Dog waste removal — X dogs · frequency"), price, recurrence mapped from frequency. WO shows in Jobs list with "unscheduled" pill; setting a date flips it to scheduled (existing PUT /jobs behavior).
- Returns {customer_id, lead_id, job_id, work_order_no, status:"unscheduled"}.
- Tests: tests/test_nexel_approved_quote.py 3/3 pass (auth required, records created + visible under scoopit tenant via X-Tenant-Id header, 400 on missing name). Note: admin API reads are tenant-scoped via X-Tenant-Id header.
