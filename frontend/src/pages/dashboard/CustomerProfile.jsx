import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, formatApiError } from "@/lib/api";
import { toast } from "sonner";
import {
  ArrowLeft, Mail, Phone, MapPin, Building2, Home, Pencil, Trash2,
  Briefcase, FileText, Receipt, ClipboardList, Sparkles, DollarSign,
  Calendar, ExternalLink, Send,
} from "lucide-react";
import { fmtLocalDate, fmtLocalTime } from "@/lib/dates";
import { mapsSearchUrl } from "@/lib/maps";
import MonthlyBillingCard from "@/components/dashboard/MonthlyBillingCard";
import EmailStatementModal from "@/components/dashboard/EmailStatementModal";

const fmtMoney = (n) => `$${Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const KIND_LABEL = {
  residential: { label: "Residential", icon: Home, color: "bg-firefox-orange/15 text-firefox-orange" },
  commercial: { label: "Commercial", icon: Building2, color: "bg-firefox-blue/15 text-firefox-blue" },
  fleet: { label: "Fleet", icon: Building2, color: "bg-firefox-blue/15 text-firefox-blue" },
};

export default function CustomerProfile() {
  const { id } = useParams();
  const nav = useNavigate();
  const [customer, setCustomer] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [estimates, setEstimates] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [leads, setLeads] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("overview");
  const [statementOpen, setStatementOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        // Customer details come from the owner-scoped endpoint so the profile
        // resolves even when the active workspace differs from the customer's tenant.
        const customerReq = api.get(`/customers/${id}`);
        const [c, js, es, ivs, lds, sbs] = await Promise.allSettled([
          customerReq,
          api.get("/jobs"),
          api.get("/estimates"),
          api.get("/invoices"),
          api.get("/leads"),
          api.get("/form-submissions"),
        ]);
        if (!alive) return;
        if (c.status !== "fulfilled") {
          toast.error("Customer not found");
          nav("/dashboard/customers");
          return;
        }
        const found = c.value.data;
        setCustomer(found);
        setJobs((js.status === "fulfilled" ? js.value.data : []).filter((j) => j.customer_id === id));
        setEstimates((es.status === "fulfilled" ? es.value.data : []).filter((e) => e.customer_id === id));
        setInvoices((ivs.status === "fulfilled" ? ivs.value.data : []).filter((i) => i.customer_id === id));
        setLeads((lds.status === "fulfilled" ? lds.value.data : []).filter((l) => l.customer_id === id || (found.email && l.email === found.email)));
        setSubmissions((sbs.status === "fulfilled" ? sbs.value.data : []).filter((s) => s.customer_id === id));
      } catch (err) {
        toast.error(formatApiError(err.response?.data?.detail) || "Could not load customer");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [id, nav]);

  const stats = useMemo(() => {
    const paidInv = invoices.filter((i) => i.status === "paid");
    const revenue = paidInv.reduce((sum, i) => sum + (i.amount || 0), 0);
    const outstanding = invoices.filter((i) => i.status !== "paid").reduce((sum, i) => sum + (i.amount || 0), 0);
    return {
      jobs: jobs.length,
      estimates: estimates.length,
      invoices: invoices.length,
      revenue,
      outstanding,
    };
  }, [jobs, estimates, invoices]);

  if (loading) {
    return <div className="p-10 text-firefox-deep/55 text-center">Loading…</div>;
  }
  if (!customer) return null;

  const isCom = customer.kind === "commercial" || customer.kind === "fleet";
  const kind = KIND_LABEL[customer.kind || "residential"] || KIND_LABEL.residential;
  const KindIcon = kind.icon;
  const displayName = (isCom && customer.business_name) ? customer.business_name : (customer.name || "Unnamed");
  const subName = (isCom && customer.business_name && customer.name) ? customer.name : "";
  const billing = customer.billing_address || {};
  const billingLine = [billing.street, billing.suite, billing.city, billing.province, billing.postal_code].filter(Boolean).join(", ") || customer.address || "";

  return (
    <>
    <div className="space-y-6" data-testid="customer-profile-page">
      <Link to="/dashboard/customers" className="inline-flex items-center gap-1.5 text-sm font-semibold text-firefox-deep/65 hover:text-firefox-orange" data-testid="customer-profile-back">
        <ArrowLeft size={14} /> Back to customers
      </Link>

      {/* Header */}
      <div className="rounded-2xl border border-firefox-deep/10 bg-white p-6 flex items-start justify-between gap-4 flex-wrap">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="font-display font-extrabold text-3xl text-firefox-deep truncate" data-testid="customer-profile-name">{displayName}</h1>
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide inline-flex items-center gap-1 ${kind.color}`}>
              <KindIcon size={11} /> {kind.label}
            </span>
          </div>
          {subName && <div className="text-firefox-deep/60 mt-1 text-sm">Primary contact: <span className="font-semibold text-firefox-deep">{subName}</span></div>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => nav(`/dashboard/estimates/new?customer_id=${id}`)}
            data-testid="customer-profile-new-estimate"
            className="btn-primary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5"
            title="Create a new estimate for this customer"
          >
            <FileText size={13} /> New estimate
          </button>
          <button
            onClick={() => nav(`/dashboard/jobs?new=1&customer_id=${id}`)}
            data-testid="customer-profile-new-work-order"
            className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5"
            title="Create a new work order for this customer"
          >
            <ClipboardList size={13} /> New work order
          </button>
          <button
            onClick={() => nav(`/dashboard/invoices/new?customer_id=${id}`)}
            data-testid="customer-profile-new-invoice"
            className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5"
            title="Create a new invoice for this customer"
          >
            <Receipt size={13} /> New invoice
          </button>
          <button
            onClick={() => setStatementOpen(true)}
            data-testid="customer-profile-email-statement"
            className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5"
            title="Email an account statement to this customer"
          >
            <Send size={13} /> Email statement
          </button>
          <button onClick={() => nav(`/dashboard/customers?edit=${id}`)} data-testid="customer-profile-edit" className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5">
            <Pencil size={13} /> Edit
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard icon={Briefcase} label="Jobs" value={stats.jobs} accent="firefox-blue" />
        <StatCard icon={FileText} label="Estimates" value={stats.estimates} accent="firefox-orange" />
        <StatCard icon={Receipt} label="Invoices" value={stats.invoices} accent="firefox-deep" />
        <StatCard icon={DollarSign} label="Revenue" value={fmtMoney(stats.revenue)} accent="emerald-600" />
        <StatCard icon={Sparkles} label="Outstanding" value={fmtMoney(stats.outstanding)} accent={stats.outstanding > 0 ? "amber-600" : "firefox-deep/40"} />
      </div>

      {/* Scoop It monthly auto-billing (Stripe subscription) */}
      {customer.tenant_id === "scoopit" && <MonthlyBillingCard customerId={id} />}

      {/* Contact + Address card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-firefox-deep/10 bg-white p-6 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Contact</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ContactRow icon={Mail} label="Email" value={customer.email} href={customer.email ? `mailto:${customer.email}` : null} testid="customer-profile-email" />
            <ContactRow icon={Phone} label="Phone" value={customer.phone} href={customer.phone ? `tel:${customer.phone}` : null} testid="customer-profile-phone" />
            {customer.phone_alt && <ContactRow icon={Phone} label="Alt phone" value={customer.phone_alt} href={`tel:${customer.phone_alt}`} />}
            <ContactRow icon={MapPin} label="Billing address" value={billingLine || "—"} href={billingLine ? mapsSearchUrl(billingLine) : null} testid="customer-profile-address" external />
          </div>
          {(customer.additional_contacts || []).length > 0 && (
            <>
              <div className="border-t border-firefox-deep/10 pt-3 mt-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55 mb-2">Additional contacts</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {customer.additional_contacts.map((c, i) => (
                    <div key={i} className="rounded-lg bg-firefox-deep/[0.03] p-3">
                      <div className="font-semibold text-firefox-deep text-sm">{c.name}{c.role && <span className="text-firefox-deep/55 font-normal"> · {c.role}</span>}</div>
                      <div className="text-xs text-firefox-deep/65 mt-0.5 space-x-2">
                        {c.email && <a href={`mailto:${c.email}`} className="hover:text-firefox-orange">{c.email}</a>}
                        {c.phone && <a href={`tel:${c.phone}`} className="hover:text-firefox-orange">{c.phone}</a>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
          {(customer.service_addresses || []).length > 0 && (
            <div className="border-t border-firefox-deep/10 pt-3 mt-2">
              <h3 className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55 mb-2">Service locations</h3>
              <div className="space-y-1.5">
                {customer.service_addresses.map((a, i) => {
                  const line = [a.street, a.suite, a.city, a.province, a.postal_code].filter(Boolean).join(", ");
                  return (
                    <div key={i} className="flex items-start gap-2 text-sm">
                      <MapPin size={14} className="text-firefox-deep/45 mt-0.5 shrink-0" />
                      <div>
                        {a.label && <span className="font-semibold text-firefox-deep mr-1">{a.label}:</span>}
                        <a href={mapsSearchUrl(line)} target="_blank" rel="noreferrer" className="text-firefox-deep/75 hover:text-firefox-orange">{line}</a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-firefox-deep/10 bg-white p-6 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Notes</h2>
          <p className="text-sm text-firefox-deep/75 whitespace-pre-wrap">{customer.notes || <span className="text-firefox-deep/40 italic">No notes yet.</span>}</p>
          {customer.form_recipient_email && (
            <div className="border-t border-firefox-deep/10 pt-3">
              <div className="text-xs font-bold uppercase tracking-widest text-firefox-deep/55">Forms recipient</div>
              <a href={`mailto:${customer.form_recipient_email}`} className="text-sm text-firefox-blue hover:underline">{customer.form_recipient_email}</a>
            </div>
          )}
        </div>
      </div>

      {/* Tab strip */}
      <div className="flex flex-wrap gap-1 border-b border-firefox-deep/10">
        {[
          { key: "overview", label: "Overview" },
          { key: "jobs", label: `Jobs (${jobs.length})` },
          { key: "estimates", label: `Estimates (${estimates.length})` },
          { key: "invoices", label: `Invoices (${invoices.length})` },
          { key: "leads", label: `Leads (${leads.length})` },
          ...(isCom ? [{ key: "submissions", label: `Form submissions (${submissions.length})` }] : []),
        ].map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} data-testid={`customer-profile-tab-${t.key}`}
            className={`px-4 py-2.5 text-sm font-bold border-b-2 -mb-px transition ${tab === t.key ? "border-firefox-orange text-firefox-deep" : "border-transparent text-firefox-deep/55 hover:text-firefox-deep"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {tab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <RecentList title="Recent jobs" rows={jobs.slice(0, 5)} empty="No jobs yet" renderRow={(j) => (
            <Link
              to={`/dashboard/jobs?focus=${j.id}`}
              data-testid={`customer-profile-job-${j.id}`}
              className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-lg hover:bg-firefox-deep/[0.03]"
            >
              <div className="min-w-0">
                <div className="font-semibold text-firefox-deep truncate">{j.title}</div>
                <div className="text-xs text-firefox-deep/55">{fmtLocalDate(j.scheduled_at)}{j.scheduled_at && ` · ${fmtLocalTime(j.scheduled_at)}`}</div>
              </div>
              <span className="text-sm font-semibold text-firefox-blue shrink-0">{fmtMoney(j.price)}</span>
            </Link>
          )} />
          <RecentList title="Recent invoices" rows={invoices.slice(0, 5)} empty="No invoices yet" renderRow={(i) => (
            <Link
              to={`/dashboard/invoices/${i.id}/edit`}
              data-testid={`customer-profile-invoice-${i.id}`}
              className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-lg hover:bg-firefox-deep/[0.03]"
            >
              <div className="min-w-0">
                <div className="font-semibold text-firefox-deep truncate">#{i.invoice_no || i.id.slice(0, 6)}</div>
                <div className="text-xs text-firefox-deep/55">{(i.created_at || "").slice(0, 10)} · {i.status}</div>
              </div>
              <span className="text-sm font-semibold text-firefox-blue shrink-0">{fmtMoney(i.amount)}</span>
            </Link>
          )} />
        </div>
      )}
      {tab === "jobs" && <ItemTable rows={jobs} empty="No jobs yet" columns={["Title", "Scheduled", "Status", "Amount"]} render={(j) => (
        <tr key={j.id} className="border-t border-firefox-deep/10">
          <td className="p-3">
            <Link
              to={`/dashboard/jobs?focus=${j.id}`}
              data-testid={`customer-profile-job-row-${j.id}`}
              className="font-semibold text-firefox-deep hover:underline"
            >{j.title}</Link>
          </td>
          <td className="p-3 text-firefox-deep/65 text-sm whitespace-nowrap">{j.scheduled_at ? `${fmtLocalDate(j.scheduled_at)} · ${fmtLocalTime(j.scheduled_at)}` : "—"}</td>
          <td className="p-3"><span className="text-xs font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-firefox-deep/10 text-firefox-deep">{j.status}</span></td>
          <td className="p-3 text-firefox-blue font-semibold">{fmtMoney(j.price)}</td>
        </tr>
      )} />}
      {tab === "estimates" && <ItemTable rows={estimates} empty="No estimates yet" columns={["Title", "Created", "Status", "Amount"]} render={(e) => (
        <tr key={e.id} className="border-t border-firefox-deep/10">
          <td className="p-3">
            <Link
              to={`/dashboard/estimates/${e.id}`}
              data-testid={`customer-profile-estimate-row-${e.id}`}
              className="font-semibold text-firefox-deep hover:underline"
            >{e.title || `Estimate #${e.estimate_no || e.id.slice(0, 6)}`}</Link>
          </td>
          <td className="p-3 text-firefox-deep/65 text-sm">{(e.created_at || "").slice(0, 10)}</td>
          <td className="p-3"><span className="text-xs font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-firefox-deep/10 text-firefox-deep">{e.status}</span></td>
          <td className="p-3 text-firefox-blue font-semibold">{fmtMoney(e.total || e.amount)}</td>
        </tr>
      )} />}
      {tab === "invoices" && <ItemTable rows={invoices} empty="No invoices yet" columns={["#", "Created", "Status", "Amount"]} render={(i) => (
        <tr key={i.id} className="border-t border-firefox-deep/10">
          <td className="p-3">
            <Link
              to={`/dashboard/invoices/${i.id}/edit`}
              data-testid={`customer-profile-invoice-row-${i.id}`}
              className="font-semibold text-firefox-deep hover:underline"
            >#{i.invoice_no || i.id.slice(0, 6)}</Link>
          </td>
          <td className="p-3 text-firefox-deep/65 text-sm">{(i.created_at || "").slice(0, 10)}</td>
          <td className="p-3"><span className={`text-xs font-bold uppercase tracking-wide px-2 py-0.5 rounded ${i.status === "paid" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>{i.status}</span></td>
          <td className="p-3 text-firefox-blue font-semibold">{fmtMoney(i.amount)}</td>
        </tr>
      )} />}
      {tab === "leads" && <ItemTable rows={leads} empty="No leads" columns={["Source", "Created", "Status", "Notes"]} render={(l) => (
        <tr
          key={l.id}
          onClick={() => nav(`/dashboard/leads?focus=${l.id}`)}
          data-testid={`customer-profile-lead-row-${l.id}`}
          className="border-t border-firefox-deep/10 cursor-pointer hover:bg-firefox-deep/[0.03]"
        >
          <td className="p-3 font-semibold text-firefox-deep">{l.source || "—"}</td>
          <td className="p-3 text-firefox-deep/65 text-sm">{(l.created_at || "").slice(0, 10)}</td>
          <td className="p-3"><span className="text-xs font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-firefox-deep/10 text-firefox-deep">{l.status}</span></td>
          <td className="p-3 text-firefox-deep/65 text-xs max-w-md truncate">{l.notes || "—"}</td>
        </tr>
      )} />}
      {tab === "submissions" && isCom && <ItemTable rows={submissions} empty="No form submissions yet" columns={["Submitted", "Form", "Technician", ""]} render={(s) => (
        <tr key={s.id} className="border-t border-firefox-deep/10">
          <td className="p-3 font-mono text-xs text-firefox-deep">{(s.submitted_at || "").slice(0, 19).replace("T", " ")}</td>
          <td className="p-3 text-firefox-deep">{s.form_title}</td>
          <td className="p-3 text-firefox-deep/75">{s.tech_name}</td>
          <td className="p-3 text-right">
            <Link to={`/dashboard/forms`} className="text-xs font-bold text-firefox-blue inline-flex items-center gap-1 hover:underline"><ClipboardList size={12} /> View</Link>
          </td>
        </tr>
      )} />}
    </div>
    <EmailStatementModal
      open={statementOpen}
      onClose={() => setStatementOpen(false)}
      customerId={id}
      defaultEmail={customer.email || ""}
    />
    </>
  );
}

function StatCard({ icon: Icon, label, value, accent }) {
  return (
    <div className="rounded-xl border border-firefox-deep/10 bg-white p-4">
      <div className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55 inline-flex items-center gap-1.5">
        <Icon size={11} className={`text-${accent}`} /> {label}
      </div>
      <div className={`mt-1 font-display font-extrabold text-2xl text-${accent.includes("/") ? "firefox-deep" : accent}`}>{value}</div>
    </div>
  );
}

function ContactRow({ icon: Icon, label, value, href, testid, external = false }) {
  if (!value || value === "—") {
    return (
      <div className="flex items-center gap-2 text-sm text-firefox-deep/40">
        <Icon size={14} /> {label}: —
      </div>
    );
  }
  const inner = (
    <>
      <Icon size={14} className="text-firefox-deep/45 shrink-0" />
      <div className="min-w-0">
        <div className="text-[10px] font-bold uppercase tracking-widest text-firefox-deep/55">{label}</div>
        <div className="text-sm font-semibold text-firefox-deep truncate">{value}{external && href && <ExternalLink size={11} className="inline ml-1 text-firefox-deep/35" />}</div>
      </div>
    </>
  );
  if (href) {
    return <a href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer" : undefined} className="flex items-center gap-2.5 py-1.5 hover:text-firefox-orange transition" data-testid={testid}>{inner}</a>;
  }
  return <div className="flex items-center gap-2.5 py-1.5" data-testid={testid}>{inner}</div>;
}

function RecentList({ title, rows, empty, renderRow }) {
  return (
    <div className="rounded-2xl border border-firefox-deep/10 bg-white">
      <div className="px-4 py-3 border-b border-firefox-deep/10">
        <h3 className="font-display font-bold text-firefox-deep">{title}</h3>
      </div>
      {rows.length === 0 ? (
        <div className="p-6 text-center text-firefox-deep/50 text-sm">{empty}</div>
      ) : (
        <div className="p-2">{rows.map(renderRow)}</div>
      )}
    </div>
  );
}

function ItemTable({ rows, empty, columns, render }) {
  return (
    <div className="rounded-xl border border-firefox-deep/10 bg-white overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-firefox-deep/[0.03] text-firefox-deep/65 text-left">
          <tr>
            {columns.map((c) => <th key={c} className="p-3 font-semibold">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={columns.length} className="p-8 text-center text-firefox-deep/50">{empty}</td></tr>
          ) : rows.map(render)}
        </tbody>
      </table>
    </div>
  );
}
