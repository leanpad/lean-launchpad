"use client";
// Small UI pieces: copy chip, address avatar, image drop zone.
import { useCallback, useRef, useState } from "react";
import { short } from "@/lib/format";

export function CopyChip({ value, label }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="chip-copy" title={`Copy ${value}`}
      onClick={() => navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); })}>
      {label && <span className="faint">{label}</span>}
      <span className="num">{short(value)}</span>
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.2">
        {done ? <path d="M2.5 6.5l2.2 2.2L9.5 3.8" strokeLinecap="round" strokeLinejoin="round" /> : <><rect x="3.8" y="3.8" width="6" height="6" rx="1.4" /><path d="M8 2.2H3.6A1.4 1.4 0 0 0 2.2 3.6V8" /></>}
      </svg>
    </button>
  );
}

/** A small gradient square, unique per address (two hues from its characters). */
export function Avatar({ address, size = 18 }: { address: string; size?: number }) {
  // FNV-1a over the address, then two well-separated hues
  let h = 0x811c9dc5;
  for (let i = 0; i < address.length; i++) { h ^= address.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  const a = h % 360, b = (a + 50 + ((h >>> 12) % 120)) % 360;
  return <span className="avatar" aria-hidden="true" style={{ width: size, height: size, background: `linear-gradient(135deg, hsl(${a} 80% 62%), hsl(${b} 75% 45%))` }} />;
}

/** Click or drop an image; shows it filling the tile. */
export function DropZone({ preview, onFile, disabled }: { preview?: string; onFile: (f: File) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = useCallback((f?: File | null) => { if (f) onFile(f); }, [onFile]);
  return (
    <button type="button" className={`drop${over ? " over" : ""}${preview ? " has" : ""}`} disabled={disabled}
      onClick={() => input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files?.[0]); }}
      aria-label={preview ? "Change image" : "Add an image"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {preview ? <img src={preview} alt="" /> : (
        <span className="drop-empty">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><circle cx="9" cy="9.5" r="1.6" /><path d="M20 15l-4.5-4.5L6 20" strokeLinejoin="round" /></svg>
          <b>Add image</b>
          <span>Drop or click · PNG, JPG, GIF, WebP · cropped to square</span>
        </span>
      )}
      {preview && <span className="drop-change">Change</span>}
      <input ref={input} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => take(e.target.files?.[0])} />
    </button>
  );
}
