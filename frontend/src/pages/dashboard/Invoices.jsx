import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Plus, Trash2, Pencil, Send, ExternalLink, FileDown, CheckCircle2, XCircle, CircleDashed, RefreshCw, ChevronDown, FileText } from "lucide-react";
import { DASH } from "@/constants/testIds";
import { toast } from "sonner";
import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";
import ViewActivity from "@/components/ViewActivity";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTenant } from "@/context/TenantContext";

const KIND_BADGE = {
  deposit: "bg-firefox-blue/15 text-firefox-blue",
  prepay: "bg-firefox-orange/15 text-firefox-orange",
  standard: "bg-firefox-deep/10 text-firefox-deep/65",
};

/**
 * Tiny inline chip showing whether an invoice was mirrored to Zoho Books.
 *   green ✓  — `zoho_invoice_id` present (last sync succeeded)
 *   red ✗    — a `zoho_sync_error` is stamped (last sync failed)
 *   grey …   — never attempted yet
 * Tooltip surfaces the Zoho invoice id or the error text so ops can debug
 * without opening the sync log.
 */
function ZohoChip({ inv }) {
  const base = "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border";
  if (inv.zoho_invoice_id) {
    return (
      <span
        data-testid={`invoice-zoho-badge-${inv.id}`}
        title={`Synced to Zoho (id ${inv.zoho_invoice_id})${inv.zoho_last_sync_at ? ` — ${new Date(inv.zoho_last_sync_at).toLocaleString()}` : ""}`}
        className={`${base} bg-emerald-500/15 text-emerald-700 border-emerald-200`}
      >
        <CheckCircle2 size={10} /> Zoho ✓
      </span>
    );
  }
  if (inv.zoho_sync_error) {
    return (
      <span
        data-testid={`invoice-zoho-badge-${inv.id}`}
        title={`Zoho sync failed: ${inv.zoho_sync_error}`}
        className={`${base} bg-red-500/15 text-red-700 border-red-200`}
      >
        <XCircle size={10} /> Zoho ✗
      </span>
    );
  }
  return (
    <span
      data-testid={`invoice-zoho-badge-${inv.id}`}
      title="Not synced to Zoho yet"
      className={`${base} bg-slate-100 text-slate-600 border-slate-200`}
    >
      <CircleDashed size={10} /> Zoho …
    </span>
  );
}

