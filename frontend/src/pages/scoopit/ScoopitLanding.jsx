import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { ShieldCheck, DoorOpen, SprayCan, Star, Calendar, MessageSquare, Sparkles, ShieldAlert, MapPin, PawPrint, Clock, Briefcase, Users, Home, Building, Trees } from "lucide-react";
import { SITES } from "@/lib/site";
import { SCOOPIT_CITIES } from "@/constants/scoopitCities";

const SITE = SITES.scoopit;
const CITY_SLUGS = new Set(SCOOPIT_CITIES.map((c) => c.slug));
const slugifyArea = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

const HERO_IMG = "https://media.base44.com/images/public/69a025166e1cb18fdc4fa6a0/b42f57dd5_SteveSadie.png";

const TRUST_BADGES = [
  { icon: ShieldCheck, label: "Liability Insured" },
  { icon: DoorOpen, label: "Gate-Check Guarantee" },
  { icon: SprayCan, label: "Sanitized Equipment" },
  { icon: Star, label: "5-Star Service" },
];

const STEPS = [
  { n: 1, t: "Book Your Service", d: "Request a free quote online or give us a call. We'll set up a schedule that works for you.", icon: Calendar },
  { n: 2, t: "We Text Before Arriving", d: "You'll get a heads-up before we arrive and a confirmation when we're done — no guessing.", icon: MessageSquare },
  { n: 3, t: "Yard Gets Cleaned", d: "We thoroughly remove all dog waste, check your gate is secured, and sanitize our equipment.", icon: Sparkles },
  { n: 4, t: "Reliable Every Week", d: "Consistent, dependable service — rain or shine. Come home to a clean yard without thinking about it.", icon: ShieldAlert },
];

const SERVICES = [
  { title: "Residential Service", body: "Weekly or bi-weekly yard cleaning for homeowners. Keep your backyard fresh and safe for your family and pets.", bullets: ["Front & backyard cleaning", "Deodorizing available", "Flexible scheduling"] },
  { title: "Commercial Service", body: "Perfect for apartment complexes, HOAs, dog parks, and businesses. Maintain professional grounds year-round.", bullets: ["Custom service plans", "Multiple visits per week", "Large area coverage"] },
  { title: "One-Time Cleanups", body: "Moving out? Having a party? Spring cleanup? We offer thorough one-time yard cleanings for any occasion.", bullets: ["Deep cleaning service", "Same-week availability", "No contracts required"] },
];

const WHY = [
  { icon: Clock, t: "For Busy Families", d: "One less chore on your weekend list. We handle the dirty work so you can enjoy time in the yard with your pup." },
  { icon: DoorOpen, t: "Gate-Check Guarantee", d: "We always check and secure your gate before leaving. Your yard — and pets — stay safe every visit." },
  { icon: Trees, t: "Better Lawn", d: "Dog waste burns grass and attracts pests. Regular removal keeps your lawn lush, green, and healthy." },
  { icon: SprayCan, t: "Sanitized Equipment", d: "Our tools are sanitized between every property. No cross-contamination, no shortcuts." },
  { icon: Sparkles, t: "Clear, Simple Pricing", d: "Weekly from $25. Spring Clean from $100. Extra dog = simple add-on. Understand your cost in 10 seconds." },
  { icon: ShieldCheck, t: "Missed Visit Guarantee", d: "If we ever miss your scheduled visit, we'll contact you within 24 hours and make it right. Every time." },
];

const SERVICE_AREAS_PRIMARY = [
  "Vaughan", "King City", "Aurora", "Newmarket", "Bradford", "Innisfil", "Barrie",
];
const SERVICE_AREAS_SECONDARY = [
  "Orillia", "Collingwood", "Wasaga Beach", "Midland", "Penetanguishene",
  "Angus", "Alliston", "Stayner", "Elmvale", "Midhurst", "Oro-Medonte", "Springwater", "Tiny Township",
];

const WHO_WE_SERVE = [
  { icon: Users, t: "Busy Families", d: "Weekends are for the kids, not for cleanup. We handle it every week." },
  { icon: Briefcase, t: "Working Professionals", d: "No time after work? We come while you're gone and leave your yard spotless." },
  { icon: PawPrint, t: "Multi-Dog Households", d: "Two, three, four dogs? No problem. Simple add-on pricing — no surprises." },
  { icon: Home, t: "Seniors & Convenience Seekers", d: "Safe, friendly, and dependable. Let us take care of the hard part." },
  { icon: Building, t: "Commercial Properties", d: "Consistent yard appearance for daycares, kennels, and rental properties." },
  { icon: Trees, t: "Higher-End Neighbourhoods", d: "Protect your lawn and property value with regular professional care." },
];

