import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Clock, Camera, CheckCircle2, Phone, MapPin, ChevronRight, Play, Square, LogOut, Building2, ClipboardList, Navigation, Send } from "lucide-react";
import { localDayKey, fmtLocalTime, fmtLocalDate } from "@/lib/dates";
import { mapsDirectionsUrl } from "@/lib/maps";

/* PWA shell: register manifest + service worker once when any tech page mounts. */
function useTechPwa() {
  useEffect(() => {
    // Inject manifest link (Helmet doesn't always handle <link rel="manifest"> reliably
    // because CRA's webpack copies index.html before this runs).
    const id = "tech-manifest-link";
    if (!document.getElementById(id)) {
      const link = document.createElement("link");
      link.id = id;
      link.rel = "manifest";
      link.href = "/tech-manifest.json";
      document.head.appendChild(link);
    }
    const themeId = "tech-theme-color";
    if (!document.getElementById(themeId)) {
      const m = document.createElement("meta");
      m.id = themeId;
      m.name = "theme-color";
      m.content = "#0f172a";
      document.head.appendChild(m);
    }
    // Register the tech-only service worker (scoped to /tech/).
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/tech-sw.js", { scope: "/tech/" })
        .catch(() => { /* offline shell is best-effort */ });
    }
  }, []);
}

const fmtTime = (iso) => fmtLocalTime(iso) || "—";
const fmtDate = (iso) => fmtLocalDate(iso) || "—";

function TechShell({ children, title, back }) {
  useTechPwa();
  return (
    <div className="min-h-screen bg-slate-50" data-testid="tech-shell">
      <Helmet><title>{`${title} · Field Tech`}</title></Helmet>
      <header className="bg-slate-900 text-white px-4 py-3 sticky top-0 z-40 flex items-center gap-3 shadow-md">
        {back && <Link to={back} className="text-white/80 hover:text-white" data-testid="tech-back">←</Link>}
        <h1 className="font-bold text-lg flex-1">{title}</h1>
      </header>
      <main className="pb-24">{children}</main>
    </div>
  );
}

export function TechLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post("/auth/login", { email: email.trim(), password });
      localStorage.setItem("access_token", data.access_token);
      // Verify they're linked to a staff profile
      await api.get("/tech/me");
      nav("/tech/today");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Login failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center px-6" data-testid="tech-login">
      <Helmet><title>Tech Login</title></Helmet>
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="text-5xl mb-2">🛠️</div>
          <h1 className="font-extrabold text-3xl">Field Tech</h1>
          <p className="text-slate-400 text-sm mt-1">Sign in to see today&apos;s jobs</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <input type="email" placeholder="your@email.com" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="tech-login-email"
            className="w-full px-4 py-3.5 rounded-lg bg-slate-800 border-2 border-slate-700 focus:border-emerald-500 focus:outline-none text-base" />
          <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required data-testid="tech-login-password"
            className="w-full px-4 py-3.5 rounded-lg bg-slate-800 border-2 border-slate-700 focus:border-emerald-500 focus:outline-none text-base" />
          <button type="submit" disabled={busy} data-testid="tech-login-submit"
            className="w-full py-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 font-bold text-base">
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}

