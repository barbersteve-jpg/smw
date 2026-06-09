import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/context/AuthContext";
import { Toaster } from "@/components/ui/sonner";

import Landing from "@/pages/Landing";
import Login from "@/pages/Login";
import Register from "@/pages/Register";
import ProtectedRoute from "@/components/ProtectedRoute";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import Overview from "@/pages/dashboard/Overview";
import Customers from "@/pages/dashboard/Customers";
import Jobs from "@/pages/dashboard/Jobs";
import Quotes from "@/pages/dashboard/Quotes";
import Invoices from "@/pages/dashboard/Invoices";
import Schedule from "@/pages/dashboard/Schedule";
import Billing from "@/pages/dashboard/Billing";
import Leads from "@/pages/dashboard/Leads";
import Settings from "@/pages/dashboard/Settings";

function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            <Route element={<ProtectedRoute />}>
              <Route path="/dashboard" element={<DashboardLayout />}>
                <Route index element={<Overview />} />
                <Route path="leads" element={<Leads />} />
                <Route path="customers" element={<Customers />} />
                <Route path="jobs" element={<Jobs />} />
                <Route path="quotes" element={<Quotes />} />
                <Route path="invoices" element={<Invoices />} />
                <Route path="schedule" element={<Schedule />} />
                <Route path="billing" element={<Billing />} />
                <Route path="settings" element={<Settings />} />
              </Route>
            </Route>
          </Routes>
          <Toaster richColors position="top-right" />
        </AuthProvider>
      </BrowserRouter>
    </div>
  );
}

export default App;
