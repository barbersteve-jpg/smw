import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Check, Phone, Download, AlertCircle, Loader2 } from "lucide-react";
import { BIZ } from "@/constants/business";
import BrandMark from "@/components/BrandMark";
import { toast } from "sonner";

const UNIT_SHORT = { sqft: "sqft", linear_ft: "lin ft" };

export default function QuoteApprove() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const token = params.get("token");

  const [quote, setQuote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [approving, setApproving] = useState(false);
  const [approved, setApproved] = useState(false);

  const fetchQuote = useCallback(async () => {
    if (!token) { setError("Invalid approval link."); setLoading(false); return; }
    try {
      const r = await api.get(`/public/quote/${id}?token=${encodeURIComponent(token)}`);
      setQuote(r.data);
      if (r.data.status === "booked") setApproved(true);
    } catch (e) {
      setError(formatApiError(e.response?.data?.detail) || "Quote not found or link expired.");
    } finally {
      setLoading(false);
    }
  }, [id, token]);

  useEffect(() => { fetchQuote(); }, [fetchQuote]);

  const approve = async () => {
    setApproving(true);
    try {
      await api.post(`/public/quote/${id}/approve`, { token });
      setApproved(true);
      toast.success("Quote approved! We'll be in touch shortly.");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not approve. Please call us.");
    } finally { setApproving(false); }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="glass-nav">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <BrandMark size={44} />
            <div className="leading-tight">
              <div className="font-display font-extrabold text-lg text-firefox-deep">{BIZ.name}</div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-firefox-blue font-semibold">Your free quote</div>
            </div>
          </Link>
          <a href={BIZ.phoneHref} className="hidden sm:inline-flex items-center gap-2 text-sm font-bold text-firefox-deep">
            <Phone size={16} className="text-firefox-orange" /> {BIZ.phone}
          </a>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-10">
        {loading && (
          <div className="rounded-2xl border border-firefox-deep/10 bg-white p-10 text-center text-firefox-deep/55">
            <Loader2 className="animate-spin mx-auto" /> Loading your quote…
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-firefox-deep/10 bg-white p-10 text-center">
            <div className="w-16 h-16 rounded-full bg-destructive/15 text-destructive flex items-center justify-center mx-auto"><AlertCircle size={28} /></div>
            <h1 className="font-display font-black text-2xl text-firefox-deep mt-5">{error}</h1>
            <p className="text-firefox-deep/65 mt-2">Please open the latest link from your email, or call us at <a href={BIZ.phoneHref} className="text-firefox-orange font-semibold">{BIZ.phone}</a>.</p>
          </div>
        )}

        {!loading && !error && quote && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-8">
            {approved ? (
              <div className="text-center">
                <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto"><Check size={28} /></div>
                <h1 className="font-display font-black text-3xl text-firefox-deep mt-5">Approved — thank you!</h1>
                <p className="text-firefox-deep/65 mt-2">We&apos;ve received your approval and will reach out within 1 business day to schedule the job.</p>
              </div>
            ) : (
              <>
                <span className="label-eyebrow text-firefox-orange">Your estimate</span>
                <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Hi {quote.first_name || "there"}, here&apos;s your quote.</h1>
                <p className="text-firefox-deep/65 mt-2 text-sm">When you&apos;re ready, hit <strong>Approve Now</strong> — no payment required. We&apos;ll call to schedule.</p>
              </>
            )}

            <div className="mt-7 max-w-md mx-auto text-left">
              {quote.bundle_label && quote.discount > 0 && (
                <div className="mb-4 rounded-md bg-firefox-orange/10 border border-firefox-orange/30 px-3 py-2 text-sm font-semibold text-firefox-orange">
                  Bundle applied: {quote.bundle_label} (saved ${(quote.discount || 0).toFixed(2)})
                </div>
              )}
              <div className="space-y-2">
                {(quote.line_items || []).map((i, idx) => (
                  <div key={idx} className="flex justify-between text-sm">
                    <span className="text-firefox-deep/75">
                      {i.label}
                      {i.unit && i.unit !== "none" && i.qty > 0 && (
                        <span className="text-firefox-deep/45 ml-1.5 text-xs">({Number(i.qty).toLocaleString()} {UNIT_SHORT[i.unit] || ""})</span>
                      )}
                    </span>
                    <span className="font-semibold text-firefox-deep">${Number(i.price).toFixed(2)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 pt-4 border-t border-firefox-deep/10 space-y-1">
                <div className="flex justify-between text-sm text-firefox-deep/65"><span>Subtotal</span><span>${Number(quote.subtotal).toFixed(2)}</span></div>
                <div className="flex justify-between text-sm text-firefox-deep/65"><span>HST</span><span>${Number(quote.tax).toFixed(2)}</span></div>
                <div className="flex justify-between items-baseline mt-2">
                  <span className="font-display font-bold text-lg text-firefox-deep">Total</span>
                  <span className="font-display font-black text-3xl text-firefox-orange">${Number(quote.total).toFixed(2)} <span className="text-sm text-firefox-deep/60 font-normal">{quote.currency || "CAD"}</span></span>
                </div>
              </div>
            </div>

            {!approved && (
              <div className="mt-8 text-center">
                <button
                  data-testid="approve-now-btn"
                  onClick={approve}
                  disabled={approving}
                  className="btn-primary px-8 py-4 rounded-md font-bold text-lg inline-flex items-center gap-2 disabled:opacity-40"
                >
                  {approving ? "Approving..." : "Approve Now"} <Check size={18} />
                </button>
                <p className="text-xs text-firefox-deep/55 mt-3">No payment required. We&apos;ll call to schedule the job.</p>
              </div>
            )}

            <div className="mt-8 pt-6 border-t border-firefox-deep/10 flex flex-col sm:flex-row gap-3 justify-center items-center">
              <a
                data-testid="download-quote-pdf-btn"
                href={`${process.env.REACT_APP_BACKEND_URL}/api/public/quote/${id}/pdf?token=${encodeURIComponent(token || "")}`}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary px-5 py-2.5 rounded-md font-bold inline-flex items-center gap-2"
              >
                <Download size={16} /> Download PDF
              </a>
              <a href={BIZ.phoneHref} className="btn-secondary px-5 py-2.5 rounded-md font-bold inline-flex items-center gap-2"><Phone size={16} /> Call {BIZ.phone}</a>
              <Link to="/" className="text-sm font-semibold text-firefox-deep/65 hover:text-firefox-orange">Back to website</Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
