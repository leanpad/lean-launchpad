import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Providers } from "@/components/Providers";
import { WalletButton } from "@/components/WalletButton";
import { NavLinks } from "@/components/NavLinks";
import { GitHubIcon, XIcon } from "@/components/Icons";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { ProgramStatus } from "@/components/ProgramStatus";
import { CLUSTER } from "@/lib/config";
import { GeistSans } from "geist/font/sans";
import "./globals.css";

// Absolute URLs in link previews: the production address on Vercel (set by Vercel), or NEXT_PUBLIC_SITE_URL
// for a custom domain.
const site = process.env.NEXT_PUBLIC_SITE_URL
  ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
const description = "Launch a token on a bonding curve whose program is written and proven in Lean 4. 1B fixed supply, no mint, no freeze.";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: "leanpad",
  description,
  icons: { icon: "/icon.svg", apple: "/apple-icon.png" },
  openGraph: { title: "leanpad", description, type: "website", siteName: "leanpad" },
  twitter: { card: "summary_large_image", title: "leanpad", description },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#000000" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.variable}>
      <body>
        <Providers>
          <header className="top">
            <Link href="/" className="logo" aria-label="leanpad, home">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/leanpad-logo.svg" alt="leanpad" className="logo-img" />
            </Link>
            {CLUSTER === "devnet" ? <span className="net"><i aria-hidden="true" />Devnet</span> : <VerifiedBadge />}
            <NavLinks />
            <div className="top-right">
              <a className="social" href="https://x.com/useleanpad" target="_blank" rel="noreferrer" aria-label="leanpad on X" title="X"><XIcon /></a>
              <a className="social" href="https://github.com/leanpad/lean-launchpad" target="_blank" rel="noreferrer" aria-label="leanpad on GitHub" title="GitHub"><GitHubIcon /></a>
              <WalletButton />
            </div>
          </header>
          <main>{children}</main>
          <footer className="foot2">
            <div className="foot2-grid">
              <div className="foot2-brand">
                <Link href="/" className="logo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/leanpad-logo.svg" alt="leanpad" className="logo-img" />
                </Link>
                <p>A bonding curve written in Lean 4, with its arithmetic proven: every sell is paid from the curve&apos;s own SOL. At sell-out it graduates to Lean AMM, LP burnt. No fees, no admin instruction. Unaudited.</p>
              </div>
              <nav className="foot2-col" aria-label="Product">
                <span>Product</span>
                <Link href="/launches">Launches</Link>
                <a href="https://x.com/useleanpad" target="_blank" rel="noreferrer">X</a>
                <Link href="/create">Create a token</Link>
              </nav>
              <nav className="foot2-col" aria-label="Code">
                <span>Code</span>
                <a href="https://github.com/leanpad/lean-launchpad" target="_blank" rel="noreferrer">Source</a>
                <a href="https://github.com/leanpad/lean-launchpad/blob/main/Launchpad/Math.lean" target="_blank" rel="noreferrer">Proofs</a>
                <a href="https://github.com/leanpad/lean-launchpad/blob/main/Launchpad/Program.lean" target="_blank" rel="noreferrer">Program</a>
              </nav>
              <div className="foot2-col">
                <span>Program</span>
                <p className="foot2-status"><ProgramStatus /></p>
              </div>
            </div>
            <div className="foot2-base">
              <span>{CLUSTER === "devnet" ? "Devnet" : "Mainnet"}</span>
              <span>Charts by <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView</a> Lightweight Charts™</span>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
