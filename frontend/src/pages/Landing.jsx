import MarketingNav from "@/components/marketing/MarketingNav";
import Hero from "@/components/marketing/Hero";
import SocialProof from "@/components/marketing/SocialProof";
import FeatureBento from "@/components/marketing/FeatureBento";
import Testimonials from "@/components/marketing/Testimonials";
import ServiceArea from "@/components/marketing/ServiceArea";
import FAQSection from "@/components/marketing/FAQSection";
import DemoCTA from "@/components/marketing/DemoCTA";
import Footer from "@/components/marketing/Footer";

export default function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <Hero />
      <SocialProof />
      <FeatureBento />
      <Testimonials />
      <ServiceArea />
      <FAQSection />
      <DemoCTA />
      <Footer />
    </div>
  );
}
