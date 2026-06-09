import { Link } from "react-router-dom";
import { Droplets, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { HERO } from "@/constants/testIds";

export default function Hero() {
  return (
    <section className="relative overflow-hidden bg-background grain">
      <div className="absolute -top-32 -right-32 w-[520px] h-[520px] rounded-full bg-firefox-orange/15 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-32 w-[480px] h-[480px] rounded-full bg-firefox-blue/15 blur-3xl pointer-events-none" />

      <div className="relative max-w-7xl mx-auto px-6 pt-16 pb-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 fade-up">
          <span className="label-eyebrow text-firefox-blue inline-flex items-center gap-2">
            <Droplets size={14} /> Pressure Washing Software
          </span>
          <h1 className="font-display font-black text-firefox-deep text-5xl sm:text-6xl lg:text-7xl mt-5 leading-[0.95]">
            Run your <span className="text-firefox-orange">pressure washing</span> business like a Fortune 500.
          </h1>
          <p className="mt-6 text-lg text-firefox-deep/70 max-w-xl leading-relaxed">
            BlueCollar IQ gives your crew the operating system to quote faster, schedule smarter, get paid on the spot, and impress every customer — from driveway to roof.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row gap-4">
            <Link to="/register" data-testid={HERO.cta} className="btn-primary px-7 py-4 rounded-md text-base inline-flex items-center justify-center gap-2">
              Start 14-day free trial <ArrowUpRight size={18} />
            </Link>
            <a href="#demo" data-testid={HERO.demoCta} className="px-7 py-4 rounded-md text-base font-semibold border border-firefox-deep/20 text-firefox-deep hover:border-firefox-blue hover:text-firefox-blue transition inline-flex items-center justify-center gap-2">
              Book a free demo
            </a>
          </div>

          <ul className="mt-8 flex flex-wrap gap-5 text-sm text-firefox-deep/70">
            {["No credit card required", "Cancel anytime", "Onboarding in 30 minutes"].map((x) => (
              <li key={x} className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-firefox-orange" /> {x}
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-5 relative fade-up" style={{ animationDelay: "120ms" }}>
          <div className="relative rounded-2xl overflow-hidden border border-firefox-deep/10 shadow-[0_30px_80px_-30px_rgba(10,25,47,0.45)] aspect-[4/5] bg-firefox-deep">
            <img
              src="https://images.unsplash.com/photo-1707897283727-31befe824066?crop=entropy&cs=srgb&fm=jpg&w=900&q=85"
              alt="Pressure washing professional"
              className="absolute inset-0 w-full h-full object-cover"
              loading="eager"
            />
            <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-firefox-deep via-firefox-deep/70 to-transparent">
              <div className="text-white text-sm font-semibold">+38% revenue in 90 days</div>
              <div className="text-white/70 text-xs">Avg. result reported by BlueCollar IQ customers</div>
            </div>
          </div>
          <div className="absolute -left-8 -bottom-8 rounded-xl bg-white border border-firefox-deep/10 p-4 w-56 shadow-xl hidden sm:block">
            <div className="text-xs text-firefox-deep/60 uppercase tracking-widest">Today</div>
            <div className="font-display font-bold text-2xl text-firefox-deep mt-1">$4,860</div>
            <div className="text-xs text-firefox-orange font-semibold">8 jobs booked • 3 paid</div>
          </div>
        </div>
      </div>
    </section>
  );
}
