import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { CheckCircle2, PawPrint, ArrowLeft } from "lucide-react";
import { SITES } from "@/lib/site";

const SITE = SITES.scoopit;

// Simple pricing model mirroring scoopit.dog's calculator:
//   base $25/visit for 1 dog weekly. +$5 each additional dog. Bi-weekly +$3. One-time = $100 base flat (deep clean).
//   Deodorize add-on $10/visit. Take-the-poop $5/visit.
// Monthly billing: weekly = 4 visits/mo, bi-weekly = 2 visits/mo (rounded for simple, predictable invoicing).
const PRICING = {
  weekly: { base: 25, per_extra_dog: 5, period: "/visit", visits_per_month: 4 },
  biweekly: { base: 28, per_extra_dog: 5, period: "/visit", visits_per_month: 2 },
  onetime: { base: 100, per_extra_dog: 15, period: "one-time", visits_per_month: 0 },
};

function computePrice({ dogs, frequency, deodorize, takeAway }) {
  const p = PRICING[frequency];
  if (!p) return null;
  let perVisit = p.base + p.per_extra_dog * Math.max(0, (dogs || 1) - 1);
  if (deodorize) perVisit += 10;
  if (takeAway) perVisit += 5;
  const monthly = p.visits_per_month > 0 ? perVisit * p.visits_per_month : 0;
  return { perVisit, monthly, period: p.period, visitsPerMonth: p.visits_per_month };
}

