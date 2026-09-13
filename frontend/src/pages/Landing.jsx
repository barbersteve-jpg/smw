import MarketingNav from "@/components/marketing/MarketingNav";
import Hero from "@/components/marketing/Hero";
import SocialProof from "@/components/marketing/SocialProof";
import FeatureBento from "@/components/marketing/FeatureBento";
import Testimonials from "@/components/marketing/Testimonials";
import ServiceArea from "@/components/marketing/ServiceArea";
import FAQSection from "@/components/marketing/FAQSection";
import Footer from "@/components/marketing/Footer";
import FallCleanUpPopup from "@/components/marketing/FallCleanUpPopup";
import FallCleanUpSection from "@/components/marketing/FallCleanUpSection";

export default function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <FallCleanUpPopup />
      <MarketingNav />
      <Hero />
      <SocialProof />
      <FallCleanUpSection />
      <FeatureBento />
      <Testimonials />
      <ServiceArea />
      <FAQSection />
      <Footer />
    </div>
  );
}
