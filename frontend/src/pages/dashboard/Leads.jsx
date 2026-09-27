import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { Trash2, Mail, Phone, Building2, CheckCircle2, FileDown, DollarSign, Percent, Handshake, PhoneCall, CalendarPlus, X, AlertTriangle, XCircle, CircleDashed } from "lucide-react";
import { toast } from "sonner";
import { useNavigate, Link } from "react-router-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";
import useFocusScroll from "@/hooks/useFocusScroll";

const STATUSES = ["new", "contact_only", "contacted", "quoted", "booked", "lost"];
const STATUS_LABEL = {
  new: "NEW",
  contact_only: "ABANDONED",
  contacted: "CONTACTED",
  quoted: "QUOTED",
  booked: "BOOKED",
  lost: "LOST",
};
const STATUS_TONE = {
  new: "bg-firefox-orange/15 text-firefox-orange",
  contact_only: "bg-amber-500/20 text-amber-800",
  contacted: "bg-firefox-blue/15 text-firefox-blue",
  quoted: "bg-amber-500/15 text-amber-700",
  booked: "bg-emerald-500/15 text-emerald-700",
  lost: "bg-firefox-deep/10 text-firefox-deep/55",
};

/* -----------------------------------------------------------
 * Nexel (GoHighLevel) delivery badge — inline diagnostic so the
 * admin can see at a glance whether each Scoop It lead reached
 * the client's CRM. Green = 2xx, red = failure, grey = still
 * waiting (background task hasn't finished yet or a legacy row
 * from before the mirror was wired up).
 * ----------------------------------------------------------- */
function NexelBadge({ lead }) {
  const shouldForward = lead.tenant_id === "scoopit" && lead.source !== "nexel";
  const hasResult = Object.prototype.hasOwnProperty.call(lead, "ghl_forwarded");
  if (!shouldForward && !hasResult) return null;

  const base = "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border";

  if (lead.ghl_forwarded === true) {
    return (
      <span
        title={`Delivered to Nexel (HTTP ${lead.ghl_status_code || 200})`}
        data-testid={`lead-nexel-badge-${lead.id}`}
        className={`${base} bg-emerald-500/15 text-emerald-700 border-emerald-200`}
      >
        <CheckCircle2 size={10} /> Nexel ✓
      </span>
    );
  }
  if (lead.ghl_forwarded === false) {
    const reason = lead.ghl_error || (lead.ghl_status_code ? `HTTP ${lead.ghl_status_code}` : "no response");
    return (
      <span
        title={`Nexel delivery failed: ${reason}`}
        data-testid={`lead-nexel-badge-${lead.id}`}
        className={`${base} bg-red-500/15 text-red-700 border-red-200`}
      >
        <XCircle size={10} /> Nexel ✗
      </span>
    );
  }
  return (
    <span
      title="Waiting on Nexel delivery response…"
      data-testid={`lead-nexel-badge-${lead.id}`}
      className={`${base} bg-slate-100 text-slate-600 border-slate-200`}
    >
      <CircleDashed size={10} /> Nexel …
    </span>
  );
}

