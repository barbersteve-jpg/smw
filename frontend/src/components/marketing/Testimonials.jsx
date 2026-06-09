import { Star } from "lucide-react";

const QUOTES = [
  {
    quote: "Simcoe Mobile Wash has been coming to our yard bi-weekly for 3 years now washing our fleet of trucks and trailers — dependable, rates are great and always does a great job. Will always recommend.",
    name: "Dale",
    role: "Fleet manager",
    metric: "3+ years",
  },
  {
    quote: "Very hard working and honest. Will recommend to all my friends and family! Thank you.",
    name: "Northernman",
    role: "Residential customer",
    metric: "5/5",
  },
  {
    quote: "They thawed our frozen scale and underground drain in the middle of January. Saved our day — and our shipment.",
    name: "K. Pearson",
    role: "Logistics yard, Barrie",
    metric: "Same-day",
  },
];

export default function Testimonials() {
  return (
    <section id="reviews" className="py-24 bg-white border-y border-firefox-deep/10">
      <div className="max-w-7xl mx-auto px-6">
        <div className="flex flex-col md:flex-row items-start md:items-end justify-between gap-6">
          <div className="max-w-xl">
            <span className="label-eyebrow text-firefox-blue">What our customers say</span>
            <h2 className="font-display font-black text-4xl sm:text-5xl text-firefox-deep mt-3">
              Local crews. Loyal customers.
            </h2>
          </div>
          <div className="flex items-center gap-3 text-firefox-deep/70 text-sm">
            <div className="flex gap-0.5">
              {[...Array(5)].map((_, i) => <Star key={i} size={16} fill="#FF7139" className="text-firefox-orange" />)}
            </div>
            <span><strong className="text-firefox-deep">5.0</strong> rated on Yellow Pages</span>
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
