import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { Users, Eye, MousePointerClick, TrendingUp, Globe, Search, Facebook, Mail, ArrowUpRight, BadgePercent } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Area, AreaChart } from "recharts";

const RANGES = [
  { key: 7, label: "7d" },
  { key: 30, label: "30d" },
  { key: 90, label: "90d" },
];

const TENANTS = [
  { key: "smw", label: "Simcoe Mobile Wash", color: "#FF6611" },
  { key: "scoopit", label: "Scoop It", color: "#16a34a" },
];

const SOURCE_ICON = {
  "Organic Search": Search,
  "Paid Search": Search,
  "Direct": Globe,
  "Referral": ArrowUpRight,
  "Social": Facebook,
  "Email": Mail,
  "Internal": Globe,
};

export default function Analytics() {
  const [tenant, setTenant] = useState("smw");
  const [days, setDays] = useState(30);
  const [granularity, setGranularity] = useState("day");
  const [overview, setOverview] = useState(null);
  const [series, setSeries] = useState([]);
  const [funnel, setFunnel] = useState(null);
  const [sources, setSources] = useState([]);
  const [promoCodes, setPromoCodes] = useState([]);
  const [loading, setLoading] = useState(true);

  const promoTotals = useMemo(() => promoCodes.reduce((acc, c) => ({
    invoices: acc.invoices + c.invoices,
    paid: acc.paid + c.paid,
    revenue: acc.revenue + c.revenue,
    paid_revenue: acc.paid_revenue + c.paid_revenue,
    discount_given: acc.discount_given + c.discount_given,
  }), { invoices: 0, paid: 0, revenue: 0, paid_revenue: 0, discount_given: 0 }), [promoCodes]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [ov, ts, fn, sr, pc] = await Promise.all([
          api.get(`/analytics/overview?tenant=${tenant}&days=${days}`),
          api.get(`/analytics/timeseries?tenant=${tenant}&days=${days}&granularity=${granularity}`),
          api.get(`/analytics/funnel?tenant=${tenant}&days=${days}`),
          api.get(`/analytics/sources?tenant=${tenant}&days=${days}`),
          api.get(`/analytics/promo-codes?tenant=${tenant}&days=${days}`),
        ]);
        if (cancelled) return;
        setOverview(ov.data);
        setSeries(ts.data.series || []);
        setFunnel(fn.data);
        setSources(sr.data.sources || []);
        setPromoCodes(pc.data.codes || []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [tenant, days, granularity]);

  const tenantMeta = TENANTS.find((t) => t.key === tenant) || TENANTS[0];

  return (
    <div className="p-8 max-w-7xl mx-auto" data-testid="analytics-page">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
        <div>
          <span className="label-eyebrow text-firefox-orange">Analytics</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Website traffic & conversions</h1>
          <p className="text-sm text-firefox-deep/60 mt-1">
            First-party page views, referrers, and quote-conversion funnels — no cookies until a visitor accepts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex bg-slate-100 rounded-lg p-1" data-testid="analytics-tenant-switch">
            {TENANTS.map((t) => (
              <button
                key={t.key}
                data-testid={`analytics-tenant-${t.key}`}
                onClick={() => setTenant(t.key)}
                className={`px-3 py-1.5 rounded-md text-sm font-semibold transition ${
                  tenant === t.key ? "bg-white shadow text-firefox-deep" : "text-firefox-deep/60 hover:text-firefox-deep"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex bg-slate-100 rounded-lg p-1">
            {RANGES.map((r) => (
              <button
                key={r.key}
                data-testid={`analytics-range-${r.key}`}
                onClick={() => setDays(r.key)}
                className={`px-3 py-1.5 rounded-md text-sm font-semibold transition ${
                  days === r.key ? "bg-white shadow text-firefox-deep" : "text-firefox-deep/60 hover:text-firefox-deep"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && !overview ? (
        <div className="rounded-xl bg-white border border-slate-200 p-12 text-center text-slate-500">Loading analytics…</div>
      ) : (
        <>
          {/* KPI cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <KpiCard icon={Users} label="Unique visitors" value={overview?.unique_sessions ?? 0} accent={tenantMeta.color} testid="kpi-unique" />
            <KpiCard icon={Eye} label="Page views" value={overview?.total_visits ?? 0} accent={tenantMeta.color} testid="kpi-visits" />
            <KpiCard icon={MousePointerClick} label="Conversions" value={overview?.conversions ?? 0} accent={tenantMeta.color} testid="kpi-conv" />
            <KpiCard icon={TrendingUp} label="Conv. rate" value={`${overview?.conversion_rate_pct ?? 0}%`} accent={tenantMeta.color} testid="kpi-rate" />
          </div>

          {/* Time series */}
          <div className="rounded-xl bg-white border border-slate-200 p-5 mb-6" data-testid="analytics-timeseries">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-slate-500">Traffic over time</div>
                <div className="font-display font-black text-lg text-firefox-deep mt-0.5">Visits & unique sessions</div>
              </div>
              <div className="flex bg-slate-100 rounded-lg p-1 text-xs">
                {["day", "week"].map((g) => (
                  <button
                    key={g}
                    data-testid={`analytics-granularity-${g}`}
                    onClick={() => setGranularity(g)}
                    className={`px-2.5 py-1 rounded-md font-semibold ${granularity === g ? "bg-white shadow text-firefox-deep" : "text-firefox-deep/60"}`}
                  >
                    {g === "day" ? "Daily" : "Weekly"}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ width: "100%", height: 240 }}>
              <ResponsiveContainer>
                <AreaChart data={series} margin={{ top: 5, right: 8, bottom: 0, left: -20 }}>
                  <defs>
                    <linearGradient id="visitsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={tenantMeta.color} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={tenantMeta.color} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                  <Area type="monotone" dataKey="visits" stroke={tenantMeta.color} strokeWidth={2} fill="url(#visitsFill)" name="Visits" />
                  <Line type="monotone" dataKey="unique" stroke="#0A192F" strokeWidth={1.5} dot={false} name="Unique sessions" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            {/* Top pages */}
            <Card title="Top landing pages" testid="analytics-top-pages">
              {(overview?.top_pages || []).length === 0 ? (
                <Empty>No visits yet.</Empty>
              ) : (
                <ul className="divide-y divide-slate-100" data-testid="analytics-top-pages-list">
                  {overview.top_pages.map((p) => (
                    <li key={p.path} className="flex items-center justify-between py-2 text-sm">
                      <span className="truncate text-firefox-deep">{p.path}</span>
                      <span className="font-mono text-xs text-firefox-deep/70">{p.count.toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Top sources */}
            <Card title="Traffic sources" testid="analytics-sources">
              {sources.length === 0 ? (
                <Empty>No sessions to attribute yet.</Empty>
              ) : (
                <ul className="divide-y divide-slate-100" data-testid="analytics-sources-list">
                  {sources.map((s) => {
                    const Icon = SOURCE_ICON[s.source] || Globe;
                    return (
                      <li key={s.source} className="py-2.5">
                        <div className="flex items-center justify-between text-sm">
                          <span className="flex items-center gap-2 text-firefox-deep font-semibold">
                            <Icon size={14} className="text-firefox-deep/50" /> {s.source}
                          </span>
                          <span className="text-xs text-firefox-deep/70">
                            {s.sessions} session{s.sessions === 1 ? "" : "s"} · {s.conversions} conv · {s.conversion_rate_pct}%
                          </span>
                        </div>
                        {s.top_hosts?.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1 pl-6">
                            {s.top_hosts.map((h) => (
                              <span key={h.host} className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                {h.host} · {h.count}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          {/* Funnel */}
          <Card title={`Conversion funnel — last ${days} days`} testid="analytics-funnel">            {!funnel || funnel.steps?.[0]?.count === 0 ? (
              <Empty>Funnel populates once visitors land on the site.</Empty>
            ) : (
              <div className="space-y-2">
                {funnel.steps.map((s, i) => {
                  const first = funnel.steps[0].count || 1;
                  const pct = Math.round((s.count / first) * 100);
                  return (
                    <div key={s.key} data-testid={`funnel-step-${s.key}`}>
                      <div className="flex justify-between text-sm font-semibold mb-1">
                        <span className="text-firefox-deep">{i + 1}. {s.label}</span>
                        <span className="text-firefox-deep/70 tabular-nums">{s.count.toLocaleString()} · {pct}%</span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full transition-all rounded-full"
                          style={{ width: `${pct}%`, background: tenantMeta.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Revenue by promo code */}
          <div className="mt-6">
            <Card title={`Revenue by promo code — last ${days} days`} testid="analytics-promo-codes">
              {promoCodes.length === 0 ? (
                <Empty>No invoices tagged with a promo code yet. Codes attach automatically when an estimate with a code converts to an invoice.</Empty>
              ) : (
                <div className="overflow-x-auto -mx-2">
                  <table className="w-full text-sm" data-testid="analytics-promo-table">
                    <thead>
                      <tr className="text-firefox-deep/50 text-xs uppercase tracking-widest">
                        <th className="text-left px-2 py-2 font-semibold">Code</th>
                        <th className="text-right px-2 py-2 font-semibold">Invoices</th>
                        <th className="text-right px-2 py-2 font-semibold">Paid</th>
                        <th className="text-right px-2 py-2 font-semibold">Revenue</th>
                        <th className="text-right px-2 py-2 font-semibold">Paid revenue</th>
                        <th className="text-right px-2 py-2 font-semibold">Discount given</th>
                      </tr>
                    </thead>
                    <tbody>
                      {promoCodes.map((c) => {
                        const paidPct = c.invoices ? Math.round((c.paid / c.invoices) * 100) : 0;
                        return (
                          <tr key={c.code} className="border-t border-slate-100" data-testid={`analytics-promo-row-${c.code}`}>
                            <td className="px-2 py-2">
                              <span className="inline-flex items-center gap-1.5 font-mono font-bold text-firefox-deep">
                                <BadgePercent size={13} className="text-firefox-orange" /> {c.code}
                              </span>
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums text-firefox-deep">{c.invoices}</td>
                            <td className="px-2 py-2 text-right tabular-nums text-firefox-deep/70 text-xs">{c.paid} <span className="text-slate-400">({paidPct}%)</span></td>
                            <td className="px-2 py-2 text-right tabular-nums font-semibold text-firefox-deep">${c.revenue.toFixed(2)}</td>
                            <td className="px-2 py-2 text-right tabular-nums text-emerald-700 font-semibold">${c.paid_revenue.toFixed(2)}</td>
                            <td className="px-2 py-2 text-right tabular-nums text-sky-600">-${c.discount_given.toFixed(2)}</td>
                          </tr>
                        );
                      })}
                      {promoCodes.length > 1 && (
                        <tr className="border-t-2 border-slate-200 font-bold" data-testid="analytics-promo-total">
                          <td className="px-2 py-2 text-firefox-deep uppercase text-xs tracking-widest">Total</td>
                          <td className="px-2 py-2 text-right tabular-nums text-firefox-deep">{promoTotals.invoices}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-firefox-deep/70">{promoTotals.paid}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-firefox-deep">${promoTotals.revenue.toFixed(2)}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-emerald-700">${promoTotals.paid_revenue.toFixed(2)}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-sky-600">-${promoTotals.discount_given.toFixed(2)}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <div className="mt-8 text-xs text-slate-400" data-testid="analytics-ga-info">
            Google Analytics 4 property: <span className="font-mono">{tenant === "smw" ? process.env.REACT_APP_GA4_ID_SMW : process.env.REACT_APP_GA4_ID_SCOOPIT}</span>
            {" "}— data below is first-party (Simcoe Mobile Wash server). Cross-check on <a target="_blank" rel="noreferrer" className="text-firefox-orange hover:underline" href="https://analytics.google.com/">analytics.google.com</a>.
          </div>
        </>
      )}
    </div>
  );
}

function KpiCard({ icon: Icon, label, value, accent, testid }) {
  return (
    <div className="rounded-xl bg-white border border-slate-200 p-4" data-testid={testid}>
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-slate-500">
        <span className="w-7 h-7 rounded-md flex items-center justify-center" style={{ background: `${accent}15`, color: accent }}>
          <Icon size={14} />
        </span>
        {label}
      </div>
      <div className="mt-2 font-display font-black text-2xl text-firefox-deep tabular-nums">{value}</div>
    </div>
  );
}

function Card({ title, testid, children }) {
  return (
    <div className="rounded-xl bg-white border border-slate-200 p-5" data-testid={testid}>
      <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-3">{title}</div>
      {children}
    </div>
  );
}

function Empty({ children }) {
  return <div className="py-6 text-center text-sm text-slate-400">{children}</div>;
}
