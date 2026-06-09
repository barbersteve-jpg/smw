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

## Credentials
- Owner login: `admin@bluecollariq.com` / `Admin@12345` (in `/app/memory/test_credentials.md`)

## Env vars to fill in to enable integrations
- Twilio: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
- Microsoft Graph: `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_FROM_ADDRESS`
- Stripe: already set (`STRIPE_API_KEY=sk_test_emergent`)

## Backlog (P0/P1)
- P1: Admin email notification on new public quote (use existing MS Graph endpoint)
- P1: Public service detail pages (per city + per service for local SEO)
- P1: Gallery of before/after photos
- P2: Public testimonials submitted by customers (review collection link)
- P2: SMS reminders auto-fired 24h before scheduled jobs (Twilio + scheduler)
- P2: Calendar drag-and-drop to reschedule jobs
- P2: Customer portal (signed link to view their quote/invoice/pay)
- P2: Map view of service area with route optimization
