import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, Leaf, Sparkles, Truck, Wind } from "lucide-react";
import { SITES } from "@/lib/site";
import { getAnalyticsSessionId, trackEvent } from "@/lib/analytics";

const SITE = SITES.smw;

/* Price ranges shown to the customer come from Steve's Fall-Clean-Up rate card.
 * We surface RANGES only — the actual quote is confirmed by phone after Steve
 * eyeballs the property size, so the customer isn't locked into a number. */
const PACKAGES = [
  {
    key: "standard",
    name: "Standard Fall Tidy",
    tagline: "The core seasonal reset",
    icon: Leaf,
    bullets: [
      "Blow out garden beds, window wells & fence lines",
      "Full property leaf raking &/or mulching",
      "Final grass cut + hard-edge trimming",
      "Yard waste bagged & set at the curb for pickup",
    ],
  },
  {
    key: "premium",
    name: "Premium Winter Prep",
    tagline: "Everything in Standard, plus…",
    icon: Sparkles,
    bullets: [
      "Standard hedge trimming (up to 6 ft)",
      "Light tree pruning (crown-raise up to 12 ft, deadwood)",
      "Perennial cutbacks & clearing dead annuals",
      "Trimmed brush consolidated & set for pickup",
    ],
    badge: "Best value",
  },
];

const SIZES = [
  { key: "small",  label: "Small",   sub: "under 3,000 sq ft",  std: "$150 – $175",  prem: "$275 – $325" },
  { key: "medium", label: "Medium",  sub: "3,000 – 7,000 sq ft", std: "$225 – $275",  prem: "$425 – $495" },
  { key: "large",  label: "Large",   sub: "7,000 – 15,000 sq ft", std: "$375 – $450", prem: "$600 – $750+" },
  { key: "estate", label: "Estate / Rural", sub: "15,000+ sq ft", std: "Custom quote", prem: "Custom quote" },
];

const ADDONS = [
  { key: "haul",       label: "Off-site disposal / haul-away",  range: "$75 – $150 per load", icon: Truck },
  { key: "gutters",    label: "Gutter clearing & flush",        range: "$125 – $250",         icon: Wind },
  { key: "aeration",   label: "Core aeration",                  range: "$80 – $150",          icon: Sparkles },
  { key: "fertilizer", label: "Fall winterizer fertilizer",     range: "$60 – $100",          icon: Leaf },
];

