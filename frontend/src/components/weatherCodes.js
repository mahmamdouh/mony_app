export function weatherKind(code) {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if ([51, 53, 55, 56, 57].includes(code)) return 'drizzle';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'rain';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if (code === 96 || code === 99) return 'hail';
  if (code === 95) return 'thunder';
  return 'cloudy';
}

const THEMES = {
  clear: { day: 'from-sky-500 via-sky-600 to-amber-500', night: 'from-indigo-950 via-slate-900 to-indigo-800' },
  partly: { day: 'from-sky-600 via-sky-700 to-slate-500', night: 'from-slate-900 via-indigo-950 to-slate-700' },
  cloudy: { day: 'from-slate-500 via-slate-600 to-slate-800', night: 'from-slate-800 via-slate-900 to-slate-700' },
  fog: { day: 'from-slate-400 via-slate-500 to-zinc-700', night: 'from-zinc-700 via-slate-800 to-zinc-900' },
  drizzle: { day: 'from-sky-700 via-slate-700 to-slate-800', night: 'from-slate-800 via-sky-950 to-slate-900' },
  rain: { day: 'from-sky-800 via-slate-800 to-slate-900', night: 'from-slate-900 via-sky-950 to-slate-950' },
  snow: { day: 'from-sky-300 via-slate-400 to-sky-700', night: 'from-slate-600 via-sky-900 to-slate-800' },
  thunder: { day: 'from-violet-900 via-slate-800 to-slate-950', night: 'from-violet-950 via-slate-900 to-black' },
  hail: { day: 'from-cyan-800 via-slate-800 to-slate-900', night: 'from-cyan-950 via-slate-900 to-black' },
};

export function weatherTheme(code, isDay = true) {
  return THEMES[weatherKind(code)][isDay ? 'day' : 'night'];
}
