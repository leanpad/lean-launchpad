// Link-preview cards (1200×630, what X, Telegram and Discord show for a shared link), drawn on the server
// with next/og in the site's look: black, a blue glow from below, hairline grid with dot squares.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { hues } from "@/lib/hues";

export const CARD = { width: 1200, height: 630 };

/** A file of the web app: the build and the server may run from web/ (Vercel) or from the repo's root. */
// (the files are bundled by outputFileTracingIncludes in next.config.ts, so the bundler need not trace these)
function asset(rel: string): string {
  const here = join(/*turbopackIgnore: true*/ process.cwd(), rel);
  return existsSync(/*turbopackIgnore: true*/ here) ? here : join(/*turbopackIgnore: true*/ process.cwd(), "web", rel);
}
const BLUE = "#4d8dff";

let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 500 | 600; style: "normal" }[]> | null = null;
/** Geist (SIL OFL, assets/fonts), the site's typeface. */
export function cardFonts() {
  fonts ??= Promise.all(
    ([["Geist-Regular.ttf", 400], ["Geist-Medium.ttf", 500], ["Geist-SemiBold.ttf", 600]] as const).map(async ([file, weight]) => ({
      name: "Geist",
      data: await readFile(/*turbopackIgnore: true*/ asset(join("assets/fonts", file))),
      weight,
      style: "normal" as const,
    })),
  );
  return fonts;
}

let logo: Promise<string> | null = null;
/** The leanpad wordmark (public/leanpad-logo.svg) as a data URL. */
export function logoDataUrl() {
  logo ??= readFile(/*turbopackIgnore: true*/ asset("public/leanpad-logo.svg")).then((b) => `data:image/svg+xml;base64,${b.toString("base64")}`);
  return logo;
}

/** A token's image from the IPFS gateway, squared and converted to PNG (the card renderer cannot read
WebP), or undefined if it does not load quickly or is not an image. */
export async function imageForCard(url: string | undefined, size = 300): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000), next: { revalidate: 86_400 } });
    if (!r.ok) return undefined;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 8 * 1024 * 1024) return undefined;
    const png = await sharp(buf, { limitInputPixels: 40_000_000 }).resize(size, size, { fit: "cover" }).png().toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return undefined;
  }
}

/** The frame every card shares: background, glow, grid lines with squares at the crossings, the logo. */
export function Frame({ logo, children, footer }: { logo: string; children: React.ReactNode; footer: string }) {
  const L = 64, R = CARD.width - 64, T = 56, B = CARD.height - 56;
  const line = "rgba(255,255,255,0.10)";
  const node = (x: number, y: number, lit = false) => (
    <div key={`${x}-${y}`} style={{
      position: "absolute", left: x - 4, top: y - 4, width: 9, height: 9, background: "#000",
      border: `1px solid ${lit ? "rgba(143,182,255,0.95)" : "rgba(255,255,255,0.45)"}`,
      ...(lit ? { boxShadow: "0 0 12px rgba(77,141,255,0.8)" } : {}), // the renderer refuses an undefined value
    }} />
  );
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "#000", color: "#f5f5f5", fontFamily: "Geist" }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: CARD.width, height: CARD.height, display: "flex",
        background: "radial-gradient(ellipse 70% 60% at 50% 118%, rgba(77,141,255,0.55), rgba(37,99,255,0.18) 45%, rgba(0,0,0,0) 75%)" }} />
      <div style={{ position: "absolute", left: L, top: 0, width: 1, height: CARD.height, background: line }} />
      <div style={{ position: "absolute", left: R, top: 0, width: 1, height: CARD.height, background: line }} />
      <div style={{ position: "absolute", left: 0, top: T, width: CARD.width, height: 1, background: line }} />
      <div style={{ position: "absolute", left: 0, top: B, width: CARD.width, height: 1, background: line }} />
      {node(L, T, true)}{node(R, T)}{node(L, B)}{node(R, B)}
      <div style={{ position: "absolute", left: L + 44, top: T + 44, right: CARD.width - R + 44, bottom: CARD.height - B + 96, display: "flex" }}>
        {children}
      </div>
      <div style={{ position: "absolute", left: L + 44, right: CARD.width - R + 44, bottom: CARD.height - B + 28, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} width={138} height={38} alt="" />
        <div style={{ display: "flex", fontSize: 22, color: "rgba(245,245,245,0.55)" }}>{footer}</div>
      </div>
    </div>
  );
}

/** The tile the app shows for a token without an image: its first letter on a gradient from its address. */
export function LetterTile({ seed, label, size }: { seed: string; label: string; size: number }) {
  const [a, b] = hues(seed);
  return (
    <div style={{
      width: size, height: size, borderRadius: size * 0.16, display: "flex", alignItems: "center", justifyContent: "center",
      background: `radial-gradient(120% 120% at 20% 10%, hsl(${a} 85% 62%), hsl(${b} 70% 30%) 70%, hsl(${b} 60% 14%))`,
      fontSize: size * 0.42, fontWeight: 500, color: "rgba(255,255,255,0.94)",
    }}>
      {(label || "?").slice(0, 1).toUpperCase()}
    </div>
  );
}

export { BLUE };
