import { useEffect, useMemo, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import { Plus, Trash2, ExternalLink, Copy, Pencil, Check, X } from "lucide-react";

const slugify = (s) =>
  (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function PartnerRow({ p, onSave, onDelete, baseUrl }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(p.name);
  const [slug, setSlug] = useState(p.slug);
  const [role, setRole] = useState(p.role || "Real Estate Agent");
  const [active, setActive] = useState(!!p.active);
  const [busy, setBusy] = useState(false);

  const cardUrl = `${baseUrl}/partners/${p.slug}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cardUrl);
      toast.success("Link copied");
    } catch {
      toast.error("Copy failed");
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      await onSave(p.id, { slug: slugify(slug || name), name, role, active, notes: p.notes || "" });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <tr className="border-t border-firefox-deep/10" data-testid={`partner-row-${p.id}`}>
        <td className="p-3"><input value={name} onChange={(e) => setName(e.target.value)} className="w-full px-2 py-1.5 rounded border border-firefox-deep/15 text-sm" data-testid={`partner-edit-name-${p.id}`} /></td>
        <td className="p-3"><input value={slug} onChange={(e) => setSlug(slugify(e.target.value))} className="w-full px-2 py-1.5 rounded border border-firefox-deep/15 text-sm font-mono" data-testid={`partner-edit-slug-${p.id}`} /></td>
        <td className="p-3"><input value={role} onChange={(e) => setRole(e.target.value)} className="w-full px-2 py-1.5 rounded border border-firefox-deep/15 text-sm" data-testid={`partner-edit-role-${p.id}`} /></td>
        <td className="p-3 text-center">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="accent-firefox-orange w-4 h-4" data-testid={`partner-edit-active-${p.id}`} />
        </td>
        <td className="p-3 text-right text-sm text-firefox-deep/55">—</td>
        <td className="p-3">
          <div className="flex items-center justify-end gap-1">
            <button onClick={save} disabled={busy} data-testid={`partner-save-${p.id}`} className="p-1.5 rounded hover:bg-emerald-500/10 text-emerald-700"><Check size={16} /></button>
            <button onClick={() => setEditing(false)} data-testid={`partner-cancel-${p.id}`} className="p-1.5 rounded hover:bg-firefox-deep/10"><X size={16} /></button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-t border-firefox-deep/10" data-testid={`partner-row-${p.id}`}>
      <td className="p-3 font-semibold text-firefox-deep">{p.name}</td>
      <td className="p-3 font-mono text-xs text-firefox-deep/65">/{p.slug}</td>
      <td className="p-3 text-sm text-firefox-deep/75">{p.role || "—"}</td>
      <td className="p-3 text-center">
        <span className={`inline-block w-2.5 h-2.5 rounded-full ${p.active ? "bg-emerald-500" : "bg-firefox-deep/30"}`} title={p.active ? "Active" : "Inactive"} />
      </td>
      <td className="p-3 text-right">
        <span className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-xs font-bold bg-firefox-orange/15 text-firefox-orange">{p.lead_count || 0}</span>
      </td>
      <td className="p-3">
        <div className="flex items-center justify-end gap-1">
          <a href={cardUrl} target="_blank" rel="noreferrer" data-testid={`partner-open-${p.id}`} className="p-1.5 rounded hover:bg-firefox-deep/10 text-firefox-deep/70" title="Open rate card"><ExternalLink size={15} /></a>
          <button onClick={copy} data-testid={`partner-copy-${p.id}`} className="p-1.5 rounded hover:bg-firefox-deep/10 text-firefox-deep/70" title="Copy rate-card link"><Copy size={15} /></button>
          <button onClick={() => setEditing(true)} data-testid={`partner-edit-${p.id}`} className="p-1.5 rounded hover:bg-firefox-deep/10 text-firefox-deep/70" title="Edit"><Pencil size={15} /></button>
          <button onClick={() => onDelete(p)} data-testid={`partner-delete-${p.id}`} className="p-1.5 rounded hover:bg-destructive/10 text-destructive" title="Delete"><Trash2 size={15} /></button>
        </div>
      </td>
    </tr>
  );
}

export default function Partners() {
  const [partners, setPartners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newRole, setNewRole] = useState("Real Estate Agent");

  const baseUrl = useMemo(() => {
    if (typeof window === "undefined") return "";
    return window.location.origin;
  }, []);

  const load = async () => {
    try {
      const { data } = await api.get("/partners");
      setPartners(data);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not load partners");
    } finally {
      setLoading(false);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const createPartner = async () => {
    if (!newName.trim()) {
      toast.error("Name is required");
      return;
    }
    setCreating(true);
    try {
      await api.post("/partners", {
        name: newName.trim(),
        slug: slugify(newSlug || newName),
        role: newRole.trim() || "Real Estate Agent",
        active: true,
        notes: "",
      });
      toast.success("Partner added");
      setNewName("");
      setNewSlug("");
      setNewRole("Real Estate Agent");
      load();
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not create");
    } finally {
      setCreating(false);
    }
  };

  const savePartner = async (id, payload) => {
    try {
      await api.put(`/partners/${id}`, payload);
      toast.success("Partner updated");
      load();
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not update");
    }
  };

  const deletePartner = async (p) => {
    if (!window.confirm(`Delete partner "${p.name}"? Their rate card link will stop working.`)) return;
    try {
      await api.delete(`/partners/${p.id}`);
      toast.success("Partner deleted");
      load();
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Could not delete");
    }
  };

  return (
    <div className="p-8 max-w-5xl" data-testid="partners-page">
      <div className="flex items-end justify-between gap-4 mb-2">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-firefox-deep">Referral Partners</h1>
          <p className="text-sm text-firefox-deep/65 mt-1">Generate per-agent rate-card URLs and attribute incoming leads.</p>
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-firefox-deep/10 bg-white p-5">
        <div className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55 mb-3">Add a new partner</div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            value={newName}
            onChange={(e) => { setNewName(e.target.value); if (!newSlug) setNewSlug(slugify(e.target.value)); }}
            placeholder="Full name (e.g., Max Viskovich)"
            className="px-3 py-2 rounded-md border border-firefox-deep/15 text-sm"
            data-testid="partner-new-name"
          />
          <input
            value={newSlug}
            onChange={(e) => setNewSlug(slugify(e.target.value))}
            placeholder="slug (auto)"
            className="px-3 py-2 rounded-md border border-firefox-deep/15 text-sm font-mono"
            data-testid="partner-new-slug"
          />
          <input
            value={newRole}
            onChange={(e) => setNewRole(e.target.value)}
            placeholder="Role (e.g., Real Estate Agent)"
            className="px-3 py-2 rounded-md border border-firefox-deep/15 text-sm"
            data-testid="partner-new-role"
          />
          <button
            onClick={createPartner}
            disabled={creating}
            data-testid="partner-create-btn"
            className="btn-primary px-4 py-2 rounded-md text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            <Plus size={16} /> {creating ? "Adding..." : "Add partner"}
          </button>
        </div>
        {newName && (
          <div className="mt-3 text-xs text-firefox-deep/65">
            Preview link:{" "}
            <span className="font-mono text-firefox-orange">{baseUrl}/partners/{slugify(newSlug || newName) || "—"}</span>
          </div>
        )}
      </div>

      <div className="mt-6 rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-firefox-deep/55">Loading…</div>
        ) : partners.length === 0 ? (
          <div className="p-10 text-center text-firefox-deep/55">
            No partners yet. Add your first referral partner above to generate their rate card.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-firefox-deep/5 text-firefox-deep/65 text-xs uppercase tracking-widest">
              <tr>
                <th className="p-3 text-left">Name</th>
                <th className="p-3 text-left">Slug</th>
                <th className="p-3 text-left">Role</th>
                <th className="p-3 text-center w-16">Active</th>
                <th className="p-3 text-right w-20">Leads</th>
                <th className="p-3 text-right w-44">Actions</th>
              </tr>
            </thead>
            <tbody>
              {partners.map((p) => (
                <PartnerRow key={p.id} p={p} onSave={savePartner} onDelete={deletePartner} baseUrl={baseUrl} />
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="mt-6 text-xs text-firefox-deep/55 leading-relaxed">
        <strong>How attribution works:</strong> share <span className="font-mono">{baseUrl}/partners/&#123;slug&#125;</span> with the agent.
        When their client visits and clicks &ldquo;Get a quote&rdquo;, the URL becomes <span className="font-mono">/quote?ref=&#123;slug&#125;</span> and the resulting lead is tagged with the partner — visible on the Leads page and counted here.
      </div>
    </div>
  );
}
