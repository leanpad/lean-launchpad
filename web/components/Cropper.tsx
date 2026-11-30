"use client";
// Square crop & zoom for the token image. Drag to move, slider or wheel (or pinch) to zoom; the frame is
// always covered, so the result never has empty edges. Exports an 800 × 800 WebP (JPEG where the
// browser cannot encode WebP), well under the 1 MB upload limit.
import { useCallback, useEffect, useRef, useState } from "react";

const VIEW = 320; // the crop frame, CSS px
const OUT = 800;  // exported size, px

export function Cropper({ file, onDone, onCancel }: { file: File; onDone: (f: File) => void; onCancel: () => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [url, setUrl] = useState<string>();
  const [zoom, setZoom] = useState(1); // 1 = the image just covers the frame
  const [pos, setPos] = useState({ x: 0, y: 0 }); // offset of the image centre from the frame centre, CSS px
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    const im = new Image();
    im.onload = () => setImg(im);
    im.src = u;
    return () => URL.revokeObjectURL(u);
  }, [file]);

  // size of the drawn image at this zoom: its short side covers the frame
  const base = img ? VIEW / Math.min(img.naturalWidth, img.naturalHeight) : 1;
  const w = img ? img.naturalWidth * base * zoom : VIEW;
  const h = img ? img.naturalHeight * base * zoom : VIEW;
  const clamp = useCallback((p: { x: number; y: number }, ww = w, hh = h) => ({
    x: Math.max(-(ww - VIEW) / 2, Math.min((ww - VIEW) / 2, p.x)),
    y: Math.max(-(hh - VIEW) / 2, Math.min((hh - VIEW) / 2, p.y)),
  }), [w, h]);

  const setZoomKeep = (z: number) => {
    const nz = Math.max(1, Math.min(4, z));
    const nw = img ? img.naturalWidth * base * nz : VIEW, nh = img ? img.naturalHeight * base * nz : VIEW;
    setPos((p) => clamp({ x: (p.x * nz) / zoom, y: (p.y * nz) / zoom }, nw, nh));
    setZoom(nz);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  async function apply() {
    if (!img) return;
    setBusy(true);
    const c = document.createElement("canvas");
    c.width = OUT; c.height = OUT;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const k = OUT / VIEW;
    // the frame's top-left, in the drawn image's coordinates
    const left = (w - VIEW) / 2 - pos.x, top = (h - VIEW) / 2 - pos.y;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.drawImage(img, -left * k, -top * k, w * k, h * k);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/webp", 0.9));
    const out = blob && blob.type === "image/webp" ? blob : await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.9));
    setBusy(false);
    if (out) onDone(new File([out], out.type === "image/webp" ? "token.webp" : "token.jpg", { type: out.type }));
  }

  return (
    <div className="modal" onClick={onCancel}>
      <div className="modal-box cropper" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Crop the image">
        <div className="cropper-head"><h3>Crop to square</h3><span className="faint small">Drag to move · scroll to zoom</span></div>
        <div className="crop-frame" style={{ width: VIEW, height: VIEW }}
          onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y }; }}
          onPointerMove={(e) => { const d = drag.current; if (d) setPos(clamp({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y })); }}
          onPointerUp={() => { drag.current = null; }}
          onWheel={(e) => setZoomKeep(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url && img && <img src={url} alt="" draggable={false}
            style={{ width: w, height: h, transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))` }} />}
          <span className="crop-grid" aria-hidden="true" />
        </div>
        <div className="zoom-row">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14M5 7h4" strokeLinecap="round" /></svg>
          <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoomKeep(Number(e.target.value))} aria-label="Zoom" />
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14M5 7h4M7 5v4" strokeLinecap="round" /></svg>
        </div>
        <div className="cropper-actions">
          <button type="button" className="btn quiet" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn cta-main" onClick={apply} disabled={!img || busy}>{busy ? "Cropping…" : "Use image"}</button>
        </div>
      </div>
    </div>
  );
}
