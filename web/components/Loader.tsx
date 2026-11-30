"use client";
// The checker-sphere loader (from the Motion Creation study, public/vendor/checker-loader.js): a dependency-free
// web component. It takes its colour from CSS `color` and shows a still pose under reduced motion.
import { useEffect, useState } from "react";

export type LoaderState =
  | "thinking" | "searching" | "exploring" | "deciding" | "generating" | "extracting" | "accelerating" | "defining";

let loading: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (customElements.get("checker-loader")) return Promise.resolve();
  loading ??= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "/vendor/checker-loader.js";
    s.async = true;
    s.onload = () => res();
    s.onerror = () => rej(new Error("loader script"));
    document.head.appendChild(s);
  });
  return loading;
}

export function Loader({ state = "thinking", size = 20, label, className }: {
  state?: LoaderState; size?: number; label?: string; className?: string;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => { loadScript().then(() => setReady(true)).catch(() => {}); }, []);
  return (
    <span className={`loader ${className ?? ""}`} role="status" aria-live="polite">
      {ready ? (
        // @ts-expect-error a custom element defined by checker-loader.js
        <checker-loader state={state} size={String(size)} label={label ?? state} />
      ) : (
        <span style={{ display: "inline-block", width: size, height: size }} />
      )}
      {label && <span className="loader-label">{label}</span>}
    </span>
  );
}
