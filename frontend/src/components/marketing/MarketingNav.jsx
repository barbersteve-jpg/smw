import { Link, useNavigate } from "react-router-dom";
import { Phone, Droplets } from "lucide-react";
import { NAV } from "@/constants/testIds";
import { BIZ } from "@/constants/business";
import { useAuth } from "@/context/AuthContext";

export default function MarketingNav() {
  const { user } = useAuth();
  const nav = useNavigate();
  return (
    <header className="glass-nav sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
        <Link to="/" data-testid={NAV.brand} className="flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-firefox-orange text-white">
            <Droplets size={18} />
          </span>
          <div className="leading-tight">
            <div className="font-display font-extrabold text-lg text-firefox-deep tracking-tight">
              {BIZ.name}
            </div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-firefox-blue font-semibold">
              Serving Simcoe County since {BIZ.servingSince}
            </div>
          </div>
        </Link>
        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-firefox-deep/80">
          <a href="#services" data-testid={NAV.features} className="hover:text-firefox-orange transition">Services</a>
          <a href="#area" data-testid={NAV.pricing} className="hover:text-firefox-orange transition">Service area</a>
          <a href="#reviews" className="hover:text-firefox-orange transition">Reviews</a>
          <a href="#faq" className="hover:text-firefox-orange transition">FAQ</a>
          <a href="#quote" className="hover:text-firefox-orange transition">Get a quote</a>
        </nav>
        <div className="flex items-center gap-3">
          <a
            href={BIZ.phoneHref}
            className="hidden sm:inline-flex items-center gap-2 text-sm font-bold text-firefox-deep hover:text-firefox-orange"
          >
            <Phone size={16} className="text-firefox-orange" />
            {BIZ.phone}
          </a>
          {user ? (
            <button
              data-testid={NAV.dashboard}
              onClick={() => nav("/dashboard")}
              className="btn-primary px-4 py-2.5 rounded-md text-sm"
            >
              Dashboard
            </button>
          ) : (
            <a href="#quote" data-testid={NAV.signup} className="btn-primary px-4 py-2.5 rounded-md text-sm">
              Get a free quote
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
