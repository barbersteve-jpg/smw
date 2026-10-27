import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { api, formatApiError } from "@/lib/api";
import { useTenant } from "@/context/TenantContext";
import { Megaphone, Plus, Send, Trash2, Users, Mail, Eye, X, Loader2, Pencil, CheckCircle2, Circle, AlertCircle } from "lucide-react";

const KIND_OPTIONS = [
  { k: "residential", label: "Residential" },
  { k: "commercial", label: "Commercial" },
  { k: "fleet", label: "Fleet" },
];

const STATUS_STYLE = {
  draft: { color: "bg-firefox-deep/10 text-firefox-deep/70", icon: Circle, label: "Draft" },
  sending: { color: "bg-amber-100 text-amber-700", icon: Loader2, label: "Sending…" },
  sent: { color: "bg-emerald-100 text-emerald-700", icon: CheckCircle2, label: "Sent" },
};

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : "—");

export default function Marketing() {
  const { activeTenantId, activeTenant } = useTenant();
  const isSMW = (activeTenantId || "smw") === "smw";
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);

  const load = async () => {
    try {
      const { data } = await api.get("/marketing/campaigns");
      setCampaigns(data);
    } catch (err) {
      if (err.response?.status === 403) {
        setCampaigns([]);
      } else {
        toast.error(formatApiError(err.response?.data?.detail) || "Could not load campaigns");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // Light polling so "sending → sent" badge flips on screen without a reload.
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTenantId]);

  const onNew = () => { setEditingId(null); setEditorOpen(true); };
  const onEdit = (c) => { setEditingId(c.id); setEditorOpen(true); };

  const onDelete = async (c) => {
    if (!window.confirm(`Delete campaign "${c.name}"? This can't be undone.`)) return;
    try {
      await api.delete(`/marketing/campaigns/${c.id}`);
      toast.success("Campaign deleted");
      load();
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Delete failed");
    }
  };

  if (!isSMW) {
    return (
      <div className="p-10 max-w-xl mx-auto text-center" data-testid="marketing-smw-only">
        <Megaphone className="mx-auto text-firefox-deep/30" size={48} />
        <h1 className="font-display font-extrabold text-2xl text-firefox-deep mt-4">Marketing is SMW-only</h1>
        <p className="text-firefox-deep/60 mt-2">
          Switch to the <b>Simcoe Mobile Wash</b> workspace to create seasonal campaigns.
          Currently in <b>{activeTenant?.name || "another workspace"}</b>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6 max-w-6xl mx-auto" data-testid="marketing-page">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <span className="label-eyebrow text-firefox-orange">Marketing</span>
          <h1 className="font-display font-extrabold text-3xl text-firefox-deep mt-1 flex items-center gap-2">
            <Megaphone className="text-firefox-orange" size={28} /> Seasonal campaigns
          </h1>
          <p className="text-firefox-deep/65 text-sm mt-1">
            Email customers about Fall Clean Up, Spring openings, promo codes — fully CASL-compliant with unsubscribe links baked in.
          </p>
        </div>
        <button onClick={onNew} data-testid="marketing-new-campaign" className="btn-primary px-4 py-2 rounded-md text-sm font-bold inline-flex items-center gap-1.5">
          <Plus size={14} /> New campaign
        </button>
      </div>

      <div className="rounded-2xl border border-firefox-deep/10 bg-white overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-firefox-deep/50">Loading…</div>
        ) : campaigns.length === 0 ? (
          <div className="p-10 text-center">
            <Mail className="mx-auto text-firefox-deep/25" size={40} />
            <p className="mt-3 text-firefox-deep/60 font-semibold">No campaigns yet</p>
            <p className="text-firefox-deep/45 text-sm mt-1">Create your first seasonal deal — it only takes a minute.</p>
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="bg-firefox-deep/[0.04] text-left text-[11px] font-bold uppercase tracking-wider text-firefox-deep/60">
                <th className="px-4 py-3">Campaign</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Audience</th>
                <th className="px-4 py-3 text-right">Sent / Failed</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 w-24"></th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => {
                const s = STATUS_STYLE[c.status] || STATUS_STYLE.draft;
                const Icon = s.icon;
                return (
                  <tr key={c.id} className="border-t border-firefox-deep/10 hover:bg-firefox-deep/[0.02]" data-testid={`marketing-row-${c.id}`}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-firefox-deep">{c.name}</div>
                      <div className="text-xs text-firefox-deep/60 truncate max-w-md">{c.subject}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide px-2 py-1 rounded-full ${s.color}`}>
                        <Icon size={11} className={c.status === "sending" ? "animate-spin" : ""} /> {s.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-firefox-deep font-semibold text-sm">
                      {c.recipient_count ? `${c.recipient_count.toLocaleString()}` : "—"}
                    </td>
                    <td className="px-4 py-3 text-right text-sm">
                      <span className="font-bold text-emerald-600">{(c.sent_count || 0).toLocaleString()}</span>
                      {c.failed_count ? <span className="text-firefox-deep/40"> / <span className="text-rose-600 font-bold">{c.failed_count}</span></span> : null}
                    </td>
                    <td className="px-4 py-3 text-firefox-deep/70 text-sm">{fmtDate(c.sent_at || c.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => onEdit(c)} data-testid={`marketing-edit-${c.id}`} title={c.status === "sent" ? "View details" : "Edit"} className="p-1.5 rounded-md hover:bg-firefox-deep/10 text-firefox-deep/70">
                          <Pencil size={14} />
                        </button>
                        {c.status !== "sending" && (
                          <button onClick={() => onDelete(c)} data-testid={`marketing-delete-${c.id}`} title="Delete" className="p-1.5 rounded-md hover:bg-rose-50 text-rose-500">
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {editorOpen && (
        <CampaignEditor
          id={editingId}
          onClose={(didChange) => {
            setEditorOpen(false);
            if (didChange) load();
          }}
        />
      )}
    </div>
  );
}


function CampaignEditor({ id, onClose }) {
  const isNew = !id;
  const [form, setForm] = useState({
    name: "",
    subject: "",
    preview_text: "",
    body_html: "<h2>Fall is here 🍁</h2>\n<p>Hi {{first_name}}, book a Fall Clean Up before Nov 15 and save 20% on gutter clearing + eavestrough rinse.</p>\n<p><a href=\"https://simcoemobilewash.com/fall-cleanup\" style=\"color:#FF7139;font-weight:700\">Book now &rarr;</a></p>",
    audience: { kinds: ["residential"], exclude_outstanding: true, tags: [] },
    status: "draft",
    recipient_count: 0,
    sent_count: 0,
    failed_count: 0,
  });
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [availableTags, setAvailableTags] = useState([]);

  const locked = form.status === "sent" || form.status === "sending";

  useEffect(() => {
    api.get("/marketing/customer-tags").then((r) => setAvailableTags(r.data.tags || [])).catch(() => {});
    if (!isNew) {
      api.get(`/marketing/campaigns/${id}`)
        .then((r) => setForm({ ...r.data, audience: r.data.audience || { kinds: [], exclude_outstanding: false, tags: [] } }))
        .catch((err) => toast.error(formatApiError(err.response?.data?.detail) || "Could not load campaign"))
        .finally(() => setLoading(false));
    }
  }, [id, isNew]);

  const payload = useMemo(() => ({
    name: form.name,
    subject: form.subject,
    preview_text: form.preview_text,
    body_html: form.body_html,
    audience: form.audience,
  }), [form]);

  const save = async (opts = {}) => {
    if (!form.name.trim() || !form.subject.trim() || !form.body_html.trim()) {
      toast.error("Name, subject, and body are required");
      return null;
    }
    setSaving(true);
    try {
      const res = isNew
        ? await api.post("/marketing/campaigns", payload)
        : await api.put(`/marketing/campaigns/${id}`, payload);
      if (!opts.silent) toast.success(isNew ? "Campaign created" : "Saved");
      return res.data;
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Save failed");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const refreshPreview = async (cid) => {
    setPreviewing(true);
    try {
      const { data } = await api.post(`/marketing/campaigns/${cid}/audience/preview`);
      setPreview(data);
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Could not load audience");
    } finally {
      setPreviewing(false);
    }
  };

  const onPreviewAudience = async () => {
    const saved = await save({ silent: true });
    if (saved) await refreshPreview(saved.id);
  };

  const onTestSend = async () => {
    if (!testEmail.trim() || !testEmail.includes("@")) {
      toast.error("Enter a valid test email first");
      return;
    }
    const saved = await save({ silent: true });
    if (!saved) return;
    setTesting(true);
    try {
      const { data } = await api.post(`/marketing/campaigns/${saved.id}/test-send`, { to: testEmail.trim() });
      if (data.ok) toast.success(`Test sent to ${testEmail.trim()}`);
      else toast.error("Test send failed — check Microsoft Graph config");
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Test send failed");
    } finally {
      setTesting(false);
    }
  };

  const onSend = async () => {
    const saved = await save({ silent: true });
    if (!saved) return;
    const confirmed = window.confirm(
      preview?.count
        ? `Send this campaign to ${preview.count.toLocaleString()} customers?\n\nThis cannot be undone.`
        : "Preview the audience first so you know who you're emailing."
    );
    if (!confirmed) return;
    setSending(true);
    try {
      await api.post(`/marketing/campaigns/${saved.id}/send`);
      toast.success("Campaign queued — emails are being sent in the background");
      onClose(true);
    } catch (err) {
      toast.error(formatApiError(err.response?.data?.detail) || "Send failed");
    } finally {
      setSending(false);
    }
  };

  const toggleKind = (k) => {
    if (locked) return;
    setForm((s) => ({ ...s, audience: { ...s.audience, kinds: s.audience.kinds.includes(k) ? s.audience.kinds.filter(x => x !== k) : [...s.audience.kinds, k] }}));
  };
  const toggleTag = (t) => {
    if (locked) return;
    setForm((s) => ({ ...s, audience: { ...s.audience, tags: s.audience.tags.includes(t) ? s.audience.tags.filter(x => x !== t) : [...s.audience.tags, t] }}));
  };

  return (
    <div className="fixed inset-0 z-[60] bg-firefox-deep/60 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto" data-testid="campaign-editor-overlay">
      <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-firefox-deep/10 my-8" onClick={(e) => e.stopPropagation()} data-testid="campaign-editor">
        <div className="flex items-center justify-between px-6 py-4 border-b border-firefox-deep/10 bg-firefox-deep text-white rounded-t-2xl">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-white/70">{isNew ? "New campaign" : "Edit campaign"}</div>
            <div className="text-lg font-extrabold font-display">{form.name || "Untitled campaign"}</div>
          </div>
          <button onClick={() => onClose(false)} data-testid="campaign-editor-close" className="p-1.5 rounded-md hover:bg-white/10">
            <X size={18} />
          </button>
        </div>

        {loading ? (
          <div className="p-10 text-center text-firefox-deep/50">Loading…</div>
        ) : (
          <div className="p-6 space-y-5">
            {locked && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800 flex items-center gap-2">
                <AlertCircle size={14} /> This campaign has been sent — fields are read-only. Create a new campaign to send again.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-xs font-bold uppercase tracking-wider text-firefox-deep/60">Internal name</span>
                <input disabled={locked} type="text" value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} placeholder="Fall Clean Up 2026" data-testid="campaign-name" className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 focus:border-firefox-orange focus:outline-none text-sm disabled:bg-firefox-deep/[0.04]" />
              </label>
              <label className="block">
                <span className="text-xs font-bold uppercase tracking-wider text-firefox-deep/60">Email subject</span>
                <input disabled={locked} type="text" value={form.subject} onChange={(e) => setForm((s) => ({ ...s, subject: e.target.value }))} placeholder="20% off Fall Clean Up — this week only" data-testid="campaign-subject" className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 focus:border-firefox-orange focus:outline-none text-sm disabled:bg-firefox-deep/[0.04]" />
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-bold uppercase tracking-wider text-firefox-deep/60">
                Preview text <span className="font-normal normal-case tracking-normal text-firefox-deep/40">(inbox snippet shown next to the subject)</span>
              </span>
              <input disabled={locked} type="text" value={form.preview_text || ""} onChange={(e) => setForm((s) => ({ ...s, preview_text: e.target.value }))} placeholder="Get your gutters cleared before snow — limited slots." data-testid="campaign-preview-text" className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 focus:border-firefox-orange focus:outline-none text-sm disabled:bg-firefox-deep/[0.04]" />
            </label>

            <label className="block">
              <span className="text-xs font-bold uppercase tracking-wider text-firefox-deep/60">
                Email body (HTML) <span className="font-normal normal-case tracking-normal text-firefox-deep/40">— unsubscribe footer added automatically</span>
              </span>
              <textarea disabled={locked} rows={10} value={form.body_html} onChange={(e) => setForm((s) => ({ ...s, body_html: e.target.value }))} data-testid="campaign-body" className="mt-1 w-full px-3 py-2 rounded-md border border-firefox-deep/15 focus:border-firefox-orange focus:outline-none text-sm font-mono disabled:bg-firefox-deep/[0.04]" />
              <span className="text-[11px] text-firefox-deep/50 mt-1 block">
                Supports raw HTML. Keep it short — one hero image, one CTA button, one promo code works best.
              </span>
            </label>

            {/* Audience */}
            <div className="rounded-lg border border-firefox-deep/10 p-4 space-y-4 bg-firefox-deep/[0.02]">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-firefox-deep/60">
                <Users size={13} /> Audience filters
              </div>

              <div>
                <div className="text-xs text-firefox-deep/60 mb-2 font-semibold">Customer type</div>
                <div className="flex flex-wrap gap-2">
                  {KIND_OPTIONS.map((k) => {
                    const on = form.audience.kinds.includes(k.k);
                    return (
                      <button key={k.k} type="button" disabled={locked} onClick={() => toggleKind(k.k)}
                        data-testid={`campaign-kind-${k.k}`}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold border transition disabled:opacity-50 ${on ? "bg-firefox-orange text-white border-firefox-orange" : "bg-white text-firefox-deep border-firefox-deep/20 hover:border-firefox-orange/40"}`}>
                        {k.label}
                      </button>
                    );
                  })}
                  <span className="text-xs text-firefox-deep/45 self-center ml-2">
                    {form.audience.kinds.length === 0 ? "(all types)" : ""}
                  </span>
                </div>
              </div>

              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" disabled={locked} checked={form.audience.exclude_outstanding} onChange={(e) => setForm((s) => ({ ...s, audience: { ...s.audience, exclude_outstanding: e.target.checked }}))} data-testid="campaign-exclude-outstanding" className="mt-0.5 h-4 w-4 accent-firefox-orange" />
                <span>
                  <span className="text-sm font-bold text-firefox-deep block">Skip customers with an outstanding balance</span>
                  <span className="text-xs text-firefox-deep/60">Don't market to someone who still owes you money.</span>
                </span>
              </label>

              {availableTags.length > 0 && (
                <div>
                  <div className="text-xs text-firefox-deep/60 mb-2 font-semibold">Match tags (optional — matches ANY)</div>
                  <div className="flex flex-wrap gap-2">
                    {availableTags.map((t) => {
                      const on = form.audience.tags.includes(t);
                      return (
                        <button key={t} type="button" disabled={locked} onClick={() => toggleTag(t)}
                          data-testid={`campaign-tag-${t}`}
                          className={`px-3 py-1 rounded-full text-[11px] font-bold border transition disabled:opacity-50 ${on ? "bg-firefox-blue/15 text-firefox-blue border-firefox-blue" : "bg-white text-firefox-deep/70 border-firefox-deep/15 hover:border-firefox-blue/40"}`}>
                          #{t}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-firefox-deep/10">
                <div className="text-sm">
                  {preview ? (
                    <>
                      <span className="font-extrabold text-firefox-orange text-xl">{preview.count.toLocaleString()}</span>
                      <span className="text-firefox-deep/70 ml-1">customer{preview.count === 1 ? "" : "s"} match</span>
                    </>
                  ) : (
                    <span className="text-firefox-deep/50 text-xs">Click <b>Preview audience</b> to see who'll receive this.</span>
                  )}
                </div>
                <button type="button" onClick={onPreviewAudience} disabled={previewing || saving || locked} data-testid="campaign-preview-audience" className="btn-secondary px-3 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60">
                  {previewing ? <Loader2 size={12} className="animate-spin" /> : <Eye size={12} />} Preview audience
                </button>
              </div>

              {preview?.sample?.length > 0 && (
                <div className="rounded-md bg-white border border-firefox-deep/10 p-3 text-xs text-firefox-deep/70">
                  <div className="font-bold text-firefox-deep/60 mb-1">First {preview.sample.length} recipients:</div>
                  <ul className="space-y-0.5">
                    {preview.sample.map((r) => (
                      <li key={r.id}><span className="text-firefox-deep font-semibold">{r.name}</span> · {r.email}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Test send */}
            {!locked && (
              <div className="rounded-lg border border-firefox-deep/10 p-4 bg-white">
                <div className="text-xs font-bold uppercase tracking-wider text-firefox-deep/60 mb-2 flex items-center gap-1.5">
                  <Mail size={13} /> Test send
                </div>
                <div className="flex items-center gap-2">
                  <input type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="your@email.com" data-testid="campaign-test-email" className="flex-1 px-3 py-2 rounded-md border border-firefox-deep/15 focus:border-firefox-orange focus:outline-none text-sm" />
                  <button type="button" onClick={onTestSend} disabled={testing || saving} data-testid="campaign-test-send" className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60">
                    {testing ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Send test
                  </button>
                </div>
                <div className="text-[11px] text-firefox-deep/50 mt-1.5">Sends ONE email to the address above — no customers notified.</div>
              </div>
            )}

            {/* Sent stats (if sent) */}
            {form.status === "sent" && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 grid grid-cols-3 gap-3 text-center">
                <div><div className="text-2xl font-extrabold text-emerald-600">{form.recipient_count || 0}</div><div className="text-xs text-firefox-deep/60">Recipients</div></div>
                <div><div className="text-2xl font-extrabold text-emerald-600">{form.sent_count || 0}</div><div className="text-xs text-firefox-deep/60">Delivered</div></div>
                <div><div className="text-2xl font-extrabold text-rose-500">{form.failed_count || 0}</div><div className="text-xs text-firefox-deep/60">Failed</div></div>
              </div>
            )}
          </div>
        )}

        <div className="px-6 py-4 border-t border-firefox-deep/10 bg-firefox-deep/[0.02] flex items-center justify-between gap-2 rounded-b-2xl">
          <button type="button" onClick={() => onClose(false)} className="px-3 py-2 rounded-md text-xs font-bold text-firefox-deep/70 hover:text-firefox-deep">
            Close
          </button>
          {!locked && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => save().then((r) => r && onClose(true))} disabled={saving || sending} data-testid="campaign-save" className="btn-secondary px-3 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60">
                {saving ? <Loader2 size={12} className="animate-spin" /> : null} Save draft
              </button>
              <button type="button" onClick={onSend} disabled={saving || sending} data-testid="campaign-send-all" className="btn-primary px-4 py-2 rounded-md text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60">
                {sending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} {sending ? "Queueing…" : "Send to all"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
