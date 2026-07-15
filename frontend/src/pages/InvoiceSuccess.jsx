import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, Link, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { Check, Loader2, AlertCircle, Phone } from "lucide-react";
import { BIZ } from "@/constants/business";
import BrandMark from "@/components/BrandMark";

const MAX_POLLS = 12;   // 12 × 2.5s = 30s
const POLL_MS = 2500;

export default function InvoiceSuccess() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const token = params.get("token");
  const sessionId = params.get("session_id");
  const provider = params.get("provider") || (sessionId ? "stripe" : "");
  const nav = useNavigate();

  const [state, setState] = useState({ phase: "polling", payment_status: "pending", invoice_status: "unpaid" });
  const tries = useRef(0);

  const poll = useCallback(async () => {
    if (!token || (!sessionId && provider !== "square")) {
      setState({ phase: "error", message: "Missing payment session." });
      return;
    }
    try {
      const { data } = await api.get(`/public/invoice/${id}/payment/status`, {
        params: provider === "square" ? { token, provider: "square" } : { token, session_id: sessionId },
      });
      if (data.payment_status === "paid" || data.invoice_status === "paid") {
        setState({ phase: "paid", ...data });
        return;
      }
      if (data.status === "expired") {
        setState({ phase: "expired", ...data });
        return;
      }
      tries.current += 1;
      if (tries.current >= MAX_POLLS) {
        setState({ phase: "timeout", ...data });
        return;
      }
      setTimeout(poll, POLL_MS);
    } catch (e) {
      setState({ phase: "error", message: e.response?.data?.detail || "Could not check status." });
    }
  }, [id, token, sessionId, provider]);

  useEffect(() => { poll(); }, [poll]);

  return (
    <div className="min-h-screen bg-background">
      <header className="glass-nav">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <BrandMark size={44} />
            <div className="leading-tight">
              <div className="font-display font-extrabold text-lg text-firefox-deep">{BIZ.name}</div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-firefox-blue font-semibold">Payment</div>
            </div>
          </Link>
          <a href={BIZ.phoneHref} className="hidden sm:inline-flex items-center gap-2 text-sm font-bold text-firefox-deep">
            <Phone size={16} className="text-firefox-orange" /> {BIZ.phone}
          </a>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-12">
        <section className="rounded-2xl border border-firefox-deep/10 bg-white p-10 text-center" data-testid="invoice-success-state">
          {state.phase === "polling" && (
            <>
              <Loader2 className="animate-spin mx-auto text-firefox-orange" size={42} />
              <h1 className="font-display font-black text-3xl text-firefox-deep mt-5">Confirming your payment…</h1>
              <p className="text-firefox-deep/65 mt-2">This usually takes a few seconds.</p>
            </>
          )}
          {state.phase === "paid" && (
            <>
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto"><Check size={28} /></div>
              <h1 className="font-display font-black text-3xl text-firefox-deep mt-5" data-testid="paid-headline">Payment received — thank you!</h1>
              <p className="text-firefox-deep/65 mt-2">A confirmation has been sent. We&apos;ll be in touch about scheduling.</p>
              <button onClick={() => nav(`/invoice/${id}?token=${encodeURIComponent(token)}`)} className="btn-secondary mt-6 px-5 py-2.5 rounded-md font-bold">View invoice</button>
            </>
          )}
          {state.phase === "timeout" && (
            <>
              <AlertCircle className="mx-auto text-firefox-orange" size={42} />
              <h1 className="font-display font-black text-2xl text-firefox-deep mt-5">Still processing…</h1>
              <p className="text-firefox-deep/65 mt-2">Your payment is taking longer than expected. You&apos;ll get a confirmation email once it&apos;s settled.</p>
            </>
          )}
          {state.phase === "expired" && (
            <>
              <AlertCircle className="mx-auto text-destructive" size={42} />
              <h1 className="font-display font-black text-2xl text-firefox-deep mt-5">Checkout expired</h1>
              <p className="text-firefox-deep/65 mt-2">Please restart the payment from your invoice.</p>
              <button onClick={() => nav(`/invoice/${id}?token=${encodeURIComponent(token)}`)} className="btn-primary mt-6 px-5 py-2.5 rounded-md font-bold">Back to invoice</button>
            </>
          )}
          {state.phase === "error" && (
            <>
              <AlertCircle className="mx-auto text-destructive" size={42} />
              <h1 className="font-display font-black text-2xl text-firefox-deep mt-5">Something went wrong</h1>
              <p className="text-firefox-deep/65 mt-2">{state.message || "Please try again or call us."}</p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
