import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

const TenantContext = createContext({
  tenants: [],
  activeTenant: null,
  activeTenantId: null,
  loading: true,
  switchTenant: () => {},
  reload: () => {},
});

const ACTIVE_KEY = "active_tenant_id";

export function TenantProvider({ children }) {
  const { user } = useAuth();
  const [tenants, setTenants] = useState([]);
  const [activeTenantId, setActiveTenantId] = useState(() => localStorage.getItem(ACTIVE_KEY) || null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!user) {
      setTenants([]);
      setActiveTenantId(null);
      return;
    }
    setLoading(true);
    try {
      const { data } = await api.get("/tenants");
      setTenants(data || []);
      const stored = localStorage.getItem(ACTIVE_KEY);
      const userActive = user?.active_tenant_id;
      const fallback = (data && data[0] && data[0].id) || "smw";
      const chosen = [stored, userActive, fallback].find((t) => t && data.some((x) => x.id === t)) || fallback;
      setActiveTenantId(chosen);
      localStorage.setItem(ACTIVE_KEY, chosen);
    } catch {
      // ignore — user may not be authenticated yet
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { reload(); }, [reload]);

  const switchTenant = useCallback(async (tid) => {
    if (!tid || tid === activeTenantId) return;
    setActiveTenantId(tid);
    localStorage.setItem(ACTIVE_KEY, tid);
    try {
      await api.put("/users/me/active-tenant", { tenant_id: tid });
    } catch {
      // non-fatal — header-based scoping continues to work even if persistence fails
    }
    // Full reload so every dashboard page refetches under the new tenant.
    // Cheaper than touching every list page; switch is rare.
    window.location.reload();
  }, [activeTenantId]);

  const activeTenant = tenants.find((t) => t.id === activeTenantId) || null;

  return (
    <TenantContext.Provider value={{ tenants, activeTenant, activeTenantId, loading, switchTenant, reload }}>
      {children}
    </TenantContext.Provider>
  );
}

export const useTenant = () => useContext(TenantContext);
