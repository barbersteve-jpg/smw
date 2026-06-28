import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

export const api = axios.create({
  baseURL: API,
  withCredentials: true,
});

// Bearer fallback (some browsers strip 3rd-party cookies)
api.interceptors.request.use((cfg) => {
  const t = localStorage.getItem("access_token");
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  // Respect explicit X-Tenant-Id from the caller; otherwise default to the
  // active workspace from localStorage. This lets cross-tenant surfaces
  // (e.g. the Schedule edit dialog for a SMW job clicked from the Scoop It
  // workspace) override the active tenant for individual requests.
  if (!cfg.headers["X-Tenant-Id"]) {
    const tid = localStorage.getItem("active_tenant_id");
    if (tid) cfg.headers["X-Tenant-Id"] = tid;
  }
  return cfg;
});

export function formatApiError(detail) {
  if (detail == null) return "Something went wrong. Please try again.";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail))
    return detail
      .map((e) => (e && typeof e.msg === "string" ? e.msg : JSON.stringify(e)))
      .filter(Boolean)
      .join(" ");
  if (detail && typeof detail.msg === "string") return detail.msg;
  return String(detail);
}
