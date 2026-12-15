import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../i18n';

/** Fullscreen video player (local playback on this device). */
export default function VideoPlayer({ video, paused = false, onClose }) {
  const { t } = useI18n();
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (paused) {
      el.pause();
      return undefined;
    }
    const pending = el.play();
    if (pending && pending.catch) pending.catch(() => {});
    return undefined;
  }, [paused, video]);
  if (!video) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col" data-no-drag>
      <div className="absolute top-0 inset-x-0 z-10 p-2 flex items-center gap-2 bg-gradient-to-b from-black/80 to-transparent">
        <p className="flex-1 min-w-0 truncate font-black text-lg px-2" dir="auto">{video.title}</p>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('back')}
          className="touch-btn w-14 h-14 rounded-full bg-white/15 ring-1 ring-white/25 flex items-center justify-center active:scale-95"
        >
          <X className="w-8 h-8" />
        </button>
      </div>
      <video
        ref={ref}
        key={video.id}
        src={video.url}
        autoPlay
        controls
        playsInline
        controlsList="nodownload noremoteplayback"
        disablePictureInPicture
        onEnded={onClose}
        className="w-full h-full object-contain"
      />
    </div>
  );
}
