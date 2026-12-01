import { Frame } from "./card";

/** The general card: for the home page, the other pages, and a token link that does not resolve. */
export function SiteCard({ logo }: { logo: string }) {
  return (
    <Frame logo={logo} footer="leanpad · Solana">
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: "100%" }}>
        <div style={{ display: "flex", fontSize: 22, letterSpacing: 4, color: "rgba(143,182,255,0.9)", marginBottom: 22 }}>TOKEN LAUNCHPAD</div>
        <div style={{ display: "flex", flexWrap: "wrap", fontSize: 76, fontWeight: 600, letterSpacing: -2.5, lineHeight: 1.04, maxWidth: 900 }}>
          Launch a token on a curve proven in Lean
        </div>
        <div style={{ display: "flex", marginTop: 34, fontSize: 28, color: "rgba(245,245,245,0.62)" }}>
          1B fixed supply · Graduates to Lean AMM · Verified on Solana
        </div>
      </div>
    </Frame>
  );
}
