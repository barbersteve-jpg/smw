import { useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";

export function LineItemRow({ idx, li, items, onChange, onRemove }) {
  const pickItem = (id) => {
    const it = items.find((x) => x.id === id);
    if (!it) return onChange(idx, { ...li, item_id: "" });
    onChange(idx, {
      ...li,
      item_id: it.id,
      name: it.name,
      description: it.description || "",
      type: it.type,
      price: it.price || 0,
      tax_percent: it.tax_percent ?? 13,
    });
  };
  const qty = parseFloat(li.qty) || 0;
  const price = parseFloat(li.price) || 0;
  const discount = parseFloat(li.discount_amount) || 0;
  const taxPct = parseFloat(li.tax_percent) || 0;
  const lineSub = Math.max(0, qty * price - discount);
  const lineTax = lineSub * taxPct / 100;
  const lineTotal = lineSub + lineTax;
  return (
    <div className="grid grid-cols-12 gap-2 items-start py-2 border-t border-firefox-deep/10" data-testid={`estimate-line-${idx}`}>
      <div className="col-span-12 md:col-span-4">
        <select value={li.item_id} onChange={(e) => pickItem(e.target.value)} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 bg-white text-sm font-semibold" data-testid={`line-item-${idx}-picker`}>
          <option value="">— pick from catalog —</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.name} (${Number(i.price).toFixed(2)})</option>)}
        </select>
        <input value={li.name} onChange={(e) => onChange(idx, { ...li, name: e.target.value })} placeholder="Or type name" className="mt-1 w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm" />
        <input value={li.description} onChange={(e) => onChange(idx, { ...li, description: e.target.value })} placeholder="Description (optional)" className="mt-1 w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-xs text-firefox-deep/75" />
      </div>
      <div className="col-span-2 md:col-span-1">
        <input type="number" step="0.01" value={li.qty} onChange={(e) => onChange(idx, { ...li, qty: e.target.value })} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm text-right" data-testid={`line-qty-${idx}`} />
      </div>
      <div className="col-span-3 md:col-span-2">
        <input type="number" step="0.01" value={li.price} onChange={(e) => onChange(idx, { ...li, price: e.target.value })} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm text-right" data-testid={`line-price-${idx}`} />
      </div>
      <div className="col-span-3 md:col-span-2">
        <input type="number" step="0.01" value={li.discount_amount} onChange={(e) => onChange(idx, { ...li, discount_amount: e.target.value })} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm text-right" />
      </div>
      <div className="col-span-3 md:col-span-1">
        <input type="number" step="0.01" value={li.tax_percent} onChange={(e) => onChange(idx, { ...li, tax_percent: e.target.value })} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm text-right" />
      </div>
      <div className="col-span-9 md:col-span-1 text-right pt-2 text-sm font-bold text-firefox-deep">${lineTotal.toFixed(2)}</div>
      <button type="button" onClick={() => onRemove(idx)} className="col-span-3 md:col-span-1 p-2 rounded hover:bg-destructive/10 text-destructive justify-self-end" title="Remove" data-testid={`line-remove-${idx}`}><Trash2 size={14} /></button>
    </div>
  );
}

/** Compact promo-code input embedded in the totals sidebar. Validates against
 *  the server on Apply and snapshots (code, type, value) into the form so the
 *  frozen amount travels through to the invoice on convert. */
export function PromoCodeRow({ form, setForm, totals }) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const applied = !!form.discount_code;
  const apply = async () => {
    const raw = (input || "").trim().toUpperCase();
    if (!raw) return;
    setBusy(true);
    try {
      const { data } = await api.post("/discount-codes/validate", { code: raw });
      if (!data.valid) {
        const reasons = { unknown: "Code not found", expired: "This code has expired", inactive: "Code is inactive", maxed: "This code has reached its usage limit", invalid: "Invalid code format" };
        toast.error(reasons[data.reason] || "Code cannot be applied");
        return;
      }
      setForm((s) => ({ ...s, discount_code: data.code, discount_code_type: data.discount_type, discount_code_value: data.discount_value }));
      toast.success(`Promo ${data.code} applied — ${data.discount_type === "percent" ? `${data.discount_value}% off` : `$${Number(data.discount_value).toFixed(2)} off`}`);
      setInput("");
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not validate code");
    } finally { setBusy(false); }
  };
  const clear = () => setForm((s) => ({ ...s, discount_code: "", discount_code_type: "", discount_code_value: 0 }));

  if (applied) {
    const detail = form.discount_code_type === "percent"
      ? `${Number(form.discount_code_value).toFixed(0)}% off`
      : `$${Number(form.discount_code_value).toFixed(2)} off`;
    return (
      <div className="flex justify-between items-center gap-3 py-1" data-testid="estimate-promo-applied">
        <span className="text-firefox-deep/65 inline-flex items-center gap-2">
          Promo <span className="font-mono font-bold text-firefox-deep bg-firefox-orange/10 text-firefox-orange px-1.5 py-0.5 rounded">{form.discount_code}</span>
          <span className="text-xs text-firefox-deep/55">({detail})</span>
          <button type="button" onClick={clear} data-testid="estimate-promo-clear" className="text-xs text-red-500 hover:text-red-700 ml-1">Remove</button>
        </span>
        <span className="font-semibold text-sky-600">-${(totals.codeDiscount || 0).toFixed(2)}</span>
      </div>
    );
  }
  return (
    <div className="flex justify-between items-center gap-3">
      <span className="text-firefox-deep/65">Promo code</span>
      <div className="flex items-center gap-1">
        <input value={input} onChange={(e) => setInput(e.target.value.toUpperCase().replace(/\s+/g, ""))}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } }}
          placeholder="SPRING10"
          data-testid="estimate-promo-input"
          className="w-28 px-2 py-1.5 rounded border border-firefox-deep/15 text-right text-sm font-mono" />
        <button type="button" onClick={apply} disabled={busy || !input}
          data-testid="estimate-promo-apply"
          className="px-3 py-1.5 rounded text-xs font-bold bg-firefox-orange text-white disabled:opacity-40">Apply</button>
      </div>
    </div>
  );
}

