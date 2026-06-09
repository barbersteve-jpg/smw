import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Trash2, Pencil } from "lucide-react";
import { DASH } from "@/constants/testIds";
import { toast } from "sonner";

const EMPTY = { customer_id: "", customer_name: "", job_id: "", amount: 0, status: "unpaid", due_date: "", notes: "" };

export default function Invoices() {
  const [items, setItems] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);

  const load = async () => {
    const [i, c] = await Promise.all([api.get("/invoices"), api.get("/customers")]);
    setItems(i.data); setCustomers(c.data);
  };
  useEffect(() => { load(); }, []);
  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    const payload = { ...form, amount: parseFloat(form.amount) || 0 };
    if (form.customer_id) payload.customer_name = customers.find((x) => x.id === form.customer_id)?.name || "";
    try {
      if (editing) await api.put(`/invoices/${editing.id}`, payload);
      else await api.post("/invoices", payload);
      toast.success(editing ? "Invoice updated" : "Invoice created");
      setOpen(false); setEditing(null); setForm(EMPTY); load();
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail)); }
  };
  const startEdit = (it) => { setEditing(it); setForm({ ...EMPTY, ...it }); setOpen(true); };
  const remove = async (id) => { if (!window.confirm("Delete?")) return; await api.delete(`/invoices/${id}`); toast.success("Deleted"); load(); };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <span className="label-eyebrow text-firefox-orange">Invoices</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Get paid</h1>
        </div>
        <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditing(null); setForm(EMPTY); } }}>
          <DialogTrigger asChild>
            <button data-testid={DASH.newInvoiceBtn} className="btn-primary px-4 py-2.5 rounded-md text-sm inline-flex items-center gap-2"><Plus size={16} /> New invoice</button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{editing ? "Edit invoice" : "New invoice"}</DialogTitle></DialogHeader>
            <form onSubmit={save} className="space-y-3">
              <select required value={form.customer_id} onChange={upd("customer_id")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                <option value="">— Customer —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input type="number" step="0.01" placeholder="Amount ($)" value={form.amount} onChange={upd("amount")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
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

      <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-firefox-deep/[0.03] text-firefox-deep/65 text-left">
            <tr><th className="p-4">Customer</th><th className="p-4">Amount</th><th className="p-4">Due</th><th className="p-4">Status</th><th className="p-4 w-28"></th></tr>
          </thead>
          <tbody>
            {items.length === 0 ? <tr><td colSpan={5} className="p-8 text-center text-firefox-deep/55">No invoices yet.</td></tr> :
              items.map((i) => (
                <tr key={i.id} className="border-t border-firefox-deep/10">
                  <td className="p-4 font-semibold text-firefox-deep">{i.customer_name}</td>
                  <td className="p-4 font-semibold">${(i.amount || 0).toFixed(2)}</td>
                  <td className="p-4 text-firefox-deep/75">{i.due_date || "—"}</td>
                  <td className="p-4">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${i.status === "paid" ? "bg-emerald-500/15 text-emerald-700" : i.status === "overdue" ? "bg-destructive/15 text-destructive" : "bg-firefox-orange/15 text-firefox-orange"}`}>{i.status}</span>
                  </td>
                  <td className="p-4 flex gap-2">
                    <button data-testid={DASH.editBtn(i.id)} onClick={() => startEdit(i)} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                    <button data-testid={DASH.deleteBtn(i.id)} onClick={() => remove(i.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
