import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Plus, Trash2, Save } from "lucide-react";

const MODES = [
  { id: "tiers", label: "Tiered (by house size)" },
  { id: "sqft", label: "Per-sqft rate" },
  { id: "fixed", label: "Fixed price" },
];

export default function PricingAdmin() {
  const [doc, setDoc] = useState(null);

  useEffect(() => { api.get("/pricing/config").then((r) => setDoc(r.data)); }, []);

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
        {doc.services.map((s, idx) => (
          <section key={s.key} className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
            <header className="px-6 py-4 bg-firefox-deep text-white flex items-center justify-between">
              <div>
                <div className="font-display font-bold text-lg">{s.label}</div>
                <div className="text-xs text-white/65">Key: {s.key}</div>
              </div>
              <select value={s.pricing_mode} onChange={(e) => updateService(idx, { pricing_mode: e.target.value })}
                className="text-sm rounded-md px-3 py-1.5 text-firefox-deep">
                {MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </header>

            <div className="p-6">
              {s.pricing_mode === "fixed" && (
                <div className="max-w-sm">
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Fixed price ($)</label>
                  <input type="number" step="0.01" value={s.fixed_price} onChange={(e) => updateService(idx, { fixed_price: Number(e.target.value) })}
                    className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                </div>
              )}
              {s.pricing_mode === "sqft" && (
                <div className="max-w-sm">
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Price per sqft ($)</label>
                  <input type="number" step="0.01" value={s.price_per_sqft} onChange={(e) => updateService(idx, { price_per_sqft: Number(e.target.value) })}
                    className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                </div>
              )}
              {s.pricing_mode === "tiers" && (
                <>
                  <div className="grid grid-cols-12 gap-2 text-xs font-semibold uppercase tracking-widest text-firefox-deep/55 mb-2 px-1">
                    <div className="col-span-5">Tier label</div>
                    <div className="col-span-3">Max sqft</div>
                    <div className="col-span-3">Price ($)</div>
                    <div className="col-span-1"></div>
                  </div>
                  <div className="space-y-2">
                    {(s.tiers || []).map((t, tIdx) => (
                      <div key={tIdx} className="grid grid-cols-12 gap-2 items-center">
                        <input value={t.label} onChange={(e) => updateTier(idx, tIdx, { label: e.target.value })} className="col-span-5 px-3 py-2 rounded-md border border-firefox-deep/15" />
                        <input type="number" value={t.max_sqft} onChange={(e) => updateTier(idx, tIdx, { max_sqft: Number(e.target.value) })} className="col-span-3 px-3 py-2 rounded-md border border-firefox-deep/15" />
                        <input type="number" step="0.01" value={t.price} onChange={(e) => updateTier(idx, tIdx, { price: Number(e.target.value) })} className="col-span-3 px-3 py-2 rounded-md border border-firefox-deep/15" />
                        <button onClick={() => removeTier(idx, tIdx)} className="col-span-1 p-2 rounded hover:bg-destructive/10 text-destructive justify-self-end"><Trash2 size={14} /></button>
                      </div>
                    ))}
                  </div>
                  <button onClick={() => addTier(idx)} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-firefox-orange"><Plus size={14} /> Add tier</button>
                  <div className="mt-5 max-w-sm">
                    <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Fallback per-sqft rate (used if no tier matches)</label>
                    <input type="number" step="0.01" value={s.price_per_sqft} onChange={(e) => updateService(idx, { price_per_sqft: Number(e.target.value) })}
                      className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                  </div>
                </>
              )}
            </div>
          </section>
        ))}
      </div>

      <div className="mt-8 flex justify-end">
        <button data-testid="pricing-save-btn-bottom" onClick={save} className="btn-primary px-5 py-2.5 rounded-md font-bold inline-flex items-center gap-2"><Save size={16} /> Save changes</button>
      </div>
    </div>
  );
}
