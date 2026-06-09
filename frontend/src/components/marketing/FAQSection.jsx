import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

const FAQ = [
  { q: "Is BlueCollar IQ only for pressure washing?",
    a: "It's purpose-built for exterior cleaning — pressure washing, soft wash, roof cleaning, gutter clearing, window washing, and concrete. The templates, line items, and surface-area quoting are tuned for these jobs." },
  { q: "Can I import my customer list?",
    a: "Yes. Drop in a CSV from QuickBooks, Excel, Housecall Pro, Jobber, etc., and we'll auto-map fields. Most onboardings finish in under 30 minutes." },
  { q: "Do my customers need an app?",
    a: "Never. They get plain SMS and email. Quotes are e-signed in the browser, payment is a tap, and on-the-way texts come from your business number." },
  { q: "How do payments work?",
    a: "We use Stripe under the hood. Tap-to-pay on a phone, card on file, ACH, or text-to-pay links. Funds hit your bank in 1–2 business days." },
  { q: "What about taxes and bookkeeping?",
    a: "Export to QuickBooks Online, Xero, or CSV. Each invoice line carries your jurisdiction's tax rules automatically." },
  { q: "Is there a contract?",
    a: "No. Pay month-to-month, cancel anytime in your dashboard. Annual plans get 2 months free." },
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
