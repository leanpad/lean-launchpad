/** Two hues from an address (FNV-1a), for tokens whose image has not loaded or does not exist. */
export function hues(seed: string): [number, number] {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  const a = 200 + (h % 70); // blues to violets, in keeping with the palette
  return [a, (a + 30 + ((h >>> 11) % 50)) % 360];
}
