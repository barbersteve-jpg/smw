import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { Plus, Trash2, Pencil, FileDown, Send, ArrowLeft, ExternalLink, MapPin, KeyRound, Repeat, ClipboardCheck } from "lucide-react";
import { toast } from "sonner";import { useBulkSelection } from "@/hooks/useBulkSelection";
import BulkDeleteBar from "@/components/dashboard/BulkDeleteBar";
import ViewActivity from "@/components/ViewActivity";

const EMPTY_LI = { item_id: "", name: "", description: "", type: "service", qty: 1, price: 0, discount_amount: 0, tax_percent: 13 };

const STATUS_BADGE = {
  draft: "bg-firefox-deep/10 text-firefox-deep/65",
  sent: "bg-firefox-blue/15 text-firefox-blue",
  approved: "bg-emerald-500/15 text-emerald-700",
  declined: "bg-destructive/15 text-destructive",
  converted: "bg-firefox-orange/15 text-firefox-orange",
};

function todayIso() { return new Date().toISOString().slice(0, 10); }
function addDays(iso, days) { const d = new Date(iso); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); }

export function EstimatesList() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const nav = useNavigate();
  useEffect(() => { api.get("/estimates").then((r) => setItems(r.data)).finally(() => setLoading(false)); }, []);

  const remove = async (id) => {
    if (!window.confirm("Delete this estimate?")) return;
    await api.delete(`/estimates/${id}`); toast.success("Deleted");
    setItems((s) => s.filter((x) => x.id !== id));
  };
  const reload = () => api.get("/estimates").then((r) => setItems(r.data));

  const approveRow = async (e) => {
    if (!window.confirm(`Approve ${e.estimate_no} and create a work order?`)) return;
    try {
      const { data } = await api.post(`/estimates/${e.id}/approve`);
      toast.success(data.work_order_no ? `Approved — work order ${data.work_order_no} created (not scheduled)` : "Estimate approved");
      reload();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Approve failed");
    }
  };

  const sendRow = async (e) => {
    const wasSent = !!e.sent_at || e.status === "sent";
    if (!window.confirm(`${wasSent ? "Resend" : "Send"} ${e.estimate_no} to the customer?`)) return;
    try {
      await api.post(`/estimates/${e.id}/send`);
      toast.success(wasSent ? "Estimate resent to customer" : "Estimate sent to customer");
      reload();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Send failed — does the customer have an email?");
    }
  };
  const sel = useBulkSelection(items);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <span className="label-eyebrow text-firefox-orange">Sales</span>
          <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-1">Estimates</h1>
        </div>
        <button onClick={() => nav("/dashboard/estimates/new")} data-testid="new-estimate-btn" className="btn-primary px-4 py-2.5 rounded-md text-sm font-bold inline-flex items-center gap-2">
          <Plus size={16} /> New estimate
        </button>
      </div>
      <BulkDeleteBar
        count={sel.count}
        onClear={sel.clear}
        selectedIds={sel.selectedIds}
        resourcePath="/estimates"
        noun="estimate"
        nounPlural="estimates"
        testIdPrefix="estimates-bulk"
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
                  data-testid="estimates-select-all"
                  aria-label="Select all estimates"
                />
              </th>
              <th className="p-4">Estimate #</th><th className="p-4">Customer</th><th className="p-4">Job</th><th className="p-4">Date</th><th className="p-4 text-right">Total</th><th className="p-4">Status</th><th className="p-4 w-44 text-right"></th>
            </tr>
          </thead>
          <tbody>
            {loading ? <tr><td colSpan={8} className="p-10 text-center text-firefox-deep/55">Loading…</td></tr> : items.length === 0 ? (
              <tr><td colSpan={8} className="p-10 text-center text-firefox-deep/55">No estimates yet. Click &ldquo;New estimate&rdquo; to start.</td></tr>
            ) : items.map((e) => {
              const checked = sel.isSelected(e.id);
              return (
              <tr key={e.id} className={`border-t border-firefox-deep/10 ${checked ? "bg-firefox-orange/[0.04]" : ""}`} data-testid={`estimate-row-${e.id}`}>
                <td className="p-4">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => sel.toggle(e.id)}
                    className="accent-firefox-orange cursor-pointer"
                    data-testid={`estimates-select-${e.id}`}
                    aria-label={`Select estimate ${e.estimate_no}`}
                  />
                </td>
                <td className="p-4 font-mono text-xs font-bold text-firefox-deep">{e.estimate_no}</td>
                <td className="p-4">
                  <div className="font-semibold text-firefox-deep">{e.customer_name || (e.customer_snapshot?.name) || "—"}</div>
                  <div className="text-xs text-firefox-deep/55">{e.customer_snapshot?.email || ""}</div>
                </td>
                <td className="p-4 text-firefox-deep/75">{e.job_name || "—"}</td>
                <td className="p-4 text-firefox-deep/75">{e.estimate_date || "—"}</td>
                <td className="p-4 text-right font-semibold">${Number(e.grand_total || 0).toFixed(2)}</td>
                <td className="p-4">
                  <div className="flex flex-col gap-1">
                    <span className={`self-start px-2 py-0.5 rounded-full text-xs font-bold uppercase ${STATUS_BADGE[e.status] || STATUS_BADGE.draft}`}>{e.status}</span>
                    <ViewActivity
                      docType="estimate"
                      docId={e.id}
                      viewCount={e.view_count}
                      lastViewedAt={e.last_viewed_at}
                      firstViewedAt={e.first_viewed_at}
                      compact
                    />
                  </div>
                </td>
                <td className="p-4 flex gap-1 justify-end">
                  {e.status !== "converted" && (
                    <button onClick={() => sendRow(e)} title={(e.sent_at || e.status === "sent") ? "Resend to customer" : "Send to customer"} data-testid={`estimate-send-${e.id}`} className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Send size={14} /></button>
                  )}
                  {(e.status === "draft" || e.status === "sent") && (
                    <button onClick={() => approveRow(e)} title="Approve → create work order" data-testid={`estimate-approve-${e.id}`} className="p-2 rounded hover:bg-emerald-500/10 text-emerald-600"><ClipboardCheck size={14} /></button>
                  )}
                  <a href={`${process.env.REACT_APP_BACKEND_URL}/api/estimates/${e.id}/pdf`} target="_blank" rel="noreferrer" title="PDF" data-testid={`estimate-pdf-${e.id}`} className="p-2 rounded hover:bg-firefox-orange/10 text-firefox-orange"><FileDown size={14} /></a>
                  <button onClick={() => nav(`/dashboard/estimates/${e.id}`)} title="Edit" className="p-2 rounded hover:bg-firefox-blue/10 text-firefox-blue"><Pencil size={14} /></button>
                  <button onClick={() => remove(e.id)} title="Delete" className="p-2 rounded hover:bg-destructive/10 text-destructive"><Trash2 size={14} /></button>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LineItemRow({ idx, li, items, onChange, onRemove }) {
  const pickItem = (id) => {
    const it = items.find((x) => x.id === id);
    if (!it) return onChange(idx, { ...li, item_id: "" });
    onChange(idx, {
      ...li,
      item_id: it.id,
      name: it.name,
      description: it.description || "",
      type: it.type,
      price: it.price || 0,
      tax_percent: it.tax_percent ?? 13,
    });
  };
  const qty = parseFloat(li.qty) || 0;
  const price = parseFloat(li.price) || 0;
  const discount = parseFloat(li.discount_amount) || 0;
  const taxPct = parseFloat(li.tax_percent) || 0;
  const lineSub = Math.max(0, qty * price - discount);
  const lineTax = lineSub * taxPct / 100;
  const lineTotal = lineSub + lineTax;
  return (
    <div className="grid grid-cols-12 gap-2 items-start py-2 border-t border-firefox-deep/10" data-testid={`estimate-line-${idx}`}>
      <div className="col-span-12 md:col-span-4">
        <select value={li.item_id} onChange={(e) => pickItem(e.target.value)} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 bg-white text-sm font-semibold" data-testid={`line-item-${idx}-picker`}>
          <option value="">— pick from catalog —</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.name} (${Number(i.price).toFixed(2)})</option>)}
        </select>
        <input value={li.name} onChange={(e) => onChange(idx, { ...li, name: e.target.value })} placeholder="Or type name" className="mt-1 w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm" />
        <input value={li.description} onChange={(e) => onChange(idx, { ...li, description: e.target.value })} placeholder="Description (optional)" className="mt-1 w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-xs text-firefox-deep/75" />
      </div>
      <div className="col-span-2 md:col-span-1">
        <input type="number" step="0.01" value={li.qty} onChange={(e) => onChange(idx, { ...li, qty: e.target.value })} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm text-right" data-testid={`line-qty-${idx}`} />
      </div>
      <div className="col-span-3 md:col-span-2">
        <input type="number" step="0.01" value={li.price} onChange={(e) => onChange(idx, { ...li, price: e.target.value })} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm text-right" data-testid={`line-price-${idx}`} />
      </div>
      <div className="col-span-3 md:col-span-2">
        <input type="number" step="0.01" value={li.discount_amount} onChange={(e) => onChange(idx, { ...li, discount_amount: e.target.value })} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm text-right" />
      </div>
      <div className="col-span-3 md:col-span-1">
        <input type="number" step="0.01" value={li.tax_percent} onChange={(e) => onChange(idx, { ...li, tax_percent: e.target.value })} className="w-full px-2.5 py-2 rounded border border-firefox-deep/15 text-sm text-right" />
      </div>
      <div className="col-span-9 md:col-span-1 text-right pt-2 text-sm font-bold text-firefox-deep">${lineTotal.toFixed(2)}</div>
      <button type="button" onClick={() => onRemove(idx)} className="col-span-3 md:col-span-1 p-2 rounded hover:bg-destructive/10 text-destructive justify-self-end" title="Remove" data-testid={`line-remove-${idx}`}><Trash2 size={14} /></button>
    </div>
  );
}

