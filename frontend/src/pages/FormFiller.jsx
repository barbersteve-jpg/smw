import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Check, ChevronRight, Loader2, Phone, Send } from "lucide-react";
import { BIZ } from "@/constants/business";
import BrandMark from "@/components/BrandMark";
import { toast } from "sonner";

function FieldRenderer({ field, value, onChange }) {
  const set = (v) => onChange(field.id, v);
  const baseInput = "w-full px-4 py-3 rounded-lg border border-firefox-deep/15 bg-white text-firefox-deep focus:ring-2 focus:ring-firefox-orange/40 focus:border-firefox-orange outline-none";

  if (field.type === "date") {
    return <input type="date" required={field.required} value={value || ""} onChange={(e) => set(e.target.value)} className={baseInput} data-testid={`field-${field.id}`} />;
  }
  if (field.type === "text") {
    return <input type="text" required={field.required} placeholder={field.placeholder || ""} value={value || ""} onChange={(e) => set(e.target.value)} className={baseInput} data-testid={`field-${field.id}`} />;
  }
  if (field.type === "textarea") {
    return <textarea rows={4} required={field.required} placeholder={field.placeholder || ""} value={value || ""} onChange={(e) => set(e.target.value)} className={`${baseInput} resize-y`} data-testid={`field-${field.id}`} />;
  }
  if (field.type === "checkbox") {
    return (
      <label className="flex items-center gap-3 cursor-pointer select-none" data-testid={`field-${field.id}`}>
        <input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} className="w-5 h-5 accent-firefox-orange" />
        <span className="text-firefox-deep">{field.placeholder || "Yes"}</span>
      </label>
    );
  }
  if (field.type === "toggle_grid") {
    const selected = Array.isArray(value) ? value : [];
    const toggle = (opt) => {
      if (selected.includes(opt)) set(selected.filter((x) => x !== opt));
      else set([...selected, opt]);
    };
    return (
      <div className="flex flex-wrap gap-2" data-testid={`field-${field.id}`}>
        {(field.options || []).map((opt) => {
          const on = selected.includes(opt);
          return (
            <button
              type="button"
              key={opt}
              onClick={() => toggle(opt)}
              data-testid={`chip-${field.id}-${opt}`}
              aria-pressed={on}
              className={`min-w-[3rem] px-3 py-2 rounded-lg text-sm font-bold border transition ${on ? "bg-firefox-deep text-white border-firefox-deep shadow-sm" : "bg-white text-firefox-deep border-firefox-deep/15 hover:border-firefox-orange/50"}`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    );
  }
  return <span className="text-sm text-firefox-deep/55">Unsupported field type: {field.type}</span>;
}

export default function FormFiller() {
  const [params] = useSearchParams();
  const presetCustomerId = params.get("customer") || "";
  const [clients, setClients] = useState([]);
  const [loadingClients, setLoadingClients] = useState(true);
  const [selectedId, setSelectedId] = useState(presetCustomerId);
  const [form, setForm] = useState(null);
  const [loadingForm, setLoadingForm] = useState(false);
  const [data, setData] = useState({});
  const [tech, setTech] = useState({ name: "", email: "" });
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/public/forms/customers")
      .then((r) => setClients(r.data))
      .catch(() => setError("Could not load client list."))
      .finally(() => setLoadingClients(false));
  }, []);

  const loadForm = useCallback(async (id) => {
    setLoadingForm(true);
    setError("");
    setForm(null);
    setData({});
    setDone(false);
    try {
      const { data: payload } = await api.get(`/public/forms/customers/${id}`);
      setForm(payload);
      // Auto-populate date fields with today
      const today = new Date().toISOString().slice(0, 10);
      const initial = {};
      (payload.form?.sections || []).forEach((s) => (s.fields || []).forEach((f) => {
        if (f.type === "date") initial[f.id] = today;
      }));
      setData(initial);
    } catch (e) {
      setError(formatApiError(e.response?.data?.detail) || "Could not load this form.");
    } finally {
      setLoadingForm(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId) loadForm(selectedId);
  }, [selectedId, loadForm]);

  const fieldChange = (fid, val) => setData((s) => ({ ...s, [fid]: val }));

  const requiredMissing = useMemo(() => {
    if (!form) return [];
    const missing = [];
    (form.form.sections || []).forEach((s) => (s.fields || []).forEach((f) => {
      if (!f.required) return;
      const v = data[f.id];
      const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
      if (empty) missing.push(f.label || f.id);
    }));
    return missing;
  }, [form, data]);

  const submit = async (e) => {
    e.preventDefault();
    if (requiredMissing.length) {
      toast.error(`Please complete: ${requiredMissing.slice(0, 3).join(", ")}${requiredMissing.length > 3 ? "…" : ""}`);
      return;
    }
    if (!tech.name.trim()) {
      toast.error("Please enter your name.");
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/public/forms/customers/${selectedId}/submit`, {
        tech_name: tech.name.trim(),
        tech_email: tech.email.trim(),
        data,
      });
      setDone(true);
      toast.success("Form submitted — a PDF copy has been emailed.");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not submit form.");
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    setSelectedId("");
    setForm(null);
    setData({});
    setDone(false);
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="glass-nav">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <BrandMark size={44} />
            <div className="leading-tight">
              <div className="font-display font-extrabold text-lg text-firefox-deep">{BIZ.name}</div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-firefox-blue font-semibold">Fleet wash log</div>
            </div>
          </Link>
          <a href={BIZ.phoneHref} className="hidden sm:inline-flex items-center gap-2 text-sm font-bold text-firefox-deep">
            <Phone size={16} className="text-firefox-orange" /> {BIZ.phone}
          </a>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-10">
        {done ? (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-10 text-center" data-testid="form-success-state">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto"><Check size={28} /></div>
            <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-5">Submitted — thank you!</h1>
            <p className="text-firefox-deep/65 mt-2">A PDF copy has been emailed to forms@simcoemobilewash.com and the client.</p>
            <button onClick={reset} data-testid="submit-another-btn" className="btn-primary mt-6 px-5 py-2.5 rounded-md font-bold">Submit another</button>
          </section>
        ) : (
          <section className="rounded-2xl border border-firefox-deep/10 bg-white p-8">
            <span className="label-eyebrow text-firefox-orange">Field forms</span>
            <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-1">Submit a wash log</h1>
            <p className="text-firefox-deep/65 mt-1 text-sm">Pick the customer you&apos;re working at and fill in their form. We&apos;ll email a PDF copy on submit.</p>

            <div className="mt-6">
              <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55" htmlFor="client-picker">Customer</label>
              <select
                id="client-picker"
                data-testid="form-client-picker"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="mt-1 w-full px-4 py-3 rounded-lg border border-firefox-deep/15 bg-white text-firefox-deep font-semibold"
                disabled={loadingClients}
              >
                <option value="">{loadingClients ? "Loading…" : "— Select a customer —"}</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.form_title ? ` · ${c.form_title}` : ""}</option>
                ))}
              </select>
              {!loadingClients && clients.length === 0 && (
                <p className="text-xs text-firefox-deep/55 mt-2">No fleet forms have been published yet. Ask the office to set one up in the dashboard.</p>
              )}
            </div>

            {loadingForm && (
              <div className="mt-10 text-center text-firefox-deep/55"><Loader2 className="animate-spin mx-auto" /> Loading form…</div>
            )}

            {error && <p className="mt-6 text-sm text-destructive font-semibold">{error}</p>}

            {form && !loadingForm && (
              <form onSubmit={submit} className="mt-8 space-y-8" data-testid="form-fill">
                <div className="rounded-xl bg-firefox-deep/[0.04] border border-firefox-deep/10 px-5 py-4">
                  <div className="text-xs uppercase tracking-widest text-firefox-deep/55 font-bold">{form.customer_name}</div>
                  <div className="font-display font-bold text-xl text-firefox-deep mt-0.5">{form.form.title || "Wash log"}</div>
                  {form.form.description && <p className="text-firefox-deep/65 text-sm mt-1">{form.form.description}</p>}
                </div>

                {(form.form.sections || []).map((section) => (
                  <div key={section.id} className="space-y-5">
                    {section.title && <h2 className="font-display font-bold text-lg text-firefox-deep border-b border-firefox-deep/10 pb-2">{section.title}</h2>}
                    {(section.fields || []).map((f) => (
                      <div key={f.id}>
                        <label className="block text-sm font-bold text-firefox-deep mb-2">{f.label}{f.required && <span className="text-firefox-orange ml-1">*</span>}</label>
                        <FieldRenderer field={f} value={data[f.id]} onChange={fieldChange} />
                      </div>
                    ))}
                  </div>
                ))}

                <div className="space-y-5 pt-4 border-t border-firefox-deep/10">
                  <h2 className="font-display font-bold text-lg text-firefox-deep">Technician</h2>
                  <div>
                    <label className="block text-sm font-bold text-firefox-deep mb-2">Your name<span className="text-firefox-orange ml-1">*</span></label>
                    <input data-testid="tech-name-input" required value={tech.name} onChange={(e) => setTech((s) => ({ ...s, name: e.target.value }))} className="w-full px-4 py-3 rounded-lg border border-firefox-deep/15 bg-white" placeholder="Steve M." />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-firefox-deep mb-2">Your email <span className="text-firefox-deep/45 font-normal">(optional — get a copy)</span></label>
                    <input data-testid="tech-email-input" type="email" value={tech.email} onChange={(e) => setTech((s) => ({ ...s, email: e.target.value }))} className="w-full px-4 py-3 rounded-lg border border-firefox-deep/15 bg-white" placeholder="you@example.com" />
                  </div>
                </div>

                <button
                  data-testid="form-submit-btn"
                  disabled={submitting}
                  className="btn-primary w-full py-4 rounded-md font-bold text-lg inline-flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  {submitting ? <><Loader2 className="animate-spin" size={18} /> Submitting…</> : <><Send size={18} /> Submit form <ChevronRight size={18} /></>}
                </button>
              </form>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
