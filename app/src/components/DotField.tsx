import { useEffect, useRef } from "react";

/** Three layers of dots that ease toward the cursor (each layer moves a different amount, so it reads as depth). Static when `enabled` is false. */
export default function DotField({ enabled, className = "" }: { enabled: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mouse = useRef({ x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 });
  useEffect(() => {
    const cv = ref.current!, g = cv.getContext("2d")!; let raf = 0, w = 0, h = 0;
    const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#5B7CFF";
    const size = () => { const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); w = r.width; h = r.height; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0); };
    const draw = () => {
      const m = mouse.current; m.x += (m.tx - m.x) * 0.08; m.y += (m.ty - m.y) * 0.08;
      g.clearRect(0, 0, w, h); const col = accent(), mx = m.x * w, my = m.y * h;
      const layers = [{ gap: 34, r: 1.1, k: 6, a: 0.22 }, { gap: 34, r: 1.5, k: 16, a: 0.34 }, { gap: 68, r: 2.2, k: 34, a: 0.5 }];
      layers.forEach((L, li) => {
        const ox = (0.5 - m.x) * L.k, oy = (0.5 - m.y) * L.k, off = li * 11;
        for (let x = -L.gap + off; x < w + L.gap; x += L.gap) for (let y = -L.gap + off; y < h + L.gap; y += L.gap) {
          const px = x + ox, py = y + oy, d = Math.hypot(px - mx, py - my), near = enabled ? Math.max(0, 1 - d / 240) : 0;
          g.globalAlpha = Math.min(1, L.a + near * 0.9); g.fillStyle = near > 0.05 ? col : "#8B92A8";
          g.beginPath(); g.arc(px, py, L.r + near * 3.2, 0, 6.2832); g.fill();
        }
      });
      g.globalAlpha = 1;
      if (enabled) raf = requestAnimationFrame(draw);
    };
    size(); draw();
    const onMove = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); mouse.current.tx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); mouse.current.ty = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); };
    const ro = new ResizeObserver(() => { size(); if (!enabled) draw(); }); ro.observe(cv);
    if (enabled) addEventListener("pointermove", onMove);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); removeEventListener("pointermove", onMove); };
  }, [enabled]);
  return <canvas ref={ref} data-testid="dot-field" data-parallax={enabled ? "on" : "off"} aria-hidden className={`absolute inset-0 w-full h-full ${className}`} />;
}
