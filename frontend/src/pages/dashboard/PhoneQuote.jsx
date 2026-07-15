import { useEffect, useMemo, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Phone, User, MapPin, Search, X, Send, ArrowRight, ArrowLeft, PawPrint, Droplets, Mail } from "lucide-react";
import AddressAutocomplete from "@/components/AddressAutocomplete";

/* -----------------------------------------------------------
 * Phone Quote — admin "call screen"
 * Lets the office build the same quote the customer would self-serve, then
 * email + SMS it to them. Tags `source: phone_call` so leads are pillable.
 * ----------------------------------------------------------- */

const FREQ_OPTS = [
  { key: "weekly", label: "Weekly" },
  { key: "biweekly", label: "Bi-weekly" },
  { key: "onetime", label: "One-time" },
];

const BRAND_TILES = [
  { key: "smw", label: "Simcoe Mobile Wash", sub: "Power washing", color: "#FF6611", icon: Droplets },
  { key: "scoopit", label: "Scoop It", sub: "Pet waste removal", color: "#16a34a", icon: PawPrint },
];

const unitPriceLabel = (s) => {
  if (s.unit === "none") return `$${Number(s.fixed_price || s.min_price || 0).toFixed(0)}`;
  if (s.unit === "sqft") return `from $${Number(s.min_price || 0).toFixed(0)}`;
  return "per linear ft";
};

