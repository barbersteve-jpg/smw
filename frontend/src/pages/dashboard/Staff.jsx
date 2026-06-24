import { useEffect, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Trash2, Pencil, User, Key, Copy, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";

const COLORS = ["#FF7139", "#0060DF", "#16A34A", "#9333EA", "#DC2626", "#0891B2", "#CA8A04"];
const EMPTY = { name: "", role: "Tech", email: "", phone: "", color: "#FF7139", active: true, password: "" };

const isTech = (role) => ["tech", "field tech", "technician"].includes((role || "").trim().toLowerCase());

export default function Staff() {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [credsToShow, setCredsToShow] = useState(null);

  const load = () => api.get("/staff").then((r) => setItems(r.data));
  useEffect(() => { load(); }, []);

  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    try {
      const payload = { ...form };
      if (!payload.password) delete payload.password;
      const res = editing
        ? await api.put(`/staff/${editing.id}`, payload)
        : await api.post("/staff", payload);
      toast.success(editing ? "Staff updated" : "Staff added");
      setOpen(false); setEditing(null); setForm(EMPTY); load();
      if (res?.data?.login) setCredsToShow(res.data.login);
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail)); }
  };

  const resetPassword = async (s) => {
    if (!window.confirm(`Generate a new tech-app password for ${s.name}?`)) return;
    try {
      const { data } = await api.post(`/staff/${s.id}/reset-password`);
      setCredsToShow(data.login);
      toast.success("Password reset");
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail)); }
  };

  const startEdit = (s) => { setEditing(s); setForm({ ...EMPTY, ...s, password: "" }); setOpen(true); };
  const remove = async (id) => { if (!window.confirm("Delete this staff member?")) return; await api.delete(`/staff/${id}`); toast.success("Deleted"); load(); };
  const sel = useBulkSelection(items);

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <span className="label-eyebrow text-firefox-orange">Staff</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Your crew</h1>
          <p className="text-sm text-firefox-deep/60 mt-1">Add the people you assign to work orders. Techs with an email automatically get a Field App login.</p>
        </div>
        <div className="flex items-center gap-2">
          <AddMeAsTechButton items={items} reload={load} />
          <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditing(null); setForm(EMPTY); } }}>
            <DialogTrigger asChild>
              <button data-testid="staff-new-btn" className="btn-primary px-4 py-2.5 rounded-md text-sm inline-flex items-center gap-2"><Plus size={16} /> New staff</button>
            </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{editing ? "Edit staff" : "New staff"}</DialogTitle></DialogHeader>
            <form onSubmit={save} className="space-y-3">
              <input required placeholder="Name" value={form.name} onChange={upd("name")} data-testid="staff-form-name"
                className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input placeholder="Role (e.g. Tech, Lead Tech)" value={form.role} onChange={upd("role")} data-testid="staff-form-role"
                className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input placeholder="Phone" value={form.phone} onChange={upd("phone")} data-testid="staff-form-phone"
                className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
              <input placeholder="Email" type="email" value={form.email} onChange={upd("email")} data-testid="staff-form-email"
                className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />

              {isTech(form.role) && form.email && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3" data-testid="staff-form-tech-login-block">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-firefox-orange mb-1">
                    <Smartphone size={12} /> Field App login
                  </div>
                  <p className="text-xs text-firefox-deep/65 mb-2">
                    {editing
                      ? "Leave blank to keep the existing password. Enter a new one to reset it."
                      : "Leave blank to auto-generate a temporary password (we'll show it to you once)."}
                  </p>
                  <input type="text" placeholder={editing ? "New password (optional)" : "Leave blank to auto-generate"}
                    value={form.password} onChange={upd("password")} data-testid="staff-form-password"
                    className="w-full px-3 py-2 rounded-md border border-firefox-deep/15 font-mono text-sm" />
                </div>
              )}

              <div>
                <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Calendar color</label>
                <div className="mt-2 flex gap-2">
                  {COLORS.map((c) => (
                    <button key={c} type="button" onClick={() => setForm((s) => ({ ...s, color: c }))}
                      style={{ background: c }}
                      className={`w-9 h-9 rounded-md transition ${form.color === c ? "ring-2 ring-firefox-deep ring-offset-2" : ""}`} />
                  ))}
                </div>
              </div>
              <button data-testid="staff-form-save" className="btn-primary w-full py-2.5 rounded-md font-bold">Save</button>
            </form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <BulkDeleteBar
        count={sel.count}
        onClear={sel.clear}
        selectedIds={sel.selectedIds}
        resourcePath="/staff"
        noun="staff member"
        nounPlural="staff members"
        testIdPrefix="staff-bulk"
        onDeleted={() => { sel.clear(); load(); }}
      />

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-firefox-deep/20 bg-white p-10 text-center text-firefox-deep/55">
          No staff yet. Add your first crew member to start assigning work orders.
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3 text-sm text-firefox-deep/65 mb-3">
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer select-none">
              <input
                type="checkbox"
                checked={sel.allVisibleSelected}
                ref={(el) => { if (el) el.indeterminate = !sel.allVisibleSelected && sel.someVisibleSelected; }}
                onChange={sel.toggleAll}
                className="accent-firefox-orange cursor-pointer"
                data-testid="staff-select-all"
              />
              Select all {items.length} staff
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((s) => {
              const checked = sel.isSelected(s.id);
              const techLoginEnabled = isTech(s.role) && (s.email || "").trim();
              return (
                <article key={s.id} className={`rounded-xl border bg-white p-5 flex items-start gap-3 transition ${checked ? "border-firefox-orange ring-1 ring-firefox-orange/30" : "border-firefox-deep/10"}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => sel.toggle(s.id)}
                    className="mt-2 accent-firefox-orange cursor-pointer"
                    data-testid={`staff-select-${s.id}`}
                    aria-label={`Select staff ${s.name}`}
                  />
                  <div className="w-11 h-11 rounded-md flex items-center justify-center text-white" style={{ background: s.color }}>
                    <User size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-firefox-deep">{s.name}</div>
                    <div className="text-xs text-firefox-deep/60">{s.role}</div>
                    <div className="text-xs text-firefox-deep/55 mt-1 truncate">{s.phone} {s.email && `· ${s.email}`}</div>
                    {techLoginEnabled && (
                      <div className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold uppercase tracking-widest">
                        <Smartphone size={10} /> Field App
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    {techLoginEnabled && (
                      <button onClick={() => resetPassword(s)} title="Reset tech-app password"
                        data-testid={`staff-reset-${s.id}`}
                        className="p-1.5 rounded hover:bg-firefox-orange/10 text-firefox-orange"><Key size={14} /></button>
                    )}
                    <button onClick={() => startEdit(s)} className="p-1.5 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                    <button onClick={() => remove(s.id)} className="p-1.5 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <Dialog open={!!credsToShow} onOpenChange={(v) => { if (!v) setCredsToShow(null); }}>
        <DialogContent data-testid="staff-creds-modal">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone size={18} className="text-firefox-orange" /> Field App login created
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-firefox-deep/70">
            Share these credentials with the tech. <strong>The password won&apos;t be shown again</strong> — if you forget, click the key icon to reset.
          </p>
          {credsToShow && (
            credsToShow.is_owner ? (
              <div className="space-y-2">
                <div className="rounded-lg border-2 border-firefox-orange/30 bg-firefox-orange/5 p-3 text-sm text-firefox-deep">
                  You can now be assigned to jobs <strong>AND</strong> sign into the Field App as a tech.
                  Use your existing owner password — we didn&apos;t generate a separate one.
                </div>
                <CredRow label="Tech App URL" value={`${window.location.origin}${credsToShow.url}`} />
                <CredRow label="Email" value={credsToShow.email} />
              </div>
            ) : (
              <div className="space-y-2">
                <CredRow label="Tech App URL" value={`${window.location.origin}${credsToShow.url}`} />
                <CredRow label="Email" value={credsToShow.email} />
                <CredRow label="Password" value={credsToShow.password} mono />
              </div>
            )
          )}
          <button onClick={() => setCredsToShow(null)} className="btn-primary w-full py-2.5 rounded-md font-bold" data-testid="staff-creds-done">
            I&apos;ve shared this with the tech
          </button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CredRow({ label, value, mono }) {
  const copy = () => {
    navigator.clipboard.writeText(value).then(() => toast.success(`Copied ${label.toLowerCase()}`));
  };
  return (
    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-2">
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55">{label}</div>
        <div className={`mt-0.5 truncate ${mono ? "font-mono text-base" : "text-sm"} text-firefox-deep`}>{value}</div>
      </div>
      <button onClick={copy} className="px-2.5 py-1.5 rounded-md bg-white border border-slate-300 hover:bg-slate-50 inline-flex items-center gap-1.5 text-xs font-semibold text-firefox-deep" data-testid={`staff-creds-copy-${label.toLowerCase().replace(/\s+/g, "-")}`}>
        <Copy size={12} /> Copy
      </button>
    </div>
  );
}


/* One-tap "add owner as a Tech" — uses /auth/me to grab the owner's name/email,
 * then POSTs a Tech staff record so they can be assigned to jobs AND log into
 * the Field App with their existing owner password. */
function AddMeAsTechButton({ items, reload }) {
  const [me, setMe] = useState(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    api.get("/auth/me").then((r) => setMe(r.data)).catch(() => setMe(null));
  }, []);

  if (!me) return null;
  const ownerEmail = (me.email || "").toLowerCase();
  const alreadyOnStaff = items.some((s) => (s.email || "").toLowerCase() === ownerEmail);
  if (alreadyOnStaff) return null;

  const addMe = async () => {
    setAdding(true);
    try {
      await api.post("/staff", {
        name: me.name || "Owner",
        role: "Tech",
        email: me.email,
        phone: me.phone || "",
        color: "#FF7139",
        active: true,
      });
      toast.success("You're set up as a tech — sign into /tech/login with your owner password.");
      reload();
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail)); }
    finally { setAdding(false); }
  };

  return (
    <button
      onClick={addMe}
      disabled={adding}
      data-testid="staff-add-me-as-tech"
      title="Add yourself as a tech so jobs can be assigned to you"
      className="px-3 py-2.5 rounded-md text-sm font-semibold border border-firefox-orange/30 bg-white text-firefox-orange hover:bg-firefox-orange/5 inline-flex items-center gap-2"
    >
      <Smartphone size={14} /> {adding ? "Adding…" : "Add me as a tech"}
    </button>
  );
}
