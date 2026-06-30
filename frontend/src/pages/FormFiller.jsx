import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Check, ChevronRight, Loader2, Phone, Send, Calendar } from "lucide-react";
import { BIZ } from "@/constants/business";
import BrandMark from "@/components/BrandMark";
import { toast } from "sonner";

/* -----------------------------------------------------------
 * FormFiller — premium soft-gradient field-form experience.
 * Tech-facing public form for fleet wash logs.
 *
 * Visual language: brand orange + deep navy + accent blue
 * over a pastel cream-to-peach gradient with subtle grain;
 * pill-style multi-select for unit numbers, large bold
 * section headings, and an underline-only notes textarea
 * to feel native + premium on mobile.
 * ----------------------------------------------------------- */

function FieldRenderer({ field, value, onChange }) {
  const set = (v) => onChange(field.id, v);

  if (field.type === "date") {
    return (
      <div className="relative" data-testid={`field-${field.id}`}>
        <input
          type="date"
          required={field.required}
          value={value || ""}
          onChange={(e) => set(e.target.value)}
          className="w-full px-4 py-4 rounded-2xl bg-white border border-firefox-deep/12 text-firefox-deep text-base focus:ring-2 focus:ring-firefox-orange/40 focus:border-firefox-orange outline-none shadow-sm appearance-none"
        />
        <Calendar size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-firefox-deep/40 pointer-events-none" />
      </div>
    );
  }

  if (field.type === "text") {
    return (
      <input
        type="text"
        required={field.required}
        placeholder={field.placeholder || "Type…"}
        value={value || ""}
        onChange={(e) => set(e.target.value)}
        className="w-full px-4 py-4 rounded-2xl bg-white border border-firefox-deep/12 text-firefox-deep text-base placeholder:text-firefox-deep/35 focus:ring-2 focus:ring-firefox-orange/40 focus:border-firefox-orange outline-none shadow-sm"
        data-testid={`field-${field.id}`}
      />
    );
  }

  if (field.type === "textarea") {
    // Underline-only treatment — feels native and unobtrusive on mobile.
    return (
      <textarea
        rows={3}
        required={field.required}
        placeholder={field.placeholder || "Type…"}
        value={value || ""}
        onChange={(e) => set(e.target.value)}
        className="w-full px-1 py-2 bg-transparent border-0 border-b border-firefox-deep/25 text-firefox-deep text-base placeholder:text-firefox-deep/35 focus:ring-0 focus:border-firefox-orange outline-none resize-none"
        data-testid={`field-${field.id}`}
      />
    );
  }

  if (field.type === "checkbox") {
    // Compact pill — label INSIDE the chip, filled navy when checked. Mirrors
    // toggle_grid styling so a form built with one-checkbox-per-unit (e.g. FK
    // Machinery) visually matches one built with toggle_grid (e.g. Barrie
    // Welding). Parent layout groups consecutive checkboxes into a flex-wrap row.
    const on = !!value;
    const labelText = field.label || field.placeholder || "Yes";
    const wide = labelText.length > 4;
    return (
      <button
        type="button"
        onClick={() => set(!on)}
        data-testid={`field-${field.id}`}
        aria-pressed={on}
        className={`${wide ? "min-w-[5.5rem] px-4" : "w-12 px-2"} h-12 rounded-2xl text-sm font-bold border-2 transition-all duration-150 shadow-sm flex items-center justify-center ${
          on
            ? "bg-firefox-deep text-white border-firefox-deep shadow-md scale-[1.03]"
            : "bg-white text-firefox-deep border-firefox-deep/15 hover:border-firefox-orange/60 hover:shadow"
        }`}
      >
        {labelText}
      </button>
    );
  }

  if (field.type === "toggle_grid") {
    const selected = Array.isArray(value) ? value : [];
    const toggle = (opt) => {
      if (selected.includes(opt)) set(selected.filter((x) => x !== opt));
      else set([...selected, opt]);
    };
    return (
      <div className="flex flex-wrap gap-2.5" data-testid={`field-${field.id}`}>
        {(field.options || []).map((opt) => {
          const on = selected.includes(opt);
          // Long codes (e.g. "CA30455") get a wider pill so they read cleanly.
          const wide = opt.length > 4;
          return (
            <button
              type="button"
              key={opt}
              onClick={() => toggle(opt)}
              data-testid={`chip-${field.id}-${opt}`}
              aria-pressed={on}
              className={`${wide ? "min-w-[5.5rem] px-4" : "w-12 px-2"} h-12 rounded-2xl text-sm font-bold border-2 transition-all duration-150 shadow-sm flex items-center justify-center ${
                on
                  ? "bg-firefox-deep text-white border-firefox-deep shadow-md scale-[1.03]"
                  : "bg-white text-firefox-deep border-firefox-deep/15 hover:border-firefox-orange/60 hover:shadow"
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    );
  }

  if (field.type === "section_heading") {
    return null; // rendered by parent layout already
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
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not submit form.");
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
    <div className="min-h-screen form-filler-bg">
      {/* Decorative pastel-orange + blue corner washes */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 -left-32 w-[28rem] h-[28rem] rounded-full bg-firefox-blue/15 blur-3xl" />
        <div className="absolute -bottom-40 -right-32 w-[32rem] h-[32rem] rounded-full bg-firefox-orange/20 blur-3xl" />
        <div className="absolute top-1/3 right-1/4 w-72 h-72 rounded-full bg-firefox-orange/10 blur-3xl" />
      </div>

      <header className="relative">
        <div className="max-w-3xl mx-auto px-6 py-5 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <BrandMark size={42} />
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

      <main className="relative max-w-2xl mx-auto px-5 sm:px-6 pb-16">
        {done ? (
          <section className="rounded-3xl border border-firefox-deep/10 bg-white/85 backdrop-blur p-10 text-center shadow-xl" data-testid="form-success-state">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto"><Check size={28} /></div>
            <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-5">Submitted — thank you!</h1>
            <p className="text-firefox-deep/65 mt-2">A PDF copy has been emailed to forms@simcoemobilewash.com and the client.</p>
            <button onClick={reset} data-testid="submit-another-btn" className="btn-primary mt-6 px-5 py-2.5 rounded-md font-bold">Submit another</button>
          </section>
        ) : (
          <section className="rounded-3xl border border-white/60 bg-white/85 backdrop-blur-xl shadow-[0_20px_60px_-20px_rgba(10,25,47,0.18)] px-6 sm:px-9 py-9">
            <span className="label-eyebrow text-firefox-orange">Field forms</span>
            <h1 className="font-display font-extrabold text-3xl sm:text-4xl text-firefox-deep mt-1 leading-tight">Submit a wash log</h1>
            <p className="text-firefox-deep/65 mt-2 text-sm">Pick the customer you&apos;re working at and fill in their form. We&apos;ll email a PDF copy on submit.</p>

            <div className="mt-7">
              <label className="block text-xl font-display font-extrabold text-firefox-deep mb-2.5" htmlFor="client-picker">
                Customer<span className="text-firefox-orange">*</span>
              </label>
              <select
                id="client-picker"
                data-testid="form-client-picker"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full px-4 py-4 rounded-2xl border border-firefox-deep/12 bg-white text-firefox-deep font-semibold shadow-sm focus:ring-2 focus:ring-firefox-orange/40 focus:border-firefox-orange outline-none"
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
              <form onSubmit={submit} className="mt-9 space-y-9" data-testid="form-fill">
                <div className="rounded-2xl bg-gradient-to-br from-firefox-orange/10 via-white to-firefox-blue/5 border border-firefox-deep/10 px-5 py-4">
                  <div className="text-[10px] uppercase tracking-[0.18em] text-firefox-deep/55 font-bold">{form.customer_name}</div>
                  <div className="font-display font-bold text-xl text-firefox-deep mt-0.5">{form.form.title || "Wash log"}</div>
                  {form.form.description && <p className="text-firefox-deep/65 text-sm mt-1">{form.form.description}</p>}
                </div>

                {(form.form.sections || []).map((section) => {
                  // Group consecutive `checkbox` fields into a single pill-grid
                  // so forms like FK Machinery (one checkbox per unit) visually
                  // match toggle_grid forms like Barrie Welding.
                  const groups = [];
                  (section.fields || []).forEach((f) => {
                    const last = groups[groups.length - 1];
                    if (f.type === "checkbox") {
                      if (last && last.kind === "pill-grid") last.fields.push(f);
                      else groups.push({ kind: "pill-grid", fields: [f] });
                    } else {
                      groups.push({ kind: "single", field: f });
                    }
                  });
                  return (
                    <div key={section.id} className="space-y-7">
                      {section.title && (
                        <h2 className="font-display font-extrabold text-2xl text-firefox-deep tracking-tight">
                          {section.title}
                        </h2>
                      )}
                      {groups.map((g, gi) => {
                        if (g.kind === "pill-grid") {
                          return (
                            <div key={`pg-${gi}`} className="space-y-2.5" data-testid="pill-grid">
                              <div className="flex flex-wrap gap-2.5">
                                {g.fields.map((f) => (
                                  <FieldRenderer key={f.id} field={f} value={data[f.id]} onChange={fieldChange} />
                                ))}
                              </div>
                            </div>
                          );
                        }
                        const f = g.field;
                        return (
                          <div key={f.id} className="space-y-2.5">
                            {f.type !== "section_heading" && (
                              <label className="block font-display font-extrabold text-xl text-firefox-deep tracking-tight">
                                {f.label}
                                {f.required && <span className="text-firefox-orange">*</span>}
                              </label>
                            )}
                            <FieldRenderer field={f} value={data[f.id]} onChange={fieldChange} />
                          </div>
                        );
                      })}
                    </div>
                  );
                })}

                <div className="pt-2 border-t border-firefox-deep/10">
                  <h2 className="font-display font-extrabold text-2xl text-firefox-deep tracking-tight mt-7">Technician</h2>
                  <div className="space-y-5 mt-5">
                    <div className="space-y-2.5">
                      <label className="block font-display font-bold text-base text-firefox-deep">Your name<span className="text-firefox-orange ml-0.5">*</span></label>
                      <input data-testid="tech-name-input" required value={tech.name} onChange={(e) => setTech((s) => ({ ...s, name: e.target.value }))} placeholder="Steve M." className="w-full px-4 py-4 rounded-2xl border border-firefox-deep/12 bg-white text-firefox-deep placeholder:text-firefox-deep/35 shadow-sm focus:ring-2 focus:ring-firefox-orange/40 focus:border-firefox-orange outline-none" />
                    </div>
                    <div className="space-y-2.5">
                      <label className="block font-display font-bold text-base text-firefox-deep">Your email <span className="text-firefox-deep/45 font-normal text-sm">(optional — get a copy)</span></label>
                      <input data-testid="tech-email-input" type="email" value={tech.email} onChange={(e) => setTech((s) => ({ ...s, email: e.target.value }))} placeholder="you@example.com" className="w-full px-4 py-4 rounded-2xl border border-firefox-deep/12 bg-white text-firefox-deep placeholder:text-firefox-deep/35 shadow-sm focus:ring-2 focus:ring-firefox-orange/40 focus:border-firefox-orange outline-none" />
                    </div>
                  </div>
                </div>

                <button
                  data-testid="form-submit-btn"
                  disabled={submitting}
                  className="btn-primary w-full py-4 rounded-2xl font-bold text-lg inline-flex items-center justify-center gap-2 disabled:opacity-40 shadow-lg shadow-firefox-orange/20"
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
