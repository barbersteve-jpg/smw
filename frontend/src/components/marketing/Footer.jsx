import { Droplets, Phone, Mail, Clock, MapPin } from "lucide-react";
import { Link } from "react-router-dom";
import { BIZ } from "@/constants/business";

export default function Footer() {
  return (
    <footer className="bg-firefox-deep text-white">
      <div className="max-w-7xl mx-auto px-6 py-16 grid grid-cols-1 md:grid-cols-5 gap-10">
        <div className="md:col-span-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-firefox-orange">
              <Droplets size={18} />
            </span>
            <div>
              <div className="font-display font-extrabold text-xl">{BIZ.name}</div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-firefox-orange font-semibold">Since {BIZ.servingSince}</div>
            </div>
          </div>
          <p className="mt-5 text-white/65 max-w-sm text-sm leading-relaxed">
            Hot &amp; cold water pressure washing for residential, commercial, fleet and equipment across {BIZ.serviceCounties}.
          </p>
        </div>

        <div>
          <div className="label-eyebrow text-white/60 mb-4">Contact</div>
          <ul className="space-y-3 text-sm text-white/85">
            <li className="flex items-start gap-2"><Phone size={14} className="text-firefox-orange mt-0.5" /><a href={BIZ.phoneHref} className="hover:text-firefox-orange">{BIZ.phone}</a></li>
            <li className="flex items-start gap-2"><Mail size={14} className="text-firefox-orange mt-0.5" /><a href={`mailto:${BIZ.email}`} className="hover:text-firefox-orange break-all">{BIZ.email}</a></li>
            <li className="flex items-start gap-2"><Clock size={14} className="text-firefox-orange mt-0.5" /><span>Mon–Fri 7am–6pm<br /><span className="text-white/55 text-xs">After-hours by appointment</span></span></li>
          </ul>
        </div>

        <div className="md:col-span-2">
          <div className="label-eyebrow text-white/60 mb-4">Service area</div>
          <ul className="grid grid-cols-2 gap-y-1.5 gap-x-4 text-sm text-white/80">
            {BIZ.cities.map((c) => (
              <li key={c} className="flex items-center gap-2"><MapPin size={12} className="text-firefox-orange/80" />{c}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-xs text-white/55">
          <span>© {new Date().getFullYear()} {BIZ.name}. All rights reserved.</span>
          <div className="flex items-center gap-5">
            <a href="#services" className="hover:text-firefox-orange">Services</a>
            <a href="#area" className="hover:text-firefox-orange">Service area</a>
            <a href="#quote" className="hover:text-firefox-orange">Get a quote</a>
            <Link to="/login" className="hover:text-firefox-orange">Owner login</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
