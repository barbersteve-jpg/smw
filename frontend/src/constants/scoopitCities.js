// Per-city SEO content for Scoop It (dog waste removal).
// Routes: /dog-waste-removal-{slug} — each city gets a dedicated, hand-written
// landing page so Google treats them as unique substantive pages, not template clones.

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

// 8 cities, each ~300 words of unique content. Tone: friendly, local, dog-owner empathy.
const CONTENT = {
  "barrie": {
    name: "Barrie",
    region: "Simcoe County",
    population: "~150,000",
    hook: "Barrie backyards take a beating — snow piles bury winter waste, spring thaws expose months of build-up, and summer means kids and dogs on the lawn together. We keep your yard clean year-round so the only thing your dog leaves behind is a pawprint.",
    neighborhoods: ["Allandale", "Painswick", "Letitia Heights", "Holly", "Sunnidale", "East Bayfield", "Ardagh Bluffs"],
    nearby: ["Innisfil", "Stroud", "Alcona", "Springwater"],
    highlights: [
      "Weekly residential service from $25 — flat per-visit pricing, no surprises",
      "Spring clean specialists — we know what Barrie yards look like after 5 months of snow cover",
      "Multi-dog households welcome — simple +$5/dog add-on, never a surprise on the invoice",
      "Optional deodorizing for high-traffic areas (Allandale and Painswick rentals especially)",
    ],
    faq: [
      { q: "Do you serve all of Barrie?", a: "Yes — north to south, east bayfield to west ridge. If you're inside city limits, we're on a weekly route within 24 hours of signup." },
      { q: "How long does a typical Barrie yard take?", a: "Most single-dog backyards take 10–15 minutes. Two-dog yards 15–20. We're efficient because we run dense local routes, which is how we keep the $25 price honest." },
    ],
  },
  "innisfil": {
    name: "Innisfil",
    region: "Simcoe County",
    population: "~44,000",
    hook: "Innisfil has grown fast — Alcona, Lefroy, Stroud, Big Bay Point — and a lot of those new builds came with big backyards and bigger dogs. We scoop while you're at the lake.",
    neighborhoods: ["Alcona", "Lefroy", "Stroud", "Big Bay Point", "Sandy Cove", "Belle Aire Beach"],
    nearby: ["Barrie", "Bradford", "Cookstown"],
    highlights: [
      "Cottage and waterfront properties — we work around boat days and BBQs",
      "Larger half-acre+ Alcona lots priced fairly (we measure, we don't guess)",
      "Bi-weekly snowbird schedule for seasonal residents",
      "Pet-safe deodorizing for properties near the lake — no runoff worries",
    ],
    faq: [
      { q: "Do you serve Innisfil Beach Park / Friday Harbour communities?", a: "Yes, we service all Innisfil including the lakefront neighbourhoods. Gate codes and shared-driveway access are no problem." },
      { q: "What if I have a really big yard in Alcona?", a: "Half-acre and up gets a custom quote — usually $30–45/visit depending on dogs and frequency. Still cheaper than your time on a Saturday morning." },
    ],
  },
  "orillia": {
    name: "Orillia",
    region: "Simcoe County",
    population: "~33,000",
    hook: "Between Lake Couchiching and Lake Simcoe, Orillia's a dog town. Cottages, year-rounders, downtown bungalows — we run a weekly Orillia route every Tuesday and Friday.",
    neighborhoods: ["West Ridge", "North Ward", "Atherley Narrows", "Couchiching Point", "Centennial Drive area"],
    nearby: ["Severn", "Washago", "Gravenhurst", "Ramara"],
    highlights: [
      "Couchiching Beach and waterfront yards — careful with native plantings",
      "Cottage opening/closing one-time cleans for seasonal property owners",
      "Multi-dog discounts for kennels and breeders",
      "Year-round service including winter — we scoop snow-covered waste",
    ],
    faq: [
      { q: "Do you service Ramara and Washago?", a: "Yes — anything within 15 minutes of downtown Orillia is on our route. Ramara gets a slight travel surcharge but most properties still fall under $30/visit." },
      { q: "Do you handle commercial like the Casino or local apartments?", a: "Absolutely. Apartment complexes, dog parks, and businesses get custom plans with monthly invoicing and multi-visit weekly schedules." },
    ],
  },
  "bradford": {
    name: "Bradford",
    region: "Simcoe County / York Region",
    population: "~38,000",
    hook: "Bradford is family-yard country — new subdivisions, fenced backyards, and a lot of two-dog households. We bring weekly reliability so you can spend Saturday with the kids, not the pooper scooper.",
    neighborhoods: ["Bond Head", "Bridgeport Heights", "Innisfil Heights border", "South Bradford"],
    nearby: ["Innisfil", "Newmarket", "East Gwillimbury", "Cookstown"],
    highlights: [
      "Tuesday and Friday Bradford routes — pick the day that suits your trash pickup",
      "New-build subdivisions (Bond Head, Bridgeport) all serviced",
      "Affordable bi-weekly option for smaller yards",
      "We text 30 min before arrival and after we're done",
    ],
    faq: [
      { q: "Do you take credit card or just e-transfer?", a: "Both. Monthly auto-billing on credit card is the most popular — no need to remember." },
      { q: "What if my fenced gate has a smart-lock?", a: "Send us the code or share temporary access through your app. We never share or store it outside our scheduling system." },
    ],
  },
  "newmarket": {
    name: "Newmarket",
    region: "York Region",
    population: "~88,000",
    hook: "Newmarket dog owners deserve their weekends back. We cover Stonehaven, Summerhill, Glenway, and everything in between — weekly scooping you can set and forget.",
    neighborhoods: ["Stonehaven", "Summerhill", "Glenway", "Bristol-London", "Armitage", "Woodland Hill"],
    nearby: ["Aurora", "East Gwillimbury", "Bradford", "King City"],
    highlights: [
      "Weekly Newmarket routes Wednesdays — most-requested service day",
      "Stonehaven and Summerhill — large lots get custom per-visit pricing",
      "Apartment and townhouse common-area scooping for property managers",
      "Eco-friendly deodorizing — safe for kids' play structures",
    ],
    faq: [
      { q: "Do you service Aurora and Newmarket together?", a: "Yes — Aurora is on the same route as Newmarket north, so signup from either side gets a quick start." },
      { q: "What about Yonge Street townhouse complexes?", a: "We have several property-manager clients along Yonge. Commercial agreements include liability docs and multi-visit weekly schedules." },
    ],
  },
  "wasaga-beach": {
    name: "Wasaga Beach",
    region: "Simcoe County",
    population: "~25,000",
    hook: "Wasaga Beach has more dogs per square kilometre than most Ontario towns. Sandy yards, year-round residents, and Airbnb dog-rental properties all need consistent scooping.",
    neighborhoods: ["Beach 1", "Beach 5", "Wasaga Sands", "Old Wasaga", "Stonebridge"],
    nearby: ["Collingwood", "Stayner", "Wasaga Beach Provincial Park"],
    highlights: [
      "Vacation-rental scoop-before-arrival turnaround service",
      "Sandy yard expertise — sand and waste mix that's not fun to deal with",
      "Year-round service including off-season",
      "Wasaga + Collingwood combined route — efficient pricing for both",
    ],
    faq: [
      { q: "Do you scoop sand-only yards near Beach 1?", a: "Yes. Sandy yards take a bit longer but our tools are designed for them — we sift, we don't just rake." },
      { q: "Can you scoop before my Airbnb guests arrive?", a: "Absolutely — we do turn-day scoops for rental property managers. Schedule it as part of your cleaning crew's day." },
    ],
  },
  "midland": {
    name: "Midland",
    region: "Simcoe County",
    population: "~17,000",
    hook: "Midland's small-town friendly meets big-yard responsibility. We've added Midland and Penetanguishene to our weekly Tuesday route — finally an affordable scoop service this far north.",
    neighborhoods: ["Downtown Midland", "Vindin Heights", "Bayport Village", "King-Yonge corridor"],
    nearby: ["Penetanguishene", "Tiny Township", "Victoria Harbour", "Wyebridge"],
    highlights: [
      "Weekly Midland-Penetanguishene route shared for travel efficiency",
      "Older neighbourhoods (downtown) and new builds (Vindin Heights) both supported",
      "Reasonable pricing despite the longer drive — same $25 starting rate",
      "Cottage country: one-time deep cleans for spring open-up",
    ],
    faq: [
      { q: "Do you serve Tiny Township and Christian Island?", a: "Tiny Township yes, on Tuesday routes. Christian Island is custom — call us." },
      { q: "Is service available in shoulder season?", a: "Yes — we run Midland Tuesdays from March through December. January–February we operate on weather-permitting basis." },
    ],
  },
  "collingwood": {
    name: "Collingwood",
    region: "Simcoe County",
    population: "~25,000",
    hook: "Collingwood's a town of trail walkers and ski-resort families. Big dogs, busy lives, and yards that need weekly attention to stay enjoyable. We're on the Tuesday Collingwood-Wasaga route.",
    neighborhoods: ["Cranberry", "Mountain View", "Blue Mountain Village area", "Stayner border"],
    nearby: ["Wasaga Beach", "Stayner", "Blue Mountains", "Thornbury"],
    highlights: [
      "Trail-adjacent properties — Pretty River and Georgian Trail neighbourhoods",
      "Multi-dog homes (hello golden retriever country)",
      "Spring after-snowmelt special — $100 deep clean rolls into weekly easily",
      "Pet-safe deodorize for shaded yards (those Blue Mountain pines, you know)",
    ],
    faq: [
      { q: "Do you service Thornbury and The Blue Mountains?", a: "Yes for Thornbury — Blue Mountain village condos and chalets handled with property-manager pricing." },
      { q: "Ski-season frequency change?", a: "We adapt easily — many customers go bi-weekly Dec-March then back to weekly Apr-Nov. Adjust anytime, no fees." },
    ],
  },
  "aurora": {
    name: "Aurora",
    region: "York Region",
    population: "~63,000",
    hook: "Aurora backyards are built for dogs — mature trees, fenced lots, and families who actually use their yards. We run Aurora on the same Wednesday route as Newmarket, so signup to first scoop is fast.",
    neighborhoods: ["Aurora Highlands", "Aurora Village", "Bayview Wellington", "Hills of St Andrew", "Aurora Grove"],
    nearby: ["Newmarket", "King City", "Richmond Hill", "Oak Ridges"],
    highlights: [
      "Wednesday Aurora-Newmarket route — dense and efficient, which keeps pricing at $25",
      "Mature-lot expertise — leaf cover and garden beds don't slow us down",
      "Multi-dog households: simple +$5/dog, no surprise invoices",
      "Optional pet-safe deodorizing for shaded yards under those big Aurora maples",
    ],
    faq: [
      { q: "Do you serve all of Aurora?", a: "Yes — Yonge to Bayview, Wellington to Bloomington. If you're in Aurora, you're on our Wednesday corridor route." },
      { q: "Can you coordinate with my landscaper or lawn service?", a: "Absolutely. Many Aurora customers have us scoop the day before mowing — just tell us your lawn day and we'll schedule around it." },
    ],
  },
  "king-city": {
    name: "King City",
    region: "York Region",
    population: "~27,000 (King Township)",
    hook: "King City means big properties — estate lots, hobby farms, and dogs with serious room to roam. Bigger yards mean more ground to cover, and that's exactly what we're set up for.",
    neighborhoods: ["King City Village", "Nobleton", "Schomberg", "Kingscross Estates", "Spring Hill"],
    nearby: ["Vaughan", "Aurora", "Nobleton", "Schomberg"],
    highlights: [
      "Estate and acreage specialists — we quote by area walked, fairly and transparently",
      "Nobleton and Schomberg included on the same King Township route",
      "Hobby farm friendly — we work around horses, chickens, and gated drives",
      "One-time spring deep cleans from $100 for larger properties",
    ],
    faq: [
      { q: "My property is over an acre — what does that cost?", a: "Estate lots get a custom quote, usually $35–60/visit depending on the area your dogs actually use. Most owners fence a dog run — we only charge for what we walk." },
      { q: "Do you serve Nobleton and Schomberg too?", a: "Yes — all of King Township is on our route. Nobleton and Schomberg are serviced the same day as King City." },
    ],
  },
  "vaughan": {
    name: "Vaughan",
    region: "York Region",
    population: "~350,000",
    hook: "Vaughan is the southern anchor of our Hwy 400 route — Maple, Woodbridge, Kleinburg, Thornhill. Big city, busy schedules, and thousands of backyards that need weekly attention. We scoop while you're stuck on the 400.",
    neighborhoods: ["Maple", "Woodbridge", "Kleinburg", "Thornhill", "Concord", "Vellore Village", "Patterson"],
    nearby: ["King City", "Richmond Hill", "Brampton border", "North York"],
    highlights: [
      "Weekly Vaughan routes — Maple and Woodbridge are our densest southern stops",
      "Townhouse and condo courtyard scooping for property managers",
      "Kleinburg estate lots priced by area walked, not guesswork",
      "We text 30 minutes before arrival and confirm when the yard is done",
    ],
    faq: [
      { q: "Which parts of Vaughan do you cover?", a: "All of it — Maple, Woodbridge, Kleinburg, Thornhill, Concord, and Vellore Village. We run the full Hwy 400 corridor from Vaughan up to Barrie." },
      { q: "Do you handle commercial properties like plazas or condo corporations?", a: "Yes — custom plans with monthly invoicing, liability documentation, and multi-visit weekly schedules for common areas and dog runs." },
    ],
  },
};

// Public list for nav, sitemap, footers
export const SCOOPIT_CITIES = Object.keys(CONTENT).map((slug) => ({
  slug,
  name: CONTENT[slug].name,
  region: CONTENT[slug].region,
}));

export function getScoopitCityBySlug(slug) {
  const m = CONTENT[slug];
  if (!m) return null;
  return { ...m, slug };
}

export function getAllScoopitCityPages() {
  return Object.keys(CONTENT).map((slug) => ({ slug, ...CONTENT[slug] }));
}

export { slugify };
