const LOGOS = [
  "Driveway Pros", "Sparkle Wash Co.", "EnviroShine", "RoofRevive", "ClearCoast",
  "BlueWave Cleaning", "ApexJet", "PureSurface", "HydroForce", "Crystal Exteriors",
];

export default function SocialProof() {
  return (
    <section className="border-y border-firefox-deep/10 bg-white">
      <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col md:flex-row items-center gap-6">
        <div className="text-firefox-deep/60 text-sm md:max-w-[200px] shrink-0">
          Trusted by <span className="font-semibold text-firefox-deep">12,000+</span> exterior cleaning crews
        </div>
        <div className="overflow-hidden flex-1 mask-fade">
          <div className="flex animate-marquee whitespace-nowrap gap-12">
            {[...LOGOS, ...LOGOS].map((n, i) => (
              <span key={i} className="text-firefox-deep/40 font-display font-bold text-lg tracking-tight uppercase">
                {n}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
