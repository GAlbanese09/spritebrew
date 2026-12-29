'use client';

/**
 * The Export page's lit preview (specs/normal-maps.md "Preview under a
 * moving light"; DESIGN room 2026-12-29-014 part 5). It plays the first
 * chosen animation under a point light, lit or as the normal map itself.
 * The light circles slowly while the preview is on screen and stops for
 * good once the person moves it, by pointing or with the arrow keys. With
 * reduced motion nothing circles or plays, and a frame stepper steps.
 * The maps are made one frame per task, so the page never freezes, and
 * made again when Strength changes. One announcement when they are ready.
 * It draws only when the light, the frame or the picture changes: the
 * circling light moves in steps, and once nothing more can change the loop
 * stops (REV 2026-12-29-264, HQ -265).
 */
import { useEffect, useRef, useState } from 'react';
import { loadImage } from '@/lib/spriteUtils';
import { cellDepth, normalCell, slopeFromDepth, type RgbaPicture } from '@/lib/normalMap';
import { circleAt, lightAfterKey, lightFromPoint, litFrame, sameLight, type LightAt } from '@/lib/normalLight';
import { NORMAL_READY, PREVIEW_HEADING, PREVIEW_HINT, VIEW_LIT, VIEW_NORMAL, previewName } from '@/lib/normalMapWords';
import type { SpriteAnimation } from '@/lib/types';

interface Props {
  animation: SpriteAnimation;
  frameDataUrls: Map<string, string>;
  /** The frame size as exported. */
  width: number;
  height: number;
  /** 0 (Soft) to 1 (Strong). */
  strength: number;
}

/** The longest side the preview is drawn at, in CSS pixels. */
const MAX_DRAWN = 360;
const MIN_DRAWN_H = 200;

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return reduced;
}

