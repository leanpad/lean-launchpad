"use client";
import { useEffect, useState } from "react";
import { fetchMetadata, hasCanonicalBump, listCurves, type Curve, type TokenMetadata } from "@lean-launchpad/client";
import { connection } from "./chain";
import { PROGRAM_ID } from "./config";
import { untilOk } from "./retry";

export type LaunchRow = { curve: Curve; meta: TokenMetadata | null };

/** Every launch made by this app, newest first (null while loading). */
export function useLaunches(limit = 500): { rows: LaunchRow[] | null; err?: string } {
  const [rows, setRows] = useState<LaunchRow[] | null>(null);
  const [err, setErr] = useState<string>();
  useEffect(() => {
    let alive = true;
    let tries = 0;
    untilOk(async () => {
      try {
        const c = connection();
        const all = (await listCurves(c.rpc, PROGRAM_ID)).slice(0, limit);
        const ok = await Promise.all(all.map((x) => hasCanonicalBump(PROGRAM_ID, x)));
        const curves = all.filter((_, i) => ok[i]);
        const metas = await fetchMetadata(c.rpc, curves.map((x) => x.mint));
        if (alive) { setRows(curves.map((curve, i) => ({ curve, meta: metas[i] }))); setErr(undefined); }
      } catch (e) {
        // show the error only after a few failures; keep retrying in the background either way
        if (alive && ++tries >= 3) setErr(e instanceof Error ? e.message : String(e));
        throw e;
      }
    }, () => alive);
    return () => { alive = false; };
  }, [limit]);
  return { rows, err };
}
