import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { CheckCircle2, PawPrint, ArrowLeft } from "lucide-react";
import { SITES } from "@/lib/site";
import { getAnalyticsSessionId, trackEvent } from "@/lib/analytics";

const SITE = SITES.scoopit;

const CITIES = ["Barrie", "Innisfil", "Orillia", "Midland", "Wasaga Beach", "Collingwood", "Newmarket", "Bradford", "Other"];

// Simplified lead-capture form: name, address, mobile, email, dogs, frequency.
// Submissions flow to /public/demo-request which mirrors them to the Nexel/GHL
// webhook. The full instant-quote flow is preserved in ScoopitQuoteFull.jsx.
export default function ScoopitQuote() {
  const [dogs, setDogs] = useState(1);
  const [frequency, setFrequency] = useState("weekly");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("Barrie");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => { trackEvent("quote_started", { kind: "scoopit" }); }, []);

  const submit = async () => {
    if (!name.trim() || !email.trim() || !phone.trim()) {
      toast.error("Please fill in name, email and mobile number.");
      return;
    }
    if (!address.trim()) {
      toast.error("Please enter your address.");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/public/demo-request", {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        address: `${address.trim()}, ${city}`.replace(/^,\s*/, ""),
        message: `Website form — Dogs: ${dogs}, Frequency: ${frequency}`,
        tenant_slug: "scoopit",
        dogs,
        frequency,
        analytics_session_id: getAnalyticsSessionId(),
      });
      setDone(true);
      trackEvent("quote_submitted", { kind: "scoopit" });
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Submission failed. Please call us at " + SITE.phone);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="min-h-screen bg-emerald-50/30 flex items-center justify-center px-6 py-16" data-testid="scoopit-quote-done">
        <Helmet><title>Request Received — Scoop It</title></Helmet>
        <div className="max-w-lg w-full bg-white rounded-2xl p-10 text-center shadow-xl border border-emerald-100">
          <CheckCircle2 size={56} className="text-emerald-600 mx-auto mb-4" />
          <h1 className="font-extrabold text-3xl text-emerald-950 mb-2">We got it! 🐾</h1>
          <p className="text-emerald-900/75 mb-6 leading-relaxed">
            Thanks, {name.split(" ")[0]}. We&apos;ll review your yard details and get back to you shortly with your quote and schedule.
          </p>
          <div className="space-y-2">
            <a href={`tel:${SITE.phone_e164}`} className="block px-5 py-3 rounded-md bg-emerald-600 text-white font-bold hover:bg-emerald-700">Need to add notes? Call {SITE.phone}</a>
            <Link to="/" className="block text-sm text-emerald-700 hover:text-emerald-900 mt-4">← Back to home</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-emerald-50/30" data-testid="scoopit-quote-page">
      <Helmet>
        <title>Get a Quote — Scoop It Dog Waste Removal</title>
        <meta name="description" content="Request your dog waste removal quote in 60 seconds. Serving Barrie, Innisfil, Orillia and Simcoe County." />
      </Helmet>

      <nav className="bg-white border-b border-emerald-100">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2" data-testid="scoopit-quote-back">
            <ArrowLeft size={18} className="text-emerald-700" />
            <span className="font-extrabold text-xl text-emerald-900">Scoop<span className="text-emerald-600">It</span></span>
          </Link>
          <a href={`tel:${SITE.phone_e164}`} className="text-sm font-bold text-emerald-700 hover:text-emerald-900">{SITE.phone}</a>
        </div>
      </nav>

      <div className="max-w-3xl mx-auto px-6 py-10">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold uppercase tracking-widest mb-3">
            <PawPrint size={12} /> Free Quote
          </div>
          <h1 className="font-extrabold text-3xl sm:text-4xl text-emerald-950 mb-2">Get Your Free Quote</h1>
          <p className="text-emerald-900/70">Tell us about your yard — we&apos;ll get back to you with your quote right away.</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-emerald-100 p-6 sm:p-8 space-y-6" data-testid="scoopit-quote-form">
          <div>
            <label className="font-bold text-emerald-950 block mb-3">Number of Dogs</label>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setDogs(n)}
                  data-testid={`scoopit-dogs-${n}`}
                  className={`py-3 rounded-lg font-bold border-2 transition ${dogs === n ? "border-emerald-600 bg-emerald-600 text-white" : "border-emerald-200 bg-white hover:bg-emerald-50 text-emerald-900"}`}
                >
                  {n === 4 ? "4+" : n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="font-bold text-emerald-950 block mb-3">How Often?</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { k: "weekly", label: "Weekly", sub: "Most popular" },
                { k: "biweekly", label: "Bi-weekly", sub: "Every 2 weeks" },
                { k: "onetime", label: "One-time", sub: "Deep clean" },
              ].map((f) => (
                <button
                  key={f.k}
                  type="button"
                  onClick={() => setFrequency(f.k)}
                  data-testid={`scoopit-freq-${f.k}`}
                  className={`p-3 rounded-lg border-2 text-left transition ${frequency === f.k ? "border-emerald-600 bg-emerald-50" : "border-emerald-200 bg-white hover:bg-emerald-50/60"}`}
                >
                  <div className="font-bold text-emerald-950">{f.label}</div>
                  <div className="text-xs text-emerald-900/65 mt-0.5">{f.sub}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="font-bold text-emerald-950 text-sm block mb-1.5">Full name *</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-name" />
            </div>
            <div>
              <label className="font-bold text-emerald-950 text-sm block mb-1.5">Mobile *</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(705) 555-0100" type="tel" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-phone" />
            </div>
          </div>
          <div>
            <label className="font-bold text-emerald-950 text-sm block mb-1.5">Email *</label>
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@example.com" type="email" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-email" />
          </div>
          <div className="grid sm:grid-cols-[2fr_1fr] gap-4">
            <div>
              <label className="font-bold text-emerald-950 text-sm block mb-1.5">Street address *</label>
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="123 Maple St" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-address" />
            </div>
            <div>
              <label className="font-bold text-emerald-950 text-sm block mb-1.5">City</label>
              <select value={city} onChange={(e) => setCity(e.target.value)} className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none bg-white" data-testid="scoopit-city">
                {CITIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <button
            onClick={submit}
            disabled={submitting}
            data-testid="scoopit-submit"
            className="w-full py-4 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold shadow-lg shadow-emerald-600/20"
          >
            {submitting ? "Sending…" : "Send My Quote Request"}
          </button>
          <p className="text-xs text-center text-emerald-900/55">No spam. We&apos;ll only contact you about your yard.</p>
        </div>
      </div>
    </div>
  );
}
