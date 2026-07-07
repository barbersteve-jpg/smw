import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Trash2, Pencil, Send, ExternalLink, FileDown } from "lucide-react";
import { DASH } from "@/constants/testIds";
import { toast } from "sonner";
import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";
import ViewActivity from "@/components/ViewActivity";

const EMPTY = { customer_id: "", customer_name: "", customer_email: "", customer_phone: "", job_id: "", amount: 0, status: "unpaid", due_date: "", notes: "" };

const KIND_BADGE = {
  deposit: "bg-firefox-blue/15 text-firefox-blue",
  prepay: "bg-firefox-orange/15 text-firefox-orange",
  standard: "bg-firefox-deep/10 text-firefox-deep/65",
};

export default function Invoices() {
  const [items, setItems] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const nav = useNavigate();
  // Set when the modal was opened from a customer profile (?new=1&customer_id=X):
  // after saving, return to that profile instead of staying on the invoice list.
  const [returnToProfileId, setReturnToProfileId] = useState(null);

  const load = async () => {
    const [i, c] = await Promise.all([api.get("/invoices"), api.get("/customers")]);
    setItems(i.data); setCustomers(c.data);
  };
  useEffect(() => { load(); }, []);

  // Auto-open the "New invoice" modal with a prefilled customer when we
  // arrive from a customer profile via ?new=1&customer_id=X.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    if (customers.length === 0) return;
    if (open) return;
    const cid = searchParams.get("customer_id") || "";
    const c = cid ? customers.find((x) => x.id === cid) : null;
    setEditing(null);
    setReturnToProfileId(cid || null);
    setForm({
      ...EMPTY,
      customer_id: c?.id || "",
      customer_name: c?.name || "",
      customer_email: c?.email || "",
      customer_phone: c?.phone || "",
    });
    setOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    next.delete("customer_id");
    setSearchParams(next, { replace: true });
  }, [customers, searchParams, setSearchParams, open]);
  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    const payload = { ...form, amount: parseFloat(form.amount) || 0 };
    if (form.customer_id) {
      const c = customers.find((x) => x.id === form.customer_id);
      if (c) {
        payload.customer_name = c.name || "";
        payload.customer_email = payload.customer_email || c.email || "";
        payload.customer_phone = payload.customer_phone || c.phone || "";
      }
    }
    try {
      if (editing) await api.put(`/invoices/${editing.id}`, payload);
      else await api.post("/invoices", payload);
      toast.success(editing ? "Invoice updated" : "Invoice created");
      setOpen(false); setEditing(null); setForm(EMPTY);
      if (returnToProfileId) { nav(`/dashboard/customers/${returnToProfileId}`); return; }
      load();
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail)); }
  };
  const startEdit = (it) => { setEditing(it); setForm({ ...EMPTY, ...it }); setOpen(true); };
  const remove = async (id) => { if (!window.confirm("Delete?")) return; await api.delete(`/invoices/${id}`); toast.success("Deleted"); load(); };

  const sendInvoice = async (inv) => {
    try {
      await api.post(`/invoices/${inv.id}/send`);
      toast.success(`Sent to ${inv.customer_email || inv.customer_phone || "customer"}`);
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
        <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditing(null); setForm(EMPTY); setReturnToProfileId(null); } }}>
          <DialogTrigger asChild>
            <button data-testid={DASH.newInvoiceBtn} className="btn-primary px-4 py-2.5 rounded-md text-sm inline-flex items-center gap-2"><Plus size={16} /> New invoice</button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{editing ? "Edit invoice" : "New invoice"}</DialogTitle></DialogHeader>
            <form onSubmit={save} className="space-y-3">
              <select value={form.customer_id} onChange={upd("customer_id")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                <option value="">— Existing customer (optional) —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input placeholder="Customer name" value={form.customer_name} onChange={upd("customer_name")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input type="email" placeholder="customer@email.com" value={form.customer_email} onChange={upd("customer_email")} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                <input placeholder="+17055550100" value={form.customer_phone} onChange={upd("customer_phone")} className="px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              </div>
              <input required type="number" step="0.01" placeholder="Amount ($)" value={form.amount} onChange={upd("amount")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input type="date" value={form.due_date} onChange={upd("due_date")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <select value={form.status} onChange={upd("status")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                {["unpaid","paid","overdue"].map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <textarea rows={3} placeholder="Notes" value={form.notes} onChange={upd("notes")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <button data-testid={DASH.saveBtn} className="btn-primary w-full py-2.5 rounded-md font-bold">Save</button>
            </form>
          </DialogContent>
        </Dialog>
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
              <th className="p-4">Invoice</th><th className="p-4">Customer</th><th className="p-4">Amount</th><th className="p-4">Due</th><th className="p-4">Status</th><th className="p-4 w-44"></th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? <tr><td colSpan={7} className="p-8 text-center text-firefox-deep/55">No invoices yet.</td></tr> :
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
                    {i.status !== "paid" && (i.customer_email || i.customer_phone) && (
                      <button data-testid={`invoice-send-${i.id}`} onClick={() => sendInvoice(i)} title="Send pay link" className="p-2 rounded hover:bg-firefox-orange/10 text-firefox-orange"><Send size={14} /></button>
                    )}
                    <a href={`${process.env.REACT_APP_BACKEND_URL}/api/invoices/${i.id}/pdf`} target="_blank" rel="noreferrer" title="PDF" data-testid={`invoice-pdf-${i.id}`} className="p-2 rounded hover:bg-firefox-orange/10 text-firefox-orange"><FileDown size={14} /></a>
                    {i.public_token && (
                      <button data-testid={`invoice-copy-${i.id}`} onClick={() => copyPayLink(i)} title="Copy public pay link" className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><ExternalLink size={14} /></button>
                    )}
                    <button data-testid={DASH.editBtn(i.id)} onClick={() => startEdit(i)} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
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
