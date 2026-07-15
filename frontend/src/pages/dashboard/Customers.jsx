import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { newKey } from "@/lib/uid";
import { Plus, Trash2, Pencil, ArrowLeft, MapPin, Mail, Phone, Building2, Home, UserPlus, Upload, Loader2, GitMerge } from "lucide-react";
import { DASH } from "@/constants/testIds";
import { toast } from "sonner";
import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const PROVINCES = [
  "ON", "QC", "BC", "AB", "MB", "SK", "NS", "NB", "NL", "PE", "NT", "YT", "NU",
];

const EMPTY_ADDRESS = { label: "", street: "", suite: "", city: "", postal_code: "", province: "", access_code: "", notes: "" };
const EMPTY_CONTACT = { name: "", role: "", email: "", phone: "" };

function newCustomer() {
  return {
    kind: "residential",
    first_name: "",
    last_name: "",
    name: "",
    business_name: "",
    email: "",
    phone: "",
    phone_alt: "",
    notify_email: true,
    notify_sms: true,
    additional_contacts: [],
    billing_address: { ...EMPTY_ADDRESS },
    service_addresses: [],
    notes: "",
    form_recipient_email: "",
  };
}

function fromExisting(c) {
  return {
    ...newCustomer(),
    ...c,
    first_name: c.first_name || (c.name?.split(" ")[0] || ""),
    last_name: c.last_name || (c.name?.split(" ").slice(1).join(" ") || ""),
    billing_address: { ...EMPTY_ADDRESS, ...(c.billing_address || {}) },
    service_addresses: (c.service_addresses || []).map((a) => ({ ...EMPTY_ADDRESS, ...a, _k: newKey() })),
    additional_contacts: (c.additional_contacts || []).map((a) => ({ ...EMPTY_CONTACT, ...a, _k: newKey() })),
  };
}

