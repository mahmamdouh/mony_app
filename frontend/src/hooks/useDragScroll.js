import { useEffect } from 'react';

const DRAG_THRESHOLD = 8;
const FRICTION = 0.94;

/**
 * Drag-to-scroll with momentum for mouse/pen input (and touch that a compositor
 * delivers as mouse events). Real touch input keeps the browser's native scrolling.
 */
export default function useDragScroll(ref, axis = 'y') {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const horizontal = axis === 'x';
    const pos = (e) => (horizontal ? e.clientX : e.clientY);
    const getScroll = () => (horizontal ? el.scrollLeft : el.scrollTop);
    const setScroll = (v) => {
      if (horizontal) el.scrollLeft = v;
      else el.scrollTop = v;
    };

    let pointerId = null;
    let start = 0;
    let startScroll = 0;
    let last = 0;
    let lastT = 0;
    let velocity = 0;
    let moved = false;
    let raf = 0;

    const swallowClick = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
    };

    const onDown = (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      if (e.target.closest('input, select, textarea, [data-no-drag]')) return;
      cancelAnimationFrame(raf);
      pointerId = e.pointerId;
      start = last = pos(e);
      startScroll = getScroll();
      lastT = performance.now();
      velocity = 0;
      moved = false;
    };

    const onMove = (e) => {
      if (pointerId === null || e.pointerId !== pointerId) return;
      const delta = pos(e) - start;
      if (!moved && Math.abs(delta) < DRAG_THRESHOLD) return;
      moved = true;
      setScroll(startScroll - delta);
      const now = performance.now();
      velocity = (pos(e) - last) / Math.max(1, now - lastT);
      last = pos(e);
      lastT = now;
    };

    const onUp = (e) => {
      if (pointerId === null || e.pointerId !== pointerId) return;
      pointerId = null;
      if (!moved) return;
      window.addEventListener('click', swallowClick, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', swallowClick, { capture: true }), 60);
      let v = velocity * 16;
      const step = () => {
        if (Math.abs(v) < 0.4) return;
        setScroll(getScroll() - v);
        v *= FRICTION;
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };

    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [ref, axis]);
}
