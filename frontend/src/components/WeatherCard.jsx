import { useRef, useState } from 'react';
import { Droplets, Sunrise, Sunset, Umbrella, Wind } from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import { WeatherFx, WeatherIcon } from './weather';
import { weatherTheme } from './weatherCodes';

const round = (v) => (v === null || v === undefined ? '--' : Math.round(v));

/** Live weather; `compact` shows either the hourly strip or the coming days (tap to switch). */
export default function WeatherCard({ weather, compact = false }) {
  const { t, weatherText, weekdayShort } = useI18n();
  const [showDays, setShowDays] = useState(false);
  const hoursRef = useRef(null);
  useDragScroll(hoursRef, 'x');

  if (!weather || weather.temperature === undefined) {
    return (
      <section className={`card flex items-center justify-center ${compact ? 'min-h-[120px]' : 'min-h-[200px]'} text-white/60`}>
        {t('loading')}
      </section>
    );
  }

  const { code, isDay } = weather;
  const days = (weather.daily || []).slice(1, 5);
  const todayRain = weather.daily?.[0]?.precip;
  const hours = compact ? (weather.hourly || []).slice(0, 6) : weather.hourly || [];

  const hourly = (
    <div ref={hoursRef} className={`flex gap-1.5 ${compact ? '' : 'overflow-x-auto touch-pan-x'}`}>
      {hours.map((h) => (
        <div key={h.time} className={`${compact ? 'flex-1 min-w-0' : 'shrink-0 w-[52px]'} rounded-2xl bg-black/20 py-1.5 flex flex-col items-center gap-0.5`}>
          <span className="text-[11px] font-bold text-white/80 tabular-nums">{h.time}</span>
          <WeatherIcon code={h.code} isDay={h.isDay} className="w-6 h-6" />
          <span className="text-sm font-black tabular-nums">{round(h.temperature)}°</span>
          {!compact && h.precip > 0 && <span className="text-[10px] text-sky-100 tabular-nums">{h.precip}%</span>}
        </div>
      ))}
    </div>
  );

  const daily = (
    <div className="grid grid-cols-4 gap-1.5">
      {days.map((d) => (
        <div key={d.date} className="rounded-2xl bg-black/20 py-1.5 flex flex-col items-center">
          <span className="text-[11px] font-bold text-white/85">{weekdayShort(new Date(`${d.date}T12:00:00`))}</span>
          <WeatherIcon code={d.code} className="w-6 h-6 my-0.5" />
          <span className="text-xs font-black tabular-nums">
            {round(d.max)}° <span className="text-white/60 font-semibold">{round(d.min)}°</span>
          </span>
        </div>
      ))}
    </div>
  );

  return (
    <section
      className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${weatherTheme(code, isDay)} shadow-xl ring-1 ring-white/15 shrink-0`}
      onClick={compact ? () => setShowDays((s) => !s) : undefined}
    >
      <WeatherFx code={code} isDay={isDay} />
      <div className={`relative ${compact ? 'p-2.5' : 'p-3'} flex flex-col gap-2`}>
        <div className="flex items-center gap-3">
          <WeatherIcon code={code} isDay={isDay} className={`${compact ? 'w-12 h-12' : 'w-16 h-16'} shrink-0`} animate />
          <div className="min-w-0">
            <div className="flex items-start leading-none">
              <span className={`${compact ? 'text-4xl' : 'text-5xl'} font-black tabular-nums tracking-tight`}>{round(weather.temperature)}</span>
              <span className="text-2xl font-bold mt-0.5">°</span>
            </div>
            <p className="text-base font-bold truncate mt-1">{weatherText(code)}</p>
          </div>
          <div className="ms-auto text-xs font-semibold flex flex-col gap-1 text-white/90">
            <span>{t('feelsLike')} {round(weather.feelsLike)}°</span>
            <span className="flex items-center gap-1"><Droplets className="w-3.5 h-3.5" />{round(weather.humidity)}%</span>
            <span className="flex items-center gap-1"><Wind className="w-3.5 h-3.5" />{round(weather.wind)} {t('kmh')}</span>
            {!compact && todayRain !== undefined && todayRain !== null && (
              <span className="flex items-center gap-1"><Umbrella className="w-3.5 h-3.5" />{todayRain}%</span>
            )}
          </div>
        </div>

        {compact ? (showDays ? daily : hourly) : (
          <>
            {hourly}
            {daily}
            <div className="flex items-center justify-between text-[11px] text-white/80 font-semibold">
              <span className="flex items-center gap-1"><Sunrise className="w-3.5 h-3.5" />{weather.sunrise}</span>
              <span>{t('updatedAt')} {weather.updatedAt}</span>
              <span className="flex items-center gap-1"><Sunset className="w-3.5 h-3.5" />{weather.sunset}</span>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
