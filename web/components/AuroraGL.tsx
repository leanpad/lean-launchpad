"use client";
// The hero's hover light, drawn by a small WebGL shader on a canvas behind the hero.
//
// Hovering the main CTA ramps `uRamp` 0 → 1 (eased), and the shader draws:
//  * an edge light: exponential falloff from the left, right and bottom edges (a near-white core within a
//    few px, a wide blue halo), lit over the lower part of the hero only;
//  * a soft dome rising from the foot of the hero, under the button, whose radius wanders with noise;
//  * colour from a slowly drifting noise field in blues, cyan and indigo, so the light is never still.
// Rendered at half resolution (it is all soft light, so this only makes it smoother) and only while lit:
// at rest nothing runs. Without WebGL, or with reduced motion, the CSS version in globals.css stays.
import { useEffect, useRef } from "react";

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
out vec4 frag;
uniform vec2 uSize;   // hero size in CSS px
uniform vec2 uRes;    // canvas size in device px
uniform float uTime;
uniform float uRamp;  // 0 at rest, 1 fully lit

// value noise with a quintic ease, three rotated octaves
float hash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 2; i++) { s += a * noise(p); p = r * p * 2.03 + 5.3; a *= 0.5; }
  return s / 0.75;
}

const vec3 DEEP = vec3(0.10, 0.25, 0.95);   // #1a40f2
const vec3 BLUE = vec3(0.30, 0.55, 1.00);   // #4d8dff
const vec3 CYAN = vec3(0.20, 0.78, 0.95);
const vec3 INDIGO = vec3(0.42, 0.36, 1.00); // #6b5cff
const vec3 ICE = vec3(0.86, 0.92, 1.00);

// the drifting colour of the light at p
vec3 field(vec2 p, float t) {
  float a = fbm(p * 0.0021 + vec2(t * 0.09, 1.7));
  float b = fbm(p * 0.0038 - vec2(t * 0.065, t * 0.075) + 9.0);
  vec3 c = mix(DEEP, BLUE, smoothstep(0.25, 0.75, a));
  c = mix(c, CYAN, 0.45 * smoothstep(0.55, 0.85, b) * (1.0 - p.x / uSize.x));
  c = mix(c, INDIGO, 0.55 * smoothstep(0.45, 0.9, b) * (p.x / uSize.x));
  return c * (0.82 + 0.34 * b);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (uSize.x / uRes.x);  // CSS px, origin top-left
  float W = uSize.x, H = uSize.y, t = uTime, r = uRamp;
  float fromBottom = H - p.y;

  // a slow wobble so the edges breathe
  float wob = fbm(vec2(p.y * 0.006, t * 0.42)) - 0.5;
  float wobB = fbm(vec2(p.x * 0.004, t * 0.38 + 3.0)) - 0.5;

  // ---- edge light: halo (wide) and core (a few px), sides lit over the lower part only ----
  float sideScale = 84.0 * (1.0 + 0.3 * wob);
  float sides = exp(-p.x / sideScale) + exp(-(W - p.x) / sideScale);
  float sideCore = exp(-p.x / 9.0) + exp(-(W - p.x) / 9.0);
  float rise = smoothstep(H * (0.66 - 0.12 * r), H, p.y);           // the lit part climbs as it ramps
  rise *= rise;
  float bottom = exp(-fromBottom / (96.0 * (1.0 + 0.25 * wobB)));
  float bottomCore = exp(-fromBottom / 10.0);

  // ---- the dome: rises from under the button, radius wandering with noise ----
  vec2 c = vec2(W * 0.5, H + 30.0);
  float d = length((p - c) * vec2(0.62, 1.0));
  float R = H * 0.62 * r * (1.0 + 0.14 * (fbm(p * 0.006 + vec2(0.0, t * 0.12)) - 0.5));
  float dome = smoothstep(R * 1.25, R * 0.05, d) * smoothstep(-0.2, 1.0, 1.0 - d / max(R, 1.0));

  vec3 col = field(p, t);
  vec3 light = col * (sides * rise * 1.0 + bottom * 0.78 + dome * 0.2);
  // white-hot cores at the very edges, strongest at the bottom corners
  float corner = exp(-length(vec2(min(p.x, W - p.x), fromBottom)) / 140.0);
  light += ICE * (sideCore * rise * 0.6 + bottomCore * 0.8 + corner * 0.3);

  light *= r;
  // premultiplied output: alpha follows brightness, so the canvas only adds light over the black page
  float a = clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0);
  frag = vec4(min(light, vec3(1.0)), a);
}`;

export function AuroraGL({ trigger = ".cta-aurora" }: { trigger?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const hero = canvas?.parentElement;
    if (!canvas || !hero) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false, alpha: true });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    let prog: WebGLProgram;
    try {
      prog = gl.createProgram()!;
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
    } catch {
      return; // the CSS version stays
    }
    gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const uSize = u("uSize"), uRes = u("uRes"), uTime = u("uTime"), uRamp = u("uRamp");
    hero.dataset.gl = "on"; // hides the CSS fallback

    const SCALE = 0.5; // half resolution: soft light, smoother and cheap
    let w = 0, h = 0;
    const resize = () => {
      const r = hero.getBoundingClientRect();
      w = r.width; h = r.height;
      canvas.width = Math.max(1, Math.round(w * SCALE));
      canvas.height = Math.max(1, Math.round(h * SCALE));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(hero);

    let target = 0, ramp = 0, raf = 0, last = performance.now();
    const t0 = last;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // ease toward the target: quicker in (≈0.6 s), slower out (≈1.1 s)
      const k = target > ramp ? 4.2 : 2.4;
      ramp += (target - ramp) * (1 - Math.exp(-k * dt));
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uSize, w, h);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, (now - t0) / 1000);
      const eased = ramp * ramp * (3 - 2 * ramp);
      gl.uniform1f(uRamp, eased);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (target > 0 || ramp > 0.002) raf = requestAnimationFrame(draw);
      else { raf = 0; gl.clear(gl.COLOR_BUFFER_BIT); }
    };
    const start = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(draw); } };
    const on = () => { target = 1; start(); };
    const off = () => { target = 0; start(); };
    const els = Array.from(hero.querySelectorAll<HTMLElement>(trigger));
    for (const el of els) {
      el.addEventListener("pointerenter", on);
      el.addEventListener("pointerleave", off);
      el.addEventListener("focus", on);
      el.addEventListener("blur", off);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      for (const el of els) {
        el.removeEventListener("pointerenter", on);
        el.removeEventListener("pointerleave", off);
        el.removeEventListener("focus", on);
        el.removeEventListener("blur", off);
      }
      delete hero.dataset.gl;
    };
  }, [trigger]);

  return <canvas ref={ref} className="aurora-gl" aria-hidden="true" />;
}
