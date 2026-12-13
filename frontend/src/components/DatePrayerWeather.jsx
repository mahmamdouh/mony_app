import { PRAYER_LABELS } from '../constants';

function formatCountdown(seconds) {
  if (seconds == null || seconds < 0) return '--:--:--';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

export default function DatePrayerWeather({ now, compact = false }) {
  const g = now?.gregorian || {};
  const h = now?.hijri || {};
  const prayers = now?.prayers || {};
  const next = now?.nextPrayer;
  const weather = now?.weather || {};
  const clock = now?.clock || '';

  const nextLabel = PRAYER_LABELS.find((p) => p.id === next?.name)?.ar || next?.name || '';

  return (
    <div className={`flex flex-col gap-2 ${compact ? '' : 'gap-3'}`}>
      <div className="glass rounded-2xl px-4 py-3 text-center">
        <p className="text-4xl sm:text-5xl font-black tracking-tight tabular-nums drop-shadow">{clock.slice(0, 5)}</p>
        <p className="mt-1 text-sm sm:text-base font-bold">
          {g.weekdayAr} {g.day} {g.monthNameAr} {g.year}
        </p>
        <p className="text-family-gold text-sm sm:text-base font-bold" dir="rtl">
          {h.formattedAr || `${h.weekday || ''} ${h.day || ''} ${h.month || ''} ${h.year || ''}`}
        </p>
      </div>

      <div className="glass rounded-2xl px-3 py-2">
        <div className="flex items-center justify-between mb-2 text-xs sm:text-sm">
          <span className="font-bold text-family-gold">
            {next ? `التالي: ${nextLabel} ${next.time}` : 'مواقيت الصلاة'}
          </span>
          <span className="tabular-nums font-black">{formatCountdown(next?.seconds)}</span>
        </div>
        <div className="grid grid-cols-6 gap-1">
          {PRAYER_LABELS.map((p) => (
            <div
              key={p.id}
              className={`rounded-xl px-1 py-1 text-center ${next?.name === p.id ? 'bg-family-gold/30' : 'bg-white/5'}`}
            >
              <div className="text-[10px] sm:text-xs opacity-80">{p.ar}</div>
              <div className="text-xs sm:text-sm font-bold tabular-nums">{(prayers[p.id] || '--:--').slice(0, 5)}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="glass rounded-2xl px-4 py-2 flex items-center justify-between">
        <div>
          <p className="text-xs opacity-80">الطقس</p>
          <p className="font-bold">{weather.descriptionAr || weather.descriptionEn || '—'}</p>
        </div>
        <p className="text-3xl font-black tabular-nums">
          {weather.temperature != null ? `${Math.round(weather.temperature)}°` : '—'}
        </p>
      </div>
    </div>
  );
}
