import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { Calendar } from "@/components/ui/calendar";
import { useTenant } from "@/context/TenantContext";
import { Layers, Building2, ChevronLeft, ChevronRight } from "lucide-react";

/* -----------------------------------------------------------
 * Schedule with Day / Week / Month views.
 *  - Month: existing month calendar + selected-day job list
 *  - Week:  Mon→Sun grid, each cell lists that day's jobs
 *  - Day:   single-day vertical timeline with hour bands
 * All three pull from the same `jobs` state (single-tenant or all-tenants).
 * ----------------------------------------------------------- */

const dayKey = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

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

const fmtTime = (iso) => (iso || "").slice(11, 16);

export default function Schedule() {
  const { tenants, activeTenant } = useTenant();
  const [jobs, setJobs] = useState([]);
  const [date, setDate] = useState(new Date());
  const [view, setView] = useState("month"); // "day" | "week" | "month"
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(false);

  const multiTenant = (tenants?.length || 0) > 1;

  useEffect(() => {
    let cancelled = false;
    const fetchJobs = async () => {
      setLoading(true);
      try {
        const url = showAll && multiTenant ? "/jobs/all-tenants" : "/jobs";
        const { data } = await api.get(url);
        if (!cancelled) setJobs(data || []);
      } catch {
        if (!cancelled) setJobs([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchJobs();
    return () => { cancelled = true; };
  }, [showAll, multiTenant]);

  const decoratedJobs = useMemo(() => {
    if (showAll && multiTenant) return jobs;
    const color = activeTenant?.brand_color || "#FF6611";
    const name = activeTenant?.name || activeTenant?.business_name || "";
    return jobs.map((j) => ({ ...j, tenant_brand_color: j.tenant_brand_color || color, tenant_name: j.tenant_name || name }));
  }, [jobs, showAll, multiTenant, activeTenant]);

  const jobsByDay = useMemo(() => {
    const m = new Map();
    for (const j of decoratedJobs) {
      const k = (j.scheduled_at || "").slice(0, 10);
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
              : `Showing ${activeTenant?.name || "your company"} only.`}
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
          <MonthView date={date} setDate={setDate} jobsByDay={jobsByDay} hasJobsModifier={hasJobsModifier} loading={loading} showAll={showAll} multiTenant={multiTenant} />
        )}
        {view === "week" && (
          <WeekView date={date} setDate={setDate} jobsByDay={jobsByDay} loading={loading} showAll={showAll} multiTenant={multiTenant} setView={setView} />
        )}
        {view === "day" && (
          <DayView date={date} jobsByDay={jobsByDay} loading={loading} showAll={showAll} multiTenant={multiTenant} />
        )}
      </div>
    </div>
  );
}

/* -------------------- Month View (existing layout) -------------------- */
function MonthView({ date, setDate, jobsByDay, hasJobsModifier, loading, showAll, multiTenant }) {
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
          {todayJobs.map((j) => <JobRow key={j.id} job={j} showAll={showAll} multiTenant={multiTenant} />)}
        </div>
      </div>
    </div>
  );
}

/* -------------------- Week View (7-column grid) -------------------- */
function WeekView({ date, setDate, jobsByDay, loading, showAll, multiTenant, setView }) {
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
              {dayJobs.map((j) => (
                <button
                  key={j.id}
                  onClick={() => setDate(new Date(j.scheduled_at))}
                  data-testid={`schedule-week-job-${j.id}`}
                  className="w-full text-left p-2 rounded-md border border-firefox-deep/10 bg-white hover:shadow-sm transition"
                  style={{ borderLeft: `3px solid ${j.tenant_brand_color || "#FF6611"}` }}
                >
                  <div className="text-[11px] font-bold text-firefox-blue">{fmtTime(j.scheduled_at) || "—"}</div>
                  <div className="text-xs font-semibold text-firefox-deep truncate">{j.title}</div>
                  <div className="text-[11px] text-firefox-deep/60 truncate">{j.customer_name}</div>
                  {showAll && multiTenant && j.tenant_name && (
                    <div className="text-[10px] font-bold uppercase tracking-widest mt-0.5 truncate" style={{ color: j.tenant_brand_color || "#FF6611" }}>
                      {j.tenant_name}
                    </div>
                  )}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------- Day View (vertical hourly timeline) -------------------- */
function DayView({ date, jobsByDay, loading, showAll, multiTenant }) {
  const dayJobs = jobsByDay.get(dayKey(date)) || [];
  // Bucket by hour (0..23)
  const byHour = useMemo(() => {
    const m = new Map();
    for (const j of dayJobs) {
      const h = parseInt((j.scheduled_at || "").slice(11, 13), 10);
      const key = isNaN(h) ? "?" : h;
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
            const ampm = h === 0 ? "12 AM" : h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`;
            return (
              <div key={h} className="grid grid-cols-[80px_1fr] gap-4 py-3 min-h-[48px]" data-testid={`schedule-day-hour-${h}`}>
                <div className="text-xs font-bold uppercase tracking-widest text-firefox-deep/40 pt-1">{ampm}</div>
                <div className="space-y-2">
                  {jobs.length === 0 && <div className="text-[11px] text-firefox-deep/20 italic">—</div>}
                  {jobs.map((j) => <JobRow key={j.id} job={j} showAll={showAll} multiTenant={multiTenant} dense />)}
                </div>
              </div>
            );
          })}
          {unscheduled.length > 0 && (
            <div className="grid grid-cols-[80px_1fr] gap-4 py-3">
              <div className="text-xs font-bold uppercase tracking-widest text-firefox-deep/40">No time</div>
              <div className="space-y-2">
                {unscheduled.map((j) => <JobRow key={j.id} job={j} showAll={showAll} multiTenant={multiTenant} dense />)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------- Shared row -------------------- */
function JobRow({ job, showAll, multiTenant, dense = false }) {
  return (
    <div
      className={`flex items-start gap-4 ${dense ? "p-2.5" : "p-4"} rounded-lg border border-firefox-deep/10 transition hover:border-firefox-deep/25`}
      data-testid={`schedule-job-${job.id}`}
    >
      <div className="w-2 self-stretch min-h-[2.5rem] rounded-full" style={{ background: job.tenant_brand_color || "#FF6611" }} />
      <div className="flex-1 min-w-0">
        <div className="font-display font-bold text-firefox-deep truncate">{job.title}</div>
        <div className="text-sm text-firefox-deep/65 truncate">{job.customer_name}{job.address ? ` · ${job.address}` : ""}</div>
        {showAll && multiTenant && job.tenant_name && (
          <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest" style={{ color: job.tenant_brand_color || "#FF6611" }}>
            <Building2 size={11} /> {job.tenant_name}
          </div>
        )}
      </div>
      <div className="text-sm font-semibold text-firefox-blue shrink-0">{fmtTime(job.scheduled_at)}</div>
    </div>
  );
}
