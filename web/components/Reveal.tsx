"use client";
// Adds `in` to its element the first time it scrolls into view; CSS (.reveal) does the motion.
import { useEffect, useRef, type ReactNode, type ElementType } from "react";

export function Reveal({ children, as: Tag = "div", className = "", delay = 0, ...rest }: {
  children: ReactNode; as?: ElementType; className?: string; delay?: number; [k: string]: unknown;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { el.classList.add("in"); return; }
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { el.classList.add("in"); io.disconnect(); }
    }, { rootMargin: "0px 0px -12% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <Tag ref={ref} className={`reveal ${className}`} style={{ "--d": `${delay}ms` }} {...rest}>{children}</Tag>;
}
