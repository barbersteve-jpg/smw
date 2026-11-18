import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { DASH } from "@/constants/testIds";
import ZohoIntegrationCard from "@/components/dashboard/ZohoIntegrationCard";
import CompaniesCard from "@/components/dashboard/CompaniesCard";
import ApiAccessCard from "@/components/dashboard/ApiAccessCard";

export default function Settings() {
  const { user } = useAuth();
  const { activeTenantId } = useTenant();
  // Zoho Books is wired to the SMW accounting org only — hide its card on
  // Scoop It so the owner can't accidentally trigger a sync against the wrong books.
  const isSMW = (activeTenantId || "smw") === "smw";
  const [sms, setSms] = useState({ to: "", message: "" });
  const [email, setEmail] = useState({ to: "", subject: "", body: "" });
  const [deposit, setDeposit] = useState({ percent: 25, currency: "CAD", tax_rate: 0.13, hst_number: "", min_quote: 240, loaded: false });
  const [savedHst, setSavedHst] = useState("");

  useEffect(() => {
    api.get("/pricing/config").then((r) => {
      const hst = r.data.hst_number || "";
      setDeposit({
        percent: r.data.default_deposit_percent ?? 25,
        currency: r.data.currency || "CAD",
        tax_rate: r.data.tax_rate ?? 0.13,
        hst_number: hst,
        min_quote: r.data.min_quote ?? 240,
        loaded: true,
      });
      setSavedHst(hst);
    }).catch(() => {});
  }, []);

  const saveDeposit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        default_deposit_percent: parseFloat(deposit.percent) || 25,
        currency: deposit.currency,
        tax_rate: parseFloat(deposit.tax_rate) || 0.13,
        hst_number: (deposit.hst_number || "").trim(),
        min_quote: parseFloat(deposit.min_quote) || 0,
      };
      await api.put("/pricing/config", payload);
      setSavedHst(payload.hst_number);
      toast.success("Payment settings saved");
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not save");
    }
  };

  const sendSms = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post("/notifications/sms", sms);
      if (data.ok) toast.success("SMS sent");
      else toast.info(data.message || "SMS not configured");
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail)); }
  };

  const sendEmail = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post("/notifications/email", email);
      if (data.ok) toast.success("Email sent");
      else toast.info(data.message || "Email not configured");
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail)); }
  };

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <span className="label-eyebrow text-firefox-orange">Settings</span>
      <h1 className="font-display font-black text-3xl text-firefox-deep mt-1 mb-6">Account & notifications</h1>

      <section className="rounded-xl border border-firefox-deep/10 bg-white p-6">
        <h3 className="font-display font-bold text-lg text-firefox-deep">Profile</h3>
        <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
          <div><div className="label-eyebrow text-firefox-deep/55">Name</div><div className="mt-1 font-medium">{user?.name}</div></div>
          <div><div className="label-eyebrow text-firefox-deep/55">Email</div><div className="mt-1 font-medium">{user?.email}</div></div>
          <div><div className="label-eyebrow text-firefox-deep/55">Business</div><div className="mt-1 font-medium">{user?.business_name || "—"}</div></div>
          <div><div className="label-eyebrow text-firefox-deep/55">Plan</div><div className="mt-1 font-medium uppercase">{user?.plan}</div></div>
        </div>
      </section>

      {isSMW && <ZohoIntegrationCard />}
      <ApiAccessCard />
      <CompaniesCard />

      <section className="rounded-xl border border-firefox-deep/10 bg-white p-6 mt-6">
        <h3 className="font-display font-bold text-lg text-firefox-deep">Payments</h3>
        <p className="text-sm text-firefox-deep/65 mt-1">Default deposit percent applied when you click <strong>Request payment &rarr; Deposit (default %)</strong> on an approved quote.</p>
        <form onSubmit={saveDeposit} className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4 items-end">
          <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">
            Default deposit %
            <input
              type="number" min="1" max="100" step="0.5"
              data-testid="deposit-percent-input"
              value={deposit.percent}
              onChange={(e) => setDeposit((s) => ({ ...s, percent: e.target.value }))}
              className="block mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 text-firefox-deep font-mono normal-case tracking-normal"
            />
          </label>
          <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">
            Tax rate (HST)
            <input
              type="number" min="0" max="1" step="0.001"
              value={deposit.tax_rate}
              onChange={(e) => setDeposit((s) => ({ ...s, tax_rate: e.target.value }))}
              className="block mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 text-firefox-deep font-mono normal-case tracking-normal"
            />
          </label>
          <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">
            Currency
            <input
              value={deposit.currency}
              onChange={(e) => setDeposit((s) => ({ ...s, currency: e.target.value.toUpperCase() }))}
              className="block mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 text-firefox-deep font-mono normal-case tracking-normal"
            />
          </label>
          <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55 md:col-span-3">
            GST/HST Number
            {savedHst ? (
              <span
                data-testid="hst-saved-badge"
                className="ml-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 text-[10px] font-bold tracking-wide normal-case"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                On file: <span data-testid="hst-saved-value" className="font-mono">{savedHst}</span>
              </span>
            ) : (
              <span className="ml-2 inline-block px-2 py-0.5 rounded-full bg-firefox-deep/10 text-firefox-deep/55 text-[10px] font-bold tracking-wide normal-case">
                Not set
              </span>
            )}
            {savedHst && deposit.hst_number.trim() !== savedHst && (
              <span className="ml-2 inline-block px-2 py-0.5 rounded-full bg-firefox-orange/15 text-firefox-orange text-[10px] font-bold tracking-wide normal-case">
                Unsaved changes
              </span>
            )}
            <input
              data-testid="hst-number-input"
              value={deposit.hst_number}
              onChange={(e) => setDeposit((s) => ({ ...s, hst_number: e.target.value }))}
              placeholder="e.g. 12345 6789 RT0001"
              className="block mt-2 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 text-firefox-deep font-mono normal-case tracking-normal"
            />
            <span className="block mt-1 text-[11px] font-normal normal-case tracking-normal text-firefox-deep/55">
              Printed on every invoice, estimate and email signature. Leave blank to omit.
            </span>
          </label>
          <button data-testid="payments-save-btn" className="btn-primary md:col-span-3 py-2.5 rounded-md font-bold">Save payment settings</button>
        </form>
      </section>

      <section className="rounded-xl border border-firefox-deep/10 bg-white p-6 mt-6">
        <h3 className="font-display font-bold text-lg text-firefox-deep">Send a test SMS (Twilio)</h3>
        <p className="text-sm text-firefox-deep/65 mt-1">Configured via TWILIO_* env vars. Will queue if not configured.</p>
        <form onSubmit={sendSms} className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
          <input required placeholder="+15551234567" value={sms.to} onChange={(e) => setSms((s) => ({ ...s, to: e.target.value }))} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          <input required placeholder="Message" value={sms.message} onChange={(e) => setSms((s) => ({ ...s, message: e.target.value }))} className="md:col-span-2 px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          <button data-testid="test-sms-btn" className="btn-primary md:col-span-3 py-2.5 rounded-md font-bold">Send SMS</button>
        </form>
      </section>

      <section className="rounded-xl border border-firefox-deep/10 bg-white p-6 mt-6">
        <h3 className="font-display font-bold text-lg text-firefox-deep">Send a test email (Microsoft 365)</h3>
        <p className="text-sm text-firefox-deep/65 mt-1">Configured via MS_TENANT_ID / MS_CLIENT_ID / MS_CLIENT_SECRET / MS_FROM_ADDRESS. Will queue if not configured.</p>
        <form onSubmit={sendEmail} className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
          <input required type="email" placeholder="to@customer.com" value={email.to} onChange={(e) => setEmail((s) => ({ ...s, to: e.target.value }))} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          <input required placeholder="Subject" value={email.subject} onChange={(e) => setEmail((s) => ({ ...s, subject: e.target.value }))} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          <textarea rows={3} required placeholder="Body (HTML supported)" value={email.body} onChange={(e) => setEmail((s) => ({ ...s, body: e.target.value }))} className="md:col-span-2 px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          <button data-testid="test-email-btn" className="btn-primary md:col-span-2 py-2.5 rounded-md font-bold">Send email</button>
        </form>
      </section>
    </div>
  );
}
