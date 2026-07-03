/**
 * First-party analytics + GA4 loader.
 *
 * Design:
 *   1. Every visitor gets a stable `session_id` in localStorage — no PII,
 *      just a random UUID. Rotates after 30 days of inactivity.
 *   2. First-touch UTM params + referrer are captured on the first pageview
 *      of each session and re-attached to subsequent events (so a quote
 *      submission carries the campaign that originally brought the visitor).
 *   3. GA4 is loaded ONLY after cookie consent. First-party tracking runs
 *      regardless (aggregate, no personal info) — this is the piece that
 *      powers the in-dashboard Analytics page.
 *   4. Dashboard/tech/admin routes never call these functions (see
 *      AnalyticsProvider gating).
 */

import { api } from "@/lib/api";

const SESSION_KEY = "smw_analytics_session";
const FIRST_TOUCH_KEY = "smw_analytics_first_touch";
const CONSENT_KEY = "smw_cookie_consent";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const GA4_IDS = {
  smw: process.env.REACT_APP_GA4_ID_SMW || "",
  scoopit: process.env.REACT_APP_GA4_ID_SCOOPIT || "",
};

let _ga4Loaded = false;

// ---------- Session ----------
export function getSessionId() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const { id, updated } = JSON.parse(raw);
      if (id && Date.now() - (updated || 0) < SESSION_TTL_MS) {
        localStorage.setItem(SESSION_KEY, JSON.stringify({ id, updated: Date.now(), created: JSON.parse(raw).created || Date.now() }));
        return id;
      }
    }
  } catch { /* fresh session below */ }
  const id = (crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  localStorage.setItem(SESSION_KEY, JSON.stringify({ id, created: Date.now(), updated: Date.now() }));
  return id;
}

export function isFirstVisit() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return true;
    const { created, updated } = JSON.parse(raw);
    // "first pageview of the session" — created & updated within 1s of each other means just minted.
    return Math.abs((updated || 0) - (created || 0)) < 2000;
  } catch { return true; }
}

// ---------- UTM & referrer ----------
function parseUTM() {
  const p = new URLSearchParams(window.location.search);
  const utm = {
    utm_source: p.get("utm_source") || "",
    utm_medium: p.get("utm_medium") || "",
    utm_campaign: p.get("utm_campaign") || "",
    utm_content: p.get("utm_content") || "",
    utm_term: p.get("utm_term") || "",
  };
  // Also treat ?ref= and ?gclid= as coarse attribution
  if (!utm.utm_source && p.get("gclid")) { utm.utm_source = "google"; utm.utm_medium = "cpc"; }
  return utm;
}

function getFirstTouch() {
  try {
    const raw = localStorage.getItem(FIRST_TOUCH_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* fall through */ }
  const utm = parseUTM();
  const ft = {
    ...utm,
    referrer: document.referrer || "",
    landing_path: window.location.pathname + window.location.search,
    ts: Date.now(),
  };
  // Only persist if it has any signal
  if (utm.utm_source || document.referrer) {
    try { localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(ft)); } catch { /* noop */ }
  }
  return ft;
}

// ---------- Device / browser ----------
function detectDevice() {
  const ua = navigator.userAgent || "";
  if (/iPad|Tablet|Nexus 7|Kindle|Silk/i.test(ua)) return "tablet";
  if (/Mobi|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return "mobile";
  return "desktop";
}

function detectBrowser() {
  const ua = navigator.userAgent || "";
  if (/edg\//i.test(ua)) return "Edge";
  if (/chrome\//i.test(ua) && !/edg\//i.test(ua)) return "Chrome";
  if (/firefox\//i.test(ua)) return "Firefox";
  if (/safari\//i.test(ua) && !/chrome\//i.test(ua)) return "Safari";
  if (/opr\//i.test(ua)) return "Opera";
  return "Other";
}

// ---------- Tenant detection (matches lib/site.js) ----------
function detectTenant() {
  const host = window.location.hostname.toLowerCase();
  if (host.includes("scoopit.dog")) return "scoopit";
  const qs = new URLSearchParams(window.location.search).get("site");
  if (qs === "scoopit") return "scoopit";
  return "smw";
}

// ---------- Consent ----------
export function getConsent() {
  try { return localStorage.getItem(CONSENT_KEY) || ""; } catch { return ""; }
}

export function setConsent(value) {
  try { localStorage.setItem(CONSENT_KEY, value); } catch { /* noop */ }
  if (value === "accepted") loadGA4();
}

// ---------- GA4 ----------
export function loadGA4() {
  if (_ga4Loaded) return;
  const tenant = detectTenant();
  const gid = GA4_IDS[tenant];
  if (!gid) return;
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${gid}`;
  document.head.appendChild(s);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag("js", new Date());
  window.gtag("config", gid, { anonymize_ip: true, send_page_view: false });
  _ga4Loaded = true;
}

function gaEvent(name, params) {
  if (!_ga4Loaded || !window.gtag) return;
  try { window.gtag("event", name, params || {}); } catch { /* noop */ }
}

// ---------- Public API ----------
export async function trackPageview(path, extras = {}) {
  const sid = getSessionId();
  const tenant = detectTenant();
  const utm = parseUTM();
  const ft = getFirstTouch();
  // Prefer this-load UTM if present; else fall back to first-touch UTM
  const eff = {
    utm_source: utm.utm_source || ft.utm_source || "",
    utm_medium: utm.utm_medium || ft.utm_medium || "",
    utm_campaign: utm.utm_campaign || ft.utm_campaign || "",
    utm_content: utm.utm_content || ft.utm_content || "",
    utm_term: utm.utm_term || ft.utm_term || "",
  };
  const body = {
    tenant,
    session_id: sid,
    path: path || window.location.pathname,
    host: window.location.host,
    referrer: document.referrer || "",
    title: document.title || "",
    ...eff,
    device: detectDevice(),
    browser: detectBrowser(),
    screen: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
    is_first_visit: isFirstVisit(),
    landing: !!extras.landing,
  };
  try { await api.post("/analytics/pageview", body); } catch { /* fire-and-forget */ }
  gaEvent("page_view", { page_path: body.path, page_title: body.title });
}

export async function trackEvent(name, meta = {}) {
  const sid = getSessionId();
  const tenant = detectTenant();
  const body = { tenant, session_id: sid, name, path: window.location.pathname, meta };
  try { await api.post("/analytics/event", body); } catch { /* noop */ }
  gaEvent(name, meta);
}

/** Public helper — attach this ID to lead/quote submissions so we can join.
 *  Server never sees PII with it — only aggregate rollups. */
export function getAnalyticsSessionId() { return getSessionId(); }
