"use client";
// The program's verified-build status (OtterSec, through /api/verified), read once per page load and
// shared by every component that shows it.
import { useEffect, useState } from "react";
import { untilOk } from "./retry";

export type Verified = { verified: boolean; commit?: string; repo?: string; hash?: string; checkedAt?: string };

let shared: Promise<Verified | undefined> | null = null;

export function useVerified(): Verified | null {
  const [s, setS] = useState<Verified | null>(null);
  useEffect(() => {
    let alive = true;
    shared ??= untilOk(async () => {
      const r = await fetch("/api/verified");
      if (!r.ok) throw new Error(String(r.status));
      return (await r.json()) as Verified;
    });
    shared.then((v) => { if (alive && v) setS(v); });
    return () => { alive = false; };
  }, []);
  return s;
}
