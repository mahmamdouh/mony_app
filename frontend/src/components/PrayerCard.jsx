import { MapPin, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n';

const ORDER = ['Fajr', 'Shuruq', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const AZAN_PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

function atTime(base, hhmm, addDays = 0) {
  const [h, m] = String(hhmm).split(':').map(Number);
  const d = new Date(base);
  d.setDate(d.getDate() + addDays);
  d.setHours(h, m, 0, 0);
  return d;
}

function computeNextPrayer(prayers, now) {
  if (!prayers) return null;
  for (const name of AZAN_PRAYERS) {
    if (!prayers[name]) continue;
    const at = atTime(now, prayers[name]);
    if (at > now) return { name, time: prayers[name], at };
  }
  if (!prayers.Fajr) return null;
  return { name: 'Fajr', time: prayers.Fajr, at: atTime(now, prayers.Fajr, 1), tomorrow: true };
}

function formatCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

export default function PrayerCard({ prayers, iqama, jumua, now, mosque, switching, onSwitchMosque }) {
  const { t, lang, prayer } = useI18n();
  const next = computeNextPrayer(prayers, now);
  const isFriday = now.getDay() === 5;
  const mosqueName = mosque ? (lang === 'ar' ? mosque.nameAr : mosque.nameEn) : '';

  return (
    <section className="card p-3 flex flex-col gap-3">
      <div className="flex items-stretch gap-3">
        <div className="flex-1 min-w-0 rounded-2xl bg-gradient-to-br from-family-gold/25 to-family-teal/20 ring-1 ring-family-gold/40 px-3 py-2">
          <p className="text-xs font-bold text-family-gold">{t('nextPrayer')}{next?.tomorrow ? ` · ${t('tomorrow')}` : ''}</p>
          <div className="flex items-baseline gap-2 mt-0.5">
            <span className="text-3xl font-black">{next ? prayer(next.name) : '--'}</span>
            <span className="text-xl font-bold tabular-nums text-white/90">{next?.time}</span>
          </div>
          <p className="text-[2.1rem] leading-tight font-black tabular-nums text-family-gold tracking-wider" dir="ltr">
            {next ? formatCountdown(next.at - now) : '--:--:--'}
          </p>
          {iqama?.[next?.name] && (
            <p className="text-xs font-semibold text-white/75">{t('iqama')} {iqama[next.name]}</p>
          )}
        </div>

        <button
          type="button"
          onClick={onSwitchMosque}
          className="touch-btn w-[34%] shrink-0 rounded-2xl bg-white/5 ring-1 ring-white/10 px-2 py-2 flex flex-col items-center justify-center gap-1 text-center active:scale-[0.97] transition"
        >
          <MapPin className="w-5 h-5 text-family-teal" />
          <span className="text-[11px] font-bold text-white/60">{t('mosque')}</span>
          <span className="text-sm font-black leading-snug line-clamp-2">{mosqueName}</span>
          <RefreshCw className={`w-4 h-4 text-white/50 ${switching ? 'animate-spin' : ''}`} />
          {isFriday && jumua && (
            <span className="text-[11px] font-bold text-family-gold">{t('jumua')} {jumua}</span>
          )}
        </button>
      </div>

      <div className="flex-1 grid grid-cols-6 gap-1.5">
        {ORDER.map((id) => {
          const time = prayers?.[id];
          const active = next?.name === id && !next?.tomorrow;
          const past = time && !active && atTime(now, time) < now && !next?.tomorrow;
          const label = id === 'Dhuhr' && isFriday && jumua ? prayer('Jumua') : prayer(id);
          return (
            <div
              key={id}
              className={`rounded-2xl py-2 flex flex-col items-center justify-center gap-0.5 transition ${
                active
                  ? 'bg-family-gold text-family-ink shadow-lg shadow-family-gold/30 scale-[1.04]'
                  : `bg-white/[0.06] ring-1 ring-white/10 ${past ? 'opacity-50' : ''}`
              }`}
            >
              <span className="text-xs sm:text-sm font-bold">{label}</span>
              <span className="text-base sm:text-lg lg:text-xl font-black tabular-nums leading-tight">{time || '--:--'}</span>
              <span className={`text-[10px] font-semibold tabular-nums ${active ? 'text-family-ink/70' : 'text-white/55'}`}>
                {iqama?.[id] ? `${t('iqamaShort')} ${iqama[id]}` : '\u00a0'}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
