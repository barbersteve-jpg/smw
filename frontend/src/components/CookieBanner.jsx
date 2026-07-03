import { useEffect, useState } from "react";
import { getConsent, setConsent, loadGA4 } from "@/lib/analytics";

/**
 * Minimal PIPEDA-friendly cookie notice.
 * - Shows only on public marketing pages (gated by AnalyticsProvider)
 * - "Accept" turns on GA4; "Decline" leaves first-party analytics running
 *   (no cookies, aggregate only) but blocks Google's third-party script.
 */
export default function CookieBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const c = getConsent();
    if (!c) setVisible(true);
    else if (c === "accepted") loadGA4();
  }, []);

  if (!visible) return null;

  const accept = () => { setConsent("accepted"); setVisible(false); };
  const decline = () => { setConsent("declined"); setVisible(false); };

  return (
    <div
      role="dialog"
      aria-label="Cookie notice"
      data-testid="cookie-banner"
      className="fixed bottom-4 left-4 right-4 sm:left-6 sm:right-auto sm:max-w-md z-[9999] rounded-2xl bg-slate-900/95 text-white shadow-2xl backdrop-blur px-5 py-4 border border-white/10"
      style={{ animation: "cookieBannerIn .35s ease-out both" }}
    >
      <style>{`@keyframes cookieBannerIn { from { transform: translateY(24px); opacity: 0; } to { transform: none; opacity: 1; } }`}</style>
      <div className="text-sm leading-snug">
        We use cookies to understand where our visitors come from and improve your experience.
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={accept}
          data-testid="cookie-banner-accept"
          className="px-4 py-1.5 rounded-md bg-firefox-orange hover:bg-firefox-orange/90 text-white text-sm font-bold"
        >
          Accept
        </button>
        <button
          onClick={decline}
          data-testid="cookie-banner-decline"
          className="px-4 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white text-sm font-semibold"
        >
          Decline
        </button>
      </div>
    </div>
  );
}
