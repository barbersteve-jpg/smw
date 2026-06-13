import { useState } from "react";
import { Trash2, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { api, formatApiError } from "@/lib/api";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Floating action bar that appears when ≥1 row is selected.
 *
 * Props:
 *   count            – number of selected ids
 *   onClear          – clear selection
 *   onDeleted        – called after a successful bulk delete (reload list, clear, etc.)
 *   selectedIds      – array of ids to delete
 *   resourcePath     – api path prefix, e.g. "/customers" → DELETE /customers/{id}
 *   noun             – e.g. "customer" / "invoice" — used in the confirm dialog
 *   nounPlural       – e.g. "customers" / "invoices"
 *   testIdPrefix     – test id namespace (defaults to "bulk")
 */
export default function BulkDeleteBar({
  count,
  onClear,
  onDeleted,
  selectedIds,
  resourcePath,
  noun = "item",
  nounPlural,
  testIdPrefix = "bulk",
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const plural = nounPlural || `${noun}s`;

  if (count <= 0) return null;

  const doDelete = async () => {
    setBusy(true);
    let ok = 0;
    const failures = [];
    for (const id of selectedIds) {
      try {
        await api.delete(`${resourcePath}/${id}`);
        ok += 1;
      } catch (err) {
        failures.push({ id, msg: formatApiError(err.response?.data?.detail) || "Failed" });
      }
    }
    setBusy(false);
    setOpen(false);
    if (ok > 0) toast.success(`Deleted ${ok} ${ok === 1 ? noun : plural}`);
    if (failures.length > 0) toast.error(`${failures.length} could not be deleted${failures[0]?.msg ? ` — ${failures[0].msg}` : ""}`);
    onDeleted?.({ ok, failures });
  };

  return (
    <>
      <div
        className="sticky top-2 z-40 mb-3 flex items-center justify-between gap-3 rounded-xl border border-firefox-orange/40 bg-white shadow-md px-4 py-2.5"
        data-testid={`${testIdPrefix}-action-bar`}
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-firefox-orange text-white text-xs font-bold">{count}</span>
          <span className="text-sm font-semibold text-firefox-deep">
            {count === 1 ? `1 ${noun}` : `${count} ${plural}`} selected
          </span>
          <button
            type="button"
            onClick={onClear}
            data-testid={`${testIdPrefix}-clear-btn`}
            className="text-xs font-semibold text-firefox-deep/55 hover:text-firefox-deep inline-flex items-center gap-1"
          >
            <X size={12} /> Clear
          </button>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid={`${testIdPrefix}-delete-btn`}
          className="bg-destructive hover:bg-destructive/90 text-white px-3 py-1.5 rounded-md text-sm font-bold inline-flex items-center gap-1.5"
        >
          <Trash2 size={14} /> Delete selected
        </button>
      </div>

      <AlertDialog open={open} onOpenChange={(v) => !busy && setOpen(v)}>
        <AlertDialogContent data-testid={`${testIdPrefix}-confirm-dialog`}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {count === 1 ? `this ${noun}` : `${count} ${plural}`}?</AlertDialogTitle>
            <AlertDialogDescription>
              This action permanently removes {count === 1 ? `the selected ${noun}` : `the ${count} selected ${plural}`}. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy} data-testid={`${testIdPrefix}-confirm-cancel`}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); doDelete(); }}
              disabled={busy}
              data-testid={`${testIdPrefix}-confirm-delete`}
              className="bg-destructive hover:bg-destructive/90 text-white inline-flex items-center gap-1.5"
            >
              {busy ? <><Loader2 size={14} className="animate-spin" /> Deleting…</> : <><Trash2 size={14} /> Delete {count === 1 ? noun : plural}</>}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
