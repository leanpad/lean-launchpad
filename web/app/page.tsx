import { Hero } from "@/components/Hero";
import { CurveSection, FinalCta, Guarantees, LiveStrip, ProofSection, Steps } from "@/components/landing/Sections";
import { VerifySection } from "@/components/landing/Verify";

export default function Home() {
  return (
    <>
      <Hero />
      <LiveStrip />
      <Steps />
      <CurveSection />
      <ProofSection />
      <VerifySection />
      <Guarantees />
      <FinalCta />
    </>
  );
}
