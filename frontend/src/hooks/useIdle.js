import { useEffect, useRef } from 'react';

export default function useIdle(ms, onIdle, enabled = true) {
  const timer = useRef(null);

  useEffect(() => {
    if (!enabled) return undefined;
    const bump = () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(onIdle, ms);
    };
    bump();
    const events = ['pointerdown', 'touchstart', 'keydown', 'mousemove'];
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      events.forEach((e) => window.removeEventListener(e, bump));
    };
  }, [ms, onIdle, enabled]);
}
