import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { KeyRound, Copy, RefreshCw, Trash2, Eye, EyeOff, Loader2 } from "lucide-react";

const API_BASE = process.env.REACT_APP_BACKEND_URL;

function KeyRow({ tenant, keyRec, onChanged }) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState("");

  const regenerate = async () => {
    const msg = keyRec
      ? "Regenerate this key? The old key stops working immediately — update any program using it."
      : null;
    if (msg && !window.confirm(msg)) return;
    setBusy("regen");
    try {
      await api.post(`/settings/api-keys/${tenant.id}/regenerate`);
      toast.success(keyRec ? "API key regenerated" : "API key created");
      onChanged();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not generate key");
    } finally { setBusy(""); }
  };

  const revoke = async () => {
    if (!window.confirm("Revoke this key? External programs using it will stop working.")) return;
    setBusy("revoke");
    try {
      await api.delete(`/settings/api-keys/${tenant.id}`);
      toast.success("API key revoked");
      onChanged();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not revoke key");
    } finally { setBusy(""); }
  };

  const copy = () => {
    navigator.clipboard.writeText(keyRec.key);
    toast.success("Key copied to clipboard");
  };

  const masked = keyRec ? `${keyRec.key.slice(0, 12)}••••••••${keyRec.key.slice(-4)}` : "";

  return (
    <div className="rounded-lg border border-firefox-deep/10 bg-firefox-deep/[0.02] p-4" data-testid={`api-key-row-${tenant.id}`}>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="font-bold text-sm text-firefox-deep">{tenant.name || tenant.business_name || tenant.id}</div>
        <div className="flex items-center gap-1.5">
          {keyRec && (
            <>
              <button type="button" onClick={() => setShow((s) => !s)} className="p-2 rounded hover:bg-firefox-deep/5 text-firefox-deep/60" title={show ? "Hide" : "Reveal"} data-testid={`api-key-toggle-${tenant.id}`}>
                {show ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <button type="button" onClick={copy} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue" title="Copy key" data-testid={`api-key-copy-${tenant.id}`}><Copy size={14} /></button>
              <button type="button" onClick={revoke} disabled={!!busy} className="p-2 rounded hover:bg-destructive/10 text-destructive" title="Revoke" data-testid={`api-key-revoke-${tenant.id}`}>
                {busy === "revoke" ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              </button>
            </>
          )}
          <button type="button" onClick={regenerate} disabled={!!busy} className="btn-secondary px-3 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5" data-testid={`api-key-regenerate-${tenant.id}`}>
            {busy === "regen" ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            {keyRec ? "Regenerate" : "Generate key"}
          </button>
        </div>
      </div>
      {keyRec ? (
        <div className="mt-2">
          <code className="block text-xs font-mono bg-white border border-firefox-deep/10 rounded px-2.5 py-2 break-all select-all" data-testid={`api-key-value-${tenant.id}`}>
            {show ? keyRec.key : masked}
          </code>
          <p className="mt-1.5 text-[11px] text-firefox-deep/50">
            {keyRec.last_used_at ? `Last used ${new Date(keyRec.last_used_at).toLocaleString()}` : "Never used yet"}
          </p>
        </div>
      ) : (
        <p className="mt-2 text-xs text-firefox-deep/55">No key yet — generate one to allow external programs to create customers in this workspace.</p>
      )}
    </div>
  );
}

export default function ApiAccessCard() {
  const [tenants, setTenants] = useState([]);
  const [keys, setKeys] = useState([]);

  const load = () => Promise.all([api.get("/tenants"), api.get("/settings/api-keys")])
    .then(([t, k]) => { setTenants(t.data || []); setKeys(k.data || []); })
    .catch(() => {});
  useEffect(() => { load(); }, []);

  const keyFor = (tid) => keys.find((k) => k.tenant_id === tid);

  return (
    <section className="rounded-xl border border-firefox-deep/10 bg-white p-6 mt-6" data-testid="api-access-card">
      <h3 className="font-display font-bold text-lg text-firefox-deep inline-flex items-center gap-2"><KeyRound size={18} className="text-firefox-orange" /> API Access</h3>
      <p className="text-sm text-firefox-deep/65 mt-1">
        Let outside programs (e.g. Nexel Automation) create customers in your account. Each workspace has its own secret key — the key decides which business the customer lands in.
      </p>

      <div className="mt-4 space-y-3">
        {tenants.map((t) => <KeyRow key={t.id} tenant={t} keyRec={keyFor(t.id)} onChanged={load} />)}
      </div>

      <details className="mt-5">
        <summary className="text-sm font-bold text-firefox-blue cursor-pointer select-none" data-testid="api-usage-toggle">How to call it (for your developer)</summary>
        <div className="mt-3 text-xs text-firefox-deep/75 space-y-3">
          <p><strong>Endpoint:</strong> <code className="bg-firefox-deep/5 px-1.5 py-0.5 rounded">POST {API_BASE}/api/external/customers</code></p>
          <p><strong>Headers:</strong> <code className="bg-firefox-deep/5 px-1.5 py-0.5 rounded">X-API-Key: your-key</code> and <code className="bg-firefox-deep/5 px-1.5 py-0.5 rounded">Content-Type: application/json</code></p>
          <pre className="bg-firefox-deep text-white/90 rounded-lg p-4 overflow-x-auto text-[11px] leading-relaxed">{`curl -X POST "${API_BASE}/api/external/customers" \\
  -H "X-API-Key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "first_name": "Jane",
    "last_name": "Doe",
    "email": "jane@example.com",
    "phone": "705-555-0123",
    "kind": "residential",
    "billing_address": {
      "street": "123 Main St",
      "city": "Barrie",
      "province": "ON",
      "postal_code": "L4M 1A1"
    },
    "notes": "Created by Nexel Automation"
  }'`}</pre>
          <ul className="list-disc pl-4 space-y-1">
            <li>Provide at least a <code>name</code>, <code>first_name</code>/<code>last_name</code>, or <code>business_name</code>.</li>
            <li>If a customer with the same email or phone already exists, no duplicate is created — the response returns the existing customer with <code>"created": false</code>.</li>
            <li>Response: <code>{`{"ok": true, "created": true, "customer_id": "…", "customer": {…}}`}</code></li>
            <li>Optional fields: <code>phone_alt</code>, <code>notes</code>, <code>source</code>, <code>service_addresses</code> (array of address objects), <code>additional_contacts</code>.</li>
          </ul>
        </div>
      </details>
    </section>
  );
}
