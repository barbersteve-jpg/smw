import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { CheckCircle2, Droplets, ArrowLeft } from "lucide-react";
import { SITES } from "@/lib/site";
import { getAnalyticsSessionId, trackEvent } from "@/lib/analytics";

const SITE = SITES.smw;

/**
 * Simplified Simcoe Mobile Wash lead-capture page.
 *
 * Deliberately dumbed down from the full residential quote wizard: we just want
 * name / phone / address / service description, then Steve calls the customer
 * back. Submissions still flow through /public/demo-request so they land in the
 * Leads dashboard AND fire both the owner SMS and owner email alerts. The
 * original wizard (Quote.jsx) is preserved for later re-activation.
 */
export default function SmwQuoteSimple() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [service, setService] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => { trackEvent("quote_started", { kind: "smw_simple" }); }, []);

  const submit = async () => {
    if (!name.trim() || !phone.trim() || !address.trim() || !service.trim()) {
      toast.error("Please fill in name, phone, address, and what you need.");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/public/demo-request", {
        name: name.trim(),
        email: (email || "").trim(),
        phone: phone.trim(),
        address: address.trim(),
        message: service.trim(),
        tenant_slug: "smw",
        analytics_session_id: getAnalyticsSessionId(),
      });
      setDone(true);
      trackEvent("quote_submitted", { kind: "smw_simple" });
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || `Submission failed. Please call us at ${SITE.phone}.`);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-6 py-16" data-testid="smw-quote-done">
      <Helmet><title>{`Request Received — ${SITE.name}`}</title></Helmet>
        <div className="max-w-lg w-full bg-white rounded-2xl p-10 text-center shadow-xl border border-slate-200">
          <CheckCircle2 size={56} className="text-firefox-orange mx-auto mb-4" />
          <h1 className="font-extrabold text-3xl text-firefox-deep mb-2">Got it — thanks {name.split(" ")[0]}!</h1>
          <p className="text-firefox-deep/70 mb-6 leading-relaxed">
            We&apos;ve received your request and Steve will be in touch shortly with your quote.
            Need to add details right now? Just give us a call.
          </p>
          <div className="space-y-2">
            <a href={`tel:${SITE.phone_e164}`} className="block px-5 py-3 rounded-md bg-firefox-orange text-white font-bold hover:bg-firefox-orange/90">Call {SITE.phone}</a>
            <Link to="/" className="block text-sm text-firefox-deep/60 hover:text-firefox-deep mt-4">← Back to home</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50" data-testid="smw-quote-page">
      <Helmet>
        <title>{`Get a Quote — ${SITE.name}`}</title>
        <meta name="description" content="Request a pressure-washing quote in 60 seconds. Serving Barrie, Innisfil, Orillia and Simcoe County." />
      </Helmet>

      <nav className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2" data-testid="smw-quote-back">
            <ArrowLeft size={18} className="text-firefox-orange" />
            <span className="font-extrabold text-xl text-firefox-deep">Simcoe <span className="text-firefox-orange">Mobile Wash</span></span>
          </Link>
          <a href={`tel:${SITE.phone_e164}`} className="text-sm font-bold text-firefox-orange hover:text-firefox-orange/80" data-testid="smw-quote-call">{SITE.phone}</a>
        </div>
      </nav>

      <div className="max-w-2xl mx-auto px-6 py-10">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-firefox-orange/10 text-firefox-orange text-xs font-bold uppercase tracking-widest mb-3">
            <Droplets size={12} /> Free Quote
          </div>
          <h1 className="font-extrabold text-3xl sm:text-4xl text-firefox-deep mb-2">Get Your Free Quote</h1>
          <p className="text-firefox-deep/65">Tell us what you need cleaned — we&apos;ll get back to you fast with pricing.</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8 space-y-5" data-testid="smw-quote-form">
          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">Full name *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Smith"
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none"
              data-testid="smw-name"
            />
          </div>

          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">Phone *</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(705) 555-0100"
              type="tel"
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none"
              data-testid="smw-phone"
            />
          </div>

          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">
              Email <span className="font-normal text-firefox-deep/50">(optional)</span>
            </label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@example.com"
              type="email"
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none"
              data-testid="smw-email"
            />
          </div>

          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">Service address *</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="123 Maple St, Barrie ON"
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none"
              data-testid="smw-address"
            />
          </div>

          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">What would you like cleaned? *</label>
            <textarea
              value={service}
              onChange={(e) => setService(e.target.value)}
              placeholder="e.g. Driveway (approx. 700 sqft), house siding, and back deck. Any grease stains near the garage."
              rows={5}
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none resize-y"
              data-testid="smw-service"
            />
            <p className="text-xs text-firefox-deep/55 mt-1.5">The more detail, the faster we can price it accurately.</p>
          </div>

          <button
            onClick={submit}
            disabled={submitting}
            data-testid="smw-submit"
            className="w-full py-4 rounded-md bg-firefox-orange hover:bg-firefox-orange/90 disabled:opacity-60 text-white font-bold shadow-lg shadow-firefox-orange/20"
          >
            {submitting ? "Sending…" : "Send My Quote Request"}
          </button>
          <p className="text-xs text-center text-firefox-deep/50">No spam. We&apos;ll only contact you about your quote.</p>
        </div>
      </div>
    </div>
  );
}
