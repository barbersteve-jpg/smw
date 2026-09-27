import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Scroll a `?focus={id}` row into view and briefly highlight it. Wire into any
 * dashboard list page so deep-links from the customer profile drop the user
 * right on the row they clicked. Idempotent — safe to call every render;
 * only fires when `?focus=` is present AND the target row exists in the DOM.
 *
 * Usage on each row: data-focus-id="{item.id}"
 * The hook clears the query param after firing so a page refresh doesn't re-scroll.
 */
export default function useFocusScroll(rows) {
  const [searchParams, setSearchParams] = useSearchParams();
  const focusId = searchParams.get("focus");

  useEffect(() => {
    if (!focusId || !rows?.length) return undefined;
    // Wait a tick so the list has painted.
    const t = setTimeout(() => {
      const el = document.querySelector(`[data-focus-id="${window.CSS.escape(focusId)}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-4", "ring-firefox-orange/50", "rounded-lg", "transition-all");
      setTimeout(() => {
        el.classList.remove("ring-4", "ring-firefox-orange/50", "rounded-lg", "transition-all");
      }, 2400);
      // Strip the focus param so refresh/bookmark doesn't re-fire.
      const next = new URLSearchParams(searchParams);
      next.delete("focus");
      setSearchParams(next, { replace: true });
    }, 150);
    return () => clearTimeout(t);
  }, [focusId, rows, searchParams, setSearchParams]);
}
