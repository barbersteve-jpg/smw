import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useSearchParams } from "react-router-dom";
import { DASH } from "@/constants/testIds";
import { toast } from "sonner";
import { Check } from "lucide-react";

export default function Billing() {
  const { user, refresh } = useAuth();
  const [plans, setPlans] = useState([]);
  const [params, setParams] = useSearchParams();
  const [polling, setPolling] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => { api.get("/pricing/plans").then((r) => setPlans(r.data)); }, []);

  useEffect(() => {
    const sid = params.get("session_id");
    if (!sid) return;
    let attempts = 0;
    setPolling(true);
    setStatusMsg("Verifying payment...");
    const tick = async () => {
      try {
        const { data } = await api.get(`/payments/status/${sid}`);
        if (data.payment_status === "paid") {
          setStatusMsg("Payment successful! Plan updated.");
          toast.success("Plan upgraded!");
          await refresh();
          setPolling(false);
          params.delete("session_id"); setParams(params, { replace: true });
          return;
        }
        if (data.status === "expired") { setStatusMsg("Payment expired."); setPolling(false); return; }
        attempts++;
        if (attempts >= 8) { setStatusMsg("Still processing. Refresh in a minute."); setPolling(false); return; }
        setTimeout(tick, 2000);
      } catch (e) {
        setStatusMsg(formatApiError(e.response?.data?.detail) || "Could not verify payment.");
        setPolling(false);
      }
    };
    tick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const upgrade = async (plan_id) => {
    try {
      const { data } = await api.post("/payments/checkout", { plan_id, origin_url: window.location.origin });
      window.location.href = data.url;
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not start checkout.");
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <span className="label-eyebrow text-firefox-orange">Billing</span>
      <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Subscription</h1>

      <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-firefox-blue/10 text-firefox-blue px-3 py-1 text-sm font-semibold">
        Current plan: {user?.plan?.toUpperCase() || "CORE"}
      </div>
      {statusMsg && <div className="mt-3 text-sm text-firefox-deep/75">{statusMsg}{polling && "..."}</div>}

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {plans.map((p) => {
          const active = user?.plan === p.id;
          return (
            <div key={p.id} className={`rounded-2xl border p-7 flex flex-col ${active ? "border-firefox-orange bg-firefox-deep text-white" : "border-firefox-deep/10 bg-white"}`}>
              <h3 className={`font-display font-black text-2xl ${active ? "text-white" : "text-firefox-deep"}`}>{p.name}</h3>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="font-display font-black text-4xl">${p.price}</span>
                <span className={active ? "text-white/60" : "text-firefox-deep/60"}>/mo</span>
              </div>
              <ul className={`mt-5 space-y-2 text-sm flex-1 ${active ? "text-white/80" : "text-firefox-deep/80"}`}>
                <li className="flex gap-2"><Check size={14} className="text-firefox-orange mt-0.5" />All BlueCollar IQ features</li>
                <li className="flex gap-2"><Check size={14} className="text-firefox-orange mt-0.5" />SMS & email automations</li>
                <li className="flex gap-2"><Check size={14} className="text-firefox-orange mt-0.5" />Stripe payments</li>
              </ul>
              <button
                data-testid={DASH.upgradeBtn(p.id)}
                onClick={() => upgrade(p.id)}
                disabled={active}
                className={`mt-6 w-full py-2.5 rounded-md font-bold text-sm ${active ? "bg-white/10 text-white/60 cursor-not-allowed" : "btn-primary"}`}
              >
                {active ? "Current plan" : `Upgrade to ${p.name}`}
              </button>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-firefox-deep/55 mt-4">Payments are processed by Stripe in test mode. Use card 4242 4242 4242 4242, any future date, any CVC.</p>
    </div>
  );
}
