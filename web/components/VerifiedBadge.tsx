"use client";
import Link from "next/link";
import { useVerified } from "@/lib/useVerified";

/** "Verified" in the header, shown only while OtterSec reports the program's build as verified (so it
can never outlive the fact), linking to the landing page's explanation of what it means. */
export function VerifiedBadge() {
  const s = useVerified();
  if (!s?.verified) return null;
  return (
    <Link href="/#verify" className="net vbadge" title="The program on chain is the public, proven code (OtterSec verified build)">
      <i aria-hidden="true" />Verified
    </Link>
  );
}
