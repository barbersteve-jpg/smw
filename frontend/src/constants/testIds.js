export const HOME = {
  emergentLink: "home-emergent-link",
};

export const NAV = {
  brand: "nav-brand",
  login: "nav-login-link",
  signup: "nav-signup-link",
  features: "nav-features-link",
  pricing: "nav-pricing-link",
  dashboard: "nav-dashboard-link",
};

export const HERO = {
  cta: "hero-cta-button",
  demoCta: "hero-demo-cta-button",
};

export const PRICING = {
  card: (id) => `pricing-card-${id}`,
  cta: (id) => `pricing-cta-${id}`,
};

export const AUTH = {
  emailInput: "auth-email-input",
  passwordInput: "auth-password-input",
  nameInput: "auth-name-input",
  businessInput: "auth-business-input",
  submitBtn: "auth-submit-button",
  toggleLink: "auth-toggle-link",
  logoutBtn: "auth-logout-button",
};

export const DASH = {
  sidebarLink: (k) => `dash-sidebar-${k}`,
  newCustomerBtn: "dash-new-customer-btn",
  newJobBtn: "dash-new-job-btn",
  newQuoteBtn: "dash-new-quote-btn",
  newInvoiceBtn: "dash-new-invoice-btn",
  saveBtn: "dash-save-btn",
  deleteBtn: (id) => `dash-delete-${id}`,
  editBtn: (id) => `dash-edit-${id}`,
  upgradeBtn: (id) => `dash-upgrade-${id}`,
};

export const PUBLIC = {
  demoForm: "public-demo-form",
  demoSubmit: "public-demo-submit",
};