export default function ScoopitQuote() {
  const [step, setStep] = useState(1);
  const [dogs, setDogs] = useState(1);
  const [frequency, setFrequency] = useState("weekly");
  const [deodorize, setDeodorize] = useState(false);
  const [takeAway, setTakeAway] = useState(false);
  // Billing preference: "per_visit" or "monthly". Monthly only available for recurring frequencies.
  const [billing, setBilling] = useState("monthly");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("Barrie");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const estimate = useMemo(() => computePrice({ dogs, frequency, deodorize, takeAway }), [dogs, frequency, deodorize, takeAway]);
  const isRecurring = frequency !== "onetime";
  // Force per_visit billing on one-time service (no monthly possible).
  const effectiveBilling = isRecurring ? billing : "per_visit";

  const submit = async () => {
    if (!name.trim() || !email.trim() || !phone.trim()) {
      toast.error("Please fill in name, email and phone.");
      return;
    }
    setSubmitting(true);
    try {
      const priceLabel = effectiveBilling === "monthly"
        ? `$${estimate.monthly}/month (~${estimate.visitsPerMonth} visits)`
        : `$${estimate.perVisit}${estimate.period === "/visit" ? "/visit" : " one-time"}`;
      const { data } = await api.post("/public/demo-request", {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        address: `${address}, ${city}`.replace(/^,\s*/, ""),
        message: `Quote: ${priceLabel} — Dogs: ${dogs}, Frequency: ${frequency}, Deodorize: ${deodorize ? "yes" : "no"}, Take-away: ${takeAway ? "yes" : "no"}, Billing: ${effectiveBilling}`,
        tenant_slug: "scoopit",
        dogs,
        frequency,
        deodorize,
        take_away: takeAway,
        billing_preference: effectiveBilling,
      });
      if (data?.estimate_url) {
        // A real tracked estimate (EST-#) was created — take the customer
        // straight to their approval page.
        window.location.assign(data.estimate_url);
        return;
      }
      setDone(true);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Submission failed. Please call us at " + SITE.phone);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="min-h-screen bg-emerald-50/30 flex items-center justify-center px-6 py-16" data-testid="scoopit-quote-done">
        <Helmet><title>Quote Received — Scoop It</title></Helmet>
        <div className="max-w-lg w-full bg-white rounded-2xl p-10 text-center shadow-xl border border-emerald-100">
          <CheckCircle2 size={56} className="text-emerald-600 mx-auto mb-4" />
          <h1 className="font-extrabold text-3xl text-emerald-950 mb-2">We got it! 🐾</h1>
          <p className="text-emerald-900/75 mb-6 leading-relaxed">
            Thanks, {name.split(" ")[0]}. We&apos;ll review your yard details and get back to you within a few hours with a firm schedule.
            Your estimated rate is{" "}
            <span className="font-bold text-emerald-700">
              {effectiveBilling === "monthly"
                ? `$${estimate.monthly}/month`
                : `$${estimate.perVisit}${estimate.period === "/visit" ? "/visit" : " one-time"}`}
            </span>.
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
        <meta name="description" content="Get your instant dog waste removal quote in 60 seconds. Serving Vaughan, King City, Aurora, Newmarket, Bradford, Innisfil & Barrie along the Hwy 400 corridor. Weekly service from $25/visit." />
      </Helmet>

      <nav className="bg-white border-b border-emerald-100">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2" data-testid="scoopit-quote-back">
            <ArrowLeft size={18} className="text-emerald-700" />
            <img src={SITE.logoUrl} alt="scoopit.dog logo" className="h-11 w-auto" data-testid="scoopit-quote-logo" />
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
          <p className="text-emerald-900/70">Tell us about your yard — you&apos;ll get a real, ready-to-approve quote instantly.</p>
        </div>

        {/* Stepper */}
        <div className="flex items-center gap-2 mb-6 max-w-md mx-auto">
          {[1, 2].map((n) => (
            <div key={n} className={`flex-1 h-1.5 rounded-full ${step >= n ? "bg-emerald-600" : "bg-emerald-200"}`} />
          ))}
        </div>

        {step === 1 && (
          <div className="bg-white rounded-2xl shadow-sm border border-emerald-100 p-6 sm:p-8 space-y-6" data-testid="scoopit-quote-step-1">
            <div>
              <label className="font-bold text-emerald-950 block mb-3">Number of Dogs</label>
              <div className="grid grid-cols-4 gap-2">
                {[1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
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

            <div className="space-y-2">
              <label className="font-bold text-emerald-950 block">Add-ons</label>
              <label className="flex items-center gap-3 p-3 rounded-lg border-2 border-emerald-200 cursor-pointer hover:bg-emerald-50/50">
                <input type="checkbox" checked={deodorize} onChange={(e) => setDeodorize(e.target.checked)} className="w-5 h-5 accent-emerald-600" data-testid="scoopit-addon-deodorize" />
                <div className="flex-1">
                  <div className="font-bold text-emerald-950 text-sm">🌸 Deodorizing Treatment</div>
                  <div className="text-xs text-emerald-900/65">Pet-safe, eco-friendly</div>
                </div>
                <span className="font-bold text-emerald-700 text-sm">+$10/visit</span>
              </label>
              <label className="flex items-center gap-3 p-3 rounded-lg border-2 border-emerald-200 cursor-pointer hover:bg-emerald-50/50">
                <input type="checkbox" checked={takeAway} onChange={(e) => setTakeAway(e.target.checked)} className="w-5 h-5 accent-emerald-600" data-testid="scoopit-addon-takeaway" />
                <div className="flex-1">
                  <div className="font-bold text-emerald-950 text-sm">🐾 Take the Poop With Us</div>
                  <div className="text-xs text-emerald-900/65">Bag it and remove it</div>
                </div>
                <span className="font-bold text-emerald-700 text-sm">+$5/visit</span>
              </label>
            </div>

            {/* Billing preference selector — recurring only */}
            {isRecurring && (
              <div>
                <label className="font-bold text-emerald-950 block mb-3">How would you like to be billed?</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setBilling("monthly")}
                    data-testid="scoopit-billing-monthly"
                    className={`p-4 rounded-lg border-2 text-left transition ${billing === "monthly" ? "border-emerald-600 bg-emerald-50" : "border-emerald-200 bg-white hover:bg-emerald-50/60"}`}
                  >
                    <div className="font-bold text-emerald-950 flex items-center justify-between">
                      <span>Monthly</span>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white uppercase tracking-widest">Easier</span>
                    </div>
                    <div className="text-xs text-emerald-900/65 mt-1">One predictable invoice per month. Auto-billed.</div>
                  </button>
                  <button
                    onClick={() => setBilling("per_visit")}
                    data-testid="scoopit-billing-per-visit"
                    className={`p-4 rounded-lg border-2 text-left transition ${billing === "per_visit" ? "border-emerald-600 bg-emerald-50" : "border-emerald-200 bg-white hover:bg-emerald-50/60"}`}
                  >
                    <div className="font-bold text-emerald-950">Per visit</div>
                    <div className="text-xs text-emerald-900/65 mt-1">Pay only when we come. E-transfer or credit card.</div>
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-700 text-white p-6 text-center" data-testid="scoopit-estimate-display">
              <div className="text-xs font-bold uppercase tracking-widest opacity-80 mb-1">Your Estimate</div>
              {effectiveBilling === "monthly" ? (
                <>
                  <div className="font-extrabold text-5xl mb-1">${estimate.monthly}<span className="text-2xl font-bold opacity-80">/mo</span></div>
                  <div className="text-sm opacity-90">~{estimate.visitsPerMonth} visits/month · works out to ${estimate.perVisit}/visit</div>
                </>
              ) : (
                <>
                  <div className="font-extrabold text-5xl mb-1">${estimate.perVisit}</div>
                  <div className="text-sm opacity-90">{estimate.period === "/visit" ? "per visit · billed each visit" : "one-time deep clean"}</div>
                </>
              )}
            </div>

            <button
              onClick={() => setStep(2)}
              data-testid="scoopit-step1-next"
              className="w-full py-4 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-lg shadow-emerald-600/20"
            >
              Continue → Tell us about you
            </button>
          </div>
        )}

        {step === 2 && (
          <div className="bg-white rounded-2xl shadow-sm border border-emerald-100 p-6 sm:p-8 space-y-5" data-testid="scoopit-quote-step-2">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="font-bold text-emerald-950 text-sm block mb-1.5">Full name *</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-name" />
              </div>
              <div>
                <label className="font-bold text-emerald-950 text-sm block mb-1.5">Phone *</label>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(705) 555-0100" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-phone" />
              </div>
            </div>
            <div>
              <label className="font-bold text-emerald-950 text-sm block mb-1.5">Email *</label>
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@example.com" type="email" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-email" />
            </div>
            <div className="grid sm:grid-cols-[2fr_1fr] gap-4">
              <div>
                <label className="font-bold text-emerald-950 text-sm block mb-1.5">Street address</label>
                <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="123 Maple St" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-address" />
              </div>
              <div>
                <label className="font-bold text-emerald-950 text-sm block mb-1.5">City</label>
                <select value={city} onChange={(e) => setCity(e.target.value)} className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none bg-white" data-testid="scoopit-city">
                  {["Barrie", "Innisfil", "Bradford", "Newmarket", "Aurora", "King City", "Vaughan", "Orillia", "Midland", "Wasaga Beach", "Collingwood", "Other"].map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-emerald-700/70">Your estimate</div>
                {effectiveBilling === "monthly" ? (
                  <div className="font-extrabold text-2xl text-emerald-900">${estimate.monthly}<span className="text-sm font-normal text-emerald-700/80 ml-1">/month</span></div>
                ) : (
                  <div className="font-extrabold text-2xl text-emerald-900">${estimate.perVisit}<span className="text-sm font-normal text-emerald-700/80 ml-1">{estimate.period === "/visit" ? "/visit" : "one-time"}</span></div>
                )}
              </div>
              <button onClick={() => setStep(1)} className="text-sm font-bold text-emerald-700 hover:text-emerald-900" data-testid="scoopit-step2-edit">Edit</button>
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
        )}
      </div>
    </div>
  );
}
