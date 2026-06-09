import { useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { PUBLIC } from "@/constants/testIds";
import { toast } from "sonner";

export default function DemoCTA() {
  const [form, setForm] = useState({ name: "", email: "", phone: "", business_name: "", message: "" });
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post("/public/demo-request", form);
      toast.success("Thanks! We&apos;ll reach out within 1 business day.");
      setForm({ name: "", email: "", phone: "", business_name: "", message: "" });
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not submit. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  return (
    <section id="demo" className="py-24 bg-firefox-deep grain">
      <div className="max-w-6xl mx-auto px-6 grid lg:grid-cols-2 gap-12 items-center">
        <div>
          <span className="label-eyebrow text-firefox-orange">Book a free demo</span>
          <h2 className="font-display font-black text-4xl sm:text-5xl text-white mt-3 leading-tight">
            See your business run on BlueCollar IQ in 20 minutes.
          </h2>
          <p className="text-white/70 mt-5 text-lg leading-relaxed">
            One of our team will walk you through quoting, scheduling, and getting paid — using your real workflow.
          </p>
          <ul className="mt-8 space-y-2 text-white/85 text-sm">
            <li>• Personalized walkthrough by a real human</li>
            <li>• Import your customer list during the call</li>
            <li>• Custom pricing for 3+ crews</li>
          </ul>
        </div>

        <form data-testid={PUBLIC.demoForm} onSubmit={submit} className="bg-white rounded-2xl p-7 space-y-4 border border-white/10">
          <div className="grid grid-cols-2 gap-3">
            <input required value={form.name} onChange={upd("name")} placeholder="Your name" className="px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
            <input required value={form.business_name} onChange={upd("business_name")} placeholder="Business name" className="px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
          </div>
          <input required type="email" value={form.email} onChange={upd("email")} placeholder="you@business.com" className="w-full px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
          <input value={form.phone} onChange={upd("phone")} placeholder="Phone (optional)" className="w-full px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
          <textarea rows={3} value={form.message} onChange={upd("message")} placeholder="What do you want to fix?" className="w-full px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
          <button data-testid={PUBLIC.demoSubmit} type="submit" disabled={submitting} className="btn-primary w-full py-3.5 rounded-md font-bold">
            {submitting ? "Sending..." : "Request my demo"}
          </button>
          <p className="text-xs text-firefox-deep/55 text-center">No spam. We&apos;ll reach out within 1 business day.</p>
        </form>
      </div>
    </section>
  );
}