const FAQ = [
  { q: "Do I need to be home during the service?", a: "Nope! You don't need to be home. Just make sure we have access to your yard (unlocked gate or gate code) and we'll take care of the rest. We'll send you a notification when the job is complete." },
  { q: "What do you do with the waste?", a: "We bag all the waste and dispose of it properly. We don't leave anything behind in your yard — we take it all with us!" },
  { q: "Do you service in winter?", a: "Absolutely! Dogs poop year-round, and so do we... scoop, that is. We provide service rain, shine, or snow. The only exception is during severe weather conditions for safety reasons." },
  { q: "What if I have multiple dogs?", a: "No problem! Our pricing accommodates multiple dogs. Just let us know how many furry friends you have and we'll add a small per-dog charge." },
  { q: "Can I skip a week if I'm on vacation?", a: "Of course! Just give us 24 hours notice and we'll skip that week. You won't be charged for weeks you skip. When you return, we'll do an extra thorough cleaning." },
  { q: "Are your products pet-safe?", a: "Yes! All our deodorizing products are completely pet-safe and eco-friendly. Your pets can play in the yard immediately after our service." },
  { q: "How do I pay?", a: "We offer convenient monthly billing via credit card or e-transfer. No need to leave cash or checks — it's all handled automatically." },
  { q: "What's your cancellation policy?", a: "We keep things simple — no long-term contracts. You can cancel anytime with just a week's notice. No cancellation fees!" },
];

const TESTIMONIALS = [
  { name: "Sarah M.", loc: "Barrie, ON", pet: "🐕 2 Golden Retrievers", q: "I can't believe I waited so long to try this service! My backyard is finally enjoyable again. The team is reliable and thorough." },
  { name: "Mike & Linda T.", loc: "Orillia, ON", pet: "🐕 3 Mixed breeds", q: "With three dogs and busy schedules, Scoop It has been a lifesaver. They show up every week like clockwork. Highly recommend!" },
  { name: "Jennifer K.", loc: "Collingwood, ON", pet: "🐕 1 Labrador", q: "Professional, affordable, and they do a fantastic job. My kids can play in the yard without me worrying. Worth every penny!" },
  { name: "Anita McConnell", loc: "Barrie, ON", pet: "", q: "What a great job! Your fellow worked steadily for the entire time he was here. I was mortified when I saw the state of the yard. Please let him know how pleased we are. Thank you for a job well done." },
];

function Section({ children, className = "", id }) {
  return <section id={id} className={`py-16 px-6 ${className}`}>{children}</section>;
}

function NavBar() {
  return (
    <nav className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-emerald-900/10">
      <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between gap-4">
        <Link to="/" className="flex items-center gap-2 group" data-testid="scoopit-nav-home">
          <img src={SITE.logoUrl} alt="scoopit.dog logo" className="h-12 w-auto group-hover:scale-105 transition-transform" data-testid="scoopit-nav-logo" />
        </Link>
        <div className="hidden md:flex items-center gap-7 text-sm font-semibold text-emerald-900/80">
          <a href="#services" className="hover:text-emerald-600">Services</a>
          <a href="#pricing" className="hover:text-emerald-600">Pricing</a>
          <a href="#areas" className="hover:text-emerald-600">Service Areas</a>
          <a href="#faq" className="hover:text-emerald-600">FAQ</a>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/login" data-testid="scoopit-nav-login" className="hidden sm:inline-flex items-center px-3 py-2 rounded-md text-xs font-bold text-emerald-900/70 hover:text-emerald-700">Owner Login</Link>
          <Link to="/quote" data-testid="scoopit-nav-quote" className="inline-flex items-center px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm">Get a Quote</Link>
        </div>
      </div>
    </nav>
  );
}

