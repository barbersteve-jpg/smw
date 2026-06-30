import { useEffect, useState } from "react";
import { Eye, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

/**
 * Compact "Viewed Nx · 2h ago" badge surfaced on estimate/invoice rows AND in
 * the detail editor. Clicking the badge opens a full timeline of every view
 * event recorded against this document. Privacy: only device/browser is shown
 * (no IPs are stored — see backend record_public_view).
 */
function formatAgo(iso) {
  if (!iso) return "—";
  try {
    const t = new Date(iso);
    const diff = (Date.now() - t.getTime()) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
    return t.toLocaleDateString();
  } catch {
    return "—";
  }
}

function formatStamp(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function ViewActivity({ docType, docId, viewCount, lastViewedAt, firstViewedAt, compact = false }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const count = Number(viewCount || 0);

  useEffect(() => {
    if (!open || rows !== null) return;
    let cancelled = false;
    api
      .get(`/${docType === "invoice" ? "invoices" : "estimates"}/${docId}/views`)
      .then(({ data }) => { if (!cancelled) setRows(Array.isArray(data) ? data : []); })
      .catch(() => { if (!cancelled) setRows([]); });
    return () => { cancelled = true; };
  }, [open, rows, docType, docId]);

  if (count === 0 && !compact) {
    return (
      <span
        className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-firefox-deep/35 whitespace-nowrap"
        data-testid={`viewed-badge-${docId}`}
        title="Customer has not opened this link yet"
      >
        <Eye size={11} /> Not opened
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); setOpen(true); }}
        className={`inline-flex items-center gap-1 whitespace-nowrap ${compact ? "text-[10px]" : "text-[11px]"} font-bold uppercase tracking-wider ${count > 0 ? "text-firefox-blue hover:text-firefox-deep" : "text-firefox-deep/40"} transition-colors`}
        data-testid={`viewed-badge-${docId}`}
        title={count > 0 && lastViewedAt ? `Last viewed ${formatStamp(lastViewedAt)}` : "Not opened yet"}
      >
        <Eye size={compact ? 10 : 12} />
        {count > 0 ? <>Viewed {count}x · {formatAgo(lastViewedAt)}</> : <>Not opened</>}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg" data-testid="view-history-dialog">
          <DialogHeader>
            <DialogTitle className="font-display font-extrabold text-firefox-deep">Customer view history</DialogTitle>
            <DialogDescription>
              {count > 0
                ? <>Opened <strong>{count}</strong> time{count === 1 ? "" : "s"} — first on <strong>{formatStamp(firstViewedAt)}</strong>.</>
                : <>This {docType} link hasn&apos;t been opened by the customer yet.</>}
            </DialogDescription>
          </DialogHeader>

          {rows === null ? (
            <div className="py-10 text-center text-firefox-deep/55"><Loader2 className="inline animate-spin" size={16} /> Loading…</div>
          ) : rows.length === 0 ? (
            <div className="py-8 text-center text-firefox-deep/55 text-sm">No view events recorded yet.</div>
          ) : (
            <ol className="mt-2 max-h-[60vh] overflow-y-auto divide-y divide-firefox-deep/10" data-testid="view-history-list">
              {rows.map((r) => (
                <li key={r.id} className="py-3 flex items-start gap-3" data-testid={`view-event-${r.id}`}>
                  <div className={`mt-1 h-2 w-2 rounded-full ${r.dedup_session ? "bg-firefox-deep/25" : "bg-firefox-orange"}`} />
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-firefox-deep text-sm">{formatStamp(r.viewed_at)}</div>
                    <div className="text-xs text-firefox-deep/60 mt-0.5">{r.device} · {r.browser}{r.dedup_session ? " · refresh" : ""}</div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