export default function NormalMapPreview({ animation, frameDataUrls, width, height, strength }: Props) {
  const w = Math.max(1, Math.floor(width)), h = Math.max(1, Math.floor(height));
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [colors, setColors] = useState<RgbaPicture[]>([]);
  const [normals, setNormals] = useState<RgbaPicture[]>([]);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<'lit' | 'normal'>('lit');
  const [frame, setFrame] = useState(0);
  const [light, setLight] = useState<LightAt>({ x: -w * 0.25, y: -h * 0.25 });
  const [onScreen, setOnScreen] = useState(false);
  const [boxW, setBoxW] = useState(0);
  const moved = useRef(false);

  // The frames' colors, at the size they are exported.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const out: RgbaPicture[] = [];
      for (const f of animation.frames) {
        const url = frameDataUrls.get(f.id);
        if (!url) continue;
        try {
          const img = await loadImage(url);
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d')!;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, 0, 0, w, h);
          out.push({ width: w, height: h, data: ctx.getImageData(0, 0, w, h).data });
        } catch {
          // A frame that does not load is left out of the preview, as the export leaves it out.
        }
      }
      if (!cancelled) {
        setColors(out);
        setFrame(0);
      }
    })();
    return () => { cancelled = true; };
  }, [animation, frameDataUrls, w, h]);

  // The normal maps: one slope from the deepest frame, one frame per task.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (colors.length === 0) return;
      let depth = 0;
      for (const c of colors) depth = Math.max(depth, cellDepth(c, { x: 0, y: 0, w, h }));
      const slopePx = slopeFromDepth(depth);
      const out: RgbaPicture[] = [];
      for (const c of colors) {
        await new Promise((r) => setTimeout(r, 0));
        if (cancelled) return;
        const data = new Uint8ClampedArray(w * h * 4);
        normalCell(c, { x: 0, y: 0, w, h }, data, { strength, slopePx });
        out.push({ width: w, height: h, data });
      }
      if (!cancelled) {
        setNormals(out);
        setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [colors, strength, w, h]);

  // Circles only while on screen.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => setOnScreen(entries.some((e) => e.isIntersecting)));
    io.observe(el);
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => { io.disconnect(); ro.disconnect(); };
  }, []);

  // Plays the animation and circles the light, unless reduced motion asks
  // for stillness. State is set only on a change, so a tick that lands
  // between a frame and a step draws nothing.
  useEffect(() => {
    if (reduced || !onScreen || normals.length === 0) return;
    let raf = 0;
    const start = performance.now();
    const msPerFrame = 1000 / Math.max(1, animation.fps || 8);
    const tick = (now: number) => {
      const t = now - start;
      if (normals.length > 1) setFrame(Math.floor(t / msPerFrame) % normals.length);
      if (!moved.current) {
        const next = circleAt(t, w, h);
        setLight((prev) => (sameLight(prev, next) ? prev : next));
      }
      // The light was moved and there is one frame: nothing more changes.
      if (moved.current && normals.length < 2) return;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced, onScreen, normals.length, animation.fps, w, h]);

  // Draws the frame, lit or as the map.
  useEffect(() => {
    const canvas = canvasRef.current;
    const i = Math.min(frame, normals.length - 1);
    if (!canvas || i < 0 || !colors[i] || !normals[i]) return;
    const pic = view === 'lit' ? litFrame(colors[i], normals[i], light) : normals[i];
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    img.data.set(pic.data);
    ctx.putImageData(img, 0, 0);
  }, [frame, colors, normals, view, light, w, h]);

  const moveTo = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    moved.current = true;
    const next = lightFromPoint(e.clientX - r.left, e.clientY - r.top, r.width, r.height, w, h);
    setLight((prev) => (sameLight(prev, next) ? prev : next));
  };

  // Whole-pixel scale that fits the box, and at least 200 px tall where it fits.
  const avail = Math.max(1, Math.min(boxW || MAX_DRAWN, MAX_DRAWN));
  let scale = Math.max(1, Math.floor(avail / w));
  if (h * scale < MIN_DRAWN_H) scale = Math.max(scale, Math.min(Math.floor(avail / w), Math.ceil(MIN_DRAWN_H / h)));
  const drawnW = w * scale, drawnH = h * scale;
  const count = normals.length;

  const viewButton = (v: 'lit' | 'normal', label: string) => (
    <button
      type="button"
      aria-pressed={view === v}
      onClick={() => setView(v)}
      className={`px-3 py-1 text-xs font-mono rounded border pointer-coarse:min-h-11 ${view === v ? 'border-accent-amber text-accent-amber bg-accent-amber-glow' : 'border-border-default text-text-secondary hover:border-border-strong'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-2 w-full">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-[10px] font-mono text-text-muted uppercase tracking-wider">{PREVIEW_HEADING}</p>
        <div className="flex gap-1" role="group" aria-label={`${VIEW_LIT} or ${VIEW_NORMAL}`}>
          {viewButton('lit', VIEW_LIT)}
          {viewButton('normal', VIEW_NORMAL)}
        </div>
      </div>
      <div ref={boxRef} className="w-full min-h-[200px] rounded-lg border border-border-default bg-bg-elevated flex items-center justify-center p-2">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={previewName(animation.name)}
          tabIndex={0}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); moveTo(e); }}
          onPointerMove={(e) => { if (e.buttons || e.pointerType === 'touch') moveTo(e); }}
          onKeyDown={(e) => {
            const next = lightAfterKey(light, e.key, w, h);
            if (!next) return;
            e.preventDefault();
            moved.current = true;
            setLight((prev) => (sameLight(prev, next) ? prev : next));
          }}
          className="touch-none cursor-crosshair focus:outline focus:outline-2 focus:outline-accent-amber"
          style={{ width: drawnW, height: drawnH, imageRendering: 'pixelated' }}
        />
      </div>
      <p className="text-[11px] font-mono text-text-muted">{PREVIEW_HINT}</p>
      {reduced && count > 1 && (
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setFrame((f) => (f - 1 + count) % count)} className="px-3 py-1 text-xs font-mono rounded border border-border-default text-text-secondary pointer-coarse:min-h-11">Previous frame</button>
          <span className="text-[11px] font-mono text-text-muted">{Math.min(frame, count - 1) + 1} of {count}</span>
          <button type="button" onClick={() => setFrame((f) => (f + 1) % count)} className="px-3 py-1 text-xs font-mono rounded border border-border-default text-text-secondary pointer-coarse:min-h-11">Next frame</button>
        </div>
      )}
      {/* One announcement: ready stays true when Strength makes the maps again. */}
      <p className="sr-only" aria-live="polite">{ready ? NORMAL_READY : ''}</p>
    </div>
  );
}
