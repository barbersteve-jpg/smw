import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Check, Phone, CreditCard, AlertCircle, Loader2 } from "lucide-react";
import { BIZ } from "@/constants/business";
import BrandMark from "@/components/BrandMark";
import { toast } from "sonner";

const UNIT_SHORT = { sqft: "sqft", linear_ft: "lin ft" };

const KIND_LABEL = {
  deposit: "Deposit invoice",
  prepay: "Prepayment invoice",
  standard: "Invoice",
};

const KIND_BLURB = {
  deposit: "A deposit locks in your scheduled date. We'll bill the balance after the work is done.",
  prepay: "Full payment is requested up front for this recurring service.",
  standard: "Thanks for choosing Simcoe Mobile Wash. Pay securely below to settle this invoice.",
};

export default function Invoice() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const token = params.get("token");

  const [invoice, setInvoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState(false);

  const fetchInvoice = useCallback(async () => {
    if (!token) { setError("Invalid invoice link."); setLoading(false); return; }
    try {
      const r = await api.get(`/public/invoice/${id}?token=${encodeURIComponent(token)}`);
      setInvoice(r.data);
    } catch (e) {
      setError(formatApiError(e.response?.data?.detail) || "Invoice not found or link expired.");
    } finally {
      setLoading(false);
    }
  }, [id, token]);

  useEffect(() => { fetchInvoice(); }, [fetchInvoice]);

  // Fire-and-forget view ping (per privacy choice, no IP stored — only device).
  const viewPingSent = useRef(false);
  useEffect(() => {
    if (!id || !token || viewPingSent.current) return;
    viewPingSent.current = true;
    api.post("/public/views", { doc_type: "invoice", doc_id: id, token }).catch(() => {});
  }, [id, token]);

  const startPayment = async () => {
    setPaying(true);
    try {
      const { data } = await api.post(`/public/invoice/${id}/pay`, {
        token,
        origin_url: window.location.origin,
      });
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      toast.error("Could not start checkout. Please try again.");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not start checkout.");
    } finally {
      setPaying(false);
    }
  };

  const isPaid = invoice?.status === "paid";
  const kindLabel = KIND_LABEL[invoice?.kind || "standard"] || "Invoice";

  return (
    <div className="min-h-screen bg-background">
      <header className="glass-nav">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <BrandMark size={44} />
            <div className="leading-tight">
              <div className="font-display font-extrabold text-lg text-firefox-deep">{BIZ.name}</div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-firefox-blue font-semibold">{kindLabel}</div>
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
            <Loader2 className="animate-spin mx-auto" /> Loading your invoice…
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-firefox-deep/10 bg-white p-10 text-center">
            <div className="w-16 h-16 rounded-full bg-destructive/15 text-destructive flex items-center justify-center mx-auto"><AlertCircle size={28} /></div>
            <h1 className="font-display font-black text-2xl text-firefox-deep mt-5">{error}</h1>
            <p className="text-firefox-deep/65 mt-2">Please open the latest link from your email, or call us at <a href={BIZ.phoneHref} className="text-firefox-orange font-semibold">{BIZ.phone}</a>.</p>
          </div>
        )}

        {!loading && !error && invoice && (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-8">
            {isPaid ? (
              <div className="text-center">
                <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto"><Check size={28} /></div>
                <h1 className="font-display font-black text-3xl text-firefox-deep mt-5">Paid — thank you!</h1>
                <p className="text-firefox-deep/65 mt-2">We&apos;ve recorded your payment for <strong>{invoice.invoice_no}</strong>{invoice.paid_at ? ` on ${new Date(invoice.paid_at).toLocaleDateString()}` : ""}. A receipt has been sent.</p>
              </div>
            ) : (
              <>
                <span className="label-eyebrow text-firefox-orange">{kindLabel}</span>
                <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">
                  {invoice.customer_name ? `Hi ${invoice.customer_name.split(" ")[0]},` : "Hi there,"} pay your invoice
                </h1>
                <p className="text-firefox-deep/65 mt-2 text-sm">{KIND_BLURB[invoice.kind || "standard"]}</p>
              </>
            )}

            <div className="mt-7 max-w-md mx-auto text-left">
              <div className="flex items-baseline justify-between mb-3">
                <span className="text-xs uppercase tracking-widest text-firefox-deep/55 font-bold">Invoice</span>
                <span className="font-mono text-sm font-semibold text-firefox-deep" data-testid="invoice-number">{invoice.invoice_no}</span>
              </div>
              {(invoice.line_items || []).length > 0 ? (
                <div className="space-y-2">
                  {invoice.line_items.map((i, idx) => (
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
              ) : (
                invoice.notes && <p className="text-sm text-firefox-deep/75">{invoice.notes}</p>
              )}
              <div className="mt-4 pt-4 border-t border-firefox-deep/10">
                <div className="flex justify-between items-baseline">
                  <span className="font-display font-bold text-lg text-firefox-deep">Amount due</span>
                  <span className="font-display font-black text-3xl text-firefox-orange" data-testid="invoice-amount">${Number(invoice.amount).toFixed(2)} <span className="text-sm text-firefox-deep/60 font-normal">{invoice.currency || "CAD"}</span></span>
                </div>
              </div>
            </div>

            {!isPaid && (
              <div className="mt-8 text-center">
                <button
                  data-testid="pay-now-btn"
                  onClick={startPayment}
                  disabled={paying}
                  className="btn-primary px-8 py-4 rounded-md font-bold text-lg inline-flex items-center gap-2 disabled:opacity-40"
                >
                  {paying ? <><Loader2 className="animate-spin" size={18} /> Redirecting…</> : <><CreditCard size={18} /> Pay ${Number(invoice.amount).toFixed(2)} now</>}
                </button>
                <p className="text-xs text-firefox-deep/55 mt-3">Secure checkout via Stripe · Credit card · Apple Pay · Google Pay</p>
                {invoice.etransfer_email && (
                  <p className="text-xs text-firefox-deep/55 mt-1" data-testid="etransfer-note">Prefer Interac e-Transfer? Send to <a href={`mailto:${invoice.etransfer_email}`} className="font-bold text-firefox-blue">{invoice.etransfer_email}</a></p>
                )}
              </div>
            )}

            <div className="mt-8 pt-6 border-t border-firefox-deep/10 flex flex-col sm:flex-row gap-3 justify-center items-center">
              <a href={BIZ.phoneHref} className="btn-secondary px-5 py-2.5 rounded-md font-bold inline-flex items-center gap-2"><Phone size={16} /> Call {BIZ.phone}</a>
              <Link to="/" className="text-sm font-semibold text-firefox-deep/65 hover:text-firefox-orange">Back to website</Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
