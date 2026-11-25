"use client";

import { useEffect, useRef } from "react";
import type { BrainLayout } from "@/lib/types";

type RGB = [number, number, number];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function ramp(stops: RGB[], t: number): RGB {
  const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  return mix(stops[i], stops[i + 1], x - i);
}

const THEMES = {
  // pale cortex that warms from violet to coral as predicted activity rises
  light: { lo: [214, 206, 240] as RGB, hi: [186, 172, 232] as RGB, neg: [206, 216, 236] as RGB,
           pos: [[160, 132, 232], [124, 88, 216], [204, 84, 168], [246, 156, 100]] as RGB[] },
  // thermal green on black, as on a scanner console
  dark: { lo: [16, 46, 40] as RGB, hi: [30, 82, 68] as RGB, neg: [9, 22, 28] as RGB,
          pos: [[40, 112, 92], [76, 168, 134], [160, 216, 172], [236, 246, 212]] as RGB[] },
};

export interface DotBrainProps {
  layout: BrainLayout | null;
  /** view ids to draw, laid out left to right (wraps into rows of `columns`) */
  views?: string[];
  columns?: number;
  theme?: "light" | "dark";
  /** Per-cell activity in [-1, 1], indexed like the layout's cells. Read every frame. */
  valuesRef?: React.MutableRefObject<Float32Array | null>;
  /** With no data, draw a slow decorative sweep instead. */
  ambient?: boolean;
  /** System index to emphasise (others dim). */
  highlight?: number | null;
  onHover?: (system: number | null) => void;
  className?: string;
}

const ALL = ["left_lateral", "right_lateral", "left_medial", "right_medial"];

