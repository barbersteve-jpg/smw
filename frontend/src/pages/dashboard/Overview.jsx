import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Briefcase, Users, DollarSign, AlertCircle, ArrowUpRight } from "lucide-react";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { Link } from "react-router-dom";
import { fmtLocalDate, fmtLocalTime } from "@/lib/dates";

const Stat = ({ icon: Icon, label, value, accent }) => (
  <div className="rounded-xl border border-firefox-deep/10 bg-white p-5">
    <div className="flex items-center justify-between">
      <span className="label-eyebrow text-firefox-deep/60">{label}</span>
      <span className={`w-9 h-9 rounded-md flex items-center justify-center ${accent === "orange" ? "bg-firefox-orange/15 text-firefox-orange" : "bg-firefox-blue/15 text-firefox-blue"}`}>
        <Icon size={16} />
      </span>
    </div>
    <div className="mt-3 font-display font-black text-3xl text-firefox-deep">{value}</div>
  </div>
);

export default function Overview() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get("/dashboard/overview").then((r) => setData(r.data));
  }, []);

  if (!data) return <div className="p-10 text-firefox-deep/60">Loading...</div>;
  const { stats, revenue_series, upcoming_jobs } = data;

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-8">
        <div>
          <span className="label-eyebrow text-firefox-orange">Dashboard</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">Today's snapshot</h1>
        </div>
        <Link to="/dashboard/jobs" className="btn-primary px-4 py-2.5 rounded-md text-sm inline-flex items-center gap-2">
          New job <ArrowUpRight size={14} />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat icon={DollarSign} label="Revenue collected" value={`$${(stats.revenue_paid).toLocaleString()}`} accent="orange" />
        <Stat icon={AlertCircle} label="Outstanding" value={`$${(stats.revenue_outstanding).toLocaleString()}`} accent="blue" />
        <Stat icon={Briefcase} label="Upcoming jobs" value={stats.jobs_upcoming} accent="orange" />
        <Stat icon={Users} label="Customers" value={stats.customers} accent="blue" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-6">
        <div className="lg:col-span-2 rounded-xl border border-firefox-deep/10 bg-white p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <span className="label-eyebrow text-firefox-deep/60">Revenue</span>
              <h3 className="font-display font-bold text-lg text-firefox-deep">Last 6 months</h3>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={revenue_series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" stroke="#4B5563" fontSize={12} />
                <YAxis stroke="#4B5563" fontSize={12} />
                <Tooltip />
                <Line type="monotone" dataKey="revenue" stroke="#FF7139" strokeWidth={3} dot={{ fill: "#0060DF", r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-firefox-deep/10 bg-white p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-bold text-lg text-firefox-deep">Upcoming jobs</h3>
            <Link to="/dashboard/jobs" className="text-xs text-firefox-orange font-semibold">View all</Link>
          </div>
          {upcoming_jobs.length === 0 ? (
            <p className="text-sm text-firefox-deep/55">No upcoming jobs.</p>
          ) : (
            <ul className="space-y-3">
              {upcoming_jobs.map((j) => (
                <li key={j.id} className="border-l-2 border-firefox-orange pl-3">
                  <div className="font-semibold text-firefox-deep text-sm">{j.title}</div>
                  <div className="text-xs text-firefox-deep/60">{j.customer_name || "Customer"}</div>
                  <div className="text-xs text-firefox-deep/55 mt-0.5">{j.scheduled_at ? `${fmtLocalDate(j.scheduled_at)} · ${fmtLocalTime(j.scheduled_at)}` : "Unscheduled"}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
        {[
          { to: "/dashboard/customers", label: "Add customer" },
          { to: "/dashboard/quotes", label: "Create quote" },
          { to: "/dashboard/invoices", label: "Send invoice" },
        ].map((a) => (
          <Link key={a.to} to={a.to} className="rounded-xl border border-firefox-deep/10 bg-white p-6 card-lift flex items-center justify-between">
            <span className="font-display font-bold text-firefox-deep">{a.label}</span>
            <ArrowUpRight className="text-firefox-orange" />
          </Link>
        ))}
      </div>
    </div>
  );
}
