import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { PRICING } from "@/constants/testIds";

const PLANS = [
  {
    id: "core",
    name: "Core",
    price: 39,
    blurb: "Get organized. Quote, schedule, invoice.",
    features: ["Unlimited customers", "Quotes & invoices", "Drag-drop calendar", "Stripe payments", "1 user"],
    featured: false,
  },
  {
    id: "connect",
    name: "Connect",
    price: 119,
    blurb: "Connect your crew and customers.",
    features: ["Everything in Core", "Up to 7 users", "On-the-way SMS", "Two-way customer chat", "Job checklists", "Route optimization"],
    featured: true,
  },
  {
    id: "grow",
    name: "Grow",
    price: 229,
    blurb: "Scale the operation. Automations + reporting.",
    features: ["Everything in Connect", "Up to 30 users", "Advanced reports", "Automated reminders", "Franchise / multi-location", "Priority support"],
    featured: false,
  },
];

export default function Pricing() {
  return (
    <section id="pricing" className="py-24 bg-background">
      <div className="max-w-7xl mx-auto px-6">
        <div className="max-w-2xl">
          <span className="label-eyebrow text-firefox-orange">Pricing</span>
          <h2 className="font-display font-black text-4xl sm:text-5xl text-firefox-deep mt-3">
            One software, three sizes. Cancel anytime.
          </h2>
          <p className="text-firefox-deep/70 mt-4 text-lg">14-day free trial on every plan. No card required.</p>
        </div>

        <div className="mt-14 grid grid-cols-1 lg:grid-cols-3 gap-6">
          {PLANS.map((p) => (
            <div
              key={p.id}
              data-testid={PRICING.card(p.id)}
              className={`relative rounded-2xl border p-8 flex flex-col ${
                p.featured
                  ? "border-firefox-orange bg-firefox-deep text-white"
                  : "border-firefox-deep/10 bg-white text-firefox-deep"
              }`}
            >
              {p.featured && (
                <span className="absolute -top-3 left-8 bg-firefox-orange text-white text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full">
                  Most popular
                </span>
              )}
              <h3 className={`font-display font-black text-2xl ${p.featured ? "text-white" : "text-firefox-deep"}`}>{p.name}</h3>
              <p className={`${p.featured ? "text-white/70" : "text-firefox-deep/70"} text-sm mt-1`}>{p.blurb}</p>
              <div className="mt-6 flex items-baseline gap-2">
                <span className="font-display font-black text-5xl tracking-tight">${p.price}</span>
                <span className={`${p.featured ? "text-white/60" : "text-firefox-deep/60"} text-sm`}>/month</span>
              </div>
              <ul className={`mt-6 space-y-3 text-sm flex-1 ${p.featured ? "text-white/85" : "text-firefox-deep/80"}`}>
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check size={16} className={p.featured ? "text-firefox-orange mt-0.5" : "text-firefox-orange mt-0.5"} />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                to="/register"
                data-testid={PRICING.cta(p.id)}
                className={`mt-8 inline-flex justify-center items-center px-5 py-3 rounded-md font-semibold text-sm ${
                  p.featured ? "btn-primary" : "border border-firefox-deep/20 text-firefox-deep hover:border-firefox-blue hover:text-firefox-blue transition"
                }`}
              >
                Start free trial
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