export default function DotBrain({ layout, views = ALL, columns, theme = "dark", valuesRef, ambient, highlight = null, onHover, className }: DotBrainProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hl = useRef<number | null>(highlight);
  hl.current = highlight;
  const hover = useRef(onHover);
  hover.current = onHover;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const ctx = canvas.getContext("2d")!;
    const cols = columns ?? views.length;
    const rows = Math.ceil(views.length / cols);
    const offsets: Record<string, number> = {};
    let acc = 0;
    for (const v of layout.views) { offsets[v.id] = acc; acc += v.cells.length; }
    const chosen = views.map((id) => layout.views.find((v) => v.id === id)!).filter(Boolean);
    const maxW = Math.max(...chosen.map((v) => v.w));
    const maxH = Math.max(...chosen.map((v) => v.h));
    const gap = 3; // cells of space between views
    const totalW = cols * maxW + (cols - 1) * gap;
    const totalH = rows * maxH + (rows - 1) * gap;
    canvas.style.aspectRatio = `${totalW} / ${totalH}`;

    let width = 0, height = 0, cell = 1, raf = 0, visible = true;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      width = r.width; height = r.height;
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      cell = Math.min(width / totalW, height / totalH);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting; });
    io.observe(canvas);

    const th = THEMES[theme];
    const origin = (i: number) => {
      const ox = (width - totalW * cell) / 2 + (i % cols) * (maxW + gap) * cell;
      const oy = (height - totalH * cell) / 2 + Math.floor(i / cols) * (maxH + gap) * cell;
      return [ox, oy];
    };

    // One tiny offscreen image per view (1 px per cell). Scaled up with smoothing it
    // becomes the soft thermal underlay; crisp dots are drawn over it.
    const under = chosen.map((view) => {
      const c = document.createElement("canvas");
      c.width = view.w + 2; c.height = view.h + 2;
      const cx = c.getContext("2d")!;
      return { c, cx, img: cx.createImageData(view.w + 2, view.h + 2) };
    });
    const dot: RGB = theme === "light" ? [255, 255, 255] : [238, 248, 220];

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!visible || width === 0) return;
      const t = now / 1000;
      const vals = valuesRef?.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      chosen.forEach((view, vi) => {
        const [ox, oy] = origin(vi);
        const base = offsets[view.id];
        const x0 = ox + ((maxW - view.w) / 2) * cell, y0 = oy + ((maxH - view.h) / 2) * cell;
        const u = under[vi];
        const data = u.img.data;
        data.fill(0);
        const W = view.w + 2;
        const n = view.cells.length;
        const vv = new Float32Array(n);
        for (let k = 0; k < n; k++) {
          const [cx, cy, shade, sys] = view.cells[k];
          let v: number;
          if (vals) v = vals[base + k];
          else if (ambient) {
            const a = Math.sin(cx * 0.16 + t * 0.55) * Math.cos(cy * 0.21 - t * 0.4);
            const b = Math.sin((cx + cy) * 0.09 - t * 0.3 + vi);
            v = Math.max(-0.3, a * 0.6 + b * 0.5);
          } else v = 0;
          const dimmed = hl.current !== null && sys !== hl.current;
          if (dimmed) v = Math.min(v, 0) * 0.3;
          else if (hl.current !== null) v = Math.max(v, 0.55);
          vv[k] = v;
          let rgb = mix(th.lo, th.hi, shade);
          if (v > 0.03) rgb = mix(rgb, ramp(th.pos, v), Math.min(1, 0.3 + v * 1.1));
          else if (v < -0.03) rgb = mix(rgb, th.neg, Math.min(1, -v));
          const o = ((cy + 1) * W + cx + 1) * 4;
          data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2]; data[o + 3] = dimmed ? 150 : 255;
        }
        u.cx.putImageData(u.img, 0, 0);
        ctx.drawImage(u.c, x0 - cell, y0 - cell, (view.w + 2) * cell, (view.h + 2) * cell);
        for (let k = 0; k < n; k++) {
          const v = vv[k];
          const c = view.cells[k];
          const a = theme === "light" ? 0.34 + 0.6 * Math.max(0, v) + 0.1 * c[2] : 0.1 + 0.75 * Math.max(0, v) + 0.08 * c[2];
          if (a < 0.04) continue;
          const size = cell * (0.3 + 0.3 * Math.max(0, v));
          const off = (cell - size) / 2;
          ctx.fillStyle = `rgba(${dot[0]},${dot[1]},${dot[2]},${Math.min(1, a)})`;
          ctx.fillRect(x0 + c[0] * cell + off, y0 + c[1] * cell + off, size, size);
        }
      });
    };
    raf = requestAnimationFrame(draw);

    const move = (e: MouseEvent) => {
      if (!hover.current) return;
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      let found: number | null = null;
      chosen.forEach((view, vi) => {
        const [ox, oy] = origin(vi);
        const gx = Math.floor((x - ox - ((maxW - view.w) / 2) * cell) / cell);
        const gy = Math.floor((y - oy - ((maxH - view.h) / 2) * cell) / cell);
        if (gx < 0 || gy < 0 || gx >= view.w || gy >= view.h) return;
        const hit = view.cells.find((c) => c[0] === gx && c[1] === gy);
        if (hit && hit[3] >= 0) found = hit[3];
      });
      hover.current(found);
    };
    const leave = () => hover.current?.(null);
    canvas.addEventListener("mousemove", move);
    canvas.addEventListener("mouseleave", leave);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      canvas.removeEventListener("mousemove", move); canvas.removeEventListener("mouseleave", leave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, views.join(","), columns, theme, ambient, valuesRef]);

  return <canvas ref={canvasRef} className={className} style={{ width: "100%", display: "block" }} aria-hidden />;
}

/** Centre of a system within a view, as fractions of the view box (for annotations). */
export function systemAnchor(layout: BrainLayout, viewId: string, sys: number): { x: number; y: number } | null {
  const v = layout.views.find((x) => x.id === viewId);
  if (!v) return null;
  let sx = 0, sy = 0, n = 0;
  for (const c of v.cells) if (c[3] === sys) { sx += c[0]; sy += c[1]; n++; }
  return n ? { x: (sx / n + 0.5) / v.w, y: (sy / n + 0.5) / v.h } : null;
}
