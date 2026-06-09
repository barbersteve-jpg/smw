import { Droplets } from "lucide-react";

export default function Footer() {
  return (
    <footer className="bg-firefox-deep text-white">
      <div className="max-w-7xl mx-auto px-6 py-16 grid grid-cols-2 md:grid-cols-5 gap-8">
        <div className="col-span-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-firefox-orange">
              <Droplets size={18} />
            </span>
            <span className="font-display font-extrabold text-xl">BlueCollar IQ</span>
          </div>
          <p className="mt-5 text-white/65 max-w-sm text-sm leading-relaxed">
            The operating system for exterior cleaning crews. Quote. Schedule. Get paid. Repeat.
          </p>
        </div>

        {[
          { h: "Product", links: ["Features", "Pricing", "Integrations", "Changelog"] },
          { h: "Resources", links: ["Help center", "Pricing calculator", "API docs", "Status"] },
          { h: "Company", links: ["About", "Careers", "Contact", "Press"] },
        ].map((col) => (
          <div key={col.h}>
            <div className="label-eyebrow text-white/60 mb-4">{col.h}</div>
            <ul className="space-y-2 text-sm text-white/80">
              {col.links.map((l) => (
                <li key={l}><a href="#" className="hover:text-firefox-orange transition">{l}</a></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-col sm:flex-row justify-between text-xs text-white/55">
          <span>© {new Date().getFullYear()} BlueCollar IQ. All rights reserved.</span>
          <span>Built for crews who get their hands wet.</span>
        </div>
      </div>
    </footer>
  );
}
