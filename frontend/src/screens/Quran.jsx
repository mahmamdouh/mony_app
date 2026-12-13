import { useEffect, useState } from 'react';
import { ArrowRight, Pause, Play } from 'lucide-react';
import { getReciters, getSurahs, playQuran } from '../api';

export default function Quran({ onBack }) {
  const [reciters, setReciters] = useState([]);
  const [surahs, setSurahs] = useState([]);
  const [reciterId, setReciterId] = useState('');
  const [surah, setSurah] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([getReciters(), getSurahs()])
      .then(([r, s]) => {
        if (!alive) return;
        setReciters(r || []);
        setSurahs(s || []);
        if (r?.[0]?.id) setReciterId(String(r[0].id));
        if (s?.[0]?.id) setSurah(s[0].id);
      })
      .catch(() => setError('تعذر تحميل قائمة القرآن. تحقق من الإنترنت.'))
      .finally(() => setLoading(false));
    return () => { alive = false; };
  }, []);

  const toggle = async () => {
    if (!reciterId) return;
    const next = !playing;
    setPlaying(next);
    try {
      await playQuran({ reciter_id: reciterId, surah: Number(surah), action: next ? 'play' : 'stop' });
    } catch {
      setPlaying(false);
      setError('تعذر تشغيل التلاوة.');
    }
  };

  const playNext = async () => {
    const nextSurah = Number(surah) >= 114 ? 1 : Number(surah) + 1;
    setSurah(nextSurah);
    setPlaying(true);
    await playQuran({ reciter_id: reciterId, surah: nextSurah, action: 'play' });
  };

  return (
    <div className="family-bg h-full w-full overflow-y-auto p-3 sm:p-4">
      <div className="max-w-xl mx-auto">
        <header className="flex items-center gap-3 mb-3">
          <button className="touch-btn glass rounded-full px-3" onClick={onBack}>
            <ArrowRight className="w-5 h-5" />
          </button>
          <h2 className="text-xl font-black">مشغل القرآن</h2>
        </header>

        <div className="glass rounded-2xl p-4 flex flex-col gap-3">
          {loading && <p>جاري التحميل…</p>}
          {error && <p className="text-red-300 text-sm">{error}</p>}

          <label className="text-sm font-bold">القارئ
            <select
              className="mt-1 w-full bg-black/30 rounded-xl px-3 py-3"
              value={reciterId}
              onChange={(e) => setReciterId(e.target.value)}
            >
              {reciters.map((r) => (
                <option key={r.id} value={r.id}>{r.name}{r.moshaf ? ` — ${r.moshaf}` : ''}</option>
              ))}
            </select>
          </label>

          <label className="text-sm font-bold">السورة
            <select
              className="mt-1 w-full bg-black/30 rounded-xl px-3 py-3"
              value={surah}
              onChange={(e) => setSurah(Number(e.target.value))}
            >
              {surahs.map((s) => (
                <option key={s.id} value={s.id}>{s.id}. {s.name}</option>
              ))}
            </select>
          </label>

          <div className="flex gap-2">
            <button className="touch-btn flex-1 bg-family-gold text-family-ink rounded-2xl font-black flex items-center justify-center gap-2" onClick={toggle}>
              {playing ? <Pause /> : <Play />}
              {playing ? 'إيقاف' : 'تشغيل'}
            </button>
            <button className="touch-btn flex-1 glass rounded-2xl font-bold" onClick={playNext}>السورة التالية</button>
          </div>
          <p className="text-xs opacity-70">الصوت يعمل على مكبر الراسبيري باي حتى إذا فتحت الصفحة من الهاتف.</p>
        </div>
      </div>
    </div>
  );
}
