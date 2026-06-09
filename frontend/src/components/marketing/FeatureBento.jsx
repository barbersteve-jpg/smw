import {
  Home, Building2, Truck, Wrench, Trees, Flame, Droplets, Snowflake,
  Briefcase, ChefHat, ShoppingBag, Sun
} from "lucide-react";

const SERVICES_MAIN = [
  {
    icon: Home,
    title: "Residential & Cottages",
    desc: "House & cottage exteriors, decks, patios, docks, fences, driveways, walkways. Soft-wash safe for vinyl, brick, stone & cedar.",
    tone: "orange",
    span: "lg:col-span-2",
  },
  {
    icon: Truck,
    title: "Fleet & Trucks",
    desc: "Trucks, trailers, trailer wash-outs, RVs. Hot-water clean and degrease — at your yard, on your schedule.",
    tone: "blue",
  },
  {
    icon: Wrench,
    title: "Heavy Equipment & Farm",
    desc: "Excavators, loaders, tractors, combines. Mud, grease, fertilizer — gone.",
    tone: "blue",
  },
  {
    icon: Building2,
    title: "Commercial & Retail",
    desc: "Storefronts, vestibules, mat washing, garbage corrals, drive-thrus, condo & apartment garbage chutes/compactors.",
    tone: "orange",
    span: "lg:col-span-2",
  },
];

const SERVICES_GRID = [
  { icon: Trees, title: "Decks, patios, docks & fences", tone: "blue" },
  { icon: Sun, title: "Solar panel cleaning", tone: "orange" },
  { icon: Briefcase, title: "Tennis & sport court washing", tone: "blue" },
  { icon: Droplets, title: "Gutter cleaning", tone: "orange" },
  { icon: Flame, title: "Hot water degreasing", tone: "blue" },
  { icon: Snowflake, title: "De-icing & weigh-scale thaw", tone: "orange" },
  { icon: Wrench, title: "Drain & sewer water jetting", tone: "blue" },
  { icon: ChefHat, title: "Restaurant & drive-thru washing", tone: "orange" },
  { icon: ShoppingBag, title: "Store vestibules & mats", tone: "blue" },
  { icon: Building2, title: "Boat bottom & marine", tone: "orange" },
];

function Card({ icon: Icon, title, desc, tone, span }) {
  return (
    <article className={`card-lift relative rounded-xl border border-firefox-deep/10 bg-white p-7 ${span || ""}`}>
      <div className={`w-11 h-11 rounded-md flex items-center justify-center ${tone === "orange" ? "bg-firefox-orange/15 text-firefox-orange" : "bg-firefox-blue/15 text-firefox-blue"}`}>
        <Icon size={22} />
      </div>
      <h3 className="font-display font-bold text-xl text-firefox-deep mt-5">{title}</h3>
      {desc && <p className="text-sm text-firefox-deep/70 mt-2 leading-relaxed">{desc}</p>}
    </article>
  );
}

export default function Services() {
  return (
    <section id="services" className="bg-background py-24">
      <div className="max-w-7xl mx-auto px-6">
        <div className="max-w-2xl">
          <span className="label-eyebrow text-firefox-orange">What we wash</span>
          <h2 className="font-display font-black text-4xl sm:text-5xl text-firefox-deep mt-3">
            Anything that gets dirty. We make clean.
          </h2>
          <p className="text-firefox-deep/70 mt-4 text-lg">
            Hot water power makes the difference — grease, mud, road film and pollen come off the first pass. Book one-time or set a weekly, bi-weekly or monthly visit.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 lg:grid-cols-3 gap-6">
          {SERVICES_MAIN.map((s) => <Card key={s.title} {...s} />)}
        </div>

        <div className="mt-16">
          <div className="flex items-end justify-between gap-6 flex-wrap">
            <h3 className="font-display font-black text-3xl text-firefox-deep">Specialty &amp; seasonal services</h3>
            <p className="text-sm text-firefox-deep/60 max-w-md">
              We carry hot-water units, jetters and de-icing rigs — so we keep working when most washers can&apos;t.
            </p>
          </div>
          <div className="mt-8 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {SERVICES_GRID.map((s) => (
              <div key={s.title} className="rounded-xl border border-firefox-deep/10 bg-white p-5 card-lift">
                <div className={`w-9 h-9 rounded-md flex items-center justify-center ${s.tone === "orange" ? "bg-firefox-orange/15 text-firefox-orange" : "bg-firefox-blue/15 text-firefox-blue"}`}>
                  <s.icon size={18} />
                </div>
                <div className="mt-4 font-semibold text-firefox-deep text-sm leading-snug">{s.title}</div>
              </div>
            ))}
          </div>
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
              <span className="label-eyebrow text-firefox-orange">The Simcoe Mobile Wash difference</span>
              <h3 className="font-display font-black text-3xl mt-3 leading-tight">
                Hot water. Real power. Honest people.
              </h3>
            </div>
          </div>
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6">
            {[
              { icon: Flame, title: "Hot-water rigs", desc: "Up to 200°F removes grease, oil and grime cold water leaves behind.", tone: "orange" },
              { icon: Truck, title: "Fully mobile", desc: "We bring water, power, soap and waste recovery — no hookups required.", tone: "blue" },
              { icon: Snowflake, title: "Year-round", desc: "Frozen drains? De-icing? We work when other crews pack up for winter.", tone: "orange" },
              { icon: Briefcase, title: "Insured & reliable", desc: "WSIB-covered. Recurring routes for businesses, predictable schedules.", tone: "blue" },
            ].map((c) => <Card key={c.title} {...c} />)}
          </div>
        </div>
      </div>
    </section>
  );
}
