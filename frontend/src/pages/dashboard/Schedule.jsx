import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { Calendar } from "@/components/ui/calendar";
import { useTenant } from "@/context/TenantContext";
import { Layers, Building2 } from "lucide-react";

const dayKey = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export default function Schedule() {
  const { tenants, activeTenant } = useTenant();
  const [jobs, setJobs] = useState([]);
  const [date, setDate] = useState(new Date());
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

  // Decorate jobs with their tenant brand color (single-tenant view falls back to active tenant)
  const decoratedJobs = useMemo(() => {
    if (showAll && multiTenant) return jobs;
    const color = activeTenant?.brand_color || "#FF6611";
    const name = activeTenant?.name || activeTenant?.business_name || "";
    return jobs.map((j) => ({ ...j, tenant_brand_color: j.tenant_brand_color || color, tenant_name: j.tenant_name || name }));
  }, [jobs, showAll, multiTenant, activeTenant]);

  // Calendar day modifiers — paint a tiny indicator on days that have a job
  const jobsByDay = useMemo(() => {
    const m = new Map();
    for (const j of decoratedJobs) {
      const k = (j.scheduled_at || "").slice(0, 10);
      if (!k) continue;
      const arr = m.get(k) || [];
      arr.push(j);
      m.set(k, arr);
    }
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

  const todayJobs = (jobsByDay.get(dayKey(date)) || []).sort((a, b) =>
    (a.scheduled_at || "").localeCompare(b.scheduled_at || "")
  );

  // Group tenants visible in the data for the legend
  const tenantLegend = useMemo(() => {
    if (!(showAll && multiTenant)) return [];
    const seen = new Map();
    for (const j of decoratedJobs) {
      const tid = j.tenant_id;
      if (!tid || seen.has(tid)) continue;
      seen.set(tid, { id: tid, name: j.tenant_name, color: j.tenant_brand_color });
    }
    // Also include tenants the user can see even if they have no jobs yet (so the toggle feels honest)
    for (const t of tenants || []) {
      if (!seen.has(t.id)) {
        seen.set(t.id, { id: t.id, name: t.name || t.business_name || t.id, color: t.brand_color || "#FF6611" });
      }
    }
    return Array.from(seen.values());
  }, [decoratedJobs, showAll, multiTenant, tenants]);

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
          <label
            className="inline-flex items-center gap-3 cursor-pointer select-none px-4 py-2 rounded-lg border border-firefox-deep/15 bg-white"
            data-testid="schedule-all-companies-toggle"
          >
            <Layers size={16} className="text-firefox-orange" />
            <span className="text-sm font-semibold text-firefox-deep">All companies</span>
            <input
              type="checkbox"
              checked={showAll}
              onChange={(e) => setShowAll(e.target.checked)}
              className="accent-firefox-orange w-4 h-4 cursor-pointer"
              data-testid="schedule-all-companies-checkbox"
            />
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

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl border border-firefox-deep/10 bg-white p-4">
          <Calendar
            mode="single"
            selected={date}
            onSelect={(d) => d && setDate(d)}
            className="w-full"
            modifiers={{ hasJobs: hasJobsModifier }}
            modifiersClassNames={{ hasJobs: "schedule-day-with-jobs" }}
          />
          <style>{`
            .schedule-day-with-jobs {
              position: relative;
              font-weight: 700;
            }
            .schedule-day-with-jobs::after {
              content: '';
              position: absolute;
              bottom: 4px;
              left: 50%;
              transform: translateX(-50%);
              width: 4px;
              height: 4px;
              border-radius: 50%;
              background: #FF6611;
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
            {todayJobs.map((j) => (
              <div
                key={j.id}
                className="flex items-start gap-4 p-4 rounded-lg border border-firefox-deep/10 transition hover:border-firefox-deep/25"
                data-testid={`schedule-job-${j.id}`}
              >
                <div
                  className="w-2 self-stretch min-h-[3rem] rounded-full"
                  style={{ background: j.tenant_brand_color || "#FF6611" }}
                />
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-firefox-deep truncate">{j.title}</div>
                  <div className="text-sm text-firefox-deep/65 truncate">{j.customer_name} · {j.address}</div>
                  {showAll && multiTenant && j.tenant_name && (
                    <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest" style={{ color: j.tenant_brand_color || "#FF6611" }}>
                      <Building2 size={11} /> {j.tenant_name}
                    </div>
                  )}
                </div>
                <div className="text-sm font-semibold text-firefox-blue shrink-0">{(j.scheduled_at || "").slice(11, 16)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
