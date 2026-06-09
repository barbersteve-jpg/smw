import { FileText, CalendarClock, MapPin, Bell, ClipboardCheck, MessageSquare, CreditCard, Receipt } from "lucide-react";

const FEATURES_A = [
  { icon: FileText, title: "Quote in 60 seconds", desc: "Templated estimates with surface-area pricing. Send for e-sign by SMS or email — no chasing.", span: "lg:col-span-2", tone: "blue" },
  { icon: CalendarClock, title: "Smart scheduling", desc: "Drag-and-drop calendar that respects crew skills, equipment, and drive time.", span: "", tone: "orange" },
  { icon: MapPin, title: "Optimized routing", desc: "Group nearby jobs automatically. Save 2-3 hours of windshield time daily.", span: "", tone: "orange" },
  { icon: Bell, title: "On-the-way texts", desc: "Customers get an automatic SMS when your crew leaves. Fewer no-answers, more 5-star reviews.", span: "lg:col-span-2", tone: "blue" },
];

const FEATURES_B = [
  { icon: ClipboardCheck, title: "Job checklists", desc: "Surface-specific checklists for soft-wash, roofs, concrete, fleet — built in.", tone: "orange" },
  { icon: MessageSquare, title: "Two-way chat", desc: "Keep all customer messages in one thread. SMS + email — no app needed for them.", tone: "blue" },
  { icon: CreditCard, title: "Tap-to-pay", desc: "Accept card, ACH or tap-to-pay right at the curb with Stripe.", tone: "orange" },
  { icon: Receipt, title: "Auto-invoicing", desc: "Auto-create invoice from completed job. Late-fee reminders, ACH retries.", tone: "blue" },
];

function FeatureCard({ icon: Icon, title, desc, tone, span }) {
  return (
    <article className={`card-lift relative rounded-xl border border-firefox-deep/10 bg-white p-7 ${span || ""}`}>
      <div className={`w-11 h-11 rounded-md flex items-center justify-center ${tone === "orange" ? "bg-firefox-orange/15 text-firefox-orange" : "bg-firefox-blue/15 text-firefox-blue"}`}>
        <Icon size={22} />
      </div>
      <h3 className="font-display font-bold text-xl text-firefox-deep mt-5">{title}</h3>
      <p className="text-sm text-firefox-deep/70 mt-2 leading-relaxed">{desc}</p>
    </article>
  );
}

export default function FeatureBento() {
  return (
    <section id="features" className="bg-background py-24">
      <div className="max-w-7xl mx-auto px-6">
        <div className="max-w-2xl">
          <span className="label-eyebrow text-firefox-orange">Quote · Schedule · Route</span>
          <h2 className="font-display font-black text-4xl sm:text-5xl text-firefox-deep mt-3">
            Win the job before the competition picks up the phone.
          </h2>
          <p className="text-firefox-deep/70 mt-4 text-lg">
            Everything you need from first call to final payment — purpose-built for pressure washing operators.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 lg:grid-cols-3 gap-6">
          {FEATURES_A.map((f) => <FeatureCard key={f.title} {...f} />)}
        </div>

        <div className="mt-20 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-firefox-deep/10 min-h-[420px]">
            <img
              src="https://images.unsplash.com/photo-1779517226302-029fb0f68ba1?crop=entropy&cs=srgb&fm=jpg&w=900&q=85"
              alt="Crew completing a job"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-firefox-deep/85 via-firefox-deep/30 to-transparent" />
            <div className="absolute bottom-0 p-7 text-white">
              <span className="label-eyebrow text-firefox-orange">Do the job. Get paid.</span>
              <h3 className="font-display font-black text-3xl mt-3 leading-tight">
                Every detail captured. Every dollar collected.
              </h3>
            </div>
          </div>
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6">
            {FEATURES_B.map((f) => <FeatureCard key={f.title} {...f} />)}
          </div>
        </div>
      </div>
    </section>
  );
}
