import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Calendar } from "@/components/ui/calendar";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTenant } from "@/context/TenantContext";
import { toast } from "sonner";
import { Layers, Building2, ChevronLeft, ChevronRight, Users, MapPin, Trash2, RepeatIcon, ExternalLink } from "lucide-react";
import { localDayKey, fmtLocalTime, localHour, toDatetimeLocalInput, toDateInput } from "@/lib/dates";
import { mapsSearchUrl } from "@/lib/maps";

/* -----------------------------------------------------------
 * Schedule with Day / Week / Month views + inline Edit / Assign.
 *  - Month: existing month calendar + selected-day job list
 *  - Week:  Mon→Sun grid, each cell lists that day's jobs
 *  - Day:   single-day vertical timeline with hour bands
 *  - Click any job → opens an Edit Job dialog with title, date/time,
 *    status, address, price and a multi-select of staff (techs).
 * ----------------------------------------------------------- */

const dayKey = (d) => localDayKey(d);

const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

const startOfWeek = (d) => {
  // Monday-first week
  const x = new Date(d);
  const dow = x.getDay(); // 0=Sun, 1=Mon ... 6=Sat
  const diff = (dow + 6) % 7; // days back to Monday
  x.setDate(x.getDate() - diff);
  x.setHours(0, 0, 0, 0);
  return x;
};

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const fmtTime = (iso) => fmtLocalTime(iso);

const STATUSES = ["scheduled", "in_progress", "completed", "cancelled"];

