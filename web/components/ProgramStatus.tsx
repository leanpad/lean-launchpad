"use client";
// Whether the program can still be changed, read from the chain: the honest answer to "is there an
// admin?". While a program is upgradeable, its upgrade key could replace it, curves and vaults included.
import { useEffect, useState } from "react";
import { getBase58Decoder, address } from "@solana/kit";
import { connection } from "@/lib/chain";
import { PROGRAM_ID, explorerAddress } from "@/lib/config";
import { short } from "@/lib/format";

type Status = { immutable: true } | { immutable: false; authority: string } | null;

export function ProgramStatus() {
  const [s, setS] = useState<Status>(null);
  useEffect(() => {
    (async () => {
      const rpc = connection().rpc;
      const b = (d: readonly [string, string] | readonly string[]) => Uint8Array.from(atob(d[0]), (ch) => ch.charCodeAt(0));
      const prog = (await rpc.getAccountInfo(PROGRAM_ID, { encoding: "base64" }).send()).value;
      if (!prog) return;
      const pd = b(prog.data);
      if (pd.length < 36 || pd[0] !== 2) return setS({ immutable: true }); // not the upgradeable loader's program account
      const dataAddr = address(getBase58Decoder().decode(pd.subarray(4, 36)));
      const data = (await rpc.getAccountInfo(dataAddr, { encoding: "base64", dataSlice: { offset: 0, length: 45 } }).send()).value;
      if (!data) return;
      const d = b(data.data);
      setS(d[12] === 1 ? { immutable: false, authority: getBase58Decoder().decode(d.subarray(13, 45)) } : { immutable: true });
    })().catch(() => {});
  }, []);
  if (!s) return null;
  return (
    <>
      <br />
      Program <a href={explorerAddress(PROGRAM_ID)} target="_blank" rel="noreferrer">{short(PROGRAM_ID)}</a>:{" "}
      {s.immutable ? <span className="ok">immutable, nobody can change it</span> : <span>upgradeable by {short(s.authority)}, which could still change it</span>}
    </>
  );
}
