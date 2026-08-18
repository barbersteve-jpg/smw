import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { CheckCircle2, Droplets, ArrowLeft, Camera, X, Loader2 } from "lucide-react";
import { SITES } from "@/lib/site";
import { getAnalyticsSessionId, trackEvent } from "@/lib/analytics";

const SITE = SITES.smw;
const MAX_PHOTOS = 3;
const MAX_MB = 8;

/**
 * Simplified Simcoe Mobile Wash lead-capture page.
 *
 * Deliberately dumbed down from the full residential quote wizard: we just want
 * name / phone / address / service description, then Steve calls the customer
 * back. Submissions still flow through /public/demo-request so they land in the
 * Leads dashboard AND fire both the owner SMS and owner email alerts. The
 * original wizard (Quote.jsx) is preserved for later re-activation.
 */
export default function SmwQuoteSimple() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [service, setService] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  // Uploaded photos: [{ id, url, preview }]. `url` is the API path for the admin
  // email; `preview` is a browser blob for instant thumbnail before upload finishes.
  const [photos, setPhotos] = useState([]);
  const [uploading, setUploading] = useState(false);

  useEffect(() => { trackEvent("quote_started", { kind: "smw_simple" }); }, []);

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    const slotsLeft = MAX_PHOTOS - photos.length;
    if (slotsLeft <= 0) {
      toast.error(`You can attach up to ${MAX_PHOTOS} photos.`);
      return;
    }
    const chosen = files.slice(0, slotsLeft);
    setUploading(true);
    try {
      for (const file of chosen) {
        if (file.size > MAX_MB * 1024 * 1024) {
          toast.error(`${file.name}: image is over ${MAX_MB} MB.`);
          continue;
        }
        const preview = URL.createObjectURL(file);
        const fd = new FormData();
        fd.append("file", file);
        fd.append("tenant_slug", "smw");
        try {
          const { data } = await api.post("/public/quote-photo", fd, { headers: { "Content-Type": "multipart/form-data" } });
          setPhotos((prev) => [...prev, { id: data.photo_id, url: data.url, preview }]);
        } catch (e) {
          URL.revokeObjectURL(preview);
          toast.error(formatApiError(e.response?.data?.detail) || `Upload failed for ${file.name}`);
        }
      }
    } finally {
      setUploading(false);
    }
  };

  const removePhoto = (id) => {
    setPhotos((prev) => {
      const p = prev.find((x) => x.id === id);
      if (p?.preview) URL.revokeObjectURL(p.preview);
      return prev.filter((x) => x.id !== id);
    });
  };

  const submit = async () => {
    if (!name.trim() || !phone.trim() || !email.trim() || !address.trim() || !service.trim()) {
      toast.error("Please fill in name, email, phone, address, and what you need.");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/public/demo-request", {
        name: name.trim(),
        email: (email || "").trim(),
        phone: phone.trim(),
        address: address.trim(),
        message: service.trim(),
        tenant_slug: "smw",
        analytics_session_id: getAnalyticsSessionId(),
        photo_ids: photos.map((p) => p.id),
      });
      setDone(true);
      trackEvent("quote_submitted", { kind: "smw_simple", photos: photos.length });
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || `Submission failed. Please call us at ${SITE.phone}.`);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-6 py-16" data-testid="smw-quote-done">
      <Helmet><title>{`Request Received — ${SITE.name}`}</title></Helmet>
        <div className="max-w-lg w-full bg-white rounded-2xl p-10 text-center shadow-xl border border-slate-200">
          <CheckCircle2 size={56} className="text-firefox-orange mx-auto mb-4" />
          <h1 className="font-extrabold text-3xl text-firefox-deep mb-2">Got it — thanks {name.split(" ")[0]}!</h1>
          <p className="text-firefox-deep/70 mb-6 leading-relaxed">
            We&apos;ve received your request and Steve will be in touch shortly with your quote.
            Need to add details right now? Just give us a call.
          </p>
          <div className="space-y-2">
            <a href={`tel:${SITE.phone_e164}`} className="block px-5 py-3 rounded-md bg-firefox-orange text-white font-bold hover:bg-firefox-orange/90">Call {SITE.phone}</a>
            <Link to="/" className="block text-sm text-firefox-deep/60 hover:text-firefox-deep mt-4">← Back to home</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50" data-testid="smw-quote-page">
      <Helmet>
        <title>{`Get a Quote — ${SITE.name}`}</title>
        <meta name="description" content="Request a pressure-washing quote in 60 seconds. Serving Barrie, Innisfil, Orillia and Simcoe County." />
      </Helmet>

      <nav className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2" data-testid="smw-quote-back">
            <ArrowLeft size={18} className="text-firefox-orange" />
            <span className="font-extrabold text-xl text-firefox-deep">Simcoe <span className="text-firefox-orange">Mobile Wash</span></span>
          </Link>
          <a href={`tel:${SITE.phone_e164}`} className="text-sm font-bold text-firefox-orange hover:text-firefox-orange/80" data-testid="smw-quote-call">{SITE.phone}</a>
        </div>
      </nav>

      <div className="max-w-2xl mx-auto px-6 py-10">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-firefox-orange/10 text-firefox-orange text-xs font-bold uppercase tracking-widest mb-3">
            <Droplets size={12} /> Free Quote
          </div>
          <h1 className="font-extrabold text-3xl sm:text-4xl text-firefox-deep mb-2">Get Your Free Quote</h1>
          <p className="text-firefox-deep/65">Tell us what you need cleaned — we&apos;ll get back to you fast with pricing.</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8 space-y-5" data-testid="smw-quote-form">
          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">Full name *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Smith"
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none"
              data-testid="smw-name"
            />
          </div>

          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">Phone *</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(705) 555-0100"
              type="tel"
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none"
              data-testid="smw-phone"
            />
          </div>

          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">
              Email *
            </label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@example.com"
              type="email"
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none"
              data-testid="smw-email"
            />
          </div>

          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">Service address *</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="123 Maple St, Barrie ON"
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none"
              data-testid="smw-address"
            />
          </div>

          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">What would you like cleaned? *</label>
            <textarea
              value={service}
              onChange={(e) => setService(e.target.value)}
              placeholder="e.g. Driveway (approx. 700 sqft), house siding, and back deck. Any grease stains near the garage."
              rows={5}
              className="w-full px-3 py-2.5 rounded-md border-2 border-slate-200 focus:border-firefox-orange focus:outline-none resize-y"
              data-testid="smw-service"
            />
            <p className="text-xs text-firefox-deep/55 mt-1.5">The more detail, the faster we can price it accurately.</p>
          </div>

          <div>
            <label className="font-bold text-firefox-deep text-sm block mb-1.5">
              Photos <span className="font-normal text-firefox-deep/50">(optional — up to {MAX_PHOTOS})</span>
            </label>
            <div className="flex flex-wrap gap-3">
              {photos.map((p) => (
                <div key={p.id} className="relative group" data-testid={`smw-photo-${p.id}`}>
                  <img
                    src={p.preview}
                    alt="attached"
                    className="w-24 h-24 object-cover rounded-md border-2 border-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => removePhoto(p.id)}
                    data-testid={`smw-photo-remove-${p.id}`}
                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-firefox-deep text-white flex items-center justify-center shadow-md hover:bg-destructive transition"
                    aria-label="Remove photo"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
              {photos.length < MAX_PHOTOS && (
                <label
                  data-testid="smw-photo-add"
                  className={`w-24 h-24 rounded-md border-2 border-dashed flex flex-col items-center justify-center gap-1 cursor-pointer transition ${uploading ? "opacity-60 pointer-events-none border-slate-200" : "border-slate-300 hover:border-firefox-orange hover:bg-firefox-orange/5 text-firefox-deep/60"}`}
                >
                  {uploading ? (
                    <Loader2 size={20} className="animate-spin" />
                  ) : (
                    <>
                      <Camera size={20} />
                      <span className="text-[10px] font-bold uppercase tracking-wide">Add photo</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }}
                  />
                </label>
              )}
            </div>
            <p className="text-xs text-firefox-deep/50 mt-2">
              Pictures of the driveway, siding, or trouble spots help us quote accurately without a site visit.
            </p>
          </div>

          <button
            onClick={submit}
            disabled={submitting || uploading}
            data-testid="smw-submit"
            className="w-full py-4 rounded-md bg-firefox-orange hover:bg-firefox-orange/90 disabled:opacity-60 text-white font-bold shadow-lg shadow-firefox-orange/20"
          >
            {submitting ? "Sending…" : "Send My Quote Request"}
          </button>
          <p className="text-xs text-center text-firefox-deep/50">No spam. We&apos;ll only contact you about your quote.</p>
        </div>
      </div>
    </div>
  );
}
