import { useState } from "react";
import { toast } from "sonner";
import { X, FileText, Send, Loader2, Filter } from "lucide-react";
import { api, API, formatApiError } from "@/lib/api";

/** Year-to-date default: Jan 1 of the current year → today. */
function defaultRange() {
  const now = new Date();
  const y = now.getFullYear();
  const start = `${y}-01-01`;
  const end = now.toISOString().slice(0, 10);
  return { start, end };
}

function ymdOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

const PRESETS = [
  { key: "ytd", label: "Year to date", get: () => defaultRange() },
  { key: "90d", label: "Last 90 days", get: () => ({ start: ymdOffset(90), end: new Date().toISOString().slice(0, 10) }) },
  { key: "365d", label: "Last 12 months", get: () => ({ start: ymdOffset(365), end: new Date().toISOString().slice(0, 10) }) },
  { key: "all", label: "All time", get: () => ({ start: "", end: "" }) },
];

export default function EmailStatementModal({ open, onClose, customerId, defaultEmail = "" }) {
  const init = defaultRange();
  const [start, setStart] = useState(init.start);
  const [end, setEnd] = useState(init.end);
  const [outstandingOnly, setOutstandingOnly] = useState(false);
  const [toOverride, setToOverride] = useState("");
  const [sending, setSending] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  if (!open) return null;

  const applyPreset = (p) => {
    const r = p.get();
    setStart(r.start);
    setEnd(r.end);
  };

  const previewPdf = async () => {
    setPreviewing(true);
    try {
      // Fetch as blob so we can open the branded PDF in a new tab without exposing the auth token.
      const params = new URLSearchParams();
      if (start) params.set("start", start);
      if (end) params.set("end", end);
      if (outstandingOnly) params.set("outstanding_only", "true");
      const res = await api.get(`/customers/${customerId}/statement/pdf?${params.toString()}`, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
      window.open(url, "_blank", "noopener,noreferrer");
      // Give the browser a moment to open before revoking.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not open preview");
    } finally {
      setPreviewing(false);
    }
  };

  const sendStatement = async () => {
    setSending(true);
    try {
      const res = await api.post(`/customers/${customerId}/statement/send`, {
        start: start || null,
        end: end || null,
        outstanding_only: outstandingOnly,
        to: toOverride.trim() || null,
      });
      const inv = res.data?.invoice_count ?? 0;
      const bal = Number(res.data?.balance || 0);
      toast.success(
        `Statement queued to ${res.data?.to} — ${inv} invoice${inv === 1 ? "" : "s"}` +
        (bal > 0 ? ` · Balance $${bal.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "")
      );
      onClose?.();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Send failed");
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-firefox-deep/60 backdrop-blur-sm flex items-center justify-center p-4"
      data-testid="statement-modal-overlay"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-firefox-deep/10 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        data-testid="statement-modal"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-firefox-deep/10 bg-firefox-deep text-white">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-white/70">Email Statement</div>
            <div className="text-lg font-extrabold font-display">Send account statement</div>
          </div>
          <button onClick={onClose} data-testid="statement-modal-close" className="p-1.5 rounded-md hover:bg-white/10">
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Presets */}
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-firefox-deep/60 mb-2">Date range</div>
            <div className="flex flex-wrap gap-2 mb-3">
              {PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => applyPreset(p)}
                  data-testid={`statement-preset-${p.key}`}
                  className="px-3 py-1.5 rounded-full text-xs font-bold border border-firefox-deep/15 bg-firefox-deep/5 hover:bg-firefox-orange/10 hover:border-firefox-orange/40 text-firefox-deep transition"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] font-bold uppercase tracking-wider text-firefox-deep/60">Start</span>
                <input
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  data-testid="statement-start"
                  className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 focus:border-firefox-orange focus:outline-none text-sm"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold uppercase tracking-wider text-firefox-deep/60">End</span>
                <input
                  type="date"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  data-testid="statement-end"
                  className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 focus:border-firefox-orange focus:outline-none text-sm"
                />
              </label>
            </div>
          </div>

          {/* Outstanding-only toggle */}
          <label className="flex items-start gap-3 p-3 rounded-lg border border-firefox-deep/10 bg-firefox-deep/5 cursor-pointer hover:bg-firefox-deep/[0.07]">
            <input
              type="checkbox"
              checked={outstandingOnly}
              onChange={(e) => setOutstandingOnly(e.target.checked)}
              data-testid="statement-outstanding-only"
              className="mt-0.5 h-4 w-4 accent-firefox-orange"
            />
            <span className="flex-1">
              <span className="flex items-center gap-1.5 text-sm font-bold text-firefox-deep">
                <Filter size={13} /> Outstanding only
              </span>
              <span className="block text-xs text-firefox-deep/65 mt-0.5">
                Skip paid invoices — send just the balance-due summary.
              </span>
            </span>
          </label>

          {/* Recipient override */}
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-wider text-firefox-deep/60">
              Send to <span className="text-firefox-deep/40 normal-case tracking-normal font-normal">(defaults to customer email)</span>
            </span>
            <input
              type="email"
              value={toOverride}
              onChange={(e) => setToOverride(e.target.value)}
              placeholder={defaultEmail || "customer@example.com"}
              data-testid="statement-to-override"
              className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 focus:border-firefox-orange focus:outline-none text-sm"
            />
          </label>
        </div>

        <div className="px-6 py-4 border-t border-firefox-deep/10 bg-firefox-deep/[0.02] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={previewPdf}
            disabled={previewing || sending}
            data-testid="statement-preview-btn"
            className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            {previewing ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
            Preview PDF
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              data-testid="statement-cancel"
              className="px-3 py-2 rounded-md text-xs font-bold text-firefox-deep/70 hover:text-firefox-deep"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={sendStatement}
              disabled={sending}
              data-testid="statement-send-btn"
              className="btn-primary px-4 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
              {sending ? "Sending…" : "Send statement"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
