import { useState } from "react";
import { api } from "@/lib/api";
import { Check } from "lucide-react";

export const Step = ({ n, label, active, done }) => (
  <div className="flex items-center gap-2">
    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition ${done ? "bg-firefox-orange text-white" : active ? "bg-firefox-deep text-white" : "bg-firefox-deep/10 text-firefox-deep/55"}`}>
      {done ? <Check size={14} /> : n}
    </div>
    <span className={`text-sm font-semibold hidden sm:inline ${active || done ? "text-firefox-deep" : "text-firefox-deep/45"}`}>{label}</span>
  </div>
);

/** Optional promo-code capture on the public /quote form. Validation is
 *  best-effort and non-blocking — even if the code fails, submission proceeds
 *  without it. Valid codes are attached to the lead (`promo_code`) so the
 *  admin drafting the estimate can apply them in one click. */
export function QuotePromoField({ promo, setPromo }) {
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
