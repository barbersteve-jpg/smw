import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

const FAQ = [
  { q: "What areas do you service?",
    a: "All of Simcoe County and cottage country — including Barrie, Innisfil, Bradford, Orillia, Wasaga Beach, Collingwood, Midland, Penetanguishene, Gravenhurst, Alliston, Tecumseth, Georgina and more. If you don't see your town listed, call us." },
  { q: "Hot water vs cold water — does it matter?",
    a: "Yes. Hot water dissolves grease, oil, salt film and bug residue much faster than cold. We bring industrial hot-water units to every job — that's our edge for fleet, equipment and concrete." },
  { q: "Do I need to be home?",
    a: "Usually no. For most residential and commercial jobs we just need access to the property and outdoor area. We can quote, schedule and invoice without you having to be on site." },
  { q: "Can I set up recurring service?",
    a: "Absolutely — most of our commercial customers book weekly, bi-weekly or monthly visits. We schedule it once and you never have to think about it again." },
  { q: "Do you bring your own water?",
    a: "Yes. Our trucks carry water tanks, hot-water burners, generators and waste recovery — fully mobile, no hookups required." },
  { q: "Do you work in winter?",
    a: "We do — within reason. We specialize in de-icing weigh scales and thawing frozen drains, pipes and underground conduits. Call us when the cold hits something it shouldn't." },
  { q: "How do I get a quote?",
    a: "Call 705-431-6653 or use the quote form on this page. We typically reply within 1 business day. For urgent or after-hours work, please call." },
];

export default function FAQSection() {
  return (
    <section id="faq" className="py-24 bg-white border-t border-firefox-deep/10">
      <div className="max-w-4xl mx-auto px-6">
        <span className="label-eyebrow text-firefox-blue">FAQ</span>
        <h2 className="font-display font-black text-4xl sm:text-5xl text-firefox-deep mt-3">Questions, answered.</h2>

        <div className="mt-12">
          <Accordion type="single" collapsible className="space-y-3">
            {FAQ.map((f, i) => (
              <AccordionItem key={i} value={`item-${i}`} className="rounded-xl border border-firefox-deep/10 px-5 bg-background">
                <AccordionTrigger className="text-left font-display font-bold text-firefox-deep hover:no-underline py-5">
                  {f.q}
                </AccordionTrigger>
                <AccordionContent className="text-firefox-deep/75 leading-relaxed pb-5">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </div>
    </section>
  );
}
