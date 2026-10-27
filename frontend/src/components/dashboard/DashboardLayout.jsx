import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { LayoutDashboard, Users, Briefcase, Receipt, CalendarDays, CreditCard, Settings, LogOut, Droplets, Inbox, Tag, HardHat, ClipboardList, Package, ScrollText, Handshake, Phone, LineChart, Share2, BadgePercent, Megaphone } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { DASH, AUTH } from "@/constants/testIds";
import { Toaster } from "@/components/ui/sonner";
import BrandMark from "@/components/BrandMark";
import TenantSwitcher from "@/components/dashboard/TenantSwitcher";
import { useTenant } from "@/context/TenantContext";

const NAV = [
  { to: "/dashboard", end: true, label: "Overview", icon: LayoutDashboard, key: "overview" },
  { to: "/dashboard/leads", label: "Leads", icon: Inbox, key: "leads" },
  { to: "/dashboard/phone-quote", label: "Phone Quote", icon: Phone, key: "phone-quote" },
  { to: "/dashboard/customers", label: "Customers", icon: Users, key: "customers" },
  { to: "/dashboard/jobs", label: "Work Orders", icon: Briefcase, key: "jobs" },
  { to: "/dashboard/staff", label: "Staff", icon: HardHat, key: "staff" },
  { to: "/dashboard/invoices", label: "Invoices", icon: Receipt, key: "invoices" },
  { to: "/dashboard/estimates", label: "Estimates", icon: ScrollText, key: "estimates" },
  { to: "/dashboard/items", label: "Items", icon: Package, key: "items" },
  { to: "/dashboard/forms", label: "Forms", icon: ClipboardList, key: "forms" },
  { to: "/dashboard/schedule", label: "Schedule", icon: CalendarDays, key: "schedule" },
  { to: "/dashboard/billing", label: "Billing", icon: CreditCard, key: "billing" },
  { to: "/dashboard/pricing", label: "Quote Pricing", icon: Tag, key: "pricing" },
  { to: "/dashboard/partners", label: "Partners", icon: Handshake, key: "partners" },
  { to: "/dashboard/analytics", label: "Analytics", icon: LineChart, key: "analytics" },
  { to: "/dashboard/share-links", label: "Share Links", icon: Share2, key: "share-links" },
  { to: "/dashboard/discount-codes", label: "Promo Codes", icon: BadgePercent, key: "discount-codes" },
  { to: "/dashboard/marketing", label: "Marketing", icon: Megaphone, key: "marketing", smwOnly: true },
  { to: "/dashboard/settings", label: "Settings", icon: Settings, key: "settings" },
];

export default function DashboardLayout() {
  const { user, logout } = useAuth();
  const { activeTenant } = useTenant();
  const nav = useNavigate();

  const onLogout = async () => {
    await logout();
    nav("/");
  };

  return (
    <div className="min-h-screen bg-background flex">
      <aside className="w-64 shrink-0 bg-firefox-deep text-white flex flex-col sticky top-0 h-screen">
        <div className="px-5 py-5 flex items-center gap-3 border-b border-white/10">
          <BrandMark size={40} />
          <span className="font-display font-extrabold text-base leading-tight">{activeTenant?.name || "Workspace"}</span>
        </div>
        <div className="px-3 pt-3">
          <TenantSwitcher onAddCompany={() => nav("/dashboard/settings?add_company=1")} />
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-auto">
          {[...NAV.slice(0, 8),
            ...(activeTenant?.id === "scoopit" ? [{ to: "/dashboard/monthly-billing", label: "Monthly Billing", icon: CreditCard, key: "monthly-billing" }] : []),
            ...NAV.slice(8)]
            .filter((n) => !n.smwOnly || (activeTenant?.id || "smw") === "smw")
            .map((n) => (
            <NavLink
              key={n.key}
              to={n.to}
              end={n.end}
              data-testid={DASH.sidebarLink(n.key)}
              className={({ isActive }) => `sidebar-link ${isActive ? "active" : ""}`}
            >
              <n.icon size={16} /> {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="px-3 py-4 border-t border-white/10">
          <div className="px-2 mb-3">
            <div className="text-xs text-white/55 uppercase tracking-widest">Signed in</div>
            <div className="text-sm font-semibold truncate">{user?.name || user?.email}</div>
            <div className="text-xs text-white/60 truncate">{user?.business_name || user?.email}</div>
          </div>
          <button data-testid={AUTH.logoutBtn} onClick={onLogout} className="sidebar-link w-full">
            <LogOut size={16} /> Log out
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0">
        <Outlet />
        <Toaster richColors position="top-right" />
      </main>
    </div>
  );
}
