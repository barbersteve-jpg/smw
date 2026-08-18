import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { BookOpen, CheckCircle2, AlertCircle, Loader2, Plug, Link2Off, RefreshCw, Send, Upload } from "lucide-react";

export default function ZohoIntegrationCard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [backfill, setBackfill] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/zoho/status");
      setStatus(data);
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not load Zoho status");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Poll backfill status while a job is running so the UI stays live.
  const loadBackfill = useCallback(async () => {
    try {
      const { data } = await api.get("/zoho/backfill/status");
      setBackfill(data || null);
      return data;
    } catch { /* silent */ }
    return null;
  }, []);

  useEffect(() => { loadBackfill(); }, [loadBackfill]);

  useEffect(() => {
    if (backfill?.state !== "running") return undefined;
    const t = setInterval(async () => {
      const d = await loadBackfill();
      if (d?.state && d.state !== "running") {
        toast[d.state === "done" ? "success" : "error"](
          d.state === "done"
            ? `Backfill finished — ${d.customers_done || 0} customers, ${d.invoices_done || 0} invoices synced`
            : `Backfill errored — ${d.last_error || "unknown"}`
        );
        load();
      }
    }, 3000);
    return () => clearInterval(t);
  }, [backfill?.state, loadBackfill, load]);

  const startBackfill = async () => {
    if (!window.confirm("Push every existing customer and invoice to Zoho Books? This runs in the background and can take a few minutes for large accounts.")) return;
    setBusy("backfill");
    try {
      const { data } = await api.post("/zoho/backfill");
      toast.success(`Queued ${data.queued} records for sync`);
      loadBackfill();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not start backfill");
    } finally { setBusy(""); }
  };

  const cancelBackfill = async () => {
    if (!window.confirm("Stop the running backfill? Records already pushed to Zoho will stay.")) return;
    try {
      await api.post("/zoho/backfill/cancel");
      toast.success("Cancelling — the job will stop at the next record");
      loadBackfill();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not cancel");
    }
  };

  // Handle OAuth redirect feedback
  useEffect(() => {
    const connected = searchParams.get("zoho_connected");
    const err = searchParams.get("zoho_error");
    if (connected) {
      toast.success("Zoho Books connected!");
      setSearchParams({}, { replace: true });
      load();
    } else if (err) {
      toast.error(`Zoho connect failed: ${err}`);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, load]);

  const connect = async () => {
    setBusy("connect");
    try {
      const { data } = await api.get("/zoho/oauth/start");
      window.location.href = data.auth_url;
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not start Zoho OAuth");
      setBusy("");
    }
  };
  const disconnect = async () => {
    if (!window.confirm("Disconnect Zoho Books? Future records will stop syncing until you reconnect.")) return;
    setBusy("disconnect");
    try {
      await api.post("/zoho/disconnect");
      toast.success("Disconnected from Zoho Books");
      load();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not disconnect");
    } finally { setBusy(""); }
  };
  const testSync = async () => {
    setBusy("test");
    try {
      const { data } = await api.post("/zoho/test-sync");
      if (data?.log?.status === "success") {
        toast.success("Test sync OK — check Zoho Books contacts");
      } else {
        toast.error(`Test sync failed: ${data?.log?.error || "unknown"}`);
      }
      load();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Test sync failed");
    } finally { setBusy(""); }
  };

  const isConnected = !!status?.connected;

  return (
    <section className="rounded-xl border border-firefox-deep/10 bg-white p-6 mt-6" data-testid="zoho-card">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-md bg-firefox-orange/15 text-firefox-orange flex items-center justify-center shrink-0">
            <BookOpen size={20} />
          </div>
          <div>
            <h3 className="font-display font-bold text-lg text-firefox-deep">Zoho Books</h3>
            <p className="text-sm text-firefox-deep/65 mt-0.5">
              Push customers, invoices and payments from this dashboard into your Zoho Books account automatically.
            </p>
          </div>
        </div>
        {loading ? (
          <Loader2 size={16} className="animate-spin text-firefox-deep/55 mt-2" />
        ) : isConnected ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 text-xs font-bold uppercase tracking-wide" data-testid="zoho-connected-badge">
            <CheckCircle2 size={12} /> Connected
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-firefox-deep/10 text-firefox-deep/65 text-xs font-bold uppercase tracking-wide">
            <AlertCircle size={12} /> Not connected
          </span>
        )}
      </div>

      {isConnected && status && (
        <div className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div>
            <div className="label-eyebrow text-firefox-deep/55">Organization</div>
            <div className="mt-1 font-mono text-xs text-firefox-deep">{status.organization_id}</div>
          </div>
          <div>
            <div className="label-eyebrow text-firefox-deep/55">Region</div>
            <div className="mt-1 font-mono text-xs text-firefox-deep uppercase">.{status.region}</div>
          </div>
          <div>
            <div className="label-eyebrow text-firefox-deep/55">Synced last 24h</div>
            <div className="mt-1 font-semibold text-firefox-deep">
              <span className="text-emerald-700">{status.last_24h?.success ?? 0}</span>
              <span className="text-firefox-deep/40"> · </span>
              <span className="text-destructive">{status.last_24h?.failed ?? 0} failed</span>
            </div>
          </div>
          <div>
            <div className="label-eyebrow text-firefox-deep/55">Last attempt</div>
            <div className="mt-1 text-xs text-firefox-deep/75">
              {status.last_sync?.attempted_at?.slice(0, 16).replace("T", " ") || "—"}
            </div>
          </div>
        </div>
      )}

      {isConnected && backfill && backfill.state !== "idle" && (
        <div
          className="mt-4 rounded-lg border border-firefox-deep/10 bg-firefox-cream/40 p-3 text-sm"
          data-testid="zoho-backfill-panel"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="font-bold text-firefox-deep">
              {backfill.state === "running" && "Backfill in progress…"}
              {backfill.state === "done" && "Backfill complete"}
              {backfill.state === "error" && "Backfill errored"}
            </div>
            <div className="text-xs text-firefox-deep/60">
              {backfill.finished_at
                ? new Date(backfill.finished_at).toLocaleString()
                : backfill.started_at && new Date(backfill.started_at).toLocaleString()}
            </div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-firefox-deep/55 uppercase tracking-wide font-bold">Customers</div>
              <div className="mt-0.5 text-firefox-deep">
                <span className="font-mono font-bold">{backfill.customers_done || 0}</span>
                <span className="text-firefox-deep/45"> / {backfill.customers_total || 0}</span>
                {(backfill.customers_failed || 0) > 0 && (
                  <span className="text-destructive ml-2">· {backfill.customers_failed} failed</span>
                )}
              </div>
            </div>
            <div>
              <div className="text-firefox-deep/55 uppercase tracking-wide font-bold">Invoices</div>
              <div className="mt-0.5 text-firefox-deep">
                <span className="font-mono font-bold">{backfill.invoices_done || 0}</span>
                <span className="text-firefox-deep/45"> / {backfill.invoices_total || 0}</span>
                {(backfill.invoices_failed || 0) > 0 && (
                  <span className="text-destructive ml-2">· {backfill.invoices_failed} failed</span>
                )}
              </div>
            </div>
          </div>
          {backfill.last_error && (
            <div className="mt-2 text-xs text-destructive font-mono break-all">
              Last error: {backfill.last_error}
            </div>
          )}
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        {isConnected ? (
          <>
            <button
              onClick={testSync} disabled={!!busy}
              data-testid="zoho-test-sync-btn"
              className="btn-secondary px-4 py-2 rounded-md font-bold text-sm inline-flex items-center gap-2"
            >
              {busy === "test" ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Run test sync
            </button>
            <button
              onClick={startBackfill}
              disabled={!!busy || backfill?.state === "running" || backfill?.state === "cancelling"}
              data-testid="zoho-backfill-btn"
              className="btn-primary px-4 py-2 rounded-md font-bold text-sm inline-flex items-center gap-2"
            >
              {(busy === "backfill" || backfill?.state === "running" || backfill?.state === "cancelling")
                ? <Loader2 size={14} className="animate-spin" />
                : <Upload size={14} />}
              {backfill?.state === "running" ? "Backfill running…"
                : backfill?.state === "cancelling" ? "Cancelling…"
                : "Sync all now"}
            </button>
            {(backfill?.state === "running" || backfill?.state === "cancelling") && (
              <button
                onClick={cancelBackfill}
                data-testid="zoho-backfill-cancel-btn"
                className="px-4 py-2 rounded-md font-bold text-sm inline-flex items-center gap-2 bg-destructive/10 text-destructive hover:bg-destructive/15 transition"
              >
                Cancel backfill
              </button>
            )}
            <button
              onClick={load} disabled={loading}
              className="btn-secondary px-4 py-2 rounded-md font-bold text-sm inline-flex items-center gap-2"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
            <button
              onClick={disconnect} disabled={!!busy}
              data-testid="zoho-disconnect-btn"
              className="px-4 py-2 rounded-md font-bold text-sm inline-flex items-center gap-2 bg-destructive/10 text-destructive hover:bg-destructive/15 transition"
            >
              {busy === "disconnect" ? <Loader2 size={14} className="animate-spin" /> : <Link2Off size={14} />} Disconnect
            </button>
          </>
        ) : (
          <button
            onClick={connect} disabled={!!busy}
            data-testid="zoho-connect-btn"
            className="btn-primary px-5 py-2.5 rounded-md font-bold text-sm inline-flex items-center gap-2"
          >
            {busy === "connect" ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />}
            Connect Zoho Books
          </button>
        )}
      </div>

      {!isConnected && (
        <p className="mt-3 text-xs text-firefox-deep/55">
          You&apos;ll be redirected to Zoho to grant access. We only request contact, invoice and payment permissions.
        </p>
      )}
    </section>
  );
}