export default function Invoices() {
  const [items, setItems] = useState([]);
  const nav = useNavigate();
  const { activeTenantId } = useTenant();
  // Zoho Books is wired to the SMW accounting org only. Scoop It runs on
  // separate books, so we hide every Zoho artifact (chip column, sweep
  // button) while the owner is inside the Scoop It workspace.
  const isSMW = (activeTenantId || "smw") === "smw";

  const load = async () => {
    const { data } = await api.get("/invoices");
    setItems(data);
  };
  useEffect(() => { load(); }, []);

  // Legacy deep-link (?new=1&customer_id=X) → forward to the full-page editor.
  const [searchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    const cid = searchParams.get("customer_id") || "";
    nav(`/dashboard/invoices/new${cid ? `?customer_id=${cid}` : ""}`, { replace: true });
  }, [searchParams, nav]);

  const remove = async (id) => { if (!window.confirm("Delete?")) return; await api.delete(`/invoices/${id}`); toast.success("Deleted"); load(); };

  const sendInvoice = async (inv, attachAccountInfo = false) => {
    try {
      const params = attachAccountInfo ? { attach_account_info: true } : {};
      await api.post(`/invoices/${inv.id}/send`, null, { params });
      toast.success(
        `Sent to ${inv.customer_email || inv.customer_phone || "customer"}` +
          (attachAccountInfo ? " (+ account info PDF)" : "")
      );
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not send");
    }
  };

  const copyPayLink = (inv) => {
    if (!inv.public_token) return toast.info("Open the invoice to generate a link first");
    const url = `${window.location.origin}/invoice/${inv.id}?token=${inv.public_token}`;
    navigator.clipboard?.writeText(url).then(
      () => toast.success("Pay link copied"),
      () => toast.info(url),
    );
  };
  const sel = useBulkSelection(items);

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <span className="label-eyebrow text-firefox-orange">Invoices</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Get paid</h1>
        </div>
        <div className="flex items-center gap-2">
          {isSMW && (
          <button
            onClick={async () => {
              if (!window.confirm("Retry Zoho sync for every invoice currently marked red/failed?\n\nSafe to re-run — Zoho will UPDATE existing invoices instead of creating duplicates.")) return;
              const t = toast.loading("Retrying failed Zoho syncs…");
              try {
                const { data } = await api.post("/zoho/retry-all-failed");
                toast.dismiss(t);
                if (data.attempted === 0) {
                  toast.success("Nothing to retry — no failed invoices.");
                } else if (data.still_failing === 0) {
                  toast.success(`All ${data.succeeded} invoice${data.succeeded === 1 ? "" : "s"} re-synced ✓`);
                } else {
                  toast.warning(`${data.succeeded} fixed, ${data.still_failing} still failing — hover red chips for details`);
                }
                load();
              } catch (e) {
                toast.dismiss(t);
                toast.error(formatApiError(e.response?.data?.detail) || "Retry failed");
              }
            }}
            title="Re-push every red/failed invoice to Zoho (idempotent — won't create duplicates)"
            data-testid="invoices-retry-zoho-btn"
            className="btn-secondary px-3 py-2.5 rounded-md text-sm inline-flex items-center gap-2"
          >
            <RefreshCw size={16} /> Retry failed Zoho
          </button>
          )}
          <button
            onClick={load}
            title="Reload from server (picks up any Zoho sync that finished in the background)"
            data-testid="invoices-refresh-btn"
            className="btn-secondary px-3 py-2.5 rounded-md text-sm inline-flex items-center gap-2"
          >
            <RefreshCw size={16} /> Refresh
          </button>
          <button data-testid={DASH.newInvoiceBtn} onClick={() => nav("/dashboard/invoices/new")} className="btn-primary px-4 py-2.5 rounded-md text-sm inline-flex items-center gap-2"><Plus size={16} /> New invoice</button>
        </div>
      </div>

      <BulkDeleteBar
        count={sel.count}
        onClear={sel.clear}
        selectedIds={sel.selectedIds}
        resourcePath="/invoices"
        noun="invoice"
        nounPlural="invoices"
        testIdPrefix="invoices-bulk"
        onDeleted={() => { sel.clear(); load(); }}
      />
      <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-firefox-deep/[0.03] text-firefox-deep/65 text-left">
            <tr>
              <th className="p-4 w-10">
                <input
                  type="checkbox"
                  checked={sel.allVisibleSelected}
                  ref={(el) => { if (el) el.indeterminate = !sel.allVisibleSelected && sel.someVisibleSelected; }}
                  onChange={sel.toggleAll}
                  className="accent-firefox-orange cursor-pointer"
                  data-testid="invoices-select-all"
                  aria-label="Select all invoices"
                />
              </th>
              <th className="p-4">Invoice</th><th className="p-4">Customer</th><th className="p-4">Amount</th><th className="p-4">Due</th>{isSMW && <th className="p-4">Zoho</th>}<th className="p-4">Status</th><th className="p-4 w-44"></th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? <tr><td colSpan={8} className="p-8 text-center text-firefox-deep/55">No invoices yet.</td></tr> :
              items.map((i) => {
                const checked = sel.isSelected(i.id);
                return (
                <tr key={i.id} className={`border-t border-firefox-deep/10 ${checked ? "bg-firefox-orange/[0.04]" : ""}`}>
                  <td className="p-4">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => sel.toggle(i.id)}
                      className="accent-firefox-orange cursor-pointer"
                      data-testid={`invoices-select-${i.id}`}
                      aria-label={`Select invoice ${i.invoice_no || i.id}`}
                    />
                  </td>
                  <td className="p-4">
                    <div className="font-mono text-xs font-bold text-firefox-deep">{i.invoice_no || "—"}</div>
                    {i.kind && i.kind !== "standard" && (
                      <span className={`mt-1 inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${KIND_BADGE[i.kind] || KIND_BADGE.standard}`}>{i.kind}</span>
                    )}
                  </td>
                  <td className="p-4">
                    {i.customer_id ? (
                      <Link to={`/dashboard/customers/${i.customer_id}`} className="font-semibold text-firefox-deep hover:underline decoration-firefox-orange/60" data-testid={`invoice-customer-link-${i.id}`}>{i.customer_name || "—"}</Link>
                    ) : (
                      <div className="font-semibold text-firefox-deep">{i.customer_name || "—"}</div>
                    )}
                    <div className="text-xs text-firefox-deep/55">{i.customer_email || ""}</div>
                  </td>
                  <td className="p-4 font-semibold">${(i.amount || 0).toFixed(2)} <span className="text-xs text-firefox-deep/55">{i.currency || "CAD"}</span></td>
                  <td className="p-4 text-firefox-deep/75">{i.due_date || "—"}</td>
                  {isSMW && <td className="p-4"><ZohoChip inv={i} /></td>}
                  <td className="p-4">
                    <div className="flex flex-col gap-1">
                      <span className={`self-start px-2 py-0.5 rounded-full text-xs font-semibold ${i.status === "paid" ? "bg-emerald-500/15 text-emerald-700" : i.status === "overdue" ? "bg-destructive/15 text-destructive" : "bg-firefox-orange/15 text-firefox-orange"}`}>{i.status}</span>
                      {i.paid_at && <div className="text-[10px] text-firefox-deep/55">{new Date(i.paid_at).toLocaleDateString()}</div>}
                      <ViewActivity
                        docType="invoice"
                        docId={i.id}
                        viewCount={i.view_count}
                        lastViewedAt={i.last_viewed_at}
                        firstViewedAt={i.first_viewed_at}
                        compact
                      />
                    </div>
                  </td>
                  <td className="p-4 flex gap-1 items-center">
                    {i.status !== "paid" && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            data-testid={`invoice-send-${i.id}`}
                            title={i.sent_at ? "Resend pay link" : "Send pay link"}
                            className="p-2 rounded hover:bg-firefox-orange/10 text-firefox-orange inline-flex items-center gap-0.5"
                          >
                            <Send size={14} /><ChevronDown size={10} />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-64">
                          <DropdownMenuItem
                            onClick={() => sendInvoice(i, false)}
                            data-testid={`invoice-send-plain-${i.id}`}
                          >
                            <Send size={14} className="mr-2" />
                            Send invoice
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => sendInvoice(i, true)}
                            data-testid={`invoice-send-with-account-${i.id}`}
                          >
                            <FileText size={14} className="mr-2" />
                            Send + attach account info PDF
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    <a href={`${process.env.REACT_APP_BACKEND_URL}/api/invoices/${i.id}/pdf`} target="_blank" rel="noreferrer" title="PDF" data-testid={`invoice-pdf-${i.id}`} className="p-2 rounded hover:bg-firefox-orange/10 text-firefox-orange"><FileDown size={14} /></a>
                    {i.public_token && (
                      <button data-testid={`invoice-copy-${i.id}`} onClick={() => copyPayLink(i)} title="Copy public pay link" className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><ExternalLink size={14} /></button>
                    )}
                    <button data-testid={DASH.editBtn(i.id)} onClick={() => nav(`/dashboard/invoices/${i.id}/edit`)} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                    <button data-testid={DASH.deleteBtn(i.id)} onClick={() => remove(i.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                  </td>
                </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
