import { useMemo, useState } from "react";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import { CITIES } from "@/constants/cities";
import { SCOOPIT_CITIES } from "@/constants/scoopitCities";
import { Copy, QrCode, Download, ExternalLink, Link as LinkIcon, Check } from "lucide-react";

const TENANTS = {
  smw: {
    label: "Simcoe Mobile Wash",
    color: "#FF6611",
    origin: "https://www.simcoemobilewash.com",
    pathFor: (slug) => (slug === "__home__" ? "/" : `/power-washing-${slug}`),
    cities: () => CITIES.map((c) => ({ slug: c.slug, name: c.name })),
  },
  scoopit: {
    label: "Scoop It",
    color: "#16a34a",
    origin: "https://scoopit.dog",
    pathFor: (slug) => (slug === "__home__" ? "/" : `/dog-waste-removal-${slug}`),
    cities: () => SCOOPIT_CITIES.map((c) => ({ slug: c.slug, name: c.name })),
  },
};

/** Prebuilt channel presets. `source`+`medium` are the two GA-friendly buckets
 *  that map cleanly into the Sources card on /dashboard/analytics. */
const PRESETS = [
  { key: "gbp_post", label: "Google Business post", source: "google_business", medium: "organic", icon: "🏷" },
  { key: "gbp_button", label: "Google Business — Website button", source: "google_business", medium: "profile", icon: "🔗" },
  { key: "google_ads", label: "Google Ads campaign", source: "google", medium: "cpc", icon: "🎯" },
  { key: "fb_post", label: "Facebook page post", source: "facebook", medium: "social", icon: "📘" },
  { key: "fb_ads", label: "Facebook / Meta Ads", source: "facebook", medium: "paid", icon: "💸" },
  { key: "instagram_bio", label: "Instagram bio link", source: "instagram", medium: "social", icon: "📸" },
  { key: "email_sig", label: "Email signature", source: "email_signature", medium: "email", icon: "✉️" },
  { key: "newsletter", label: "Newsletter blast", source: "newsletter", medium: "email", icon: "📰" },
  { key: "yard_sign", label: "Yard sign QR", source: "yard_sign", medium: "offline", icon: "🪧" },
  { key: "truck_qr", label: "Truck / wrap QR", source: "truck_wrap", medium: "offline", icon: "🚚" },
  { key: "flyer", label: "Print flyer / mailer", source: "print_flyer", medium: "offline", icon: "🖨" },
];

function buildUrl(origin, path, params) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v && String(v).trim()));
  const qs = new URLSearchParams(clean).toString();
  return `${origin}${path}${qs ? `?${qs}` : ""}`;
}

function defaultCampaignFor(tenantKey, citySlug) {
  const now = new Date();
  const month = `${now.getFullYear()}_${String(now.getMonth() + 1).padStart(2, "0")}`;
  const brand = tenantKey === "smw" ? "smw" : "scoopit";
  return `${brand}_${citySlug === "__home__" ? "home" : citySlug}_${month}`;
}

