import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Trash2, Pencil } from "lucide-react";
import { DASH } from "@/constants/testIds";
import { toast } from "sonner";
import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";

const EMPTY = { customer_id: "", customer_name: "", title: "", line_items: [], total: 0, status: "draft", notes: "" };

export default function Quotes() {
  const [items, setItems] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);

  const load = async () => {
    const [q, c] = await Promise.all([api.get("/quotes"), api.get("/customers")]);
    setItems(q.data); setCustomers(c.data);
  };
  useEffect(() => { load(); }, []);

  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    const payload = { ...form, total: parseFloat(form.total) || 0 };
    if (form.customer_id) payload.customer_name = customers.find((x) => x.id === form.customer_id)?.name || "";
    try {
      if (editing) await api.put(`/quotes/${editing.id}`, payload);
      else await api.post("/quotes", payload);
      toast.success(editing ? "Quote updated" : "Quote created");
      setOpen(false); setEditing(null); setForm(EMPTY); load();
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail)); }
  };

  const startEdit = (q) => { setEditing(q); setForm({ ...EMPTY, ...q }); setOpen(true); };
  const remove = async (id) => { if (!window.confirm("Delete?")) return; await api.delete(`/quotes/${id}`); toast.success("Deleted"); load(); };
  const sel = useBulkSelection(items);

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <span className="label-eyebrow text-firefox-orange">Quotes</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Estimates & quotes</h1>
        </div>
        <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditing(null); setForm(EMPTY); } }}>
          <DialogTrigger asChild>
            <button data-testid={DASH.newQuoteBtn} className="btn-primary px-4 py-2.5 rounded-md text-sm inline-flex items-center gap-2"><Plus size={16} /> New quote</button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{editing ? "Edit quote" : "New quote"}</DialogTitle></DialogHeader>
            <form onSubmit={save} className="space-y-3">
              <input required placeholder="Title (e.g. Driveway + house wash)" value={form.title} onChange={upd("title")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <select required value={form.customer_id} onChange={upd("customer_id")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                <option value="">— Customer —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input type="number" step="0.01" placeholder="Total ($)" value={form.total} onChange={upd("total")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <select value={form.status} onChange={upd("status")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                {["draft","sent","accepted","rejected"].map(s => <option key={s} value={s}>{s}</option>)}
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
        resourcePath="/quotes"
        noun="quote"
        nounPlural="quotes"
        testIdPrefix="quotes-bulk"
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
                  data-testid="quotes-select-all"
                  aria-label="Select all quotes"
                />
              </th>
              <th className="p-4">Title</th><th className="p-4">Customer</th><th className="p-4">Total</th><th className="p-4">Status</th><th className="p-4 w-28"></th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? <tr><td colSpan={6} className="p-8 text-center text-firefox-deep/55">No quotes yet.</td></tr> :
              items.map((q) => {
                const checked = sel.isSelected(q.id);
                return (
                <tr key={q.id} className={`border-t border-firefox-deep/10 ${checked ? "bg-firefox-orange/[0.04]" : ""}`}>
                  <td className="p-4">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => sel.toggle(q.id)}
                      className="accent-firefox-orange cursor-pointer"
                      data-testid={`quotes-select-${q.id}`}
                      aria-label={`Select quote ${q.title}`}
                    />
                  </td>
                  <td className="p-4 font-semibold text-firefox-deep">{q.title}</td>
                  <td className="p-4 text-firefox-deep/75">{q.customer_name}</td>
                  <td className="p-4 font-semibold text-firefox-deep">${(q.total || 0).toFixed(2)}</td>
                  <td className="p-4"><span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-firefox-blue/15 text-firefox-blue">{q.status}</span></td>
                  <td className="p-4 flex gap-2">
                    <button data-testid={DASH.editBtn(q.id)} onClick={() => startEdit(q)} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                    <button data-testid={DASH.deleteBtn(q.id)} onClick={() => remove(q.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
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
