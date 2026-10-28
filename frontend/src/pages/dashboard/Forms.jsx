import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Plus, Trash2, ClipboardList, ExternalLink, Eye, FileDown, ArrowLeft, GripVertical, Search, Truck, Calendar } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";

const FIELD_TYPES = [
  { value: "section_heading", label: "Section heading (no input)" },
  { value: "date", label: "Date" },
  { value: "text", label: "Text" },
  { value: "textarea", label: "Notes / Long text" },
  { value: "checkbox", label: "Checkbox (single yes/no)" },
  { value: "toggle_grid", label: "Toggle grid (unit numbers / multi-select)" },
];

const uid = () => Math.random().toString(36).slice(2, 10);

function newField(type = "text") {
  return {
    id: uid(),
    type,
    label: type === "toggle_grid" ? "Unit numbers" : type === "checkbox" ? "Confirm" : type === "date" ? "Date completed" : "Field label",
    required: false,
    options: [],
    placeholder: "",
  };
}

function newSection() {
  return { id: uid(), title: "New section", fields: [] };
}

function BlankBuilderForm() {
  return {
    title: "Wash log",
    description: "",
    active: true,
    sections: [
      { id: uid(), title: "Details", fields: [
        { id: uid(), type: "date", label: "Date completed", required: true, options: [], placeholder: "" },
      ] },
    ],
  };
}

