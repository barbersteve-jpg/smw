import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import { CheckCircle2, Loader2, PawPrint } from "lucide-react";

export default function SubscribeThanks() {
  const [status, setStatus] = useState("pending");
  const tries = useRef(0);

  useEffect(() => {
    const sid = new URLSearchParams(window.location.search).get("session_id");
    if (!sid) { setStatus("unknown"); return; }
    let timer;
    const poll = async () => {
      tries.current += 1;
      try {
        const { data } = await api.get(`/public/subscribe/status/${sid}`);
        if (data.status === "active") { setStatus("active"); return; }
      } catch { /* keep polling */ }
      if (tries.current < 15) timer = setTimeout(poll, 2000);
      else setStatus("slow");
    };
    poll();
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="min-h-screen bg-emerald-50 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl bg-white border border-emerald-900/10 p-10 text-center shadow-sm" data-testid="subscribe-thanks-card">
        <div className="mx-auto w-14 h-14 rounded-full bg-emerald-100 flex items-center justify-center mb-4">
          {status === "active" ? <CheckCircle2 size={30} className="text-emerald-600" /> : status === "pending" ? <Loader2 size={28} className="text-emerald-600 animate-spin" /> : <PawPrint size={28} className="text-emerald-600" />}
        </div>
        {status === "active" && (
          <>
            <h1 className="font-display font-black text-2xl text-emerald-950">You're all set! 🐾</h1>
            <p className="text-sm text-emerald-900/70 mt-2">Your card is saved and your Scoop It monthly billing is active. You'll be charged automatically on the 1st of each month — nothing else to do.</p>
          </>
        )}
        {status === "pending" && (
          <>
            <h1 className="font-display font-black text-2xl text-emerald-950">Confirming your setup…</h1>
            <p className="text-sm text-emerald-900/70 mt-2">One moment while we confirm with Stripe.</p>
          </>
        )}
        {(status === "slow" || status === "unknown") && (
          <>
            <h1 className="font-display font-black text-2xl text-emerald-950">Thanks!</h1>
            <p className="text-sm text-emerald-900/70 mt-2">If you completed the card setup, you're good to go — we'll confirm by email. Questions? Just reply to any Scoop It message.</p>
          </>
        )}
        <Link to="/" className="inline-block mt-6 text-sm font-bold text-emerald-700 hover:text-emerald-800">← Back to Scoop It</Link>
      </div>
    </div>
  );
}
