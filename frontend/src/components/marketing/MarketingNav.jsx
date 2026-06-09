import { Link, useNavigate } from "react-router-dom";
import { Droplets } from "lucide-react";
import { NAV } from "@/constants/testIds";
import { useAuth } from "@/context/AuthContext";

export default function MarketingNav() {
  const { user } = useAuth();
  const nav = useNavigate();
  return (
    <header className="glass-nav sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
        <Link to="/" data-testid={NAV.brand} className="flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-firefox-orange text-white">
            <Droplets size={18} />
          </span>
          <span className="font-display font-extrabold text-xl text-firefox-deep tracking-tight">BlueCollar IQ</span>
        </Link>
        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-firefox-deep/80">
          <a href="#features" data-testid={NAV.features} className="hover:text-firefox-orange transition">Features</a>
          <a href="#pricing" data-testid={NAV.pricing} className="hover:text-firefox-orange transition">Pricing</a>
          <a href="#faq" className="hover:text-firefox-orange transition">FAQ</a>
          <a href="#demo" className="hover:text-firefox-orange transition">Book a demo</a>
        </nav>
        <div className="flex items-center gap-3">
          {user ? (
            <button
              data-testid={NAV.dashboard}
              onClick={() => nav("/dashboard")}
              className="btn-primary px-5 py-2.5 rounded-md text-sm"
            >
              Go to dashboard
            </button>
          ) : (
            <>
              <Link to="/login" data-testid={NAV.login} className="text-sm font-semibold text-firefox-deep hover:text-firefox-orange">
                Log in
              </Link>
              <Link to="/register" data-testid={NAV.signup} className="btn-primary px-5 py-2.5 rounded-md text-sm">
                Start free trial
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
