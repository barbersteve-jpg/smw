import { Helmet } from "react-helmet-async";
import { Link, useParams, Navigate } from "react-router-dom";
import { MapPin, Phone, CheckCircle2, ArrowRight, Flame } from "lucide-react";
import MarketingNav from "@/components/marketing/MarketingNav";
import Footer from "@/components/marketing/Footer";
import { BIZ } from "@/constants/business";
import { getCityBySlug, CITIES } from "@/constants/cities";

const SITE_ORIGIN = "https://www.simcoemobilewash.com";

export default function CityPage({ staticSlug }) {
  const params = useParams();
  const slug = staticSlug || params.slug;
  const city = getCityBySlug(slug);

  if (!city) return <Navigate to="/" replace />;

  const url = `${SITE_ORIGIN}/power-washing-${city.slug}`;
  const title = `Power Washing in ${city.name}, ON — Hot & Cold Water | ${BIZ.name}`;
  const description = `Mobile hot-water power washing in ${city.name}, ${city.region}. Houses, driveways, decks, fleets and cottages — ${BIZ.name}, serving ${city.name} since ${BIZ.servingSince}. Call ${BIZ.phone}.`;

  const localBusinessJsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `${url}#business`,
    "name": `${BIZ.name} — ${city.name}`,
    "description": description,
    "url": url,
    "telephone": `+1-${BIZ.phone}`,
    "image": BIZ.logoUrl,
    "priceRange": "$$",
    "areaServed": {
      "@type": "City",
      "name": city.name,
      "containedInPlace": { "@type": "AdministrativeArea", "name": city.region },
    },
    "openingHoursSpecification": [{
      "@type": "OpeningHoursSpecification",
      "dayOfWeek": ["Monday","Tuesday","Wednesday","Thursday","Friday"],
      "opens": "07:00",
      "closes": "18:00",
    }],
    "sameAs": [SITE_ORIGIN],
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": SITE_ORIGIN },
      { "@type": "ListItem", "position": 2, "name": "Service Area", "item": `${SITE_ORIGIN}/#area` },
      { "@type": "ListItem", "position": 3, "name": city.name, "item": url },
    ],
  };

  const nearbyCities = CITIES
    .filter((c) => c.hasContent && (city.nearby || []).map((n) => n.toLowerCase()).some((n) => n.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(n)))
    .slice(0, 5);

  return (
    <div className="min-h-screen bg-background">
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={description} />
        <link rel="canonical" href={url} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={BIZ.logoUrl} />
        <meta name="twitter:card" content="summary_large_image" />
        <script type="application/ld+json">{JSON.stringify(localBusinessJsonLd)}</script>
        <script type="application/ld+json">{JSON.stringify(breadcrumbJsonLd)}</script>
      </Helmet>

      <MarketingNav />

      {/* Hero */}
      <section className="bg-background pt-12 pb-16 sm:pt-16 sm:pb-20">
        <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-firefox-blue mb-4">
              <MapPin size={14} className="text-firefox-orange" /> Mobile · Hot &amp; Cold Water · {city.region}
            </div>
            <h1 className="font-display font-black text-4xl sm:text-5xl lg:text-6xl text-firefox-deep leading-[1.05]">
              Power washing in <span className="text-firefox-orange">{city.name}</span>.
            </h1>
            <p className="text-firefox-deep/75 mt-6 text-lg leading-relaxed max-w-2xl">{city.hook}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                to={`/quote?city=${encodeURIComponent(city.name)}`}
                data-testid={`city-${city.slug}-cta-quote`}
                className="btn-primary px-5 py-3 rounded-md font-bold inline-flex items-center gap-2"
              >
                Get a free quote <ArrowRight size={16} />
              </Link>
              <a
                href={BIZ.phoneHref}
                data-testid={`city-${city.slug}-cta-call`}
                className="btn-secondary px-5 py-3 rounded-md font-bold inline-flex items-center gap-2"
              >
                <Phone size={16} /> {BIZ.phone}
              </a>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-firefox-deep/70">
              {["Hot water power", "Insured & WSIB", `Serving ${city.name} since ${BIZ.servingSince}`, "Self-contained rig"].map((x) => (
                <li key={x} className="inline-flex items-center gap-2"><CheckCircle2 size={14} className="text-firefox-orange" /> {x}</li>
              ))}
            </ul>
          </div>
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-firefox-deep/10 bg-white p-7">
              <div className="text-xs font-bold uppercase tracking-[0.18em] text-firefox-orange">Neighborhoods we serve in {city.name}</div>
              <ul className="mt-4 grid grid-cols-1 gap-2 text-sm font-semibold text-firefox-deep">
                {(city.neighborhoods || []).map((n) => (
                  <li key={n} className="inline-flex items-center gap-2"><MapPin size={14} className="text-firefox-orange shrink-0" /> {n}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Services we do here */}
      <section className="py-16 bg-firefox-deep/[0.03]">
        <div className="max-w-7xl mx-auto px-6">
          <span className="label-eyebrow text-firefox-orange">What we wash in {city.name}</span>
          <h2 className="font-display font-black text-3xl sm:text-4xl text-firefox-deep mt-3">Built for {city.region} conditions.</h2>
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-4">
            {(city.highlights || []).map((h) => (
              <div key={h} className="rounded-xl border border-firefox-deep/10 bg-white p-5 flex items-start gap-3">
                <div className="w-9 h-9 rounded-md bg-firefox-orange/15 text-firefox-orange flex items-center justify-center shrink-0"><Flame size={18} /></div>
                <p className="text-firefox-deep font-semibold leading-snug">{h}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      {(city.faq || []).length > 0 && (
        <section className="py-16 bg-background">
          <div className="max-w-3xl mx-auto px-6">
            <span className="label-eyebrow text-firefox-orange">FAQ — {city.name}</span>
            <h2 className="font-display font-black text-3xl sm:text-4xl text-firefox-deep mt-3 mb-8">Common questions from {city.name}.</h2>
            <div className="space-y-4">
              {city.faq.map((f) => (
                <details key={f.q} className="group rounded-xl border border-firefox-deep/10 bg-white p-5">
                  <summary className="cursor-pointer font-bold text-firefox-deep flex justify-between items-center">
                    {f.q}
                    <span className="text-firefox-orange ml-3 transition-transform group-open:rotate-45 text-2xl leading-none">+</span>
                  </summary>
                  <p className="mt-3 text-firefox-deep/75 leading-relaxed">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* CTA */}
      <section className="py-16 bg-firefox-deep text-white">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <h2 className="font-display font-black text-3xl sm:text-4xl">Ready to power-wash your {city.name} property?</h2>
          <p className="text-white/70 mt-3 max-w-2xl mx-auto">Get an instant residential quote, or call us for fleet, commercial and cottage estimates.</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link to={`/quote?city=${encodeURIComponent(city.name)}`} className="btn-primary px-6 py-3 rounded-md font-bold inline-flex items-center gap-2" data-testid={`city-${city.slug}-cta-quote-bottom`}>
              Get a free quote <ArrowRight size={16} />
            </Link>
            <a href={BIZ.phoneHref} className="px-6 py-3 rounded-md font-bold inline-flex items-center gap-2 bg-white/10 hover:bg-white/15 transition">
              <Phone size={16} /> Call {BIZ.phone}
            </a>
          </div>
        </div>
      </section>

      {/* Nearby cities */}
      {nearbyCities.length > 0 && (
        <section className="py-14 bg-background border-t border-firefox-deep/10">
          <div className="max-w-7xl mx-auto px-6">
            <span className="label-eyebrow text-firefox-orange">Nearby</span>
            <h2 className="font-display font-bold text-2xl text-firefox-deep mt-2 mb-6">We also serve…</h2>
            <div className="flex flex-wrap gap-3">
              {nearbyCities.map((n) => (
                <Link
                  key={n.slug}
                  to={`/power-washing-${n.slug}`}
                  data-testid={`city-${city.slug}-nearby-${n.slug}`}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-firefox-deep/15 text-firefox-deep font-semibold text-sm hover:border-firefox-orange hover:text-firefox-orange transition"
                >
                  <MapPin size={14} /> Power washing in {n.name}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      <Footer />
    </div>
  );
}