export default function ShareLinks() {
  const [tenantKey, setTenantKey] = useState("smw");
  const tenant = TENANTS[tenantKey];
  const cityList = useMemo(() => tenant.cities(), [tenantKey]); // eslint-disable-line
  const [citySlug, setCitySlug] = useState(cityList[0]?.slug || "");
  const [campaign, setCampaign] = useState(defaultCampaignFor("smw", cityList[0]?.slug || ""));
  const [content, setContent] = useState("");
  const [showCustom, setShowCustom] = useState(false);
  const [custom, setCustom] = useState({ source: "", medium: "", label: "" });
  const [qrTarget, setQrTarget] = useState(null); // {label, url}
  const [copiedKey, setCopiedKey] = useState("");

  const onTenantChange = (k) => {
    setTenantKey(k);
    const list = TENANTS[k].cities();
    const first = list[0]?.slug || "";
    setCitySlug(first);
    setCampaign(defaultCampaignFor(k, first));
  };

  const onCityChange = (slug) => {
    setCitySlug(slug);
    setCampaign(defaultCampaignFor(tenantKey, slug));
  };

  const path = tenant.pathFor(citySlug);
  const cityName = cityList.find((c) => c.slug === citySlug)?.name || "Homepage";

  const buildFor = (preset) =>
    buildUrl(tenant.origin, path, {
      utm_source: preset.source,
      utm_medium: preset.medium,
      utm_campaign: campaign,
      utm_content: content,
    });

  const copy = async (key, url) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      toast.success("Link copied");
      setTimeout(() => setCopiedKey(""), 1600);
    } catch {
      toast.error("Couldn't copy — select and copy manually.");
    }
  };

  const rows = [
    ...PRESETS,
    ...(showCustom && custom.source
      ? [{ key: "__custom__", label: custom.label || `${custom.source} · ${custom.medium || "-"}`, source: custom.source, medium: custom.medium, icon: "⭐" }]
      : []),
  ];

  return (
    <div className="p-8 max-w-6xl mx-auto" data-testid="share-links-page">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
        <div>
          <span className="label-eyebrow text-firefox-orange">Marketing</span>
          <h1 className="font-display font-black text-3xl text-firefox-deep mt-1">UTM share links</h1>
          <p className="text-sm text-firefox-deep/60 mt-1">
            Copy channel-specific URLs so every source shows up on your <a className="text-firefox-orange hover:underline" href="/dashboard/analytics">Analytics page</a>.
          </p>
        </div>
        <div className="flex bg-slate-100 rounded-lg p-1" data-testid="share-tenant-switch">
          {Object.entries(TENANTS).map(([k, t]) => (
            <button
              key={k}
              data-testid={`share-tenant-${k}`}
              onClick={() => onTenantChange(k)}
              className={`px-3 py-1.5 rounded-md text-sm font-semibold transition ${
                tenantKey === k ? "bg-white shadow text-firefox-deep" : "text-firefox-deep/60"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Config */}
      <div className="rounded-xl bg-white border border-slate-200 p-5 mb-6 grid grid-cols-1 md:grid-cols-3 gap-4">
        <label className="block">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Landing page</div>
          <select
            value={citySlug}
            onChange={(e) => onCityChange(e.target.value)}
            data-testid="share-city-select"
            className="w-full rounded-md border border-slate-200 px-3 py-2 bg-white text-sm font-semibold text-firefox-deep focus:outline-none focus:border-firefox-orange"
          >
            <option value="__home__">Homepage ({tenant.origin.replace(/^https?:\/\//, "")}/)</option>
            {cityList.map((c) => (
              <option key={c.slug} value={c.slug}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Campaign name</div>
          <input
            value={campaign}
            onChange={(e) => setCampaign(e.target.value.replace(/\s+/g, "_").toLowerCase())}
            data-testid="share-campaign-input"
            className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm font-mono text-firefox-deep focus:outline-none focus:border-firefox-orange"
            placeholder="smw_barrie_2026_07"
          />
        </label>
        <label className="block">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">
            Content <span className="font-normal normal-case text-slate-400">(optional — e.g. "hero_cta", "post_1")</span>
          </div>
          <input
            value={content}
            onChange={(e) => setContent(e.target.value.replace(/\s+/g, "_").toLowerCase())}
            data-testid="share-content-input"
            className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm font-mono text-firefox-deep focus:outline-none focus:border-firefox-orange"
            placeholder="hero_cta"
          />
        </label>
      </div>

      {/* Preview */}
      <div className="rounded-xl text-white p-4 mb-6 font-mono text-xs break-all" style={{ background: "#0A192F" }} data-testid="share-target-preview">
        <div className="text-white/50 uppercase tracking-widest text-[10px] mb-1">Landing</div>
        <div>{tenant.origin}{path}</div>
        <div className="text-white/50 mt-2 uppercase tracking-widest text-[10px] mb-1">Sample UTM ({PRESETS[0].label})</div>
        <div className="text-firefox-orange">{buildFor(PRESETS[0])}</div>
      </div>

      {/* Preset rows */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden" data-testid="share-preset-list">
        {rows.map((preset, i) => {
          const url = buildFor(preset);
          const key = preset.key || `p-${i}`;
          return (
            <div key={key} className={`px-4 py-3 flex items-center gap-3 ${i > 0 ? "border-t border-slate-100" : ""}`} data-testid={`share-preset-${key}`}>
              <div className="w-8 h-8 rounded-md bg-slate-100 flex items-center justify-center text-lg shrink-0">{preset.icon}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-firefox-deep">{preset.label}</span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-mono">{preset.source}/{preset.medium}</span>
                </div>
                <div className="text-xs text-firefox-deep/60 truncate font-mono mt-0.5">{url}</div>
              </div>
              <button
                onClick={() => copy(key, url)}
                data-testid={`share-copy-${key}`}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition ${
                  copiedKey === key ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-firefox-deep hover:bg-firefox-orange hover:text-white"
                }`}
              >
                {copiedKey === key ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy</>}
              </button>
              <button
                onClick={() => setQrTarget({ label: preset.label, url })}
                data-testid={`share-qr-${key}`}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-100 hover:bg-firefox-deep hover:text-white text-firefox-deep text-xs font-semibold transition"
              >
                <QrCode size={13} /> QR
              </button>
              <a
                href={url}
                target="_blank"
                rel="noreferrer noopener"
                data-testid={`share-open-${key}`}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-firefox-deep text-xs font-semibold transition"
                title="Open in new tab"
              >
                <ExternalLink size={13} />
              </a>
            </div>
          );
        })}
      </div>

      {/* Custom source */}
      <div className="mt-6 rounded-xl bg-white border border-slate-200 p-5">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-slate-500">
            <LinkIcon size={14} /> Custom channel
          </div>
          <button
            onClick={() => setShowCustom((v) => !v)}
            data-testid="share-custom-toggle"
            className="text-xs font-semibold text-firefox-orange hover:underline"
          >
            {showCustom ? "Hide" : "Add custom"}
          </button>
        </div>
        {showCustom && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              placeholder="Source (e.g. door_hanger)"
              value={custom.source}
              onChange={(e) => setCustom({ ...custom, source: e.target.value.replace(/\s+/g, "_").toLowerCase() })}
              className="rounded-md border border-slate-200 px-3 py-2 text-sm font-mono"
              data-testid="share-custom-source"
            />
            <input
              placeholder="Medium (e.g. offline)"
              value={custom.medium}
              onChange={(e) => setCustom({ ...custom, medium: e.target.value.replace(/\s+/g, "_").toLowerCase() })}
              className="rounded-md border border-slate-200 px-3 py-2 text-sm font-mono"
              data-testid="share-custom-medium"
            />
            <input
              placeholder="Label (optional)"
              value={custom.label}
              onChange={(e) => setCustom({ ...custom, label: e.target.value })}
              className="rounded-md border border-slate-200 px-3 py-2 text-sm"
              data-testid="share-custom-label"
            />
          </div>
        )}
      </div>

      {/* Cheat sheet */}
      <div className="mt-6 rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 leading-relaxed">
        <div className="font-bold text-firefox-deep mb-1">How this ties into your Analytics</div>
        Each visit through one of these links stamps <span className="font-mono">utm_source</span> / <span className="font-mono">utm_medium</span> / <span className="font-mono">utm_campaign</span> on the visitor's session.
        When they submit a quote, that campaign is attributed to the lead — visible in the <b>Traffic sources</b> card on <a className="text-firefox-orange hover:underline" href="/dashboard/analytics">Analytics</a> with per-channel conversion rate.
      </div>

      {/* QR modal */}
      {qrTarget && (
        <div
          className="fixed inset-0 z-[10000] bg-black/60 flex items-center justify-center p-4"
          onClick={() => setQrTarget(null)}
          data-testid="share-qr-modal"
        >
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <div className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">QR code</div>
            <div className="font-display font-black text-lg text-firefox-deep mb-3">{qrTarget.label} — {cityName}</div>
            <div className="flex items-center justify-center bg-white p-3 border border-slate-200 rounded-lg">
              <QRCodeSVG value={qrTarget.url} size={220} level="M" includeMargin id="share-qr-svg" />
            </div>
            <div className="mt-3 font-mono text-[10px] break-all text-slate-500">{qrTarget.url}</div>
            <div className="mt-4 flex gap-2 justify-end">
              <button
                onClick={() => downloadQrSvg(qrTarget)}
                data-testid="share-qr-download"
                className="px-3 py-1.5 rounded-md bg-firefox-orange hover:bg-firefox-orange/90 text-white text-xs font-bold flex items-center gap-1"
              >
                <Download size={13} /> Download SVG
              </button>
              <button
                onClick={() => setQrTarget(null)}
                data-testid="share-qr-close"
                className="px-3 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-firefox-deep text-xs font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function downloadQrSvg(target) {
  const svg = document.getElementById("share-qr-svg");
  if (!svg) return;
  const src = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${src}`], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `qr-${target.label.replace(/\W+/g, "_").toLowerCase()}.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
