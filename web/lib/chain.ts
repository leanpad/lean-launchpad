"use client";
import { createConnection, type Connection } from "@lean-launchpad/client";

let conn: Connection | null = null;
/** The browser's connection: our /api/rpc proxy, over HTTP only, retrying when rate-limited. */
export function connection(): Connection {
  if (!conn) conn = createConnection(`${window.location.origin}/api/rpc`);
  return conn;
}
