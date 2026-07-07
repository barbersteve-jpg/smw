import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Trash2, Pencil, RepeatIcon, Users, MapPin, KeyRound, Printer, Receipt, X } from "lucide-react";

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const EMPTY_LI = { name: "", description: "", qty: 1, price: 0, tax_percent: 13 };
import { DASH } from "@/constants/testIds";
import { toast } from "sonner";
import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";
import { toDatetimeLocalInput, toDateInput } from "@/lib/dates";

const EMPTY = { title: "", customer_id: "", customer_name: "", description: "", scheduled_at: "", status: "scheduled", price: 0, address: "", service_address: null, service_address_key: "", staff_ids: [], recurrence: "none", recurrence_until: "", lead_id: "", line_items: [] };
const STATUSES = ["unscheduled", "scheduled", "in_progress", "completed", "cancelled"];
const RECURRENCES = [
  { id: "none", label: "One-time" },
  { id: "weekly", label: "Weekly" },
  { id: "bi-weekly", label: "Bi-weekly" },
  { id: "monthly", label: "Monthly (every 30 days)" },
];

export default function Jobs() {
  const [items, setItems] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [staff, setStaff] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [showOccurrences, setShowOccurrences] = useState(false);
  const nav = useNavigate();
  // Set when the modal was opened from a customer profile (?new=1&customer_id=X):
  // after saving, return to that profile instead of staying on the WO list.
  const [returnToProfileId, setReturnToProfileId] = useState(null);

  const load = async () => {
    const [j, c, st] = await Promise.all([api.get("/jobs"), api.get("/customers"), api.get("/staff")]);
    setItems(j.data); setCustomers(c.data); setStaff(st.data);
  };
  useEffect(() => { load(); }, []);

  // The customers list payload is trimmed for performance (no service_addresses,
  // partial billing_address) — fetch the full record for the selected customer
  // so the Service location picker shows every saved address.
  const [customerDetail, setCustomerDetail] = useState(null);
  const pendingDefaultRef = useRef(null); // apply billing default once full record loads
  useEffect(() => {
    if (!form.customer_id) { setCustomerDetail(null); return; }
    let alive = true;
    api.get(`/customers/${form.customer_id}`).then((r) => {
      if (!alive) return;
      setCustomerDetail(r.data);
      if (pendingDefaultRef.current === r.data.id) {
        pendingDefaultRef.current = null;
        const b = r.data.billing_address;
        if (b?.street || b?.city) {
          const flat = [b.street, b.city, b.province, b.postal_code].filter(Boolean).join(", ");
          setForm((s) => (s.customer_id === r.data.id ? { ...s, service_address_key: "billing", service_address: b, address: flat } : s));
        }
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [form.customer_id]);

  // Auto-open the "New work order" modal with a prefilled customer when we
  // arrive from a customer profile via ?new=1&customer_id=X.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    if (customers.length === 0) return;   // wait for customers
    if (open) return;                      // already opened
    const cid = searchParams.get("customer_id") || "";
    const c = cid ? customers.find((x) => x.id === cid) : null;
    setEditing(null);
    setReturnToProfileId(cid || null);
    pendingDefaultRef.current = cid || null; // billing default applied once full record loads
    setForm({
      ...EMPTY,
      customer_id: c?.id || "",
      customer_name: c?.name || "",
    });
    setOpen(true);
    // Clean the URL so refreshing doesn't re-open the modal
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    next.delete("customer_id");
    setSearchParams(next, { replace: true });
  }, [customers, searchParams, setSearchParams, open]);

  const staffById = useMemo(() => Object.fromEntries(staff.map((s) => [s.id, s])), [staff]);

  const parents = items.filter((j) => !j.parent_job_id);
  const childrenByParent = useMemo(() => {
    const out = {};
    for (const j of items) if (j.parent_job_id) (out[j.parent_job_id] ||= []).push(j);
    return out;
  }, [items]);
  const visible = showOccurrences ? items : parents;

  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const toggleStaff = (sid) => setForm((f) => ({
    ...f,
    staff_ids: (f.staff_ids || []).includes(sid)
      ? f.staff_ids.filter((x) => x !== sid)
      : [...(f.staff_ids || []), sid],
  }));

  const save = async (e) => {
    e.preventDefault();
    // Derive price from line items so the auto-invoice + PDF get the right total.
    const lines = (form.line_items || []).map((li) => {
      const qty = parseFloat(li.qty) || 0;
      const price = parseFloat(li.price) || 0;
      const tax = parseFloat(li.tax_percent) || 0;
      const line_subtotal = Math.max(0, qty * price);
      const line_tax = round2(line_subtotal * tax / 100);
      return { ...li, qty, price, tax_percent: tax, line_subtotal: round2(line_subtotal), line_tax, line_total: round2(line_subtotal + line_tax) };
    }).filter((li) => (li.name || "").trim() || li.price > 0);
    const lineTotal = lines.reduce((s, li) => s + (li.line_total || 0), 0);
    // Fall back to any manually-typed lump-sum price if no line items were built.
    const derivedPrice = lines.length ? round2(lineTotal) : (parseFloat(form.price) || 0);
    const payload = { ...form, line_items: lines, price: derivedPrice };
    if (!lines.length && derivedPrice <= 0) {
      toast.error("Add at least one priced line item so this work order can convert to an invoice.");
      return;
    }
    if (form.customer_id) {
      const c = customers.find((x) => x.id === form.customer_id);
      payload.customer_name = c?.name || payload.customer_name;
    }
    // Convert datetime-local string to ISO
    if (payload.scheduled_at && payload.scheduled_at.length === 16) {
      payload.scheduled_at = new Date(payload.scheduled_at).toISOString();
    }
    if (payload.recurrence_until && payload.recurrence_until.length === 10) {
      payload.recurrence_until = new Date(payload.recurrence_until + "T23:59:59").toISOString();
    }
    if (payload.recurrence === "none") payload.recurrence_until = "";
    try {
      const { data } = editing
        ? await api.put(`/jobs/${editing.id}`, payload)
        : await api.post("/jobs", payload);
      const childCount = data?.children_created;
      toast.success(editing ? "Work order updated" : (childCount ? `Work order + ${childCount} recurring occurrences created` : "Work order created"));
      setOpen(false); setEditing(null); setForm(EMPTY);
      if (returnToProfileId) { nav(`/dashboard/customers/${returnToProfileId}`); return; }
      load();
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail)); }
  };

  const startEdit = (j) => {
    setEditing(j);
    const sa = toDatetimeLocalInput(j.scheduled_at);
    const ru = toDateInput(j.recurrence_until);
    setForm({ ...EMPTY, ...j, scheduled_at: sa, recurrence_until: ru });
    setOpen(true);
  };
  const remove = async (id) => {
    if (!window.confirm("Delete this work order? All future recurring occurrences will also be deleted.")) return;
    await api.delete(`/jobs/${id}`); toast.success("Deleted"); load();
  };
  const sel = useBulkSelection(visible);

  // Approved-from-lead work orders that haven't been given a date yet should
  // read "not scheduled" even if their stored status is still "scheduled" —
  // avoids the misleading "scheduled" pill when no date/staff exists.
  const effectiveStatus = (j) =>
    (!j.scheduled_at && (j.status === "scheduled" || !j.status))
      ? "unscheduled"
      : (j.status || "scheduled");

  const statusBadge = (s) => {
    const map = {
      unscheduled: "bg-amber-500/15 text-amber-700",
      scheduled: "bg-firefox-blue/15 text-firefox-blue",
      in_progress: "bg-firefox-orange/15 text-firefox-orange",
      completed: "bg-emerald-500/15 text-emerald-700",
      cancelled: "bg-firefox-deep/10 text-firefox-deep/55",
    };
    const label = s === "unscheduled" ? "not scheduled" : s.replace("_", " ");
    return <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${map[s] || ""}`} data-testid={`job-status-${s}`}>{label}</span>;
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
        <div>
          <span className="label-eyebrow text-firefox-orange">Work Orders</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Scheduled work</h1>
          <p className="text-sm text-firefox-deep/60 mt-1">Approved quotes land here as <span className="font-semibold text-amber-700">not scheduled</span> — assign staff, set a date, and they flip to <span className="font-semibold text-firefox-blue">scheduled</span>.</p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-firefox-deep/65 inline-flex items-center gap-2 select-none">
            <input type="checkbox" checked={showOccurrences} onChange={(e) => setShowOccurrences(e.target.checked)} className="accent-firefox-orange" />
            Show recurring occurrences
          </label>
          <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditing(null); setForm(EMPTY); setReturnToProfileId(null); } }}>
            <DialogTrigger asChild>
              <button data-testid={DASH.newJobBtn} className="btn-primary px-4 py-2.5 rounded-md text-sm inline-flex items-center gap-2"><Plus size={16} /> New work order</button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>{editing ? "Edit work order" : "New work order"}</DialogTitle></DialogHeader>
              <form onSubmit={save} className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
                <input required placeholder="Title" value={form.title} onChange={upd("title")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                <select data-testid="job-customer-picker" value={form.customer_id} onChange={(e) => {
                  const cid = e.target.value;
                  const c = customers.find((x) => x.id === cid);
                  pendingDefaultRef.current = cid || null; // billing default applied once full record loads
                  setForm((s) => ({
                    ...s,
                    customer_id: cid,
                    customer_name: c?.name || s.customer_name,
                    service_address_key: "",
                    service_address: null,
                  }));
                }} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                  <option value="">— Customer (optional) —</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.kind === "commercial" || c.kind === "fleet" ? " (Commercial)" : ""}</option>)}
                </select>
                <input placeholder="Or type customer name" value={form.customer_name} onChange={upd("customer_name")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                {(() => {
                  const c = (customerDetail && customerDetail.id === form.customer_id)
                    ? customerDetail
                    : customers.find((x) => x.id === form.customer_id);
                  if (!c) return null;
                  const locations = [];
                  if (c.billing_address?.street || c.billing_address?.city) {
                    locations.push({ key: "billing", label: "Billing address", addr: c.billing_address });
                  }
                  (c.service_addresses || []).forEach((sa, i) => {
                    locations.push({ key: String(i), label: sa.label || `Service location #${i + 1}`, addr: sa });
                  });
                  if (locations.length === 0) return null;
                  const selectedKey = form.service_address_key || locations[0].key;
                  const selectedAddr = locations.find((l) => l.key === selectedKey)?.addr || locations[0].addr;
                  return (
                    <div>
                      <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60 flex items-center gap-1"><MapPin size={12} /> Service location</label>
                      <select
                        data-testid="job-service-location"
                        value={selectedKey}
                        onChange={(e) => {
                          const k = e.target.value;
                          const loc = locations.find((l) => l.key === k);
                          if (!loc) return;
                          const a = loc.addr || {};
                          const flat = [a.street, a.city, a.province, a.postal_code].filter(Boolean).join(", ");
                          setForm((s) => ({ ...s, service_address_key: k, service_address: a, address: flat }));
                        }}
                        className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white"
                      >
                        {locations.map((l) => (
                          <option key={l.key} value={l.key}>
                            {l.label}{l.addr?.city ? ` — ${l.addr.city}` : ""}
                          </option>
                        ))}
                      </select>
                      {selectedAddr?.access_code && (
                        <p className="mt-1 text-xs font-semibold text-firefox-blue inline-flex items-center gap-1" data-testid="job-access-code">
                          <KeyRound size={11} /> Access code: <span className="font-mono">{selectedAddr.access_code}</span>
                        </p>
                      )}
                    </div>
                  );
                })()}
                <div>
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Scheduled date &amp; time</label>
                  <input type="datetime-local" value={form.scheduled_at} onChange={upd("scheduled_at")} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Address <span className="text-firefox-deep/40 normal-case font-normal tracking-normal">(auto-filled from selected location — override if needed)</span></label>
                  <input placeholder="123 Main St, Barrie" value={form.address} onChange={upd("address")} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60 flex items-center gap-2">
                    <Receipt size={12} /> Line items <span className="text-firefox-deep/40 normal-case font-normal tracking-normal">(required — carries to the invoice)</span>
                  </label>
                  <JobLineItemsEditor items={form.line_items || []}
                    onChange={(next) => setForm((s) => ({ ...s, line_items: next }))}
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60 flex items-center gap-1"><Users size={12} /> Assign staff</label>
                  {staff.length === 0 ? (
                    <p className="text-xs text-firefox-deep/50 mt-1">No staff yet. Add crew under Staff.</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {staff.map((s) => {
                        const on = (form.staff_ids || []).includes(s.id);
                        return (
                          <button key={s.id} type="button" onClick={() => toggleStaff(s.id)}
                            style={on ? { background: s.color, color: "white", borderColor: s.color } : {}}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold border-2 transition ${on ? "" : "border-firefox-deep/15 text-firefox-deep/70 hover:border-firefox-orange"}`}>
                            {s.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60 flex items-center gap-1"><RepeatIcon size={12} /> Recurrence</label>
                  <select value={form.recurrence} onChange={upd("recurrence")} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                    {RECURRENCES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </select>
                </div>
                {form.recurrence !== "none" && (
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Repeat until (optional, defaults to 6 months)</label>
                    <input type="date" value={form.recurrence_until || ""} onChange={upd("recurrence_until")} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                  </div>
                )}

                <select value={form.status} onChange={upd("status")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                  {STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                </select>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Notes</label>
                  <textarea rows={3} placeholder="Gates, parking, pets, surfaces, photos..." value={form.description} onChange={upd("description")} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
                </div>
                <button data-testid={DASH.saveBtn} className="btn-primary w-full py-2.5 rounded-md font-bold">Save</button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <BulkDeleteBar
        count={sel.count}
        onClear={sel.clear}
        selectedIds={sel.selectedIds}
        resourcePath="/jobs"
        noun="work order"
        nounPlural="work orders"
        testIdPrefix="jobs-bulk"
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
                  data-testid="jobs-select-all"
                  aria-label="Select all work orders"
                />
              </th>
              <th className="p-4">WO#</th><th className="p-4">Title</th><th className="p-4">Customer</th><th className="p-4">Scheduled</th><th className="p-4">Staff</th><th className="p-4">Recurrence</th><th className="p-4">Price</th><th className="p-4">Status</th><th className="p-4 w-28"></th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? <tr><td colSpan={10} className="p-8 text-center text-firefox-deep/55">No work orders yet.</td></tr> :
              visible.map((j) => {
                const occ = childrenByParent[j.id] || [];
                const checked = sel.isSelected(j.id);
                return (
                  <tr key={j.id} className={`border-t border-firefox-deep/10 ${j.parent_job_id ? "bg-firefox-deep/[0.02]" : ""} ${checked ? "bg-firefox-orange/[0.04]" : ""}`}>
                    <td className="p-4">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => sel.toggle(j.id)}
                        className="accent-firefox-orange cursor-pointer"
                        data-testid={`jobs-select-${j.id}`}
                        aria-label={`Select work order ${j.title}`}
                      />
                    </td>
                    <td className="p-4 font-mono text-xs text-firefox-deep/75" data-testid={`job-wo-${j.id}`}>
                      {j.work_order_no || <span className="text-firefox-deep/35">—</span>}
                    </td>
                    <td className="p-4 font-semibold text-firefox-deep">
                      {j.parent_job_id && <span className="text-firefox-deep/40 mr-1">↳</span>}
                      {j.title}
                      {j.lead_id && <span className="ml-2 text-[10px] uppercase tracking-widest text-firefox-orange">From lead</span>}
                    </td>
                    <td className="p-4 text-firefox-deep/75">
                      {j.customer_id ? (
                        <Link to={`/dashboard/customers/${j.customer_id}`} className="text-firefox-deep hover:underline decoration-firefox-orange/60 font-medium" data-testid={`job-customer-link-${j.id}`}>{j.customer_name}</Link>
                      ) : (j.customer_name || "—")}
                    </td>
                    <td className="p-4 text-firefox-deep/75">{j.scheduled_at ? new Date(j.scheduled_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—"}</td>
                    <td className="p-4">
                      <div className="flex flex-wrap gap-1">
                        {(j.staff_ids || []).map((sid) => {
                          const s = staffById[sid]; if (!s) return null;
                          return <span key={sid} style={{ background: s.color }} className="inline-block text-white text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full">{s.name}</span>;
                        })}
                        {(!j.staff_ids || j.staff_ids.length === 0) && <span className="text-firefox-deep/40 text-xs">Unassigned</span>}
                      </div>
                    </td>
                    <td className="p-4 text-firefox-deep/75 text-xs">
                      {j.recurrence && j.recurrence !== "none"
                        ? <span className="inline-flex items-center gap-1"><RepeatIcon size={12} /> {j.recurrence}{!j.parent_job_id && occ.length > 0 ? ` · ${occ.length} more` : ""}</span>
                        : <span className="text-firefox-deep/45">—</span>}
                    </td>
                    <td className="p-4 font-semibold text-firefox-deep">${(j.price || 0).toFixed(2)}</td>
                    <td className="p-4">{statusBadge(effectiveStatus(j))}</td>
                    <td className="p-4 flex gap-2">
                      <a
                        href={`${process.env.REACT_APP_BACKEND_URL}/api/jobs/${j.id}/pdf`}
                        target="_blank"
                        rel="noreferrer"
                        title={j.work_order_no ? `Print ${j.work_order_no}` : "Print work order"}
                        className="p-2 rounded hover:bg-firefox-orange/10 text-firefox-orange"
                        data-testid={`jobs-print-${j.id}`}
                      >
                        <Printer size={14} />
                      </a>
                      <button onClick={() => startEdit(j)} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                      <button onClick={() => remove(j.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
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


/** Compact line-item builder shown in the New/Edit Work Order modal. Each row
 *  captures name, qty, unit price, and tax %; the running total is derived and
 *  used both for `job.price` and for the auto-generated invoice's `line_items`
 *  so the invoice PDF renders itemized rows instead of a single "Service charge".
 */
function JobLineItemsEditor({ items, onChange }) {
  const rows = items && items.length ? items : [{ ...EMPTY_LI }];
  const update = (idx, patch) => {
    const next = rows.map((li, i) => (i === idx ? { ...li, ...patch } : li));
    onChange(next);
  };
  const add = () => onChange([...rows, { ...EMPTY_LI }]);
  const remove = (idx) => {
    const next = rows.filter((_, i) => i !== idx);
    onChange(next.length ? next : [{ ...EMPTY_LI }]);
  };

  const totals = rows.reduce(
    (acc, li) => {
      const qty = parseFloat(li.qty) || 0;
      const price = parseFloat(li.price) || 0;
      const tax = parseFloat(li.tax_percent) || 0;
      const sub = Math.max(0, qty * price);
      acc.subtotal += sub;
      acc.tax += sub * tax / 100;
      return acc;
    },
    { subtotal: 0, tax: 0 },
  );
  const grand = totals.subtotal + totals.tax;

  return (
    <div className="mt-1.5 space-y-2" data-testid="job-line-items">
      {rows.map((li, idx) => {
        const sub = round2((parseFloat(li.qty) || 0) * (parseFloat(li.price) || 0));
        return (
          <div key={idx} className="grid grid-cols-12 gap-1.5 items-center" data-testid={`job-line-item-${idx}`}>
            <input
              placeholder="Service (e.g. House wash 1800 sqft)"
              value={li.name}
              onChange={(e) => update(idx, { name: e.target.value })}
              data-testid={`job-line-name-${idx}`}
              className="col-span-5 px-2.5 py-1.5 rounded-md border border-firefox-deep/15 text-sm"
            />
            <input
              type="number" step="0.01" min="0" placeholder="Qty"
              value={li.qty}
              onChange={(e) => update(idx, { qty: e.target.value })}
              data-testid={`job-line-qty-${idx}`}
              className="col-span-1 px-2 py-1.5 rounded-md border border-firefox-deep/15 text-sm text-right"
            />
            <input
              type="number" step="0.01" min="0" placeholder="Price"
              value={li.price}
              onChange={(e) => update(idx, { price: e.target.value })}
              data-testid={`job-line-price-${idx}`}
              className="col-span-2 px-2 py-1.5 rounded-md border border-firefox-deep/15 text-sm text-right font-mono"
            />
            <input
              type="number" step="0.01" min="0" max="30" placeholder="Tax %"
              value={li.tax_percent}
              onChange={(e) => update(idx, { tax_percent: e.target.value })}
              data-testid={`job-line-tax-${idx}`}
              className="col-span-1 px-2 py-1.5 rounded-md border border-firefox-deep/15 text-sm text-right"
              title="Tax % (13 = HST)"
            />
            <div className="col-span-2 px-2 py-1.5 text-right font-mono text-sm text-firefox-deep font-semibold" data-testid={`job-line-subtotal-${idx}`}>
              ${sub.toFixed(2)}
            </div>
            <button
              type="button" onClick={() => remove(idx)}
              data-testid={`job-line-delete-${idx}`}
              className="col-span-1 p-1.5 rounded hover:bg-red-50 text-red-500 flex items-center justify-center"
              title="Remove line"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
      <div className="flex items-center justify-between pt-2">
        <button
          type="button" onClick={add}
          data-testid="job-line-add"
          className="text-xs font-bold text-firefox-orange hover:underline inline-flex items-center gap-1"
        >
          <Plus size={13} /> Add line
        </button>
        <div className="text-xs text-firefox-deep/60 tabular-nums">
          Subtotal <b className="text-firefox-deep">${round2(totals.subtotal).toFixed(2)}</b>
          <span className="mx-2 text-firefox-deep/25">·</span>
          Tax <b className="text-firefox-deep">${round2(totals.tax).toFixed(2)}</b>
          <span className="mx-2 text-firefox-deep/25">·</span>
          <span className="text-firefox-deep">Total </span>
          <b className="text-firefox-orange" data-testid="job-line-grand-total">${round2(grand).toFixed(2)}</b>
        </div>
      </div>
    </div>
  );
}