export default function Schedule() {
  const { tenants, activeTenant } = useTenant();
  const [jobs, setJobs] = useState([]);
  const [staff, setStaff] = useState([]);
  const [date, setDate] = useState(new Date());
  const [view, setView] = useState("month"); // "day" | "week" | "month"
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [editingJob, setEditingJob] = useState(null);

  const multiTenant = (tenants?.length || 0) > 1;

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    try {
      const url = showAll && multiTenant ? "/jobs/all-tenants" : "/jobs";
      const { data } = await api.get(url);
      setJobs(data || []);
    } catch {
      setJobs([]);
    } finally {
      setLoading(false);
    }
  }, [showAll, multiTenant]);

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  // Staff list — use all-tenants endpoint when viewing the combined schedule
  // so a SMW job clicked from the Scoop It workspace still has SMW staff
  // available in the assignment picker. Otherwise scope to active tenant only.
  useEffect(() => {
    const url = showAll && multiTenant ? "/staff/all-tenants" : "/staff";
    api.get(url).then((r) => setStaff(r.data || [])).catch(() => setStaff([]));
  }, [activeTenant?.id, showAll, multiTenant]);

  const decoratedJobs = useMemo(() => {
    if (showAll && multiTenant) return jobs;
    const color = activeTenant?.brand_color || "#FF6611";
    const name = activeTenant?.name || activeTenant?.business_name || "";
    return jobs.map((j) => ({ ...j, tenant_brand_color: j.tenant_brand_color || color, tenant_name: j.tenant_name || name }));
  }, [jobs, showAll, multiTenant, activeTenant]);

  const jobsByDay = useMemo(() => {
    const m = new Map();
    for (const j of decoratedJobs) {
      const k = localDayKey(j.scheduled_at);
      if (!k) continue;
      const arr = m.get(k) || [];
      arr.push(j);
      m.set(k, arr);
    }
    // sort each day by time
    for (const arr of m.values()) arr.sort((a, b) => (a.scheduled_at || "").localeCompare(b.scheduled_at || ""));
    return m;
  }, [decoratedJobs]);

  const hasJobsModifier = useMemo(() => {
    const dates = [];
    for (const k of jobsByDay.keys()) {
      const [y, mo, d] = k.split("-").map(Number);
      if (y && mo && d) dates.push(new Date(y, mo - 1, d));
    }
    return dates;
  }, [jobsByDay]);

  const tenantLegend = useMemo(() => {
    if (!(showAll && multiTenant)) return [];
    const seen = new Map();
    for (const j of decoratedJobs) {
      const tid = j.tenant_id;
      if (!tid || seen.has(tid)) continue;
      seen.set(tid, { id: tid, name: j.tenant_name, color: j.tenant_brand_color });
    }
    for (const t of tenants || []) {
      if (!seen.has(t.id)) {
        seen.set(t.id, { id: t.id, name: t.name || t.business_name || t.id, color: t.brand_color || "#FF6611" });
      }
    }
    return Array.from(seen.values());
  }, [decoratedJobs, showAll, multiTenant, tenants]);

  // ---- Navigation: prev/next step depends on the active view ----
  const step = (dir) => {
    if (view === "day") setDate((d) => addDays(d, dir));
    else if (view === "week") setDate((d) => addDays(d, 7 * dir));
    else setDate((d) => {
      const x = new Date(d);
      x.setMonth(x.getMonth() + dir);
      return x;
    });
  };

  // ---- Header label depends on view ----
  const headerLabel = useMemo(() => {
    if (view === "day") return date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    if (view === "week") {
      const start = startOfWeek(date);
      const end = addDays(start, 6);
      const sameMonth = start.getMonth() === end.getMonth();
      return sameMonth
        ? `${start.toLocaleDateString(undefined, { month: "long" })} ${start.getDate()}–${end.getDate()}, ${end.getFullYear()}`
        : `${start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${end.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
    }
    return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }, [view, date]);

  const staffById = useMemo(() => Object.fromEntries(staff.map((s) => [s.id, s])), [staff]);

  return (
    <div className="p-8 max-w-7xl mx-auto" data-testid="schedule-page">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <span className="label-eyebrow text-firefox-orange">Schedule</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">
            {showAll && multiTenant ? "All Schedules" : "Crew calendar"}
          </h1>
          <p className="text-sm text-firefox-deep/65 mt-1">
            {showAll && multiTenant
              ? "Combined view across every company — jobs are color-coded by brand."
              : `Showing ${activeTenant?.name || "your company"} only. Click any job to edit or assign staff.`}
          </p>
        </div>
        {multiTenant && (
          <label className="inline-flex items-center gap-3 cursor-pointer select-none px-4 py-2 rounded-lg border border-firefox-deep/15 bg-white" data-testid="schedule-all-companies-toggle">
            <Layers size={16} className="text-firefox-orange" />
            <span className="text-sm font-semibold text-firefox-deep">All companies</span>
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="accent-firefox-orange w-4 h-4 cursor-pointer" data-testid="schedule-all-companies-checkbox" />
          </label>
        )}
      </div>

      {showAll && multiTenant && tenantLegend.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3" data-testid="schedule-tenant-legend">
          {tenantLegend.map((t) => (
            <span key={t.id} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-firefox-deep/10 text-xs font-semibold text-firefox-deep">
              <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: t.color }} />
              {t.name}
            </span>
          ))}
        </div>
      )}

      {/* Toolbar: prev/next, today, view toggle */}
      <div className="mt-6 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <button onClick={() => step(-1)} className="w-8 h-8 rounded-md border border-firefox-deep/15 bg-white hover:bg-slate-50 inline-flex items-center justify-center" data-testid="schedule-prev"><ChevronLeft size={16} /></button>
          <button onClick={() => setDate(new Date())} className="px-3 h-8 rounded-md border border-firefox-deep/15 bg-white hover:bg-slate-50 text-sm font-semibold text-firefox-deep" data-testid="schedule-today">Today</button>
          <button onClick={() => step(1)} className="w-8 h-8 rounded-md border border-firefox-deep/15 bg-white hover:bg-slate-50 inline-flex items-center justify-center" data-testid="schedule-next"><ChevronRight size={16} /></button>
          <h2 className="ml-3 font-display font-bold text-lg text-firefox-deep">{headerLabel}</h2>
        </div>
        <div className="inline-flex rounded-lg border border-firefox-deep/15 bg-white overflow-hidden" data-testid="schedule-view-toggle">
          {["day", "week", "month"].map((v) => (
            <button key={v} onClick={() => setView(v)} data-testid={`schedule-view-${v}`}
              className={`px-4 h-8 text-xs font-bold uppercase tracking-wider transition ${view === v ? "bg-firefox-orange text-white" : "text-firefox-deep/70 hover:bg-slate-50"}`}>
              {v}
            </button>
          ))}
        </div>
      </div>

      {/* Views */}
      <div className="mt-4">
        {view === "month" && (
          <MonthView date={date} setDate={setDate} jobsByDay={jobsByDay} hasJobsModifier={hasJobsModifier} loading={loading} showAll={showAll} multiTenant={multiTenant} onEdit={setEditingJob} staffById={staffById} />
        )}
        {view === "week" && (
          <WeekView date={date} setDate={setDate} jobsByDay={jobsByDay} loading={loading} showAll={showAll} multiTenant={multiTenant} setView={setView} onEdit={setEditingJob} />
        )}
        {view === "day" && (
          <DayView date={date} jobsByDay={jobsByDay} loading={loading} showAll={showAll} multiTenant={multiTenant} onEdit={setEditingJob} staffById={staffById} />
        )}
      </div>

      <EditJobDialog
        job={editingJob}
        staff={staff}
        onClose={() => setEditingJob(null)}
        onSaved={() => { setEditingJob(null); fetchJobs(); }}
      />
    </div>
  );
}

/* -------------------- Month View (existing layout) -------------------- */
function MonthView({ date, setDate, jobsByDay, hasJobsModifier, loading, showAll, multiTenant, onEdit, staffById }) {
  const todayJobs = jobsByDay.get(dayKey(date)) || [];
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6" data-testid="schedule-month-view">
      <div className="rounded-xl border border-firefox-deep/10 bg-white p-4">
        <Calendar
          mode="single"
          selected={date}
          onSelect={(d) => d && setDate(d)}
          month={date}
          onMonthChange={(m) => setDate(m)}
          className="w-full"
          modifiers={{ hasJobs: hasJobsModifier }}
          modifiersClassNames={{ hasJobs: "schedule-day-with-jobs" }}
        />
        <style>{`
          .schedule-day-with-jobs { position: relative; font-weight: 700; }
          .schedule-day-with-jobs::after {
            content: ''; position: absolute; bottom: 4px; left: 50%;
            transform: translateX(-50%); width: 4px; height: 4px;
            border-radius: 50%; background: #FF6611;
          }
        `}</style>
      </div>
      <div className="lg:col-span-2 rounded-xl border border-firefox-deep/10 bg-white p-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 className="font-display font-bold text-lg text-firefox-deep">
            {date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </h3>
          <span className="text-xs font-semibold text-firefox-deep/55 uppercase tracking-widest">
            {loading ? "Loading…" : `${todayJobs.length} job${todayJobs.length === 1 ? "" : "s"}`}
          </span>
        </div>
        <div className="mt-5 space-y-3">
          {!loading && todayJobs.length === 0 && (
            <p className="text-firefox-deep/55 text-sm" data-testid="schedule-empty">
              No jobs scheduled for this day{showAll && multiTenant ? " across any company" : ""}.
            </p>
          )}
          {todayJobs.map((j) => <JobRow key={j.id} job={j} showAll={showAll} multiTenant={multiTenant} onEdit={onEdit} staffById={staffById} />)}
        </div>
      </div>
    </div>
  );
}

/* -------------------- Week View (7-column grid) -------------------- */
function WeekView({ date, jobsByDay, loading, showAll, multiTenant, setDate, setView, onEdit }) {
  const start = startOfWeek(date);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const today = new Date();
  return (
    <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden" data-testid="schedule-week-view">
      <div className="grid grid-cols-7 border-b border-firefox-deep/10 bg-slate-50">
        {days.map((d) => {
          const isToday = sameDay(d, today);
          const isSel = sameDay(d, date);
          return (
            <button
              key={d.toISOString()}
              onClick={() => { setDate(d); setView("day"); }}
              data-testid={`schedule-week-header-${dayKey(d)}`}
              className={`px-3 py-2.5 text-left border-r border-firefox-deep/10 last:border-r-0 transition hover:bg-white ${isSel ? "bg-white" : ""}`}
            >
              <div className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55">
                {d.toLocaleDateString(undefined, { weekday: "short" })}
              </div>
              <div className={`text-lg font-display font-black ${isToday ? "text-firefox-orange" : "text-firefox-deep"}`}>{d.getDate()}</div>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-7 min-h-[480px]">
        {days.map((d) => {
          const dayJobs = jobsByDay.get(dayKey(d)) || [];
          return (
            <div key={d.toISOString()} className="p-2 border-r border-firefox-deep/10 last:border-r-0 space-y-1.5 bg-white" data-testid={`schedule-week-col-${dayKey(d)}`}>
              {!loading && dayJobs.length === 0 && (
                <div className="text-[11px] text-firefox-deep/30 italic px-1 pt-2">—</div>
              )}
              {dayJobs.map((j) => {
                const wMaps = mapsSearchUrl(j.address, j.place_id);
                return (
                <div
                  key={j.id}
                  className="relative group"
                >
                  <button
                    onClick={() => onEdit && onEdit(j)}
                    data-testid={`schedule-week-job-${j.id}`}
                    className="w-full text-left p-2 rounded-md border border-firefox-deep/10 bg-white hover:shadow-sm hover:border-firefox-orange/40 transition"
                    style={{ borderLeft: `3px solid ${j.tenant_brand_color || "#FF6611"}` }}
                  >
                    <div className="text-[11px] font-bold text-firefox-blue">{fmtTime(j.scheduled_at) || "—"}</div>
                    <div className="text-xs font-semibold text-firefox-deep truncate pr-5">{j.title}</div>
                    <div className="text-[11px] text-firefox-deep/60 truncate">{j.customer_name}</div>
                    {j.work_order_no && (
                      <div
                        className="mt-0.5 font-mono text-[10px] text-firefox-deep/50 truncate"
                        data-testid={`schedule-week-job-${j.id}-wo`}
                      >
                        {j.work_order_no}
                      </div>
                    )}
                    {(j.staff_ids || []).length === 0 && (
                      <div className="text-[10px] font-bold uppercase tracking-widest mt-0.5 text-amber-600">Unassigned</div>
                    )}
                    {showAll && multiTenant && j.tenant_name && (
                      <div className="text-[10px] font-bold uppercase tracking-widest mt-0.5 truncate" style={{ color: j.tenant_brand_color || "#FF6611" }}>
                        {j.tenant_name}
                      </div>
                    )}
                  </button>
                  {wMaps && (
                    <a
                      href={wMaps}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      data-testid={`schedule-week-job-${j.id}-maps`}
                      aria-label="Open in Google Maps"
                      className="absolute top-1.5 right-1.5 w-5 h-5 inline-flex items-center justify-center rounded text-firefox-deep/40 hover:text-firefox-orange opacity-0 group-hover:opacity-100 transition"
                    >
                      <MapPin size={11} />
                    </a>
                  )}
                </div>
              );})}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------- Day View (vertical hourly timeline) -------------------- */
function hourLabel(h) {
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  return h > 12 ? `${h - 12} PM` : `${h} AM`;
}

function DayView({ date, jobsByDay, loading, showAll, multiTenant, onEdit, staffById }) {
  const dayJobs = useMemo(() => jobsByDay.get(dayKey(date)) || [], [jobsByDay, date]);
  // Bucket by local-time hour (0..23) so the UTC-stored time renders in EDT/local.
  const byHour = useMemo(() => {
    const m = new Map();
    for (const j of dayJobs) {
      const h = localHour(j.scheduled_at);
      const key = h === null ? "?" : h;
      const arr = m.get(key) || [];
      arr.push(j);
      m.set(key, arr);
    }
    return m;
  }, [dayJobs]);

  // Working day hours: 7am → 7pm by default, but show any hour that has a job too
  const baseHours = Array.from({ length: 13 }, (_, i) => 7 + i); // 7..19
  const extraHours = Array.from(byHour.keys()).filter((h) => typeof h === "number" && !baseHours.includes(h)).sort((a, b) => a - b);
  const hours = [...new Set([...extraHours.filter((h) => h < 7), ...baseHours, ...extraHours.filter((h) => h > 19)])].sort((a, b) => a - b);

  const unscheduled = byHour.get("?") || [];

  return (
    <div className="rounded-xl border border-firefox-deep/10 bg-white p-6" data-testid="schedule-day-view">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display font-bold text-lg text-firefox-deep">
          {date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
        </h3>
        <span className="text-xs font-semibold text-firefox-deep/55 uppercase tracking-widest">
          {loading ? "Loading…" : `${dayJobs.length} job${dayJobs.length === 1 ? "" : "s"}`}
        </span>
      </div>
      {!loading && dayJobs.length === 0 && (
        <p className="text-firefox-deep/55 text-sm py-8 text-center" data-testid="schedule-empty">
          No jobs scheduled for this day{showAll && multiTenant ? " across any company" : ""}.
        </p>
      )}
      {dayJobs.length > 0 && (
        <div className="divide-y divide-firefox-deep/10">
          {hours.map((h) => {
            const jobs = byHour.get(h) || [];
            const ampm = hourLabel(h);
            return (
              <div key={h} className="grid grid-cols-[80px_1fr] gap-4 py-3 min-h-[48px]" data-testid={`schedule-day-hour-${h}`}>
                <div className="text-xs font-bold uppercase tracking-widest text-firefox-deep/40 pt-1">{ampm}</div>
                <div className="space-y-2">
                  {jobs.length === 0 && <div className="text-[11px] text-firefox-deep/20 italic">—</div>}
                  {jobs.map((j) => <JobRow key={j.id} job={j} showAll={showAll} multiTenant={multiTenant} dense onEdit={onEdit} staffById={staffById} />)}
                </div>
              </div>
            );
          })}
          {unscheduled.length > 0 && (
            <div className="grid grid-cols-[80px_1fr] gap-4 py-3">
              <div className="text-xs font-bold uppercase tracking-widest text-firefox-deep/40">No time</div>
              <div className="space-y-2">
                {unscheduled.map((j) => <JobRow key={j.id} job={j} showAll={showAll} multiTenant={multiTenant} dense onEdit={onEdit} staffById={staffById} />)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------- Shared row -------------------- */
function JobRow({ job, showAll, multiTenant, dense = false, onEdit, staffById = {} }) {
  const assigned = (job.staff_ids || []).map((sid) => staffById[sid]).filter(Boolean);
  const mapsHref = mapsSearchUrl(job.address, job.place_id);
  const openMaps = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (mapsHref) window.open(mapsHref, "_blank", "noopener,noreferrer");
  };
  return (
    <button
      type="button"
      onClick={() => onEdit && onEdit(job)}
      className={`w-full text-left flex items-start gap-4 ${dense ? "p-2.5" : "p-4"} rounded-lg border border-firefox-deep/10 transition hover:border-firefox-orange/40 hover:shadow-sm`}
      data-testid={`schedule-job-${job.id}`}
    >
      <div className="w-2 self-stretch min-h-[2.5rem] rounded-full" style={{ background: job.tenant_brand_color || "#FF6611" }} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <div className="font-display font-bold text-firefox-deep truncate">{job.title}</div>
          {job.work_order_no && (
            <span
              className="font-mono text-[10px] font-bold tracking-tight text-firefox-deep/55 bg-firefox-deep/[0.06] border border-firefox-deep/10 rounded px-1.5 py-0.5 whitespace-nowrap shrink-0"
              data-testid={`schedule-job-${job.id}-wo`}
            >
              {job.work_order_no}
            </span>
          )}
        </div>
        <div className="text-sm text-firefox-deep/65 truncate">
          {job.customer_id ? (
            <Link to={`/dashboard/customers/${job.customer_id}`} onClick={(e) => e.stopPropagation()} className="hover:underline decoration-firefox-orange/60 font-medium" data-testid={`schedule-job-${job.id}-customer`}>
              {job.customer_name}
            </Link>
          ) : (
            <span>{job.customer_name}</span>
          )}
          {job.address ? ` · ${job.address}` : ""}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {assigned.length > 0 ? assigned.map((s) => (
            <span key={s.id} style={{ background: s.color }} className="inline-block text-white text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full">{s.name}</span>
          )) : (
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-600">Unassigned</span>
          )}
          {showAll && multiTenant && job.tenant_name && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest" style={{ color: job.tenant_brand_color || "#FF6611" }}>
              <Building2 size={11} /> {job.tenant_name}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {mapsHref && (
          <span
            role="button"
            tabIndex={0}
            onClick={openMaps}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") openMaps(e); }}
            data-testid={`schedule-job-${job.id}-maps`}
            aria-label="Open in Google Maps"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-firefox-deep/10 text-firefox-deep/60 hover:text-firefox-orange hover:border-firefox-orange/40 transition"
          >
            <MapPin size={14} />
          </span>
        )}
        <div className="text-sm font-semibold text-firefox-blue">{fmtTime(job.scheduled_at)}</div>
      </div>
    </button>
  );
}

/* -------------------- Edit Job dialog -------------------- */
function EditJobDialog({ job, staff, onClose, onSaved }) {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [customers, setCustomers] = useState([]);

  useEffect(() => {
    if (!job) return;
    const headers = job.tenant_id ? { "X-Tenant-Id": job.tenant_id } : undefined;
    api.get("/customers", { headers })
      .then((r) => setCustomers(Array.isArray(r.data) ? r.data : []))
      .catch(() => setCustomers([]));
  }, [job]);

  useEffect(() => {
    if (!job) { setForm(null); return; }
    setForm({
      title: job.title || "",
      customer_id: job.customer_id || "",
      customer_name: job.customer_name || "",
      description: job.description || "",
      scheduled_at: toDatetimeLocalInput(job.scheduled_at),
      status: job.status || "scheduled",
      price: job.price ?? 0,
      address: job.address || "",
      service_address: job.service_address || null,
      service_address_key: job.service_address_key || "",
      staff_ids: Array.isArray(job.staff_ids) ? [...job.staff_ids] : [],
      recurrence: job.recurrence || "none",
      recurrence_until: toDateInput(job.recurrence_until),
      lead_id: job.lead_id || "",
      line_items: job.line_items || [],
    });
  }, [job]);

  if (!job || !form) {
    return (
      <Dialog open={false} onOpenChange={(v) => !v && onClose()}>
        <DialogContent />
      </Dialog>
    );
  }

  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));
  const toggleStaff = (sid) => setForm((f) => ({
    ...f,
    staff_ids: (f.staff_ids || []).includes(sid)
      ? f.staff_ids.filter((x) => x !== sid)
      : [...(f.staff_ids || []), sid],
  }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    const payload = { ...form, price: parseFloat(form.price) || 0 };
    if (payload.scheduled_at && payload.scheduled_at.length === 16) {
      payload.scheduled_at = new Date(payload.scheduled_at).toISOString();
    }
    if (payload.recurrence_until && payload.recurrence_until.length === 10) {
      payload.recurrence_until = new Date(payload.recurrence_until + "T23:59:59").toISOString();
    }
    if (payload.recurrence === "none") payload.recurrence_until = "";
    try {
      await api.put(`/jobs/${job.id}`, payload);
      toast.success("Job updated");
      onSaved && onSaved();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Delete this job? All future recurring occurrences will also be deleted.")) return;
    setRemoving(true);
    try {
      await api.delete(`/jobs/${job.id}`);
      toast.success("Deleted");
      onSaved && onSaved();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Delete failed");
    } finally {
      setRemoving(false);
    }
  };

  // Only show staff scoped to the job's tenant when we know it.
  const eligibleStaff = job.tenant_id
    ? staff.filter((s) => !s.tenant_id || s.tenant_id === job.tenant_id)
    : staff;

  return (
    <Dialog open={!!job} onOpenChange={(v) => !v && onClose()}>
      <DialogContent data-testid="schedule-edit-job-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: job.tenant_brand_color || "#FF6611" }} />
            Edit job
            {job.tenant_name && (
              <span className="text-xs font-bold uppercase tracking-widest" style={{ color: job.tenant_brand_color || "#FF6611" }}>
                · {job.tenant_name}
              </span>
            )}
            {job.parent_job_id && (
              <span className="text-[10px] font-semibold uppercase tracking-widest text-firefox-deep/55 inline-flex items-center gap-1">
                <RepeatIcon size={11} /> occurrence
              </span>
            )}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
          <div>
            <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Title</label>
            <input required value={form.title} onChange={upd("title")} data-testid="schedule-edit-title"
              className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Customer</label>
              {form.customer_id && (
                <Link to={`/dashboard/customers/${form.customer_id}`} data-testid="schedule-edit-customer-profile-link"
                  className="text-[11px] font-bold uppercase tracking-widest text-firefox-blue hover:text-firefox-orange inline-flex items-center gap-1">
                  Open profile <ExternalLink size={11} />
                </Link>
              )}
            </div>
            <CustomerPicker
              customers={customers}
              value={form.customer_name}
              customerId={form.customer_id}
              onChange={(v) => setForm((s) => ({ ...s, customer_name: v, customer_id: "" }))}
              onPick={(c) => {
                const businessName = c.business_name || c.name;
                const newAddr = !form.address && c.address ? c.address : form.address;
                setForm((s) => ({ ...s, customer_id: c.id, customer_name: businessName, address: newAddr }));
              }}
            />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Scheduled date &amp; time</label>
            <input type="datetime-local" value={form.scheduled_at} onChange={upd("scheduled_at")} data-testid="schedule-edit-when"
              className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60 inline-flex items-center gap-1"><MapPin size={12} /> Address</label>
              {form.address && (
                <a
                  href={mapsSearchUrl(form.address, job.place_id)}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="schedule-edit-open-maps"
                  className="text-[11px] font-bold uppercase tracking-widest text-firefox-blue hover:text-firefox-orange inline-flex items-center gap-1"
                >
                  <ExternalLink size={11} /> Open in Google Maps
                </a>
              )}
            </div>
            <input value={form.address} onChange={upd("address")} data-testid="schedule-edit-address"
              className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Price ($)</label>
              <input type="number" step="0.01" value={form.price} onChange={upd("price")} data-testid="schedule-edit-price"
                className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Status</label>
              <select value={form.status} onChange={upd("status")} data-testid="schedule-edit-status"
                className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white">
                {STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60 inline-flex items-center gap-1"><Users size={12} /> Assign staff</label>
            {eligibleStaff.length === 0 ? (
              <p className="text-xs text-firefox-deep/50 mt-1.5">No staff yet. Add crew under Staff.</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2" data-testid="schedule-edit-staff-picker">
                {eligibleStaff.map((s) => {
                  const on = (form.staff_ids || []).includes(s.id);
                  return (
                    <button key={s.id} type="button" onClick={() => toggleStaff(s.id)} data-testid={`schedule-edit-staff-${s.id}`}
                      style={on ? { background: s.color, color: "white", borderColor: s.color } : {}}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border-2 transition ${on ? "" : "border-firefox-deep/15 text-firefox-deep/70 hover:border-firefox-orange"}`}>
                      {s.name}{s.role && s.role !== "Tech" ? ` · ${s.role}` : ""}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-widest text-firefox-deep/60">Notes</label>
            <textarea rows={3} value={form.description} onChange={upd("description")} data-testid="schedule-edit-notes"
              className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button type="button" onClick={remove} disabled={removing || saving} data-testid="schedule-edit-delete"
              className="px-3 py-2.5 rounded-md border border-destructive/30 text-destructive hover:bg-destructive/5 inline-flex items-center gap-2 text-sm font-semibold disabled:opacity-60">
              <Trash2 size={14} /> {removing ? "Deleting…" : "Delete"}
            </button>
            <div className="flex-1" />
            <button type="button" onClick={onClose} disabled={saving || removing}
              className="px-4 py-2.5 rounded-md border border-firefox-deep/15 text-firefox-deep/70 hover:bg-slate-50 text-sm font-semibold disabled:opacity-60">
              Cancel
            </button>
            <button type="submit" disabled={saving || removing} data-testid="schedule-edit-save"
              className="btn-primary px-5 py-2.5 rounded-md font-bold disabled:opacity-60">
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------- Customer picker (combobox) --------------------
 * Lets the admin link a freeform "customer_name" on an existing job to a
 * real Customer record. Typing filters suggestions; clicking a suggestion
 * fills the field AND sets customer_id (so the "Open profile" link and
 * downstream linkage activate). Freeform text still saves cleanly.
 * --------------------------------------------------------------------- */
function CustomerPicker({ customers, value, customerId, onChange, onPick }) {
  const [open, setOpen] = useState(false);
  const [focusedIdx, setFocusedIdx] = useState(-1);
  // `search` decouples the dropdown filter from the on-field freeform text.
  // Focus → reset search to "" so the dropdown shows top customers regardless
  // of whatever name was already typed on the job. Typing updates both
  // search (for filter) and value (so user can keep typing freeform if they
  // don't find a match).
  const [search, setSearch] = useState("");

  const matches = useMemo(() => {
    const q = (search || "").trim().toLowerCase();
    if (!q) return customers.slice(0, 12);
    return customers.filter((c) => {
      const hay = [c.business_name, c.name, c.email, c.phone].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    }).slice(0, 12);
  }, [customers, search]);

  const isLinked = !!customerId;

  return (
    <div className="relative mt-1.5" data-testid="schedule-edit-customer-picker">
      <input
        value={value || ""}
        onChange={(e) => { onChange(e.target.value); setSearch(e.target.value); setOpen(true); setFocusedIdx(-1); }}
        onFocus={() => { setSearch(""); setOpen(true); }}
        onBlur={() => setTimeout(() => setOpen(false), 200)}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setFocusedIdx((i) => Math.min(i + 1, matches.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setFocusedIdx((i) => Math.max(i - 1, 0)); }
          else if (e.key === "Enter" && focusedIdx >= 0) { e.preventDefault(); const c = matches[focusedIdx]; if (c) { onPick(c); setOpen(false); } }
          else if (e.key === "Escape") { setOpen(false); }
        }}
        data-testid="schedule-edit-customer"
        placeholder="Type a name or pick from list…"
        className={`w-full px-3 py-2.5 rounded-md border ${isLinked ? "border-firefox-orange/45 bg-firefox-orange/[0.03]" : "border-firefox-deep/15"}`}
      />
      {isLinked && (
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-firefox-orange bg-white px-1.5 py-0.5 rounded border border-firefox-orange/30 pointer-events-none">Linked</span>
      )}
      {open && (
        <div
          className="absolute z-30 left-0 right-0 mt-1 bg-white border border-firefox-deep/15 rounded-md shadow-lg max-h-72 overflow-auto"
          data-testid="schedule-edit-customer-options"
          onMouseDown={(e) => e.preventDefault()}
        >
          {customers.length === 0 ? (
            <div className="px-3 py-4 text-xs text-firefox-deep/55">No customers loaded yet…</div>
          ) : matches.length === 0 ? (
            <div className="px-3 py-3 text-xs text-firefox-deep/55">
              No customer matches the current text.<br />
              <span className="text-firefox-deep/40">Clear the field and type a new name — or save as freeform.</span>
            </div>
          ) : matches.map((c, i) => {
            const primary = c.business_name || c.name;
            const sub = c.business_name && c.name ? c.name : (c.email || c.phone || "");
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => { onPick(c); setOpen(false); }}
                data-testid={`schedule-edit-customer-option-${c.id}`}
                className={`w-full text-left px-3 py-2 text-sm transition ${focusedIdx === i ? "bg-firefox-orange/10" : "hover:bg-slate-50"}`}
              >
                <div className="font-semibold text-firefox-deep truncate">{primary}</div>
                {sub && <div className="text-xs text-firefox-deep/55 truncate">{sub}</div>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

