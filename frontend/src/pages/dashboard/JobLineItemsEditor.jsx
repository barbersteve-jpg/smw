import { newKey } from "@/lib/uid";
import { Trash2, Plus, X } from "lucide-react";

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const EMPTY_LI = { name: "", description: "", qty: 1, price: 0, tax_percent: 13 };

/** Compact line-item builder shown in the New/Edit Work Order modal. Each row
 *  captures name, qty, unit price, and tax %; the running total is derived and
 *  used both for `job.price` and for the auto-generated invoice's `line_items`
 *  so the invoice PDF renders itemized rows instead of a single "Service charge".
 */
export function JobLineItemsEditor({ items, onChange }) {
  const rows = items && items.length ? items : [{ ...EMPTY_LI }];
  const update = (idx, patch) => {
    const next = rows.map((li, i) => (i === idx ? { ...li, ...patch } : li));
    onChange(next);
  };
  const add = () => onChange([...rows, { ...EMPTY_LI, _k: newKey() }]);
  const remove = (idx) => {
    const next = rows.filter((_, i) => i !== idx);
    onChange(next.length ? next : [{ ...EMPTY_LI }]);
  };

  const totals = rows.reduce(
    (acc, li) => {
      const qty = parseFloat(li.qty) || 0;
      const price = parseFloat(li.price) || 0;
      const tax = parseFloat(li.tax_percent) || 0;
      const sub = Math.max(0, qty * price);
      acc.subtotal += sub;
      acc.tax += sub * tax / 100;
      return acc;
    },
    { subtotal: 0, tax: 0 },
  );
  const grand = totals.subtotal + totals.tax;

  return (
    <div className="mt-1.5 space-y-2" data-testid="job-line-items">
      {rows.map((li, idx) => {
        const sub = round2((parseFloat(li.qty) || 0) * (parseFloat(li.price) || 0));
        return (
          <div key={li._k || idx} className="grid grid-cols-12 gap-1.5 items-center" data-testid={`job-line-item-${idx}`}>
            <input
              placeholder="Service (e.g. House wash 1800 sqft)"
              value={li.name}
              onChange={(e) => update(idx, { name: e.target.value })}
              data-testid={`job-line-name-${idx}`}
              className="col-span-5 px-2.5 py-1.5 rounded-md border border-firefox-deep/15 text-sm"
            />
            <input
              type="number" step="0.01" min="0" placeholder="Qty"
              value={li.qty}
              onChange={(e) => update(idx, { qty: e.target.value })}
              data-testid={`job-line-qty-${idx}`}
              className="col-span-1 px-2 py-1.5 rounded-md border border-firefox-deep/15 text-sm text-right"
            />
            <input
              type="number" step="0.01" min="0" placeholder="Price"
              value={li.price}
              onChange={(e) => update(idx, { price: e.target.value })}
              data-testid={`job-line-price-${idx}`}
              className="col-span-2 px-2 py-1.5 rounded-md border border-firefox-deep/15 text-sm text-right font-mono"
            />
            <input
              type="number" step="0.01" min="0" max="30" placeholder="Tax %"
              value={li.tax_percent}
              onChange={(e) => update(idx, { tax_percent: e.target.value })}
              data-testid={`job-line-tax-${idx}`}
              className="col-span-1 px-2 py-1.5 rounded-md border border-firefox-deep/15 text-sm text-right"
              title="Tax % (13 = HST)"
            />
            <div className="col-span-2 px-2 py-1.5 text-right font-mono text-sm text-firefox-deep font-semibold" data-testid={`job-line-subtotal-${idx}`}>
              ${sub.toFixed(2)}
            </div>
            <button
              type="button" onClick={() => remove(idx)}
              data-testid={`job-line-delete-${idx}`}
              className="col-span-1 p-1.5 rounded hover:bg-red-50 text-red-500 flex items-center justify-center"
              title="Remove line"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
      <div className="flex items-center justify-between pt-2">
        <button
          type="button" onClick={add}
          data-testid="job-line-add"
          className="text-xs font-bold text-firefox-orange hover:underline inline-flex items-center gap-1"
        >
          <Plus size={13} /> Add line
        </button>
        <div className="text-xs text-firefox-deep/60 tabular-nums">
          Subtotal <b className="text-firefox-deep">${round2(totals.subtotal).toFixed(2)}</b>
          <span className="mx-2 text-firefox-deep/25">·</span>
          Tax <b className="text-firefox-deep">${round2(totals.tax).toFixed(2)}</b>
          <span className="mx-2 text-firefox-deep/25">·</span>
          <span className="text-firefox-deep">Total </span>
          <b className="text-firefox-orange" data-testid="job-line-grand-total">${round2(grand).toFixed(2)}</b>
        </div>
      </div>
    </div>
  );
}
