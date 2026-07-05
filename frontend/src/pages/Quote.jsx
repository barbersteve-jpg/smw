import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Home, Building2, ArrowLeft, ArrowRight, Check, Phone, Droplets, Mail, Sparkles, Square, Wind, Trees, Shrub } from "lucide-react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { BIZ } from "@/constants/business";
import BrandMark from "@/components/BrandMark";
import AddressAutocomplete from "@/components/AddressAutocomplete";
import { getAnalyticsSessionId, trackEvent } from "@/lib/analytics";

const ICONS = { home: Home, droplets: Droplets, sparkles: Sparkles, square: Square, wind: Wind, trees: Trees, fence: Shrub };

const FREQUENCIES = ["one-time", "weekly", "bi-weekly", "monthly"];

// Commercial estimate service categories — building, windows, walkways, fleet, other.
// `unit` drives whether we show a measurement input and its label; `null` = no measurement.
const COMMERCIAL_SERVICES = [
  { key: "building", label: "Building", emoji: "🏢", unit: "sqft", placeholder: "e.g. 5000" },
  { key: "windows", label: "Windows", emoji: "🪟", unit: "# of panes", placeholder: "e.g. 40" },
  { key: "walkway", label: "Walkway/Sidewalk", emoji: "🚶", unit: "sqft", placeholder: "e.g. 1200" },
  { key: "fleet", label: "Fleet", emoji: "🚚", unit: "vehicles", placeholder: "e.g. 8" },
  { key: "other", label: "Other", emoji: "✨", unit: null },
];

// Fleet vehicle types — shown only when Fleet is selected. Used to brief the
// estimator about equipment + chemicals needed before the on-site walkthrough.
const FLEET_TYPES = [
  "Pickup truck",
  "Cargo van",
  "Box / straight truck",
  "Tractor-trailer",
  "Dump truck",
  "Bus / coach",
  "Heavy equipment",
  "Other",
];

// Services that need their OWN measurement from the customer (not derived from the house sqft)
const SEPARATE_MEASURE = {
  deck_cleaning: { label: "Deck area", unit_word: "sq ft", placeholder: "e.g. 300" },
  concrete_cleaning: { label: "Concrete / driveway area", unit_word: "sq ft", placeholder: "e.g. 600" },
  fence_cleaning: { label: "Fence length", unit_word: "linear ft", placeholder: "e.g. 120" },
};

