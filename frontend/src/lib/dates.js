/**
 * Date/time helpers that respect the user's local timezone.
 *
 * Why this exists: Mongo stores `scheduled_at` as a UTC ISO string like
 * "2026-06-26T12:00:00Z". Naively slicing characters 11–16 to get the time
 * ("12:00") shows the UTC value instead of what the user typed locally —
 * a job scheduled at 8 AM EDT renders as 12:00. These helpers convert
 * properly using the browser's timezone.
 */

const pad = (n) => String(n).padStart(2, "0");

/** YYYY-MM-DD in the browser's local timezone for an ISO string or Date. */
export function localDayKey(input) {
  if (!input) return "";
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** HH:mm in the browser's local timezone. */
export function fmtLocalTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** "Wed, Jun 24" in the browser's local timezone. */
export function fmtLocalDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

/** Local hour (0–23) for an ISO string. */
export function localHour(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.getHours();
}

/** Format an ISO string into `<input type="datetime-local">` value (YYYY-MM-DDTHH:mm) in local time. */
export function toDatetimeLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Format an ISO string into `<input type="date">` value (YYYY-MM-DD) in local time. */
export function toDateInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
