import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { useTenant } from "@/context/TenantContext";
import { SubStatusPill } from "@/components/dashboard/MonthlyBillingCard";
import { Copy, XCircle, RefreshCw, CreditCard } from "lucide-react";

export default function ScoopitBilling() {
  const { activeTenantId } = useTenant();
  const [subs, setSubs] = useState(null);

  const load = () => api.get("/scoopit/subscriptions").then((r) => setSubs(r.data)).catch(() => setSubs([]));
  useEffect(() => { load(); }, []);

  const cancel = async (s) => {
    if (!window.confirm(`Cancel ${s.customer_name}'s monthly subscription?`)) return;
    try {
      await api.post(`/scoopit/subscriptions/${s.id}/cancel`);
      toast.success("Subscription canceled");
      load();
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail) || "Cancel failed"); }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto" data-testid="scoopit-billing-page">
      <span className="label-eyebrow text-emerald-600">Scoop It</span>
      <h1 className="font-display font-black text-3xl text-firefox-deep mt-1 inline-flex items-center gap-2">
        <CreditCard className="text-emerald-600" /> Monthly billing
      </h1>
      <p className="text-sm text-firefox-deep/60 mt-1 mb-6">
        Stripe subscriptions charged automatically on the 1st of every month. Create new ones from a customer's profile.
        {activeTenantId !== "scoopit" && <span className="ml-1 font-semibold text-amber-700">Heads-up: these are Scoop It customers (you're viewing the {activeTenantId === "smw" ? "Simcoe Mobile Wash" : activeTenantId} workspace).</span>}
      </p>

      {subs === null ? (
        <div className="text-firefox-deep/60">Loading…</div>
      ) : subs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-firefox-deep/20 p-10 text-center text-firefox-deep/55" data-testid="subs-empty-state">
          No monthly subscriptions yet. Open a Scoop It customer's profile and use the "Monthly auto-billing" card to create one.
        </div>
      ) : (
        <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-x-auto">
          <table className="w-full text-sm" data-testid="subs-table">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-widest text-firefox-deep/50 border-b border-firefox-deep/10">
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Monthly (incl. HST)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last paid</th>
                <th className="px-4 py-3">Next renewal</th>
                <th className="px-4 py-3 text-right"><button onClick={load} className="p-1.5 rounded hover:bg-firefox-deep/5 text-firefox-deep/50" title="Refresh from Stripe" data-testid="subs-refresh"><RefreshCw size={13} /></button></th>
              </tr>
            </thead>
            <tbody>
              {subs.map((s) => (
                <tr key={s.id} className="border-b border-firefox-deep/5 last:border-0" data-testid={`sub-row-${s.id}`}>
                  <td className="px-4 py-3 font-semibold"><Link to={`/dashboard/customers/${s.customer_id}`} className="text-firefox-blue hover:underline">{s.customer_name || "—"}</Link></td>
                  <td className="px-4 py-3">${s.total_monthly?.toFixed(2)} <span className="text-firefox-deep/45 text-xs">(${s.monthly_amount?.toFixed(2)} + HST)</span></td>
                  <td className="px-4 py-3"><SubStatusPill status={s.status} /></td>
                  <td className="px-4 py-3 text-firefox-deep/70">{s.last_paid_at ? `$${s.last_paid_amount?.toFixed(2)} · ${new Date(s.last_paid_at).toLocaleDateString()}` : "—"}</td>
                  <td className="px-4 py-3 text-firefox-deep/70">{s.current_period_end ? new Date(s.current_period_end * 1000).toLocaleDateString() : "—"}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {s.status === "pending_card" && (
                      <button onClick={() => { navigator.clipboard.writeText(s.checkout_url); toast.success("Link copied"); }} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue" title="Copy setup link" data-testid={`sub-copy-${s.id}`}><Copy size={14} /></button>
                    )}
                    {s.status !== "canceled" && (
                      <button onClick={() => cancel(s)} className="p-2 rounded hover:bg-destructive/10 text-destructive" title="Cancel subscription" data-testid={`sub-cancel-${s.id}`}><XCircle size={14} /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