export default function PhoneQuote() {
  const [brand, setBrand] = useState("smw");

  return (
    <div className="p-8 max-w-4xl mx-auto" data-testid="phone-quote-page">
      <div className="mb-6">
        <span className="label-eyebrow text-firefox-orange">Phone Quote</span>
        <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Build a quote on a call</h1>
        <p className="text-sm text-firefox-deep/60 mt-1">Walk through the same wizard the customer would, then send it by email + SMS.</p>
      </div>

      {/* Brand selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
        {BRAND_TILES.map((b) => {
          const Icon = b.icon;
          const active = brand === b.key;
          return (
            <button key={b.key} onClick={() => setBrand(b.key)} data-testid={`phone-quote-brand-${b.key}`}
              className={`text-left rounded-xl border-2 p-4 flex items-center gap-3 transition ${active ? "shadow-md" : "hover:border-slate-300"}`}
              style={{ borderColor: active ? b.color : "#e5e7eb", background: active ? `${b.color}10` : "#fff" }}>
              <span className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: `${b.color}1a`, color: b.color }}>
                <Icon size={20} />
              </span>
              <div>
                <div className="font-bold text-firefox-deep">{b.label}</div>
                <div className="text-xs text-firefox-deep/60">{b.sub}</div>
              </div>
            </button>
          );
        })}
      </div>

      {brand === "smw" ? <SMWPhoneQuote /> : <ScoopitPhoneQuote />}
    </div>
  );
}

/* -----------------------------------------------------------
 * Customer picker — search existing customers, pick one OR add new
 * ----------------------------------------------------------- */
function CustomerPicker({ value, onChange }) {
  const [query, setQuery] = useState("");
  const [list, setList] = useState([]);
  const [showResults, setShowResults] = useState(false);

  useEffect(() => {
    api.get("/customers").then((r) => setList(r.data || [])).catch(() => setList([]));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return list
      .filter((c) => (c.name || "").toLowerCase().includes(q) || (c.email || "").toLowerCase().includes(q) || (c.phone || "").includes(q))
      .slice(0, 6);
  }, [query, list]);

  const pick = async (c) => {
    // List payload is trimmed (partial billing_address) — get the full record
    // so street/postal prefill correctly.
    let full = c;
    try { full = (await api.get(`/customers/${c.id}`)).data; } catch { /* fall back to list row */ }
    const [first, ...rest] = (full.name || "").split(" ");
    onChange({
      customer_id: full.id,
      first_name: full.first_name || first || "",
      last_name: full.last_name || rest.join(" ") || "",
      email: full.email || "",
      phone: full.phone || full.mobile_phone || "",
      street_address: full.billing_address?.street || full.address || "",
      city: full.billing_address?.city || "",
      postal_code: full.billing_address?.postal_code || "",
      address: full.address || full.billing_address?.street || "",
    });
    setQuery(full.name || "");
    setShowResults(false);
  };

  const clear = () => {
    onChange({ customer_id: "", first_name: "", last_name: "", email: "", phone: "", street_address: "", city: "", postal_code: "", address: "" });
    setQuery("");
    setShowResults(false);
  };

  return (
    <div className="relative mb-4">
      <label className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1 block">Search existing customers</label>
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={(e) => { setQuery(e.target.value); setShowResults(true); }}
          onFocus={() => setShowResults(true)}
          placeholder="Type a name, email or phone…"
          className="w-full pl-9 pr-9 py-2.5 rounded-lg border border-slate-300 focus:border-firefox-orange focus:outline-none text-base"
          data-testid="phone-quote-customer-search"
        />
        {value.customer_id && (
          <button onClick={clear} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" data-testid="phone-quote-customer-clear">
            <X size={16} />
          </button>
        )}
      </div>
      {showResults && filtered.length > 0 && (
        <div className="absolute z-10 left-0 right-0 mt-1 bg-white rounded-lg border border-slate-200 shadow-lg max-h-72 overflow-auto">
          {filtered.map((c) => (
            <button key={c.id} onClick={() => pick(c)} data-testid={`phone-quote-customer-result-${c.id}`}
              className="w-full text-left px-4 py-2.5 hover:bg-slate-50 border-b border-slate-100 last:border-0">
              <div className="font-semibold text-firefox-deep">{c.name}</div>
              <div className="text-xs text-firefox-deep/60">{c.email || "—"}{c.phone ? ` · ${c.phone}` : ""}</div>
            </button>
          ))}
        </div>
      )}
      {value.customer_id ? (
        <div className="mt-2 text-xs text-emerald-700 font-semibold">Linked to existing customer</div>
      ) : (
        <div className="mt-2 text-xs text-firefox-deep/55">Or fill in the new-contact details below — a lead will be created without linking to an existing customer.</div>
      )}
    </div>
  );
}

function ContactFields({ contact, setContact, requireAddress = false }) {
  // All phone estimates must capture full customer info — every field marked *
  // is required before the rep can preview/send. Backend will then ensure a
  // Customer record exists (creating one if not picked from the search).
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <Field label="First name *" required v={contact.first_name} onChange={(v) => setContact({ ...contact, first_name: v })} testid="phone-quote-first-name" />
      <Field label="Last name *" required v={contact.last_name} onChange={(v) => setContact({ ...contact, last_name: v })} testid="phone-quote-last-name" />
      <Field label="Phone *" required v={contact.phone} onChange={(v) => setContact({ ...contact, phone: v })} testid="phone-quote-phone" placeholder="705-555-1234" />
      <Field label="Email *" required v={contact.email} onChange={(v) => setContact({ ...contact, email: v })} testid="phone-quote-email" placeholder="customer@example.com" />
      {requireAddress && (
        <>
          <label className="block sm:col-span-2">
            <div className="text-xs font-semibold text-slate-600 mb-1">Street address *</div>
            <AddressAutocomplete
              value={contact.street_address}
              onChange={(v) => setContact((prev) => ({ ...prev, street_address: v }))}
              onSelect={(a) => setContact((prev) => ({
                ...prev,
                street_address: a.street || a.formatted || prev.street_address,
                city: a.city || prev.city,
                postal_code: a.postal_code || prev.postal_code,
              }))}
              placeholder="Start typing the address…"
              testid="phone-quote-street"
              className="w-full"
            />
          </label>
          <Field label="City *" required v={contact.city} onChange={(v) => setContact((prev) => ({ ...prev, city: v }))} testid="phone-quote-city" />
          <Field label="Postal code *" required v={contact.postal_code} onChange={(v) => setContact((prev) => ({ ...prev, postal_code: v }))} testid="phone-quote-postal" />
        </>
      )}
    </div>
  );
}

/** Returns null if contact has all required fields filled; otherwise returns
 *  a human-readable list of what's missing. Used by both SMW and Scoop It
 *  Phone Quote send buttons so every phone estimate carries full info. */
export function validateContact(contact, requireAddress = true) {
  const missing = [];
  if (!(contact.first_name || "").trim()) missing.push("First name");
  if (!(contact.last_name || "").trim()) missing.push("Last name");
  if (!(contact.phone || "").trim()) missing.push("Phone");
  if (!(contact.email || "").trim()) missing.push("Email");
  if (requireAddress) {
    if (!(contact.street_address || "").trim()) missing.push("Street address");
    if (!(contact.city || "").trim()) missing.push("City");
    if (!(contact.postal_code || "").trim()) missing.push("Postal code");
  }
  return missing.length ? missing : null;
}

function Field({ label, v, onChange, testid, placeholder, required }) {
  return (
    <label className="block">
      <div className="text-xs font-semibold text-slate-600 mb-1">{label}</div>
      <input value={v || ""} onChange={(e) => onChange(e.target.value)} placeholder={placeholder || ""} required={!!required} data-testid={testid}
        className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-firefox-orange focus:outline-none text-base" />
    </label>
  );
}

/* -----------------------------------------------------------
 * SMW Phone Quote — Customer + Services + Measurements + Send
 * ----------------------------------------------------------- */
function SMWPhoneQuote() {
  const [pricing, setPricing] = useState(null);
  const [contact, setContact] = useState({ customer_id: "", first_name: "", last_name: "", email: "", phone: "", street_address: "", city: "", postal_code: "" });
  const [services, setServices] = useState([]);
  const [measurements, setMeasurements] = useState({});
  const [bundleKey, setBundleKey] = useState("");
  const [notes, setNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    api.get("/pricing/config").then((r) => setPricing(r.data)).catch(() => toast.error("Could not load pricing"));
  }, []);

  const toggleService = (k) => {
    setServices((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  };

  const subtotal = useMemo(() => {
    if (!pricing) return 0;
    let total = 0;
    for (const k of services) {
      const s = pricing.services.find((x) => x.key === k);
      if (!s) continue;
      const qty = s.unit === "none" ? 0 : Number(measurements[k] || 0);
      total += computePrice(s, qty);
    }
    if (services.length > 0) total = Math.max(total, Number(pricing.min_quote || 0));
    // Bundle discount
    const bundle = pricing.bundles?.find((b) => b.key === bundleKey);
    if (bundle) {
      const needed = new Set(bundle.service_keys || []);
      const chosen = new Set(services);
      const valid = [...needed].every((k) => chosen.has(k)) && needed.size > 0;
      if (valid) {
        if (bundle.discount_type === "percent") total *= (1 - Number(bundle.discount_value || 0) / 100);
        else total -= Number(bundle.discount_value || 0);
        total = Math.max(total, 0);
      }
    }
    return Math.round(total * 100) / 100;
  }, [pricing, services, measurements, bundleKey]);

  const tax = pricing ? Math.round(subtotal * Number(pricing.tax_rate || 0) * 100) / 100 : 0;
  const total = Math.round((subtotal + tax) * 100) / 100;
  const [preview, setPreview] = useState(null); // {email_html, sms_body, ...}

  const buildBody = () => ({
    customer_id: contact.customer_id || "",
    first_name: contact.first_name,
    last_name: contact.last_name,
    email: contact.email,
    phone: contact.phone,
    street_address: contact.street_address,
    city: contact.city,
    postal_code: contact.postal_code,
    services,
    measurements,
    sqft: Object.values(measurements).find(Boolean) || 0,
    bundle_key: bundleKey,
    notes,
  });

  const openPreview = async () => {
    const missing = validateContact(contact, true);
    if (missing) { toast.error(`Missing required customer info: ${missing.join(", ")}`); return; }
    if (services.length === 0) { toast.error("Select at least one service"); return; }
    setSending(true);
    try {
      const { data } = await api.post("/admin/phone-quote/smw/preview", buildBody());
      setPreview(data);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not generate preview");
    } finally {
      setSending(false);
    }
  };

  const confirmSend = async () => {
    setSending(true);
    try {
      const { data } = await api.post("/admin/phone-quote/smw", buildBody());
      setPreview(null);
      setResult(data);
      toast.success(`Quote sent — ${data.email_sent ? "email + SMS" : "SMS only"}`);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not send");
    } finally {
      setSending(false);
    }
  };

  if (result) {
    return <SuccessCard
      title="Quote sent!"
      lines={[
        result.estimate_no ? `Estimate ${result.estimate_no} (draft) — visible under /dashboard/estimates` : `Lead #${result.id.slice(0, 8).toUpperCase()}`,
        `Total: $${result.total.toFixed(2)} ${result.currency}`,
        result.email_sent ? "✉ Email sent with branded PDF + approve link" : "✉ Email skipped (no address provided)",
        "📱 SMS sent with approve link",
      ]}
      onDone={() => setResult(null)}
    />;
  }

  if (!pricing) return <div className="rounded-xl bg-white border border-slate-200 p-8 text-center text-slate-500">Loading pricing…</div>;

  const measuredServices = services.filter((k) => {
    const s = pricing.services.find((x) => x.key === k);
    return s && s.unit !== "none";
  });

  return (
    <div className="space-y-4">
      <Card title="Customer">
        <CustomerPicker value={contact} onChange={(c) => setContact({ ...contact, ...c })} />
        <ContactFields contact={contact} setContact={setContact} requireAddress />
      </Card>

      <Card title="Services">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {pricing.services.map((s) => {
            const on = services.includes(s.key);
            return (
              <button key={s.key} onClick={() => toggleService(s.key)} data-testid={`phone-quote-service-${s.key}`}
                className={`text-left px-3 py-2.5 rounded-lg border-2 transition ${on ? "border-firefox-orange bg-firefox-orange/5" : "border-slate-200 hover:border-slate-300"}`}>
                <div className="font-semibold text-sm text-firefox-deep">{s.label}</div>
                <div className="text-[11px] text-firefox-deep/55">
                  {unitPriceLabel(s)}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {measuredServices.length > 0 && (
        <Card title="Measurements">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {measuredServices.map((k) => {
              const s = pricing.services.find((x) => x.key === k);
              return (
                <label key={k} className="block">
                  <div className="text-xs font-semibold text-slate-600 mb-1">{s.label} <span className="text-slate-400">({s.unit})</span></div>
                  <input type="number" min={0} value={measurements[k] || ""} onChange={(e) => setMeasurements({ ...measurements, [k]: Number(e.target.value || 0) })}
                    data-testid={`phone-quote-measure-${k}`}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-firefox-orange focus:outline-none text-base" />
                </label>
              );
            })}
          </div>
        </Card>
      )}

      {pricing.bundles?.length > 0 && (
        <Card title="Bundle (optional)">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button onClick={() => setBundleKey("")} data-testid="phone-quote-bundle-none"
              className={`text-left px-3 py-2.5 rounded-lg border-2 ${bundleKey === "" ? "border-firefox-orange bg-firefox-orange/5" : "border-slate-200"}`}>
              <div className="font-semibold text-sm">No bundle</div>
            </button>
            {pricing.bundles.map((b) => (
              <button key={b.key} onClick={() => setBundleKey(b.key)} data-testid={`phone-quote-bundle-${b.key}`}
                className={`text-left px-3 py-2.5 rounded-lg border-2 ${bundleKey === b.key ? "border-firefox-orange bg-firefox-orange/5" : "border-slate-200"}`}>
                <div className="font-semibold text-sm">{b.label}</div>
                <div className="text-[11px] text-firefox-deep/55">{b.discount_type === "percent" ? `${b.discount_value}% off` : `$${b.discount_value} off`}</div>
              </button>
            ))}
          </div>
        </Card>
      )}

      <Card title="Notes (optional)">
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What did the customer mention on the call?" data-testid="phone-quote-notes"
          className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-firefox-orange focus:outline-none text-base" />
      </Card>

      {/* Live total + send */}
      <div className="rounded-xl border-2 border-firefox-orange bg-firefox-orange/5 p-5 sticky bottom-4 shadow-md">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-firefox-orange">Total</div>
            <div className="font-black text-3xl text-firefox-deep">${total.toFixed(2)}</div>
            <div className="text-xs text-firefox-deep/60">${subtotal.toFixed(2)} subtotal · ${tax.toFixed(2)} tax</div>
          </div>
          <button onClick={openPreview} disabled={sending} data-testid="phone-quote-send"
            className="px-6 py-3 rounded-lg bg-firefox-orange hover:bg-firefox-orange/90 disabled:opacity-60 text-white font-bold flex items-center gap-2">
            <Send size={16} /> {sending ? "Loading…" : contact.email ? "Preview Email + SMS" : "Preview SMS"}
          </button>
        </div>
      </div>

      {preview && (
        <PreviewModal
          preview={preview}
          contact={contact}
          onClose={() => setPreview(null)}
          onConfirm={confirmSend}
          sending={sending}
        />
      )}
    </div>
  );
}

function computePrice(s, qty) {
  const minP = Number(s.min_price || 0);
  if (s.unit === "none") return Math.max(Number(s.fixed_price || 0), minP);
  if (qty <= 0) return 0;
  if (s.tiers && s.tiers.length) {
    let chosen = s.tiers[0];
    for (const t of s.tiers) { if (qty >= Number(t.min || 0)) chosen = t; }
    return Math.max(Number(chosen.price || 0), minP);
  }
  const rate = Number(s.price_per_sqft || 0);
  if (rate <= 0) return 0;
  return Math.max(rate * qty, minP);
}

/* -----------------------------------------------------------
 * Scoop It Phone Quote
 * ----------------------------------------------------------- */
function ScoopitPhoneQuote() {
  const [contact, setContact] = useState({ customer_id: "", first_name: "", last_name: "", email: "", phone: "", street_address: "", city: "", postal_code: "" });
  const [dogs, setDogs] = useState(1);
  const [frequency, setFrequency] = useState("weekly");
  const [deodorize, setDeodorize] = useState(false);
  const [takeAway, setTakeAway] = useState(false);
  const [notes, setNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const [preview, setPreview] = useState(null);
  // Live pricing config (Dashboard → Quote Pricing, Scoop It workspace)
  const [cfg, setCfg] = useState(null);
  useEffect(() => { api.get("/public/scoopit/pricing").then((r) => setCfg(r.data)).catch((e) => console.warn("Scoop It pricing load failed", e)); }, []);

  // Live calc — mirrors backend scoopit_compute: monthly-only for recurring
  // (per-visit × visits_per_year ÷ 12); one-time is a flat price.
  const f = useMemo(() => cfg?.frequencies?.[frequency] || {}, [cfg, frequency]);
  const addons = useMemo(() => cfg?.addons || {}, [cfg]);
  const perVisit = useMemo(() => {
    let p = (Number(f.base) || 0) + (Math.max(1, Number(dogs) || 1) - 1) * (Number(f.per_extra_dog) || 0);
    if (deodorize) p += Number(addons.deodorize) || 0;
    if (takeAway) p += Number(addons.takeaway) || 0;
    return Math.round(p * 100) / 100;
  }, [f, addons, dogs, deodorize, takeAway]);
  const vpy = Number(f.visits_per_year) || 0;
  const isRecurring = frequency !== "onetime" && vpy > 0;
  const monthly = isRecurring ? Math.round((perVisit * vpy / 12) * 100) / 100 : 0;
  const visitsPerMonth = isRecurring ? Math.round((vpy / 12) * 10) / 10 : 0;
  const fmt = (n) => Number(n).toFixed(2).replace(/\.00$/, "");
  const headline = isRecurring ? `$${fmt(monthly)}/month` : `$${fmt(perVisit)} one-time`;

  const buildBody = () => ({
    customer_id: contact.customer_id || "",
    first_name: contact.first_name,
    last_name: contact.last_name,
    email: contact.email,
    phone: contact.phone,
    address: [contact.street_address, contact.city, contact.postal_code].filter(Boolean).join(", "),
    dogs: Number(dogs) || 1,
    frequency,
    deodorize,
    take_away: takeAway,
    billing_preference: isRecurring ? "monthly" : "one_time",
    notes,
  });

  const openPreview = async () => {
    const missing = validateContact(contact, true);
    if (missing) { toast.error(`Missing required customer info: ${missing.join(", ")}`); return; }
    setSending(true);
    try {
      const { data } = await api.post("/admin/phone-quote/scoopit/preview", buildBody());
      setPreview(data);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not generate preview");
    } finally {
      setSending(false);
    }
  };

  const confirmSend = async () => {
    setSending(true);
    try {
      const { data } = await api.post("/admin/phone-quote/scoopit", buildBody());
      setPreview(null);
      setResult(data);
      toast.success(`Quote sent — ${data.email_sent ? "email + SMS" : "SMS only"}`);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not send");
    } finally {
      setSending(false);
    }
  };

  if (result) {
    return <SuccessCard
      title="Scoop It quote sent!"
      lines={[
        result.estimate_no ? `Estimate ${result.estimate_no} (draft) — visible under /dashboard/estimates` : `Lead #${result.id.slice(0, 8).toUpperCase()}`,
        `${result.headline}`,
        result.email_sent ? "✉ Email sent" : "✉ Email skipped (no address provided)",
        "📱 SMS sent",
      ]}
      onDone={() => setResult(null)}
    />;
  }

  return (
    <div className="space-y-4">
      <Card title="Customer">
        <CustomerPicker value={contact} onChange={(c) => setContact({ ...contact, ...c })} />
        <ContactFields contact={contact} setContact={setContact} requireAddress />
      </Card>

      <Card title="Service details">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <div className="text-xs font-semibold text-slate-600 mb-1">Dogs</div>
            <input type="number" min={1} value={dogs} onChange={(e) => setDogs(e.target.value)} data-testid="phone-quote-dogs"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none text-base" />
          </label>
          <label className="block">
            <div className="text-xs font-semibold text-slate-600 mb-1">Frequency</div>
            <select value={frequency} onChange={(e) => setFrequency(e.target.value)} data-testid="phone-quote-frequency"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none text-base bg-white">
              {FREQ_OPTS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Toggle on={deodorize} onChange={setDeodorize} testid="phone-quote-deodorize" label={`+ Deodorizer ($${Number(addons.deodorize) || 0}/visit)`} />
          <Toggle on={takeAway} onChange={setTakeAway} testid="phone-quote-takeaway" label={`+ Take bags away ($${Number(addons.takeaway) || 0}/visit)`} />
        </div>
      </Card>

      <Card title="Notes (optional)">
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="phone-quote-notes-scoopit"
          className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none text-base" />
      </Card>

      <div className="rounded-xl border-2 border-emerald-600 bg-emerald-50 p-5 sticky bottom-4 shadow-md">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-emerald-700">Quote</div>
            <div className="font-black text-3xl text-firefox-deep">{headline}</div>
            <div className="text-xs text-firefox-deep/60">{dogs} dog{Number(dogs) !== 1 ? "s" : ""} · {frequency.replace("biweekly", "bi-weekly")}{isRecurring ? ` · ~${visitsPerMonth} visits/mo · billed monthly` : ""}</div>
          </div>
          <button onClick={openPreview} disabled={sending} data-testid="phone-quote-send-scoopit"
            className="px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold flex items-center gap-2">
            <Send size={16} /> {sending ? "Loading…" : contact.email ? "Preview Email + SMS" : "Preview SMS"}
          </button>
        </div>
      </div>

      {preview && (
        <PreviewModal
          preview={preview}
          contact={contact}
          onClose={() => setPreview(null)}
          onConfirm={confirmSend}
          sending={sending}
        />
      )}
    </div>
  );
}

/* -------------------- Shared sub-components -------------------- */
function Card({ title, children }) {
  return (
    <div className="rounded-xl bg-white border border-slate-200 p-5">
      <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-3">{title}</div>
      {children}
    </div>
  );
}

function Toggle({ on, onChange, label, testid }) {
  return (
    <button onClick={() => onChange(!on)} type="button" data-testid={testid}
      className={`px-3 py-1.5 rounded-full text-sm font-semibold border ${on ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}`}>
      {label}
    </button>
  );
}

function SuccessCard({ title, lines, onDone }) {
  return (
    <div className="rounded-xl bg-white border-2 border-emerald-500 p-8 text-center" data-testid="phone-quote-success">
      <div className="w-12 h-12 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mb-4">
        <Send size={20} />
      </div>
      <h2 className="font-display font-black text-2xl text-firefox-deep">{title}</h2>
      <ul className="mt-4 space-y-1 text-sm text-firefox-deep/75">
        {lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
      <button onClick={onDone} data-testid="phone-quote-new"
        className="mt-6 px-6 py-2.5 rounded-lg bg-firefox-deep hover:bg-firefox-deep/90 text-white font-bold inline-flex items-center gap-2">
        <ArrowLeft size={16} /> Build another
      </button>
    </div>
  );
}


/* -----------------------------------------------------------
 * PreviewModal — shows the exact email HTML + SMS body the customer would
 * receive, and lets the admin confirm or cancel before anything actually
 * sends. Email renders inside a sandboxed iframe so the iframe styles can't
 * leak into our dashboard CSS.
 * ----------------------------------------------------------- */
function PreviewModal({ preview, contact, onClose, onConfirm, sending }) {
  const showEmail = !!preview.would_send_email && !!preview.email_html;
  const recipient = `${(contact.first_name || "").trim()} ${(contact.last_name || "").trim()}`.trim() || "—";

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose} data-testid="phone-quote-preview-modal">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b border-slate-200">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-firefox-orange">Preview before sending</div>
            <h2 className="font-display font-black text-xl text-firefox-deep mt-1">
              To {recipient} · {contact.phone}
              {contact.email && <span className="text-firefox-deep/55 font-normal"> · {contact.email}</span>}
            </h2>
            <div className="text-xs text-firefox-deep/55 mt-0.5">
              {showEmail ? "Email + SMS will be sent" : "SMS only — no email address provided"}
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded hover:bg-slate-100" data-testid="phone-quote-preview-close">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-5 space-y-5 bg-slate-50">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-2">
              <Phone size={12} /> SMS body ({preview.sms_body.length} chars)
            </div>
            <div className="max-w-md">
              <div className="bg-emerald-500 text-white rounded-2xl rounded-bl-sm px-4 py-3 text-sm leading-relaxed shadow-sm" data-testid="phone-quote-preview-sms">
                {preview.sms_body}
              </div>
              <div className="text-[10px] text-slate-400 mt-1 ml-2">From: Twilio · {contact.phone}</div>
            </div>
          </div>

          {showEmail ? (
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-2">
                <Mail size={12} /> Email — {preview.email_subject}
              </div>
              <div className="rounded-lg overflow-hidden border border-slate-200 bg-white">
                <iframe
                  srcDoc={preview.email_html}
                  title="Email preview"
                  sandbox=""
                  className="w-full"
                  style={{ minHeight: "520px", border: "0", display: "block" }}
                  data-testid="phone-quote-preview-email"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 p-4 bg-white text-center text-sm text-slate-500" data-testid="phone-quote-preview-no-email">
              No email address provided — only the SMS above will be sent.
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 p-5 border-t border-slate-200 bg-white">
          <button onClick={onClose} className="px-4 py-2 rounded-md text-sm font-semibold text-firefox-deep/70 hover:bg-slate-100" data-testid="phone-quote-preview-cancel">
            ← Edit quote
          </button>
          <button onClick={onConfirm} disabled={sending} data-testid="phone-quote-preview-confirm"
            className="px-5 py-2 rounded-md text-sm font-bold bg-firefox-orange hover:bg-firefox-orange/90 disabled:opacity-60 text-white inline-flex items-center gap-2">
            <Send size={14} /> {sending ? "Sending…" : showEmail ? "Confirm — send email + SMS" : "Confirm — send SMS"}
          </button>
        </div>
      </div>
    </div>
  );
}
