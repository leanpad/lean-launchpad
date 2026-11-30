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

/** Two hues from an address (FNV-1a), for tokens whose image has not loaded or does not exist. */
export function hues(seed: string): [number, number] {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  const a = 200 + (h % 70); // blues to violets, in keeping with the palette
  return [a, (a + 30 + ((h >>> 11) % 50)) % 360];
}

export function TokenImage({ src, big, seed, label }: { src?: string; big?: boolean; seed?: string; label?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const cls = `thumb${big ? " big" : ""}`;
  if (src && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={cls} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  }
  if (!seed) return <div className={cls} />;
  const [a, b] = hues(seed);
  return (
    <div className={`${cls} thumb-gen`} aria-hidden="true"
      style={{ background: `radial-gradient(120% 120% at 20% 10%, hsl(${a} 85% 62%), hsl(${b} 70% 30%) 70%, hsl(${b} 60% 14%))` }}>
      <span>{(label || "?").replace(/^\$/, "").slice(0, 1).toUpperCase()}</span>
    </div>
  );
}
