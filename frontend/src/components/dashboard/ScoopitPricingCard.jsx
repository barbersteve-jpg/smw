import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Save, PawPrint } from "lucide-react";

const FREQ_LABELS = {
  weekly: { label: "Weekly", hint: "Most popular — recurring visits every week" },
  biweekly: { label: "Bi-weekly", hint: "Every 2 weeks" },
  onetime: { label: "One-time", hint: "Deep clean, flat pricing" },
};
const ADDON_LABELS = {
  deodorize: "Deodorizing treatment (per visit)",
  takeaway: "Take the poop with us (per visit)",
};

const inputCls = "w-full px-3 py-2.5 rounded-md border border-emerald-900/15 bg-white text-firefox-deep focus:outline-none focus:ring-2 focus:ring-emerald-500/40";

export default function ScoopitPricingCard() {
  const [doc, setDoc] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { api.get("/public/scoopit/pricing").then((r) => setDoc(r.data)).catch(() => {}); }, []);

  if (!doc) return <div className="p-10 text-firefox-deep/60">Loading…</div>;

  const setFreq = (k, field, v) => setDoc((d) => ({
    ...d,
    frequencies: { ...d.frequencies, [k]: { ...d.frequencies[k], [field]: v } },
  }));
  const setAddon = (k, v) => setDoc((d) => ({ ...d, addons: { ...d.addons, [k]: v } }));

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.put("/scoopit/pricing", { frequencies: doc.frequencies, addons: doc.addons });
      setDoc(data);
      toast.success("Scoop It pricing saved — the quote form now uses these rates.");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not save");
    } finally { setSaving(false); }
  };

  const weekly = doc.frequencies?.weekly || {};
  const example = (Number(weekly.base) || 0) + (Number(weekly.per_extra_dog) || 0); // 2 dogs weekly
  const exampleMonthly = Number(weekly.visits_per_year) > 0
    ? Math.round((example * Number(weekly.visits_per_year) / 12) * 100) / 100
    : 0;

  return (
    <div className="p-8 max-w-4xl mx-auto" data-testid="scoopit-pricing-card">
      <span className="label-eyebrow text-emerald-600">Scoop It — Quote Pricing</span>
      <h1 className="font-display font-black text-3xl text-firefox-deep mt-1 inline-flex items-center gap-2"><PawPrint className="text-emerald-600" /> Pet waste removal rates</h1>
      <p className="text-sm text-firefox-deep/60 mt-1 mb-6">
        These rates drive the instant quote on scoopit.dog. Per-visit price = base + per-extra-dog × (dogs − 1) + add-ons. Monthly price = per-visit × visits/month.
      </p>

      <div className="space-y-4">
        {Object.entries(FREQ_LABELS).map(([k, meta]) => {
          const f = doc.frequencies?.[k] || {};
          return (
            <section key={k} className="rounded-xl border border-emerald-900/10 bg-white p-5" data-testid={`scoopit-freq-card-${k}`}>
              <h3 className="font-display font-bold text-firefox-deep">{meta.label} <span className="text-xs font-normal text-firefox-deep/50 ml-1">{meta.hint}</span></h3>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="block">
                  <span className="text-xs font-bold text-firefox-deep/70">Base price (1 dog) $</span>
                  <input type="number" min="0" step="0.5" value={f.base ?? ""} onChange={(e) => setFreq(k, "base", e.target.value)} className={inputCls} data-testid={`scoopit-price-${k}-base`} />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-firefox-deep/70">Per extra dog $</span>
                  <input type="number" min="0" step="0.5" value={f.per_extra_dog ?? ""} onChange={(e) => setFreq(k, "per_extra_dog", e.target.value)} className={inputCls} data-testid={`scoopit-price-${k}-extra-dog`} />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-firefox-deep/70">Visits / year</span>
                  <input type="number" min="0" step="1" value={f.visits_per_year ?? ""} onChange={(e) => setFreq(k, "visits_per_year", e.target.value)} disabled={k === "onetime"} className={`${inputCls} disabled:opacity-40`} data-testid={`scoopit-price-${k}-visits`} />
                </label>
              </div>
            </section>
          );
        })}

        <section className="rounded-xl border border-emerald-900/10 bg-white p-5" data-testid="scoopit-addons-card">
          <h3 className="font-display font-bold text-firefox-deep">Add-ons</h3>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {Object.entries(ADDON_LABELS).map(([k, label]) => (
              <label key={k} className="block">
                <span className="text-xs font-bold text-firefox-deep/70">{label} $</span>
                <input type="number" min="0" step="0.5" value={doc.addons?.[k] ?? ""} onChange={(e) => setAddon(k, e.target.value)} className={inputCls} data-testid={`scoopit-addon-price-${k}`} />
              </label>
            ))}
          </div>
        </section>

        <div className="flex items-center justify-between flex-wrap gap-3">
          <p className="text-xs text-firefox-deep/55">Example: 2 dogs weekly = <strong>${example}/visit</strong>{exampleMonthly > 0 && <> · <strong>${exampleMonthly}/month</strong> (×52÷12)</>}</p>
          <button onClick={save} disabled={saving} className="btn-primary px-5 py-2.5 rounded-md text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50" data-testid="scoopit-pricing-save">
            <Save size={15} /> {saving ? "Saving…" : "Save pricing"}
          </button>
        </div>
      </div>
    </div>
  );
}
