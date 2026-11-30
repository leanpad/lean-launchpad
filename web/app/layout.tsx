import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Providers } from "@/components/Providers";
import { WalletButton } from "@/components/WalletButton";
import { ProgramStatus } from "@/components/ProgramStatus";
import { CLUSTER } from "@/lib/config";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lean Launchpad",
  description: "Launch a token on a bonding curve whose program is written and proven in Lean 4.",
  icons: { icon: "/icon.svg" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0e0f12" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <header className="top">
            <Link href="/" className="logo">Lean Launchpad</Link>
            {CLUSTER === "devnet" && <span className="tag">devnet</span>}
            <nav>
              <Link href="/create" className="btn">Create</Link>
              <WalletButton />
            </nav>
          </header>
          <main>{children}</main>
          <footer className="foot">
            The curve program is written in Lean 4 and its arithmetic is proven: every sell is paid from the curve&apos;s SOL.
            Unaudited. No fees, and no admin instruction in the program.
            <ProgramStatus />
            <br />
            Charts by <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView</a> Lightweight Charts™.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
