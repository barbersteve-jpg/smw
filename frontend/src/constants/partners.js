// Real-estate / referral partner directory.
// Each entry powers /partners/:slug rate cards.
//
// To add a new partner: append an object below. Slug must be URL-safe.
// Optional fields fall back to sensible defaults.

export const PARTNERS = [
  {
    slug: "max-viskovich",
    name: "Max Viskovich",
    role: "Real Estate Agent",
    // Packages, intro copy and pricing all use defaults — edit per-partner if needed.
  },
  // Example additional partner:
  // { slug: "jane-doe", name: "Jane Doe", role: "Real Estate Agent" },
];

export function getPartnerBySlug(slug) {
  return PARTNERS.find((p) => p.slug === slug) || null;
}
