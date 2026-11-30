/** Runs `fn` until it succeeds, waiting 2 s, 4 s, 8 s… (at most 30 s) between tries; stops when `alive()` turns false. */
export async function untilOk<T>(fn: () => Promise<T>, alive: () => boolean = () => true): Promise<T | undefined> {
  for (let i = 0; alive(); i++) {
    try {
      return await fn();
    } catch {
      await new Promise((r) => setTimeout(r, Math.min(2000 * 2 ** i, 30_000)));
    }
  }
  return undefined;
}
