import { useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { PUBLIC } from "@/constants/testIds";
import { toast } from "sonner";
import { Phone, Mail, Clock } from "lucide-react";
import { BIZ } from "@/constants/business";

const SERVICE_TYPES = [
  "Residential / cottage", "Decks & patios", "Driveway / concrete",
  "Fleet & trucks", "Heavy equipment / farm", "Commercial / storefront",
  "Gutter cleaning", "De-icing / drain thaw", "Other",
];

export default function QuoteForm() {
  const [form, setForm] = useState({
    name: "", email: "", phone: "", business_name: "",
    service_type: "Residential / cottage", city: "Barrie",
    message: "",
  });
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      // Pack service_type + city into message for the backend's existing payload shape
      const payload = {
        name: form.name,
        email: form.email,
        phone: form.phone,
        business_name: form.business_name,
        message: `Service: ${form.service_type} | City: ${form.city}\n${form.message}`,
      };
      await api.post("/public/demo-request", payload);
      toast.success("Thanks! We'll reach out within 1 business day. For urgent jobs call 705-431-6653.");
      setForm({ name: "", email: "", phone: "", business_name: "",
        service_type: "Residential / cottage", city: "Barrie", message: "" });
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not submit. Try again or call us.");
    } finally {
      setSubmitting(false);
    }
  };

  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  return (
    <section id="quote" className="py-24 bg-firefox-deep grain">
      <div className="max-w-6xl mx-auto px-6 grid lg:grid-cols-2 gap-12 items-start">
        <div className="text-white">
          <span className="label-eyebrow text-firefox-orange">Get a free quote</span>
          <h2 className="font-display font-black text-4xl sm:text-5xl mt-3 leading-tight">
            Tell us what needs cleaning. We&apos;ll send a price.
          </h2>
          <p className="text-white/70 mt-5 text-lg leading-relaxed">
            Most quotes go out within 1 business day. For urgent work, frozen drains or after-hours emergencies — just call.
          </p>

          <div className="mt-8 space-y-4 text-white/90">
            <a href={BIZ.phoneHref} className="flex items-center gap-3 hover:text-firefox-orange transition">
              <span className="w-10 h-10 rounded-md bg-firefox-orange flex items-center justify-center"><Phone size={18} /></span>
              <div>
                <div className="text-xs uppercase tracking-widest text-white/55">Call us</div>
                <div className="font-display font-bold text-xl">{BIZ.phone}</div>
              </div>
            </a>
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-md bg-firefox-blue flex items-center justify-center"><Mail size={18} /></span>
              <div>
                <div className="text-xs uppercase tracking-widest text-white/55">Email</div>
                <div className="font-display font-bold text-base">{BIZ.email}</div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-md bg-white/10 flex items-center justify-center"><Clock size={18} /></span>
              <div>
                <div className="text-xs uppercase tracking-widest text-white/55">Hours</div>
                <div className="text-sm">{BIZ.hours}</div>
              </div>
            </div>
          </div>
        </div>

        <form data-testid={PUBLIC.demoForm} onSubmit={submit} className="bg-white rounded-2xl p-7 space-y-3 border border-white/10">
          <div className="grid grid-cols-2 gap-3">
            <input required value={form.name} onChange={upd("name")} placeholder="Your name *" className="px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
            <input value={form.business_name} onChange={upd("business_name")} placeholder="Company (optional)" className="px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input required type="email" value={form.email} onChange={upd("email")} placeholder="Email *" className="px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
            <input required value={form.phone} onChange={upd("phone")} placeholder="Phone *" className="px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select value={form.service_type} onChange={upd("service_type")} className="px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep bg-white focus:outline-none focus:ring-2 ring-firefox-blue">
              {SERVICE_TYPES.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select value={form.city} onChange={upd("city")} className="px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep bg-white focus:outline-none focus:ring-2 ring-firefox-blue">
              {BIZ.cities.map((c) => <option key={c}>{c}</option>)}
              <option>Other / nearby</option>
            </select>
          </div>
          <textarea rows={4} value={form.message} onChange={upd("message")} placeholder="What needs washing? Size, surface, photos welcome (we'll reply for photos)." className="w-full px-4 py-3 rounded-md border border-firefox-deep/15 text-firefox-deep focus:outline-none focus:ring-2 ring-firefox-blue" />
          <button data-testid={PUBLIC.demoSubmit} type="submit" disabled={submitting} className="btn-primary w-full py-3.5 rounded-md font-bold">
            {submitting ? "Sending..." : "Request my free quote"}
          </button>
          <p className="text-xs text-firefox-deep/55 text-center">We&apos;ll never share your info. For urgent or after-hours work, please call.</p>
        </form>
      </div>
    </section>
  );
}