export default function FallCleanUp() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [selectedPackage, setSelectedPackage] = useState("standard");
  const [propertySize, setPropertySize] = useState("medium");
  const [addOns, setAddOns] = useState([]);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => { trackEvent("quote_started", { kind: "fall_cleanup" }); }, []);

  const toggleAddon = (k) =>
    setAddOns((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));

  const rangeShown = useMemo(() => {
    const s = SIZES.find((x) => x.key === propertySize);
    if (!s) return "";
    return selectedPackage === "premium" ? s.prem : s.std;
  }, [propertySize, selectedPackage]);

  const submit = async () => {
    if (!name.trim() || !phone.trim() || !email.trim() || !address.trim()) {
      toast.error("Please fill in name, email, phone, and address.");
      return;
    }
    setSubmitting(true);
    const pkg = PACKAGES.find((p) => p.key === selectedPackage);
    const size = SIZES.find((s) => s.key === propertySize);
    const chosenAddOns = ADDONS.filter((a) => addOns.includes(a.key));
    const message = [
      `Fall Clean Up quote request`,
      `Package: ${pkg?.name} (${rangeShown})`,
      `Property size: ${size?.label} — ${size?.sub}`,
      chosenAddOns.length ? `Add-ons: ${chosenAddOns.map((a) => a.label).join(", ")}` : "",
      notes.trim() ? `\nNotes: ${notes.trim()}` : "",
    ].filter(Boolean).join("\n");

    try {
      await api.post("/public/demo-request", {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        address: address.trim(),
        message,
        tenant_slug: "smw",
        analytics_session_id: getAnalyticsSessionId(),
      });
      setDone(true);
      trackEvent("quote_submitted", { kind: "fall_cleanup", package: selectedPackage, size: propertySize, addons: addOns.length });
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || `Submission failed. Please call us at ${SITE.phone}.`);
    } finally { setSubmitting(false); }
  };

  if (done) {
    return (
      <div className="min-h-screen bg-orange-50 flex items-center justify-center px-6 py-16" data-testid="fall-cleanup-done">
        <Helmet><title>{`Fall Clean Up — Request Received | ${SITE.name}`}</title></Helmet>
        <div className="max-w-lg w-full bg-white rounded-2xl p-10 text-center shadow-xl border border-orange-200">
          <CheckCircle2 size={56} className="text-green-600 mx-auto mb-4" />
          <h1 className="font-extrabold text-3xl text-firefox-deep mb-2">Thanks {name.split(" ")[0]}!</h1>
          <p className="text-firefox-deep/70 mb-6 leading-relaxed">
            We&apos;ve got your Fall Clean Up request. Steve will call you shortly to confirm
            the property size and schedule a visit before the snow flies.
          </p>
          <a href={`tel:${SITE.phone_e164}`} className="block px-5 py-3 rounded-md bg-firefox-orange text-white font-bold hover:bg-firefox-orange/90">Call {SITE.phone}</a>
          <Link to="/" className="block text-sm text-firefox-deep/60 hover:text-firefox-deep mt-4">← Back to home</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-orange-50" data-testid="fall-cleanup-page">
      <Helmet>
        <title>{`Fall Clean Up — Rake, Trim & Winter Prep | ${SITE.name}`}</title>
        <meta name="description" content="Leaf raking, hedge trim, gutter clear & winter prep in Barrie, Innisfil, Orillia and Simcoe County. Get a fall clean up quote fast." />
      </Helmet>

      <nav className="bg-white border-b border-orange-200 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-6 py-3 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3" data-testid="fall-cleanup-home">
            <ArrowLeft size={18} className="text-firefox-orange" />
            <img
              src="/images/simcoe-clean-logo.webp"
              alt="Simcoe Clean"
              className="h-10 w-auto"
              data-testid="fall-cleanup-logo"
            />
          </Link>
          <a href={`tel:${SITE.phone_e164}`} className="text-sm font-bold text-firefox-orange hover:text-firefox-orange/80" data-testid="fall-cleanup-call">{SITE.phone}</a>
        </div>
      </nav>

      {/* HERO */}
      <header className="max-w-4xl mx-auto px-6 pt-10 pb-6 text-center">
        <img
          src="/images/simcoe-clean-logo.webp"
          alt="Simcoe Clean"
          className="h-32 sm:h-40 w-auto mx-auto mb-6"
          data-testid="fall-cleanup-hero-logo"
        />
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-firefox-orange/10 text-firefox-orange text-xs font-bold uppercase tracking-widest mb-3">
          <Leaf size={12} /> Now booking — Fall 2026
        </div>
        <h1 className="font-extrabold text-4xl sm:text-5xl text-firefox-deep mb-3 leading-tight">
          Fall Clean Up
        </h1>
        <p className="text-firefox-deep/70 text-lg max-w-2xl mx-auto">
          Leaves gone. Beds trimmed. Yard winter-ready. Book a professional
          fall clean up in Barrie, Innisfil, Orillia and the surrounding Simcoe County.
        </p>
      </header>

      <div className="max-w-4xl mx-auto px-6 pb-16 space-y-8">
        {/* PACKAGES */}
        <section>
          <h2 className="font-bold text-firefox-deep text-lg mb-3">Pick a package</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {PACKAGES.map((p) => {
              const Icon = p.icon;
              const active = selectedPackage === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setSelectedPackage(p.key)}
                  data-testid={`fall-package-${p.key}`}
                  className={`text-left rounded-2xl p-6 transition border-2 ${active ? "bg-firefox-orange/10 border-firefox-orange shadow-lg shadow-firefox-orange/10" : "bg-white border-transparent hover:border-firefox-orange/30"}`}
                >
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center ${active ? "bg-firefox-orange text-white" : "bg-firefox-orange/10 text-firefox-orange"}`}>
                      <Icon size={20} />
                    </div>
                    {p.badge && <span className="text-[10px] font-bold uppercase tracking-widest bg-green-600 text-white px-2 py-1 rounded-full">{p.badge}</span>}
                  </div>
                  <div className="font-extrabold text-firefox-deep text-lg">{p.name}</div>
                  <div className="text-xs text-firefox-deep/60 mb-3">{p.tagline}</div>
                  <ul className="space-y-1.5 text-sm text-firefox-deep/80">
                    {p.bullets.map((b) => (
                      <li key={b} className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-green-600 mt-0.5 flex-none" /> {b}
                      </li>
                    ))}
                  </ul>
                </button>
              );
            })}
          </div>
        </section>

        {/* PROPERTY SIZE */}
        <section>
          <h2 className="font-bold text-firefox-deep text-lg mb-3">Approximate property size</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {SIZES.map((s) => {
              const active = propertySize === s.key;
              const range = selectedPackage === "premium" ? s.prem : s.std;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setPropertySize(s.key)}
                  data-testid={`fall-size-${s.key}`}
                  className={`text-left rounded-xl p-4 transition border-2 ${active ? "bg-firefox-orange text-white border-firefox-orange shadow-md" : "bg-white border-slate-200 hover:border-firefox-orange/40 text-firefox-deep"}`}
                >
                  <div className="font-extrabold">{s.label}</div>
                  <div className={`text-[11px] ${active ? "text-white/85" : "text-firefox-deep/55"}`}>{s.sub}</div>
                  <div className={`text-sm font-bold mt-2 ${active ? "text-white" : "text-firefox-orange"}`}>{range}</div>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-firefox-deep/55 mt-2">
            Ranges shown are ballparks — the final quote is confirmed by phone after Steve reviews the property.
          </p>
        </section>

        {/* ADD-ONS */}
        <section>
          <h2 className="font-bold text-firefox-deep text-lg mb-1">Optional add-ons</h2>
          <p className="text-xs text-firefox-deep/55 mb-3">
            While the truck&apos;s in your driveway — tick anything else you&apos;d like priced.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ADDONS.map((a) => {
              const active = addOns.includes(a.key);
              const Icon = a.icon;
              return (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => toggleAddon(a.key)}
                  data-testid={`fall-addon-${a.key}`}
                  className={`flex items-center gap-3 text-left rounded-xl p-4 transition border-2 ${active ? "bg-firefox-blue/10 border-firefox-blue" : "bg-white border-slate-200 hover:border-firefox-blue/40"}`}
                >
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-none ${active ? "bg-firefox-blue text-white" : "bg-firefox-blue/10 text-firefox-blue"}`}>
                    <Icon size={16} />
                  </div>
                  <div className="flex-1">
                    <div className="font-bold text-firefox-deep text-sm">{a.label}</div>
                    <div className="text-xs text-firefox-deep/60">{a.range}</div>
                  </div>
                  {active && <CheckCircle2 size={16} className="text-firefox-blue flex-none" />}
                </button>
              );
            })}
          </div>
        </section>

        {/* CONTACT FORM */}
        <section className="bg-white rounded-2xl shadow-sm border border-orange-200 p-6 sm:p-8 space-y-4" data-testid="fall-cleanup-form">
          <h2 className="font-bold text-firefox-deep text-lg">Your details</h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-sm font-bold text-firefox-deep">Full name *</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith" className="mt-1 w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none" data-testid="fall-name" />
            </label>
            <label className="block">
              <span className="text-sm font-bold text-firefox-deep">Phone *</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(705) 555-0100" type="tel" className="mt-1 w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none" data-testid="fall-phone" />
            </label>
          </div>

          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Email *</span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@example.com" type="email" className="mt-1 w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none" data-testid="fall-email" />
          </label>

          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Service address *</span>
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="123 Maple St, Barrie ON" className="mt-1 w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none" data-testid="fall-address" />
          </label>

          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Anything else Steve should know?</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Steep driveway, big oak in the back, dog in the yard, etc." className="mt-1 w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none resize-y" data-testid="fall-notes" />
          </label>

          <button
            type="button"
            onClick={submit}
            disabled={submitting}
            data-testid="fall-submit"
            className="w-full py-4 rounded-md bg-firefox-orange hover:bg-firefox-orange/90 disabled:opacity-60 text-white font-bold shadow-lg shadow-firefox-orange/20 text-lg"
          >
            {submitting ? "Sending…" : "Get My Fall Clean Up Quote"}
          </button>
          <p className="text-xs text-center text-firefox-deep/50">
            No spam — we only contact you about your quote.
          </p>
        </section>
      </div>
    </div>
  );
}
