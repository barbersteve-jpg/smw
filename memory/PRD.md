# Simcoe Mobile Wash — Product Notes

## Original problem statement
1. Build a site similar to https://www.getjobber.com/industries/pressure-washing-software/
2. Pivoted: rebuild the public-facing site as the user's real business website (https://www.simcoemobilewash.com — currently offline). Dashboard remains the owner's private back-office.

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
- P1: Make `PUT /api/customers/{id}` PATCH-semantic (today it overwrites omitted fields with empty strings — flagged by testing agent iter 9).
- P1: Refactor `server.py` into routers (`/app/backend/routes/leads.py`, `payments.py`, `invoices.py`, `forms.py`, etc.) — currently ~2000 lines.
- P1: Pre-job SMS reminders auto-fired 24h before scheduled jobs (Twilio + scheduler).
- P1: Replace outdated credentials in `/app/backend/tests/test_quote_pricing.py` (uses `admin@bluecollariq.com`).
- P1: Admin "Re-send PDF quote" one-click on Leads row.
- P1: Public service detail pages (per city + per service for local SEO).
- P1: Gallery of before/after photos.
- P2: Form builder enhancements — drag-drop section/field reordering, photo upload field, signature field.
- P2: `JobUpdate` partial-update model so PATCH /api/jobs/{id} can carry just `{scheduled_at}` or `{status}` (flagged in iter 7).
- P2: Customer-side public quote view shows a calendar of available slots so they can self-schedule after approval.
- P2: Invoice "balance" billing — after a deposit is paid, one-click "Send balance invoice".
- P2: Calendar drag-and-drop to reschedule jobs.
- P2: Map view of service area with route optimization.
