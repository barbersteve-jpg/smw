import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Trash2, Pencil } from "lucide-react";
import { DASH } from "@/constants/testIds";
import { toast } from "sonner";

const EMPTY = { name: "", email: "", phone: "", address: "", notes: "" };

export default function Customers() {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);

  const load = () => api.get("/customers").then((r) => setItems(r.data));
  useEffect(() => { load(); }, []);

  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    try {
      if (editing) await api.put(`/customers/${editing.id}`, form);
      else await api.post("/customers", form);
      toast.success(editing ? "Customer updated" : "Customer added");
      setOpen(false); setEditing(null); setForm(EMPTY); load();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail));
    }
  };

  const startEdit = (c) => {
    setEditing(c);
    setForm({ name: c.name, email: c.email || "", phone: c.phone || "", address: c.address || "", notes: c.notes || "" });
    setOpen(true);
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this customer?")) return;
    await api.delete(`/customers/${id}`);
    toast.success("Customer deleted");
    load();
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <span className="label-eyebrow text-firefox-orange">Customers</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Your customer book</h1>
        </div>
        <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditing(null); setForm(EMPTY); } }}>
          <DialogTrigger asChild>
            <button data-testid={DASH.newCustomerBtn} className="btn-primary px-4 py-2.5 rounded-md text-sm inline-flex items-center gap-2">
              <Plus size={16} /> New customer
            </button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{editing ? "Edit customer" : "New customer"}</DialogTitle></DialogHeader>
            <form onSubmit={save} className="space-y-3">
              <input required placeholder="Name" value={form.name} onChange={upd("name")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input placeholder="Email" value={form.email} onChange={upd("email")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input placeholder="Phone" value={form.phone} onChange={upd("phone")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input placeholder="Address" value={form.address} onChange={upd("address")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <textarea rows={3} placeholder="Notes" value={form.notes} onChange={upd("notes")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <button data-testid={DASH.saveBtn} className="btn-primary w-full py-2.5 rounded-md font-bold">Save</button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-firefox-deep/[0.03] text-firefox-deep/65 text-left">
            <tr>
              <th className="p-4 font-semibold">Name</th>
              <th className="p-4 font-semibold">Email</th>
              <th className="p-4 font-semibold">Phone</th>
              <th className="p-4 font-semibold">Address</th>
              <th className="p-4 font-semibold w-28"></th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-firefox-deep/55">No customers yet. Click &ldquo;New customer&rdquo; to add one.</td></tr>
            ) : items.map((c) => (
              <tr key={c.id} className="border-t border-firefox-deep/10">
                <td className="p-4 font-semibold text-firefox-deep">{c.name}</td>
                <td className="p-4 text-firefox-deep/75">{c.email}</td>
                <td className="p-4 text-firefox-deep/75">{c.phone}</td>
                <td className="p-4 text-firefox-deep/75">{c.address}</td>
                <td className="p-4 flex gap-2">
                  <button data-testid={DASH.editBtn(c.id)} onClick={() => startEdit(c)} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                  <button data-testid={DASH.deleteBtn(c.id)} onClick={() => remove(c.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
