import { Phone, ArrowRight, CheckCircle2, MapPin } from "lucide-react";
import { HERO } from "@/constants/testIds";
import { BIZ } from "@/constants/business";

export default function Hero() {
  return (
    <section className="relative overflow-hidden bg-background grain">
      <div className="absolute -top-32 -right-32 w-[520px] h-[520px] rounded-full bg-firefox-orange/15 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-32 w-[480px] h-[480px] rounded-full bg-firefox-blue/15 blur-3xl pointer-events-none" />

      <div className="relative max-w-7xl mx-auto px-6 pt-16 pb-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 fade-up">
          <span className="label-eyebrow text-firefox-blue inline-flex items-center gap-2">
            <MapPin size={14} /> Mobile · Hot & cold water · {BIZ.serviceCounties}
          </span>
          <h1 className="font-display font-black text-firefox-deep text-5xl sm:text-6xl lg:text-7xl mt-5 leading-[0.95]">
            We bring the <span className="text-firefox-orange">heat</span>, water and pressure — right to your driveway.
          </h1>
          <p className="mt-6 text-lg text-firefox-deep/70 max-w-xl leading-relaxed">
            From cottage exteriors and decks to fleet trucks, heavy equipment and frozen drain thawing — Simcoe Mobile Wash has been the dependable, hot-water pressure washing crew across Simcoe County since {BIZ.servingSince}.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row gap-4">
            <a
              href="/quote"
              data-testid={HERO.cta}
              className="btn-primary px-7 py-4 rounded-md text-base inline-flex items-center justify-center gap-2"
            >
              Get a free quote <ArrowRight size={18} />
            </a>
            <a
              href={BIZ.phoneHref}
              data-testid={HERO.demoCta}
              className="px-7 py-4 rounded-md text-base font-semibold bg-firefox-deep text-white hover:bg-firefox-blue transition inline-flex items-center justify-center gap-2"
            >
              <Phone size={18} /> Call {BIZ.phone}
            </a>
          </div>

          <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-firefox-deep/70">
            {["Hot water pressure", "One-time or scheduled", "Fleet & residential", "Year-round (de-icing too)"].map((x) => (
              <li key={x} className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-firefox-orange" /> {x}
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-5 relative fade-up" style={{ animationDelay: "120ms" }}>
          <div className="relative rounded-2xl overflow-hidden border border-firefox-deep/10 shadow-[0_30px_80px_-30px_rgba(10,25,47,0.45)] aspect-[4/5] bg-firefox-deep">
            <img
              src="https://customer-assets.emergentagent.com/job_service-dispatch-50/artifacts/ko3dxts4_SWM%20truck%20and%20trailer.jpg"
              alt="Simcoe Mobile Wash truck and trailer on the road"
              className="absolute inset-0 w-full h-full object-cover"
              loading="eager"
            />
            <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-firefox-deep via-firefox-deep/70 to-transparent">
              <div className="text-white text-sm font-semibold">5★ on Yellow Pages</div>
              <div className="text-white/70 text-xs">&ldquo;Dependable&hellip; great rates&hellip; always does a great job.&rdquo;</div>
            </div>
          </div>
          <div className="absolute -left-8 -bottom-8 rounded-xl bg-white border border-firefox-deep/10 p-4 w-60 shadow-xl hidden sm:block">
            <div className="text-xs text-firefox-deep/60 uppercase tracking-widest">Open today</div>
            <div className="font-display font-bold text-xl text-firefox-deep mt-1">7:00 am – 6:00 pm</div>
            <div className="text-xs text-firefox-orange font-semibold">After hours by appointment</div>
          </div>
        </div>
      </div>
    </section>
  );
}
