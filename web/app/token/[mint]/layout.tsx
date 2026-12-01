// The token page is drawn in the browser; this gives its link a title and description, read on the
// server, for previews on X, Telegram and Discord (the card image is opengraph-image.tsx beside it).
import type { Metadata } from "next";
import { tokenSummary } from "@/lib/server/token";

export async function generateMetadata({ params }: { params: Promise<{ mint: string }> }): Promise<Metadata> {
  const { mint } = await params;
  const t = await tokenSummary(mint);
  if (!t) return { title: "Token · leanpad" };
  const title = `${t.name}${t.symbol ? ` ($${t.symbol})` : ""} · leanpad`;
  const description = t.description || `$${t.symbol || t.name} on a bonding curve proven in Lean. 1B fixed supply, no mint, no freeze.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "website", siteName: "leanpad" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default function TokenLayout({ children }: { children: React.ReactNode }) {
  return children;
}
