import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { useI18n } from '../i18n';

const SLIDE_MS = 5000;

/** Fullscreen photo slideshow. Swipe, or use the arrows. Auto-advances until paused. */
export default function PhotoViewer({ photos, startIndex = 0, onClose }) {
  const { t, dir } = useI18n();
  const [index, setIndex] = useState(startIndex);
  const [playing, setPlaying] = useState(true);
  const origin = useRef(null);
  const count = photos?.length || 0;
  const photo = count ? photos[Math.min(index, count - 1)] : null;

  const step = (delta) => {
    if (count < 2) return;
    setIndex((i) => (i + delta + count) % count);
  };

  useEffect(() => {
    if (!playing || count < 2) return undefined;
    const id = window.setInterval(() => step(1), SLIDE_MS);
    return () => window.clearInterval(id);
    // Restart the timer after a manual change so a swipe is not immediately skipped.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, count, index]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
      const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
      if (e.key === forward) step(1);
      if (e.key === back) step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!photo) return null;

  const onDown = (e) => {
    if (e.target.closest('button')) return;
    origin.current = e.clientX;
  };
  const onUp = (e) => {
    if (origin.current == null) return;
    const dx = e.clientX - origin.current;
    origin.current = null;
    const forward = dir === 'rtl' ? dx > 48 : dx < -48;
    const back = dir === 'rtl' ? dx < -48 : dx > 48;
    if (forward) step(1);
    else if (back) step(-1);
  };

  const PrevIcon = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const NextIcon = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return (
    <div
      className="fixed inset-0 z-50 bg-black flex flex-col"
      data-no-drag
      onPointerDown={onDown}
      onPointerUp={onUp}
    >
      <div className="absolute top-0 inset-x-0 z-10 p-2 flex items-center gap-2 bg-gradient-to-b from-black/80 to-transparent">
        <p className="flex-1 min-w-0 truncate font-black text-lg px-2" dir="auto">{photo.title}</p>
        <span className="text-sm font-bold text-white/80 tabular-nums">{index + 1}/{count}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('back')}
          className="touch-btn w-14 h-14 rounded-full bg-white/15 ring-1 ring-white/25 flex items-center justify-center active:scale-95"
        >
          <X className="w-8 h-8" />
        </button>
      </div>
      <img
        key={photo.id}
        src={photo.url}
        alt={photo.title}
        draggable={false}
        className="w-full h-full object-contain select-none"
      />
      <div className="absolute bottom-0 inset-x-0 z-10 p-3 flex items-center justify-center gap-3 bg-gradient-to-t from-black/80 to-transparent">
        <button type="button" onClick={() => step(-1)} aria-label={t('prevSurah')} className="touch-btn w-14 h-14 rounded-full bg-white/15 flex items-center justify-center active:scale-95">
          <PrevIcon className="w-7 h-7" />
        </button>
        <button
          type="button"
          onClick={() => setPlaying((v) => !v)}
          className="touch-btn h-14 px-5 rounded-full bg-family-gold text-family-ink font-black flex items-center gap-2 active:scale-95"
        >
          {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current" />}
          {playing ? t('slideshowPause') : t('slideshow')}
        </button>
        <button type="button" onClick={() => step(1)} aria-label={t('nextSurah')} className="touch-btn w-14 h-14 rounded-full bg-white/15 flex items-center justify-center active:scale-95">
          <NextIcon className="w-7 h-7" />
        </button>
      </div>
    </div>
  );
}
