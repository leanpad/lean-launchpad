// An RPC that retries when the node rate-limits (HTTP 429) or briefly fails (5xx, network), with
// exponential backoff. Public and free-tier RPCs (devnet, Helius free) rate-limit bursts.
import {
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  type RpcTransport,
} from "@solana/kit";
import type { Connection } from "./send";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function retryable(e: unknown): boolean {
  const ctx = (e as { context?: { statusCode?: number } })?.context;
  const code = ctx?.statusCode;
  if (code === 429 || (code !== undefined && code >= 500)) return true;
  return e instanceof TypeError; // fetch's network errors
}

export function createRetryingRpc(url: string, attempts = 6) {
  const base = createDefaultRpcTransport({ url });
  const transport = (async (config: Parameters<RpcTransport>[0]) => {
    for (let i = 0; ; i++) {
      try {
        return await base(config);
      } catch (e) {
        if (i + 1 >= attempts || !retryable(e)) throw e;
        await sleep(Math.min(500 * 2 ** i, 8000) + Math.random() * 250);
      }
    }
  }) as RpcTransport;
  return createSolanaRpcFromTransport(transport);
}

export function createConnection(rpcUrl: string): Connection {
  return { rpc: createRetryingRpc(rpcUrl) as never };
}
