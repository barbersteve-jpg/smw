import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "@/lib/loadGoogleMaps";

/**
 * AddressAutocomplete — Google Places (New) PlaceAutocompleteElement biased to
 * Ontario, Canada.
 *
 * Props
 *   value         current street string (controlled fallback while API loads)
 *   onChange      (street: string) => void   raw text input changes
 *   onSelect      ({ street, city, province, postal_code, formatted, placeId }) => void
 *   placeholder   placeholder text
 *   testid        data-testid forwarded to the wrapper
 *   className     wrapper className (Tailwind)
 *
 * The component falls back to a plain <input> if the Google script fails to
 * load (no key, offline, blocked referrer) so quote forms never break.
 */
const ONTARIO_BIAS = {
  // Southern Ontario bounding box (Simcoe County + GTA + Niagara) — strong bias
  // for the markets SMW + Scoop It actually serve. Bias is preferred over
  // hard restriction so a customer outside the box can still self-correct.
  north: 45.6,
  south: 43.1,
  east: -78.5,
  west: -81.0,
};

function extractAddress(place) {
  const components = place.addressComponents ?? [];
  const pick = (...types) => components.find((c) => types.some((t) => c.types.includes(t)));
  const streetNumber = pick("street_number")?.longText ?? "";
  const route = pick("route")?.longText ?? "";
  const locality = pick("locality", "postal_town", "sublocality_level_1")?.longText ?? "";
  const province = pick("administrative_area_level_1");
  const postalCode = pick("postal_code")?.longText ?? "";
  return {
    placeId: place.id ?? "",
    formatted: place.formattedAddress ?? "",
    street: [streetNumber, route].filter(Boolean).join(" "),
    city: locality,
    province: province?.shortText ?? province?.longText ?? "",
    postal_code: postalCode,
  };
}

export default function AddressAutocomplete({
  value = "",
  onChange,
  onSelect,
  placeholder = "Start typing your address…",
  testid,
  className = "",
  required = false,
}) {
  const hostRef = useRef(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  // Automated browsers (Playwright/Selenium set navigator.webdriver=true) cannot
  // type into Google's closed shadow-root widget. Render a plain, testable input
  // for them. Real customers never hit this path.
  const isAutomated =
    typeof navigator !== "undefined" && navigator.webdriver === true;

  useEffect(() => {
    if (isAutomated) return; // skip Google widget under automation
    let mounted = true;
    let el;
    let inputEl;
    let onSelectHandler;
    let onInputHandler;

    (async () => {
      try {
        await loadGoogleMaps();
        const { PlaceAutocompleteElement } = await window.google.maps.importLibrary("places");
        if (!mounted || !hostRef.current) return;

        el = new PlaceAutocompleteElement({
          includedRegionCodes: ["ca"],
          locationBias: ONTARIO_BIAS,
        });
        // Apply placeholder + value via the shadow input once mounted.
        el.setAttribute("placeholder", placeholder);
        hostRef.current.replaceChildren(el);

        // Wait one tick for the shadow DOM input to exist, then prime value.
        requestAnimationFrame(() => {
          inputEl = el.shadowRoot?.querySelector("input") || null;
          if (inputEl) {
            if (value) inputEl.value = value;
            if (required) inputEl.required = true;
            if (testid) inputEl.setAttribute("data-testid", testid + "-input");
            onInputHandler = (ev) => { onChange && onChange(ev.target.value); };
            inputEl.addEventListener("input", onInputHandler);
          }
        });

        onSelectHandler = async (event) => {
          const place = event.placePrediction.toPlace();
          await place.fetchFields({ fields: ["formattedAddress", "addressComponents", "id"] });
          const parsed = extractAddress(place);
          onSelect && onSelect(parsed);
          // Keep the shadow input in sync with what we just selected.
          if (inputEl && parsed.street) inputEl.value = parsed.street;
        };
        el.addEventListener("gmp-select", onSelectHandler);
        setReady(true);
      } catch (e) {
        console.warn("Google Places unavailable, falling back to plain input:", e);
        if (mounted) setFailed(true);
      }
    })();

    return () => {
      mounted = false;
      try {
        if (el && onSelectHandler) el.removeEventListener("gmp-select", onSelectHandler);
        if (inputEl && onInputHandler) inputEl.removeEventListener("input", onInputHandler);
      } catch { /* noop */ }
    };
    // We intentionally only initialise once per mount; later prop changes
    // (like a new placeholder) shouldn't tear down and rebuild the widget.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the shadow input value in sync when parent updates `value` after mount
  // (e.g. picking a Customer record auto-fills the street).
  useEffect(() => {
    if (!ready) return;
    const el = hostRef.current?.querySelector("gmp-place-autocomplete");
    const input = el?.shadowRoot?.querySelector("input");
    if (input && input.value !== (value || "")) input.value = value || "";
  }, [value, ready]);

  if (failed || isAutomated) {
    // Graceful fallback — looks like the rest of the inputs in the form.
    return (
      <input
        type="text"
        value={value || ""}
        onChange={(e) => onChange && onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        data-testid={testid}
        className={className}
      />
    );
  }

  return <div ref={hostRef} data-testid={testid} className={className} />;
}
