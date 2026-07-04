import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Check, Phone, Download, AlertCircle, Loader2, Tag, X } from "lucide-react";
import { BIZ } from "@/constants/business";
import BrandMark from "@/components/BrandMark";
import { toast } from "sonner";

export default function PublicEstimate() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const token = params.get("token");
  const [est, setEst] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sigName, setSigName] = useState("");
  const [approving, setApproving] = useState(false);
  const [selectedTier, setSelectedTier] = useState(null);

  const fetchEst = useCallback(async () => {
    try {
      const { data } = await api.get(`/public/estimate/${id}?token=${encodeURIComponent(token || "")}`);
      setEst(data);
    } catch (e) {
      setError(formatApiError(e.response?.data?.detail) || "Estimate not found.");
    } finally { setLoading(false); }
  }, [id, token]);

  useEffect(() => { fetchEst(); }, [fetchEst]);

  // Fire-and-forget view ping — records who/when the customer opened the link
  // so admins see "Viewed 3x · last 2h ago" in the dashboard. We dedup repeat
  // loads server-side, so it's safe to send once per mount.
  const viewPingSent = useRef(false);
  useEffect(() => {
    if (!id || !token || viewPingSent.current) return;
    viewPingSent.current = true;
    api.post("/public/views", { doc_type: "estimate", doc_id: id, token }).catch(() => {});
  }, [id, token]);

  const approve = async () => {
    if (!sigName.trim()) { toast.error("Please type your name to sign."); return; }
    const tiers = est?.tiers || [];
    if (tiers.length > 0 && selectedTier === null) {
      toast.error("Please choose an option first.");
      return;
    }
    setApproving(true);
    try {
      const body = { token, signature_name: sigName.trim() };
      if (tiers.length > 0) body.selected_tier_index = selectedTier;
      await api.post(`/public/estimate/${id}/approve`, body);
      setEst((s) => ({ ...s, status: "approved", signature_name: sigName.trim() }));
      toast.success("Approved — thank you!");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not approve");
    } finally { setApproving(false); }
  };

  // Server-equivalent tier total calc so each option in the picker shows a
  // realistic number even before approve. Mirrors approve_public_estimate.
  const tierTotal = (tier) => {
    const items = tier?.line_items || [];
    let sub = 0, tax = 0;
    items.forEach((li) => {
      const lineSub = (Number(li.qty || 1) * Number(li.price || 0)) - Number(li.discount_amount || 0);
      sub += lineSub;
      tax += lineSub * (Number(li.tax_percent || 0) / 100);
    });
    const markup = Number(est?.markup_percent || 0);
    const adj = Number(est?.adjustment || 0);
    return Math.round((sub * (1 + markup / 100) + adj + tax) * 100) / 100;
  };

  const approved = est?.status === "approved";

  // Tenant branding shipped on the estimate response so the page renders the
  // right logo / company name / phone (e.g. Scoop It for scoopit.dog estimates).
  // When branding is present but a field is blank, prefer empty over the SMW
  // fallback so we never show the wrong company's phone on a Scoop It estimate.
  const brand = est?.branding || null;
  const brandName = brand?.name?.trim() || BIZ.name;
  const brandLogo = (brand?.logo_url || "").trim();
  const brandPhone = brand ? (brand.phone || "").trim() : BIZ.phone;
  const brandPhoneRaw = brand ? (brand.phone_e164 || "").trim() : BIZ.phoneHref.replace("tel:", "");
  const brandPhoneHref = brandPhoneRaw ? `tel:${brandPhoneRaw}` : "";

  return (
    <div className="min-h-screen bg-background">
      <header className="glass-nav">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3" data-testid="public-estimate-brand">
            {brandLogo ? (
              <img src={brandLogo} alt={brandName} className="w-11 h-11 rounded-md object-cover" />
            ) : (
              <BrandMark size={44} />
            )}
            <div className="leading-tight">
              <div className="font-display font-extrabold text-lg text-firefox-deep">{brandName}</div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-firefox-blue font-semibold">Estimate</div>
            </div>
          </Link>
          {brandPhone && (
            <a href={brandPhoneHref || undefined} className="hidden sm:inline-flex items-center gap-2 text-sm font-bold text-firefox-deep"><Phone size={16} className="text-firefox-orange" /> {brandPhone}</a>
          )}
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-6 py-10">
        {loading && <div className="rounded-2xl border border-firefox-deep/10 bg-white p-10 text-center text-firefox-deep/55"><Loader2 className="animate-spin mx-auto" /> Loading your estimate…</div>}
        {!loading && error && (
          <div className="rounded-2xl border border-firefox-deep/10 bg-white p-10 text-center">
            <div className="w-16 h-16 rounded-full bg-destructive/15 text-destructive flex items-center justify-center mx-auto"><AlertCircle size={28} /></div>
            <h1 className="font-display font-black text-2xl text-firefox-deep mt-5">{error}</h1>
            <p className="text-firefox-deep/65 mt-2">Please open the latest link from your email{brandPhone ? <> or call us at <a href={brandPhoneHref || undefined} className="text-firefox-orange font-semibold">{brandPhone}</a></> : null}.</p>
          </div>
        )}
        {!loading && !error && est && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-8">
            <div className="flex justify-between items-start flex-wrap gap-3">
              <div>
                <span className="label-eyebrow text-firefox-orange">Estimate {est.estimate_no}</span>
                <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-1" data-testid="estimate-title">
                  {approved ? "Approved — thank you!" : `Hi ${(est.customer_snapshot?.name || "").split(" ")[0] || "there"}, here's your estimate`}
                </h1>
                <p className="text-firefox-deep/65 text-sm mt-1">Issued {est.estimate_date} · Valid until {est.expiry_date}</p>
              </div>
              <a href={`${process.env.REACT_APP_BACKEND_URL}/api/public/estimate/${id}/pdf?token=${encodeURIComponent(token || "")}`} target="_blank" rel="noreferrer" className="btn-secondary px-4 py-2 rounded-md text-sm font-bold inline-flex items-center gap-2" data-testid="estimate-pdf-btn"><Download size={14} /> Download PDF</a>
            </div>

            <div className="mt-6 space-y-2 max-w-md">
              {(est.line_items || []).map((li, idx) => (
                <div key={idx} className="flex justify-between text-sm">
                  <span className="text-firefox-deep/75"><strong className="text-firefox-deep">{li.name}</strong>{li.description && <span className="text-firefox-deep/55 ml-1.5 text-xs">— {li.description}</span>}</span>
                  <span className="font-semibold text-firefox-deep">${Number(li.line_total || 0).toFixed(2)}</span>
                </div>
              ))}
              <div className="border-t border-firefox-deep/10 pt-2 mt-2 flex justify-between items-baseline">
                <span className="font-display font-bold text-firefox-deep">Grand Total</span>
                <span className="font-display font-black text-3xl text-firefox-orange" data-testid="estimate-public-total">${Number(est.grand_total || 0).toFixed(2)} <span className="text-sm text-firefox-deep/55 font-normal">{est.currency || "CAD"}</span></span>
              </div>
            </div>

            {/* Good / Better / Best — when the office offered tiered options. */}
            {(est.tiers || []).length > 0 && !approved && (
              <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-3" data-testid="tiers-picker">
                {est.tiers.map((tier, idx) => {
                  const total = tierTotal(tier);
                  const isSel = selectedTier === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedTier(idx)}
                      data-testid={`tier-option-${idx}`}
                      className={`text-left rounded-2xl border-2 p-5 transition-all ${isSel ? "border-firefox-orange shadow-lg ring-2 ring-firefox-orange/20" : "border-firefox-deep/10 hover:border-firefox-deep/30"}`}
                    >
                      {tier.badge && (
                        <span className="inline-block text-[10px] font-bold uppercase tracking-widest text-firefox-orange bg-firefox-orange/10 px-2 py-0.5 rounded-full">{tier.badge}</span>
                      )}
                      <div className="font-display font-extrabold text-2xl text-firefox-deep mt-2">{tier.label}</div>
                      {tier.description && <p className="text-xs text-firefox-deep/65 mt-1">{tier.description}</p>}
                      <div className="font-display font-black text-3xl text-firefox-orange mt-3">${total.toFixed(2)}</div>
                      <ul className="mt-3 space-y-1">
                        {(tier.line_items || []).map((li, li_idx) => (
                          <li key={li_idx} className="text-xs text-firefox-deep/75 flex items-baseline gap-1.5">
                            <Check size={11} className="text-firefox-blue mt-0.5 flex-shrink-0" />
                            <span>{li.name}</span>
                          </li>
                        ))}
                      </ul>
                      <div className={`mt-4 text-center text-xs font-bold uppercase tracking-widest ${isSel ? "text-firefox-orange" : "text-firefox-deep/40"}`}>
                        {isSel ? "✓ Selected" : "Choose this option"}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {!approved && (
              <div className="mt-8 pt-6 border-t border-firefox-deep/10 max-w-md space-y-4">
                <PublicPromoRow est={est} setEst={setEst} id={id} token={token} />
                <div>
                  <p className="text-sm text-firefox-deep/70 mb-3">Type your name to digitally sign and approve.</p>
                  <input value={sigName} onChange={(e) => setSigName(e.target.value)} placeholder="Your full name" className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 mb-3" data-testid="signature-name" />
                  <button onClick={approve} disabled={approving} data-testid="approve-estimate-btn" className="btn-primary px-6 py-3 rounded-md font-bold text-lg inline-flex items-center gap-2 disabled:opacity-40">
                    {approving ? <><Loader2 className="animate-spin" size={18} /> Approving…</> : <><Check size={18} /> Approve Now</>}
                  </button>
                </div>
              </div>
            )}
            {approved && (
              <div className="mt-8 pt-6 border-t border-firefox-deep/10 text-center">
                <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto"><Check size={28} /></div>
                <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-5" data-testid="paid-headline">Approved — work order created</h1>
                <p className="text-firefox-deep mt-4 font-semibold">Signed by {est.signature_name || "you"}{est.approved_at ? ` on ${new Date(est.approved_at).toLocaleDateString()}` : ""}.</p>
                <p className="text-firefox-deep/65 text-sm mt-1">Thanks! A work order is now in the queue — we&apos;ll be in touch to schedule.{brandPhone ? <> Questions? Call <a href={brandPhoneHref || undefined} className="text-firefox-orange font-bold">{brandPhone}</a>.</> : ""}</p>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}


/** Public promo-code input shown above the signature field on the customer-
 *  facing estimate page. On apply, we hit `POST /public/estimate/:id/apply-promo`
 *  which validates + recomputes totals on the server and returns the new
 *  numbers so the total tile updates immediately. */
function PublicPromoRow({ est, setEst, id, token }) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const applied = !!est?.discount_code;
  const apply = async () => {
    const code = (input || "").trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/public/estimate/${id}/apply-promo`, { token, code });
      if (!data.valid) {
        const reasons = { unknown: "This code isn't valid.", expired: "This code has expired.", inactive: "This code isn't active.", maxed: "This code is no longer available.", invalid: "Invalid code format." };
        toast.error(reasons[data.reason] || "Code cannot be applied");
        return;
      }
      setEst((s) => ({ ...s, ...data }));
      toast.success(`Promo ${data.discount_code} applied`);
      setInput("");
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not apply code");
    } finally { setBusy(false); }
  };
  const clear = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/public/estimate/${id}/clear-promo`, { token, code: "" });
      setEst((s) => ({ ...s, ...data }));
      toast.success("Promo removed");
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not remove code");
    } finally { setBusy(false); }
  };
  if (applied) {
    const detail = est.discount_code_type === "percent"
      ? `${Number(est.discount_code_value).toFixed(0)}% off`
      : `$${Number(est.discount_code_value).toFixed(2)} off`;
    return (
      <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center gap-3" data-testid="public-promo-applied">
        <Tag size={16} className="text-emerald-700" />
        <div className="flex-1 min-w-0 text-sm">
          <div className="font-bold text-emerald-800">Promo <span className="font-mono">{est.discount_code}</span> applied</div>
          <div className="text-emerald-700/80 text-xs">{detail} · you save ${Number(est.discount_code_amount || 0).toFixed(2)}</div>
        </div>
        <button onClick={clear} disabled={busy} data-testid="public-promo-clear" className="text-emerald-700 hover:text-emerald-900 p-1 rounded" title="Remove">
          <X size={14} />
        </button>
      </div>
    );
  }
  return (
    <div>
      <div className="text-sm text-firefox-deep/70 mb-2 inline-flex items-center gap-1.5">
        <Tag size={14} className="text-firefox-orange" /> Have a promo code?
      </div>
      <div className="flex items-center gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value.toUpperCase().replace(/\s+/g, ""))}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } }}
          placeholder="Enter code"
          data-testid="public-promo-input"
          className="flex-1 px-3 py-2 rounded-md border border-firefox-deep/15 font-mono uppercase text-sm"
        />
        <button
          onClick={apply}
          disabled={busy || !input}
          data-testid="public-promo-apply"
          className="btn-secondary px-4 py-2 rounded-md text-sm font-bold disabled:opacity-40"
        >
          {busy ? "…" : "Apply"}
        </button>
      </div>
    </div>
  );
}
