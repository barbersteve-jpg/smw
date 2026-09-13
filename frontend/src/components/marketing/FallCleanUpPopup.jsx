import { useEffect, useState } from "react";
import { X, Clock } from "lucide-react";

const STORAGE_KEY = "smw-fall-cleanup-popup-seen-v1";

/**
 * First-visit Fall Clean Up announcement modal.
 *
 * Shows once per browser (localStorage flag), 900ms after mount so the
 * homepage above-the-fold paints first. Dismissable via X, Escape, or
 * backdrop click. CTA links to /fall-cleanup.
 */
export default function FallCleanUpPopup() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY)) return;
    } catch {
      // localStorage may be blocked (private mode) — still show once per tab
    }
    const t = setTimeout(() => setOpen(true), 900);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    // Lock body scroll while modal is open
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  const close = () => {
    try { localStorage.setItem(STORAGE_KEY, String(Date.now())); } catch { /* noop */ }
    setOpen(false);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center px-4 py-8 bg-firefox-deep/70 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={close}
      data-testid="fall-cleanup-popup"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fall-cleanup-popup-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* Close (X) */}
        <button
          type="button"
          onClick={close}
          data-testid="fall-cleanup-popup-close"
          aria-label="Close announcement"
          className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-white/90 backdrop-blur hover:bg-white text-firefox-deep flex items-center justify-center shadow-md transition"
        >
          <X size={18} />
        </button>

        {/* Green gradient header with Simcoe Clean logo */}
        <div
          className="text-white px-8 pt-10 pb-8 text-center"
          style={{ background: "linear-gradient(135deg, #22c55e 0%, #15803d 100%)" }}
        >
          <div className="w-24 h-24 mx-auto rounded-full bg-white flex items-center justify-center mb-4 shadow-lg p-2">
            <img
              src="/images/simcoe-clean-logo.webp"
              alt="Simcoe Clean"
              className="w-full h-full object-contain"
              data-testid="fall-cleanup-popup-logo"
            />
          </div>
          <div className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/90 mb-2">
            Now offering
          </div>
          <h2
            id="fall-cleanup-popup-title"
            className="font-display font-black text-3xl sm:text-4xl leading-tight"
          >
            Fall Clean Up!
          </h2>
        </div>

        <div className="px-8 py-6 text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-500/10 text-red-600 text-xs font-bold uppercase tracking-widest">
            <Clock size={12} /> Spacing filling up fast
          </div>

          <p className="text-firefox-deep/80 text-base leading-relaxed">
            Leaf raking, hedge trim, gutter clear & full winter prep — book
            your slot before Steve&apos;s calendar fills up.
          </p>

          <a
            href="/fall-cleanup"
            onClick={close}
            data-testid="fall-cleanup-popup-cta"
            className="block w-full py-4 rounded-md text-white font-black text-lg shadow-lg transition"
            style={{ backgroundColor: "#16a34a", boxShadow: "0 10px 25px -10px rgba(34,197,94,0.6)" }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#15803d")}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#16a34a")}
          >
            Book NOW
          </a>

          <button
            type="button"
            onClick={close}
            data-testid="fall-cleanup-popup-dismiss"
            className="text-sm text-firefox-deep/55 hover:text-firefox-deep underline underline-offset-2"
          >
            Maybe later
          </button>
        </div>
      </div>
    </div>
  );
}
