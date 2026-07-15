import { useCallback, useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { CreditCard, Copy, Mail, MessageSquare, XCircle, Loader2, RefreshCw } from "lucide-react";

const STATUS_PILL = {
  pending_card: { label: "Awaiting card setup", cls: "bg-amber-500/15 text-amber-700" },
  active: { label: "Active — auto-billing", cls: "bg-emerald-500/15 text-emerald-700" },
  past_due: { label: "Payment failed", cls: "bg-red-500/15 text-red-700" },
  canceled: { label: "Canceled", cls: "bg-firefox-deep/10 text-firefox-deep/60" },
};

export function SubStatusPill({ status }) {
  const p = STATUS_PILL[status] || { label: status, cls: "bg-firefox-deep/10 text-firefox-deep/60" };
  return <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide ${p.cls}`} data-testid="sub-status-pill">{p.label}</span>;
}

export default function MonthlyBillingCard({ customerId }) {
  const [sub, setSub] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(() => api.get(`/scoopit/subscriptions/customer/${customerId}`)
    .then((r) => { setSub(r.data.subscription); setLoaded(true); })
    .catch(() => setLoaded(true)), [customerId]);
  useEffect(() => { load(); }, [load]);

  const total = amount ? Math.round(Number(amount) * 1.13 * 100) / 100 : 0;

  const createLink = async () => {
    if (!Number(amount) || Number(amount) <= 0) { toast.error("Enter the monthly amount first."); return; }
    setBusy("create");
    try {
      const { data } = await api.post("/scoopit/subscriptions", {
        customer_id: customerId, monthly_amount: Number(amount), origin_url: window.location.origin,
      });
      setSub(data);
      toast.success("Card setup link created — send it to the customer.");
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail) || "Could not create link"); }
    finally { setBusy(""); }
  };

  const sendLink = async (channel) => {
    setBusy(channel);
    try {
      const { data } = await api.post(`/scoopit/subscriptions/${sub.id}/send-link`, { channel });
      if (data.ok) toast.success(channel === "sms" ? "Link texted to customer" : "Link emailed to customer");
      else toast.error("Send failed — check the customer's contact info / integration settings");
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail) || "Send failed"); }
    finally { setBusy(""); }
  };

  const cancel = async () => {
    if (!window.confirm("Cancel this monthly subscription? Stripe will stop charging the customer immediately.")) return;
    setBusy("cancel");
    try {
      const { data } = await api.post(`/scoopit/subscriptions/${sub.id}/cancel`);
      setSub(data);
      toast.success("Subscription canceled");
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail) || "Cancel failed"); }
    finally { setBusy(""); }
  };

  if (!loaded) return null;
  const active = sub && sub.status !== "canceled";

  return (
    <section className="rounded-2xl border border-emerald-600/20 bg-white p-6" data-testid="monthly-billing-card">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="font-display font-bold text-lg text-firefox-deep inline-flex items-center gap-2">
          <CreditCard size={17} className="text-emerald-600" /> Monthly auto-billing
        </h3>
        <div className="flex items-center gap-2">
          {sub && <SubStatusPill status={sub.status} />}
          {sub && <button onClick={load} className="p-1.5 rounded hover:bg-firefox-deep/5 text-firefox-deep/50" title="Refresh status" data-testid="sub-refresh-btn"><RefreshCw size={13} /></button>}
        </div>
      </div>

      {!active && (
        <div className="mt-4">
          <p className="text-xs text-firefox-deep/60 mb-3">Set the monthly plan amount — the customer saves their card once via Stripe, then gets charged automatically on the 1st of every month.</p>
          <div className="flex items-end gap-3 flex-wrap">
            <label className="block">
              <span className="text-xs font-bold text-firefox-deep/70">Monthly amount (pre-tax) $</span>
              <input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)}
                className="block w-40 px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white" data-testid="sub-amount-input" />
            </label>
            {total > 0 && <div className="text-sm text-firefox-deep/70 pb-2.5">= <strong>${total.toFixed(2)}/month</strong> with 13% HST</div>}
            <button onClick={createLink} disabled={!!busy} className="btn-primary px-4 py-2.5 rounded-md text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50" data-testid="sub-create-btn">
              {busy === "create" ? <Loader2 size={14} className="animate-spin" /> : <CreditCard size={14} />} Create card setup link
            </button>
          </div>
          {sub?.status === "canceled" && <p className="mt-2 text-[11px] text-firefox-deep/50">Previous subscription was canceled {sub.canceled_at ? new Date(sub.canceled_at).toLocaleDateString() : ""} — creating a new link starts a fresh one.</p>}
        </div>
      )}

      {sub && sub.status === "pending_card" && (
        <div className="mt-4 rounded-lg bg-amber-50 border border-amber-200 p-4">
          <div className="text-sm font-bold text-amber-900">${sub.total_monthly?.toFixed(2)}/month (${sub.monthly_amount?.toFixed(2)} + HST) — waiting for the customer to save their card</div>
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <button onClick={() => { navigator.clipboard.writeText(sub.checkout_url); toast.success("Link copied"); }} className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5" data-testid="sub-copy-link"><Copy size={13} /> Copy link</button>
            <button onClick={() => sendLink("email")} disabled={!!busy} className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5" data-testid="sub-email-link">{busy === "email" ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />} Email it</button>
            <button onClick={() => sendLink("sms")} disabled={!!busy} className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5" data-testid="sub-sms-link">{busy === "sms" ? <Loader2 size={13} className="animate-spin" /> : <MessageSquare size={13} />} Text it</button>
            <button onClick={cancel} disabled={!!busy} className="px-3 py-2 rounded-md text-xs font-bold text-destructive hover:bg-destructive/10 inline-flex items-center gap-1.5" data-testid="sub-cancel-btn"><XCircle size={13} /> Cancel</button>
          </div>
        </div>
      )}

      {sub && (sub.status === "active" || sub.status === "past_due") && (
        <div className="mt-4 flex items-center justify-between flex-wrap gap-3">
          <div className="text-sm text-firefox-deep/80">
            <div><strong>${sub.total_monthly?.toFixed(2)}/month</strong> (${sub.monthly_amount?.toFixed(2)} + 13% HST) · charged on the 1st</div>
            {sub.last_paid_at && <div className="text-xs text-firefox-deep/55 mt-0.5">Last payment: ${sub.last_paid_amount?.toFixed(2)} on {new Date(sub.last_paid_at).toLocaleDateString()}</div>}
            {sub.current_period_end && <div className="text-xs text-firefox-deep/55">Next renewal: {new Date(sub.current_period_end * 1000).toLocaleDateString()}</div>}
          </div>
          <button onClick={cancel} disabled={!!busy} className="px-3 py-2 rounded-md text-xs font-bold text-destructive hover:bg-destructive/10 inline-flex items-center gap-1.5" data-testid="sub-cancel-btn"><XCircle size={13} /> Cancel subscription</button>
        </div>
      )}
    </section>
  );
}
