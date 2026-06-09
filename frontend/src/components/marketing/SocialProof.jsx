import { BIZ } from "@/constants/business";

export default function ServiceAreaMarquee() {
  return (
    <section className="border-y border-firefox-deep/10 bg-white">
      <div className="max-w-7xl mx-auto px-6 py-7 flex flex-col md:flex-row items-center gap-6">
        <div className="text-firefox-deep/65 text-sm md:max-w-[220px] shrink-0 font-semibold uppercase tracking-widest text-xs">
          Now serving
        </div>
        <div className="overflow-hidden flex-1">
          <div className="flex animate-marquee whitespace-nowrap gap-10">
            {[...BIZ.cities, ...BIZ.cities].map((c, i) => (
              <span key={i} className="text-firefox-deep/55 font-display font-bold text-lg tracking-tight">
                {c}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
