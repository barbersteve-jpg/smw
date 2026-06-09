import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Trash2, Pencil } from "lucide-react";
import { DASH } from "@/constants/testIds";
import { toast } from "sonner";

const EMPTY = { title: "", customer_id: "", customer_name: "", description: "", scheduled_at: "", status: "scheduled", price: 0, address: "" };
const STATUSES = ["scheduled", "in_progress", "completed", "cancelled"];

export default function Jobs() {
  const [items, setItems] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);

  const load = async () => {
    const [j, c] = await Promise.all([api.get("/jobs"), api.get("/customers")]);
    setItems(j.data); setCustomers(c.data);
  };
  useEffect(() => { load(); }, []);

  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    const payload = { ...form, price: parseFloat(form.price) || 0 };
    if (form.customer_id) {
      const c = customers.find((x) => x.id === form.customer_id);
      payload.customer_name = c?.name || "";
    }
    try {
      if (editing) await api.put(`/jobs/${editing.id}`, payload);
      else await api.post("/jobs", payload);
      toast.success(editing ? "Job updated" : "Job created");
      setOpen(false); setEditing(null); setForm(EMPTY); load();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail));
    }
  };

  const startEdit = (j) => {
    setEditing(j);
    setForm({ ...EMPTY, ...j });
    setOpen(true);
  };
  const remove = async (id) => {
    if (!window.confirm("Delete this job?")) return;
    await api.delete(`/jobs/${id}`); toast.success("Job deleted"); load();
  };

  const statusBadge = (s) => {
    const map = { scheduled: "bg-firefox-blue/15 text-firefox-blue", in_progress: "bg-firefox-orange/15 text-firefox-orange", completed: "bg-emerald-500/15 text-emerald-700", cancelled: "bg-firefox-deep/10 text-firefox-deep/55" };
    return <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${map[s] || ""}`}>{s.replace("_", " ")}</span>;
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <span className="label-eyebrow text-firefox-orange">Jobs</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Crew jobs</h1>
        </div>
        <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditing(null); setForm(EMPTY); } }}>
          <DialogTrigger asChild>
            <button data-testid={DASH.newJobBtn} className="btn-primary px-4 py-2.5 rounded-md text-sm inline-flex items-center gap-2"><Plus size={16} /> New job</button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{editing ? "Edit job" : "New job"}</DialogTitle></DialogHeader>
            <form onSubmit={save} className="space-y-3">
              <input required placeholder="Title" value={form.title} onChange={upd("title")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <select required value={form.customer_id} onChange={upd("customer_id")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                <option value="">— Select customer —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input type="datetime-local" value={form.scheduled_at} onChange={upd("scheduled_at")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input placeholder="Address" value={form.address} onChange={upd("address")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input type="number" step="0.01" placeholder="Price ($)" value={form.price} onChange={upd("price")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <select value={form.status} onChange={upd("status")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                {STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
              </select>
              <textarea rows={3} placeholder="Description" value={form.description} onChange={upd("description")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <button data-testid={DASH.saveBtn} className="btn-primary w-full py-2.5 rounded-md font-bold">Save</button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-firefox-deep/[0.03] text-firefox-deep/65 text-left">
            <tr><th className="p-4">Title</th><th className="p-4">Customer</th><th className="p-4">Scheduled</th><th className="p-4">Price</th><th className="p-4">Status</th><th className="p-4 w-28"></th></tr>
          </thead>
          <tbody>
            {items.length === 0 ? <tr><td colSpan={6} className="p-8 text-center text-firefox-deep/55">No jobs yet.</td></tr> :
              items.map((j) => (
                <tr key={j.id} className="border-t border-firefox-deep/10">
                  <td className="p-4 font-semibold text-firefox-deep">{j.title}</td>
                  <td className="p-4 text-firefox-deep/75">{j.customer_name}</td>
                  <td className="p-4 text-firefox-deep/75">{j.scheduled_at?.slice(0,16).replace("T"," ") || "—"}</td>
                  <td className="p-4 font-semibold text-firefox-deep">${(j.price || 0).toFixed(2)}</td>
                  <td className="p-4">{statusBadge(j.status)}</td>
                  <td className="p-4 flex gap-2">
                    <button data-testid={DASH.editBtn(j.id)} onClick={() => startEdit(j)} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                    <button data-testid={DASH.deleteBtn(j.id)} onClick={() => remove(j.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
