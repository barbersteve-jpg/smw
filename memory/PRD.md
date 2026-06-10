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
  - **Twilio SMS triggers** wired into the lead lifecycle (graceful no-op until env vars provided): quote sent, quote approved by customer, work order scheduled (job.scheduled_at change), job completed. Helper: `backend/notifications.py::send_sms_safe`.

## Credentials
- Owner login: `steve@simcoemobilewash.com` / `Harman68#` (in `/app/memory/test_credentials.md`)

## Env vars to fill in to enable integrations
- Twilio: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
- Microsoft Graph: `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_FROM_ADDRESS`
- Stripe: already set (`STRIPE_API_KEY=sk_test_emergent`)

## Backlog (P0/P1)
- P0 (next): **Stripe Checkout for approved quotes** — Full prepay for monthly/recurring services; 25% deposit required for jobs > $2,000, balance later. Test key already provided via `emergentintegrations`.
- P1: Twilio credentials — once user provides `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`/`TWILIO_FROM_NUMBER`, the four SMS triggers go live automatically (already wired).
- P1: Admin "Send PDF quote" button on the lead row that re-emails the customer with the latest PDF attached.
- P1: Public service detail pages (per city + per service for local SEO)
- P1: Gallery of before/after photos
- P2: Refactor `server.py` into routers (`/app/backend/routes/leads.py`, `payments.py`, etc.) — currently ~1370 lines.
- P2: `JobUpdate` partial-update model so PATCH /api/jobs/{id} can carry just `{scheduled_at}` or `{status}` (flagged by testing agent, iteration 7).
- P2: Customer-side public quote view shows a calendar of available slots so they can self-schedule after approval.
- P2: SMS reminders auto-fired 24h before scheduled jobs (Twilio + scheduler)
- P2: Calendar drag-and-drop to reschedule jobs
- P2: Map view of service area with route optimization
