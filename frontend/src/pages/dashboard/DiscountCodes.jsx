import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Plus, Trash2, Pencil, BadgePercent, Copy, Calendar, Users } from "lucide-react";

const EMPTY = {
  code: "",
  description: "",
  discount_type: "percent",
  discount_value: 10,
  expiry_date: "",
  max_uses: "",
  active: true,
};

const isExpired = (iso) => {
  if (!iso) return false;
  try { return new Date(iso + "T23:59:59") < new Date(); } catch { return false; }
};

function copyFailedWarn(err) {
  console.warn("Clipboard copy failed", err);
}

export default function DiscountCodes() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/discount-codes");
      setItems(data || []);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const openNew = () => { setEditing(null); setForm({ ...EMPTY, code: suggestCode() }); };
  const openEdit = (c) => {
    setEditing(c);
    setForm({
      code: c.code,
      description: c.description || "",
      discount_type: c.discount_type,
      discount_value: c.discount_value,
      expiry_date: c.expiry_date || "",
      max_uses: c.max_uses ?? "",
      active: c.active !== false,
    });
  };
  const cancel = () => { setEditing(null); setForm(EMPTY); };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        discount_value: Number(form.discount_value) || 0,
        max_uses: form.max_uses === "" || form.max_uses === null ? null : Number(form.max_uses),
        expiry_date: form.expiry_date || null,
      };
      if (editing) await api.put(`/discount-codes/${editing.id}`, payload);
      else await api.post("/discount-codes", payload);
      toast.success(editing ? "Code updated" : "Code created");
      cancel();
      load();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Save failed");
    } finally { setSaving(false); }
  };

  const remove = async (c) => {
    if (!window.confirm(`Delete promo code "${c.code}"?`)) return;
    try {
      await api.delete(`/discount-codes/${c.id}`);
      toast.success("Deleted");
      load();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Delete failed");
    }
  };

  const copy = async (c) => {
    try { await navigator.clipboard.writeText(c.code); toast.success(`Copied ${c.code}`); } catch (err) { copyFailedWarn(err); }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto" data-testid="discount-codes-page">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
        <div>
          <span className="label-eyebrow text-firefox-orange">Marketing</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Discount codes</h1>
          <p className="text-sm text-firefox-deep/60 mt-1">
            Create promo codes you can apply to estimates — the discount flows through to the invoice automatically.
          </p>
        </div>
        <button onClick={openNew} data-testid="discount-code-new" className="btn-primary px-4 py-2.5 rounded-md text-sm font-bold inline-flex items-center gap-2">
          <Plus size={16} /> New code
        </button>
      </div>

      {/* Editor */}
      {(editing || form.code) && (
        <form onSubmit={save} className="rounded-xl bg-white border border-slate-200 p-5 mb-6 grid grid-cols-1 md:grid-cols-3 gap-4" data-testid="discount-code-form">
          <label className="block">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Code *</div>
            <input required maxLength={32} value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/\s+/g, "") })}
              data-testid="discount-code-code" placeholder="SPRING10"
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm font-mono font-bold text-firefox-deep focus:outline-none focus:border-firefox-orange" />
          </label>
          <label className="block md:col-span-2">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Description (internal note)</div>
            <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
              data-testid="discount-code-description" placeholder="Spring 2026 mailer"
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-firefox-deep focus:outline-none focus:border-firefox-orange" />
          </label>

          <label className="block">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Type *</div>
            <select value={form.discount_type} onChange={(e) => setForm({ ...form, discount_type: e.target.value })}
              data-testid="discount-code-type"
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm font-semibold bg-white text-firefox-deep focus:outline-none focus:border-firefox-orange">
              <option value="percent">Percent (%)</option>
              <option value="amount">Fixed amount ($)</option>
            </select>
          </label>
          <label className="block">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">
              Value * <span className="text-slate-400 font-normal normal-case">({form.discount_type === "percent" ? "0-100" : "in CAD"})</span>
            </div>
            <input required type="number" min="0" max={form.discount_type === "percent" ? 100 : 100000} step="0.01"
              value={form.discount_value} onChange={(e) => setForm({ ...form, discount_value: e.target.value })}
              data-testid="discount-code-value"
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm font-mono font-bold text-firefox-deep focus:outline-none focus:border-firefox-orange" />
          </label>
          <label className="block">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Expiry date <span className="text-slate-400 font-normal normal-case">(optional)</span></div>
            <input type="date" value={form.expiry_date}
              onChange={(e) => setForm({ ...form, expiry_date: e.target.value })}
              data-testid="discount-code-expiry"
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm font-mono text-firefox-deep focus:outline-none focus:border-firefox-orange" />
          </label>

          <label className="block">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Max uses <span className="text-slate-400 font-normal normal-case">(blank = unlimited)</span></div>
            <input type="number" min="1" value={form.max_uses}
              onChange={(e) => setForm({ ...form, max_uses: e.target.value })}
              data-testid="discount-code-max-uses" placeholder="Unlimited"
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm font-mono text-firefox-deep focus:outline-none focus:border-firefox-orange" />
          </label>
          <label className="flex items-center gap-2 self-end pb-2">
            <input type="checkbox" checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
              data-testid="discount-code-active"
              className="accent-firefox-orange" />
            <span className="text-sm font-semibold text-firefox-deep">Active</span>
          </label>
          <div className="flex items-center gap-2 self-end justify-end">
            <button type="button" onClick={cancel} className="px-3 py-2 rounded-md text-sm font-semibold text-firefox-deep/70 hover:text-firefox-deep">Cancel</button>
            <button type="submit" disabled={saving} data-testid="discount-code-save"
              className="btn-primary px-4 py-2 rounded-md text-sm font-bold disabled:opacity-50">
              {saving ? "Saving…" : editing ? "Save changes" : "Create code"}
            </button>
          </div>
        </form>
      )}

      {/* List */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-firefox-deep/60">
            <tr>
              <th className="p-3 font-semibold">Code</th>
              <th className="p-3 font-semibold">Discount</th>
              <th className="p-3 font-semibold">Expiry</th>
              <th className="p-3 font-semibold">Usage</th>
              <th className="p-3 font-semibold">Status</th>
              <th className="p-3 w-40"></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="p-10 text-center text-slate-500">Loading…</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={6} className="p-10 text-center text-slate-500">No codes yet. Click <b>New code</b> to create your first promo.</td></tr>
            ) : items.map((c) => {
              const expired = isExpired(c.expiry_date);
              const maxed = c.max_uses != null && (c.used_count || 0) >= c.max_uses;
              const status = !c.active ? "inactive" : expired ? "expired" : maxed ? "maxed" : "active";
              return (
                <tr key={c.id} className="border-t border-slate-100" data-testid={`discount-code-row-${c.id}`}>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <BadgePercent size={14} className="text-firefox-orange" />
                      <span className="font-mono font-bold text-firefox-deep">{c.code}</span>
                    </div>
                    {c.description && <div className="text-xs text-slate-500 mt-0.5">{c.description}</div>}
                  </td>
                  <td className="p-3 font-mono font-semibold text-firefox-deep">
                    {c.discount_type === "percent" ? `${c.discount_value}%` : `$${Number(c.discount_value).toFixed(2)}`}
                  </td>
                  <td className="p-3 text-firefox-deep/70">
                    {c.expiry_date ? (<span className="inline-flex items-center gap-1"><Calendar size={12} /> {c.expiry_date}</span>) : <span className="text-slate-400">No expiry</span>}
                  </td>
                  <td className="p-3 text-firefox-deep/70 font-mono">
                    <Users size={12} className="inline mr-1" />{c.used_count || 0}{c.max_uses ? ` / ${c.max_uses}` : ""}
                  </td>
                  <td className="p-3">
                    <span className={`text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded ${
                      status === "active" ? "bg-emerald-100 text-emerald-700" :
                      status === "expired" ? "bg-amber-100 text-amber-700" :
                      status === "maxed" ? "bg-amber-100 text-amber-700" :
                      "bg-slate-200 text-slate-600"
                    }`}>{status}</span>
                  </td>
                  <td className="p-3 text-right">
                    <button onClick={() => copy(c)} title="Copy" data-testid={`discount-code-copy-${c.id}`}
                      className="p-1.5 rounded hover:bg-slate-100 text-firefox-deep/60 hover:text-firefox-deep"><Copy size={14} /></button>
                    <button onClick={() => openEdit(c)} title="Edit" data-testid={`discount-code-edit-${c.id}`}
                      className="p-1.5 rounded hover:bg-slate-100 text-firefox-deep/60 hover:text-firefox-deep"><Pencil size={14} /></button>
                    <button onClick={() => remove(c)} title="Delete" data-testid={`discount-code-delete-${c.id}`}
                      className="p-1.5 rounded hover:bg-red-50 text-red-500 hover:text-red-700"><Trash2 size={14} /></button>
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

function suggestCode() {
  const words = ["SPRING", "FALL", "WINTER", "SUMMER", "SAVE", "WELCOME", "LOYAL"];
  const w = words[Math.floor(Math.random() * words.length)];
  const n = Math.floor(Math.random() * 90) + 10;
  return `${w}${n}`;
}
