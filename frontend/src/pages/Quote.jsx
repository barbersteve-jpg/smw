import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Home, Building2, ArrowLeft, ArrowRight, Check, Phone, Droplets, Mail, Sparkles, Square, Wind, Trees, Shrub } from "lucide-react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { BIZ } from "@/constants/business";

const ICONS = { home: Home, droplets: Droplets, sparkles: Sparkles, square: Square, wind: Wind, trees: Trees, fence: Shrub };

const SQFT_TIERS = [
  { label: "Small House", max_sqft: 1200, value: 1200 },
  { label: "Medium House", max_sqft: 1800, value: 1800 },
  { label: "Large House", max_sqft: 2500, value: 2500 },
  { label: "XL House", max_sqft: 2999, value: 2999 },
  { label: "XXL House (3,000+ sqft)", max_sqft: 3999, value: 3999 },
];

const FREQUENCIES = ["one-time", "weekly", "bi-weekly", "monthly"];

const Step = ({ n, label, active, done }) => (
  <div className="flex items-center gap-2">
    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition ${done ? "bg-firefox-orange text-white" : active ? "bg-firefox-deep text-white" : "bg-firefox-deep/10 text-firefox-deep/55"}`}>
      {done ? <Check size={14} /> : n}
    </div>
    <span className={`text-sm font-semibold hidden sm:inline ${active || done ? "text-firefox-deep" : "text-firefox-deep/45"}`}>{label}</span>
  </div>
);

export default function Quote() {
  const nav = useNavigate();
  const [pricing, setPricing] = useState(null);
  const [kind, setKind] = useState(null); // 'residential' | 'commercial'
  const [step, setStep] = useState(0); // 0=choose, 1=services, 2=property, 3=contact, 4=result
  const [services, setServices] = useState([]); // keys
  const [sqft, setSqft] = useState(1800);
  const [useCustomSqft, setUseCustomSqft] = useState(false);
  const [contact, setContact] = useState({
    first_name: "", last_name: "", email: "", phone: "",
    street_address: "", city: BIZ.cities[0], postal_code: "", email_ok: true, notes: "",
  });
  const [commercial, setCommercial] = useState({ company_name: "", building_sqft: "", frequency: "one-time" });
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => { api.get("/pricing/config").then((r) => setPricing(r.data)); }, []);

  const enabledServices = pricing?.services || [];
  const toggleService = (key) => setServices((s) => s.includes(key) ? s.filter((k) => k !== key) : [...s, key]);

  // Live preview total for residential
  const livePreview = useMemo(() => {
    if (kind !== "residential" || !pricing) return null;
    const map = Object.fromEntries(enabledServices.map((s) => [s.key, s]));
    let subtotal = 0;
    const items = [];
    for (const k of services) {
      const s = map[k]; if (!s) continue;
      let p = 0;
      if (s.pricing_mode === "fixed") p = Number(s.fixed_price || 0);
      else if (s.pricing_mode === "sqft") p = Number(s.price_per_sqft || 0) * (sqft || 0);
      else {
        const t = (s.tiers || []).find((t) => sqft <= Number(t.max_sqft));
        p = t ? Number(t.price) : Number((s.tiers || []).slice(-1)[0]?.price || 0);
      }
      items.push({ label: s.label, price: Math.round(p * 100) / 100 });
      subtotal += p;
    }
    subtotal = Math.max(subtotal, items.length ? Number(pricing.min_quote || 0) : 0);
    const tax = subtotal * Number(pricing.tax_rate || 0);
    return { items, subtotal, tax, total: subtotal + tax };
  }, [kind, services, sqft, pricing, enabledServices]);

  const canProceed1 = services.length > 0;
  const canProceed2 = kind === "residential" ? sqft >= 100 : true;
  const canProceed3 = contact.first_name && contact.last_name && contact.email && contact.phone && contact.street_address && contact.postal_code && (kind !== "commercial" || commercial.company_name);

  const submit = async () => {
    setSubmitting(true);
    try {
      if (kind === "residential") {
        const { data } = await api.post("/public/quote/residential", {
          services, sqft, ...contact,
        });
        setResult({ kind, ...data });
      } else {
        const payload = {
          services,
          company_name: commercial.company_name,
          building_sqft: Number(commercial.building_sqft) || 0,
          frequency: commercial.frequency,
          first_name: contact.first_name, last_name: contact.last_name,
          email: contact.email, phone: contact.phone,
          street_address: contact.street_address, city: contact.city, postal_code: contact.postal_code,
          notes: contact.notes,
        };
        const { data } = await api.post("/public/quote/commercial", payload);
        setResult({ kind, ...data });
      }
      setStep(4);
      toast.success("Quote request submitted!");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Submission failed.");
    } finally { setSubmitting(false); }
  };

  // ---------------- UI ----------------
  return (
    <div className="min-h-screen bg-background">
      <header className="glass-nav sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-firefox-orange text-white"><Droplets size={18} /></span>
            <div className="leading-tight">
              <div className="font-display font-extrabold text-lg text-firefox-deep tracking-tight">{BIZ.name}</div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-firefox-blue font-semibold">Free online quote</div>
            </div>
          </Link>
          <a href={BIZ.phoneHref} className="hidden sm:inline-flex items-center gap-2 text-sm font-bold text-firefox-deep">
            <Phone size={16} className="text-firefox-orange" /> {BIZ.phone}
          </a>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10">
        {step > 0 && step < 4 && (
          <div className="mb-8 flex items-center gap-4 flex-wrap">
            <Step n={1} label="Services" active={step === 1} done={step > 1} />
            <div className="h-px w-8 bg-firefox-deep/15" />
            <Step n={2} label={kind === "residential" ? "Property" : "Business"} active={step === 2} done={step > 2} />
            <div className="h-px w-8 bg-firefox-deep/15" />
            <Step n={3} label="Contact" active={step === 3} done={step > 3} />
          </div>
        )}

        {/* STEP 0 — choose kind */}
        {step === 0 && (
          <section>
            <span className="label-eyebrow text-firefox-orange">Step 1 of 4</span>
            <h1 className="font-display font-black text-4xl sm:text-5xl text-firefox-deep mt-3">Get a free online quote</h1>
            <p className="text-firefox-deep/65 mt-3 text-lg">Residential customers get an instant price. Commercial bids are reviewed and sent within 48 hours.</p>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6">
              <button data-testid="quote-residential-btn" onClick={() => { setKind("residential"); setStep(1); }}
                className="text-left rounded-2xl border-2 border-firefox-deep/10 bg-white p-8 card-lift hover:border-firefox-orange transition">
                <div className="w-14 h-14 rounded-md bg-firefox-orange/15 text-firefox-orange flex items-center justify-center"><Home size={26} /></div>
                <h3 className="font-display font-black text-2xl text-firefox-deep mt-5">Residential Quote</h3>
                <p className="text-firefox-deep/65 mt-2">House, cottage, decks, gutters, concrete and more. Instant online pricing.</p>
                <div className="mt-6 inline-flex items-center gap-2 font-bold text-firefox-orange">Get instant price <ArrowRight size={16} /></div>
              </button>

              <button data-testid="quote-commercial-btn" onClick={() => { setKind("commercial"); setStep(1); }}
                className="text-left rounded-2xl border-2 border-firefox-deep/10 bg-white p-8 card-lift hover:border-firefox-blue transition">
                <div className="w-14 h-14 rounded-md bg-firefox-blue/15 text-firefox-blue flex items-center justify-center"><Building2 size={26} /></div>
                <h3 className="font-display font-black text-2xl text-firefox-deep mt-5">Commercial Quote</h3>
                <p className="text-firefox-deep/65 mt-2">Fleet, storefronts, condos, drive-thrus, scheduled recurring service. Custom quote within 48 hours.</p>
                <div className="mt-6 inline-flex items-center gap-2 font-bold text-firefox-blue">Request a custom quote <ArrowRight size={16} /></div>
              </button>
            </div>
          </section>
        )}

        {/* STEP 1 — services */}
        {step === 1 && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-7">
            <div className="flex items-center justify-between mb-5">
              <button onClick={() => setStep(0)} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
              <span className="label-eyebrow text-firefox-blue">{kind === "residential" ? "Residential" : "Commercial"} quote</span>
            </div>
            <h2 className="font-display font-black text-3xl text-firefox-deep">Select services</h2>
            <p className="text-firefox-deep/65 mt-1 text-sm">Pick everything that applies. You can add notes later.</p>

            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {enabledServices.map((s) => {
                const Icon = ICONS[s.icon] || Home;
                const checked = services.includes(s.key);
                return (
                  <label key={s.key} data-testid={`svc-${s.key}`}
                    className={`flex items-center gap-3 rounded-md border-2 p-4 cursor-pointer transition ${checked ? "border-firefox-orange bg-firefox-orange/5" : "border-firefox-deep/10 hover:border-firefox-deep/30 bg-white"}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggleService(s.key)} className="sr-only" />
                    <div className={`w-9 h-9 rounded-md flex items-center justify-center ${checked ? "bg-firefox-orange text-white" : "bg-firefox-deep/5 text-firefox-deep/60"}`}>
                      <Icon size={18} />
                    </div>
                    <span className="font-semibold text-firefox-deep">{s.label}</span>
                    {checked && <Check size={16} className="ml-auto text-firefox-orange" />}
                  </label>
                );
              })}
            </div>

            <div className="mt-7 flex justify-end">
              <button data-testid="quote-step1-next" disabled={!canProceed1} onClick={() => setStep(2)}
                className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed px-6 py-3 rounded-md font-bold inline-flex items-center gap-2">
                Continue <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 2 — property/business */}
        {step === 2 && kind === "residential" && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-7">
            <div className="flex items-center justify-between mb-5">
              <button onClick={() => setStep(1)} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
              <span className="label-eyebrow text-firefox-blue">Property information</span>
            </div>
            <h2 className="font-display font-black text-3xl text-firefox-deep">How big is your property?</h2>
            <p className="text-firefox-deep/65 mt-1 text-sm">Pick the closest size — we&apos;ll confirm during the site visit.</p>

            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {SQFT_TIERS.map((t) => (
                <button key={t.label} data-testid={`sqft-${t.value}`} onClick={() => { setSqft(t.value); setUseCustomSqft(false); }}
                  className={`text-left rounded-md border-2 p-4 transition ${sqft === t.value && !useCustomSqft ? "border-firefox-orange bg-firefox-orange/5" : "border-firefox-deep/10 hover:border-firefox-deep/30"}`}>
                  <div className="font-display font-bold text-firefox-deep">{t.label}</div>
                  <div className="text-xs text-firefox-deep/55 mt-1">Up to {t.max_sqft.toLocaleString()} sqft</div>
                </button>
              ))}
              <button onClick={() => setUseCustomSqft(true)}
                className={`text-left rounded-md border-2 p-4 transition ${useCustomSqft ? "border-firefox-orange bg-firefox-orange/5" : "border-firefox-deep/10 hover:border-firefox-deep/30"}`}>
                <div className="font-display font-bold text-firefox-deep">Custom</div>
                <div className="text-xs text-firefox-deep/55 mt-1">Enter exact square footage</div>
              </button>
            </div>
            {useCustomSqft && (
              <div className="mt-4">
                <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Building square footage</label>
                <input data-testid="sqft-custom-input" type="number" min={100} max={20000} value={sqft} onChange={(e) => setSqft(Math.max(100, Number(e.target.value || 0)))}
                  className="mt-1.5 w-48 px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              </div>
            )}

            {livePreview && livePreview.items.length > 0 && (
              <div className="mt-7 p-5 rounded-xl bg-firefox-deep/[0.03] border border-firefox-deep/10">
                <div className="label-eyebrow text-firefox-orange">Live estimate</div>
                <div className="mt-2 space-y-1 text-sm">
                  {livePreview.items.map((i) => (
                    <div key={i.label} className="flex justify-between"><span className="text-firefox-deep/75">{i.label}</span><span className="font-semibold text-firefox-deep">${i.price.toFixed(2)}</span></div>
                  ))}
                </div>
                <div className="mt-3 pt-3 border-t border-firefox-deep/10 flex justify-between items-baseline">
                  <span className="text-sm text-firefox-deep/65">Estimated total (incl. tax)</span>
                  <span className="font-display font-black text-2xl text-firefox-orange">${livePreview.total.toFixed(2)}</span>
                </div>
                <p className="text-xs text-firefox-deep/50 mt-2">Final price confirmed after a quick site visit or photos.</p>
              </div>
            )}

            <div className="mt-7 flex justify-end">
              <button data-testid="quote-step2-next" disabled={!canProceed2} onClick={() => setStep(3)}
                className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed px-6 py-3 rounded-md font-bold inline-flex items-center gap-2">
                Continue <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {step === 2 && kind === "commercial" && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-7">
            <div className="flex items-center justify-between mb-5">
              <button onClick={() => setStep(1)} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
              <span className="label-eyebrow text-firefox-blue">Business information</span>
            </div>
            <h2 className="font-display font-black text-3xl text-firefox-deep">Tell us about your business</h2>
            <p className="text-firefox-deep/65 mt-1 text-sm">We&apos;ll prepare a custom quote and send it within 48 hours.</p>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Company name *</label>
                <input required data-testid="commercial-company" value={commercial.company_name} onChange={(e) => setCommercial({ ...commercial, company_name: e.target.value })}
                  className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Building sqft (approx.)</label>
                <input type="number" data-testid="commercial-sqft" value={commercial.building_sqft} onChange={(e) => setCommercial({ ...commercial, building_sqft: e.target.value })}
                  className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">How often?</label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {FREQUENCIES.map((f) => (
                    <button key={f} type="button" onClick={() => setCommercial({ ...commercial, frequency: f })}
                      className={`px-4 py-2 rounded-full text-sm font-semibold border-2 transition ${commercial.frequency === f ? "border-firefox-orange bg-firefox-orange/10 text-firefox-orange" : "border-firefox-deep/10 text-firefox-deep/70 hover:border-firefox-deep/30"}`}>
                      {f}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-7 flex justify-end">
              <button data-testid="quote-step2-next-comm" disabled={!commercial.company_name} onClick={() => setStep(3)}
                className="btn-primary disabled:opacity-40 px-6 py-3 rounded-md font-bold inline-flex items-center gap-2">
                Continue <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 3 — contact */}
        {step === 3 && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-7">
            <div className="flex items-center justify-between mb-5">
              <button onClick={() => setStep(2)} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
              <span className="label-eyebrow text-firefox-blue">Contact information</span>
            </div>
            <h2 className="font-display font-black text-3xl text-firefox-deep">Where should we send the quote?</h2>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <input data-testid="contact-first" required placeholder="First name *" value={contact.first_name} onChange={(e) => setContact({ ...contact, first_name: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input data-testid="contact-last" required placeholder="Last name *" value={contact.last_name} onChange={(e) => setContact({ ...contact, last_name: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input data-testid="contact-street" required placeholder="Street address *" value={contact.street_address} onChange={(e) => setContact({ ...contact, street_address: e.target.value })} className="md:col-span-2 px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <select value={contact.city} onChange={(e) => setContact({ ...contact, city: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                {BIZ.cities.map((c) => <option key={c}>{c}</option>)}
                <option>Other / nearby</option>
              </select>
              <input data-testid="contact-postal" required placeholder="Postal code *" value={contact.postal_code} onChange={(e) => setContact({ ...contact, postal_code: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input data-testid="contact-phone" required type="tel" placeholder="Primary phone *" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input data-testid="contact-email" required type="email" placeholder="Email *" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <textarea data-testid="contact-notes" rows={3} placeholder="Additional notes (gates, parking, pets, surfaces, photos)" value={contact.notes} onChange={(e) => setContact({ ...contact, notes: e.target.value })} className="md:col-span-2 px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              {kind === "residential" && (
                <label className="md:col-span-2 inline-flex items-center gap-2 text-sm text-firefox-deep/75">
                  <input type="checkbox" checked={contact.email_ok} onChange={(e) => setContact({ ...contact, email_ok: e.target.checked })} className="accent-firefox-orange" />
                  Is it okay for us to correspond with you via email?
                </label>
              )}
            </div>

            {kind === "residential" && livePreview && livePreview.items.length > 0 && (
              <div className="mt-6 p-4 rounded-xl bg-firefox-orange/5 border border-firefox-orange/20 flex items-center justify-between">
                <span className="text-sm text-firefox-deep/75">Your estimated total (incl. HST)</span>
                <span className="font-display font-black text-2xl text-firefox-orange">${livePreview.total.toFixed(2)}</span>
              </div>
            )}

            <div className="mt-7 flex justify-end">
              <button data-testid="quote-submit" disabled={!canProceed3 || submitting} onClick={submit}
                className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed px-6 py-3 rounded-md font-bold inline-flex items-center gap-2">
                {submitting ? "Sending..." : kind === "residential" ? "Get my quote" : "Request my quote"} <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 4 — result */}
        {step === 4 && result && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-8 text-center">
            <div className="w-16 h-16 rounded-full bg-firefox-orange/15 text-firefox-orange flex items-center justify-center mx-auto"><Check size={28} /></div>
            <h2 className="font-display font-black text-3xl text-firefox-deep mt-5">
              {result.kind === "residential" ? "Here's your estimate" : "We received your request"}
            </h2>

            {result.kind === "residential" ? (
              <>
                <p className="text-firefox-deep/65 mt-2">Estimated total based on {sqft.toLocaleString()} sqft. We&apos;ll confirm during a quick site visit.</p>
                <div className="mt-7 max-w-md mx-auto text-left">
                  <div className="space-y-2">
                    {result.line_items.map((i) => (
                      <div key={i.label} className="flex justify-between text-sm"><span className="text-firefox-deep/75">{i.label}</span><span className="font-semibold text-firefox-deep">${i.price.toFixed(2)}</span></div>
                    ))}
                  </div>
                  <div className="mt-4 pt-4 border-t border-firefox-deep/10 space-y-1">
                    <div className="flex justify-between text-sm text-firefox-deep/65"><span>Subtotal</span><span>${result.subtotal.toFixed(2)}</span></div>
                    <div className="flex justify-between text-sm text-firefox-deep/65"><span>HST</span><span>${result.tax.toFixed(2)}</span></div>
                    <div className="flex justify-between items-baseline mt-2">
                      <span className="font-display font-bold text-lg text-firefox-deep">Total</span>
                      <span className="font-display font-black text-3xl text-firefox-orange">${result.total.toFixed(2)} <span className="text-sm text-firefox-deep/60 font-normal">{result.currency}</span></span>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-firefox-deep/65 mt-2">Thanks! We&apos;ve received your details and will email a custom quote within 48 hours. For urgent work, call {BIZ.phone}.</p>
            )}

            <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
              <a href={BIZ.phoneHref} className="btn-secondary px-6 py-3 rounded-md font-bold inline-flex items-center justify-center gap-2"><Phone size={16} /> Call {BIZ.phone}</a>
              <button onClick={() => nav("/")} className="px-6 py-3 rounded-md font-bold border border-firefox-deep/15 text-firefox-deep hover:border-firefox-blue inline-flex items-center justify-center gap-2">Back to website</button>
            </div>
            <p className="text-xs text-firefox-deep/55 mt-5">A copy was emailed to you and to our team.</p>
          </section>
        )}
      </main>
    </div>
  );
}
