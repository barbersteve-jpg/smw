import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { newKey } from "@/lib/uid";
import { toast } from "sonner";
import { ArrowLeft, FileDown, Plus, Send } from "lucide-react";
import ViewActivity from "@/components/ViewActivity";
import { LineItemRow, PromoCodeRow } from "./estimates/EstimateParts";
import { useTenant } from "@/context/TenantContext";

const EMPTY_LI = { item_id: "", name: "", description: "", qty: 1, price: 0, discount_amount: 0, tax_percent: 13 };

const KINDS = [
  { k: "standard", label: "Standard invoice" },
  { k: "deposit", label: "Deposit invoice" },
  { k: "prepay", label: "Prepayment invoice" },
];

// Mirrors the estimate editor: itemized line items from the catalog, live
// totals with HST + promo codes — the invoice amount is always computed.
export default function InvoiceEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const isNew = !id || id === "new";

  const [customers, setCustomers] = useState([]);
  const [items, setItems] = useState([]);
  const { activeTenantId } = useTenant();
  const [form, setForm] = useState({
    customer_id: "", customer_name: "", customer_email: "", customer_phone: "",
    job_id: "", lead_id: "",
    kind: "standard", status: "draft", due_date: "",
    line_items: [{ ...EMPTY_LI, _k: newKey() }],
    notes: "",
    po_number: "",
    discount_code: "", discount_code_type: "", discount_code_value: 0,
  });
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(false);
  // "Attach account info PDF" toggle — persisted on the send API call so a new
  // customer receives the mailing address + e-Transfer instructions alongside
  // their first invoice. Sticky on the same session for convenience.
  const [attachAccountInfo, setAttachAccountInfo] = useState(false);

  useEffect(() => {
    api.get("/customers").then((r) => setCustomers(r.data));
    api.get("/items").then((r) => setItems(r.data));
  }, []);

  const loadInv = useCallback(async () => {
    if (isNew) return;
    const { data } = await api.get(`/invoices/${id}`);
    setSaved(data);
    const lines = (data.line_items || []).length
      ? data.line_items.map((li) => ({ ...EMPTY_LI, ...li, _k: newKey() }))
      // Legacy amount-only invoice: seed one line so the totals match the amount
      : [{ ...EMPTY_LI, name: "Service", description: "", qty: 1, price: Number(data.amount) || 0, tax_percent: 0, _k: newKey() }];
    setForm({
      customer_id: data.customer_id || "",
      customer_name: data.customer_name || "",
      customer_email: data.customer_email || "",
      customer_phone: data.customer_phone || "",
      job_id: data.job_id || "",
      lead_id: data.lead_id || "",
      kind: data.kind || "standard",
      status: data.status || "draft",
      due_date: data.due_date || "",
      line_items: lines,
      notes: data.notes || "",
      po_number: data.po_number || "",
      discount_code: data.discount_code || "",
      discount_code_type: data.discount_code_type || "",
      discount_code_value: data.discount_code_value || 0,
    });
  }, [id, isNew]);
  useEffect(() => { loadInv(); }, [loadInv]);

  // Prefill from ?customer_id=X (linked from the customer profile "New invoice" button)
  const [searchParams, setSearchParams] = useSearchParams();
  const [returnToProfileId, setReturnToProfileId] = useState(null);
  useEffect(() => {
    if (!isNew) return;
    const cid = searchParams.get("customer_id");
    if (!cid || customers.length === 0 || form.customer_id) return;
    const c = customers.find((x) => x.id === cid);
    if (!c) return;
    setReturnToProfileId(cid);
    setForm((s) => ({
      ...s,
      customer_id: cid,
      customer_name: c.name || "",
      customer_email: c.email || "",
      customer_phone: c.phone || "",
    }));
    const next = new URLSearchParams(searchParams);
    next.delete("customer_id");
    setSearchParams(next, { replace: true });
  }, [customers, isNew, searchParams, setSearchParams, form.customer_id]);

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
    let codeDiscount = 0;
    const cv = Number(form.discount_code_value) || 0;
    if (form.discount_code && cv > 0) {
      codeDiscount = form.discount_code_type === "percent" ? preTax * (cv / 100) : cv;
      codeDiscount = Math.max(0, Math.min(codeDiscount, preTax));
    }
    const subtotal = preTax - codeDiscount;
    const taxOnDiscounted = preTax > 0 ? tax * (subtotal / preTax) : 0;
    const grand = subtotal + taxOnDiscounted;
    return { subtotal: preTax, tax: taxOnDiscounted, codeDiscount, grand };
  }, [form]);

  const updLi = (idx, next) => setForm((s) => ({ ...s, line_items: s.line_items.map((li, i) => i === idx ? next : li) }));
  const addLi = () => setForm((s) => ({ ...s, line_items: [...s.line_items, { ...EMPTY_LI, _k: newKey() }] }));
  const removeLi = (idx) => setForm((s) => ({ ...s, line_items: s.line_items.filter((_, i) => i !== idx) }));

  const onCustomer = (cid) => {
    const c = customers.find((x) => x.id === cid);
    setForm((s) => ({
      ...s,
      customer_id: cid,
      customer_name: c?.name || "",
      customer_email: c?.email || "",
      customer_phone: c?.phone || "",
    }));
  };

  const submit = async (e, action = "save") => {
    if (e) e.preventDefault();
    setSaving(true);
    const lines = form.line_items
      .filter((li) => (li.name || "").trim() || li.item_id)
      .map(({ _k, ...li }) => ({ ...li, qty: parseFloat(li.qty) || 0, price: parseFloat(li.price) || 0, discount_amount: parseFloat(li.discount_amount) || 0, tax_percent: parseFloat(li.tax_percent) || 0 }));
    if (lines.length === 0) {
      toast.error("Add at least one line item with a name");
      setSaving(false);
      return;
    }
    const payload = {
      ...form,
      due_date: form.due_date || null,
      line_items: lines,
      amount: Math.round(totals.grand * 100) / 100,
      discount_code_amount: Math.round(totals.codeDiscount * 100) / 100,
      currency: "CAD",
    };
    try {
      const { data } = isNew ? await api.post("/invoices", payload) : await api.put(`/invoices/${id}`, payload);
      setSaved(data);
      toast.success(isNew ? `Created ${data.invoice_no}` : "Invoice saved");
      if (action === "send") {
        await api.post(`/invoices/${data.id}/send`, null, {
          params: attachAccountInfo ? { attach_account_info: true } : {},
        });
        toast.success(`Sent to ${data.customer_email || "customer"}` + (attachAccountInfo ? " (+ account info)" : ""));
      }
      if (returnToProfileId) nav(`/dashboard/customers/${returnToProfileId}`);
      else nav(`/dashboard/invoices/${data.id}/edit`, { replace: true });
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Save failed");
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="space-y-8 p-8 max-w-5xl mx-auto">
      <div>
        <button type="button" onClick={() => nav("/dashboard/invoices")} className="text-sm font-semibold text-firefox-deep/65 hover:text-firefox-orange inline-flex items-center gap-1 mb-4"><ArrowLeft size={14} /> Back to invoices</button>
        <div className="flex justify-between items-end flex-wrap gap-3">
          <div>
            <span className="label-eyebrow text-firefox-orange">{saved?.invoice_no || "Draft"}</span>
            <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-1">{isNew ? "New Invoice" : "Edit Invoice"}</h1>
            <p className="text-firefox-deep/65 text-sm mt-1">Itemize the work — the invoice amount is calculated automatically.</p>
            {saved && (
              <div className="mt-2">
                <ViewActivity docType="invoice" docId={saved.id} viewCount={saved.view_count} lastViewedAt={saved.last_viewed_at} firstViewedAt={saved.first_viewed_at} />
              </div>
            )}
          </div>
          {saved && (
            <div className="flex gap-2 flex-wrap">
              <a href={`${process.env.REACT_APP_BACKEND_URL}/api/invoices/${saved.id}/pdf`} target="_blank" rel="noreferrer" className="btn-secondary px-4 py-2.5 rounded-md font-bold text-sm inline-flex items-center gap-2"><FileDown size={14} /> Preview PDF</a>
              {saved.status !== "paid" && (
                <button
                  type="button"
                  data-testid="invoice-send-btn"
                  onClick={async () => {
                    const wasSent = !!saved.sent_at || saved.status === "sent";
                    if (!window.confirm(`${wasSent ? "Resend" : "Send"} ${saved.invoice_no} to the customer?`)) return;
                    try {
                      await api.post(`/invoices/${saved.id}/send`, null, {
                        params: attachAccountInfo ? { attach_account_info: true } : {},
                      });
                      setSaved((s) => ({ ...s, status: s.status === "draft" ? "sent" : s.status, sent_at: new Date().toISOString() }));
                      toast.success((wasSent ? "Invoice resent to customer" : "Invoice sent to customer") + (attachAccountInfo ? " (+ account info)" : ""));
                    } catch (err) {
                      toast.error(formatApiError(err.response?.data?.detail) || "Send failed — does the customer have an email?");
                    }
                  }}
                  className="btn-secondary px-4 py-2.5 rounded-md font-bold text-sm inline-flex items-center gap-2 text-firefox-blue"
                ><Send size={14} /> {(saved.sent_at || saved.status === "sent") ? "Resend to customer" : "Send to customer"}</button>
              )}
            </div>
          )}
        </div>
      </div>

      <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
        <label className="block">
          <span className="text-sm font-bold text-firefox-deep">Customer</span>
          <select value={form.customer_id} onChange={(e) => onCustomer(e.target.value)} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white font-semibold" data-testid="invoice-customer-picker">
            <option value="">— Select customer —</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-bold text-firefox-deep">Invoice type</span>
          <select value={form.kind} onChange={(e) => setForm((s) => ({ ...s, kind: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white font-semibold" data-testid="invoice-kind">
            {KINDS.map((k) => <option key={k.k} value={k.k}>{k.label}</option>)}
          </select>
        </label>
        <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Email</span>
            <input type="email" value={form.customer_email} onChange={(e) => setForm((s) => ({ ...s, customer_email: e.target.value }))} placeholder="customer@email.com" className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" data-testid="invoice-customer-email" />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Phone</span>
            <input value={form.customer_phone} onChange={(e) => setForm((s) => ({ ...s, customer_phone: e.target.value }))} placeholder="+17055550100" className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" data-testid="invoice-customer-phone" />
          </label>
        </div>
        <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-firefox-deep/10">
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Invoice #</span>
            <input disabled value={saved?.invoice_no || "(auto)"} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-firefox-deep/[0.04] font-mono" />
          </label>
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Due date <span className="text-firefox-deep/45 font-normal">(optional)</span></span>
            <input type="date" value={form.due_date || ""} onChange={(e) => setForm((s) => ({ ...s, due_date: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" data-testid="invoice-due-date" />
          </label>
          {(() => {
            // PO number is an SMW-only field (commercial A/P teams match invoices to their PO).
            // Shown on new invoices created inside the SMW workspace and on saved invoices stamped `tenant_id === "smw"`.
            const tid = saved?.tenant_id || activeTenantId || "smw";
            if (tid !== "smw") return null;
            return (
              <label className="block">
                <span className="text-sm font-bold text-firefox-deep">PO number <span className="text-firefox-deep/45 font-normal">(optional)</span></span>
                <input
                  type="text"
                  value={form.po_number || ""}
                  onChange={(e) => setForm((s) => ({ ...s, po_number: e.target.value }))}
                  placeholder="e.g. 12345"
                  className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15"
                  data-testid="invoice-po-number"
                />
              </label>
            );
          })()}
          <label className="block">
            <span className="text-sm font-bold text-firefox-deep">Status</span>
            <select value={form.status} onChange={(e) => setForm((s) => ({ ...s, status: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15 bg-white font-semibold" data-testid="invoice-status">
              {["draft", "unpaid", "sent", "paid", "overdue"].map((s) => <option key={s} value={s}>{s}</option>)}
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
        {form.line_items.map((li, i) => <LineItemRow key={li._k || i} idx={i} li={li} items={items} onChange={updLi} onRemove={removeLi} />)}
        <button type="button" onClick={addLi} data-testid="invoice-add-line-btn" className="mt-3 text-emerald-700 font-bold text-sm inline-flex items-center gap-1.5 hover:text-emerald-600"><Plus size={14} /> Add another line</button>

        <div className="mt-6 border-t border-firefox-deep/10 pt-4 ml-auto md:ml-[40%]">
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between"><span className="text-firefox-deep/65">Subtotal</span><span className="font-semibold">${totals.subtotal.toFixed(2)}</span></div>
            <PromoCodeRow form={form} setForm={setForm} totals={totals} />
            <div className="flex justify-between"><span className="text-firefox-deep/65">Tax</span><span className="font-semibold">${totals.tax.toFixed(2)}</span></div>
            <div className="flex justify-between pt-2 mt-2 border-t border-firefox-deep/15">
              <span className="font-display font-bold text-firefox-deep">Amount due ($)</span>
              <span className="font-display font-black text-2xl text-firefox-orange" data-testid="invoice-grand-total">${totals.grand.toFixed(2)}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-firefox-deep/10 bg-white p-6">
        <label className="block">
          <span className="text-sm font-bold text-firefox-deep">Notes for the customer</span>
          <textarea rows={3} value={form.notes} onChange={(e) => setForm((s) => ({ ...s, notes: e.target.value }))} className="mt-1.5 w-full px-3 py-2.5 rounded-md border border-firefox-deep/15" placeholder="Optional — appears on the PDF." data-testid="invoice-notes" />
        </label>
      </section>

      <div className="sticky bottom-0 -mx-6 px-6 py-4 bg-white border-t border-firefox-deep/10 flex justify-end items-center gap-3 flex-wrap z-30">
        <label
          className="flex items-center gap-2 mr-auto text-sm text-firefox-deep/80 cursor-pointer select-none"
          data-testid="attach-account-info-label"
        >
          <input
            type="checkbox"
            checked={attachAccountInfo}
            onChange={(e) => setAttachAccountInfo(e.target.checked)}
            data-testid="attach-account-info-checkbox"
            className="w-4 h-4 accent-firefox-orange"
          />
          <span>Attach <b>Account Info PDF</b> (banking &amp; e-Transfer)</span>
        </label>
        <button type="button" onClick={() => nav("/dashboard/invoices")} className="btn-secondary px-4 py-2 rounded-md font-bold">Cancel</button>
        <button type="button" disabled={saving} onClick={(e) => submit(e, "save")} className="btn-secondary px-4 py-2 rounded-md font-bold" data-testid="invoice-save-btn">{saving ? "Saving…" : (isNew ? "Save draft" : "Save changes")}</button>
        <button type="button" disabled={saving} onClick={(e) => submit(e, "send")} className="btn-primary px-5 py-2 rounded-md font-bold inline-flex items-center gap-2" data-testid="invoice-save-send-btn"><Send size={14} /> Save &amp; send</button>
      </div>
    </form>
  );
}