function Builder({ value, onChange }) {
  const v = value;

  const setForm = (patch) => onChange({ ...v, ...patch });
  const setSection = (sid, patch) => onChange({ ...v, sections: v.sections.map((s) => s.id === sid ? { ...s, ...patch } : s) });
  const setField = (sid, fid, patch) => setSection(sid, { fields: v.sections.find(s => s.id === sid).fields.map(f => f.id === fid ? { ...f, ...patch } : f) });
  const addSection = () => onChange({ ...v, sections: [...v.sections, newSection()] });
  const removeSection = (sid) => onChange({ ...v, sections: v.sections.filter((s) => s.id !== sid) });
  const addField = (sid, type) => setSection(sid, { fields: [...v.sections.find(s => s.id === sid).fields, newField(type)] });
  const removeField = (sid, fid) => setSection(sid, { fields: v.sections.find(s => s.id === sid).fields.filter(f => f.id !== fid) });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block">
          <span className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Form title</span>
          <input data-testid="form-title-input" value={v.title || ""} onChange={(e) => setForm({ title: e.target.value })} placeholder="e.g. Daily Fleet Wash Log" className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 font-semibold text-firefox-deep" />
        </label>
        <label className="block">
          <span className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Status</span>
          <select value={v.active === false ? "off" : "on"} onChange={(e) => setForm({ active: e.target.value === "on" })} className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white font-semibold text-firefox-deep">
            <option value="on">Published (techs can fill)</option>
            <option value="off">Draft (hidden from techs)</option>
          </select>
        </label>
      </div>
      <label className="block">
        <span className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Description / instructions</span>
        <textarea rows={2} value={v.description || ""} onChange={(e) => setForm({ description: e.target.value })} placeholder="Optional — shown to the technician on the public form." className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
      </label>

      <div className="space-y-4">
        {v.sections.map((s, sIdx) => (
          <div key={s.id} className="rounded-xl border border-firefox-deep/12 bg-white p-4">
            <div className="flex items-center gap-2 mb-3">
              <GripVertical size={14} className="text-firefox-deep/35" />
              <input
                value={s.title}
                onChange={(e) => setSection(s.id, { title: e.target.value })}
                placeholder="Section title"
                className="flex-1 px-3 py-2 rounded-md border border-firefox-deep/10 font-display font-bold text-firefox-deep"
                data-testid={`section-title-${sIdx}`}
              />
              <button type="button" onClick={() => removeSection(s.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive" title="Remove section"><Trash2 size={14} /></button>
            </div>

            <div className="space-y-3">
              {s.fields.map((f, fIdx) => (
                <div key={f.id} className="rounded-lg border border-firefox-deep/10 bg-firefox-deep/[0.02] p-3">
                  <div className="grid grid-cols-12 gap-2 items-start">
                    <select value={f.type} onChange={(e) => setField(s.id, f.id, { type: e.target.value, options: e.target.value === "toggle_grid" ? f.options : [] })} className="col-span-12 md:col-span-3 px-2 py-2 rounded border border-firefox-deep/15 text-xs font-semibold bg-white" data-testid={`field-type-${sIdx}-${fIdx}`}>
                      {FIELD_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                    <input value={f.label} onChange={(e) => setField(s.id, f.id, { label: e.target.value })} placeholder="Label shown to tech" className="col-span-12 md:col-span-6 px-3 py-2 rounded border border-firefox-deep/15 text-sm" data-testid={`field-label-${sIdx}-${fIdx}`} />
                    <label className="col-span-8 md:col-span-2 flex items-center gap-2 text-xs font-bold text-firefox-deep/65">
                      <input type="checkbox" checked={!!f.required} onChange={(e) => setField(s.id, f.id, { required: e.target.checked })} className="accent-firefox-orange" /> Required
                    </label>
                    <button type="button" onClick={() => removeField(s.id, f.id)} className="col-span-4 md:col-span-1 p-2 rounded hover:bg-destructive/10 text-destructive justify-self-end" title="Remove field"><Trash2 size={14} /></button>
                  </div>

                  {f.type === "toggle_grid" && (
                    <div className="mt-3">
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 mb-1">Options (comma or newline separated — e.g. unit numbers)</label>
                      <textarea
                        rows={2}
                        value={(f.options || []).join(", ")}
                        onChange={(e) => {
                          const opts = e.target.value.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
                          setField(s.id, f.id, { options: opts });
                        }}
                        placeholder="8, 11, 14, 15, 18, 22, 25…"
                        className="w-full px-3 py-2 rounded border border-firefox-deep/15 text-sm font-mono"
                        data-testid={`field-options-${sIdx}-${fIdx}`}
                      />
                      {(f.options || []).length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {f.options.map((o) => <span key={o} className="px-2 py-0.5 rounded bg-firefox-deep/10 text-firefox-deep text-xs font-mono">{o}</span>)}
                        </div>
                      )}
                    </div>
                  )}

                  {(f.type === "text" || f.type === "textarea" || f.type === "checkbox") && (
                    <div className="mt-2">
                      <input value={f.placeholder || ""} onChange={(e) => setField(s.id, f.id, { placeholder: e.target.value })} placeholder="Placeholder / hint (optional)" className="w-full px-3 py-2 rounded border border-firefox-deep/10 text-xs" />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {FIELD_TYPES.filter((t) => t.value !== "section_heading").map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => addField(s.id, t.value)}
                  data-testid={`add-field-${sIdx}-${t.value}`}
                  className="btn-secondary px-3 py-1.5 rounded text-xs font-bold inline-flex items-center gap-1"
                >
                  <Plus size={12} /> {t.label.split(" (")[0]}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <button type="button" onClick={addSection} data-testid="add-section-btn" className="btn-secondary px-4 py-2 rounded-md font-bold inline-flex items-center gap-2">
        <Plus size={14} /> Add section
      </button>
    </div>
  );
}

function CustomerEditor({ customer, onSave, onClose, onPreview }) {
  const [recipient, setRecipient] = useState(customer.form_recipient_email || customer.email || "");
  const [tpl, setTpl] = useState(() => customer.form ? { ...customer.form, sections: customer.form.sections || [] } : BlankBuilderForm());
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!tpl.title?.trim()) {
      toast.error("Give the form a title.");
      return;
    }
    setSaving(true);
    try {
      // Save the form template
      await api.put(`/customers/${customer.id}/form`, tpl);
      // Save the recipient + ensure kind=fleet
      await api.put(`/customers/${customer.id}`, {
        name: customer.name,
        email: customer.email || "",
        phone: customer.phone || "",
        address: customer.address || "",
        notes: customer.notes || "",
        kind: customer.kind || "fleet",
        form_recipient_email: (recipient || "").trim(),
      });
      toast.success("Form saved");
      onSave({ ...customer, form: tpl, form_recipient_email: recipient, kind: customer.kind || "fleet" });
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not save form");
    } finally {
      setSaving(false);
    }
  };

  const removeForm = async () => {
    if (!window.confirm("Delete this client's form? This will not delete past submissions.")) return;
    try {
      await api.delete(`/customers/${customer.id}/form`);
      toast.success("Form removed");
      onSave({ ...customer, form: null });
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not remove form");
    }
  };

  return (
    <div className="space-y-5">
      <button onClick={onClose} className="text-sm font-semibold text-firefox-deep/65 hover:text-firefox-orange inline-flex items-center gap-1" data-testid="back-to-customers-btn"><ArrowLeft size={14} /> Back to customer list</button>
      <div className="flex flex-wrap items-end gap-4 justify-between">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Form for</div>
          <h2 className="font-display font-extrabold text-2xl text-firefox-deep">{customer.name}</h2>
        </div>
        <div className="flex gap-2">
          {customer.form && <button onClick={() => onPreview(customer)} className="btn-secondary px-3 py-2 rounded text-xs font-bold inline-flex items-center gap-1"><Eye size={14} /> Preview public link</button>}
          {customer.form && <button onClick={removeForm} className="btn-secondary px-3 py-2 rounded text-xs font-bold inline-flex items-center gap-1 text-destructive"><Trash2 size={14} /> Delete form</button>}
        </div>
      </div>

      <label className="block">
        <span className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Client recipient email <span className="text-firefox-deep/45 font-normal normal-case tracking-normal">(CC&apos;d on every completed form for this client)</span></span>
        <input
          type="email"
          value={recipient}
          onChange={(e) => setRecipient(e.target.value)}
          placeholder="dispatch@client.com"
          className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 text-firefox-deep"
          data-testid="form-recipient-input"
        />
      </label>

      <Builder value={tpl} onChange={setTpl} />

      <div className="sticky bottom-0 bg-white border-t border-firefox-deep/10 -mx-6 px-6 py-4 flex justify-end gap-2">
        <button onClick={onClose} className="btn-secondary px-4 py-2 rounded font-bold">Cancel</button>
        <button onClick={save} disabled={saving} data-testid="save-form-btn" className="btn-primary px-5 py-2 rounded font-bold disabled:opacity-40">{saving ? "Saving…" : "Save form"}</button>
      </div>
    </div>
  );
}

export default function Forms() {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("customers"); // customers | submissions
  const [editing, setEditing] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [viewing, setViewing] = useState(null);
  const [search, setSearch] = useState("");
  const [formFilter, setFormFilter] = useState("all"); // all | with | without

  const reload = async () => {
    setLoading(true);
    try {
      // Forms is workspace-agnostic: fleet/commercial customers may live under
      // SMW even when the admin is on the Scoop It workspace, so we pull across
      // every tenant the user owns and just show a tenant chip per row.
      const [{ data: cs }, { data: subs }] = await Promise.all([
        api.get("/customers/all-tenants"),
        api.get("/form-submissions"),
      ]);
      setCustomers(cs);
      setSubmissions(subs);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not load forms");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { reload(); }, []);

  const fleetCustomers = useMemo(() => customers.filter((c) => !c.kind || c.kind === "fleet" || c.kind === "commercial"), [customers]);

  const visibleCustomers = useMemo(() => {
    let out = fleetCustomers;
    if (formFilter === "with") out = out.filter((c) => !!c.form && (c.form.sections || []).length > 0);
    else if (formFilter === "without") out = out.filter((c) => !c.form || (c.form.sections || []).length === 0);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      out = out.filter((c) => {
        const hay = [
          c.name,
          c.email,
          c.phone,
          c.form_recipient_email,
          (c.form && c.form.title) || "",
          (c.billing_address && c.billing_address.city) || "",
        ].filter(Boolean).join(" ").toLowerCase();
        return hay.includes(q);
      });
    }
    return out;
  }, [fleetCustomers, search, formFilter]);

  const handleSaved = (updated) => {
    setCustomers((all) => all.map((c) => c.id === updated.id ? updated : c));
    setEditing(updated);
    reload();
  };

  const previewPublic = (c) => {
    window.open(`/forms?customer=${c.id}`, "_blank");
  };

  const copyPublicLink = () => {
    const url = `${window.location.origin}/forms`;
    navigator.clipboard?.writeText(url).then(() => toast.success("Public form URL copied — share with techs"), () => toast.info(url));
  };
  const sel = useBulkSelection(submissions);

  if (editing) {
    return (
      <div className="space-y-6">
        <CustomerEditor
          customer={editing}
          onSave={handleSaved}
          onClose={() => setEditing(null)}
          onPreview={previewPublic}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display font-extrabold text-3xl text-firefox-deep">Forms</h1>
          <p className="text-firefox-deep/65 mt-1 text-sm">Build a fleet-wash log or job checklist per client. Techs fill it in from <span className="font-mono">/forms</span>.</p>
        </div>
        <button onClick={copyPublicLink} className="btn-secondary px-4 py-2 rounded-md font-bold inline-flex items-center gap-2" data-testid="copy-forms-link"><ExternalLink size={14} /> Copy public link</button>
      </div>

      <div className="flex gap-2 border-b border-firefox-deep/10">
        {[
          { key: "customers", label: "Customers", count: fleetCustomers.length },
          { key: "submissions", label: "Submissions", count: submissions.length },
          { key: "report", label: "Wash Report", count: null },
        ].map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} data-testid={`forms-tab-${t.key}`} className={`px-4 py-2.5 text-sm font-bold border-b-2 -mb-px transition ${tab === t.key ? "border-firefox-orange text-firefox-deep" : "border-transparent text-firefox-deep/55 hover:text-firefox-deep"}`}>
            {t.label} {t.count !== null && <span className="ml-1 text-xs text-firefox-deep/45">({t.count})</span>}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-10 text-center text-firefox-deep/55">Loading…</div>
      ) : tab === "customers" ? (
        <>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-firefox-deep/40" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customers by name, email, city or form title…"
                className="w-full pl-9 pr-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white text-sm focus:ring-2 focus:ring-firefox-orange/40 focus:border-firefox-orange outline-none"
                data-testid="forms-customer-search"
              />
            </div>
            <select
              value={formFilter}
              onChange={(e) => setFormFilter(e.target.value)}
              className="px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white text-sm font-semibold"
              data-testid="forms-customer-filter"
            >
              <option value="all">All customers</option>
              <option value="with">With a form</option>
              <option value="without">No form yet</option>
            </select>
          </div>
          {(search || formFilter !== "all") && (
            <p className="text-xs text-firefox-deep/55">
              Showing <strong className="text-firefox-deep">{visibleCustomers.length}</strong> of {fleetCustomers.length} customers
              {search && <> matching &ldquo;<em>{search}</em>&rdquo;</>}
              {(search || formFilter !== "all") && (
                <button type="button" onClick={() => { setSearch(""); setFormFilter("all"); }} className="ml-3 text-firefox-orange font-semibold hover:underline">Clear filters</button>
              )}
            </p>
          )}
          <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-firefox-deep/[0.03] text-firefox-deep/65 text-left">
              <tr>
                <th className="p-4">Customer</th>
                <th className="p-4">Form</th>
                <th className="p-4">Recipient</th>
                <th className="p-4 w-44 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleCustomers.length === 0 ? (
                <tr><td colSpan={4} className="p-10 text-center text-firefox-deep/55">
                  {fleetCustomers.length === 0
                    ? <>No customers yet. Create one from the <em>Customers</em> page first.</>
                    : <>No customers match your search. Try clearing the filters.</>}
                </td></tr>
              ) : visibleCustomers.map((c) => (
                <tr key={c.id} className="border-t border-firefox-deep/10" data-testid={`customer-row-${c.id}`}>
                  <td className="p-4">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link to={`/dashboard/customers/${c.id}`} className="font-semibold text-firefox-deep hover:underline decoration-firefox-orange/60" data-testid={`forms-customer-link-${c.id}`}>{c.name}</Link>
                      {c.tenant_name && (
                        <span className="text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded" style={{ background: (c.tenant_brand_color || "#FF6611") + "20", color: c.tenant_brand_color || "#FF6611" }}>
                          {c.tenant_name}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-firefox-deep/55">{c.email || c.phone || ""}</div>
                  </td>
                  <td className="p-4">
                    {c.form ? (
                      <div>
                        <div className="font-semibold text-firefox-deep">{c.form.title || "Untitled"}</div>
                        <div className="text-xs text-firefox-deep/55">
                          {(c.form.sections || []).reduce((n, s) => n + (s.fields?.length || 0), 0)} field(s){c.form.active === false ? " · Draft" : ""}
                        </div>
                      </div>
                    ) : <span className="text-firefox-deep/45 text-xs">— No form —</span>}
                  </td>
                  <td className="p-4 text-firefox-deep/75 text-xs">{c.form_recipient_email || "—"}</td>
                  <td className="p-4 text-right">
                    <button onClick={() => setEditing(c)} data-testid={`edit-form-${c.id}`} className={`px-3 py-2 rounded text-xs font-bold inline-flex items-center gap-1 ${c.form ? "btn-secondary" : "btn-primary"}`}>
                      <ClipboardList size={14} /> {c.form ? "Edit form" : "Create form"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      ) : tab === "submissions" ? (
        <div className="space-y-3">
        <BulkDeleteBar
          count={sel.count}
          onClear={sel.clear}
          selectedIds={sel.selectedIds}
          resourcePath="/form-submissions"
          noun="submission"
          nounPlural="submissions"
          testIdPrefix="submissions-bulk"
          onDeleted={() => { sel.clear(); reload(); }}
        />
        <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-firefox-deep/[0.03] text-firefox-deep/65 text-left">
              <tr>
                <th className="p-4 w-10">
                  <input
                    type="checkbox"
                    checked={sel.allVisibleSelected}
                    ref={(el) => { if (el) el.indeterminate = !sel.allVisibleSelected && sel.someVisibleSelected; }}
                    onChange={sel.toggleAll}
                    className="accent-firefox-orange cursor-pointer"
                    data-testid="submissions-select-all"
                    aria-label="Select all submissions"
                  />
                </th>
                <th className="p-4">Submitted</th>
                <th className="p-4">Customer</th>
                <th className="p-4">Form</th>
                <th className="p-4">Technician</th>
                <th className="p-4 w-32 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {submissions.length === 0 ? (
                <tr><td colSpan={6} className="p-10 text-center text-firefox-deep/55">No submissions yet.</td></tr>
              ) : submissions.map((s) => {
                const checked = sel.isSelected(s.id);
                return (
                <tr key={s.id} className={`border-t border-firefox-deep/10 ${checked ? "bg-firefox-orange/[0.04]" : ""}`} data-testid={`submission-row-${s.id}`}>
                  <td className="p-4">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => sel.toggle(s.id)}
                      className="accent-firefox-orange cursor-pointer"
                      data-testid={`submissions-select-${s.id}`}
                      aria-label={`Select submission ${s.id}`}
                    />
                  </td>
                  <td className="p-4 font-mono text-xs text-firefox-deep">{(s.submitted_at || "").slice(0, 19).replace("T", " ")}</td>
                  <td className="p-4 font-semibold text-firefox-deep">
                    {s.customer_id ? (
                      <Link to={`/dashboard/customers/${s.customer_id}`} className="hover:underline decoration-firefox-orange/60" data-testid={`submission-customer-link-${s.id}`}>{s.customer_name}</Link>
                    ) : s.customer_name}
                  </td>
                  <td className="p-4 text-firefox-deep/75">{s.form_title}</td>
                  <td className="p-4">{s.tech_name}{s.tech_email && <div className="text-xs text-firefox-deep/55">{s.tech_email}</div>}</td>
                  <td className="p-4 text-right flex justify-end gap-1">
                    <button onClick={() => setViewing(s)} title="View" data-testid={`view-submission-${s.id}`} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Eye size={14} /></button>
                    <a href={`${process.env.REACT_APP_BACKEND_URL}/api/form-submissions/${s.id}/pdf`} target="_blank" rel="noreferrer" title="PDF" data-testid={`pdf-submission-${s.id}`} className="p-2 rounded hover:bg-firefox-orange/10 text-firefox-orange"><FileDown size={14} /></a>
                    <button onClick={async () => {
                      if (!window.confirm("Delete this submission permanently?")) return;
                      try {
                        await api.delete(`/form-submissions/${s.id}`);
                        setSubmissions((prev) => prev.filter((x) => x.id !== s.id));
                        toast.success("Submission deleted");
                      } catch (e) { toast.error(formatApiError(e.response?.data?.detail) || "Delete failed"); }
                    }} title="Delete" data-testid={`delete-submission-${s.id}`} className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </div>
      ) : null}

      {tab === "report" && <WashReportTab customers={fleetCustomers} />}

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{viewing?.form_title || "Submission"}</DialogTitle>
          </DialogHeader>
          {viewing && <SubmissionView id={viewing.id} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function WashReportTab({ customers }) {
  const defaultEnd = new Date().toISOString().slice(0, 10);
  const defaultStart = (() => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10); })();
  const [start, setStart] = useState(defaultStart);
  const [end, setEnd] = useState(defaultEnd);
  const [customerId, setCustomerId] = useState("");
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [grouped, setGrouped] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (start) params.set("start", start);
      if (end) params.set("end", end);
      if (customerId) params.set("customer_id", customerId);
      const { data } = await api.get(`/form-submissions/wash-report?${params.toString()}`);
      setReport(data);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not load report");
    } finally {
      setLoading(false);
    }
  };

  // Auto-load on first render with the 30-day default so the owner sees data instantly.
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const applyPreset = (days) => {
    const today = new Date();
    const s = new Date(); s.setDate(today.getDate() - days);
    setStart(s.toISOString().slice(0, 10));
    setEnd(today.toISOString().slice(0, 10));
  };

  const downloadCsv = () => {
    if (!report?.rows?.length) return;
    const header = ["Service Date", "Customer", "Vehicle Type", "Unit #", "Technician", "Form", "Notes"];
    const esc = (v) => {
      const s = (v ?? "").toString();
      return s.includes(",") || s.includes('"') || s.includes("\n") ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [header.join(",")].concat(
      report.rows.map((r) => [r.service_date, r.customer_name, r.vehicle_type, r.unit, r.tech_name, r.form_title, r.notes].map(esc).join(","))
    );
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wash-report_${start || "all"}_${end || "today"}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  // Collapse rows into one card per visit when `grouped` is on. Preserves
  // service_date / tech / customer / notes (shared across rows), and lists each
  // cleaned unit grouped by vehicle_type so a visit cleaning 10 trucks + 2 trailers
  // reads naturally.
  const visits = useMemo(() => {
    if (!report?.rows?.length) return [];
    const bySub = new Map();
    for (const r of report.rows) {
      let v = bySub.get(r.submission_id);
      if (!v) {
        v = {
          submission_id: r.submission_id,
          service_date: r.service_date,
          customer_id: r.customer_id,
          customer_name: r.customer_name,
          tech_name: r.tech_name,
          form_title: r.form_title,
          notes: r.notes,
          byType: new Map(),
          totalUnits: 0,
        };
        bySub.set(r.submission_id, v);
      }
      if (!v.byType.has(r.vehicle_type)) v.byType.set(r.vehicle_type, []);
      v.byType.get(r.vehicle_type).push(r.unit);
      v.totalUnits += 1;
    }
    return Array.from(bySub.values()).sort((a, b) => (a.service_date < b.service_date ? 1 : -1));
  }, [report]);

  return (
    <div className="space-y-5" data-testid="wash-report-tab">
      <div className="rounded-xl border border-firefox-deep/10 bg-white p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {[{ k: 7, l: "Last 7 days" }, { k: 30, l: "Last 30 days" }, { k: 90, l: "Last 90 days" }, { k: 365, l: "Last year" }].map((p) => (
            <button key={p.k} type="button" onClick={() => applyPreset(p.k)} data-testid={`wash-report-preset-${p.k}`}
              className="px-3 py-1.5 rounded-full text-xs font-bold border border-firefox-deep/15 bg-firefox-deep/5 hover:bg-firefox-orange/10 hover:border-firefox-orange/40 text-firefox-deep transition">
              {p.l}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-wider text-firefox-deep/60">Start</span>
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} data-testid="wash-report-start" className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 text-sm" />
          </label>
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-wider text-firefox-deep/60">End</span>
            <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} data-testid="wash-report-end" className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 text-sm" />
          </label>
          <label className="block md:col-span-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-firefox-deep/60">Customer (optional)</span>
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} data-testid="wash-report-customer" className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 text-sm bg-white">
              <option value="">All customers</option>
              {customers.map((c) => (<option key={c.id} value={c.id}>{c.name || c.business_name}</option>))}
            </select>
          </label>
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <button type="button" onClick={load} disabled={loading} data-testid="wash-report-run" className="btn-primary px-4 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60">
            {loading ? "Running…" : "Run report"}
          </button>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-full border border-firefox-deep/15 bg-white overflow-hidden text-[11px] font-bold" data-testid="wash-report-view-toggle">
              <button type="button" onClick={() => setGrouped(false)} data-testid="wash-report-view-rows"
                className={`px-3 py-1.5 transition ${!grouped ? "bg-firefox-deep text-white" : "text-firefox-deep/60 hover:text-firefox-deep"}`}>
                Each unit
              </button>
              <button type="button" onClick={() => setGrouped(true)} data-testid="wash-report-view-grouped"
                className={`px-3 py-1.5 transition ${grouped ? "bg-firefox-deep text-white" : "text-firefox-deep/60 hover:text-firefox-deep"}`}>
                Group by visit
              </button>
            </div>
            <button type="button" onClick={downloadCsv} disabled={!report?.rows?.length} data-testid="wash-report-csv" className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40">
              <FileDown size={13} /> Export CSV
            </button>
          </div>
        </div>
      </div>

      {report && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl border border-firefox-deep/10 bg-white p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-firefox-deep/55">Total cleaned</div>
            <div className="text-3xl font-extrabold text-firefox-orange mt-1" data-testid="wash-report-total">{report.total.toLocaleString()}</div>
            <div className="text-xs text-firefox-deep/55 mt-0.5">units in range</div>
          </div>
          {report.summary.slice(0, 3).map((s) => (
            <div key={s.vehicle_type} className="rounded-xl border border-firefox-deep/10 bg-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-firefox-deep/55 flex items-center gap-1"><Truck size={11} /> {s.vehicle_type}</div>
              <div className="text-3xl font-extrabold text-firefox-deep mt-1">{s.count.toLocaleString()}</div>
              <div className="text-xs text-firefox-deep/55 mt-0.5">units cleaned</div>
            </div>
          ))}
        </div>
      )}

      {!grouped && (
      <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-firefox-deep/[0.03] text-firefox-deep/65 text-left">
            <tr>
              <th className="p-3"><Calendar size={12} className="inline mr-1" />Date</th>
              <th className="p-3">Customer</th>
              <th className="p-3">Vehicle Type</th>
              <th className="p-3">Unit #</th>
              <th className="p-3">Technician</th>
              <th className="p-3">Form</th>
              <th className="p-3">Notes</th>
            </tr>
          </thead>
          <tbody>
            {!report ? (
              <tr><td colSpan={7} className="p-10 text-center text-firefox-deep/50">Pick a date range and click <b>Run report</b>.</td></tr>
            ) : report.rows.length === 0 ? (
              <tr><td colSpan={7} className="p-10 text-center text-firefox-deep/55">No vehicles cleaned in this range.</td></tr>
            ) : report.rows.map((r, idx) => (
              <tr key={`${r.submission_id}-${r.vehicle_type}-${r.unit}-${idx}`} className="border-t border-firefox-deep/10 hover:bg-firefox-deep/[0.02]" data-testid={`wash-report-row-${idx}`}>
                <td className="p-3 font-mono text-xs text-firefox-deep">{r.service_date}</td>
                <td className="p-3 font-semibold text-firefox-deep">
                  {r.customer_id ? <Link to={`/dashboard/customers/${r.customer_id}`} className="hover:underline decoration-firefox-orange/60">{r.customer_name}</Link> : r.customer_name}
                </td>
                <td className="p-3 text-firefox-deep/80">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-firefox-blue/10 text-firefox-blue text-xs font-bold">
                    <Truck size={11} /> {r.vehicle_type}
                  </span>
                </td>
                <td className="p-3 font-mono font-bold text-firefox-deep">#{r.unit}</td>
                <td className="p-3 text-firefox-deep/75">{r.tech_name || "—"}</td>
                <td className="p-3 text-firefox-deep/60 text-xs">{r.form_title}</td>
                <td className="p-3 text-firefox-deep/75 text-xs max-w-[280px]" title={r.notes || ""}>
                  <div className="line-clamp-2">{r.notes || <span className="text-firefox-deep/30">—</span>}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {grouped && (
        <div className="space-y-3" data-testid="wash-report-visits">
          {!report ? (
            <div className="rounded-xl border border-firefox-deep/10 bg-white p-10 text-center text-firefox-deep/50">Pick a date range and click <b>Run report</b>.</div>
          ) : visits.length === 0 ? (
            <div className="rounded-xl border border-firefox-deep/10 bg-white p-10 text-center text-firefox-deep/55">No vehicles cleaned in this range.</div>
          ) : visits.map((v) => (
            <div key={v.submission_id} className="rounded-xl border border-firefox-deep/10 bg-white p-4" data-testid={`wash-report-visit-${v.submission_id}`}>
              <div className="flex items-start justify-between flex-wrap gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs text-firefox-deep/60 bg-firefox-deep/5 px-2 py-0.5 rounded">
                      <Calendar size={10} className="inline mr-1" />{v.service_date}
                    </span>
                    <span className="font-extrabold text-firefox-deep text-base">
                      {v.customer_id ? (
                        <Link to={`/dashboard/customers/${v.customer_id}`} className="hover:underline decoration-firefox-orange/60">{v.customer_name}</Link>
                      ) : v.customer_name}
                    </span>
                  </div>
                  <div className="text-[11px] text-firefox-deep/55 mt-0.5">
                    {v.form_title}{v.tech_name ? ` · Tech: ${v.tech_name}` : ""}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-extrabold text-firefox-orange leading-none">{v.totalUnits}</div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-firefox-deep/55">unit{v.totalUnits === 1 ? "" : "s"} cleaned</div>
                </div>
              </div>

              <div className="mt-3 space-y-2">
                {Array.from(v.byType.entries()).map(([type, units]) => (
                  <div key={type} className="flex items-start gap-3">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-firefox-blue/10 text-firefox-blue text-xs font-bold shrink-0 mt-0.5">
                      <Truck size={11} /> {type}
                    </span>
                    <div className="flex flex-wrap gap-1.5 flex-1">
                      {units.map((u, idx) => (
                        <span key={`${type}-${u}-${idx}`} className="font-mono text-xs font-bold text-firefox-deep bg-firefox-deep/5 border border-firefox-deep/10 px-2 py-0.5 rounded">
                          #{u}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {v.notes && (
                <div className="mt-3 pt-3 border-t border-firefox-deep/10 text-xs text-firefox-deep/75">
                  <span className="font-bold text-firefox-deep/55 uppercase tracking-wider text-[10px] mr-1">Notes</span>
                  {v.notes}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}



function SubmissionView({ id }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    api.get(`/form-submissions/${id}`).then((r) => setData(r.data)).catch(() => setData(null));
  }, [id]);
  if (!data) return <div className="text-firefox-deep/55 py-6 text-center">Loading…</div>;
  const sections = data.form_snapshot?.sections || [];
  return (
    <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-2">
      <div className="flex gap-6 text-sm">
        <div><div className="text-xs uppercase tracking-widest text-firefox-deep/55 font-bold">Customer</div><div className="font-semibold">{data.customer_name}</div></div>
        <div><div className="text-xs uppercase tracking-widest text-firefox-deep/55 font-bold">Tech</div><div>{data.tech_name}</div></div>
        <div><div className="text-xs uppercase tracking-widest text-firefox-deep/55 font-bold">Submitted</div><div className="font-mono">{(data.submitted_at || "").slice(0, 16).replace("T", " ")}</div></div>
      </div>
      {sections.map((sec) => (
        <div key={sec.id} className="rounded-lg border border-firefox-deep/10 p-4">
          <h3 className="font-display font-bold text-firefox-deep mb-2">{sec.title}</h3>
          <dl className="space-y-2">
            {(sec.fields || []).map((f) => {
              const v = data.data?.[f.id];
              const shown = Array.isArray(v) ? v.join(", ") : (typeof v === "boolean" ? (v ? "✓ Yes" : "—") : (v || "—"));
              return (
                <div key={f.id} className="flex gap-3 text-sm">
                  <dt className="w-40 shrink-0 text-firefox-deep/65">{f.label}</dt>
                  <dd className="text-firefox-deep font-semibold break-words">{shown}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      ))}
    </div>
  );
}
