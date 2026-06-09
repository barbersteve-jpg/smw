import { Star } from "lucide-react";

const QUOTES = [
  {
    quote: "We went from sticky-note scheduling to a real operation. BlueCollar IQ paid for itself in week one.",
    name: "Marcus Whitley",
    role: "Owner, Sparkle Wash Co.",
    metric: "+42% bookings",
  },
  {
    quote: "Our crews show up on time, customers get the texts, and invoices go out the moment we wrap. Game over.",
    name: "Janelle Ortiz",
    role: "Ops Lead, EnviroShine",
    metric: "4.9★ avg review",
  },
  {
    quote: "I quote in 60 seconds, route my truck, and collect payment curbside. The software is the foreman I never had.",
    name: "Dale Brennan",
    role: "Founder, HydroForce Exteriors",
    metric: "−8 hrs/week admin",
  },
];

export default function Testimonials() {
  return (
    <section className="py-24 bg-white border-y border-firefox-deep/10">
      <div className="max-w-7xl mx-auto px-6">
        <div className="flex flex-col md:flex-row items-start md:items-end justify-between gap-6">
          <div className="max-w-xl">
            <span className="label-eyebrow text-firefox-blue">Operators love it</span>
            <h2 className="font-display font-black text-4xl sm:text-5xl text-firefox-deep mt-3">
              Real crews. Real numbers.
            </h2>
          </div>
          <div className="flex items-center gap-3 text-firefox-deep/70 text-sm">
            <div className="flex gap-0.5">
              {[...Array(5)].map((_, i) => <Star key={i} size={16} fill="#FF7139" className="text-firefox-orange" />)}
            </div>
            <span><strong className="text-firefox-deep">4.9</strong> from 1,200+ reviews</span>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          {QUOTES.map((q) => (
            <article key={q.name} className="rounded-xl border border-firefox-deep/10 p-7 bg-background card-lift">
              <div className="flex gap-0.5 mb-4">
                {[...Array(5)].map((_, i) => <Star key={i} size={14} fill="#FF7139" className="text-firefox-orange" />)}
              </div>
              <p className="text-firefox-deep text-lg leading-snug font-medium">&ldquo;{q.quote}&rdquo;</p>
              <div className="mt-6 pt-6 border-t border-firefox-deep/10 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-firefox-deep">{q.name}</div>
                  <div className="text-xs text-firefox-deep/60">{q.role}</div>
                </div>
                <span className="text-xs font-bold text-firefox-orange uppercase tracking-widest">{q.metric}</span>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
