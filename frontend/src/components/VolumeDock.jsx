import { BookOpen, Minus, Moon, Music, Plus, Radio, Square, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '../i18n';

const TYPE_ICON = { radio: Radio, quran: BookOpen, song: Music, azan: Moon };
const TYPE_LABEL = { radio: 'radio', quran: 'quran', song: 'music', azan: 'azan' };

export default function VolumeDock({ audio, volume, muted, onVolume, onToggleMute, onStop }) {
  const { t } = useI18n();
  const playing = audio && audio.type && audio.type !== 'none';
  const Icon = TYPE_ICON[audio?.type] || Music;
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;
  const step = (d) => onVolume(Math.max(0, Math.min(100, volume + d)));

  return (
    <footer className="dock shrink-0 h-[62px] px-2 flex items-center gap-2" data-no-drag>
      <div className="flex items-center gap-2 min-w-0 w-[34%] sm:w-[38%]">
        <div className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${playing ? 'bg-family-teal/90 eq-pulse' : 'bg-white/10'}`}>
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold text-white/55 leading-none">{playing ? t('nowPlaying') : t('volume')}</p>
          <p className="text-sm font-bold truncate leading-tight mt-0.5">
            {playing ? (audio.label || t(TYPE_LABEL[audio.type] || 'music')) : t('nothingPlaying')}
          </p>
        </div>
        {playing && audio.type !== 'azan' && (
          <button type="button" onClick={onStop} aria-label={t('stop')} className="touch-btn shrink-0 rounded-xl bg-rose-500/90 flex items-center justify-center active:scale-95 transition">
            <Square className="w-4 h-4 fill-current" />
          </button>
        )}
      </div>

      <div className="flex-1 flex items-center gap-1.5 min-w-0" dir="ltr">
        <button type="button" onClick={onToggleMute} aria-label={muted ? t('unmute') : t('mute')} className={`touch-btn shrink-0 rounded-xl flex items-center justify-center ${muted ? 'bg-rose-500/80' : 'bg-white/10'} active:scale-95 transition`}>
          <VolIcon className="w-5 h-5" />
        </button>
        <button type="button" onClick={() => step(-5)} aria-label="-" className="hidden sm:flex touch-btn shrink-0 rounded-xl bg-white/10 items-center justify-center active:scale-95 transition">
          <Minus className="w-5 h-5" />
        </button>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={muted ? 0 : volume}
          onChange={(e) => onVolume(Number(e.target.value))}
          className="vol-range flex-1 min-w-0"
          style={{ '--vol': `${muted ? 0 : volume}%` }}
          aria-label={t('volume')}
        />
        <button type="button" onClick={() => step(5)} aria-label="+" className="hidden sm:flex touch-btn shrink-0 rounded-xl bg-white/10 items-center justify-center active:scale-95 transition">
          <Plus className="w-5 h-5" />
        </button>
        <span className="w-9 text-center text-sm font-black tabular-nums">{muted ? 0 : volume}</span>
      </div>
    </footer>
  );
}
