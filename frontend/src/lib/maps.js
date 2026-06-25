/**
 * Google Maps deep-link helpers.
 *
 * `mapsSearchUrl` opens to the address pin (good for admin / desktop — verify location).
 * `mapsDirectionsUrl` opens turn-by-turn directions (good for field techs on mobile —
 *  triggers the native Google Maps app on iOS/Android, falls back to web on desktop).
 */
export function mapsSearchUrl(address, placeId) {
  if (!address && !placeId) return null;
  const params = new URLSearchParams({ api: "1" });
  if (address) params.set("query", address);
  if (placeId) params.set("query_place_id", placeId);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

export function mapsDirectionsUrl(address, placeId) {
  if (!address && !placeId) return null;
  const params = new URLSearchParams({ api: "1" });
  if (address) params.set("destination", address);
  if (placeId) params.set("destination_place_id", placeId);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