export function EstimateEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const isNew = !id || id === "new";

  const [customers, setCustomers] = useState([]);
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({
    customer_id: "", customer_name: "", job_name: "",
    service_address_key: "", service_address: null,
    estimate_date: todayIso(), expiry_date: addDays(todayIso(), 28),
    purchase_order: "", status: "draft",
    line_items: [{ ...EMPTY_LI }],
    adjustment: 0, markup_percent: 0, notes: "",
    tiers: null,
    discount_code: "", discount_code_type: "", discount_code_value: 0,
  });
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get("/customers").then((r) => setCustomers(r.data));
    api.get("/items").then((r) => setItems(r.data));
  }, []);

  // The customers list payload is trimmed for performance (no service_addresses,
  // partial billing_address), so fetch the full record whenever a customer is
  // selected — the Job Location dropdown needs the complete address book.
  const [customerDetail, setCustomerDetail] = useState(null);
  // When set (by onCustomer / ?customer_id prefill), default the location to
  // the billing address once the full record arrives.
  const pendingDefaultRef = useRef(null);
  useEffect(() => {
    if (!form.customer_id) { setCustomerDetail(null); return; }
    let alive = true;
    api.get(`/customers/${form.customer_id}`).then((r) => {
      if (!alive) return;
      setCustomerDetail(r.data);
      if (pendingDefaultRef.current === r.data.id) {
        pendingDefaultRef.current = null;
        const b = r.data.billing_address;
        if (b?.street || b?.city) {
          setForm((s) => (s.customer_id === r.data.id ? { ...s, service_address_key: "billing", service_address: b } : s));
        }
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [form.customer_id]);

  const loadEst = useCallback(async () => {
    if (isNew) return;
    const { data } = await api.get(`/estimates/${id}`);
    setSaved(data);
    setForm({
      customer_id: data.customer_id || "",
      customer_name: data.customer_name || "",
      job_name: data.job_name || "",
      service_address_key: data.service_address_key || "",
      service_address: data.service_address || null,
      estimate_date: data.estimate_date || todayIso(),
      expiry_date: data.expiry_date || addDays(todayIso(), 28),
      purchase_order: data.purchase_order || "",
      status: data.status || "draft",
      line_items: (data.line_items || []).map((li) => ({ ...EMPTY_LI, ...li })),
      adjustment: data.adjustment || 0,
      markup_percent: data.markup_percent || 0,
      notes: data.notes || "",
      tiers: data.tiers || null,
      discount_code: data.discount_code || "",
      discount_code_type: data.discount_code_type || "",
      discount_code_value: data.discount_code_value || 0,
    });
  }, [id, isNew]);
  useEffect(() => { loadEst(); }, [loadEst]);

  // Prefill from ?customer_id=X (linked from the customer profile "New estimate" button)
  const [searchParams, setSearchParams] = useSearchParams();
  // Set when arriving from a customer profile: after saving, return there.
  const [returnToProfileId, setReturnToProfileId] = useState(null);
  useEffect(() => {
    if (!isNew) return;
    const cid = searchParams.get("customer_id");
    if (!cid || customers.length === 0 || form.customer_id) return;
    const c = customers.find((x) => x.id === cid);
    if (!c) return;
    setReturnToProfileId(cid);
    pendingDefaultRef.current = cid; // billing default applied once full record loads
    setForm((s) => ({
      ...s,
      customer_id: cid,
      customer_name: c.name || s.customer_name,
    }));
    // Clean the URL so a manual customer switch afterwards doesn't get re-clobbered
    const next = new URLSearchParams(searchParams);
    next.delete("customer_id");
    setSearchParams(next, { replace: true });
  }, [customers, isNew, searchParams, setSearchParams, form.customer_id]);

  const customer = (customerDetail && customerDetail.id === form.customer_id)
    ? customerDetail
    : customers.find((c) => c.id === form.customer_id);
  const locations = useMemo(() => {
    if (!customer) return [];
    const locs = [];
    if (customer.billing_address?.street || customer.billing_address?.city) {
      locs.push({ key: "billing", label: "Billing address", addr: customer.billing_address });
    }
    (customer.service_addresses || []).forEach((sa, i) => locs.push({ key: String(i), label: sa.label || `Service location #${i + 1}`, addr: sa }));
    return locs;
  }, [customer]);
  const selectedLoc = locations.find((l) => l.key === form.service_address_key) || locations[0];

  const totals = useMemo(() => {
    let preTax = 0, tax = 0;
    (form.line_items || []).forEach((li) => {
      const qty = parseFloat(li.qty) || 0;
      const price = parseFloat(li.price) || 0;
      const discount = parseFloat(li.discount_amount) || 0;
      const sub = Math.max(0, qty * price - discount);
      preTax += sub;
      tax += sub * (parseFloat(li.tax_percent) || 0) / 100;
    });
    const markup = preTax * (parseFloat(form.markup_percent) || 0) / 100;
    const subtotalBeforeCode = preTax + markup;
    let codeDiscount = 0;
    const cv = Number(form.discount_code_value) || 0;
    if (form.discount_code && cv > 0) {
      codeDiscount = form.discount_code_type === "percent" ? subtotalBeforeCode * (cv / 100) : cv;
      codeDiscount = Math.max(0, Math.min(codeDiscount, subtotalBeforeCode));
    }
    const subtotal = subtotalBeforeCode - codeDiscount;
    const taxOnDiscounted = subtotalBeforeCode > 0 ? tax * (subtotal / subtotalBeforeCode) : 0;
    const grand = subtotal + taxOnDiscounted + (parseFloat(form.adjustment) || 0);
    return { subtotal, tax: taxOnDiscounted, markup, codeDiscount, grand };
  }, [form]);

  const updLi = (idx, next) => setForm((s) => ({ ...s, line_items: s.line_items.map((li, i) => i === idx ? next : li) }));
  const addLi = () => setForm((s) => ({ ...s, line_items: [...s.line_items, { ...EMPTY_LI }] }));
  const removeLi = (idx) => setForm((s) => ({ ...s, line_items: s.line_items.filter((_, i) => i !== idx) }));

  const onCustomer = (cid) => {
    const c = customers.find((x) => x.id === cid);
    pendingDefaultRef.current = cid || null; // billing default applied once full record loads
    setForm((s) => ({
      ...s,
      customer_id: cid,
      customer_name: c?.name || s.customer_name,
      service_address_key: "",
      service_address: null,
    }));
  };

  const submit = async (e, action = "save") => {
    if (e) e.preventDefault();
    setSaving(true);
    const payload = { ...form };
    payload.adjustment = parseFloat(payload.adjustment) || 0;
    payload.markup_percent = parseFloat(payload.markup_percent) || 0;
    payload.line_items = payload.line_items
      .filter((li) => (li.name || "").trim() || li.item_id)
      .map((li) => ({ ...li, qty: parseFloat(li.qty) || 0, price: parseFloat(li.price) || 0, discount_amount: parseFloat(li.discount_amount) || 0, tax_percent: parseFloat(li.tax_percent) || 0 }));
    // Tiers (Good/Better/Best) — only send if the admin actually enabled them.
    if (Array.isArray(form.tiers) && form.tiers.length > 0) {
      payload.tiers = form.tiers.map((t) => ({
        ...t,
        line_items: (t.line_items || [])
          .filter((li) => (li.name || "").trim() || li.item_id)
          .map((li) => ({ ...li, qty: parseFloat(li.qty) || 0, price: parseFloat(li.price) || 0, discount_amount: parseFloat(li.discount_amount) || 0, tax_percent: parseFloat(li.tax_percent) || 0 })),
      }));
    } else {
      payload.tiers = null;
    }
    try {
      const { data } = isNew ? await api.post("/estimates", payload) : await api.put(`/estimates/${id}`, payload);
      setSaved(data);
      toast.success(isNew ? `Created ${data.estimate_no}` : "Estimate saved");
      if (data.work_order_id) {
        toast.success(`Work order ${data.work_order_no || ""} created — find it under Work Orders (not scheduled).`.replace("  ", " "));
      }
      if (action === "send") {
        await api.post(`/estimates/${data.id}/send`);
        toast.success(`Sent to ${data.customer_snapshot?.email || "customer"}`);
      }
      if (returnToProfileId) nav(`/dashboard/customers/${returnToProfileId}`);
      else nav(`/dashboard/estimates/${data.id}`, { replace: true });
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Save failed");
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="space-y-8">
      <div>
        <button type="button" onClick={() => nav("/dashboard/estimates")} className="text-sm font-semibold text-firefox-deep/65 hover:text-firefox-orange inline-flex items-center gap-1 mb-4"><ArrowLeft size={14} /> Back to estimates</button>
        <div className="flex justify-between items-end flex-wrap gap-3">
          <div>
            <span className="label-eyebrow text-firefox-orange">{saved?.estimate_no || "Draft"}</span>
            <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-1">Submit Standard Estimate</h1>
            <p className="text-firefox-deep/65 text-sm mt-1">Submit your estimate. Include a breakdown of all costs for this job.</p>
            {saved && (
              <div className="mt-2">
                <ViewActivity
                  docType="estimate"
                  docId={saved.id}
                  viewCount={saved.view_count}
                  lastViewedAt={saved.last_viewed_at}
                  firstViewedAt={saved.first_viewed_at}
                />
              </div>
            )}
          </div>
          {saved && (
            <div className="flex gap-2 flex-wrap">
              <a href={`${process.env.REACT_APP_BACKEND_URL}/api/estimates/${saved.id}/pdf`} target="_blank" rel="noreferrer" className="btn-secondary px-4 py-2.5 rounded-md font-bold text-sm inline-flex items-center gap-2"><FileDown size={14} /> Preview PDF</a>
              <button
                type="button"
                data-testid="estimate-send-btn"
                onClick={async () => {
                  const wasSent = !!saved.sent_at || saved.status === "sent";
                  if (!window.confirm(`${wasSent ? "Resend" : "Send"} ${saved.estimate_no} to the customer?`)) return;
                  try {
                    await api.post(`/estimates/${saved.id}/send`);
                    setSaved((s) => ({ ...s, status: s.status === "draft" ? "sent" : s.status, sent_at: new Date().toISOString() }));
                    toast.success(wasSent ? "Estimate resent to customer" : "Estimate sent to customer");
                  } catch (e) {
                    toast.error(formatApiError(e.response?.data?.detail) || "Send failed — does the customer have an email?");
                  }
                }}
                className="btn-secondary px-4 py-2.5 rounded-md font-bold text-sm inline-flex items-center gap-2 text-firefox-blue"
              ><Send size={14} /> {(saved.sent_at || saved.status === "sent") ? "Resend to customer" : "Send to customer"}</button>
              <button
                type="button"
                data-testid="approve-to-workorder-btn"
                onClick={async () => {
                  const isApproved = saved.status === "approved";
                  if (!isApproved && !window.confirm(`Approve ${saved.estimate_no} and create a work order?`)) return;
                  try {
                    const { data } = await api.post(`/estimates/${saved.id}/approve`);
                    setSaved((s) => ({ ...s, status: "approved" }));
                    setForm((f) => ({ ...f, status: "approved" }));
                    toast.success(data.work_order_no ? `Work order ${data.work_order_no} ready — schedule it under Work Orders` : "Estimate approved");
                    nav("/dashboard/jobs");
                  } catch (e) {
                    toast.error(formatApiError(e.response?.data?.detail) || "Approve failed");
                  }
                }}
                className="px-4 py-2.5 rounded-md font-bold text-sm inline-flex items-center gap-2 bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
              ><ClipboardCheck size={14} /> {saved.status === "approved" ? "Work order →" : "Approve → Work order"}</button>
              {(saved.status === "approved" || saved.status === "sent" || saved.status === "draft") && !saved.invoice_id && (
                <button
                  type="button"
                  data-testid="convert-to-invoice-btn"
                  onClick={async () => {
                    if (!window.confirm(`Convert ${saved.estimate_no} into an invoice and send the customer a pay link?`)) return;
                    try {
                      const { data } = await api.post(`/estimates/${saved.id}/convert-to-invoice`);
                      toast.success(`Invoice ${data.invoice.invoice_no} created — pay link sent`);
                      nav("/dashboard/invoices");
                    } catch (e) {
                      toast.error(formatApiError(e.response?.data?.detail) || "Convert failed");
                    }
                  }}
                  className="btn-primary px-4 py-2.5 rounded-md font-bold text-sm inline-flex items-center gap-2"
                ><Repeat size={14} /> Convert to invoice</button>
              )}
              {saved.invoice_id && (
                <button type="button" onClick={() => nav("/dashboard/invoices")} className="btn-secondary px-4 py-2.5 rounded-md font-bold text-sm inline-flex items-center gap-2 text-emerald-700"><Repeat size={14} /> Invoiced — view</button>
              )}
            </div>
          )}
        </div>
      </div>

      <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
        <label className="block">
          <span className="text-sm font-bold text-firefox-deep">Customer</span>
          <select value={form.customer_id} onChange={(e) => onCustomer(e.target.value)} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white font-semibold" data-testid="estimate-customer-picker">
            <option value="">— Select customer —</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-bold text-firefox-deep">Job Location <span className="text-firefox-deep/45 font-normal">(optional)</span></span>
          <select value={form.service_address_key} onChange={(e) => {
            const k = e.target.value;
            const loc = locations.find((l) => l.key === k);
            setForm((s) => ({ ...s, service_address_key: k, service_address: loc?.addr || null }));
          }} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white font-semibold" data-testid="estimate-location-picker">
            <option value="">— Select address —</option>
            {locations.map((l) => <option key={l.key} value={l.key}>{l.label}{l.addr?.city ? ` — ${l.addr.city}` : ""}</option>)}
          </select>
          {selectedLoc?.addr?.access_code && (
            <p className="mt-1 text-xs font-semibold text-firefox-blue inline-flex items-center gap-1"><KeyRound size={11} /> Access: <span className="font-mono">{selectedLoc.addr.access_code}</span></p>
          )}
        </label>
        <label className="block md:col-span-2">
          <span className="text-sm font-bold text-firefox-deep">Job Name <span className="text-firefox-deep/45 font-normal">(optional)</span></span>
          <input value={form.job_name} onChange={(e) => setForm((s) => ({ ...s, job_name: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" data-testid="estimate-job-name" />
        </label>
        <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-firefox-deep/10">
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Estimate # <span className="text-firefox-orange">*</span></span>
            <input disabled value={saved?.estimate_no || "(auto)"} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-firefox-deep/[0.04] font-mono" />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Estimate Date <span className="text-firefox-orange">*</span></span>
            <input type="date" required value={form.estimate_date} onChange={(e) => setForm((s) => ({ ...s, estimate_date: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Expiry Date <span className="text-firefox-orange">*</span></span>
            <input type="date" required value={form.expiry_date} onChange={(e) => setForm((s) => ({ ...s, expiry_date: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Purchase Order # <span className="text-firefox-deep/45 font-normal">(optional)</span></span>
            <input value={form.purchase_order} onChange={(e) => setForm((s) => ({ ...s, purchase_order: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Status</span>
            <select value={form.status} onChange={(e) => setForm((s) => ({ ...s, status: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white font-semibold">
              {["draft","sent","approved","declined","converted"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6">
        <div className="flex justify-between items-center mb-2">
          <h2 className="font-display font-bold text-xl text-firefox-deep">Items List</h2>
        </div>
        <div className="grid grid-cols-12 gap-2 text-xs font-bold uppercase tracking-widest text-firefox-deep/55 pb-2 border-b border-firefox-deep/10">
          <div className="col-span-12 md:col-span-4">Item</div>
          <div className="col-span-2 md:col-span-1 text-right">Qty</div>
          <div className="col-span-3 md:col-span-2 text-right">Price</div>
          <div className="col-span-3 md:col-span-2 text-right">Discount</div>
          <div className="col-span-3 md:col-span-1 text-right">Tax %</div>
          <div className="col-span-9 md:col-span-1 text-right">Total</div>
          <div className="col-span-3 md:col-span-1"></div>
        </div>
        {form.line_items.map((li, i) => <LineItemRow key={i} idx={i} li={li} items={items} onChange={updLi} onRemove={removeLi} />)}
        <button type="button" onClick={addLi} data-testid="add-line-btn" className="mt-3 text-emerald-700 font-bold text-sm inline-flex items-center gap-1.5 hover:text-emerald-600"><Plus size={14} /> Add another line</button>

        <div className="mt-6 border-t border-firefox-deep/10 pt-4 ml-auto md:ml-[40%]">
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between"><span className="text-firefox-deep/65">Subtotal</span><span className="font-semibold">${totals.subtotal.toFixed(2)}</span></div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-firefox-deep/65">Adjustment <span className="text-xs text-firefox-deep/45">(non-tax)</span></span>
              <input type="number" step="0.01" value={form.adjustment} onChange={(e) => setForm((s) => ({ ...s, adjustment: e.target.value }))} className="w-28 px-2 py-1.5 rounded border border-firefox-deep/15 text-right text-sm" data-testid="estimate-adjustment" />
            </div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-firefox-deep/65">Markup %</span>
              <input type="number" step="0.01" value={form.markup_percent} onChange={(e) => setForm((s) => ({ ...s, markup_percent: e.target.value }))} className="w-28 px-2 py-1.5 rounded border border-firefox-deep/15 text-right text-sm" data-testid="estimate-markup" />
            </div>
            <PromoCodeRow form={form} setForm={setForm} totals={totals} />
            <div className="flex justify-between"><span className="text-firefox-deep/65">Tax</span><span className="font-semibold">${totals.tax.toFixed(2)}</span></div>
            <div className="flex justify-between pt-2 mt-2 border-t border-firefox-deep/15">
              <span className="font-display font-bold text-firefox-deep">Grand Total ($)</span>
              <span className="font-display font-black text-2xl text-firefox-orange" data-testid="estimate-grand-total">${totals.grand.toFixed(2)}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Good / Better / Best — optional tiered pricing. Customer picks one
          on the public approval page; that tier's line items become the
          locked-in scope of work for the resulting work order + invoice. */}
      <TierEditor
        tiers={form.tiers}
        currency={"CAD"}
        seedFromLineItems={form.line_items}
        onChange={(tiers) => setForm((s) => ({ ...s, tiers }))}
      />

      <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6">
        <label className="block">
          <span className="text-sm font-bold text-firefox-deep">Message / notes for the customer</span>
          <textarea rows={3} value={form.notes} onChange={(e) => setForm((s) => ({ ...s, notes: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" placeholder="Optional — appears on the PDF." />
        </label>
      </section>

      <div className="sticky bottom-0 -mx-6 px-6 py-4 bg-white border-t border-firefox-deep/10 flex justify-end gap-2 z-30">
        <button type="button" onClick={() => nav("/dashboard/estimates")} className="btn-secondary px-4 py-2 rounded-md font-bold">Cancel</button>
        <button type="button" disabled={saving} onClick={(e) => submit(e, "save")} className="btn-secondary px-4 py-2 rounded-md font-bold" data-testid="estimate-save-btn">{saving ? "Saving…" : (isNew ? "Save draft" : "Save changes")}</button>
        <button type="button" disabled={saving} onClick={(e) => submit(e, "send")} className="btn-primary px-5 py-2 rounded-md font-bold inline-flex items-center gap-2" data-testid="estimate-save-send-btn"><Send size={14} /> Save & send</button>
      </div>
    </form>
  );
}

export default function Estimates() { return <EstimatesList />; }


/** Compact promo-code input embedded in the totals sidebar. Validates against
 *  the server on Apply and snapshots (code, type, value) into the form so the
 *  frozen amount travels through to the invoice on convert. */
function PromoCodeRow({ form, setForm, totals }) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const applied = !!form.discount_code;
  const apply = async () => {
    const raw = (input || "").trim().toUpperCase();
    if (!raw) return;
    setBusy(true);
    try {
      const { data } = await api.post("/discount-codes/validate", { code: raw });
      if (!data.valid) {
        const reasons = { unknown: "Code not found", expired: "This code has expired", inactive: "Code is inactive", maxed: "This code has reached its usage limit", invalid: "Invalid code format" };
        toast.error(reasons[data.reason] || "Code cannot be applied");
        return;
      }
      setForm((s) => ({ ...s, discount_code: data.code, discount_code_type: data.discount_type, discount_code_value: data.discount_value }));
      toast.success(`Promo ${data.code} applied — ${data.discount_type === "percent" ? `${data.discount_value}% off` : `$${Number(data.discount_value).toFixed(2)} off`}`);
      setInput("");
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not validate code");
    } finally { setBusy(false); }
  };
  const clear = () => setForm((s) => ({ ...s, discount_code: "", discount_code_type: "", discount_code_value: 0 }));

  if (applied) {
    const detail = form.discount_code_type === "percent"
      ? `${Number(form.discount_code_value).toFixed(0)}% off`
      : `$${Number(form.discount_code_value).toFixed(2)} off`;
    return (
      <div className="flex justify-between items-center gap-3 py-1" data-testid="estimate-promo-applied">
        <span className="text-firefox-deep/65 inline-flex items-center gap-2">
          Promo <span className="font-mono font-bold text-firefox-deep bg-firefox-orange/10 text-firefox-orange px-1.5 py-0.5 rounded">{form.discount_code}</span>
          <span className="text-xs text-firefox-deep/55">({detail})</span>
          <button type="button" onClick={clear} data-testid="estimate-promo-clear" className="text-xs text-red-500 hover:text-red-700 ml-1">Remove</button>
        </span>
        <span className="font-semibold text-sky-600">-${(totals.codeDiscount || 0).toFixed(2)}</span>
      </div>
    );
  }
  return (
    <div className="flex justify-between items-center gap-3">
      <span className="text-firefox-deep/65">Promo code</span>
      <div className="flex items-center gap-1">
        <input value={input} onChange={(e) => setInput(e.target.value.toUpperCase().replace(/\s+/g, ""))}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } }}
          placeholder="SPRING10"
          data-testid="estimate-promo-input"
          className="w-28 px-2 py-1.5 rounded border border-firefox-deep/15 text-right text-sm font-mono" />
        <button type="button" onClick={apply} disabled={busy || !input}
          data-testid="estimate-promo-apply"
          className="px-3 py-1.5 rounded text-xs font-bold bg-firefox-orange text-white disabled:opacity-40">Apply</button>
      </div>
    </div>
  );
}


/**
 * Tier editor — lets the office offer Good / Better / Best alternatives on a
 * single estimate. Kept intentionally minimal: each tier is a label + badge +
 * description + a single synthesized line item (qty 1, your price, your tax %).
 * Customers pick one on the public page; backend swaps in the chosen tier's
 * line items on approve.
 */
function TierEditor({ tiers, seedFromLineItems, onChange }) {
  const enabled = Array.isArray(tiers) && tiers.length > 0;
  const seedFrom = (items) => {
    const total = (items || []).reduce(
      (s, li) => s + ((Number(li.qty) || 1) * (Number(li.price) || 0) - (Number(li.discount_amount) || 0)),
      0
    );
    return Math.round(total * 100) / 100;
  };
  const enable = () => {
    const base = seedFrom(seedFromLineItems);
    onChange([
      { label: "Good", badge: "", description: "Standard service", line_items: [{ name: "Good package", qty: 1, price: base, tax_percent: 13, discount_amount: 0 }] },
      { label: "Better", badge: "Most popular", description: "Recommended", line_items: [{ name: "Better package", qty: 1, price: Math.round(base * 1.35 * 100) / 100, tax_percent: 13, discount_amount: 0 }] },
      { label: "Best", badge: "Premium", description: "Full white-glove service", line_items: [{ name: "Best package", qty: 1, price: Math.round(base * 1.75 * 100) / 100, tax_percent: 13, discount_amount: 0 }] },
    ]);
  };
  const disable = () => onChange(null);
  const updateTier = (i, patch) => onChange(tiers.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  const updatePrice = (i, p) => onChange(tiers.map((t, idx) => (idx === i ? { ...t, line_items: [{ ...(t.line_items?.[0] || { name: t.label, qty: 1, tax_percent: 13, discount_amount: 0 }), price: parseFloat(p) || 0 }] } : t)));

  return (
    <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6" data-testid="tier-editor">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h3 className="font-display font-extrabold text-firefox-deep">Offer Good / Better / Best</h3>
          <p className="text-xs text-firefox-deep/60 mt-1">Give the customer 3 priced options to choose from on the approval page. Their choice locks in the scope of work.</p>
        </div>
        {!enabled ? (
          <button type="button" onClick={enable} className="px-4 py-2 rounded-md border-2 border-firefox-orange text-firefox-orange font-bold text-sm hover:bg-firefox-orange hover:text-white transition-colors" data-testid="enable-tiers-btn">
            Enable tiers
          </button>
        ) : (
          <button type="button" onClick={disable} className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55 hover:text-destructive" data-testid="disable-tiers-btn">
            Remove tiers
          </button>
        )}
      </div>

      {enabled && (
        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-3" data-testid="tier-editor-grid">
          {tiers.map((t, i) => (
            <div key={i} className="rounded-xl border border-firefox-deep/15 p-4 space-y-2.5">
              <label className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 block">
                Label
                <input value={t.label || ""} onChange={(e) => updateTier(i, { label: e.target.value })} className="block mt-1 w-full px-2.5 py-1.5 rounded border border-firefox-deep/15 text-firefox-deep font-bold text-sm" data-testid={`tier-${i}-label`} />
              </label>
              <label className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 block">
                Badge <span className="text-firefox-deep/35 normal-case">(optional)</span>
                <input value={t.badge || ""} onChange={(e) => updateTier(i, { badge: e.target.value })} placeholder="Most popular" className="block mt-1 w-full px-2.5 py-1.5 rounded border border-firefox-deep/15 text-firefox-deep text-sm" data-testid={`tier-${i}-badge`} />
              </label>
              <label className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 block">
                Description
                <textarea value={t.description || ""} onChange={(e) => updateTier(i, { description: e.target.value })} rows={2} className="block mt-1 w-full px-2.5 py-1.5 rounded border border-firefox-deep/15 text-firefox-deep text-sm" data-testid={`tier-${i}-desc`} />
              </label>
              <label className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 block">
                Price ($)
                <input type="number" step="0.01" value={t.line_items?.[0]?.price ?? 0} onChange={(e) => updatePrice(i, e.target.value)} className="block mt-1 w-full px-2.5 py-1.5 rounded border border-firefox-deep/15 text-firefox-deep font-bold text-lg text-firefox-orange" data-testid={`tier-${i}-price`} />
              </label>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
