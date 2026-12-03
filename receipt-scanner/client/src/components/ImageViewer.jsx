import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IconMinus, IconPlus, IconFit } from './icons.jsx';

const MAX_SCALE = 6;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Receipt image with zoom + pan: wheel / pinch / buttons / keyboard (+ - 0 and arrows), drag to pan.
 * `scanning` shows a scan-line overlay while the server reads the receipt.
 */
export default function ImageViewer({ src, alt, scanning = false }) {
  const box = useRef(null);
  const [nat, setNat] = useState(null);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [fitMode, setFitMode] = useState(true);
  const [dragging, setDragging] = useState(false);
  const pointers = useRef(new Map());
  const gesture = useRef(null);

  const fitView = useCallback(() => {
    const el = box.current;
    if (!el || !nat) return null;
    const scale = Math.min(el.clientWidth / nat.w, el.clientHeight / nat.h, 1.5);
    return { scale, x: (el.clientWidth - nat.w * scale) / 2, y: (el.clientHeight - nat.h * scale) / 2 };
  }, [nat]);

  // (Re)fit whenever the image changes or the panel is resized, until the user zooms manually.
  useLayoutEffect(() => { setFitMode(true); setNat(null); }, [src]);
  useLayoutEffect(() => {
    if (fitMode) { const v = fitView(); if (v) setView(v); }
  }, [fitMode, fitView]);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => { if (fitMode) { const v = fitView(); if (v) setView(v); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitMode, fitView]);

  const zoomAt = useCallback((factor, cx, cy) => {
    const el = box.current;
    const minScale = (fitView()?.scale ?? 0.2) * 0.5;
    setFitMode(false);
    setView((v) => {
      const px = cx ?? el.clientWidth / 2;
      const py = cy ?? el.clientHeight / 2;
      const scale = clamp(v.scale * factor, minScale, MAX_SCALE);
      const k = scale / v.scale;
      return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  }, [fitView]);

  // React's onWheel is passive, so attach a non-passive listener to be able to preventDefault.
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const onPointerDown = (e) => {
    box.current.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
    }
    setDragging(true);
  };
  const onPointerMove = (e) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, cur);
    if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const r = box.current.getBoundingClientRect();
      zoomAt(dist / gesture.current.dist, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      gesture.current.dist = dist;
    } else if (pointers.current.size === 1) {
      setFitMode(false);
      setView((v) => ({ ...v, x: v.x + cur.x - prev.x, y: v.y + cur.y - prev.y }));
    }
  };
  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    gesture.current = null;
    if (!pointers.current.size) setDragging(false);
  };

  const onKeyDown = (e) => {
    const step = 60;
    const keys = {
      '+': () => zoomAt(1.25), '=': () => zoomAt(1.25), '-': () => zoomAt(0.8), '0': () => setFitMode(true),
      ArrowLeft: () => setView((v) => ({ ...v, x: v.x + step })), ArrowRight: () => setView((v) => ({ ...v, x: v.x - step })),
      ArrowUp: () => setView((v) => ({ ...v, y: v.y + step })), ArrowDown: () => setView((v) => ({ ...v, y: v.y - step })),
    };
    if (keys[e.key]) {
      e.preventDefault();
      if (e.key.startsWith('Arrow')) setFitMode(false);
      keys[e.key]();
    }
  };

  const actual = () => { setFitMode(false); setView((v) => { const el = box.current; const k = 1 / v.scale; return { scale: 1, x: el.clientWidth / 2 - (el.clientWidth / 2 - v.x) * k, y: el.clientHeight / 2 - (el.clientHeight / 2 - v.y) * k }; }); };

  return (
    <div className="viewer">
      <div
        ref={box}
        className={`viewer-stage ${dragging ? 'is-dragging' : ''}`}
        tabIndex={0}
        role="group"
        aria-label="Receipt image. Scroll or press plus and minus to zoom, drag or use arrow keys to pan, 0 to fit."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onDoubleClick={() => setFitMode(true)}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          onLoad={(e) => setNat({ w: e.target.naturalWidth, h: e.target.naturalHeight })}
          style={{ width: nat?.w, height: nat?.h, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, opacity: nat ? 1 : 0 }}
        />
        {scanning && (
          <div className="scan-overlay" aria-hidden="true">
            <div className="scan-line" />
            <span className="scan-label">Reading receipt…</span>
          </div>
        )}
      </div>
      <div className="viewer-bar">
        <div className="viewer-controls" role="toolbar" aria-label="Zoom controls">
          <button type="button" className="icon-btn" onClick={() => zoomAt(0.8)} aria-label="Zoom out" title="Zoom out (-)"><IconMinus /></button>
          <span className="zoom-label" aria-live="off">{Math.round(view.scale * 100)}%</span>
          <button type="button" className="icon-btn" onClick={() => zoomAt(1.25)} aria-label="Zoom in" title="Zoom in (+)"><IconPlus /></button>
          <button type="button" className="icon-btn" onClick={() => setFitMode(true)} aria-label="Fit to panel" title="Fit (0)"><IconFit /></button>
          <button type="button" className="btn btn-ghost btn-xs" onClick={actual}>100%</button>
        </div>
        <span className="viewer-hint">Scroll to zoom · drag to pan</span>
      </div>
    </div>
  );
}