const UNIT_LABEL = {
  sqft: { full: "square feet", short: "sqft", placeholder: "e.g. 1800", help: "Enter the building's exterior square footage." },
  linear_ft: { full: "linear feet", short: "lin ft", placeholder: "e.g. 120", help: "Enter total linear feet (perimeter)." },
  none: { full: "fixed price", short: "", placeholder: "", help: "Flat-rate service, no measurement needed." },
};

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
  const [searchParams] = useSearchParams();
  const presetCity = searchParams.get("city");
  const referralSlug = (searchParams.get("ref") || "").trim().toLowerCase();
  const initialCity = presetCity && BIZ.cities.includes(presetCity) ? presetCity : BIZ.cities[0];
  const [pricing, setPricing] = useState(null);
  const [kind, setKind] = useState(null); // 'residential' | 'commercial'
  const [step, setStep] = useState(0); // 0=choose, 1=services, 2=property, 25=bundles, 3=contact, 4=result
  const [services, setServices] = useState([]); // keys
  const [propertySqft, setPropertySqft] = useState(""); // master house/property square footage — used as qty for house-based services
  const [extraMeasurements, setExtraMeasurements] = useState({}); // per-service inputs for deck / concrete / fence
  const [bundleKey, setBundleKey] = useState(null);
  const [contact, setContact] = useState({
    first_name: "", last_name: "", email: "", phone: "",
    street_address: "", city: initialCity, postal_code: "", email_ok: true, notes: "",
  });
  const [commercial, setCommercial] = useState({
    company_name: "",
    frequency: "one-time",
    services: [],           // ["building","windows","walkway","fleet","other"]
    measurements: { building: "", windows: "", walkway: "", fleet: "" },
    fleet_types: [],         // Pickup, Cargo van, etc — only used when "fleet" is in services
    other_notes: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [promo, setPromo] = useState({ code: "", status: "" });   // status: "" | "valid" | "invalid" | reason
  const [leadId, setLeadId] = useState("");                        // from /public/quote/lead-start on residential contact step

  useEffect(() => { api.get("/pricing/config").then((r) => setPricing(r.data)); }, []);
  useEffect(() => { trackEvent("quote_started", { kind: "web" }); }, []);

  // Residential: save the visitor as a lead the MOMENT they finish contact info,
  // before they've picked any services. Prevents dupes on final submit by
  // sending leadId back with the residential POST.
  const startLead = async () => {
    if (leadId) return leadId;  // idempotent — don't re-create if already started
    try {
      const { data } = await api.post("/public/quote/lead-start", {
        ...contact,
        referral_slug: referralSlug,
        analytics_session_id: getAnalyticsSessionId(),
        promo_code: promo.status === "valid" ? promo.code : "",
      });
      setLeadId(data.lead_id || "");
      trackEvent("quote_contact_saved", {});
      return data.lead_id || "";
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not save your info — please try again.");
      return "";
    }
  };

  const enabledServices = pricing?.services || [];
  const toggleService = (key) => setServices((s) => s.includes(key) ? s.filter((k) => k !== key) : [...s, key]);

  // Auto-derive measurements: house-based services use the single property sqft value, while
  // deck / concrete / fence use their own customer-entered measurement. We populate for ALL
  // measured services (not just selected) so bundle previews show real prices for additional
  // services the bundle might add. Services with unit="none" use their fixed price.
  const measurements = useMemo(() => {
    const sqft = Number(propertySqft || 0);
    const out = {};
    for (const s of enabledServices) {
      const unit = s.unit || "sqft";
      if (unit === "none" || s.pricing_mode === "fixed") continue;
      out[s.key] = SEPARATE_MEASURE[s.key] ? Number(extraMeasurements[s.key] || 0) : sqft;
    }
    return out;
  }, [propertySqft, extraMeasurements, enabledServices]);

  // Helper: price one service using the master property sqft (mirrors backend compute_service_price)
  const priceFor = (s) => {
    if (!s) return 0;
    const unit = s.unit || "sqft";
    const minPrice = Number(s.min_price || 0);
    if (s.pricing_mode === "fixed" || unit === "none") return Math.max(Number(s.fixed_price || 0), minPrice);
    const qty = Number(measurements[s.key] || 0);
    if (qty <= 0) return 0;
    if (s.pricing_mode === "sqft") return Math.max(Number(s.price_per_sqft || 0) * qty, minPrice);
    const sorted = [...(s.tiers || [])].sort((a, b) => Number(a.max_sqft) - Number(b.max_sqft));
    const t = sorted.find((x) => qty <= Number(x.max_sqft));
    return Math.max(t ? Number(t.price) : Number(sorted.slice(-1)[0]?.price || 0), minPrice);
  };

  // Bundles where ALL bundle services overlap with user's selection — show ones that ADD value (more services than user has)
  const matchingBundles = useMemo(() => {
    if (!pricing || !services.length) return [];
    const map = Object.fromEntries((pricing.services || []).map((s) => [s.key, s]));
    const selectedSet = new Set(services);
    const out = [];
    for (const b of (pricing.bundles || [])) {
      const bundleSet = new Set(b.service_keys || []);
      // Bundle must include ALL of user's selection (superset or equal) and have valid services
      const isSuperset = [...selectedSet].every((k) => bundleSet.has(k));
      if (!isSuperset) continue;
      const items = (b.service_keys || []).map((k) => {
        const sv = map[k];
        const raw = Math.round(priceFor(sv) * 100) / 100;
        // Bundle may add a deck/concrete/fence service the user hasn't measured yet — preview at its minimum ("from") price
        const needsInput = SEPARATE_MEASURE[k] && Number(measurements[k] || 0) <= 0 && sv?.pricing_mode !== "fixed";
        const price = needsInput ? Math.round(Number(sv?.min_price || 0) * 100) / 100 : raw;
        return { key: k, label: sv?.label || k, unit: sv?.unit || "sqft", qty: Number(measurements[k] || 0), price, from_min: !!needsInput };
      });
      const original = items.reduce((s, i) => s + i.price, 0);
      const dtype = (b.discount_type || "percent").toLowerCase();
      const dval = Number(b.discount_value || 0);
      const discount = Math.min(original, dtype === "percent" ? Math.round(original * (dval / 100) * 100) / 100 : Math.round(dval * 100) / 100);
      const bundle_total = Math.round((original - discount) * 100) / 100;
      out.push({ ...b, items, original, discount, bundle_total, is_current: bundleSet.size === selectedSet.size });
    }
    // Sort: current selection match first, then by savings desc
    out.sort((a, b) => (b.discount - a.discount));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pricing, services, measurements]);

  // Live preview total for residential (applies selected bundle discount if any)
  const livePreview = useMemo(() => {
    if (kind !== "residential" || !pricing) return null;
    const map = Object.fromEntries(enabledServices.map((s) => [s.key, s]));
    let subtotal = 0;
    const items = [];
    for (const k of services) {
      const s = map[k]; if (!s) continue;
      const p = priceFor(s);
      items.push({ label: s.label, price: Math.round(p * 100) / 100 });
      subtotal += p;
    }
    // apply bundle discount if applicable
    let discount = 0;
    let bundle = null;
    if (bundleKey) {
      bundle = (pricing.bundles || []).find((b) => b.key === bundleKey);
      if (bundle) {
        const needed = new Set(bundle.service_keys || []);
        const has = services.length && [...needed].every((k) => services.includes(k));
        if (has) {
          const dtype = (bundle.discount_type || "percent").toLowerCase();
          const dval = Number(bundle.discount_value || 0);
          discount = Math.min(subtotal, dtype === "percent" ? subtotal * (dval / 100) : dval);
          subtotal = subtotal - discount;
        }
      }
    }
    subtotal = Math.max(subtotal, items.length ? Number(pricing.min_quote || 0) : 0);
    const tax = subtotal * Number(pricing.tax_rate || 0);
    return { items, discount, bundle, subtotal, tax, total: subtotal + tax };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, services, measurements, pricing, enabledServices, bundleKey]);

  const canProceed1 = services.length > 0;
  const isMeasured = (s) => s && (s.unit || "sqft") !== "none" && s.pricing_mode !== "fixed";
  // Master sqft input is needed only when a selected service derives from the house size
  const anyMeasuredService = services.some((k) => {
    const s = enabledServices.find((x) => x.key === k);
    return isMeasured(s) && !SEPARATE_MEASURE[k];
  });
  // Deck / concrete / fence: selected services that need their own measurement
  const separateNeeded = services.filter((k) => {
    const s = enabledServices.find((x) => x.key === k);
    return isMeasured(s) && SEPARATE_MEASURE[k];
  });
  const canProceed2 = kind === "residential"
    ? (!anyMeasuredService || Number(propertySqft || 0) > 0) && separateNeeded.every((k) => Number(extraMeasurements[k] || 0) > 0)
    : true;
  const canProceed3 = contact.first_name && contact.last_name && contact.email && contact.phone && contact.street_address && contact.postal_code && (kind !== "commercial" || (commercial.company_name && commercial.services.length > 0));

  const submit = async () => {
    setSubmitting(true);
    try {
      if (kind === "residential") {
        const { data } = await api.post("/public/quote/residential", {
          services, measurements, bundle_key: bundleKey, referral_slug: referralSlug, ...contact,
          analytics_session_id: getAnalyticsSessionId(),
          promo_code: promo.status === "valid" ? promo.code : "",
          lead_id: leadId,   // upgrade the same lead created at contact step
        });
        setResult({ kind, ...data });
        trackEvent("quote_submitted", { kind: "residential", total: data.total });
      } else {
        // Map commercial measurements to numeric ints; concat "Other" notes into the notes field
        const meas = {};
        for (const k of ["building", "windows", "walkway", "fleet"]) {
          const v = Number(commercial.measurements[k]);
          if (v > 0 && commercial.services.includes(k)) meas[k] = Math.round(v);
        }
        const combinedNotes = [
          contact.notes,
          commercial.services.includes("other") && commercial.other_notes ? `Other services requested: ${commercial.other_notes}` : "",
        ].filter(Boolean).join("\n\n");
        const payload = {
          services: commercial.services,
          measurements: meas,
          fleet_types: commercial.services.includes("fleet") ? commercial.fleet_types : [],
          company_name: commercial.company_name,
          building_sqft: Number(meas.building || 0),  // legacy field for backward compat
          frequency: commercial.frequency,
          first_name: contact.first_name, last_name: contact.last_name,
          email: contact.email, phone: contact.phone,
          street_address: contact.street_address, city: contact.city, postal_code: contact.postal_code,
          notes: combinedNotes,
          referral_slug: referralSlug,
          analytics_session_id: getAnalyticsSessionId(),
          promo_code: promo.status === "valid" ? promo.code : "",
        };
        const { data } = await api.post("/public/quote/commercial", payload);
        setResult({ kind, ...data });
        trackEvent("quote_submitted", { kind: "commercial" });
      }
      setStep(4);
      toast.success("Quote request submitted!");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Submission failed.");
    } finally { setSubmitting(false); }
  };

  // Accept a bundle: expand services to bundle's services + remember key. If the bundle adds a
  // deck/concrete/fence service the customer hasn't measured yet, send them back to step 2 to enter it.
  const acceptBundle = (b) => {
    const keys = b.service_keys || [];
    setServices(keys);
    setBundleKey(b.key);
    const missing = keys.filter((k) => {
      const s = enabledServices.find((x) => x.key === k);
      return isMeasured(s) && SEPARATE_MEASURE[k] && Number(extraMeasurements[k] || 0) <= 0;
    });
    if (missing.length) {
      toast.info(`Almost there — enter your ${missing.map((k) => SEPARATE_MEASURE[k].label.toLowerCase()).join(" and ")} to finalize the bundle price.`);
      setStep(2);
      return;
    }
    // Contact info was already captured up-front — submit the full quote now.
    submit();
  };
  const skipBundle = () => { setBundleKey(null); submit(); };

  // Approve from the success page → triggers backend to flip to "booked" and auto-create work order
  const [approving, setApproving] = useState(false);
  const [approved, setApproved] = useState(false);
  const approveNow = async () => {
    if (!result?.id || !result?.approve_token) {
      toast.error("Missing approval token. Please call us to approve your quote.");
      return;
    }
    setApproving(true);
    try {
      await api.post(`/public/quote/${result.id}/approve`, { token: result.approve_token });
      setApproved(true);
      toast.success("Quote approved!");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Approval failed. Please try again.");
    } finally { setApproving(false); }
  };

  // ---------------- UI ----------------
  return (
    <div className="min-h-screen bg-background">
      <header className="glass-nav sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <BrandMark size={44} />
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
        {referralSlug && (
          <div className="mb-6 rounded-lg border border-firefox-orange/30 bg-firefox-orange/8 px-4 py-3 text-sm text-firefox-deep flex items-center gap-2" data-testid="quote-referral-banner">
            <span className="inline-block w-2 h-2 rounded-full bg-firefox-orange" />
            <span>You&apos;ve been referred by a partner — your details will be tagged so we can prioritize your quote.</span>
          </div>
        )}
        {step > 0 && step < 4 && (
          <div className="mb-8 flex items-center gap-4 flex-wrap">
            {kind === "residential" && (
              <>
                <Step n={1} label="Contact" active={step === 3} done={step !== 3 && step > 0} />
                <div className="h-px w-8 bg-firefox-deep/15" />
                <Step n={2} label="Services" active={step === 1} done={step === 2 || step === 25} />
                <div className="h-px w-8 bg-firefox-deep/15" />
                <Step n={3} label="Property" active={step === 2} done={step === 25} />
                <div className="h-px w-8 bg-firefox-deep/15" />
                <Step n={4} label="Bundle" active={step === 25} done={false} />
              </>
            )}
            {kind === "commercial" && (
              <>
                <Step n={1} label="Business" active={step === 2} done={step > 2} />
                <div className="h-px w-8 bg-firefox-deep/15" />
                <Step n={2} label="Contact" active={step === 3} done={step > 3} />
              </>
            )}
          </div>
        )}

        {/* STEP 0 — choose kind */}
        {step === 0 && (
          <section>
            <span className="label-eyebrow text-firefox-orange">Step 1 of 4</span>
            <h1 className="font-display font-black text-4xl sm:text-5xl text-firefox-deep mt-3">Get a free online quote</h1>
            <p className="text-firefox-deep/65 mt-3 text-lg">Residential customers get a fast, no-obligation price the moment they submit their contact info. Commercial bids are reviewed and sent within 48 hours.</p>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6">
              <button data-testid="quote-residential-btn" onClick={() => { setKind("residential"); setStep(3); }}
                className="text-left rounded-2xl border-2 border-firefox-deep/10 bg-white p-8 card-lift hover:border-firefox-orange transition">
                <div className="w-14 h-14 rounded-md bg-firefox-orange/15 text-firefox-orange flex items-center justify-center"><Home size={26} /></div>
                <h3 className="font-display font-black text-2xl text-firefox-deep mt-5">Residential Quote</h3>
                <p className="text-firefox-deep/65 mt-2">House, cottage, decks, gutters, concrete and more. Fast online pricing.</p>
                <div className="mt-6 inline-flex items-center gap-2 font-bold text-firefox-orange">Start my quote <ArrowRight size={16} /></div>
              </button>

              <button data-testid="quote-commercial-btn" onClick={() => { setKind("commercial"); setStep(2); }}
                className="text-left rounded-2xl border-2 border-firefox-deep/10 bg-white p-8 card-lift hover:border-firefox-blue transition">
                <div className="w-14 h-14 rounded-md bg-firefox-blue/15 text-firefox-blue flex items-center justify-center"><Building2 size={26} /></div>
                <h3 className="font-display font-black text-2xl text-firefox-deep mt-5">Commercial Quote</h3>
                <p className="text-firefox-deep/65 mt-2">Fleet, storefronts, condos, drive-thrus, scheduled recurring service. Custom quote within 48 hours.</p>
                <div className="mt-6 inline-flex items-center gap-2 font-bold text-firefox-blue">Request a custom quote <ArrowRight size={16} /></div>
              </button>
            </div>
          </section>
        )}

        {/* STEP 1 — services (residential) — reached after contact form */}
        {step === 1 && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-7">
            <div className="flex items-center justify-between mb-5">
              <button onClick={() => setStep(3)} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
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
            <h2 className="font-display font-black text-3xl text-firefox-deep">Enter your property size</h2>
            <p className="text-firefox-deep/65 mt-1 text-sm">Approximate is fine — we&apos;ll confirm during the site visit.{separateNeeded.length > 0 && " Deck, concrete and fence are measured separately below."}</p>

            {anyMeasuredService && (
              <div className="mt-6 rounded-xl border-2 border-firefox-orange/40 bg-firefox-orange/[0.04] p-6">
                <label htmlFor="property-sqft" className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/65">
                  Your house / property square footage *
                </label>
                <div className="mt-2 flex items-center gap-3 flex-wrap">
                  <input
                    id="property-sqft"
                    data-testid="property-sqft"
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    placeholder="e.g. 1800"
                    value={propertySqft}
                    onChange={(e) => setPropertySqft(Math.max(0, Number(e.target.value || 0)).toString())}
                    className="w-56 px-4 py-3 rounded-md border-2 border-firefox-deep/15 text-lg font-bold text-firefox-deep"
                  />
                  <span className="text-sm font-semibold text-firefox-deep/65">square feet</span>
                </div>
                <p className="text-xs text-firefox-deep/55 mt-3">Tip: most homes in Simcoe County are 1,200 – 2,500 sqft. Use the assessed living area on your property tax bill if you&apos;re not sure.</p>
              </div>
            )}

            <div className="mt-6 space-y-3">
              {services.map((k) => {
                const s = enabledServices.find((x) => x.key === k);
                if (!s) return null;
                const unit = s.unit || "sqft";
                const fixed = unit === "none" || s.pricing_mode === "fixed";
                const sep = !fixed && SEPARATE_MEASURE[k];
                const livePrice = priceFor(s);
                return (
                  <div key={k} data-testid={`svc-row-${k}`} className={`rounded-md border px-4 py-3 bg-white ${sep ? "border-firefox-blue/30 bg-firefox-blue/[0.03]" : "border-firefox-deep/10"}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-firefox-deep">{s.label}</div>
                        <div className="text-xs text-firefox-deep/55 mt-0.5">
                          {fixed
                            ? "Flat-rate service"
                            : sep
                              ? `$${Number(s.price_per_sqft || 0).toFixed(2)}/${(UNIT_LABEL[unit] || {}).short || "sqft"}${Number(s.min_price || 0) > 0 ? ` · $${Number(s.min_price).toFixed(0)} min` : ""}`
                              : `Calculated from your property size · $${Number(s.price_per_sqft || 0).toFixed(2)}/${(UNIT_LABEL[unit] || {}).short || "sqft"}${Number(s.min_price || 0) > 0 ? ` · $${Number(s.min_price).toFixed(0)} min` : ""}`}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] uppercase tracking-widest text-firefox-deep/50">Live price</div>
                        <div data-testid={`svc-price-${k}`} className="font-display font-black text-xl text-firefox-orange">${livePrice.toFixed(2)}</div>
                      </div>
                    </div>
                    {sep && (
                      <div className="mt-3 pt-3 border-t border-firefox-blue/15 flex items-center gap-3 flex-wrap">
                        <label htmlFor={`measure-${k}`} className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/65">
                          {SEPARATE_MEASURE[k].label} *
                        </label>
                        <input
                          id={`measure-${k}`}
                          data-testid={`measure-input-${k}`}
                          type="number"
                          min={1}
                          step={1}
                          inputMode="numeric"
                          placeholder={SEPARATE_MEASURE[k].placeholder}
                          value={extraMeasurements[k] || ""}
                          onChange={(e) => setExtraMeasurements((m) => ({ ...m, [k]: Math.max(0, Number(e.target.value || 0)).toString() }))}
                          className="w-40 px-3 py-2 rounded-md border-2 border-firefox-deep/15 font-bold text-firefox-deep"
                        />
                        <span className="text-sm font-semibold text-firefox-deep/65">{SEPARATE_MEASURE[k].unit_word}</span>
                        {Number(extraMeasurements[k] || 0) <= 0 && <span className="text-xs font-semibold text-firefox-orange">Required to continue</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {livePreview && livePreview.items.length > 0 && (
              <div className="mt-7 p-5 rounded-xl bg-firefox-deep/[0.03] border border-firefox-deep/10" data-testid="quote-live-estimate-property">
                <div className="label-eyebrow text-firefox-orange">Live estimate</div>
                <ul className="mt-2 space-y-1 text-sm">
                  {livePreview.items.map((i) => (
                    <li key={i.label} className="flex justify-between"><span className="text-firefox-deep/75">{i.label}</span><span className="font-semibold text-firefox-deep">${i.price.toFixed(2)}</span></li>
                  ))}
                </ul>
                <div className="mt-3 pt-3 border-t border-firefox-deep/10 flex justify-between items-baseline">
                  <span className="text-sm text-firefox-deep/65">Estimated total (incl. HST)</span>
                  <span className="font-display font-black text-2xl text-firefox-orange">${livePreview.total.toFixed(2)}</span>
                </div>
                <p className="text-xs text-firefox-deep/50 mt-2">Final price confirmed after a quick site visit or photos.</p>
              </div>
            )}

            <div className="mt-7 flex justify-end">
              <button data-testid="quote-step2-next" disabled={!canProceed2 || submitting}
                onClick={() => {
                  if (kind === "residential" && matchingBundles.length > 0) setStep(25);
                  else submit();
                }}
                className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed px-6 py-3 rounded-md font-bold inline-flex items-center gap-2">
                Continue <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 2.5 — BUNDLE AND SAVE */}
        {step === 25 && kind === "residential" && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-7">
            <div className="flex items-center justify-between mb-5">
              <button onClick={() => setStep(2)} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
              <span className="label-eyebrow text-firefox-orange">Bundle &amp; Save</span>
            </div>
            <h2 className="font-display font-black text-3xl text-firefox-deep">Save more when you bundle</h2>
            <p className="text-firefox-deep/65 mt-1 text-sm">Add a few more services and unlock a discount — or continue with what you picked.</p>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
              {matchingBundles.map((b) => (
                <article key={b.key} className={`relative rounded-2xl border-2 p-6 flex flex-col bg-white card-lift h-full ${b.badge ? "border-firefox-orange" : "border-firefox-deep/10"}`}>
                  {b.badge && (
                    <span className="absolute -top-3 left-6 bg-firefox-orange text-white text-[10px] font-bold uppercase tracking-widest px-3 py-1 rounded-full">
                      {b.badge}
                    </span>
                  )}
                  <div className="inline-flex items-center self-start bg-firefox-orange/15 text-firefox-orange text-xs font-bold uppercase tracking-widest rounded-full px-3 py-1">
                    You save ${b.discount.toFixed(2)}
                  </div>
                  <h3 className="font-display font-black text-xl text-firefox-deep mt-4">{b.label}</h3>

                  <ul className="mt-4 space-y-2 flex-1">
                    {b.items.map((it) => (
                      <li key={it.key} className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2 text-firefox-deep">
                          <Check size={14} className="text-firefox-orange" />
                          {it.label}
                        </span>
                        <span className="text-firefox-deep/55 text-xs">{it.from_min ? "from " : ""}${it.price.toFixed(2)}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-5 pt-4 border-t border-firefox-deep/10">
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs text-firefox-deep/55">Original</span>
                      <span className="text-firefox-deep/55 text-sm line-through">${b.original.toFixed(2)}</span>
                    </div>
                    <div className="flex items-baseline justify-between mt-1">
                      <span className="text-sm font-semibold text-firefox-deep">Bundle price</span>
                      <span className="font-display font-black text-3xl text-firefox-orange">{b.items.some((it) => it.from_min) ? "from " : ""}${b.bundle_total.toFixed(2)}</span>
                    </div>
                    <p className="text-[10px] uppercase tracking-widest text-firefox-deep/45 mt-1">Before tax</p>
                  </div>

                  <button data-testid={`bundle-select-${b.key}`} onClick={() => acceptBundle(b)}
                    className="mt-5 w-full btn-secondary py-3 rounded-md font-bold inline-flex items-center justify-center gap-2">
                    Select bundle <ArrowRight size={16} />
                  </button>
                </article>
              ))}
            </div>

            <div className="mt-8 flex flex-col sm:flex-row gap-3 items-center justify-between p-5 rounded-xl bg-firefox-deep/[0.03] border border-firefox-deep/10">
              <div>
                <div className="font-display font-bold text-firefox-deep">No thanks — continue with my selection</div>
                <div className="text-xs text-firefox-deep/55 mt-0.5">Stick with what you picked at full price.</div>
              </div>
              <button data-testid="bundle-skip" onClick={skipBundle} className="px-5 py-2.5 rounded-md text-sm font-bold border-2 border-firefox-deep/15 text-firefox-deep hover:border-firefox-orange hover:text-firefox-orange transition">
                Continue without bundle
              </button>
            </div>
          </section>
        )}

        {step === 2 && kind === "commercial" && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-7">
            <div className="flex items-center justify-between mb-5">
              <button onClick={() => { setStep(0); setKind(null); }} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
              <span className="label-eyebrow text-firefox-blue">Business information</span>
            </div>
            <h2 className="font-display font-black text-3xl text-firefox-deep">Tell us about your business</h2>
            <p className="text-firefox-deep/65 mt-1 text-sm">Pick what you&apos;d like cleaned and roughly how much — we&apos;ll prep a custom quote within 48 hours.</p>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Company name *</label>
                <input required data-testid="commercial-company" value={commercial.company_name} onChange={(e) => setCommercial({ ...commercial, company_name: e.target.value })}
                  className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">What do you need cleaned? *</label>
                <div className="mt-2 grid grid-cols-2 md:grid-cols-5 gap-2">
                  {COMMERCIAL_SERVICES.map((s) => {
                    const on = commercial.services.includes(s.key);
                    return (
                      <button key={s.key} type="button" data-testid={`commercial-service-${s.key}`}
                        onClick={() => {
                          setCommercial((c) => ({
                            ...c,
                            services: on ? c.services.filter((x) => x !== s.key) : [...c.services, s.key],
                          }));
                        }}
                        className={`px-3 py-3 rounded-lg border-2 transition text-center ${on ? "border-firefox-orange bg-firefox-orange/5" : "border-firefox-deep/10 hover:border-firefox-deep/30"}`}>
                        <div className="text-2xl">{s.emoji}</div>
                        <div className="font-bold text-sm text-firefox-deep mt-1">{s.label}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Per-service measurement inputs (only show for selected) */}
              {commercial.services.filter((k) => k !== "other").map((k) => {
                const s = COMMERCIAL_SERVICES.find((x) => x.key === k);
                if (!s || !s.unit) return null;
                return (
                  <div key={k}>
                    <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">{s.label} — {s.unit} (approx.)</label>
                    <input type="number" min="0" data-testid={`commercial-measure-${k}`}
                      value={commercial.measurements[k] || ""}
                      onChange={(e) => setCommercial({ ...commercial, measurements: { ...commercial.measurements, [k]: e.target.value } })}
                      placeholder={s.placeholder || ""}
                      className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                  </div>
                );
              })}

              {/* "Other" notes input */}
              {commercial.services.includes("other") && (
                <div className="md:col-span-2">
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Tell us what else you&apos;d like cleaned</label>
                  <textarea rows="3" data-testid="commercial-other-notes"
                    value={commercial.other_notes}
                    onChange={(e) => setCommercial({ ...commercial, other_notes: e.target.value })}
                    placeholder="e.g. dumpster pad, awnings, parking garage…"
                    className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                </div>
              )}

              {/* Fleet vehicle types (only when Fleet is selected) */}
              {commercial.services.includes("fleet") && (
                <div className="md:col-span-2">
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Vehicle types (select all that apply)</label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {FLEET_TYPES.map((t) => {
                      const on = commercial.fleet_types.includes(t);
                      return (
                        <button key={t} type="button" data-testid={`commercial-fleet-type-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+$/, "")}`}
                          onClick={() => setCommercial((c) => ({
                            ...c,
                            fleet_types: on ? c.fleet_types.filter((x) => x !== t) : [...c.fleet_types, t],
                          }))}
                          className={`px-3 py-1.5 rounded-full text-sm font-semibold border-2 transition ${on ? "border-firefox-orange bg-firefox-orange/10 text-firefox-orange" : "border-firefox-deep/10 text-firefox-deep/70 hover:border-firefox-deep/30"}`}>
                          {t}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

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
              <button data-testid="quote-step2-next-comm"
                disabled={!commercial.company_name || commercial.services.length === 0}
                onClick={() => setStep(3)}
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
              {kind === "residential" ? (
                <button onClick={() => { setStep(0); setKind(null); }} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
              ) : (
                <button onClick={() => setStep(2)} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
              )}
              <span className="label-eyebrow text-firefox-blue">Contact information</span>
            </div>
            <h2 className="font-display font-black text-3xl text-firefox-deep">
              {kind === "residential" ? "First, tell us how to reach you" : "Where should we send the quote?"}
            </h2>
            {kind === "residential" && (
              <p className="text-firefox-deep/65 mt-2 text-sm">We&apos;ll save your info now so you can jump straight to your quote — no waiting, no risk.</p>
            )}

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <input data-testid="contact-first_name" required placeholder="First name *" value={contact.first_name} onChange={(e) => setContact({ ...contact, first_name: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input data-testid="contact-last_name" required placeholder="Last name *" value={contact.last_name} onChange={(e) => setContact({ ...contact, last_name: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <div className="md:col-span-2">
                <AddressAutocomplete
                  value={contact.street_address}
                  onChange={(v) => setContact({ ...contact, street_address: v })}
                  onSelect={(a) => setContact((prev) => ({
                    ...prev,
                    street_address: a.street || a.formatted || prev.street_address,
                    city: BIZ.cities.includes(a.city) ? a.city : (a.city || prev.city),
                    postal_code: a.postal_code || prev.postal_code,
                  }))}
                  placeholder="Street address *"
                  testid="contact-street_address"
                  required
                  className="w-full"
                />
              </div>
              <select data-testid="contact-city" value={contact.city} onChange={(e) => setContact({ ...contact, city: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                {BIZ.cities.map((c) => <option key={c}>{c}</option>)}
                <option>Other / nearby</option>
              </select>
              <input data-testid="contact-postal_code" required placeholder="Postal code *" value={contact.postal_code} onChange={(e) => setContact({ ...contact, postal_code: e.target.value })} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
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
              <div className="mt-6 p-4 rounded-xl bg-firefox-orange/5 border border-firefox-orange/20 flex items-center justify-between" data-testid="quote-contact-preview">
                <span className="text-sm text-firefox-deep/75">Selected services live estimate (incl. HST)</span>
                <span className="font-display font-black text-2xl text-firefox-orange">${livePreview.total.toFixed(2)}</span>
              </div>
            )}

            <QuotePromoField promo={promo} setPromo={setPromo} />

            <div className="mt-7 flex justify-end">
              {kind === "residential" ? (
                <button
                  data-testid="quote-contact-continue"
                  disabled={!canProceed3 || submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    const lid = await startLead();
                    setSubmitting(false);
                    if (lid) setStep(1);
                  }}
                  className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed px-6 py-3 rounded-md font-bold inline-flex items-center gap-2"
                >
                  {submitting ? "Saving..." : "Continue to services"} <ArrowRight size={16} />
                </button>
              ) : (
                <button data-testid="quote-submit" disabled={!canProceed3 || submitting} onClick={submit}
                  className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed px-6 py-3 rounded-md font-bold inline-flex items-center gap-2">
                  {submitting ? "Sending..." : "Request my quote"} <ArrowRight size={16} />
                </button>
              )}
            </div>
          </section>
        )}

        {/* STEP 4 — result */}
        {step === 4 && result && (
          <section data-testid="quote-result" className="rounded-2xl border border-firefox-deep/10 bg-white p-8 text-center">
            <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto ${approved ? "bg-emerald-100 text-emerald-600" : "bg-firefox-orange/15 text-firefox-orange"}`}>
              <Check size={28} />
            </div>

            {approved ? (
              <>
                <h2 data-testid="approved-heading" className="font-display font-black text-3xl text-firefox-deep mt-5">
                  Thank you{contact.first_name ? `, ${contact.first_name}` : ""}!
                </h2>
                <p className="text-firefox-deep/70 mt-3 text-lg max-w-md mx-auto">
                  We will be in contact to schedule the service.
                </p>
                <p className="text-firefox-deep/55 mt-2 text-sm">
                  A confirmation was sent to {contact.email || "your email"}. Questions? Call {BIZ.phone}.
                </p>
                <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
                  <button
                    data-testid="approved-back-home"
                    onClick={() => nav("/")}
                    className="btn-primary px-6 py-3 rounded-md font-bold inline-flex items-center justify-center gap-2"
                  >
                    Back to main page <ArrowRight size={16} />
                  </button>
                  <a href={BIZ.phoneHref} className="px-6 py-3 rounded-md font-bold border border-firefox-deep/15 text-firefox-deep hover:border-firefox-blue inline-flex items-center justify-center gap-2">
                    <Phone size={16} /> Call {BIZ.phone}
                  </a>
                </div>
              </>
            ) : (
              <>
                <h2 className="font-display font-black text-3xl text-firefox-deep mt-5">
                  {result.kind === "residential" ? "Here's your estimate" : "We received your request"}
                </h2>

                {result.kind === "residential" ? (
                  <>
                    <p className="text-firefox-deep/65 mt-2">Estimated total based on the measurements you provided. We&apos;ll confirm during a quick site visit.</p>
                    <div className="mt-7 max-w-md mx-auto text-left">
                      {result.discount > 0 && result.discount_source === "bundle" && result.bundle_label && (
                        <div className="mb-4 rounded-md bg-firefox-orange/10 border border-firefox-orange/30 px-3 py-2 text-sm font-semibold text-firefox-orange" data-testid="quote-bundle-applied">
                          Bundle applied: {result.bundle_label} (saved ${(result.discount || 0).toFixed(2)})
                        </div>
                      )}
                      {result.discount > 0 && result.discount_source === "promo" && result.promo_code && (
                        <div className="mb-4 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm font-semibold text-emerald-800" data-testid="quote-promo-applied-summary">
                          Promo <span className="font-mono">{result.promo_code}</span> applied — saved ${(result.discount || 0).toFixed(2)}
                        </div>
                      )}
                      <div className="space-y-2">
                        {result.line_items.map((i) => (
                          <div key={i.label} className="flex justify-between text-sm">
                            <span className="text-firefox-deep/75">
                              {i.label}
                              {i.unit && i.unit !== "none" && i.qty > 0 && (
                                <span className="text-firefox-deep/45 ml-1.5 text-xs">({i.qty.toLocaleString()} {(UNIT_LABEL[i.unit] || {}).short})</span>
                              )}
                            </span>
                            <span className="font-semibold text-firefox-deep">${i.price.toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                      <div className="mt-4 pt-4 border-t border-firefox-deep/10 space-y-1">
                        {result.discount > 0 && (
                          <div className="flex justify-between text-sm text-firefox-orange font-semibold" data-testid="quote-discount-row">
                            <span>
                              {result.discount_source === "promo" && result.promo_code
                                ? <>Promo <span className="font-mono">{result.promo_code}</span></>
                                : (result.discount_label || "Discount")}
                            </span>
                            <span>− ${result.discount.toFixed(2)}</span>
                          </div>
                        )}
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
                  {result.kind === "residential" && result.approve_token && (
                    <button
                      data-testid="approve-now-btn"
                      onClick={approveNow}
                      disabled={approving}
                      className="btn-primary disabled:opacity-50 disabled:cursor-not-allowed px-6 py-3 rounded-md font-bold inline-flex items-center justify-center gap-2"
                    >
                      <Check size={16} /> {approving ? "Approving..." : "Approve now"}
                    </button>
                  )}
                  <a href={BIZ.phoneHref} className="btn-secondary px-6 py-3 rounded-md font-bold inline-flex items-center justify-center gap-2"><Phone size={16} /> Call {BIZ.phone}</a>
                  <button data-testid="back-to-website-btn" onClick={() => nav("/")} className="px-6 py-3 rounded-md font-bold border border-firefox-deep/15 text-firefox-deep hover:border-firefox-blue inline-flex items-center justify-center gap-2">Back to website</button>
                </div>
                <p className="text-xs text-firefox-deep/55 mt-5">A copy was emailed to you and to our team.</p>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}


/** Optional promo-code capture on the public /quote form. Validation is
 *  best-effort and non-blocking — even if the code fails, submission proceeds
 *  without it. Valid codes are attached to the lead (`promo_code`) so the
 *  admin drafting the estimate can apply them in one click. */
function QuotePromoField({ promo, setPromo }) {
  const [busy, setBusy] = useState(false);
  const applied = promo.status === "valid";
  const check = async () => {
    const code = (promo.code || "").trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    try {
      const { data } = await api.post("/public/promo-codes/validate", { code, tenant: "smw" });
      if (data.valid) {
        setPromo({ code: data.code, status: "valid", type: data.discount_type, value: data.discount_value });
      } else {
        setPromo({ code, status: data.reason || "invalid" });
      }
    } catch {
      setPromo({ code, status: "invalid" });
    } finally { setBusy(false); }
  };
  const clear = () => setPromo({ code: "", status: "" });
  return (
    <div className="mt-5" data-testid="quote-promo-field">
      <div className="text-sm text-firefox-deep/70 mb-2 inline-flex items-center gap-1.5">
        Have a promo code? <span className="text-firefox-deep/45 text-xs">(optional)</span>
      </div>
      {applied ? (
        <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-center gap-2" data-testid="quote-promo-applied">
          <Check size={14} className="text-emerald-700" />
          <span className="text-sm font-bold text-emerald-800 font-mono">{promo.code}</span>
          <span className="text-xs text-emerald-700/70">— will be applied to your quote</span>
          <button type="button" onClick={clear} data-testid="quote-promo-clear" className="ml-auto text-xs text-emerald-700 hover:text-emerald-900 font-semibold">Remove</button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <input
            value={promo.code}
            onChange={(e) => setPromo({ code: e.target.value.toUpperCase().replace(/\s+/g, ""), status: "" })}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); check(); } }}
            placeholder="Enter code"
            data-testid="quote-promo-input"
            className="flex-1 px-3 py-2 rounded-md border border-firefox-deep/15 font-mono uppercase text-sm max-w-[240px]"
          />
          <button type="button" onClick={check} disabled={busy || !promo.code}
            data-testid="quote-promo-apply"
            className="btn-secondary px-4 py-2 rounded-md text-sm font-bold disabled:opacity-40">
            {busy ? "…" : "Apply"}
          </button>
        </div>
      )}
      {promo.status && promo.status !== "valid" && (
        <p className="mt-1.5 text-xs text-red-600" data-testid="quote-promo-error">
          {promo.status === "expired" ? "This code has expired." :
            promo.status === "maxed" ? "This code is no longer available." :
            promo.status === "inactive" ? "This code isn't active." :
            "Code not recognized. Double-check and try again."}
        </p>
      )}
    </div>
  );
}
