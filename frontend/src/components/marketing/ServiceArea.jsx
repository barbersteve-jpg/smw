import { MapPin, Phone } from "lucide-react";
import { Link } from "react-router-dom";
import { BIZ } from "@/constants/business";
import { CITIES } from "@/constants/cities";

export default function ServiceArea() {
  return (
    <section id="area" className="py-24 bg-background">
      <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        <div className="lg:col-span-5">
          <span className="label-eyebrow text-firefox-orange">Service area</span>
          <h2 className="font-display font-black text-4xl sm:text-5xl text-firefox-deep mt-3">
            Across Simcoe County & cottage country.
          </h2>
          <p className="text-firefox-deep/70 mt-5 text-lg leading-relaxed">
            We&apos;re mobile — fully self-contained with water, power and waste recovery. If you&apos;re in or near Barrie, the lakes, or anywhere in between, give us a call.
          </p>
          <div className="mt-7 space-y-3">
            <a href={BIZ.phoneHref} className="inline-flex items-center gap-3 btn-primary px-5 py-3 rounded-md">
              <Phone size={18} /> {BIZ.phone}
            </a>
            <p className="text-sm text-firefox-deep/60">Don&apos;t see your town? Call us — chances are we serve it too.</p>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="rounded-2xl border border-firefox-deep/10 bg-white p-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {CITIES.map((c) => {
                const inner = (
                  <>
                    <MapPin size={14} className="text-firefox-orange shrink-0" />
                    <span className="text-sm font-medium">{c.name}</span>
                  </>
                );
                return c.hasContent ? (
                  <Link
                    key={c.slug}
                    to={`/power-washing-${c.slug}`}
                    data-testid={`service-area-link-${c.slug}`}
                    className="flex items-center gap-2 text-firefox-deep hover:text-firefox-orange transition group"
                  >
                    {inner}
                  </Link>
                ) : (
                  <div key={c.name} className="flex items-center gap-2 text-firefox-deep">
                    {inner}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-4 text-center">
            <div className="rounded-xl border border-firefox-deep/10 bg-white p-5">
              <div className="font-display font-black text-3xl text-firefox-orange">12+</div>
              <div className="text-xs text-firefox-deep/65 mt-1">Years in business</div>
            </div>
            <div className="rounded-xl border border-firefox-deep/10 bg-white p-5">
              <div className="font-display font-black text-3xl text-firefox-blue">18</div>
              <div className="text-xs text-firefox-deep/65 mt-1">Towns served</div>
            </div>
            <div className="rounded-xl border border-firefox-deep/10 bg-white p-5">
              <div className="font-display font-black text-3xl text-firefox-deep">7am–6pm</div>
              <div className="text-xs text-firefox-deep/65 mt-1">Mon to Fri</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
