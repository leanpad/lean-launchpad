import { Hero } from "@/components/Hero";
import { CurveSection, FinalCta, Guarantees, LiveStrip, ProofSection, Steps } from "@/components/landing/Sections";

export default function Home() {
  return (
    <>
      <Hero />
      <LiveStrip />
      <Steps />
      <CurveSection />
      <ProofSection />
      <Guarantees />
      <FinalCta />
    </>
  );
}
