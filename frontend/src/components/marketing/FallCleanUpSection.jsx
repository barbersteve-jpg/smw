import { ArrowRight, CheckCircle2, Clock, Leaf, Sparkles } from "lucide-react";

/**
 * Seasonal Fall Clean Up upsell card — sits on the homepage between the
 * hero + service-area marquee and the pressure-washing feature bento so
 * casual visitors also see it (nav link alone loses ~60% of them).
 *
 * Green treatment to distinguish "Simcoe Clean" from the orange
 * pressure-washing brand identity; logo image is the Simcoe Clean mark.
 */
export default function FallCleanUpSection() {
  return (
    <section
      className="relative overflow-hidden"
      style={{ background: "linear-gradient(180deg, #F5FBF6 0%, #FFFFFF 100%)" }}
      data-testid="fall-cleanup-section"
    >
      <div className="max-w-7xl mx-auto px-6 py-20">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          {/* LEFT — copy */}
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-green-100 text-green-800 text-[11px] font-bold uppercase tracking-widest mb-4">
              <Leaf size={12} /> New service · Fall 2026
            </div>
            <h2 className="font-display font-black text-4xl sm:text-5xl leading-tight text-firefox-deep mb-4">
              Rake. Trim.<br />
              <span style={{ color: "#16a34a" }}>Winter-ready.</span>
            </h2>
            <p className="text-firefox-deep/70 text-lg mb-6 leading-relaxed">
              While the truck&apos;s in your driveway anyway — book a full fall
              clean-up. Leaves gone, beds trimmed, gutters flushed, yard prepped
              before the snow flies.
            </p>

            <ul className="space-y-2.5 mb-8">
              {[
                "Leaf raking & mulching, garden beds & fence lines",
                "Hedge trimming + light tree pruning",
                "Optional gutter clear, aeration & winter fertilizer",
                "Yard waste bagged & set at the curb",
              ].map((t) => (
                <li key={t} className="flex items-start gap-2.5 text-firefox-deep/85">
                  <CheckCircle2 size={18} className="mt-0.5 flex-none" style={{ color: "#16a34a" }} />
                  <span>{t}</span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center gap-3">
              <a
                href="/fall-cleanup"
                data-testid="fall-cleanup-section-cta"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-md text-white font-black shadow-lg transition"
                style={{ backgroundColor: "#16a34a", boxShadow: "0 12px 28px -12px rgba(22,163,74,0.6)" }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#15803d")}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#16a34a")}
              >
                Book Fall Clean Up <ArrowRight size={16} />
              </a>
              <div className="inline-flex items-center gap-1.5 text-red-600 text-xs font-bold uppercase tracking-widest">
                <Clock size={12} /> Spots filling up fast
              </div>
            </div>
          </div>

          {/* RIGHT — visual card */}
          <div className="relative">
            <div className="relative bg-white rounded-3xl shadow-2xl border border-green-100 p-8 sm:p-10">
              <img
                src="/images/simcoe-clean-logo.webp"
                alt="Simcoe Clean"
                className="w-40 h-40 sm:w-48 sm:h-48 mx-auto mb-4 object-contain"
                data-testid="fall-cleanup-section-logo"
              />

              <div className="grid grid-cols-2 gap-3 mt-6">
                {[
                  { name: "Standard Fall Tidy", price: "$150–$450", icon: Leaf },
                  { name: "Premium Winter Prep", price: "$275–$750+", icon: Sparkles, best: true },
                ].map((p) => {
                  const Icon = p.icon;
                  return (
                    <div
                      key={p.name}
                      className={`rounded-2xl p-4 border-2 ${p.best ? "border-green-400" : "border-slate-200"}`}
                      style={p.best ? { backgroundColor: "#f0fdf4" } : {}}
                    >
                      <div
                        className="w-9 h-9 rounded-full flex items-center justify-center mb-2 text-white"
                        style={{ backgroundColor: p.best ? "#16a34a" : "#94a3b8" }}
                      >
                        <Icon size={16} />
                      </div>
                      <div className="font-extrabold text-sm text-firefox-deep leading-tight">{p.name}</div>
                      <div
                        className="text-xs font-bold mt-1"
                        style={{ color: p.best ? "#16a34a" : "#64748b" }}
                      >
                        {p.price}
                      </div>
                      {p.best && (
                        <div className="text-[9px] font-bold uppercase tracking-widest mt-2 text-green-700">
                          Best value
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-firefox-deep/50 text-center mt-4">
                Ranges by property size · final quote confirmed by phone
              </p>
            </div>

            {/* Subtle decorative leaves */}
            <div
              aria-hidden
              className="absolute -top-4 -right-4 w-24 h-24 rounded-full opacity-20 blur-2xl"
              style={{ backgroundColor: "#22c55e" }}
            />
            <div
              aria-hidden
              className="absolute -bottom-6 -left-6 w-32 h-32 rounded-full opacity-15 blur-3xl"
              style={{ backgroundColor: "#16a34a" }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
