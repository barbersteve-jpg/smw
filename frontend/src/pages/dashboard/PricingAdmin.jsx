import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Plus, Trash2, Save } from "lucide-react";
import { useTenant } from "@/context/TenantContext";

const SCOOPIT_FIELDS = [
  { key: "weekly_base", label: "Weekly — price per visit (1 dog)" },
  { key: "biweekly_base", label: "Bi-weekly — price per visit (1 dog)" },
  { key: "onetime_base", label: "One-time deep clean (1 dog)" },
  { key: "extra_dog_recurring", label: "Extra dog per visit (weekly/bi-weekly)" },
  { key: "extra_dog_onetime", label: "Extra dog (one-time clean)" },
  { key: "deodorize_addon", label: "Deodorizing add-on per visit" },
  { key: "takeaway_addon", label: "Waste haul-away add-on per visit" },
];

function ScoopitPricingAdmin() {
  const [doc, setDoc] = useState(null);
  useEffect(() => { api.get("/public/scoopit-pricing").then((r) => setDoc(r.data)); }, []);
  if (!doc) return <div className="p-10 text-firefox-deep/60">Loading...</div>;

  const monthly = (perVisit, factor) => (Math.round(perVisit * factor * 100) / 100).toFixed(2);
  const save = async () => {
    try {
      const payload = Object.fromEntries(SCOOPIT_FIELDS.map((f) => [f.key, Number(doc[f.key])]));
      const { data } = await api.put("/scoopit-pricing", payload);
      setDoc(data);
      toast.success("Scoop It pricing saved — the online quote uses it immediately");
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
  };

  return (
    <div className="p-8 max-w-4xl mx-auto" data-testid="scoopit-pricing-admin">
      <div className="flex items-end justify-between mb-6 flex-wrap gap-4">
        <div>
          <span className="label-eyebrow text-emerald-600">Quote pricing</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Scoop It pricing setup</h1>
          <p className="text-sm text-firefox-deep/60 mt-1">These prices power the online quote at scoopit.dog and the estimates it generates.</p>
        </div>
        <button data-testid="scoopit-pricing-save-btn" onClick={save} className="px-5 py-2.5 rounded-md font-bold inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"><Save size={16} /> Save changes</button>
      </div>
      <section className="rounded-xl border border-firefox-deep/10 bg-white p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
        {SCOOPIT_FIELDS.map((f) => (
          <div key={f.key}>
            <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">{f.label} ($)</label>
            <input type="number" step="0.01" min="0" value={doc[f.key]} data-testid={`scoopit-price-${f.key}`}
              onChange={(e) => setDoc({ ...doc, [f.key]: e.target.value })}
              className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          </div>
        ))}
      </section>
      <section className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 text-sm text-emerald-950">
        <div className="font-bold mb-1.5">Monthly billing math (automatic)</div>
        <p>Weekly = per-visit × 52 ÷ 12 → <span className="font-bold">${monthly(Number(doc.weekly_base) || 0, 52 / 12)}/month</span> at the current base price.</p>
        <p>Bi-weekly = per-visit × 26 ÷ 12 → <span className="font-bold">${monthly(Number(doc.biweekly_base) || 0, 26 / 12)}/month</span> at the current base price.</p>
        <p className="mt-1.5 text-emerald-900/70">HST (13%) is added on top when the estimate is generated.</p>
      </section>
    </div>
  );
}

const MODES = [
  { id: "sqft", label: "Per-unit rate" },
  { id: "fixed", label: "Fixed price" },
];

const UNITS = [
  { id: "sqft", label: "Square feet", short: "sqft" },
  { id: "linear_ft", label: "Linear feet", short: "lin ft" },
  { id: "none", label: "Fixed / no measurement", short: "—" },
];
const UNIT_SHORT = Object.fromEntries(UNITS.map((u) => [u.id, u.short]));

export default function PricingAdmin() {
  const { activeTenant } = useTenant();
  const [doc, setDoc] = useState(null);

  useEffect(() => { api.get("/pricing/config").then((r) => setDoc(r.data)); }, []);

  if (activeTenant?.id === "scoopit" || activeTenant?.slug === "scoopit") return <ScoopitPricingAdmin />;
  if (!doc) return <div className="p-10 text-firefox-deep/60">Loading...</div>;

  const updateService = (idx, patch) => {
    const services = doc.services.map((s, i) => i === idx ? { ...s, ...patch } : s);
    setDoc({ ...doc, services });
  };
  const updateTier = (sIdx, tIdx, patch) => {
    const services = doc.services.map((s, i) => {
      if (i !== sIdx) return s;
      const tiers = (s.tiers || []).map((t, j) => j === tIdx ? { ...t, ...patch } : t);
      return { ...s, tiers };
    });
    setDoc({ ...doc, services });
  };
  const addTier = (sIdx) => {
    const services = doc.services.map((s, i) => i === sIdx ? { ...s, tiers: [...(s.tiers || []), { label: "New tier", max_sqft: 5000, price: 0 }] } : s);
    setDoc({ ...doc, services });
  };
  const removeTier = (sIdx, tIdx) => {
    const services = doc.services.map((s, i) => i === sIdx ? { ...s, tiers: (s.tiers || []).filter((_, j) => j !== tIdx) } : s);
    setDoc({ ...doc, services });
  };

  const save = async () => {
    try {
      const { data } = await api.put("/pricing/config", {
        currency: doc.currency,
        tax_rate: Number(doc.tax_rate),
        min_quote: Number(doc.min_quote),
        services: doc.services,
        bundles: doc.bundles || [],
      });
      setDoc(data);
      toast.success("Pricing saved");
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-end justify-between mb-6 flex-wrap gap-4">
        <div>
          <span className="label-eyebrow text-firefox-orange">Quote pricing</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Residential pricing setup</h1>
          <p className="text-sm text-firefox-deep/60 mt-1">These prices power the instant residential quote on your website.</p>
        </div>
        <button data-testid="pricing-save-btn" onClick={save} className="btn-primary px-5 py-2.5 rounded-md font-bold inline-flex items-center gap-2"><Save size={16} /> Save changes</button>
      </div>

      <section className="rounded-xl border border-firefox-deep/10 bg-white p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Currency</label>
          <input value={doc.currency} onChange={(e) => setDoc({ ...doc, currency: e.target.value })} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
        </div>
        <div>
          <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Tax rate (e.g. 0.13 for 13% HST)</label>
          <input type="number" step="0.01" value={doc.tax_rate} onChange={(e) => setDoc({ ...doc, tax_rate: e.target.value })} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
        </div>
        <div>
          <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Minimum quote ($)</label>
          <input type="number" step="1" value={doc.min_quote} onChange={(e) => setDoc({ ...doc, min_quote: e.target.value })} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
        </div>
      </section>

      <div className="mt-8 space-y-5">
        {doc.services.map((s, idx) => {
          const unit = s.unit || "sqft";
          const unitShort = UNIT_SHORT[unit] || "sqft";
          return (
          <section key={s.key} className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
            <header className="px-6 py-4 bg-firefox-deep text-white flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div className="font-display font-bold text-lg">{s.label}</div>
                <div className="text-xs text-white/65">Key: {s.key}</div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <label className="text-[10px] uppercase tracking-widest text-white/65">Unit</label>
                <select value={unit} onChange={(e) => updateService(idx, { unit: e.target.value, pricing_mode: e.target.value === "none" ? "fixed" : s.pricing_mode })}
                  className="text-sm rounded-md px-3 py-1.5 text-firefox-deep" data-testid={`svc-unit-${s.key}`}>
                  {UNITS.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
                </select>
                <label className="text-[10px] uppercase tracking-widest text-white/65 ml-2">Mode</label>
                <select value={s.pricing_mode} onChange={(e) => updateService(idx, { pricing_mode: e.target.value })}
                  className="text-sm rounded-md px-3 py-1.5 text-firefox-deep" data-testid={`svc-mode-${s.key}`}>
                  {MODES.filter((m) => unit !== "none" || m.id === "fixed").map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </div>
            </header>

            <div className="p-6">
              {(s.pricing_mode === "fixed" || unit === "none") && (
                <div className="max-w-sm">
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Fixed price ($)</label>
                  <input type="number" step="0.01" value={s.fixed_price} onChange={(e) => updateService(idx, { fixed_price: Number(e.target.value) })}
                    className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                </div>
              )}
              {s.pricing_mode === "sqft" && unit !== "none" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Price per {unitShort} ($)</label>
                    <input type="number" step="0.01" value={s.price_per_sqft} onChange={(e) => updateService(idx, { price_per_sqft: Number(e.target.value) })}
                      className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" data-testid={`svc-rate-${s.key}`} />
                    <p className="text-xs text-firefox-deep/50 mt-2">Customers enter their measurement and the price is calculated as <span className="font-semibold text-firefox-deep">rate × {unitShort}</span>.</p>
                  </div>
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Minimum price ($)</label>
                    <input type="number" step="0.01" min="0" value={s.min_price ?? 0} onChange={(e) => updateService(idx, { min_price: Number(e.target.value) })}
                      className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" data-testid={`svc-min-${s.key}`} />
                    <p className="text-xs text-firefox-deep/50 mt-2">The quote will never go below this for {s.label.toLowerCase()}. Set to 0 to disable the floor.</p>
                  </div>
                </div>
              )}
              {(s.pricing_mode === "fixed" || unit === "none") && (
                <div className="max-w-sm mt-4">
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Minimum price ($)</label>
                  <input type="number" step="0.01" min="0" value={s.min_price ?? 0} onChange={(e) => updateService(idx, { min_price: Number(e.target.value) })}
                    className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" data-testid={`svc-min-${s.key}`} />
                  <p className="text-xs text-firefox-deep/50 mt-2">Acts as a floor in case the fixed price is reduced below it.</p>
                </div>
              )}
            </div>
          </section>
          );
        })}
      </div>

      <div className="mt-12">
        <div className="flex items-end justify-between mb-4">
          <div>
            <span className="label-eyebrow text-firefox-orange">Bundles</span>
            <h2 className="font-display font-black text-2xl text-firefox-deep">Upsell &amp; bundle discounts</h2>
            <p className="text-sm text-firefox-deep/60 mt-1">Shown to residential customers after they pick their property size. Bundles must be a superset of what the customer already selected.</p>
          </div>
          <button onClick={() => {
            const b = { key: `bundle_${Date.now()}`, label: "New bundle", service_keys: [], discount_type: "percent", discount_value: 10, badge: "" };
            setDoc({ ...doc, bundles: [...(doc.bundles || []), b] });
          }} className="text-sm font-semibold text-firefox-orange inline-flex items-center gap-1">
            <Plus size={14} /> Add bundle
          </button>
        </div>

        <div className="space-y-4">
          {(doc.bundles || []).map((b, bIdx) => {
            const updateBundle = (patch) => {
              const bundles = doc.bundles.map((x, i) => i === bIdx ? { ...x, ...patch } : x);
              setDoc({ ...doc, bundles });
            };
            const toggleSvc = (key) => {
              const svc = b.service_keys || [];
              const next = svc.includes(key) ? svc.filter((k) => k !== key) : [...svc, key];
              updateBundle({ service_keys: next });
            };
            const removeBundle = () => {
              if (!window.confirm(`Delete bundle "${b.label}"?`)) return;
              setDoc({ ...doc, bundles: doc.bundles.filter((_, i) => i !== bIdx) });
            };
            return (
              <section key={b.key} className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
                <header className="px-6 py-3 bg-firefox-deep/[0.04] border-b border-firefox-deep/10 flex items-center justify-between gap-3 flex-wrap">
                  <input value={b.label} onChange={(e) => updateBundle({ label: e.target.value })}
                    className="font-display font-bold text-lg text-firefox-deep bg-transparent border-b-2 border-transparent focus:border-firefox-orange outline-none px-1" />
                  <button onClick={removeBundle} className="p-1.5 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                </header>
                <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Discount type</label>
                    <select value={b.discount_type} onChange={(e) => updateBundle({ discount_type: e.target.value })}
                      className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                      <option value="percent">Percent off</option>
                      <option value="fixed">Fixed $ off</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Discount value {b.discount_type === "percent" ? "(%)" : "($)"}</label>
                    <input type="number" step="0.01" value={b.discount_value} onChange={(e) => updateBundle({ discount_value: Number(e.target.value) })}
                      className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Badge (optional)</label>
                    <input value={b.badge || ""} onChange={(e) => updateBundle({ badge: e.target.value })}
                      placeholder="e.g. Most Popular"
                      className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                  </div>
                  <div className="md:col-span-3">
                    <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Included services</label>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {doc.services.map((s) => {
                        const on = (b.service_keys || []).includes(s.key);
                        return (
                          <button key={s.key} type="button" onClick={() => toggleSvc(s.key)}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest border-2 transition ${on ? "bg-firefox-orange text-white border-firefox-orange" : "border-firefox-deep/15 text-firefox-deep/70 hover:border-firefox-orange"}`}>
                            {s.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
          {(!doc.bundles || doc.bundles.length === 0) && (
            <div className="rounded-xl border border-dashed border-firefox-deep/20 bg-white p-10 text-center text-firefox-deep/55">
              No bundles configured. Click &quot;Add bundle&quot; to create one.
            </div>
          )}
        </div>
      </div>

      <div className="mt-8 flex justify-end">
        <button data-testid="pricing-save-btn-bottom" onClick={save} className="btn-primary px-5 py-2.5 rounded-md font-bold inline-flex items-center gap-2"><Save size={16} /> Save changes</button>
      </div>
    </div>
  );
}
