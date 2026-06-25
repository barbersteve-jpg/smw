/**
 * Loads the Google Maps JavaScript API using Google's official dynamic
 * library bootstrap loader (`google.maps.importLibrary`).
 *
 * Key comes from REACT_APP_GOOGLE_MAPS_API_KEY. It is a public browser key —
 * protect it with referrer + API restrictions in Google Cloud Console.
 */
let loaderPromise = null;

function injectBootstrap(key) {
  // Google's official inline bootstrap that exposes
  // `google.maps.importLibrary(name)`. Adapted from
  // https://developers.google.com/maps/documentation/javascript/load-maps-js-api
  ((g) => {
    var h, a, k, p = "The Google Maps JavaScript API",
        c = "google", l = "importLibrary", q = "__ib__",
        m = document, b = window;
    b = b[c] || (b[c] = {});
    var d = b.maps || (b.maps = {}),
        r = new Set(),
        e = new URLSearchParams(),
        u = () => h || (h = new Promise(async (f, n) => {
          await (a = m.createElement("script"));
          e.set("libraries", [...r] + "");
          for (k in g) e.set(k.replace(/[A-Z]/g, (t) => "_" + t[0].toLowerCase()), g[k]);
          e.set("callback", c + ".maps." + q);
          a.src = `https://maps.${c}apis.com/maps/api/js?` + e;
          d[q] = f;
          a.onerror = () => (h = n(Error(p + " could not load.")));
          a.nonce = m.querySelector("script[nonce]")?.nonce || "";
          m.head.append(a);
        }));
    d[l] ? console.warn(p + " only loads once. Ignoring:", l)
         : d[l] = (f, ...n) => r.add(f) && u().then(() => d[l](f, ...n));
  })({ key, v: "weekly" });
}

export function loadGoogleMaps() {
  if (loaderPromise) return loaderPromise;
  const key = process.env.REACT_APP_GOOGLE_MAPS_API_KEY;
  if (!key) {
    loaderPromise = Promise.reject(new Error("Missing REACT_APP_GOOGLE_MAPS_API_KEY"));
    return loaderPromise;
  }
  if (typeof window.google?.maps?.importLibrary !== "function") {
    injectBootstrap(key);
  }
  // Resolve once importLibrary is available, then preload the `places` lib.
  loaderPromise = (async () => {
    for (let i = 0; i < 50 && typeof window.google?.maps?.importLibrary !== "function"; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    if (typeof window.google?.maps?.importLibrary !== "function") {
      loaderPromise = null;
      throw new Error("Google Maps importLibrary never became available");
    }
    await window.google.maps.importLibrary("places");
  })();
  return loaderPromise;
}
