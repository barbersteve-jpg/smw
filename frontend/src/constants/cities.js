// Per-city SEO content. Each city gets its own dedicated landing page at
// /power-washing-{slug} — see CityPage.jsx + App.js.
// All content is intentionally short, hand-written, and uniquely tailored per
// city (no template-copy) so Google treats each page as substantive.

import { BIZ } from "@/constants/business";

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

// Hand-written, city-specific content. Keys are the canonical slug.
const CONTENT = {
  "barrie": {
    name: "Barrie",
    region: "Simcoe County",
    population: "~150,000",
    hook: "Lake-effect grime, salt-stained driveways and pollen-coated decks — Barrie homes get hit by it all. We bring hot water and a real soft-wash rig to your door, six days a week.",
    neighborhoods: ["Allandale", "Painswick", "Letitia Heights", "Holly", "Sunnidale", "East Bayfield", "Kempenfelt Bay waterfront"],
    nearby: ["Innisfil", "Stroud", "Alcona", "Orillia"],
    highlights: [
      "Hot-water exterior house washing — algae, mildew and pollen off vinyl, brick and stucco",
      "Driveway & sidewalk concrete cleaning — winter salt and tire marks gone",
      "Deck and fence restoration with low-pressure soft wash",
      "Commercial storefront and dumpster pad cleaning along Bayfield, Dunlop and Mapleview",
    ],
    faq: [
      { q: "Do you wash homes on Kempenfelt Bay and the waterfront?", a: "Yes — we work all along the Bay including Tollendal, Big Bay Point and Centennial Beach. Our rig is fully self-contained so we don't need to tap your tap." },
      { q: "How fast can you get to a Barrie property?", a: "Most Barrie quotes get a same-week visit. After-hours and weekend bookings available for fleet and commercial accounts." },
    ],
  },
  "orillia": {
    name: "Orillia",
    region: "Simcoe County",
    population: "~33,000",
    hook: "Between Lake Couchiching and Lake Simcoe, Orillia's homes deal with a lot of waterborne grime. We bring the heat — literally — to lift it off cottages, decks and driveways.",
    neighborhoods: ["West Ridge", "North Ward", "Centennial Drive area", "Atherley Narrows", "Couchiching Point"],
    nearby: ["Gravenhurst", "Severn", "Washago", "Barrie"],
    highlights: [
      "Cottage opening / closing wash packages",
      "Boathouse and dock soft-wash (no high-pressure damage)",
      "Roof moss & lichen treatment for shaded north-facing homes",
      "Concrete & paver patio restoration",
    ],
    faq: [
      { q: "Do you service Orillia year-round?", a: "Yes. We run hot-water rigs and can de-ice and thaw frozen drains in the winter months too." },
      { q: "Do you work on heritage brick homes downtown?", a: "Absolutely. Heritage brick gets a low-pressure soft wash and an enzyme-based cleaner — no etching, no mortar damage." },
    ],
  },
  "collingwood": {
    name: "Collingwood",
    region: "Simcoe County",
    population: "~25,000",
    hook: "Salt air off Georgian Bay and ski-season grit do a number on Collingwood homes. We mobile-wash homes, chalets and Blue Mountain rental properties on a flexible schedule.",
    neighborhoods: ["Downtown", "Cranberry", "Wyldewood", "Lighthouse Point", "Mountain Springs"],
    nearby: ["Wasaga Beach", "Stayner", "Thornbury", "Blue Mountain"],
    highlights: [
      "Vacation rental turnover power washing — between guest bookings",
      "Cedar shake and shingle soft wash",
      "Chalet driveway and walkway de-grease",
      "Restaurant patio and exterior cleaning along Hurontario",
    ],
    faq: [
      { q: "Can you coordinate with our Airbnb cleaner?", a: "Yes — we partner with several short-term-rental cleaners in Collingwood and can schedule exterior wash to wrap before guest check-in." },
    ],
  },
  "innisfil": {
    name: "Innisfil",
    region: "Simcoe County",
    population: "~43,000",
    hook: "From Big Bay Point to the 4th line, Innisfil properties are spread out — but our mobile rig brings the wash to your driveway, no truck-to-tap needed.",
    neighborhoods: ["Alcona", "Sandy Cove", "Big Bay Point", "Lefroy", "Stroud", "Cookstown"],
    nearby: ["Barrie", "Bradford", "Lefroy", "Stroud"],
    highlights: [
      "Waterfront cottage exterior wash",
      "Lakeside boathouse and pier wash",
      "Long-driveway concrete & gravel-paver pressure cleaning",
      "Pole-barn and shed exterior wash",
    ],
    faq: [
      { q: "We're on a private lane — can you still service us?", a: "Yes. Our F-150 + trailer setup handles most rural lanes. We'll confirm clearance on the booking call." },
    ],
  },
  "gravenhurst": {
    name: "Gravenhurst",
    region: "Muskoka",
    population: "~13,000",
    hook: "The gateway to Muskoka — and to a thousand pollen-coated docks every spring. We wash cottages, boathouses and decks from Lake Muskoka to Sparrow Lake.",
    neighborhoods: ["Downtown", "Muskoka Bay", "Sparrow Lake", "Kahshe Lake"],
    nearby: ["Bracebridge", "Orillia", "Washago"],
    highlights: [
      "Spring cottage opening exterior wash",
      "Pollen and pine-sap removal from cedar siding",
      "Wharf and boathouse moss treatment",
      "Long-driveway pressure cleaning",
    ],
    faq: [
      { q: "Are you insured for cottage country work?", a: "Yes — fully insured and WSIB-covered. Insurance certificate available on request before we step on the property." },
    ],
  },
  "wasaga-beach": {
    name: "Wasaga Beach",
    region: "Simcoe County",
    population: "~25,000",
    hook: "Sand, sun and salt air slowly chew up Wasaga homes and rentals. We bring hot water to lift it off siding, decks and patios — without damaging the finishes.",
    neighborhoods: ["Beach 1", "Beach 5", "Brock Beach", "Allenwood"],
    nearby: ["Collingwood", "Stayner", "Elmvale"],
    highlights: [
      "Beach-rental exterior wash & deck refresh",
      "Vinyl-siding sand & salt removal",
      "Driveway and patio degrease for BBQ areas",
    ],
    faq: [
      { q: "Can you wash rental cabins between bookings?", a: "Yes — we schedule tight turnover windows on Saturday mornings to keep your Airbnb gleaming for the next guest." },
    ],
  },
  "penetanguishene": {
    name: "Penetanguishene",
    region: "Simcoe County",
    population: "~9,000",
    hook: "Penetang's mix of heritage homes and Georgian Bay cottages calls for a careful, hot-water touch. We bring both.",
    neighborhoods: ["Town centre", "Champlain Road", "Awenda area"],
    nearby: ["Midland", "Tay", "Awenda"],
    highlights: [
      "Heritage brick soft wash",
      "Cottage exterior + dock wash",
      "Marine equipment and trailer wash",
    ],
    faq: [
      { q: "Do you wash boats and trailers?", a: "Yes — we do trailer, hull, and pontoon washing on-site." },
    ],
  },
  "midland": {
    name: "Midland",
    region: "Simcoe County",
    population: "~17,000",
    hook: "From the Midland harbour to Little Lake, we keep homes, marinas and commercial buildings clean year-round.",
    neighborhoods: ["Town centre", "Bay Street", "Little Lake", "Harbourside"],
    nearby: ["Penetanguishene", "Tay", "Victoria Harbour"],
    highlights: [
      "Marina dock and boathouse wash",
      "Restaurant and brewery exterior cleaning",
      "Residential driveway & house wash",
    ],
    faq: [
      { q: "Can you wash large commercial buildings?", a: "Yes — we have telescoping wands and lift-friendly setups for 2- and 3-storey commercial exteriors." },
    ],
  },
  "tay": {
    name: "Tay",
    region: "Simcoe County",
    population: "~10,000",
    hook: "Victoria Harbour, Port McNicoll, Waubaushene — Tay Township is spread thin and we cover all of it with our mobile rig.",
    neighborhoods: ["Victoria Harbour", "Port McNicoll", "Waubaushene"],
    nearby: ["Midland", "Penetanguishene", "Severn"],
    highlights: [
      "Waterfront cottage wash",
      "Long-driveway pressure cleaning",
      "Farm and equipment wash",
    ],
    faq: [
      { q: "Do you wash farm equipment?", a: "Yes — tractors, combines, sprayers and grain bins. Hot water cuts through baked-on field debris fast." },
    ],
  },
  "bradford": {
    name: "Bradford",
    region: "Simcoe County",
    population: "~36,000",
    hook: "Holland Marsh muck, GTA commuter grit and big new builds — Bradford homes deserve a proper wash. We bring hot water, soft-wash chemistry and a no-overspray promise.",
    neighborhoods: ["Bond Head", "Bradford West Gwillimbury", "Hwy 88 corridor"],
    nearby: ["Innisfil", "Cookstown", "East Gwillimbury"],
    highlights: [
      "New-build construction dust & overspray cleanup",
      "House wash on stucco, brick and vinyl",
      "Driveway, walkway and porch pressure cleaning",
    ],
    faq: [
      { q: "I just bought a new build — can you remove construction grime?", a: "Yes — we specialize in new-build move-in washes. Includes window sill dust, brick efflorescence, and concrete cement-haze removal." },
    ],
  },
  "stroud": {
    name: "Stroud",
    region: "Simcoe County",
    population: "~3,000",
    hook: "Stroud's mix of acreage homes and growing subdivisions means a lot of long driveways and big roofs to clean. We're built for it.",
    neighborhoods: ["Stroud village", "Killarney Beach Rd", "9th Line"],
    nearby: ["Innisfil", "Barrie", "Alcona"],
    highlights: [
      "Long-driveway concrete and asphalt wash",
      "Large-acreage house and outbuilding wash",
      "Pole-barn and shed wash",
    ],
    faq: [
      { q: "Do you wash asphalt driveways?", a: "Yes — with the right pressure and surface cleaner, we restore asphalt without stripping the binder. We can also reseal if requested." },
    ],
  },
  "alcona": {
    name: "Alcona",
    region: "Simcoe County (Innisfil)",
    population: "~13,000",
    hook: "Alcona's south-Innisfil subdivisions and Lake Simcoe waterfront make us a regular sight on these streets. Mobile, hot-water, no fuss.",
    neighborhoods: ["Sandycove", "Webster Blvd", "Innisfil Beach Road"],
    nearby: ["Innisfil", "Stroud", "Big Bay Point"],
    highlights: [
      "Vinyl siding wash on new subdivisions",
      "Driveway and walkway concrete wash",
      "Backyard deck and fence wash",
    ],
    faq: [
      { q: "Do you offer recurring annual maintenance?", a: "Yes — many Alcona homeowners book a yearly spring exterior wash. We'll set a reminder and confirm before the visit." },
    ],
  },
  "big-bay-point": {
    name: "Big Bay Point",
    region: "Simcoe County (Innisfil)",
    population: "Small community",
    hook: "Lake Simcoe waterfront cottages and Friday Harbour rentals — we handle them all with care.",
    neighborhoods: ["Big Bay Point", "Friday Harbour", "20th Sideroad"],
    nearby: ["Alcona", "Lefroy", "Innisfil"],
    highlights: [
      "Cottage exterior soft-wash",
      "Lakeside deck and dock cleaning",
      "Boathouse moss & algae treatment",
    ],
    faq: [
      { q: "Can you work on a private waterfront lot?", a: "Yes — and we use eco-safe surfactants near the water line." },
    ],
  },
  "lefroy": {
    name: "Lefroy",
    region: "Simcoe County (Innisfil)",
    population: "~2,500",
    hook: "Quiet, lakeside, and ours to serve. Cottage and home exterior wash with hot water, eco surfactants.",
    neighborhoods: ["Lefroy", "Innisfil Beach Road south", "Belle Aire Beach"],
    nearby: ["Alcona", "Big Bay Point", "Bradford"],
    highlights: [
      "Year-round cottage exterior wash",
      "Septic-safe cleaning solutions",
      "Quick same-week scheduling",
    ],
    faq: [
      { q: "Are your cleaners septic-safe?", a: "Yes — we use biodegradable, septic-safe surfactants on every residential job." },
    ],
  },
  "bradford-west-gwillimbury": {
    name: "Bradford West Gwillimbury",
    region: "Simcoe County",
    population: "~42,000",
    hook: "BWG's mix of farms, subdivisions and the Holland Marsh keeps us busy. From greenhouse exteriors to suburban driveways, we wash it all.",
    neighborhoods: ["Bond Head", "Bradford", "Hwy 11 corridor"],
    nearby: ["Bradford", "Innisfil", "East Gwillimbury"],
    highlights: [
      "Greenhouse and barn exterior wash",
      "Suburban driveway & house wash",
      "Equipment wash for marsh farms",
    ],
    faq: [
      { q: "Do you wash greenhouses?", a: "Yes — we use low-pressure soft-wash systems on poly and glass, with light surfactants that won't harm plants." },
    ],
  },
  "alliston": {
    name: "Alliston",
    region: "Simcoe County (New Tecumseth)",
    population: "~21,000",
    hook: "Honda-town and farm country — Alliston gets dust and dirt from both sides. We bring the hot water.",
    neighborhoods: ["Downtown", "Boyne River area", "Industrial Pkwy"],
    nearby: ["Tecumseth", "Beeton", "Tottenham"],
    highlights: [
      "Residential house and driveway wash",
      "Auto-shop and warehouse exterior wash",
      "Farm equipment and pole-barn wash",
    ],
    faq: [
      { q: "Can you wash a Honda plant supplier's shop?", a: "Yes — we have several active commercial accounts in the Alliston industrial park. Insurance & WSIB on file." },
    ],
  },
  "tecumseth": {
    name: "Tecumseth",
    region: "Simcoe County",
    population: "Rural township",
    hook: "Sprawling acreages, hobby farms and small-town homes. We bring the wash to you — no need to drag a hose out.",
    neighborhoods: ["Beeton", "Tottenham", "Rural Tecumseth"],
    nearby: ["Alliston", "Bradford", "Cookstown"],
    highlights: [
      "Acreage house, barn and outbuilding wash",
      "Long-driveway pressure cleaning",
      "Equipment & livestock-trailer wash",
    ],
    faq: [
      { q: "Do you wash horse trailers?", a: "Yes — interior and exterior, with hot water and a livestock-safe degreaser." },
    ],
  },
  "georgina": {
    name: "Georgina",
    region: "York Region",
    population: "~47,000",
    hook: "Keswick, Sutton, Pefferlaw — Georgina's spread along Lake Simcoe and we cover it all with our mobile hot-water rig.",
    neighborhoods: ["Keswick", "Sutton", "Pefferlaw", "Jackson's Point"],
    nearby: ["Innisfil (across the lake)", "East Gwillimbury", "Beaverton"],
    highlights: [
      "Lakeside cottage and cabin wash",
      "Subdivision driveway and house wash",
      "Marina and ice-fishing-hut wash (yes, really)",
    ],
    faq: [
      { q: "Do you really wash ice huts?", a: "We do — at end of season, an ice hut washes up like new with a hot-water + degreaser pass." },
    ],
  },
};

// Build the public list (name, slug, region) for nav, sitemap, internal links.
export const CITIES = BIZ.cities.map((name) => {
  const slug = slugify(name);
  const meta = CONTENT[slug];
  return {
    name: meta?.name || name,
    slug,
    region: meta?.region || "Service area",
    hasContent: !!meta,
  };
});

export function getCityBySlug(slug) {
  const m = CONTENT[slug];
  if (!m) return null;
  return { ...m, slug };
}

export function getAllCityPages() {
  return Object.keys(CONTENT).map((slug) => ({ slug, ...CONTENT[slug] }));
}