function Field({ label, hint, children, className = "" }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-sm font-bold text-firefox-deep">
        {label}
        {hint && <span className="ml-1 text-xs text-firefox-deep/55 font-normal">{hint}</span>}
      </span>
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

const inputCls = "w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white text-firefox-deep focus:outline-none focus:ring-2 focus:ring-firefox-orange/40 focus:border-firefox-orange";

function AddressBlock({ value, onChange, prefix = "billing" }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <Field label="Street address" hint="(type in to search for address)" className="md:col-span-2 lg:col-span-1">
        <input data-testid={`${prefix}-street`} value={value.street || ""} onChange={set("street")} placeholder="e.g. 123 Old Oak Drive" className={inputCls} />
      </Field>
      <Field label="Suite/Unit" hint="(or apartment, building, floor, PO Box)">
        <input data-testid={`${prefix}-suite`} value={value.suite || ""} onChange={set("suite")} className={inputCls} />
      </Field>
      <Field label="City">
        <input data-testid={`${prefix}-city`} value={value.city || ""} onChange={set("city")} placeholder="e.g. Barrie" className={inputCls} />
      </Field>
      <Field label="Postal Code">
        <input data-testid={`${prefix}-postal`} value={value.postal_code || ""} onChange={set("postal_code")} placeholder="e.g. L4M 1A1" className={inputCls} />
      </Field>
      <Field label="Province/State">
        <select data-testid={`${prefix}-province`} value={value.province || ""} onChange={set("province")} className={inputCls}>
          <option value="">— select —</option>
          {PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </Field>
      <Field label="Access code" hint="(e.g. gate code, door or lockbox code)" className="md:col-span-2">
        <input data-testid={`${prefix}-access`} value={value.access_code || ""} onChange={set("access_code")} className={inputCls} />
      </Field>
    </div>
  );
}

function Editor({ initial, onClose, onSaved, backLabel = "Back to customers" }) {
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((s) => ({ ...s, [k]: v }));
  const isFleetForm = form.kind === "commercial" || form.kind === "fleet";

  const addContact = () => set("additional_contacts", [...form.additional_contacts, { ...EMPTY_CONTACT, _k: newKey() }]);
  const updateContact = (idx, patch) => set(
    "additional_contacts",
    form.additional_contacts.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
  );
  const removeContact = (idx) => set("additional_contacts", form.additional_contacts.filter((_, i) => i !== idx));

  const addAddress = () => set("service_addresses", [...form.service_addresses, { ...EMPTY_ADDRESS }]);
  const updateAddress = (idx, next) => set("service_addresses", form.service_addresses.map((a, i) => (i === idx ? next : a)));
  const removeAddress = (idx) => set("service_addresses", form.service_addresses.filter((_, i) => i !== idx));

  const save = async (e) => {
    e.preventDefault();
    const isCom = form.kind === "commercial" || form.kind === "fleet";
    if (isCom && !form.business_name.trim()) {
      toast.error("Please enter a company name for commercial customers.");
      return;
    }
    if (!form.first_name.trim() && !form.last_name.trim() && !form.name.trim() && !form.business_name.trim()) {
      toast.error("Please enter a contact name.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        name: form.name || `${form.first_name} ${form.last_name}`.trim() || form.business_name,
        additional_contacts: (form.additional_contacts || []).map(({ _k, ...c }) => c),
        service_addresses: (form.service_addresses || []).map(({ _k, ...a }) => a),
      };
      const { data } = form.id
        ? await api.put(`/customers/${form.id}`, payload)
        : await api.post("/customers", payload);
      toast.success(form.id ? "Customer updated" : "Customer added");
      onSaved(data);
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not save customer");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-10">
      <div>
        <button type="button" onClick={onClose} className="text-sm font-semibold text-firefox-deep/65 hover:text-firefox-orange inline-flex items-center gap-1 mb-4" data-testid="customer-back-btn"><ArrowLeft size={14} /> {backLabel}</button>
        <h1 className="font-display font-extrabold text-3xl text-firefox-deep">{form.id ? "Edit customer" : "New customer"}</h1>
      </div>

      {/* Basic Customer Info */}
      <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6 space-y-6">
        <h2 className="font-display font-bold text-xl text-firefox-deep">Basic Customer Info</h2>

        <div>
          <span className="block text-sm font-bold text-firefox-deep mb-2">Customer Type</span>
          <div className="flex gap-3 flex-wrap">
            {[
              { v: "residential", label: "Residential", icon: Home },
              { v: "commercial", label: "Commercial", icon: Building2 },
            ].map((opt) => {
              const on = form.kind === opt.v || (opt.v === "commercial" && form.kind === "fleet");
              return (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => set("kind", opt.v)}
                  data-testid={`kind-${opt.v}`}
                  className={`px-4 py-2.5 rounded-lg text-sm font-bold border transition inline-flex items-center gap-2 ${on ? "bg-emerald-500/15 border-emerald-500 text-emerald-700" : "bg-white border-firefox-deep/15 text-firefox-deep hover:border-firefox-orange/40"}`}
                >
                  <span className={`w-4 h-4 rounded border flex items-center justify-center ${on ? "bg-emerald-500 border-emerald-500" : "border-firefox-deep/30"}`}>
                    {on && <span className="text-white text-[10px] font-black">✓</span>}
                  </span>
                  <opt.icon size={14} /> {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {isFleetForm && (
            <Field label="Company Name *" className="md:col-span-2">
              <input
                data-testid="company-name"
                value={form.business_name || ""}
                onChange={(e) => set("business_name", e.target.value)}
                placeholder="e.g. Acme Logistics Inc."
                className={inputCls}
              />
            </Field>
          )}
          <Field label={isFleetForm ? "Primary Contact Name *" : "Contact Name *"}>
            <div className="grid grid-cols-2 gap-2">
              <input data-testid="contact-first" value={form.first_name} onChange={(e) => set("first_name", e.target.value)} placeholder="First Name" className={inputCls} />
              <input data-testid="contact-last" value={form.last_name} onChange={(e) => set("last_name", e.target.value)} placeholder="Last Name" className={inputCls} />
            </div>
          </Field>
          <Field label="Contact Email">
            <input data-testid="contact-email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Mobile" hint="(to send SMS/Text alerts to customer)">
            <input data-testid="contact-mobile" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+1 705 555 0100" className={inputCls} />
          </Field>
          <Field label="Phone" hint="(other phone number, e.g. landline)">
            <input data-testid="contact-phone-alt" value={form.phone_alt} onChange={(e) => set("phone_alt", e.target.value)} className={inputCls} />
          </Field>
        </div>

        <div>
          <span className="block text-sm font-bold text-firefox-deep mb-2">Preferred notification method</span>
          <div className="flex gap-3 flex-wrap">
            {[
              { k: "notify_email", label: "Email", icon: Mail },
              { k: "notify_sms", label: "SMS/Text", icon: Phone },
            ].map((n) => {
              const on = !!form[n.k];
              return (
                <button
                  key={n.k}
                  type="button"
                  onClick={() => set(n.k, !form[n.k])}
                  data-testid={`notify-${n.k}`}
                  className={`px-4 py-2.5 rounded-lg text-sm font-bold border transition inline-flex items-center gap-2 ${on ? "bg-emerald-500/15 border-emerald-500 text-emerald-700" : "bg-white border-firefox-deep/15 text-firefox-deep hover:border-firefox-orange/40"}`}
                >
                  <span className={`w-4 h-4 rounded border flex items-center justify-center ${on ? "bg-emerald-500 border-emerald-500" : "border-firefox-deep/30"}`}>
                    {on && <span className="text-white text-[10px] font-black">✓</span>}
                  </span>
                  <n.icon size={14} /> {n.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <h3 className="font-bold text-firefox-deep">Additional Contacts</h3>
          <p className="text-sm text-firefox-deep/55">Add other contacts for this customer.</p>
          <div className="mt-3 space-y-3">
            {form.additional_contacts.map((c, idx) => (
              <div key={c._k || idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start rounded-lg border border-firefox-deep/10 bg-firefox-deep/[0.02] p-3" data-testid={`additional-contact-${idx}`}>
                <input placeholder="Name" value={c.name} onChange={(e) => updateContact(idx, { name: e.target.value })} className={`${inputCls} md:col-span-3`} />
                <input placeholder="Role (e.g. Dispatch)" value={c.role} onChange={(e) => updateContact(idx, { role: e.target.value })} className={`${inputCls} md:col-span-3`} />
                <input placeholder="Email" type="email" value={c.email} onChange={(e) => updateContact(idx, { email: e.target.value })} className={`${inputCls} md:col-span-3`} />
                <input placeholder="Phone" value={c.phone} onChange={(e) => updateContact(idx, { phone: e.target.value })} className={`${inputCls} md:col-span-2`} />
                <button type="button" onClick={() => removeContact(idx)} className="md:col-span-1 p-2.5 rounded-md hover:bg-destructive/10 text-destructive justify-self-end" title="Remove contact"><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
          <button type="button" onClick={addContact} data-testid="add-contact-btn" className="mt-3 text-emerald-700 font-bold text-sm inline-flex items-center gap-1.5 hover:text-emerald-600"><UserPlus size={14} /> Add New Contact</button>
        </div>
      </section>

      {/* Billing Address */}
      <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6 space-y-5">
        <h2 className="font-display font-bold text-xl text-firefox-deep">Billing Address</h2>
        <AddressBlock value={form.billing_address || EMPTY_ADDRESS} onChange={(v) => set("billing_address", v)} prefix="billing" />
      </section>

      {/* Service Addresses */}
      <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6 space-y-5">
        <div className="flex justify-between items-end">
          <div>
            <h2 className="font-display font-bold text-xl text-firefox-deep">Service Addresses</h2>
            <p className="text-sm text-firefox-deep/55">Optional — create a list of service addresses, only if different than billing address.</p>
          </div>
        </div>

        <div className="space-y-5">
          {form.service_addresses.map((a, idx) => (
            <div key={a._k || idx} className="rounded-lg border border-firefox-deep/10 bg-firefox-deep/[0.02] p-4" data-testid={`service-address-${idx}`}>
              <div className="flex justify-between items-center mb-3">
                <input
                  value={a.label || ""}
                  onChange={(e) => updateAddress(idx, { ...a, label: e.target.value })}
                  placeholder={`Service location #${idx + 1} (label, optional — e.g. "Main yard")`}
                  className={`${inputCls} font-bold`}
                />
                <button type="button" onClick={() => removeAddress(idx)} className="ml-3 p-2 rounded-md hover:bg-destructive/10 text-destructive" title="Remove address"><Trash2 size={16} /></button>
              </div>
              <AddressBlock value={a} onChange={(next) => updateAddress(idx, next)} prefix={`service-${idx}`} />
            </div>
          ))}
        </div>

        <button type="button" onClick={addAddress} data-testid="add-service-address-btn" className="text-emerald-700 font-bold text-sm inline-flex items-center gap-1.5 hover:text-emerald-600"><MapPin size={14} /> Add New Address</button>
      </section>

      {/* Notes + (for commercial/fleet) form recipient */}
      <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6 space-y-5">
        <h2 className="font-display font-bold text-xl text-firefox-deep">Internal notes</h2>
        <Field label="Notes" hint="(office-only)">
          <textarea rows={3} value={form.notes || ""} onChange={(e) => set("notes", e.target.value)} className={inputCls} />
        </Field>
        {isFleetForm && (
          <Field label="Forms recipient email" hint="(CC'd on every completed fleet form for this client)">
            <input type="email" data-testid="form-recipient-input-customer" value={form.form_recipient_email || ""} onChange={(e) => set("form_recipient_email", e.target.value)} placeholder="dispatch@client.com" className={inputCls} />
          </Field>
        )}
      </section>

      <div className="sticky bottom-0 -mx-6 px-6 py-4 bg-white border-t border-firefox-deep/10 flex justify-end gap-2 z-30">
        <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 rounded-md font-bold">Cancel</button>
        <button type="submit" disabled={saving} data-testid="save-customer-btn" className="btn-primary px-5 py-2 rounded-md font-bold disabled:opacity-40">{saving ? "Saving…" : (form.id ? "Save changes" : "Create customer")}</button>
      </div>
    </form>
  );
}

export default function Customers() {
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const fileRef = useRef(null);
  const nav = useNavigate();
  // When the editor was opened from the customer profile ("Edit details"),
  // return to that profile after save/cancel instead of the customer list.
  const [returnToProfileId, setReturnToProfileId] = useState(null);

  // Debounce search input so typing doesn't re-filter/re-render 2000 rows on
  // every keystroke — the previous behavior froze the browser.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 180);
    return () => clearTimeout(t);
  }, [search]);

  const load = () => api.get("/customers").then((r) => setItems(r.data));
  useEffect(() => { load(); }, []);

  // The list payload is trimmed for performance (no full billing/service
  // addresses), so ALWAYS fetch the complete record before editing —
  // otherwise saving would overwrite the profile with empty addresses.
  const openEdit = async (c) => {
    if (!c?.id) { setEditing({}); return; }
    try {
      const { data } = await api.get(`/customers/${c.id}`);
      setEditing(data);
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not load customer details");
    }
  };

  // Allow ?edit={id} deep-link from CustomerProfile's "Edit details" button.
  useEffect(() => {
    const editId = new URLSearchParams(window.location.search).get("edit");
    if (editId) {
      setReturnToProfileId(editId);
      openEdit({ id: editId });
    }
  }, []);

  const onImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file
    if (!file) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const { data } = await api.post("/customers/import", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success(`Import complete — ${data.created} added, ${data.skipped_duplicates} duplicates skipped.`);
      if (data.errors?.length) toast.warning(`${data.errors.length} row(s) had errors. First: ${data.errors[0]}`);
      load();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Import failed");
    } finally {
      setImporting(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this customer?")) return;
    try {
      await api.delete(`/customers/${id}`);
      toast.success("Customer deleted");
      load();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not delete");
    }
  };

  if (editing) {
    const closeToProfile = () => nav(`/dashboard/customers/${returnToProfileId}`);
    return (
      <Editor
        initial={editing.id ? fromExisting(editing) : newCustomer()}
        backLabel={returnToProfileId ? "Back to customer" : "Back to customers"}
        onClose={() => {
          if (returnToProfileId) closeToProfile();
          else setEditing(null);
        }}
        onSaved={() => {
          if (returnToProfileId) closeToProfile();
          else { setEditing(null); load(); }
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <span className="label-eyebrow text-firefox-orange">Customers</span>
          <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-1">Your customer book</h1>
        </div>
        <div className="flex gap-2">
          <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={onImportFile} className="hidden" data-testid="import-customers-file-input" />
          <button onClick={() => fileRef.current?.click()} disabled={importing} data-testid="import-customers-btn" className="btn-secondary px-4 py-2.5 rounded-md text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50">
            {importing ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} {importing ? "Importing…" : "Import CSV"}
          </button>
          <button onClick={() => setEditing({})} data-testid={DASH.newCustomerBtn} className="btn-primary px-4 py-2.5 rounded-md text-sm font-bold inline-flex items-center gap-2">
            <Plus size={16} /> New customer
          </button>
        </div>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by name, email, phone or city…"
        data-testid="customer-search-input"
        className="w-full md:w-96 px-4 py-2.5 rounded-md border border-firefox-deep/15 bg-white text-firefox-deep focus:outline-none focus:ring-2 focus:ring-firefox-orange/40 focus:border-firefox-orange"
      />

      <CustomersTable
        items={items}
        search={debouncedSearch}
        onEdit={openEdit}
        onRemoveOne={remove}
        onReload={load}
      />
    </div>
  );
}

function CustomersTable({ items, search, onEdit, onRemoveOne, onReload }) {
  const PAGE_SIZE = 200;
  const [renderLimit, setRenderLimit] = useState(PAGE_SIZE);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((c) =>
      [c.name, c.business_name, c.email, c.phone, c.phone_alt, c.billing_address?.city, c.group, ...(c.additional_contacts || []).flatMap((a) => [a.name, a.email])]
        .some((v) => (v || "").toLowerCase().includes(q))
    );
  }, [items, search]);

  // Reset the render window whenever the filter changes so the user sees the
  // top of the (freshly narrowed) result set — otherwise they'd be scrolled
  // past their new matches.
  useEffect(() => { setRenderLimit(PAGE_SIZE); }, [search]);

  const rendered = useMemo(() => visible.slice(0, renderLimit), [visible, renderLimit]);
  const sel = useBulkSelection(rendered);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [keeperId, setKeeperId] = useState(null);
  const [merging, setMerging] = useState(false);

  const selectedCustomers = useMemo(
    () => rendered.filter((c) => sel.selectedIds.includes(c.id)),
    [rendered, sel.selectedIds]
  );

  const openMerge = () => {
    if (selectedCustomers.length !== 2) {
      toast.error("Select exactly 2 customers to merge.");
      return;
    }
    setKeeperId(selectedCustomers[0].id);
    setMergeOpen(true);
  };

  const doMerge = async () => {
    if (!keeperId || selectedCustomers.length !== 2) return;
    const loser = selectedCustomers.find((c) => c.id !== keeperId);
    if (!loser) return;
    setMerging(true);
    try {
      const { data } = await api.post("/customers/merge", { keeper_id: keeperId, loser_id: loser.id });
      const moved = data?.moved || {};
      const total = Object.values(moved).reduce((a, b) => a + Number(b || 0), 0);
      toast.success(`Merged — ${total} record${total === 1 ? "" : "s"} moved`);
      setMergeOpen(false);
      sel.clear();
      onReload();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not merge");
    } finally {
      setMerging(false);
    }
  };

  const nameOf = (c) => (c.name || `${c.first_name || ""} ${c.last_name || ""}`.trim() || c.email || c.phone || c.id?.slice(0, 8));

  return (
    <>
      {sel.count === 2 && (
        <div className="mb-3 flex items-center gap-3 rounded-xl border border-firefox-blue/30 bg-firefox-blue/[0.05] px-4 py-3">
          <GitMerge size={16} className="text-firefox-blue" />
          <span className="text-sm font-bold text-firefox-deep">
            2 customers selected — merge into one?
          </span>
          <button
            onClick={openMerge}
            className="ml-auto px-4 py-1.5 rounded-md bg-firefox-blue text-white font-bold text-xs uppercase tracking-widest hover:bg-firefox-deep transition-colors"
            data-testid="customers-merge-btn"
          >
            Merge these 2
          </button>
        </div>
      )}
      <BulkDeleteBar
        count={sel.count}
        onClear={sel.clear}
        selectedIds={sel.selectedIds}
        resourcePath="/customers"
        noun="customer"
        nounPlural="customers"
        testIdPrefix="customers-bulk"
        onDeleted={() => { sel.clear(); onReload(); }}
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
                  data-testid="customers-select-all"
                  aria-label="Select all customers"
                />
              </th>
              <th className="p-4 font-semibold">Customer</th>
              <th className="p-4 font-semibold">Type</th>
              <th className="p-4 font-semibold">Contact</th>
              <th className="p-4 font-semibold">Billing city</th>
              <th className="p-4 font-semibold">Service locations</th>
              <th className="p-4 font-semibold w-28"></th>
            </tr>
          </thead>
          <tbody>
            {rendered.length === 0 ? (
              <tr><td colSpan={7} className="p-10 text-center text-firefox-deep/55">{items.length === 0 ? "No customers yet. Click \u201cNew customer\u201d to add one, or import a CSV." : "No customers match your search."}</td></tr>
            ) : rendered.map((c) => {
              const kind = c.kind || "residential";
              const isCom = kind === "commercial" || kind === "fleet";
              const checked = sel.isSelected(c.id);
              return (
                <tr key={c.id} className={`border-t border-firefox-deep/10 ${checked ? "bg-firefox-orange/[0.04]" : ""}`} data-testid={`customer-row-${c.id}`}>
                  <td className="p-4">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => sel.toggle(c.id)}
                      className="accent-firefox-orange cursor-pointer"
                      data-testid={`customers-select-${c.id}`}
                      aria-label={`Select ${c.name}`}
                    />
                  </td>
                  <td className="p-4">
                    {isCom && c.business_name ? (
                      <>
                        <Link to={`/dashboard/customers/${c.id}`} data-testid={`customer-name-${c.id}`} className="font-semibold text-firefox-deep inline-flex items-center gap-1.5 hover:underline decoration-firefox-orange/60">
                          <Building2 size={13} className="text-firefox-blue shrink-0" /> {c.business_name}
                        </Link>
                        <div className="text-xs text-firefox-deep/65 mt-0.5">{c.name}{c.email && <> · <span className="text-firefox-deep/55">{c.email}</span></>}</div>
                      </>
                    ) : (
                      <>
                        <Link to={`/dashboard/customers/${c.id}`} data-testid={`customer-name-${c.id}`} className="font-semibold text-firefox-deep hover:underline decoration-firefox-orange/60">{c.name}</Link>
                        {c.email && <div className="text-xs text-firefox-deep/55">{c.email}</div>}
                      </>
                    )}
                  </td>
                  <td className="p-4">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide inline-flex items-center gap-1 ${isCom ? "bg-firefox-blue/15 text-firefox-blue" : "bg-firefox-orange/15 text-firefox-orange"}`}>
                      {isCom ? <><Building2 size={11} /> Commercial</> : <><Home size={11} /> Residential</>}
                    </span>
                  </td>
                  <td className="p-4 text-firefox-deep/75">{c.phone || c.phone_alt || "—"}</td>
                  <td className="p-4 text-firefox-deep/75">{c.billing_address?.city || (c.address || "").split(",")[1]?.trim() || "—"}</td>
                  <td className="p-4 text-firefox-deep/75">
                    {(() => {
                      const cnt = c.service_addresses_count ?? c.service_addresses?.length ?? 0;
                      return cnt > 0
                        ? `${cnt} location${cnt === 1 ? "" : "s"}`
                        : <span className="text-firefox-deep/45">Same as billing</span>;
                    })()}
                  </td>
                  <td className="p-4 flex gap-2">
                    <button data-testid={DASH.editBtn(c.id)} onClick={() => onEdit(c)} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                    <button data-testid={DASH.deleteBtn(c.id)} onClick={() => onRemoveOne(c.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {visible.length > renderLimit && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-firefox-deep/10 bg-white/60 px-4 py-3" data-testid="customers-load-more-bar">
          <span className="text-sm text-firefox-deep/65">
            Showing <strong>{rendered.length}</strong> of <strong>{visible.length}</strong> customers.
            {!search && <span className="ml-1">Use search to find any customer.</span>}
          </span>
          <button
            type="button"
            onClick={() => setRenderLimit((n) => n + PAGE_SIZE)}
            className="px-4 py-2 rounded-md bg-firefox-orange text-white font-bold text-xs uppercase tracking-widest hover:bg-firefox-orange/85"
            data-testid="customers-load-more-btn"
          >
            Load {Math.min(PAGE_SIZE, visible.length - renderLimit)} more
          </button>
        </div>
      )}

      {/* Merge Customers dialog — user picks which record is the "keeper";
          the other is hard-deleted after all dependent records are reassigned. */}
      <Dialog open={mergeOpen} onOpenChange={setMergeOpen}>
        <DialogContent className="max-w-lg" data-testid="customers-merge-dialog">
          <DialogHeader>
            <DialogTitle className="font-display font-extrabold text-firefox-deep flex items-center gap-2">
              <GitMerge size={18} /> Merge customers
            </DialogTitle>
            <DialogDescription>
              Pick the customer to <strong>keep</strong>. All jobs, estimates, invoices,
              leads, forms and view history from the other one will be moved to the keeper,
              and blank fields on the keeper will be filled in from the other. The other
              customer will then be permanently deleted.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-3 space-y-2">
            {selectedCustomers.map((c) => (
              <label
                key={c.id}
                className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer ${keeperId === c.id ? "border-firefox-orange bg-firefox-orange/[0.05]" : "border-firefox-deep/15 hover:border-firefox-deep/30"}`}
                data-testid={`customers-merge-choice-${c.id}`}
              >
                <input
                  type="radio"
                  checked={keeperId === c.id}
                  onChange={() => setKeeperId(c.id)}
                  className="mt-1 accent-firefox-orange w-4 h-4 cursor-pointer"
                />
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-firefox-deep">{nameOf(c)}</div>
                  <div className="text-xs text-firefox-deep/60 mt-0.5 space-x-2">
                    {c.email && <span>📧 {c.email}</span>}
                    {c.phone && <span>📞 {c.phone}</span>}
                    {c.billing_address?.city && <span>📍 {c.billing_address.city}</span>}
                  </div>
                  <div className="text-[10px] uppercase tracking-widest text-firefox-deep/40 mt-1">
                    id · {c.id.slice(0, 8)}
                  </div>
                </div>
                {keeperId === c.id && (
                  <span className="text-[10px] font-bold uppercase tracking-widest text-firefox-orange whitespace-nowrap">Keeper ✓</span>
                )}
              </label>
            ))}
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMergeOpen(false)}
              className="px-4 py-2 rounded-md border border-firefox-deep/20 text-firefox-deep font-bold text-sm hover:bg-firefox-deep/[0.03]"
              data-testid="customers-merge-cancel"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={doMerge}
              disabled={merging || !keeperId}
              className="px-4 py-2 rounded-md bg-firefox-orange text-white font-bold text-sm hover:bg-firefox-orange/85 disabled:opacity-50"
              data-testid="customers-merge-confirm"
            >
              {merging ? <><Loader2 size={14} className="inline animate-spin mr-1" /> Merging…</> : "Merge customers"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
