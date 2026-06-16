import { useState } from "react";
import { Check, ChevronDown, Building2, Plus } from "lucide-react";
import { useTenant } from "@/context/TenantContext";

export default function TenantSwitcher({ onAddCompany }) {
  const { tenants, activeTenant, switchTenant } = useTenant();
  const [open, setOpen] = useState(false);

  if (!tenants || tenants.length === 0) return null;

  return (
    <div className="relative" data-testid="tenant-switcher">
      <button
        type="button"
        onClick={() => setOpen((s) => !s)}
        data-testid="tenant-switcher-trigger"
        className="w-full text-left rounded-md bg-white/5 hover:bg-white/10 transition px-3 py-2.5 flex items-center gap-2.5"
      >
        {activeTenant?.logo_url ? (
          <img src={activeTenant.logo_url} alt="" className="w-7 h-7 rounded-md object-cover bg-white/10 shrink-0" />
        ) : (
          <div className="w-7 h-7 rounded-md bg-firefox-orange/30 text-firefox-orange flex items-center justify-center shrink-0">
            <Building2 size={14} />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="text-[10px] text-white/55 uppercase tracking-widest font-bold leading-none">Workspace</div>
          <div className="text-sm font-bold text-white truncate mt-0.5">{activeTenant?.name || "Select…"}</div>
        </div>
        <ChevronDown size={14} className={`text-white/55 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div
            data-testid="tenant-switcher-menu"
            className="absolute left-0 right-0 mt-1.5 z-40 rounded-lg border border-firefox-deep/10 bg-white shadow-lg overflow-hidden"
          >
            {tenants.map((t) => {
              const isActive = t.id === activeTenant?.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`tenant-option-${t.id}`}
                  onClick={() => { switchTenant(t.id); setOpen(false); }}
                  className={`w-full px-3 py-2.5 flex items-center gap-2.5 text-left transition ${isActive ? "bg-firefox-orange/10" : "hover:bg-firefox-deep/[0.04]"}`}
                >
                  {t.logo_url ? (
                    <img src={t.logo_url} alt="" className="w-7 h-7 rounded-md object-cover bg-firefox-deep/[0.05] shrink-0" />
                  ) : (
                    <div className="w-7 h-7 rounded-md bg-firefox-blue/15 text-firefox-blue flex items-center justify-center shrink-0">
                      <Building2 size={14} />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-firefox-deep truncate">{t.name}</div>
                    <div className="text-[11px] text-firefox-deep/55 truncate">{t.tagline || t.slug}</div>
                  </div>
                  {isActive && <Check size={14} className="text-firefox-orange shrink-0" />}
                </button>
              );
            })}
            {onAddCompany && (
              <button
                type="button"
                data-testid="tenant-add-btn"
                onClick={() => { onAddCompany(); setOpen(false); }}
                className="w-full px-3 py-2.5 flex items-center gap-2 border-t border-firefox-deep/10 text-firefox-orange font-bold text-sm hover:bg-firefox-orange/[0.06] transition"
              >
                <Plus size={14} /> Add new company
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
