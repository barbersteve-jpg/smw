import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Calendar } from "@/components/ui/calendar";

export default function Schedule() {
  const [jobs, setJobs] = useState([]);
  const [date, setDate] = useState(new Date());

  useEffect(() => { api.get("/jobs").then((r) => setJobs(r.data)); }, []);

  const dayKey = (d) => d.toISOString().slice(0, 10);
  const todayJobs = jobs.filter((j) => j.scheduled_at?.slice(0, 10) === dayKey(date));

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <span className="label-eyebrow text-firefox-orange">Schedule</span>
      <h1 className="font-display font-black text-3xl text-firefox-deep mt-1 mb-6">Crew calendar</h1>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl border border-firefox-deep/10 bg-white p-4">
          <Calendar mode="single" selected={date} onSelect={(d) => d && setDate(d)} className="w-full" />
        </div>
        <div className="lg:col-span-2 rounded-xl border border-firefox-deep/10 bg-white p-6">
          <h3 className="font-display font-bold text-lg text-firefox-deep">
            {date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </h3>
          <div className="mt-5 space-y-3">
            {todayJobs.length === 0 && <p className="text-firefox-deep/55 text-sm">No jobs scheduled for this day.</p>}
            {todayJobs.map((j) => (
              <div key={j.id} className="flex items-start gap-4 p-4 rounded-lg border border-firefox-deep/10">
                <div className="w-2 h-12 rounded-full bg-firefox-orange" />
                <div className="flex-1">
                  <div className="font-display font-bold text-firefox-deep">{j.title}</div>
                  <div className="text-sm text-firefox-deep/65">{j.customer_name} · {j.address}</div>
                </div>
                <div className="text-sm font-semibold text-firefox-blue">{j.scheduled_at?.slice(11, 16)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
