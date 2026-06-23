import { Helmet } from "react-helmet-async";
import { Link, useParams, Navigate } from "react-router-dom";
import { MapPin, Phone, CheckCircle2, ArrowRight, PawPrint } from "lucide-react";
import { SITES } from "@/lib/site";
import { getScoopitCityBySlug, SCOOPIT_CITIES } from "@/constants/scoopitCities";

const SITE = SITES.scoopit;
const SITE_ORIGIN = "https://scoopit.dog";
const LOGO_URL = "https://customer-assets.emergentagent.com/job_service-dispatch-50/artifacts/0hi3yrg9_22.png";

export default function ScoopitCityPage({ staticSlug }) {
  const params = useParams();
  const slug = staticSlug || params.slug;
  const city = getScoopitCityBySlug(slug);

  if (!city) return <Navigate to="/" replace />;

  const url = `${SITE_ORIGIN}/dog-waste-removal-${city.slug}`;
  const title = `Dog Waste Removal in ${city.name}, ON — Weekly Yard Scooping | ${SITE.name}`;
  const description = `Professional dog waste removal in ${city.name}, ${city.region}. Weekly, bi-weekly and one-time yard cleaning from $25/visit. Owner-operated, insured, gate-check guarantee. Call ${SITE.phone}.`;

  const localBusinessJsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `${url}#business`,
    "name": `${SITE.name} — ${city.name}`,
    "description": description,
    "url": url,
    "telephone": `+1-${SITE.phone}`,
    "image": LOGO_URL,
    "priceRange": "$",
    "areaServed": {
      "@type": "City",
      "name": city.name,
      "containedInPlace": { "@type": "AdministrativeArea", "name": city.region },
    },
    "openingHoursSpecification": [{
      "@type": "OpeningHoursSpecification",
      "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      "opens": "08:00",
      "closes": "18:00",
    }],
    "sameAs": [SITE_ORIGIN],
  };

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": (city.faq || []).map((f) => ({
      "@type": "Question",
      "name": f.q,
      "acceptedAnswer": { "@type": "Answer", "text": f.a },
    })),
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": SITE_ORIGIN },
      { "@type": "ListItem", "position": 2, "name": "Service Areas", "item": `${SITE_ORIGIN}/#areas` },
      { "@type": "ListItem", "position": 3, "name": city.name, "item": url },
    ],
  };

  const otherCities = SCOOPIT_CITIES.filter((c) => c.slug !== city.slug).slice(0, 7);

  return (
    <div className="min-h-screen bg-emerald-50/30" data-testid={`scoopit-city-${city.slug}`}>
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={description} />
        <link rel="canonical" href={url} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={LOGO_URL} />
        <script type="application/ld+json">{JSON.stringify(localBusinessJsonLd)}</script>
        <script type="application/ld+json">{JSON.stringify(breadcrumbJsonLd)}</script>
        {city.faq?.length > 0 && <script type="application/ld+json">{JSON.stringify(faqJsonLd)}</script>}
      </Helmet>

      {/* Nav */}
      <nav className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-emerald-900/10">
        <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2">
            <span className="text-2xl">🐾</span>
            <span className="font-extrabold text-xl text-emerald-900">Scoop<span className="text-emerald-600">It</span></span>
          </Link>
          <div className="flex items-center gap-2">
            <a href={`tel:${SITE.phone_e164}`} className="hidden sm:inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 hover:text-emerald-900">
              <Phone size={14} /> {SITE.phone}
            </a>
            <Link to={`/quote?city=${encodeURIComponent(city.name)}`} className="inline-flex items-center px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm">
              Get a Quote
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="py-14 px-6 bg-gradient-to-br from-emerald-50 via-white to-emerald-100/40">
        <div className="max-w-5xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold uppercase tracking-widest mb-5">
            <MapPin size={12} /> {city.region} · Pop. {city.population}
          </div>
          <h1 className="font-extrabold text-4xl sm:text-5xl lg:text-6xl text-emerald-950 leading-[1.05] tracking-tight mb-5">
            Dog Waste Removal in <span className="text-emerald-600">{city.name}</span>, Ontario
          </h1>
          <p className="text-lg text-emerald-900/75 leading-relaxed mb-7 max-w-3xl">
            {city.hook}
          </p>
          <div className="flex flex-wrap gap-3 mb-2">
            <Link to={`/quote?city=${encodeURIComponent(city.name)}`} className="inline-flex items-center gap-2 px-6 py-3.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-lg shadow-emerald-600/20" data-testid="city-hero-quote">
              <PawPrint size={16} /> Get My {city.name} Quote
            </Link>
            <a href={`tel:${SITE.phone_e164}`} className="inline-flex items-center gap-2 px-6 py-3.5 rounded-md border-2 border-emerald-700 text-emerald-700 hover:bg-emerald-50 font-bold">
              <Phone size={16} /> {SITE.phone}
            </a>
          </div>
        </div>
      </section>

      {/* Highlights */}
      <section className="py-14 px-6 bg-white">
        <div className="max-w-5xl mx-auto">
          <h2 className="font-extrabold text-2xl sm:text-3xl text-emerald-950 mb-6">What we do in {city.name}</h2>
          <div className="grid md:grid-cols-2 gap-4">
            {city.highlights.map((h, i) => (
              <div key={i} className="flex items-start gap-3 p-5 rounded-xl bg-emerald-50/60 border border-emerald-100">
                <CheckCircle2 size={20} className="text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-emerald-950">{h}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Neighbourhoods */}
      <section className="py-14 px-6 bg-emerald-50/40">
        <div className="max-w-5xl mx-auto">
          <h2 className="font-extrabold text-2xl sm:text-3xl text-emerald-950 mb-4">Serving every {city.name} neighbourhood</h2>
          <p className="text-emerald-900/70 mb-6 max-w-3xl">
            Our weekly {city.name} route includes:
          </p>
          <div className="flex flex-wrap gap-2 mb-6">
            {city.neighborhoods.map((n) => (
              <span key={n} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-emerald-200 text-sm font-semibold text-emerald-900">
                <MapPin size={12} className="text-emerald-600" /> {n}
              </span>
            ))}
          </div>
          {city.nearby?.length > 0 && (
            <p className="text-sm text-emerald-900/70">
              Also serving nearby: <strong className="text-emerald-900">{city.nearby.join(", ")}</strong>.
            </p>
          )}
        </div>
      </section>

      {/* FAQ */}
      {city.faq?.length > 0 && (
        <section className="py-14 px-6 bg-white">
          <div className="max-w-3xl mx-auto">
            <h2 className="font-extrabold text-2xl sm:text-3xl text-emerald-950 mb-6">{city.name} dog-owner FAQs</h2>
            <div className="space-y-3">
              {city.faq.map((f, i) => (
                <details key={i} className="group rounded-xl border border-emerald-100 bg-emerald-50/30 px-5 py-4 hover:bg-emerald-50/60 transition">
                  <summary className="cursor-pointer font-bold text-emerald-950 flex items-center justify-between gap-3 list-none">
                    <span>{f.q}</span>
                    <span className="text-emerald-600 group-open:rotate-45 transition-transform text-2xl leading-none">+</span>
                  </summary>
                  <p className="text-sm text-emerald-900/80 mt-3 leading-relaxed">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Other cities for internal linking + SEO */}
      <section className="py-12 px-6 bg-emerald-50/40">
        <div className="max-w-5xl mx-auto">
          <h2 className="font-extrabold text-xl text-emerald-950 mb-4">Also serving these Simcoe County &amp; York Region towns</h2>
          <div className="flex flex-wrap gap-2">
            {otherCities.map((c) => (
              <Link
                key={c.slug}
                to={`/dog-waste-removal-${c.slug}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-emerald-200 hover:border-emerald-500 text-sm font-semibold text-emerald-900 hover:text-emerald-700 transition"
                data-testid={`scoopit-other-city-${c.slug}`}
              >
                Dog waste removal in {c.name} <ArrowRight size={12} />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-14 px-6 bg-emerald-600 text-white">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="font-extrabold text-3xl mb-3">Ready for a cleaner {city.name} yard?</h2>
          <p className="text-emerald-50/90 mb-7 leading-relaxed">Get an instant quote and lock in your weekly visit day. Owner-operated. Insured. Reliable.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link to={`/quote?city=${encodeURIComponent(city.name)}`} className="inline-flex items-center px-7 py-3.5 rounded-md bg-white text-emerald-700 hover:bg-emerald-50 font-bold shadow-lg" data-testid="city-cta-quote">Get My Free Quote</Link>
            <a href={`tel:${SITE.phone_e164}`} className="inline-flex items-center px-7 py-3.5 rounded-md bg-emerald-700 hover:bg-emerald-800 border-2 border-emerald-500 font-bold">{SITE.phone}</a>
          </div>
        </div>
      </section>

      {/* Mini footer */}
      <footer className="bg-emerald-950 text-emerald-200 py-8 px-6">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-4 text-sm">
          <div className="flex items-center gap-2">
            <span className="text-xl">🐾</span>
            <span className="font-bold">Scoop It</span>
            <span className="opacity-60">·</span>
            <span className="opacity-70">{SITE.tagline}</span>
          </div>
          <div className="flex items-center gap-4">
            <a href={`mailto:${SITE.email}`} className="hover:text-white">{SITE.email}</a>
            <a href={`tel:${SITE.phone_e164}`} className="hover:text-white">{SITE.phone}</a>
            <Link to="/login" className="hover:text-white" data-testid="city-owner-login">Owner Login</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
