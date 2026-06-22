import { useEffect, useMemo, useState } from "react";
import { api, formatApiError } from "@/lib/api";
import { Plus, Trash2, Pencil, Search, Package, Wrench, RefreshCw } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { toast } from "sonner";
import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";

const EMPTY = { name: "", description: "", type: "service", price: 0, tax_percent: 13, discount_percent: 0, cost: 0, vendor: "", customer_group: "", active: true };

export default function Items() {
  const [items, setItems] = useState([]);  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);

  const load = () => api.get("/items").then((r) => setItems(r.data));
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    let out = items;
    if (typeFilter) out = out.filter((i) => i.type === typeFilter);
    if (q) {
      const s = q.toLowerCase();
      out = out.filter((i) => (i.name + " " + (i.description || "")).toLowerCase().includes(s));
    }
    return out;
  }, [items, q, typeFilter]);

  const upd = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.type === "number" ? e.target.value : (e.target.type === "checkbox" ? e.target.checked : e.target.value) }));

  const startCreate = () => { setEditing(null); setForm(EMPTY); setOpen(true); };
  const startEdit = (it) => { setEditing(it); setForm({ ...EMPTY, ...it }); setOpen(true); };

  const save = async (e) => {
    e.preventDefault();
    const payload = {
      ...form,
      price: parseFloat(form.price) || 0,
      tax_percent: parseFloat(form.tax_percent) || 0,
      discount_percent: parseFloat(form.discount_percent) || 0,
      cost: parseFloat(form.cost) || 0,
    };
    try {
      if (editing) await api.put(`/items/${editing.id}`, payload);
      else await api.post("/items", payload);
      toast.success(editing ? "Item updated" : "Item created");
      setOpen(false); load();
    } catch (err) { toast.error(formatApiError(err.response?.data?.detail) || "Save failed"); }
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this item?")) return;
    await api.delete(`/items/${id}`); toast.success("Deleted"); load();
  };
  const sel = useBulkSelection(filtered);

  const [syncing, setSyncing] = useState(false);
  const syncFromPricing = async () => {
    if (!window.confirm("Sync items from your Pricing config?\n\nThis adds (or updates) one item per online-quote service. Items you've created manually are not touched.")) return;
    setSyncing(true);
    try {
      const { data } = await api.post("/items/sync-from-pricing");
      toast.success(`Synced ${data.total_services} service(s) — ${data.added} added, ${data.updated} updated`);
      load();
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail) || "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <span className="label-eyebrow text-firefox-orange">Catalog</span>
          <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-1">Items</h1>
          <p className="text-firefox-deep/65 mt-1 text-sm">Listing all items. Used to build estimates and invoices.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            data-testid="sync-from-pricing-btn"
            onClick={syncFromPricing}
            disabled={syncing}
            title="Pull the services used on your online quote wizard into your Items catalog so you can pick them in Estimates."
            className="px-3.5 py-2.5 rounded-md text-sm font-bold inline-flex items-center gap-2 border border-firefox-deep/15 bg-white text-firefox-deep hover:bg-firefox-deep/5 disabled:opacity-60"
          >
            <RefreshCw size={15} className={syncing ? "animate-spin" : ""} />
            {syncing ? "Syncing…" : "Sync from pricing"}
          </button>
          <button data-testid="new-item-btn" onClick={startCreate} className="btn-primary px-4 py-2.5 rounded-md text-sm font-bold inline-flex items-center gap-2">
            <Plus size={16} /> New Item
          </button>
        </div>
      </div>

      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[240px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-firefox-deep/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="w-full pl-9 pr-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white" />
        </div>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white font-semibold">
          <option value="">All types</option>
          <option value="service">Services</option>
          <option value="product">Products</option>
        </select>
      </div>

      <BulkDeleteBar
        count={sel.count}
        onClear={sel.clear}
        selectedIds={sel.selectedIds}
        resourcePath="/items"
        noun="item"
        nounPlural="items"
        testIdPrefix="items-bulk"
        onDeleted={() => { sel.clear(); load(); }}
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
                  data-testid="items-select-all"
                  aria-label="Select all items"
                />
              </th>
              <th className="p-4 font-semibold">Name</th>
              <th className="p-4 font-semibold">Type</th>
              <th className="p-4 font-semibold text-right">Price</th>
              <th className="p-4 font-semibold text-right">Tax</th>
              <th className="p-4 font-semibold text-right">Cost</th>
              <th className="p-4 font-semibold">Vendor</th>
              <th className="p-4 font-semibold w-28"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={8} className="p-10 text-center text-firefox-deep/55">No items match your search.</td></tr>
            ) : filtered.map((i) => {
              const checked = sel.isSelected(i.id);
              return (
              <tr key={i.id} className={`border-t border-firefox-deep/10 ${checked ? "bg-firefox-orange/[0.04]" : ""}`} data-testid={`item-row-${i.id}`}>
                <td className="p-4">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => sel.toggle(i.id)}
                    className="accent-firefox-orange cursor-pointer"
                    data-testid={`items-select-${i.id}`}
                    aria-label={`Select item ${i.name}`}
                  />
                </td>
                <td className="p-4">
                  <div className="font-semibold text-firefox-deep flex items-center gap-2">
                    {i.name}
                    {i.source_service_key && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-firefox-blue/10 text-firefox-blue border border-firefox-blue/20"
                        title={`Synced from online-quote service: ${i.source_service_key}`}
                        data-testid={`item-source-${i.id}`}
                      >
                        <RefreshCw size={9} /> From Quote
                      </span>
                    )}
                  </div>
                  {i.description && <div className="text-xs text-firefox-deep/55 mt-0.5 max-w-md">{i.description}</div>}
                </td>
                <td className="p-4">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide inline-flex items-center gap-1 ${i.type === "product" ? "bg-firefox-blue/15 text-firefox-blue" : "bg-firefox-orange/15 text-firefox-orange"}`}>
                    {i.type === "product" ? <><Package size={11} /> Product</> : <><Wrench size={11} /> Service</>}
                  </span>
                </td>
                <td className="p-4 text-right font-semibold">${Number(i.price || 0).toFixed(2)}</td>
                <td className="p-4 text-right text-firefox-deep/75">{Number(i.tax_percent || 0).toFixed(0)}%</td>
                <td className="p-4 text-right text-firefox-deep/75">${Number(i.cost || 0).toFixed(2)}</td>
                <td className="p-4 text-firefox-deep/75 text-xs">{i.vendor || "—"}</td>
                <td className="p-4 flex gap-2">
                  <button data-testid={`item-edit-${i.id}`} onClick={() => startEdit(i)} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                  <button data-testid={`item-delete-${i.id}`} onClick={() => remove(i.id)} className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit item" : "New item"}</DialogTitle>
            <DialogDescription>{editing ? "Update the catalog details for this item." : "Add a new service or product to the catalog."}</DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-3">
            <input required placeholder="Item name" value={form.name} onChange={upd("name")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" data-testid="item-name-input" />
            <textarea rows={2} placeholder="Description" value={form.description} onChange={upd("description")} className="w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Type
                <select value={form.type} onChange={upd("type")} className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white font-semibold normal-case tracking-normal text-firefox-deep" data-testid="item-type">
                  <option value="service">Service</option>
                  <option value="product">Product</option>
                </select>
              </label>
              <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Vendor
                <input value={form.vendor} onChange={upd("vendor")} className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 normal-case tracking-normal text-firefox-deep" />
              </label>
              <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Price
                <input type="number" step="0.01" value={form.price} onChange={upd("price")} className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 normal-case tracking-normal text-firefox-deep" data-testid="item-price" />
              </label>
              <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Tax %
                <input type="number" step="0.01" value={form.tax_percent} onChange={upd("tax_percent")} className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 normal-case tracking-normal text-firefox-deep" />
              </label>
              <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Discount %
                <input type="number" step="0.01" value={form.discount_percent} onChange={upd("discount_percent")} className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 normal-case tracking-normal text-firefox-deep" />
              </label>
              <label className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Cost
                <input type="number" step="0.01" value={form.cost} onChange={upd("cost")} className="mt-1 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 normal-case tracking-normal text-firefox-deep" />
              </label>
            </div>
            <button data-testid="item-save-btn" className="btn-primary w-full py-2.5 rounded-md font-bold">Save</button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
