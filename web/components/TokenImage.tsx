"use client";
import { useEffect, useState } from "react";
import { fetchOffChain, type OffChain } from "@/lib/meta";

/** The off-chain JSON of `uri`; `tick` changes make it retry when the last fetch got nothing. */
export function useOffChain(uri?: string, tick?: unknown): OffChain {
  const [o, setO] = useState<OffChain>({});
  useEffect(() => {
    if (uri && !o.image) fetchOffChain(uri).then((x) => { if (x.image || x.description) setO(x); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri, tick]);
  return o;
}

export function TokenImage({ src, big }: { src?: string; big?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img className={`thumb${big ? " big" : ""}`} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <div className={`thumb${big ? " big" : ""}`} />;
}