function Footer() {
  return (
    <footer className="bg-emerald-950 text-emerald-50 py-12 px-6">
      <div className="max-w-7xl mx-auto grid md:grid-cols-4 gap-8 text-sm">
        <div>
          <div className="mb-3">
            <img src={SITE.logoUrl} alt="scoopit.dog logo" className="h-20 w-auto" data-testid="scoopit-footer-logo" />
          </div>
          <p className="text-emerald-200/80 leading-relaxed">{SITE.tagline}. Local. Reliable. Insured.</p>
        </div>
        <div>
          <div className="font-bold text-emerald-200 uppercase text-xs tracking-widest mb-3">Contact</div>
          <a href={`tel:${SITE.phone_e164}`} className="block hover:text-emerald-300 mb-1.5">{SITE.phone}</a>
          <a href={`mailto:${SITE.email}`} className="block hover:text-emerald-300 mb-1.5">{SITE.email}</a>
          <p className="text-emerald-200/70 mt-2 text-xs">Simcoe County, ON</p>
        </div>
        <div>
          <div className="font-bold text-emerald-200 uppercase text-xs tracking-widest mb-3">Quick Links</div>
          <a href="#services" className="block hover:text-emerald-300 mb-1.5">Services</a>
          <a href="#pricing" className="block hover:text-emerald-300 mb-1.5">Pricing</a>
          <a href="#faq" className="block hover:text-emerald-300 mb-1.5">FAQ</a>
          <Link to="/quote" className="block hover:text-emerald-300 mb-1.5">Get a Quote</Link>
        </div>
        <div>
          <div className="font-bold text-emerald-200 uppercase text-xs tracking-widest mb-3">Operator</div>
          <Link to="/login" className="block hover:text-emerald-300 mb-1.5" data-testid="scoopit-footer-login">Owner Login</Link>
          <p className="text-emerald-200/60 text-xs mt-2">© {new Date().getFullYear()} Scoop It. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}

export default function ScoopitLanding() {
  return (
    <div className="min-h-screen bg-emerald-50/30" data-testid="scoopit-landing">
      <Helmet>
        <title>Dog Waste Removal Vaughan to Barrie | Hwy 400 Corridor | Scoop It</title>
        <meta name="description" content="Professional dog waste removal along the Hwy 400 corridor — Vaughan, King City, Aurora, Newmarket, Bradford, Innisfil & Barrie. Reliable yard scooping from $25/visit. Get a free quote today!" />
      </Helmet>

      <NavBar />

      {/* Hero */}
      <Section className="bg-gradient-to-br from-emerald-50 via-white to-emerald-100/40 pt-12 pb-20">
        <div className="max-w-7xl mx-auto grid md:grid-cols-2 gap-10 items-center">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold uppercase tracking-widest mb-5">
              <PawPrint size={12} /> Owner-Operated · Local Routes · Vaughan to Barrie
            </div>
            <h1 className="font-extrabold text-4xl sm:text-5xl lg:text-6xl text-emerald-950 leading-[1.05] mb-5 tracking-tight">
              One Less Chore On Your <span className="text-emerald-600">Weekend List</span>
            </h1>
            <p className="text-lg text-emerald-900/75 leading-relaxed mb-7">
              Local dog waste removal for busy families from Vaughan to Barrie along the Hwy 400 corridor. Come home to a clean yard without thinking about it — starting at just <span className="font-bold text-emerald-700">$25/visit</span>.
            </p>
            <div className="flex flex-wrap gap-3 mb-8">
              <Link to="/quote" className="inline-flex items-center px-6 py-3.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-lg shadow-emerald-600/20" data-testid="scoopit-hero-quote">
                Get a Free Quote
              </Link>
              <a href="#pricing" className="inline-flex items-center px-6 py-3.5 rounded-md border-2 border-emerald-700 text-emerald-700 hover:bg-emerald-50 font-bold">
                View Pricing
              </a>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {TRUST_BADGES.map((b) => {
                const Icon = b.icon;
                return (
                  <div key={b.label} className="flex flex-col items-center text-center gap-1.5">
                    <div className="w-11 h-11 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700"><Icon size={20} /></div>
                    <div className="text-xs font-semibold text-emerald-900/80">{b.label}</div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="relative">
            <img src={HERO_IMG} alt="Steve and Sadie from Scoop It" loading="lazy" className="rounded-2xl shadow-2xl shadow-emerald-900/15 w-full object-cover" />
            <div className="absolute -bottom-5 -left-5 bg-white rounded-xl shadow-xl p-4 border border-emerald-100">
              <div className="text-2xl">🎉</div>
              <div className="text-xs uppercase tracking-widest text-emerald-700/70 font-bold">Starting at just</div>
              <div className="font-extrabold text-2xl text-emerald-900">$25/scoop</div>
            </div>
          </div>
        </div>
      </Section>

      {/* How it works */}
      <Section className="bg-white">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold text-emerald-600 uppercase tracking-widest mb-2">Simple Process</div>
            <h2 className="font-extrabold text-3xl sm:text-4xl text-emerald-950 mb-3">How It Works</h2>
            <p className="text-emerald-900/70">Getting started is easy. We&apos;ve made the process simple so you can get back to enjoying your yard.</p>
          </div>
          <div className="grid md:grid-cols-4 gap-6">
            {STEPS.map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.n} className="p-6 rounded-2xl border border-emerald-100 bg-emerald-50/40 hover:bg-emerald-50 transition">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center">{s.n}</div>
                    <Icon size={20} className="text-emerald-700" />
                  </div>
                  <h3 className="font-extrabold text-lg text-emerald-950 mb-2">{s.t}</h3>
                  <p className="text-sm text-emerald-900/75 leading-relaxed">{s.d}</p>
                </div>
              );
            })}
          </div>
        </div>
      </Section>

      {/* Services */}
      <Section id="services" className="bg-emerald-50/40">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold text-emerald-600 uppercase tracking-widest mb-2">Our Services</div>
            <h2 className="font-extrabold text-3xl sm:text-4xl text-emerald-950 mb-3">Professional Poop Scooping Services</h2>
            <p className="text-emerald-900/70">Whether you have one dog or twenty, a small backyard or acres of land, we have a solution for you.</p>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {SERVICES.map((s) => (
              <div key={s.title} className="p-7 rounded-2xl bg-white border border-emerald-100 hover:shadow-xl hover:shadow-emerald-900/5 transition">
                <h3 className="font-extrabold text-xl text-emerald-950 mb-3">{s.title}</h3>
                <p className="text-emerald-900/75 mb-4 leading-relaxed">{s.body}</p>
                <ul className="space-y-2 mb-5">
                  {s.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2 text-sm text-emerald-900/85">
                      <span className="text-emerald-600 mt-1">●</span>{b}
                    </li>
                  ))}
                </ul>
                <Link to="/quote" className="inline-flex items-center text-emerald-700 font-bold text-sm hover:text-emerald-800">Learn More →</Link>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* Why */}
      <Section className="bg-white">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold text-emerald-600 uppercase tracking-widest mb-2">Why Scoop It</div>
            <h2 className="font-extrabold text-3xl sm:text-4xl text-emerald-950 mb-3">Built for Busy Dog Owners from Vaughan to Barrie</h2>
            <p className="text-emerald-900/70">Owner-operated, local routes, fast response times. We&apos;re not just another poop scooping company.</p>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {WHY.map((w) => {
              const Icon = w.icon;
              return (
                <div key={w.t} className="p-6 rounded-2xl border border-emerald-100 bg-emerald-50/30">
                  <div className="w-11 h-11 rounded-xl bg-emerald-600/15 text-emerald-700 flex items-center justify-center mb-3"><Icon size={20} /></div>
                  <h3 className="font-extrabold text-emerald-950 mb-1.5">{w.t}</h3>
                  <p className="text-sm text-emerald-900/75 leading-relaxed">{w.d}</p>
                </div>
              );
            })}
          </div>
        </div>
      </Section>

      {/* Service areas */}
      <Section id="areas" className="bg-emerald-900 text-emerald-50">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold text-emerald-300 uppercase tracking-widest mb-2">Service Areas</div>
            <h2 className="font-extrabold text-3xl sm:text-4xl mb-3">Serving Vaughan to Barrie Along the Hwy 400 Corridor</h2>
            <p className="text-emerald-200/80">Our core routes run the Hwy 400 corridor — Vaughan, King City, Aurora, Newmarket, Bradford, Innisfil and Barrie — with additional coverage across northern Simcoe County. If you don&apos;t see your area listed, contact us — we may still be able to help!</p>
          </div>
          <div className="text-center text-xs font-bold text-emerald-300 uppercase tracking-widest mb-4">Core Corridor Routes</div>
          <div className="flex flex-wrap justify-center gap-2.5 max-w-4xl mx-auto mb-10">
            {SERVICE_AREAS_PRIMARY.map((a) => {
              const slug = slugifyArea(a);
              if (CITY_SLUGS.has(slug)) {
                return (
                  <Link
                    key={a}
                    to={`/dog-waste-removal-${slug}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-emerald-500 text-emerald-950 text-sm font-bold hover:bg-emerald-400 transition shadow-lg shadow-emerald-950/20"
                    data-testid={`landing-area-link-${slug}`}
                  >
                    <MapPin size={13} /> {a}
                  </Link>
                );
              }
              return (
                <span key={a} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-emerald-500 text-emerald-950 text-sm font-bold shadow-lg shadow-emerald-950/20">
                  <MapPin size={13} /> {a}
                </span>
              );
            })}
          </div>
          <div className="text-center text-xs font-bold text-emerald-300/80 uppercase tracking-widest mb-4">Also Serving Northern Simcoe County</div>
          <div className="flex flex-wrap justify-center gap-2 max-w-4xl mx-auto mb-8">
            {SERVICE_AREAS_SECONDARY.map((a) => {
              const slug = slugifyArea(a);
              if (CITY_SLUGS.has(slug)) {
                return (
                  <Link
                    key={a}
                    to={`/dog-waste-removal-${slug}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-800/70 border border-emerald-700 text-sm font-semibold hover:bg-emerald-700 transition"
                    data-testid={`landing-area-link-${slug}`}
                  >
                    <MapPin size={12} /> {a}
                  </Link>
                );
              }
              return (
                <span key={a} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-800/70 border border-emerald-700 text-sm font-semibold">
                  <MapPin size={12} /> {a}
                </span>
              );
            })}
          </div>
          <div className="text-center">
            <Link to="/quote" className="inline-flex items-center px-6 py-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-bold">Check Your Area</Link>
          </div>
        </div>
      </Section>

      {/* Pricing */}
      <Section id="pricing" className="bg-white">
        <div className="max-w-5xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold text-emerald-600 uppercase tracking-widest mb-2">Pricing</div>
            <h2 className="font-extrabold text-3xl sm:text-4xl text-emerald-950 mb-3">Simple, Transparent Pricing</h2>
            <p className="text-emerald-900/70">No hidden fees, no contracts. Just reliable service at a fair price.</p>
          </div>
          <div className="grid md:grid-cols-2 gap-6 mb-8">
            <div className="p-8 rounded-2xl border-2 border-emerald-200 bg-emerald-50/40 relative">
              <div className="absolute -top-3 right-6 px-3 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-widest">Monthly billing available</div>
              <div className="text-xs font-bold uppercase tracking-widest text-emerald-700/70 mb-2">Regular Service</div>
              <div className="font-extrabold text-5xl text-emerald-950 mb-1">from $25</div>
              <div className="text-sm text-emerald-900/75 mb-4">per weekly visit · or ~$100/month all-in</div>
              <div className="text-xs text-emerald-900/70 mb-5">One predictable monthly invoice, auto-billed. Cancel anytime with a week&apos;s notice.</div>
              <Link to="/quote" className="inline-flex items-center px-5 py-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Book Weekly</Link>
            </div>
            <div className="p-8 rounded-2xl border-2 border-emerald-200 bg-emerald-50/40">
              <div className="text-xs font-bold uppercase tracking-widest text-emerald-700/70 mb-2">🌸 Spring Clean</div>
              <div className="font-extrabold text-5xl text-emerald-950 mb-1">from $100</div>
              <div className="text-sm text-emerald-900/75 mb-5">one-time deep clean</div>
              <Link to="/quote" className="inline-flex items-center px-5 py-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Book Spring Clean</Link>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4 mb-2">
            <div className="p-5 rounded-xl bg-emerald-100/60">
              <div className="flex items-center gap-2 mb-1"><span className="text-xl">🐾</span><h4 className="font-bold text-emerald-950">Take the Poop With Us</h4></div>
              <p className="text-sm text-emerald-900/75 mb-2">We bag it and take it away so you don&apos;t have to deal with it at all.</p>
              <span className="font-bold text-emerald-700">$5/visit</span>
            </div>
            <div className="p-5 rounded-xl bg-emerald-100/60">
              <div className="flex items-center gap-2 mb-1"><span className="text-xl">🌸</span><h4 className="font-bold text-emerald-950">Deodorizing Treatment</h4></div>
              <p className="text-sm text-emerald-900/75 mb-2">Pet-safe deodorizing for high-traffic areas or multi-pet households. Eco-friendly, lawn-safe.</p>
              <span className="font-bold text-emerald-700">Add-on at checkout</span>
            </div>
          </div>
          <p className="text-center text-sm text-emerald-900/70 mt-6">Need a custom plan? <Link to="/quote" className="text-emerald-700 font-bold hover:underline">Contact us</Link> for commercial or special pricing.</p>
        </div>
      </Section>

      {/* Who we serve */}
      <Section className="bg-emerald-50/40">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold text-emerald-600 uppercase tracking-widest mb-2">Who We Serve</div>
            <h2 className="font-extrabold text-3xl sm:text-4xl text-emerald-950 mb-3">For Dog Owners Who Value Their Time</h2>
            <p className="text-emerald-900/70">We&apos;re the local Hwy 400 corridor specialist — Vaughan to Barrie — not a franchise, not a call centre. A real owner-operated service built for people like you.</p>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {WHO_WE_SERVE.map((w) => {
              const Icon = w.icon;
              return (
                <div key={w.t} className="p-6 rounded-2xl bg-white border border-emerald-100">
                  <Icon size={22} className="text-emerald-700 mb-3" />
                  <h3 className="font-extrabold text-emerald-950 mb-1.5">{w.t}</h3>
                  <p className="text-sm text-emerald-900/75">{w.d}</p>
                </div>
              );
            })}
          </div>
          <div className="text-center mt-10">
            <Link to="/quote" className="inline-flex items-center px-6 py-3.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-lg shadow-emerald-600/20">Get Your Free Quote</Link>
          </div>
        </div>
      </Section>

      {/* FAQ */}
      <Section id="faq" className="bg-white">
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-10">
            <div className="text-xs font-bold text-emerald-600 uppercase tracking-widest mb-2">FAQ</div>
            <h2 className="font-extrabold text-3xl sm:text-4xl text-emerald-950 mb-3">Frequently Asked Questions</h2>
            <p className="text-emerald-900/70">Got questions? We&apos;ve got answers.</p>
          </div>
          <div className="space-y-3">
            {FAQ.map((f, i) => (
              <details key={i} className="group rounded-xl border border-emerald-100 bg-emerald-50/30 px-5 py-4 hover:bg-emerald-50/60 transition" data-testid={`scoopit-faq-${i}`}>
                <summary className="cursor-pointer font-bold text-emerald-950 flex items-center justify-between gap-3 list-none">
                  <span>{f.q}</span>
                  <span className="text-emerald-600 group-open:rotate-45 transition-transform text-2xl leading-none">+</span>
                </summary>
                <p className="text-sm text-emerald-900/80 mt-3 leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </Section>

      {/* Testimonials */}
      <Section className="bg-emerald-50/40">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-bold text-emerald-600 uppercase tracking-widest mb-2">Testimonials</div>
            <h2 className="font-extrabold text-3xl sm:text-4xl text-emerald-950 mb-3">What Our Customers Say</h2>
            <p className="text-emerald-900/70">Don&apos;t just take our word for it — hear from happy pet parents across Simcoe County.</p>
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            {TESTIMONIALS.map((t, i) => (
              <div key={i} className="p-6 rounded-2xl bg-white border border-emerald-100">
                <div className="flex gap-0.5 mb-3 text-amber-400">{Array.from({ length: 5 }).map((_, j) => <Star key={j} size={16} fill="currentColor" />)}</div>
                <p className="text-emerald-900/85 italic mb-4 leading-relaxed">&ldquo;{t.q}&rdquo;</p>
                <div className="text-sm">
                  <div className="font-bold text-emerald-950">{t.name}</div>
                  <div className="text-emerald-900/65">{t.loc}{t.pet ? ` · ${t.pet}` : ""}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* CTA */}
      <Section className="bg-emerald-600 text-white">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="font-extrabold text-3xl sm:text-4xl mb-4 leading-tight">Professional Dog Waste Removal — We Scoop So You Don&apos;t Have To</h2>
          <p className="text-emerald-50/90 mb-7 leading-relaxed text-lg">We visit your yard on a schedule that works for you — weekly, bi-weekly, or one-time — and remove every bit of dog waste so your family can enjoy a clean, safe outdoor space.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/quote" className="inline-flex items-center px-7 py-3.5 rounded-md bg-white text-emerald-700 hover:bg-emerald-50 font-bold shadow-lg" data-testid="scoopit-cta-quote">Get Your Free Quote</Link>
            <a href={`tel:${SITE.phone_e164}`} className="inline-flex items-center px-7 py-3.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white border-2 border-emerald-500 font-bold">{SITE.phone}</a>
          </div>
          <a href={`mailto:${SITE.email}`} className="inline-block mt-4 text-emerald-100 hover:text-white text-sm">{SITE.email}</a>
        </div>
      </Section>

      <Footer />
    </div>
  );
}
