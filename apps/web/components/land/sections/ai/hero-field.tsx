"use client";

/**
 * The hero's dissolve: the session photo breaks into the brand's slanted bars on its
 * reading-start side (below it on phones, flowing on into the journey), as if the picture were
 * turning into data.
 *
 * The photo itself is a normal `next/image` (the page's largest paint) with a CSS fade on that
 * side; this canvas only paints bars on top, sampled from the same photo, once the page is idle.
 * The bars form once (about two seconds, from the photo outwards) and then rest; nothing loops.
 * Reduced motion: drawn once, still. Decorative (`aria-hidden`).
 */
import { useEffect, useRef } from "react";

import { readPalette } from "./field";

const LEAN = Math.tan((12 * Math.PI) / 180);
const FORM_MS = 1200;

interface HBar {
  x: number;
  y: number;
  w: number;
  a: number;
  tone: number;
  /** 0 at the photo, 1 at the far end of the dissolve. */
  d: number;
  delay: number;
}

/** Where the bars fall: the start side on wide screens (left or right), the bottom on phones. */
type Towards = "left" | "right" | "down";

function towardsFor(el: HTMLElement): Towards {
  const wide = window.matchMedia("(min-width: 1100px)").matches;
  if (!wide) return "down";
  return getComputedStyle(el).direction === "rtl" ? "right" : "left";
}

export function HeroField({ focus }: { focus: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    const host = cv?.parentElement;
    if (!cv || !host) return;
    const img = host.querySelector("img");
    if (!img) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let bars: HBar[] = [];
    let raf = 0;
    let started = 0;
    let visible = true;
    let cancelled = false;
    let palette = readPalette(host);
    let dark = document.documentElement.classList.contains("dark");

    const build = () => {
      const W = host.clientWidth;
      const H = host.clientHeight;
      if (!W || !H || !img.naturalWidth) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      const towards = towardsFor(host);
      const cell = W < 700 ? 6 : 8;
      const cols = Math.ceil(W / cell);
      const rows = Math.ceil(H / cell);
      // The photo as it is shown (object-fit: cover around its focal point), at one pixel a cell.
      const s = document.createElement("canvas");
      s.width = cols;
      s.height = rows;
      const g = s.getContext("2d", { willReadFrequently: true });
      if (!g) return;
      const [fx, fy] = focus.split(" ").map((v) => parseFloat(v) / 100) as [number, number];
      const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
      const sw = W / scale;
      const sh = H / scale;
      const sx = (img.naturalWidth - sw) * (fx ?? 0.5);
      const sy = (img.naturalHeight - sh) * (fy ?? 0.35);
      g.drawImage(img, sx, sy, sw, sh, 0, 0, cols, rows);
      let data: Uint8ClampedArray;
      try {
        data = g.getImageData(0, 0, cols, rows).data;
      } catch {
        return;
      }
      // How far into the dissolve a cell is: the band covers 44% of the width (or the bottom 36%).
      const band = towards === "down" ? 0.36 : 0.44;
      const depth = (c: number, r: number) => {
        const u = towards === "down" ? r / rows : towards === "left" ? 1 - c / cols : c / cols;
        return Math.max(0, (u - (1 - band)) / band);
      };
      const next: HBar[] = [];
      let seed = 11;
      const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const d = depth(c, r);
          if (d <= 0) continue;
          // Dense where the photo fades, thinning out towards the far end.
          const keep = d < 0.3 ? 0.92 : Math.pow(Math.max(0, 1 - (d - 0.3) / 0.6), 2.4) * 0.9;
          if (rand() > keep) continue;
          const i = (r * cols + c) * 4;
          const lum = (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255;
          // Dark theme: bright parts glow lime; light theme: dark parts read as ink.
          const v = dark ? lum : 1 - lum;
          if (v < 0.18) continue;
          const tone = v > 0.72 ? 0 : v > 0.5 ? 1 : v > 0.32 ? 2 : 3;
          next.push({
            x: c * cell + cell / 2,
            y: r * cell + cell / 2,
            w: cell * (0.35 + v * 1.15),
            a: (0.4 + v * 0.6) * (1 - d * 0.5),
            tone,
            d,
            delay: d * 700 + rand() * 260,
          });
        }
      }
      bars = next;
    };

    const draw = (now: number) => {
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      const dpr = cv.width / Math.max(1, host.clientWidth);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, host.clientWidth, host.clientHeight);
      const towards = towardsFor(host);
      const h = host.clientWidth < 700 ? 2.4 : 3;
      const k = (h / 2) * LEAN;
      for (let tone = 3; tone >= 0; tone--) {
        ctx.fillStyle = palette.tones[tone]!;
        for (const b of bars) {
          if (b.tone !== tone) continue;
          const p = still ? 1 : Math.min(1, Math.max(0, (now - started - b.delay) / FORM_MS));
          const e = 1 - Math.pow(1 - p, 3);
          // Bars arrive from the photo outwards.
          const off = (1 - e) * 26 * (0.4 + b.d);
          const x = towards === "left" ? b.x + off : towards === "right" ? b.x - off : b.x;
          const y = towards === "down" ? b.y - off : b.y;
          ctx.globalAlpha = b.a * e;
          ctx.beginPath();
          ctx.moveTo(x - b.w / 2 + k, y - h / 2);
          ctx.lineTo(x + b.w / 2 + k, y - h / 2);
          ctx.lineTo(x + b.w / 2 - k, y + h / 2);
          ctx.lineTo(x - b.w / 2 - k, y + h / 2);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      raf = 0;
      draw(now);
      const forming = now - started < FORM_MS + 1000;
      if (forming && !still && visible && !cancelled) raf = requestAnimationFrame(loop);
    };
    const run = () => {
      if (cancelled) return;
      build();
      started = performance.now();
      cv.dataset.ready = "";
      if (still) draw(started);
      else if (!raf) raf = requestAnimationFrame(loop);
    };

    const ready = () => {
      const go = () => run();
      if (typeof window.requestIdleCallback === "function")
        window.requestIdleCallback(go, { timeout: 1200 });
      else globalThis.setTimeout(go, 300);
    };
    if (img.complete && img.naturalWidth) ready();
    else img.addEventListener("load", ready, { once: true });

    const ro = new ResizeObserver(() => {
      if (!started) return;
      build();
      if (still || !raf) draw(performance.now());
    });
    ro.observe(host);
    const io = new IntersectionObserver(([e]) => {
      visible = Boolean(e?.isIntersecting);
      if (visible && !still && !raf && started && performance.now() - started < FORM_MS + 1000)
        raf = requestAnimationFrame(loop);
    });
    io.observe(host);
    const mo = new MutationObserver(() => {
      palette = readPalette(host);
      dark = document.documentElement.classList.contains("dark");
      if (!started) return;
      build();
      draw(performance.now());
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      img.removeEventListener("load", ready);
    };
  }, [focus]);

  return <canvas ref={canvas} aria-hidden="true" className="aj-hero-canvas" />;
}
