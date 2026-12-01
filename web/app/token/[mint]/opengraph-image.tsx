// The card X, Telegram and Discord show for a token's link: its image, name, ticker, market cap and how
// much of the curve is sold. Refreshed at most every five minutes (sites that show it cache it too).
import { ImageResponse } from "next/og";
import { BLUE, CARD, Frame, LetterTile, cardFonts, imageForCard, logoDataUrl } from "@/lib/server/card";
import { solUsd } from "@/lib/server/solPrice";
import { tokenSummary } from "@/lib/server/token";
import { SiteCard } from "@/lib/server/siteCard";

export const runtime = "nodejs";
export const revalidate = 300;
export const size = CARD;
export const contentType = "image/png";
export const alt = "Token on leanpad";

function usd(v: number): string {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `$${(v / 1000).toFixed(1)}K`;
  return `$${Math.round(v).toLocaleString("en-US")}`;
}

export default async function Image({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const [t, price, fonts, logo] = await Promise.all([tokenSummary(mint), solUsd(), cardFonts(), logoDataUrl()]);
  if (!t) return new ImageResponse(<SiteCard logo={logo} />, { ...CARD, fonts });
  const img = await imageForCard(t.image);
  const nameSize = t.name.length > 26 ? 50 : t.name.length > 16 ? 62 : 78;
  const main = price ? usd(t.mcapSol * price.usd) : `${t.mcapSol.toFixed(2)} SOL`;
  const pct = Math.max(t.pct, 1.2);

  return new ImageResponse(
    (
      <Frame logo={logo} footer="Proven in Lean · on Solana">
        <div style={{ display: "flex", alignItems: "center", width: "100%" }}>
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={img} width={300} height={300} alt="" style={{ borderRadius: 48, border: "1px solid rgba(255,255,255,0.14)", boxShadow: "0 30px 80px -20px rgba(77,141,255,0.45)" }} />
          ) : (
            <LetterTile seed={t.mint} label={t.symbol || t.name} size={300} />
          )}
          <div style={{ display: "flex", flexDirection: "column", marginLeft: 60, flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", fontSize: nameSize, fontWeight: 600, letterSpacing: -2, lineHeight: 1.05, maxWidth: 640 }}>{t.name}</div>
            {t.symbol && (
              <div style={{ display: "flex", marginTop: 18 }}>
                <div style={{ display: "flex", fontSize: 30, fontWeight: 500, color: "#cfe0ff", padding: "6px 18px", borderRadius: 999,
                  background: "rgba(77,141,255,0.16)", border: "1px solid rgba(77,141,255,0.5)" }}>${t.symbol}</div>
              </div>
            )}
            <div style={{ display: "flex", alignItems: "baseline", marginTop: 40 }}>
              <div style={{ display: "flex", fontSize: 26, color: "rgba(245,245,245,0.55)", marginRight: 18 }}>Market cap</div>
              <div style={{ display: "flex", fontSize: 56, fontWeight: 600, letterSpacing: -1.5 }}>{main}</div>
              {price && <div style={{ display: "flex", fontSize: 26, color: "rgba(245,245,245,0.55)", marginLeft: 16 }}>{t.mcapSol.toFixed(2)} SOL</div>}
            </div>
            {t.graduated ? (
              <div style={{ display: "flex", marginTop: 30 }}>
                <div style={{ display: "flex", fontSize: 26, fontWeight: 500, color: "#bdf5dc", padding: "8px 20px", borderRadius: 999,
                  background: "rgba(62,214,156,0.14)", border: "1px solid rgba(62,214,156,0.5)" }}>Graduated · on Lean AMM</div>
              </div>
            ) : (
            <div style={{ display: "flex", flexDirection: "column", marginTop: 30, width: 560 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: "rgba(245,245,245,0.55)", marginBottom: 10 }}>
                <span>Bonding curve</span><span style={{ color: "#f5f5f5" }}>{t.pct.toFixed(1)}%</span>
              </div>
              <div style={{ display: "flex", width: 560, height: 12, borderRadius: 999, background: "rgba(255,255,255,0.09)" }}>
                <div style={{ display: "flex", width: `${pct}%`, height: 12, borderRadius: 999, background: `linear-gradient(90deg, #2563ff, ${BLUE})`, boxShadow: "0 0 16px rgba(77,141,255,0.7)" }} />
              </div>
            </div>
            )}
          </div>
        </div>
      </Frame>
    ),
    { ...CARD, fonts },
  );
}
