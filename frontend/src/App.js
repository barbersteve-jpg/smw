import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { AuthProvider } from "@/context/AuthContext";
import { TenantProvider } from "@/context/TenantContext";
import { Toaster } from "@/components/ui/sonner";

import Landing from "@/pages/Landing";
import Quote from "@/pages/Quote";
import SmwQuoteSimple from "@/pages/SmwQuoteSimple";
import FallCleanUp from "@/pages/FallCleanUp";
import ScoopitLanding from "@/pages/scoopit/ScoopitLanding";
import ScoopitQuote from "@/pages/scoopit/ScoopitQuote";
import ScoopitCityPage from "@/pages/scoopit/ScoopitCityPage";
import { SCOOPIT_CITIES } from "@/constants/scoopitCities";
import { getActiveSite } from "@/lib/site";
import { TechLogin, TechToday, TechJobDetail } from "@/pages/tech/TechApp";
import QuoteApprove from "@/pages/QuoteApprove";
import Invoice from "@/pages/Invoice";
import InvoiceSuccess from "@/pages/InvoiceSuccess";
import FormFiller from "@/pages/FormFiller";
import PublicEstimate from "@/pages/PublicEstimate";
import Login from "@/pages/Login";
import Register from "@/pages/Register";
import CityPage from "@/pages/CityPage";
import { getAllCityPages } from "@/constants/cities";
import { Navigate } from "react-router-dom";
import ProtectedRoute from "@/components/ProtectedRoute";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import Overview from "@/pages/dashboard/Overview";
import Customers from "@/pages/dashboard/Customers";
import CustomerProfile from "@/pages/dashboard/CustomerProfile";
import Jobs from "@/pages/dashboard/Jobs";
import Invoices from "@/pages/dashboard/Invoices";
import InvoiceEditor from "@/pages/dashboard/InvoiceEditor";
import Schedule from "@/pages/dashboard/Schedule";
import Billing from "@/pages/dashboard/Billing";
import ScoopitBilling from "@/pages/dashboard/ScoopitBilling";
import SubscribeThanks from "@/pages/SubscribeThanks";
import Leads from "@/pages/dashboard/Leads";
import PricingAdmin from "@/pages/dashboard/PricingAdmin";
import Staff from "@/pages/dashboard/Staff";
import Settings from "@/pages/dashboard/Settings";
import Forms from "@/pages/dashboard/Forms";
import Items from "@/pages/dashboard/Items";
import { EstimatesList, EstimateEditor } from "@/pages/dashboard/Estimates";
import Partners from "@/pages/dashboard/Partners";
import PhoneQuote from "@/pages/dashboard/PhoneQuote";
import PartnerRateCard from "@/pages/PartnerRateCard";
import Analytics from "@/pages/dashboard/Analytics";
import ShareLinks from "@/pages/dashboard/ShareLinks";
import DiscountCodes from "@/pages/dashboard/DiscountCodes";
import Marketing from "@/pages/dashboard/Marketing";
import AnalyticsProvider from "@/components/AnalyticsProvider";

function App() {
  return (
    <div className="App">
      <HelmetProvider>
      <BrowserRouter>
        <AuthProvider>
          <TenantProvider>
          <AnalyticsProvider />
          <Routes>
            <Route path="/" element={getActiveSite().slug === "scoopit" ? <ScoopitLanding /> : <Landing />} />
            <Route path="/quote" element={getActiveSite().slug === "scoopit" ? <ScoopitQuote /> : <SmwQuoteSimple />} />
            <Route path="/fall-cleanup" element={<FallCleanUp />} />
            <Route path="/quote/full" element={<Quote />} />
            <Route path="/quote/approve/:id" element={<QuoteApprove />} />
            <Route path="/invoice/:id" element={<Invoice />} />
            <Route path="/invoice/:id/success" element={<InvoiceSuccess />} />
            <Route path="/subscribe/thanks" element={<SubscribeThanks />} />
            <Route path="/subscribe/cancelled" element={<SubscribeThanks />} />
            <Route path="/forms" element={<FormFiller />} />
            <Route path="/estimate/:id" element={<PublicEstimate />} />
            <Route path="/partners/:slug" element={<PartnerRateCard />} />
            <Route path="/tech/login" element={<TechLogin />} />
            <Route path="/tech/today" element={<TechToday />} />
            <Route path="/tech/jobs/:id" element={<TechJobDetail />} />
            <Route path="/tech" element={<TechLogin />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            {getAllCityPages().map((c) => (
              <Route key={c.slug} path={`/power-washing-${c.slug}`} element={<CityPage staticSlug={c.slug} />} />
            ))}
            {SCOOPIT_CITIES.map((c) => (
              <Route key={`scoopit-${c.slug}`} path={`/dog-waste-removal-${c.slug}`} element={<ScoopitCityPage staticSlug={c.slug} />} />
            ))}

            <Route element={<ProtectedRoute />}>
              <Route path="/dashboard" element={<DashboardLayout />}>
                <Route index element={<Overview />} />
                <Route path="leads" element={<Leads />} />
                <Route path="customers" element={<Customers />} />
                <Route path="customers/:id" element={<CustomerProfile />} />
                <Route path="jobs" element={<Jobs />} />
                <Route path="invoices" element={<Invoices />} />
                <Route path="invoices/new" element={<InvoiceEditor />} />
                <Route path="invoices/:id/edit" element={<InvoiceEditor />} />
                <Route path="items" element={<Items />} />
                <Route path="estimates" element={<EstimatesList />} />
                <Route path="estimates/new" element={<EstimateEditor />} />
                <Route path="estimates/:id" element={<EstimateEditor />} />
                <Route path="forms" element={<Forms />} />
                <Route path="schedule" element={<Schedule />} />
                <Route path="billing" element={<Billing />} />
                <Route path="monthly-billing" element={<ScoopitBilling />} />
                <Route path="pricing" element={<PricingAdmin />} />
                <Route path="staff" element={<Staff />} />
                <Route path="partners" element={<Partners />} />
                <Route path="phone-quote" element={<PhoneQuote />} />
                <Route path="analytics" element={<Analytics />} />
                <Route path="share-links" element={<ShareLinks />} />
                <Route path="discount-codes" element={<DiscountCodes />} />
                <Route path="marketing" element={<Marketing />} />
                <Route path="settings" element={<Settings />} />
              </Route>
            </Route>
            {/* Global catch-all: unknown URL → home (covers /power-washing-{unknown-slug} too). */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <Toaster richColors position="top-right" />
          </TenantProvider>
        </AuthProvider>
      </BrowserRouter>
      </HelmetProvider>
    </div>
  );
}

export default App;
