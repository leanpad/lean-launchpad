// The card shared links to leanpad show (every page without its own; token pages have theirs).
import { ImageResponse } from "next/og";
import { CARD, cardFonts, logoDataUrl } from "@/lib/server/card";
import { SiteCard } from "@/lib/server/siteCard";

export const runtime = "nodejs";
export const size = CARD;
export const contentType = "image/png";
export const alt = "leanpad: launch a token on a curve proven in Lean";

export default async function Image() {
  const [fonts, logo] = await Promise.all([cardFonts(), logoDataUrl()]);
  return new ImageResponse(<SiteCard logo={logo} />, { ...CARD, fonts });
}