export default function Leads() {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState("all");
  const [staffList, setStaffList] = useState([]);
  const [bookingLead, setBookingLead] = useState(null);
  const nav = useNavigate();

  const load = () => api.get("/leads").then((r) => setItems(r.data));
  useEffect(() => {
    load();
    api.get("/staff").then((r) => setStaffList(r.data || [])).catch(() => setStaffList([]));
  }, []);

  const setStatus = async (id, status) => {
    try {
      await api.patch(`/leads/${id}`, { status });
      toast.success("Lead updated");
      load();
    } catch { toast.error("Could not update"); }
  };

  const approveAndConvert = async (lead) => {
    try {
      const { data } = await api.post(`/leads/${lead.id}/approve`);
      toast.success("Approved! Work order created.");
      load();
      if (data.work_order_id) nav("/dashboard/jobs");
    } catch { toast.error("Could not approve"); }
  };

  const requestPayment = async (lead, kind, percent) => {
    try {
      const { data } = await api.post(`/leads/${lead.id}/payment-request`, { kind, percent });
      const amt = data?.invoice?.amount?.toFixed?.(2);
      toast.success(`${kind === "prepay" ? "Prepayment" : "Deposit"} invoice ${data?.invoice?.invoice_no || ""} sent — $${amt}`);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not request payment");
    }
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this lead?")) return;
    await api.delete(`/leads/${id}`); toast.success("Deleted"); load();
  };

  const visible = useMemo(
    () => (filter === "all" ? items : items.filter((x) => (x.status || "new") === filter)),
    [items, filter],
  );
  const sel = useBulkSelection(visible);
  useFocusScroll(visible);

  // Per-status counts drive the filter chip badges (so "ABANDONED · 3" screams
  // for attention on the leads page whenever a visitor bails mid-quote).
  const counts = useMemo(() => items.reduce((m, x) => {
    const s = x.status || "new";
    m[s] = (m[s] || 0) + 1;
    return m;
  }, { all: items.length }), [items]);

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-end justify-between mb-6 flex-wrap gap-4">
        <div>
          <span className="label-eyebrow text-firefox-orange">Leads</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Incoming quote requests</h1>
          <p className="text-sm text-firefox-deep/60 mt-1">Submitted via the public website &quot;Get a free quote&quot; form.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => nav("/dashboard/phone-quote")}
            data-testid="leads-new-phone-quote"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-firefox-orange hover:bg-firefox-orange/90 text-white text-sm font-bold"
          >
            <PhoneCall size={14} /> New phone quote
          </button>
          {["all", ...STATUSES].map((s) => {
            const label = s === "all" ? "ALL" : (STATUS_LABEL[s] || s.toUpperCase());
            const n = counts[s] || 0;
            const active = filter === s;
            const isAbandoned = s === "contact_only";
            return (
              <button
                key={s}
                onClick={() => setFilter(s)}
                data-testid={`leads-filter-${s}`}
                className={`text-xs font-semibold px-3 py-1.5 rounded-full border transition inline-flex items-center gap-1.5 ${
                  active
                    ? "bg-firefox-deep text-white border-firefox-deep"
                    : isAbandoned && n > 0
                      ? "border-amber-400 text-amber-800 bg-amber-50 hover:border-amber-500"
                      : "border-firefox-deep/15 text-firefox-deep/65 hover:border-firefox-orange hover:text-firefox-orange"
                }`}
              >
                {isAbandoned && n > 0 && <AlertTriangle size={12} />}
                {label}
                {n > 0 && (
                  <span className={`inline-flex items-center justify-center min-w-[18px] px-1 h-4 rounded-full text-[10px] font-bold ${active ? "bg-white/25 text-white" : isAbandoned ? "bg-amber-500 text-white" : "bg-firefox-deep/10 text-firefox-deep/70"}`}>{n}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <BulkDeleteBar
        count={sel.count}
        onClear={sel.clear}
        selectedIds={sel.selectedIds}
        resourcePath="/leads"
        noun="lead"
        nounPlural="leads"
        testIdPrefix="leads-bulk"
        onDeleted={() => { sel.clear(); load(); }}
      />

      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-firefox-deep/20 bg-white p-10 text-center text-firefox-deep/55">
          No leads {filter !== "all" ? `with status "${(STATUS_LABEL[filter] || filter).toLowerCase()}"` : "yet"}.
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3 text-sm text-firefox-deep/65">
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer select-none">
              <input
                type="checkbox"
                checked={sel.allVisibleSelected}
                ref={(el) => { if (el) el.indeterminate = !sel.allVisibleSelected && sel.someVisibleSelected; }}
                onChange={sel.toggleAll}
                className="accent-firefox-orange cursor-pointer"
                data-testid="leads-select-all"
              />
              Select all {visible.length} on this view
            </label>
          </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visible.map((l) => {
            const checked = sel.isSelected(l.id);
            return (
            <article key={l.id} data-focus-id={l.id} data-testid={`lead-card-${l.id}`} className={`rounded-xl border bg-white p-5 transition ${checked ? "border-firefox-orange ring-1 ring-firefox-orange/30" : "border-firefox-deep/10"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => sel.toggle(l.id)}
                    className="mt-1 accent-firefox-orange cursor-pointer"
                    data-testid={`leads-select-${l.id}`}
                    aria-label={`Select lead ${l.name}`}
                  />
                  <div>
                    {l.customer_id ? (
                      <Link to={`/dashboard/customers/${l.customer_id}`} className="font-display font-bold text-lg text-firefox-deep hover:underline decoration-firefox-orange/60" data-testid={`lead-customer-link-${l.id}`}>{l.name}</Link>
                    ) : (
                      <div className="font-display font-bold text-lg text-firefox-deep">{l.name}</div>
                    )}
                    <div className="text-xs text-firefox-deep/55">{new Date(l.created_at).toLocaleString()}</div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      {l.source === "phone_call" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-firefox-orange text-white" data-testid={`lead-phone-call-${l.id}`}>
                          <PhoneCall size={10} /> Admin · Phone call{l.created_by_name ? ` · ${l.created_by_name.split(" ")[0]}` : ""}
                        </span>
                      )}
                      <NexelBadge lead={l} />
                    </div>
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS_TONE[l.status || "new"] || STATUS_TONE.new}`}>{STATUS_LABEL[l.status || "new"] || (l.status || "new").toUpperCase()}</span>
              </div>

              {l.status === "contact_only" && (
                <div className="mt-2 flex items-center gap-2 px-3 py-2 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900" data-testid={`lead-abandoned-hint-${l.id}`}>
                  <AlertTriangle size={13} className="shrink-0" />
                  <span><b>Abandoned mid-quote.</b> Visitor left before picking services — perfect follow-up opportunity.</span>
                </div>
              )}

              <div className="mt-3 space-y-1.5 text-sm">
                <div className="flex items-center gap-2 text-firefox-deep/75"><Mail size={14} className="text-firefox-blue" /> <a className="hover:text-firefox-orange" href={`mailto:${l.email}`}>{l.email}</a></div>
                {l.phone && <div className="flex items-center gap-2 text-firefox-deep/75"><Phone size={14} className="text-firefox-orange" /> <a className="hover:text-firefox-orange" href={`tel:${l.phone}`}>{l.phone}</a></div>}
                {l.business_name && <div className="flex items-center gap-2 text-firefox-deep/75"><Building2 size={14} className="text-firefox-deep/60" /> {l.business_name}</div>}
                {(l.referral_name || l.referral_slug) && (
                  <div className="flex items-center gap-2 text-firefox-deep/75" data-testid={`lead-referral-${l.id}`}>
                    <Handshake size={14} className="text-firefox-orange" />
                    <span>Referred by <strong className="text-firefox-deep">{l.referral_name || l.referral_slug}</strong></span>
                  </div>
                )}
                {(l.dogs || l.frequency || l.billing_preference) && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-1" data-testid={`lead-petwaste-${l.id}`}>
                    {l.dogs && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200">🐾 {l.dogs} dog{l.dogs > 1 ? "s" : ""}</span>}
                    {l.frequency && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200">{l.frequency}</span>}
                    {l.billing_preference === "monthly" && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-emerald-600 text-white">Monthly billing</span>}
                    {l.billing_preference === "per_visit" && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-firefox-deep/10 text-firefox-deep">Per-visit billing</span>}
                    {l.billing_preference === "one_time" && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-amber-500/15 text-amber-700">One-time job</span>}
                  </div>
                )}
              </div>

              {l.message && <p className="mt-3 text-sm text-firefox-deep/75 whitespace-pre-wrap border-t border-firefox-deep/10 pt-3">{l.message}</p>}

              {Array.isArray(l.photo_ids) && l.photo_ids.length > 0 && (
                <div
                  className="mt-3 flex flex-wrap gap-2 border-t border-firefox-deep/10 pt-3"
                  data-testid={`lead-photos-${l.id}`}
                >
                  {l.photo_ids.map((pid) => (
                    <a
                      key={pid}
                      href={`${process.env.REACT_APP_BACKEND_URL}/api/public/quote-photo/${pid}`}
                      target="_blank"
                      rel="noreferrer"
                      data-testid={`lead-photo-${l.id}-${pid}`}
                      className="block"
                    >
                      <img
                        src={`${process.env.REACT_APP_BACKEND_URL}/api/public/quote-photo/${pid}`}
                        alt="Customer attachment"
                        className="w-24 h-24 object-cover rounded-md border-2 border-firefox-deep/10 hover:border-firefox-orange transition"
                      />
                    </a>
                  ))}
                </div>
              )}

              <div className="mt-4 flex items-center justify-between gap-2 flex-wrap">
                <select
                  value={l.status || "new"}
                  onChange={(e) => setStatus(l.id, e.target.value)}
                  data-testid={`lead-status-${l.id}`}
                  className="px-3 py-2 rounded-md border border-firefox-deep/15 text-sm bg-white"
                >
                  {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <div className="flex items-center gap-2">
                  {l.type === "residential" && (l.total || 0) > 0 && (
                    <a
                      href={`${process.env.REACT_APP_BACKEND_URL}/api/leads/${l.id}/pdf`}
                      target="_blank"
                      rel="noreferrer"
                      data-testid={`lead-pdf-${l.id}`}
                      className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1"
                    >
                      <FileDown size={14} /> PDF
                    </a>
                  )}
                  {l.status !== "booked" && (
                    <button onClick={() => setBookingLead(l)} data-testid={`lead-book-now-${l.id}`}
                      className="px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white">
                      <CalendarPlus size={14} /> Book now
                    </button>
                  )}
                  {l.status !== "booked" && l.type === "residential" && (l.total || 0) > 0 && (
                    <button onClick={() => approveAndConvert(l)} data-testid={`lead-approve-${l.id}`}
                      className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1">
                      <CheckCircle2 size={14} /> Approve only
                    </button>
                  )}
                  {l.status === "booked" && (
                    <span className="text-xs font-bold uppercase tracking-widest text-emerald-700 inline-flex items-center gap-1"><CheckCircle2 size={14} /> Booked</span>
                  )}
                  {l.type === "residential" && (l.total || 0) > 0 && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button data-testid={`lead-payment-${l.id}`} className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1">
                          <DollarSign size={14} /> Request payment
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuItem onClick={() => requestPayment(l, "prepay")} data-testid={`lead-prepay-${l.id}`}>
                          <DollarSign size={14} className="mr-2 text-firefox-orange" /> Full prepay (${(l.total || 0).toFixed(2)})
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => requestPayment(l, "deposit")} data-testid={`lead-deposit-default-${l.id}`}>
                          <Percent size={14} className="mr-2 text-firefox-blue" /> Deposit (default %)
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => requestPayment(l, "deposit", 25)}>
                          <Percent size={14} className="mr-2 text-firefox-blue" /> Deposit 25%
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => requestPayment(l, "deposit", 50)}>
                          <Percent size={14} className="mr-2 text-firefox-blue" /> Deposit 50%
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                  <button onClick={() => remove(l.id)} data-testid={`lead-delete-${l.id}`} className="p-2 rounded hover:bg-destructive/10 text-destructive">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </article>
            );
          })}
        </div>
        </>
      )}
      {bookingLead && (
        <BookNowModal
          lead={bookingLead}
          staffList={staffList}
          onClose={() => setBookingLead(null)}
          onBooked={(jobId, childrenCreated) => {
            setBookingLead(null);
            const extra = childrenCreated ? ` (+${childrenCreated} repeat${childrenCreated === 1 ? "" : "s"})` : "";
            toast.success(`Booked — work order created${extra}`);
            load();
            if (jobId) nav(`/dashboard/schedule?job=${jobId}`);
          }}
        />
      )}
    </div>
  );
}

/* -----------------------------------------------------------
 * Book Now modal — schedules + staffs the auto-created work order
 * inline so the admin doesn't need to bounce through /jobs.
 * ----------------------------------------------------------- */
function BookNowModal({ lead, staffList, onClose, onBooked }) {
  const today = new Date();
  const defaultDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).toISOString().slice(0, 10);
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState("09:00");
  const [pickedStaff, setPickedStaff] = useState([]);
  const [notify, setNotify] = useState(true);
  // Recurrence: "" = one-time, "weekly" | "bi-weekly" | "monthly". `months` = duration.
  const [recurrence, setRecurrence] = useState("");
  const [months, setMonths] = useState(6);
  const [submitting, setSubmitting] = useState(false);

  const toggleStaff = (id) => {
    setPickedStaff((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const submit = async () => {
    if (!date || !time) { toast.error("Pick a date and time"); return; }
    setSubmitting(true);
    try {
      // Build local-tz ISO so the schedule lands on the day the admin picked
      const scheduled = new Date(`${date}T${time}:00`).toISOString();
      // If recurring, compute the end date (start + months) so backend stops generating children
      let recurrence_until = null;
      if (recurrence) {
        const end = new Date(`${date}T${time}:00`);
        end.setMonth(end.getMonth() + Number(months || 6));
        recurrence_until = end.toISOString();
      }
      const { data } = await api.post(`/leads/${lead.id}/approve`, {
        scheduled_at: scheduled,
        staff_ids: pickedStaff,
        notify,
        recurrence: recurrence || null,
        recurrence_until,
      });
      onBooked(data.work_order_id, data.children_created);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not book");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose} data-testid="book-now-modal">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b border-slate-200">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-emerald-700">Book this lead</div>
            <h2 className="font-display font-black text-xl text-firefox-deep mt-1">{lead.name}</h2>
            <div className="text-xs text-firefox-deep/55 mt-0.5">
              {lead.total ? `$${Number(lead.total).toFixed(2)}` : ""}
              {(lead.line_items || []).length ? ` · ${(lead.line_items || []).map((li) => li.label).join(", ")}` : ""}
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded hover:bg-slate-100" data-testid="book-now-close">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <div className="text-xs font-semibold text-slate-600 mb-1">Date</div>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="book-now-date"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none text-base" />
            </label>
            <label className="block">
              <div className="text-xs font-semibold text-slate-600 mb-1">Time</div>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} data-testid="book-now-time"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none text-base" />
            </label>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-600 mb-2">Assign tech (optional)</div>
            {staffList.length === 0 ? (
              <div className="text-xs text-firefox-deep/50">No staff added yet — assign later from /dashboard/schedule.</div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {staffList.filter((s) => s.active !== false).map((s) => {
                  const on = pickedStaff.includes(s.id);
                  return (
                    <button key={s.id} type="button" onClick={() => toggleStaff(s.id)} data-testid={`book-now-staff-${s.id}`}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${on ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}`}>
                      {s.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-600 mb-2">Repeat?</div>
            <div className="flex flex-wrap gap-2">
              {[
                { key: "", label: "One-time" },
                { key: "weekly", label: "Weekly" },
                { key: "bi-weekly", label: "Bi-weekly" },
                { key: "monthly", label: "Monthly" },
              ].map((opt) => {
                const on = recurrence === opt.key;
                return (
                  <button key={opt.key || "one"} type="button" onClick={() => setRecurrence(opt.key)} data-testid={`book-now-recur-${opt.key || "one"}`}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${on ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}`}>
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {recurrence && (
              <div className="mt-3 flex items-center gap-2 text-sm" data-testid="book-now-recur-months-row">
                <span className="text-firefox-deep/70">for</span>
                <input type="number" min={1} max={24} value={months} onChange={(e) => setMonths(e.target.value)} data-testid="book-now-recur-months"
                  className="w-20 px-3 py-1.5 rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none text-base" />
                <span className="text-firefox-deep/70">months{months > 1 ? "" : ""}</span>
                <span className="text-xs text-firefox-deep/55 ml-2">
                  ≈ {Math.min(52, Math.round(({"weekly":4.34,"bi-weekly":2.17,"monthly":1}[recurrence] || 0) * Number(months || 0)))} job{Number(months) === 1 ? "" : "s"}
                </span>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-sm select-none" data-testid="book-now-notify-label">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} data-testid="book-now-notify"
              className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
            <span className="text-firefox-deep/80">
              Notify the customer ({lead.email ? "email + SMS" : "SMS only"})
            </span>
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 p-5 border-t border-slate-200 bg-slate-50 rounded-b-xl">
          <button onClick={onClose} className="px-4 py-2 rounded-md text-sm font-semibold text-firefox-deep/70 hover:bg-slate-200">Cancel</button>
          <button onClick={submit} disabled={submitting} data-testid="book-now-submit"
            className="px-5 py-2 rounded-md text-sm font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white inline-flex items-center gap-2">
            <CalendarPlus size={14} /> {submitting ? "Booking…" : "Book & schedule"}
          </button>
        </div>
      </div>
    </div>
  );
}