export function TechToday() {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState(null);
  const [day, setDay] = useState(null);
  const [view, setView] = useState("day");
  const nav = useNavigate();

  const load = useCallback(async () => {
    try {
      const [meR, jobsR, dayR] = await Promise.all([
        api.get("/tech/me"),
        api.get("/tech/my-schedule"),
        api.get("/tech/day-timer/status"),
      ]);
      setMe(meR.data);
      setJobs(jobsR.data);
      setDay(dayR.data && dayR.data.id ? dayR.data : null);
    } catch (e) {
      if (e.response?.status === 401 || e.response?.status === 403) {
        nav("/tech/login");
      } else {
        toast.error("Could not load schedule");
      }
    } finally {
      setLoading(false);
    }
  }, [nav]);

  useEffect(() => { load(); }, [load]);

  const toggleDayTimer = async () => {
    try {
      if (day && !day.ended_at) {
        await api.post("/tech/day-timer/stop");
        toast.success("Day clocked out");
      } else {
        await api.post("/tech/day-timer/start");
        toast.success("Day started");
      }
      load();
    } catch {
      toast.error("Could not toggle day timer");
    }
  };

  const logout = () => {
    localStorage.removeItem("access_token");
    nav("/tech/login");
  };

  const today = localDayKey(new Date());
  const todayJobs = useMemo(() => jobs.filter((j) => localDayKey(j.scheduled_at) === today), [jobs, today]);
  const upcoming = useMemo(() => jobs.filter((j) => localDayKey(j.scheduled_at) > today), [jobs, today]);

  // Week / Month bucketing for the view switcher below
  const dayKey = (d) => localDayKey(d);
  const todayDt = new Date();
  todayDt.setHours(0, 0, 0, 0);
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(todayDt); d.setDate(d.getDate() + i); return d;
  });
  const monthEnd = new Date(todayDt); monthEnd.setDate(monthEnd.getDate() + 30);
  const monthJobs = useMemo(() => jobs
    .filter((j) => {
      const k = localDayKey(j.scheduled_at);
      return k >= today && k <= dayKey(monthEnd);
    }), [jobs, today]); // eslint-disable-line react-hooks/exhaustive-deps -- dayKey/monthEnd derive from `today`
  // Group monthJobs by ISO week-start (Monday) for the Month view
  const startOfWeekKey = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    d.setHours(0, 0, 0, 0);
    const dow = d.getDay();
    const back = (dow + 6) % 7;
    d.setDate(d.getDate() - back);
    return dayKey(d);
  };
  const monthByWeek = new Map();
  for (const j of monthJobs) {
    const wk = startOfWeekKey(j.scheduled_at);
    if (!wk) continue;
    const arr = monthByWeek.get(wk) || [];
    arr.push(j);
    monthByWeek.set(wk, arr);
  }

  return (
    <TechShell title={me ? `Hi, ${me.name?.split(" ")[0] || "Tech"}` : "Schedule"}>
      <div className="p-4 space-y-4">
        {/* Day timer card */}
        <div className="rounded-xl bg-white shadow-sm border border-slate-200 p-4 flex items-center justify-between gap-3" data-testid="tech-day-timer">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-slate-500">Day Timer</div>
            <div className="font-extrabold text-xl text-slate-900">
              {day && !day.ended_at ? `Started ${fmtTime(day.started_at)}` : "Not started"}
            </div>
          </div>
          <button onClick={toggleDayTimer} data-testid="tech-day-toggle"
            className={`px-5 py-3 rounded-lg font-bold text-white flex items-center gap-2 ${day && !day.ended_at ? "bg-rose-600 hover:bg-rose-700" : "bg-emerald-600 hover:bg-emerald-700"}`}>
            {day && !day.ended_at ? <><Square size={16} /> End Day</> : <><Play size={16} /> Start Day</>}
          </button>
        </div>

        {/* View switcher: Day / Week / Month */}
        <div className="grid grid-cols-3 rounded-xl overflow-hidden border border-slate-200 bg-white" data-testid="tech-view-switcher">
          {["day", "week", "month"].map((v) => (
            <button key={v} onClick={() => setView(v)} data-testid={`tech-view-${v}`}
              className={`py-2.5 text-xs font-bold uppercase tracking-wider transition ${view === v ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
              {v}
            </button>
          ))}
        </div>

        {/* DAY view (today + upcoming, original layout) */}
        {view === "day" && (
          <>
            <div data-testid="tech-day-section">
              <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 mt-2">Today ({todayJobs.length})</div>
              {loading && <div className="text-slate-500 text-sm p-4">Loading…</div>}
              {!loading && todayJobs.length === 0 && <div className="text-slate-500 text-sm p-4 bg-white rounded-xl border border-slate-200">No jobs scheduled today.</div>}
              <div className="space-y-2">
                {todayJobs.map((j) => <JobCard key={j.id} job={j} />)}
              </div>
            </div>
            {upcoming.length > 0 && (
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 mt-4">Upcoming</div>
                <div className="space-y-2">
                  {upcoming.slice(0, 10).map((j) => <JobCard key={j.id} job={j} compact />)}
                </div>
              </div>
            )}
          </>
        )}

        {/* WEEK view: next 7 days, one section per day */}
        {view === "week" && (
          <div className="space-y-3" data-testid="tech-week-section">
            {weekDays.map((d) => {
              const k = dayKey(d);
              const dayJobs = jobs.filter((j) => localDayKey(j.scheduled_at) === k)
                .sort((a, b) => (a.scheduled_at || "").localeCompare(b.scheduled_at || ""));
              const isToday = k === today;
              return (
                <div key={k} data-testid={`tech-week-day-${k}`}>
                  <div className={`text-xs font-bold uppercase tracking-widest mb-2 ${isToday ? "text-firefox-orange" : "text-slate-500"}`}>
                    {d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
                    {isToday && " · Today"} · {dayJobs.length}
                  </div>
                  {dayJobs.length === 0 ? (
                    <div className="text-slate-400 text-xs italic px-1">—</div>
                  ) : (
                    <div className="space-y-2">
                      {dayJobs.map((j) => <JobCard key={j.id} job={j} compact showDate={false} />)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* MONTH view: next 30 days grouped by week */}
        {view === "month" && (
          <div className="space-y-4" data-testid="tech-month-section">
            {monthByWeek.size === 0 && (
              <div className="text-slate-500 text-sm p-4 bg-white rounded-xl border border-slate-200">
                No jobs in the next 30 days.
              </div>
            )}
            {Array.from(monthByWeek.entries())
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([weekStart, weekJobs]) => {
                const start = new Date(`${weekStart}T00:00:00`);
                const end = new Date(start); end.setDate(start.getDate() + 6);
                const sortedJobs = [...weekJobs].sort((a, b) => (a.scheduled_at || "").localeCompare(b.scheduled_at || ""));
                return (
                  <div key={weekStart} data-testid={`tech-month-week-${weekStart}`}>
                    <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">
                      Week of {start.toLocaleDateString(undefined, { month: "short", day: "numeric" })}–{end.toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {sortedJobs.length} job{sortedJobs.length === 1 ? "" : "s"}
                    </div>
                    <div className="space-y-2">
                      {sortedJobs.map((j) => <JobCard key={j.id} job={j} compact showDate />)}
                    </div>
                  </div>
                );
              })}
          </div>
        )}

        <button onClick={logout} data-testid="tech-logout"
          className="w-full mt-6 py-3 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold flex items-center justify-center gap-2">
          <LogOut size={16} /> Sign out
        </button>
      </div>
    </TechShell>
  );
}

function JobCard({ job, compact, showDate = true }) {
  const dirUrl = mapsDirectionsUrl(job.address, job.place_id);
  const openDirections = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (dirUrl) window.open(dirUrl, "_blank", "noopener,noreferrer");
  };
  return (
    <Link to={`/tech/jobs/${job.id}`} data-testid={`tech-job-${job.id}`}
      className="block bg-white rounded-xl shadow-sm border border-slate-200 active:bg-slate-50 transition">
      <div className="p-4 flex items-start gap-3">
        <div className="w-1.5 self-stretch rounded-full" style={{ background: job.tenant_brand_color || "#FF6611" }} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="font-bold text-slate-900 truncate">{job.title}</div>
            <div className="flex items-center gap-1 shrink-0">
              {dirUrl && (
                <button
                  type="button"
                  onClick={openDirections}
                  data-testid={`tech-job-${job.id}-directions`}
                  aria-label="Get directions"
                  className="w-9 h-9 inline-flex items-center justify-center rounded-full bg-emerald-50 text-emerald-700 active:bg-emerald-100 transition"
                >
                  <Navigation size={16} />
                </button>
              )}
              <ChevronRight size={18} className="text-slate-400" />
            </div>
          </div>
          <div className="text-sm text-slate-600 truncate mt-0.5">{job.customer_name}</div>
          {!compact && (
            <div className="text-xs text-slate-500 truncate mt-0.5 flex items-center gap-1"><MapPin size={11} /> {job.address}</div>
          )}
          <div className="flex items-center gap-2 mt-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: (job.tenant_brand_color || "#FF6611") + "20", color: job.tenant_brand_color || "#FF6611" }}>
              <Building2 size={9} className="inline mr-0.5" /> {job.tenant_name}
            </span>
            <span className="text-xs text-slate-500">
              {showDate ? `${fmtDate(job.scheduled_at)} · ${fmtTime(job.scheduled_at)}` : fmtTime(job.scheduled_at)}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

export function TechJobDetail() {
  const { id } = useParams();
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const nav = useNavigate();

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/tech/jobs/${id}`);
      setJob(data);
    } catch (e) {
      if (e.response?.status === 401) nav("/tech/login");
      else toast.error("Job not found");
    } finally {
      setLoading(false);
    }
  }, [id, nav]);
  useEffect(() => { load(); }, [load]);

  const openEntry = job?.time_entries?.find((e) => !e.ended_at && e.kind === "job");
  const totalMin = (job?.time_entries || []).reduce((s, e) => s + (e.duration_minutes || 0), 0);

  const clock = async () => {
    setBusy(true);
    try {
      if (openEntry) {
        await api.post(`/tech/jobs/${id}/clock-out`);
        toast.success("Clocked out");
      } else {
        await api.post(`/tech/jobs/${id}/clock-in`);
        toast.success("Clocked in");
      }
      load();
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Failed");
    } finally {
      setBusy(false);
    }
  };

  const uploadPhoto = async (e, kind = "during") => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("kind", kind);
      await api.post(`/tech/jobs/${id}/photos`, form, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success("Photo uploaded");
      load();
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const complete = async () => {
    if (!window.confirm("Mark this job as completed?")) return;
    setBusy(true);
    try {
      await api.post(`/tech/jobs/${id}/complete`);
      toast.success("Job completed");
      nav("/tech/today");
    } catch (err) {
      // Surface the photo-requirement gate ("Upload required before/after photo(s)…") so the tech knows what to do.
      const msg = err?.response?.data?.detail || "Could not complete job";
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const onTheWay = async () => {
    if (!window.confirm("Text the customer that you'll arrive in ~30 minutes?")) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/tech/jobs/${id}/on-the-way`);
      const ch = (data?.sent_channels || []).join(" + ") || "customer";
      toast.success(`Customer notified via ${ch}`);
      load();
    } catch (err) {
      const msg = err?.response?.data?.detail || "Could not notify customer";
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  // "5 min away" — sends live coords so the customer can watch us approach on
  // Google Maps. Falls back to a location-less nudge if geolocation is denied
  // (e.g. browser blocks it, or the tech's device has no GPS lock yet).
  const arrivingNow = async () => {
    if (!window.confirm("Text the customer that you're 5 minutes away? We'll include your live location.")) return;
    setBusy(true);
    const fireApi = async (coords) => {
      try {
        const { data } = await api.post(`/tech/jobs/${id}/arriving-now`, coords || {});
        const ch = (data?.sent_channels || []).join(" + ") || "customer";
        toast.success(`Customer notified via ${ch}${data?.maps_url ? " (with live map)" : ""}`);
        load();
      } catch (err) {
        const msg = err?.response?.data?.detail || "Could not notify customer";
        toast.error(msg);
      } finally {
        setBusy(false);
      }
    };
    if (!navigator.geolocation) return fireApi(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => fireApi({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => { toast.info("Sending without live location (permission denied)"); fireApi(null); },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }
    );
  };

  if (loading) return <TechShell title="Loading…" back="/tech/today"><div className="p-4 text-slate-500">Loading…</div></TechShell>;
  if (!job) return null;

  return (
    <TechShell title={job.title} back="/tech/today">
      <div className="p-4 space-y-4">
        {/* Customer + address card */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="font-bold text-lg text-slate-900">{job.customer_name}</div>
            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: (job.tenant_brand_color || "#FF6611") + "20", color: job.tenant_brand_color || "#FF6611" }}>
              {job.tenant_name}
            </span>
          </div>
          {job.address && (
            <div className="space-y-2 mb-2">
              <div className="flex items-center gap-2 py-2 px-3 rounded-lg bg-slate-50 text-slate-700 text-sm">
                <MapPin size={16} className="shrink-0 text-slate-500" />
                <span className="truncate">{job.address}</span>
              </div>
              <a
                href={mapsDirectionsUrl(job.address, job.place_id)}
                target="_blank"
                rel="noreferrer"
                data-testid="tech-directions-link"
                className="flex items-center justify-center gap-2 py-3 px-3 rounded-lg bg-emerald-600 text-white font-bold text-sm active:bg-emerald-700 transition shadow-sm"
              >
                <Navigation size={16} /> Get directions
              </a>
            </div>
          )}
          {job.customer_phone && (
            <a href={`tel:${job.customer_phone}`} data-testid="tech-phone-link"
              className="flex items-center gap-2 py-2.5 px-3 rounded-lg bg-slate-50 text-slate-700 font-semibold text-sm">
              <Phone size={16} /> {job.customer_phone}
            </a>
          )}
          {job.description && <p className="mt-3 text-sm text-slate-600 whitespace-pre-wrap">{job.description}</p>}
        </div>

        {/* "On my way" — SMS the customer we'll arrive in ~30 minutes. Shown
             only pre-completion; disabled if we already sent one within the
             last hour (backend enforces this too). */}
        {job.status !== "completed" && (job.customer_phone || job.customer_email) && (
          <div className="space-y-2">
            <button
              onClick={onTheWay}
              disabled={busy}
              data-testid="tech-on-the-way"
              className="w-full py-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-base flex items-center justify-center gap-2 shadow-sm"
            >
              <Send size={18} /> On my way — Notify customer (30 min)
              {job.on_the_way_sent_at && (
                <span className="ml-1 text-[11px] font-semibold bg-white/20 px-2 py-0.5 rounded-full">
                  sent ✓
                </span>
              )}
            </button>
            <button
              onClick={arrivingNow}
              disabled={busy}
              data-testid="tech-arriving-now"
              className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm"
            >
              <Navigation size={16} /> 5 min away — Send live location
              {job.arriving_now_sent_at && (
                <span className="ml-1 text-[10px] font-semibold bg-white/20 px-2 py-0.5 rounded-full">
                  sent ✓
                </span>
              )}
            </button>
          </div>
        )}

        {/* Clock in/out */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4" data-testid="tech-job-clock">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-slate-500">Time on job</div>
              <div className="font-extrabold text-2xl text-slate-900">
                {Math.floor(totalMin / 60)}h {totalMin % 60}m
              </div>
            </div>
            <Clock size={28} className={openEntry ? "text-emerald-600 animate-pulse" : "text-slate-300"} />
          </div>
          <button onClick={clock} disabled={busy} data-testid="tech-clock-toggle"
            className={`w-full py-4 rounded-lg font-bold text-white text-base flex items-center justify-center gap-2 ${openEntry ? "bg-rose-600 hover:bg-rose-700" : "bg-emerald-600 hover:bg-emerald-700"} disabled:opacity-60`}>
            {openEntry ? <><Square size={18} /> Clock Out</> : <><Play size={18} /> Clock In</>}
          </button>
          {job.time_entries?.length > 0 && (
            <div className="mt-3 text-xs text-slate-500 space-y-1">
              {job.time_entries.slice(0, 5).map((e) => (
                <div key={e.id} className="flex items-center justify-between">
                  <span>{fmtTime(e.started_at)} → {e.ended_at ? fmtTime(e.ended_at) : "now"}</span>
                  <span className="font-semibold">{e.duration_minutes}m</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Photos */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4" data-testid="tech-job-photos">
          <div className="flex items-center justify-between mb-3">
            <div className="font-bold text-slate-900">Photos ({job.photos?.length || 0})</div>
            <Camera size={20} className="text-slate-400" />
          </div>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <label className={`py-3 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 text-center text-xs cursor-pointer ${uploading ? "opacity-60" : ""}`}>
              📸 Before
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => uploadPhoto(e, "before")} disabled={uploading} data-testid="tech-photo-before" />
            </label>
            <label className={`py-3 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 text-center text-xs cursor-pointer ${uploading ? "opacity-60" : ""}`}>
              🔧 During
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => uploadPhoto(e, "during")} disabled={uploading} data-testid="tech-photo-during" />
            </label>
            <label className={`py-3 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 text-center text-xs cursor-pointer ${uploading ? "opacity-60" : ""}`}>
              ✅ After
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => uploadPhoto(e, "after")} disabled={uploading} data-testid="tech-photo-after" />
            </label>
          </div>
          {uploading && <div className="text-xs text-slate-500 mb-2">Uploading…</div>}
          {job.photos?.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {job.photos.map((p) => (
                <a key={p.id} href={`${process.env.REACT_APP_BACKEND_URL}/api/tech/photos/${p.id}`} target="_blank" rel="noreferrer"
                  className="aspect-square rounded-lg bg-slate-100 overflow-hidden relative" data-testid={`tech-photo-thumb-${p.id}`}>
                  <img src={`${process.env.REACT_APP_BACKEND_URL}/api/tech/photos/${p.id}`} alt={p.kind} className="w-full h-full object-cover" loading="lazy" />
                  <span className="absolute top-1 left-1 text-[9px] font-bold uppercase px-1 py-0.5 rounded bg-black/60 text-white">{p.kind}</span>
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Checklist (reuses customer-attached form template) */}
        <ChecklistCard jobId={id} />

        {/* Complete */}
        {job.status !== "completed" && (
          <button onClick={complete} disabled={busy} data-testid="tech-complete-job"
            className="w-full py-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold text-base flex items-center justify-center gap-2">
            <CheckCircle2 size={18} /> Mark Job Completed
          </button>
        )}
        {job.status === "completed" && (
          <div className="py-4 rounded-lg bg-emerald-50 text-emerald-800 font-bold text-center flex items-center justify-center gap-2">
            <CheckCircle2 size={18} /> Job Completed
          </div>
        )}
      </div>
    </TechShell>
  );
}


/* -----------------------------------------------------------
   Checklist (form_template) — attached to the job's customer.
   Field types supported: text, textarea, date, checkbox, toggle_grid.
   ----------------------------------------------------------- */
function ChecklistCard({ jobId }) {
  const [state, setState] = useState({ loading: true, form: null, submission: null });
  const [data, setData] = useState({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: res } = await api.get(`/tech/jobs/${jobId}/checklist`);
      setState({ loading: false, form: res.form, submission: res.submission });
      if (res.submission?.data) setData(res.submission.data);
    } catch {
      setState({ loading: false, form: null, submission: null });
    }
  }, [jobId]);
  useEffect(() => { load(); }, [load]);

  if (state.loading) return null;
  if (!state.form) return null;

  const setField = (fid, val) => setData((d) => ({ ...d, [fid]: val }));

  const submit = async () => {
    // Validate required fields
    const missing = [];
    for (const s of state.form.sections || []) {
      for (const f of s.fields || []) {
        if (f.required && (data[f.id] === undefined || data[f.id] === "" || data[f.id] === false || (Array.isArray(data[f.id]) && data[f.id].length === 0))) {
          missing.push(f.label || f.id);
        }
      }
    }
    if (missing.length) {
      toast.error(`Missing: ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? "…" : ""}`);
      return;
    }
    setSaving(true);
    try {
      const { data: res } = await api.post(`/tech/jobs/${jobId}/checklist/submit`, { data });
      toast.success("Checklist saved");
      setState((s) => ({ ...s, submission: res }));
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4" data-testid="tech-job-checklist">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <ClipboardList size={18} className="text-slate-500" />
          <div className="font-bold text-slate-900">{state.form.title || "Checklist"}</div>
        </div>
        {state.submission && (
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-emerald-100 text-emerald-700" data-testid="tech-checklist-saved">
            Saved {new Date(state.submission.submitted_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </span>
        )}
      </div>
      {state.form.description && <p className="text-xs text-slate-500 mb-3">{state.form.description}</p>}
      <div className="space-y-4">
        {(state.form.sections || []).map((sec) => (
          <div key={sec.id} className="space-y-3">
            {sec.title && <div className="text-xs font-bold uppercase tracking-widest text-slate-500">{sec.title}</div>}
            {(sec.fields || []).map((f) => (
              <ChecklistField key={f.id} field={f} value={data[f.id]} onChange={(v) => setField(f.id, v)} />
            ))}
          </div>
        ))}
      </div>
      <button onClick={submit} disabled={saving} data-testid="tech-checklist-submit"
        className="mt-4 w-full py-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold">
        {saving ? "Saving…" : state.submission ? "Save as new submission" : "Save checklist"}
      </button>
    </div>
  );
}

function ChecklistField({ field, value, onChange }) {
  const lbl = (
    <label className="block text-sm font-semibold text-slate-700 mb-1">
      {field.label}{field.required && <span className="text-rose-500"> *</span>}
    </label>
  );
  const tid = `tech-checklist-field-${field.id}`;
  if (field.type === "text") {
    return (
      <div>{lbl}
        <input type="text" placeholder={field.placeholder || ""} value={value || ""} onChange={(e) => onChange(e.target.value)} data-testid={tid}
          className="w-full px-3 py-2.5 rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none text-base" />
      </div>
    );
  }
  if (field.type === "textarea") {
    return (
      <div>{lbl}
        <textarea rows={3} placeholder={field.placeholder || ""} value={value || ""} onChange={(e) => onChange(e.target.value)} data-testid={tid}
          className="w-full px-3 py-2.5 rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none text-base" />
      </div>
    );
  }
  if (field.type === "date") {
    return (
      <div>{lbl}
        <input type="date" value={value || ""} onChange={(e) => onChange(e.target.value)} data-testid={tid}
          className="w-full px-3 py-2.5 rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none text-base" />
      </div>
    );
  }
  if (field.type === "checkbox") {
    return (
      <label className="flex items-center gap-2 cursor-pointer py-1" data-testid={tid}>
        <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)}
          className="w-5 h-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
        <span className="text-sm text-slate-700">{field.label}{field.required && <span className="text-rose-500"> *</span>}</span>
      </label>
    );
  }
  if (field.type === "toggle_grid") {
    const arr = Array.isArray(value) ? value : [];
    const toggle = (opt) => {
      onChange(arr.includes(opt) ? arr.filter((x) => x !== opt) : [...arr, opt]);
    };
    return (
      <div>{lbl}
        <div className="flex flex-wrap gap-2" data-testid={tid}>
          {(field.options || []).map((opt) => {
            const on = arr.includes(opt);
            return (
              <button type="button" key={opt} onClick={() => toggle(opt)}
                className={`px-3 py-1.5 rounded-full text-sm font-semibold border ${on ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}`}>
                {opt}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  return null;
}
