import { useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { CheckCircle2, PawPrint, ArrowLeft } from "lucide-react";
import { SITES } from "@/lib/site";
import AddressAutocomplete from "@/components/AddressAutocomplete";

const SITE = SITES.scoopit;

export default function ScoopitQuote() {
  const [dogs, setDogs] = useState(1);
  const [frequency, setFrequency] = useState("weekly");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [postal, setPostal] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (!name.trim() || !email.trim() || !phone.trim()) {
      toast.error("Please fill in name, email and mobile.");
      return;
    }
    if (!address.trim() || !city.trim() || !postal.trim()) {
      toast.error("Please fill in your full address including postal code.");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/public/demo-request", {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        address: address.trim(),
        city: city.trim(),
        postal_code: postal.trim().toUpperCase(),
        message: `Quote request — Dogs: ${dogs}, Frequency: ${frequency}`,
        tenant_slug: "scoopit",
        dogs,
        frequency,
      });
      setDone(true);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Submission failed. Please call us at " + SITE.phone);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="min-h-screen bg-emerald-50/30 flex items-center justify-center px-6 py-16" data-testid="scoopit-quote-done">
        <Helmet><title>Quote Received — Scoop It</title></Helmet>
        <div className="max-w-lg w-full bg-white rounded-2xl p-10 text-center shadow-xl border border-emerald-100">
          <CheckCircle2 size={56} className="text-emerald-600 mx-auto mb-4" />
          <h1 className="font-extrabold text-3xl text-emerald-950 mb-2">We got it! 🐾</h1>
          <p className="text-emerald-900/75 mb-6 leading-relaxed" data-testid="scoopit-quote-done-message">
            We&apos;ll get back to you with your quote.
          </p>
          <div className="space-y-2">
            <a href={`tel:${SITE.phone_e164}`} className="block px-5 py-3 rounded-md bg-emerald-600 text-white font-bold hover:bg-emerald-700">Need to add notes? Call {SITE.phone}</a>
            <Link to="/" className="block text-sm text-emerald-700 hover:text-emerald-900 mt-4">← Back to home</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-emerald-50/30" data-testid="scoopit-quote-page">
      <Helmet>
        <title>Get a Quote — Scoop It Dog Waste Removal</title>
        <meta name="description" content="Request your free dog waste removal quote. Serving Vaughan, King City, Aurora, Newmarket, Bradford, Innisfil & Barrie along the Hwy 400 corridor." />
      </Helmet>

      <nav className="bg-white border-b border-emerald-100">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2" data-testid="scoopit-quote-back">
            <ArrowLeft size={18} className="text-emerald-700" />
            <img src={SITE.logoUrl} alt="scoopit.dog logo" className="h-11 w-auto" data-testid="scoopit-quote-logo" />
          </Link>
          <a href={`tel:${SITE.phone_e164}`} className="text-sm font-bold text-emerald-700 hover:text-emerald-900">{SITE.phone}</a>
        </div>
      </nav>

      <div className="max-w-3xl mx-auto px-6 py-10">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold uppercase tracking-widest mb-3">
            <PawPrint size={12} /> Free Quote
          </div>
          <h1 className="font-extrabold text-3xl sm:text-4xl text-emerald-950 mb-2">Get Your Free Quote</h1>
          <p className="text-emerald-900/70">Tell us about your yard — we&apos;ll get back to you with your quote.</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-emerald-100 p-6 sm:p-8 space-y-6" data-testid="scoopit-quote-form">
          <div>
            <label className="font-bold text-emerald-950 block mb-3">Number of Dogs</label>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  onClick={() => setDogs(n)}
                  data-testid={`scoopit-dogs-${n}`}
                  className={`py-3 rounded-lg font-bold border-2 transition ${dogs === n ? "border-emerald-600 bg-emerald-600 text-white" : "border-emerald-200 bg-white hover:bg-emerald-50 text-emerald-900"}`}
                >
                  {n === 4 ? "4+" : n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="font-bold text-emerald-950 block mb-3">How Often?</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { k: "weekly", label: "Weekly", sub: "Most popular" },
                { k: "biweekly", label: "Bi-weekly", sub: "Every 2 weeks" },
                { k: "onetime", label: "One-time", sub: "Deep clean" },
              ].map((f) => (
                <button
                  key={f.k}
                  onClick={() => setFrequency(f.k)}
                  data-testid={`scoopit-freq-${f.k}`}
                  className={`p-3 rounded-lg border-2 text-left transition ${frequency === f.k ? "border-emerald-600 bg-emerald-50" : "border-emerald-200 bg-white hover:bg-emerald-50/60"}`}
                >
                  <div className="font-bold text-emerald-950">{f.label}</div>
                  <div className="text-xs text-emerald-900/65 mt-0.5">{f.sub}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="font-bold text-emerald-950 text-sm block mb-1.5">Full name *</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-name" />
            </div>
            <div>
              <label className="font-bold text-emerald-950 text-sm block mb-1.5">Mobile *</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(705) 555-0100" type="tel" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-phone" />
            </div>
          </div>
          <div>
            <label className="font-bold text-emerald-950 text-sm block mb-1.5">Email *</label>
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@example.com" type="email" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-email" />
          </div>
          <div>
            <label className="font-bold text-emerald-950 text-sm block mb-1.5">Street address *</label>
            <AddressAutocomplete
              value={address}
              onChange={(v) => setAddress(v)}
              onSelect={(a) => {
                setAddress(a.street || a.formatted || "");
                if (a.city) setCity(a.city);
                if (a.postal_code) setPostal(a.postal_code);
              }}
              placeholder="Start typing your address…"
              testid="scoopit-address"
              className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="font-bold text-emerald-950 text-sm block mb-1.5">City *</label>
              <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Barrie" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-city" />
            </div>
            <div>
              <label className="font-bold text-emerald-950 text-sm block mb-1.5">Postal code *</label>
              <input value={postal} onChange={(e) => setPostal(e.target.value)} placeholder="L4M 1A1" className="w-full px-3 py-2.5 rounded-md border-2 border-emerald-200 focus:border-emerald-600 focus:outline-none" data-testid="scoopit-postal" />
            </div>
          </div>

          <button
            onClick={submit}
            disabled={submitting}
            data-testid="scoopit-submit"
            className="w-full py-4 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold shadow-lg shadow-emerald-600/20"
          >
            {submitting ? "Sending…" : "Send My Quote Request"}
          </button>
          <p className="text-xs text-center text-emerald-900/55">No spam. We&apos;ll only contact you about your yard.</p>
        </div>
      </div>
    </div>
  );
}
