/**
 * Hostname-based site resolver.
 *
 * One React codebase serves two marketing brands:
 *   simcoemobilewash.com → 'smw'  (orange power-washing brand)
 *   scoopit.dog          → 'scoopit'  (green pet-waste removal brand)
 *
 * Default is 'smw' — only scoopit.dog shows the pet-waste brand.
 * A ?site= query param overrides either way.
 * The dashboard (/login, /dashboard/*) is shared and ignores this.
 */

export const SITES = {
  smw: {
    slug: "smw",
    name: "Simcoe Mobile Wash",
    tagline: "Hot & Cold Water Power Washing",
    phone: "705-431-6653",
    phone_e164: "+17054316653",
    email: "info@simcoemobilewash.com",
    domain: "simcoemobilewash.com",
    brand_color: "#FF6611",
  },
  scoopit: {
    slug: "scoopit",
    name: "Scoop It",
    tagline: "Professional Dog Waste Removal",
    phone: "705-408-2208",
    phone_e164: "+17054082208",
    email: "woof@scoopit.dog",
    domain: "scoopit.dog",
    brand_color: "#16a34a",
    logoUrl: "https://customer-assets.emergentagent.com/job_5246b70e-cc81-4fbe-ac1a-afd02c705260/artifacts/4xr811l5_22.png",
  },
};

export function getActiveSite() {
  if (typeof window === "undefined") return SITES.smw;
  const host = window.location.hostname.toLowerCase();
  const qsOverride = new URLSearchParams(window.location.search).get("site");
  if (qsOverride && SITES[qsOverride]) return SITES[qsOverride];
  if (host.includes("scoopit.dog")) return SITES.scoopit;
  return SITES.smw;
}
