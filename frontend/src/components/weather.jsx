import {
  Cloud, CloudDrizzle, CloudFog, CloudHail, CloudLightning, CloudMoon, CloudRain, CloudSnow,
  CloudSun, Cloudy, Moon, Snowflake, Sun,
} from 'lucide-react';
import { weatherKind } from './weatherCodes';

const ICONS = {
  clear: { day: [Sun, 'text-amber-300'], night: [Moon, 'text-indigo-100'] },
  partly: { day: [CloudSun, 'text-amber-200'], night: [CloudMoon, 'text-indigo-100'] },
  cloudy: { day: [Cloudy, 'text-slate-100'], night: [Cloud, 'text-slate-200'] },
  fog: { day: [CloudFog, 'text-slate-200'], night: [CloudFog, 'text-slate-300'] },
  drizzle: { day: [CloudDrizzle, 'text-sky-200'], night: [CloudDrizzle, 'text-sky-200'] },
  rain: { day: [CloudRain, 'text-sky-300'], night: [CloudRain, 'text-sky-300'] },
  snow: { day: [CloudSnow, 'text-white'], night: [Snowflake, 'text-sky-100'] },
  thunder: { day: [CloudLightning, 'text-yellow-200'], night: [CloudLightning, 'text-yellow-200'] },
  hail: { day: [CloudHail, 'text-cyan-100'], night: [CloudHail, 'text-cyan-100'] },
};

export function WeatherIcon({ code, isDay = true, className = 'w-8 h-8', animate = false }) {
  const kind = weatherKind(code);
  const [Icon, color] = ICONS[kind][isDay ? 'day' : 'night'];
  const motion = animate
    ? kind === 'clear' && isDay ? 'wx-spin' : 'wx-float'
    : '';
  return <Icon className={`${className} ${color} ${motion} drop-shadow`} strokeWidth={1.8} />;
}

/** Lightweight animated layer (rain streaks, snowflakes, sun glow, lightning flash). */
export function WeatherFx({ code, isDay = true }) {
  const kind = weatherKind(code);
  const drops = (n, cls) => Array.from({ length: n }, (_, i) => (
    <span
      key={i}
      className={cls}
      style={{
        insetInlineStart: `${(i * 37) % 100}%`,
        animationDelay: `${((i * 0.29) % 1.6).toFixed(2)}s`,
        animationDuration: `${(0.9 + ((i * 7) % 5) * 0.12).toFixed(2)}s`,
      }}
    />
  ));
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {kind === 'clear' && isDay && <div className="wx-sun-glow" />}
      {(kind === 'rain' || kind === 'thunder' || kind === 'hail') && drops(16, 'wx-drop')}
      {kind === 'drizzle' && drops(9, 'wx-drop wx-drop-light')}
      {kind === 'snow' && drops(14, 'wx-flake')}
      {(kind === 'thunder' || kind === 'hail') && <div className="wx-flash" />}
      {kind === 'fog' && <div className="wx-fog" />}
    </div>
  );
}
