import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { trackPageview } from "@/lib/analytics";
import CookieBanner from "@/components/CookieBanner";

/**
 * Fires a pageview on every public route change and renders the cookie
 * banner. Skips /dashboard, /tech, /login, /register — those are internal
 * surfaces and shouldn't inflate visit counts.
 */
const SKIP_PREFIXES = ["/dashboard", "/tech", "/login", "/register"];

export default function AnalyticsProvider() {
  const loc = useLocation();
  const first = useRef(true);

  useEffect(() => {
    const path = loc.pathname + loc.search;
    if (SKIP_PREFIXES.some((p) => loc.pathname.startsWith(p))) return;
    trackPageview(path, { landing: first.current });
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.pathname, loc.search]);

  // Never render the cookie banner on admin/tech surfaces
  if (SKIP_PREFIXES.some((p) => loc.pathname.startsWith(p))) return null;
  return <CookieBanner />;
}
