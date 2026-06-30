import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Check, Phone, Download, AlertCircle, Loader2 } from "lucide-react";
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
    setApproving(true);
    try {
      await api.post(`/public/estimate/${id}/approve`, { token, signature_name: sigName.trim() });
      setEst((s) => ({ ...s, status: "approved", signature_name: sigName.trim() }));
      toast.success("Approved — thank you!");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not approve");
    } finally { setApproving(false); }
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

            {!approved && (
              <div className="mt-8 pt-6 border-t border-firefox-deep/10 max-w-md">
                <p className="text-sm text-firefox-deep/70 mb-3">Type your name to digitally sign and approve.</p>
                <input value={sigName} onChange={(e) => setSigName(e.target.value)} placeholder="Your full name" className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 mb-3" data-testid="signature-name" />
                <button onClick={approve} disabled={approving} data-testid="approve-estimate-btn" className="btn-primary px-6 py-3 rounded-md font-bold text-lg inline-flex items-center gap-2 disabled:opacity-40">
                  {approving ? <><Loader2 className="animate-spin" size={18} /> Approving…</> : <><Check size={18} /> Approve Now</>}
                </button>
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
