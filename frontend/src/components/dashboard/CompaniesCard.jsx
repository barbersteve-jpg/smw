import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTenant } from "@/context/TenantContext";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Building2, Plus, Loader2, Save, X, Hash } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const EMPTY_TENANT = {
  slug: "",
  name: "",
  business_name: "",
  tagline: "",
  brand_color: "#FF6611",
  logo_url: "",
  phone: "",
  phone_e164: "",
  email: "",
  address_l1: "",
  address_l2: "",
  website: "",
  serving_since: "",
  hst_number: "",
  currency: "CAD",
  starting_numbers: { estimate: "", work_order: "", invoice: "" },
};

export default function CompaniesCard() {
  const { tenants, activeTenant, switchTenant, reload } = useTenant();
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newCo, setNewCo] = useState(EMPTY_TENANT);
  const [searchParams, setSearchParams] = useSearchParams();
  const [numberState, setNumberState] = useState({ current_max: {}, starting_numbers: {} });

  // Open add-company modal when sidebar clicks "+ Add new company"
  useEffect(() => {
    if (searchParams.get("add_company")) {
      setAddOpen(true);
      const p = Object.fromEntries(searchParams.entries());
      delete p.add_company;
      setSearchParams(p, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (activeTenant) {
      setEditing({
        ...activeTenant,
        starting_numbers: {
          estimate: activeTenant.starting_numbers?.estimate ?? "",
          work_order: activeTenant.starting_numbers?.work_order ?? "",
          invoice: activeTenant.starting_numbers?.invoice ?? "",
        },
      });
      // Pull current highest issued numbers for help text + client-side warning
      api.get(`/tenants/${activeTenant.id}/number-state`)
        .then((r) => setNumberState(r.data || { current_max: {}, starting_numbers: {} }))
        .catch(() => setNumberState({ current_max: {}, starting_numbers: {} }));
    }
  }, [activeTenant?.id]);

  const set = (k, v) => setEditing((s) => ({ ...s, [k]: v }));
  const setStart = (k, v) =>
    setEditing((s) => ({
      ...s,
      starting_numbers: { ...(s.starting_numbers || {}), [k]: v.replace(/[^0-9]/g, "") },
    }));

  const saveActive = async () => {
    if (!editing) return;
    // Build starting_numbers payload — only send fields the admin actually typed
    const sn = {};
    for (const k of ["estimate", "work_order", "invoice"]) {
      const v = editing.starting_numbers?.[k];
      if (v !== "" && v !== null && v !== undefined) sn[k] = Number(v);
    }
    setSaving(true);
    try {
      const { logo_url, starting_numbers: _sn, ...rest } = editing;
      await api.put(`/tenants/${editing.id}`, {
        ...rest,
        logo_url,
        starting_numbers: sn,
      });
      toast.success(`Saved ${editing.name}`);
      await reload();
      // Refresh max state so help text stays accurate
      const r = await api.get(`/tenants/${editing.id}/number-state`);
      setNumberState(r.data || { current_max: {}, starting_numbers: {} });
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const createCompany = async () => {
    if (!newCo.slug.trim() || !newCo.name.trim()) {
      toast.error("Slug and name are required");
      return;
    }
    setSaving(true);
    try {
      const sn = {};
      for (const k of ["estimate", "work_order", "invoice"]) {
        const v = newCo.starting_numbers?.[k];
        if (v !== "" && v !== null && v !== undefined) sn[k] = Number(v);
      }
      const { data } = await api.post("/tenants", {
        ...newCo,
        slug: newCo.slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-"),
        business_name: newCo.business_name || newCo.name,
        starting_numbers: sn,
      });
      toast.success(`Created ${data.name}`);
      setAddOpen(false);
      setNewCo(EMPTY_TENANT);
      await reload();
      switchTenant(data.id);
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not create");
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <section className="rounded-xl border border-firefox-deep/10 bg-white p-6 mt-6">
        <h3 className="font-display font-bold text-lg text-firefox-deep">Companies</h3>
        <p className="text-sm text-firefox-deep/65 mt-1">Loading…</p>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-firefox-deep/10 bg-white p-6 mt-6" data-testid="companies-card">
      <div className="flex items-start justify-between gap-3 mb-1">
        <div>
          <h3 className="font-display font-bold text-lg text-firefox-deep">Companies</h3>
          <p className="text-sm text-firefox-deep/65 mt-0.5">
            You can run multiple businesses from this dashboard. Each company has its own branding, customers, and invoices.
            Edit the active company below, or add a new one.
          </p>
        </div>
        <button
          onClick={() => setAddOpen(true)}
          data-testid="add-company-btn"
          className="btn-secondary px-3 py-2 rounded-md text-sm font-bold inline-flex items-center gap-2 shrink-0"
        >
          <Plus size={14} /> Add company
        </button>
      </div>

      {/* Tenant tabs */}
      <div className="mt-4 flex flex-wrap gap-2">
        {tenants.map((t) => {
          const isActive = t.id === activeTenant?.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { if (!isActive) switchTenant(t.id); }}
              data-testid={`company-tab-${t.id}`}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition ${isActive ? "bg-firefox-orange text-white" : "bg-firefox-deep/[0.05] text-firefox-deep/65 hover:bg-firefox-deep/[0.08]"}`}
            >
              {t.logo_url ? <img src={t.logo_url} alt="" className="w-4 h-4 rounded object-cover" /> : <Building2 size={12} />}
              {t.name}
            </button>
          );
        })}
      </div>

      {/* Edit form */}
      <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <TenantField label="Company name *" value={editing.name} onChange={(v) => set("name", v)} testId="t-name" />
        <TenantField label="Legal business name" value={editing.business_name} onChange={(v) => set("business_name", v)} testId="t-business-name" />
        <TenantField label="Tagline" value={editing.tagline} onChange={(v) => set("tagline", v)} testId="t-tagline" />
        <TenantField label="Logo URL" value={editing.logo_url} onChange={(v) => set("logo_url", v)} testId="t-logo" />
        <TenantField label="Phone" value={editing.phone} onChange={(v) => set("phone", v)} testId="t-phone" />
        <TenantField label="Phone (E.164)" value={editing.phone_e164} onChange={(v) => set("phone_e164", v)} placeholder="+17054316653" testId="t-phone-e164" />
        <TenantField label="Email (from address)" value={editing.email} onChange={(v) => set("email", v)} testId="t-email" />
        <TenantField label="Website" value={editing.website} onChange={(v) => set("website", v)} testId="t-website" />
        <TenantField label="Address line 1" value={editing.address_l1} onChange={(v) => set("address_l1", v)} testId="t-addr1" />
        <TenantField label="Address line 2" value={editing.address_l2} onChange={(v) => set("address_l2", v)} testId="t-addr2" />
        <TenantField label="Serving since" value={editing.serving_since} onChange={(v) => set("serving_since", v)} placeholder="2012" testId="t-since" />
        <TenantField label="GST/HST Number" value={editing.hst_number} onChange={(v) => set("hst_number", v)} testId="t-hst" />
        <TenantField label="Brand color" value={editing.brand_color} onChange={(v) => set("brand_color", v)} placeholder="#FF6611" testId="t-color" />
        <TenantField label="Currency" value={editing.currency} onChange={(v) => set("currency", v.toUpperCase())} testId="t-currency" />
      </div>

      {/* Document numbering — per-company starting floors for EST / WO / INV */}
      <div className="mt-7 rounded-lg border border-firefox-deep/10 bg-firefox-deep/[0.02] p-4" data-testid="numbering-card">        <div className="flex items-center gap-2 mb-1">
          <Hash size={14} className="text-firefox-orange" />
          <h4 className="font-display font-bold text-sm text-firefox-deep">Document numbering</h4>
        </div>
        <p className="text-xs text-firefox-deep/60 mb-3">
          Set the starting number for new estimates, work orders and invoices for this company.
          Numbers increment by 1 after that. New values must be higher than the highest number already issued.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <StartingNumberField
            label="Starting estimate #"
            prefix="EST-"
            value={editing.starting_numbers?.estimate ?? ""}
            currentMax={numberState.current_max?.estimate || 0}
            onChange={(v) => setStart("estimate", v)}
            testId="t-start-estimate"
          />
          <StartingNumberField
            label="Starting work order #"
            prefix="WO-"
            value={editing.starting_numbers?.work_order ?? ""}
            currentMax={numberState.current_max?.work_order || 0}
            onChange={(v) => setStart("work_order", v)}
            testId="t-start-work-order"
          />
          <StartingNumberField
            label="Starting invoice #"
            prefix={`${(editing.id || "").toUpperCase()}-YYYY-`}
            value={editing.starting_numbers?.invoice ?? ""}
            currentMax={numberState.current_max?.invoice || 0}
            onChange={(v) => setStart("invoice", v)}
            testId="t-start-invoice"
          />
        </div>
      </div>

      {/* Field operations — per-company workflow gates */}
      <div className="mt-5 rounded-lg border border-firefox-deep/10 bg-firefox-deep/[0.02] p-4" data-testid="ops-rules-card">
        <h4 className="font-display font-bold text-sm text-firefox-deep mb-1">Field operations</h4>
        <p className="text-xs text-firefox-deep/60 mb-3">
          Workflow rules that affect what techs must do in the field before they can close a job.
        </p>
        <label className="flex items-start gap-3 cursor-pointer" data-testid="t-require-photos-label">
          <input
            type="checkbox"
            checked={!!editing.require_completion_photos}
            onChange={(e) => set("require_completion_photos", e.target.checked)}
            className="mt-1 accent-firefox-orange w-4 h-4 cursor-pointer"
            data-testid="t-require-photos"
          />
          <span className="flex-1">
            <span className="block font-display font-bold text-firefox-deep text-sm">Require before & after photos to complete jobs</span>
            <span className="block text-xs text-firefox-deep/55 mt-0.5">
              Techs won&apos;t be able to tap &quot;Complete job&quot; in the field app until they&apos;ve uploaded at least one &quot;before&quot; and one &quot;after&quot; photo to the work order.
            </span>
          </span>
        </label>
      </div>

      <div className="mt-5 flex items-center gap-3">
        <button
          onClick={saveActive}
          disabled={saving}
          data-testid="save-tenant-btn"
          className="btn-primary px-5 py-2.5 rounded-md font-bold text-sm inline-flex items-center gap-2"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          Save {editing.name}
        </button>
        <span className="text-xs text-firefox-deep/55">Changes affect this company&apos;s invoices, estimates and email signatures.</span>
      </div>

      {/* Add new company modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-2xl" data-testid="add-company-dialog">
          <DialogHeader>
            <DialogTitle>Add a new company</DialogTitle>
            <DialogDescription>
              Each company has its own branding, customers and invoices. You&apos;ll be switched to it after creation.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TenantField label="Slug * (URL-safe id)" value={newCo.slug} onChange={(v) => setNewCo((s) => ({ ...s, slug: v }))} placeholder="acme-lawn" testId="new-slug" />
            <TenantField label="Company name *" value={newCo.name} onChange={(v) => setNewCo((s) => ({ ...s, name: v }))} placeholder="Acme Lawn Care" testId="new-name" />
            <TenantField label="Tagline" value={newCo.tagline} onChange={(v) => setNewCo((s) => ({ ...s, tagline: v }))} testId="new-tagline" />
            <TenantField label="Logo URL" value={newCo.logo_url} onChange={(v) => setNewCo((s) => ({ ...s, logo_url: v }))} testId="new-logo" />
            <TenantField label="Phone" value={newCo.phone} onChange={(v) => setNewCo((s) => ({ ...s, phone: v }))} testId="new-phone" />
            <TenantField label="Email" value={newCo.email} onChange={(v) => setNewCo((s) => ({ ...s, email: v }))} testId="new-email" />
            <TenantField label="Address line 1" value={newCo.address_l1} onChange={(v) => setNewCo((s) => ({ ...s, address_l1: v }))} testId="new-addr1" />
            <TenantField label="Brand color" value={newCo.brand_color} onChange={(v) => setNewCo((s) => ({ ...s, brand_color: v }))} testId="new-color" />
          </div>

          {/* Starting numbers — optional. Defaults: EST-2470, WO-1000, INV-0001 */}
          <div className="mt-4 rounded-lg border border-firefox-deep/10 bg-firefox-deep/[0.02] p-3">
            <div className="flex items-center gap-2 mb-1">
              <Hash size={13} className="text-firefox-orange" />
              <h5 className="font-display font-bold text-xs text-firefox-deep">Starting numbers (optional)</h5>
            </div>
            <p className="text-[11px] text-firefox-deep/55 mb-2">
              Leave blank to start at the defaults (EST-2470, WO-1000, invoice 0001). Each company has independent counters.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <StartingNumberField
                label="Estimate"
                prefix="EST-"
                value={newCo.starting_numbers?.estimate ?? ""}
                currentMax={0}
                onChange={(v) => setNewCo((s) => ({ ...s, starting_numbers: { ...(s.starting_numbers || {}), estimate: v.replace(/[^0-9]/g, "") } }))}
                testId="new-start-estimate"
                compact
              />
              <StartingNumberField
                label="Work order"
                prefix="WO-"
                value={newCo.starting_numbers?.work_order ?? ""}
                currentMax={0}
                onChange={(v) => setNewCo((s) => ({ ...s, starting_numbers: { ...(s.starting_numbers || {}), work_order: v.replace(/[^0-9]/g, "") } }))}
                testId="new-start-work-order"
                compact
              />
              <StartingNumberField
                label="Invoice"
                prefix={`${(newCo.slug || "TENANT").toUpperCase()}-YYYY-`}
                value={newCo.starting_numbers?.invoice ?? ""}
                currentMax={0}
                onChange={(v) => setNewCo((s) => ({ ...s, starting_numbers: { ...(s.starting_numbers || {}), invoice: v.replace(/[^0-9]/g, "") } }))}
                testId="new-start-invoice"
                compact
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => setAddOpen(false)} className="px-4 py-2 rounded-md font-bold text-sm bg-firefox-deep/[0.05] text-firefox-deep/75">Cancel</button>
            <button
              onClick={createCompany}
              disabled={saving}
              data-testid="create-tenant-btn"
              className="btn-primary px-5 py-2 rounded-md font-bold text-sm inline-flex items-center gap-2"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Create company
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function TenantField({ label, value, onChange, placeholder, testId }) {
  return (
    <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">
      {label}
      <input
        data-testid={testId}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder || ""}
        className="block mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 text-firefox-deep font-mono normal-case tracking-normal"
      />
    </label>
  );
}

function StartingNumberField({ label, prefix, value, currentMax, onChange, testId, compact }) {
  const n = Number(value);
  const hasValue = value !== "" && value !== null && value !== undefined && !Number.isNaN(n);
  const tooLow = hasValue && currentMax > 0 && n <= currentMax;
  return (
    <label className={`text-xs font-bold uppercase tracking-widest text-firefox-deep/55 block`}>
      {label}
      <div className={`mt-1 flex items-stretch rounded-md border ${tooLow ? "border-red-400" : "border-firefox-deep/15"} overflow-hidden bg-white`}>
        <span className="px-2.5 flex items-center text-[11px] font-mono text-firefox-deep/55 bg-firefox-deep/[0.04] border-r border-firefox-deep/10">{prefix}</span>
        <input
          data-testid={testId}
          inputMode="numeric"
          pattern="[0-9]*"
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={currentMax > 0 ? `> ${currentMax}` : "—"}
          className={`flex-1 px-2.5 ${compact ? "py-1.5" : "py-2.5"} text-firefox-deep font-mono normal-case tracking-normal outline-none`}
        />
      </div>
      {tooLow ? (
        <span className="block mt-1 text-[10px] font-bold tracking-normal normal-case text-red-600">
          Must be higher than the current highest ({currentMax})
        </span>
      ) : currentMax > 0 ? (
        <span className="block mt-1 text-[10px] font-medium tracking-normal normal-case text-firefox-deep/45">
          Current highest issued: {prefix}{currentMax}
        </span>
      ) : null}
    </label>
  );
}