/**
 * Tier editor — lets the office offer Good / Better / Best alternatives on a
 * single estimate. Kept intentionally minimal: each tier is a label + badge +
 * description + a single synthesized line item (qty 1, your price, your tax %).
 * Customers pick one on the public page; backend swaps in the chosen tier's
 * line items on approve.
 */
export function TierEditor({ tiers, seedFromLineItems, onChange }) {
  const enabled = Array.isArray(tiers) && tiers.length > 0;
  const seedFrom = (items) => {
    const total = (items || []).reduce(
      (s, li) => s + ((Number(li.qty) || 1) * (Number(li.price) || 0) - (Number(li.discount_amount) || 0)),
      0
    );
    return Math.round(total * 100) / 100;
  };
  const enable = () => {
    const base = seedFrom(seedFromLineItems);
    onChange([
      { label: "Good", badge: "", description: "Standard service", line_items: [{ name: "Good package", qty: 1, price: base, tax_percent: 13, discount_amount: 0 }] },
      { label: "Better", badge: "Most popular", description: "Recommended", line_items: [{ name: "Better package", qty: 1, price: Math.round(base * 1.35 * 100) / 100, tax_percent: 13, discount_amount: 0 }] },
      { label: "Best", badge: "Premium", description: "Full white-glove service", line_items: [{ name: "Best package", qty: 1, price: Math.round(base * 1.75 * 100) / 100, tax_percent: 13, discount_amount: 0 }] },
    ]);
  };
  const disable = () => onChange(null);
  const updateTier = (i, patch) => onChange(tiers.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  const updatePrice = (i, p) => onChange(tiers.map((t, idx) => (idx === i ? { ...t, line_items: [{ ...(t.line_items?.[0] || { name: t.label, qty: 1, tax_percent: 13, discount_amount: 0 }), price: parseFloat(p) || 0 }] } : t)));

  return (
    <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6" data-testid="tier-editor">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h3 className="font-display font-extrabold text-firefox-deep">Offer Good / Better / Best</h3>
          <p className="text-xs text-firefox-deep/60 mt-1">Give the customer 3 priced options to choose from on the approval page. Their choice locks in the scope of work.</p>
        </div>
        {!enabled ? (
          <button type="button" onClick={enable} className="px-4 py-2 rounded-md border-2 border-firefox-orange text-firefox-orange font-bold text-sm hover:bg-firefox-orange hover:text-white transition-colors" data-testid="enable-tiers-btn">
            Enable tiers
          </button>
        ) : (
          <button type="button" onClick={disable} className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55 hover:text-destructive" data-testid="disable-tiers-btn">
            Remove tiers
          </button>
        )}
      </div>

      {enabled && (
        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-3" data-testid="tier-editor-grid">
          {tiers.map((t, i) => (
            <div key={i} className="rounded-xl border border-firefox-deep/15 p-4 space-y-2.5">
              <label className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 block">
                Label
                <input value={t.label || ""} onChange={(e) => updateTier(i, { label: e.target.value })} className="block mt-1 w-full px-2.5 py-1.5 rounded border border-firefox-deep/15 text-firefox-deep font-bold text-sm" data-testid={`tier-${i}-label`} />
              </label>
              <label className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 block">
                Badge <span className="text-firefox-deep/35 normal-case">(optional)</span>
                <input value={t.badge || ""} onChange={(e) => updateTier(i, { badge: e.target.value })} placeholder="Most popular" className="block mt-1 w-full px-2.5 py-1.5 rounded border border-firefox-deep/15 text-firefox-deep text-sm" data-testid={`tier-${i}-badge`} />
              </label>
              <label className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 block">
                Description
                <textarea value={t.description || ""} onChange={(e) => updateTier(i, { description: e.target.value })} rows={2} className="block mt-1 w-full px-2.5 py-1.5 rounded border border-firefox-deep/15 text-firefox-deep text-sm" data-testid={`tier-${i}-desc`} />
              </label>
              <label className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 block">
                Price ($)
                <input type="number" step="0.01" value={t.line_items?.[0]?.price ?? 0} onChange={(e) => updatePrice(i, e.target.value)} className="block mt-1 w-full px-2.5 py-1.5 rounded border border-firefox-deep/15 text-firefox-deep font-bold text-lg text-firefox-orange" data-testid={`tier-${i}-price`} />
              </label>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
