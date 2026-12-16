import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Repeat, Search, SkipBack, SkipForward } from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import { getReciters, getSurahs, playQuran, setQuranRepeat, stopAudio } from '../api';

const RECITER_KEY = 'elmohtady_quran_reciter';
const SURAH_KEY = 'elmohtady_quran_surah';
const REPEAT_KEY = 'elmohtady_quran_repeat';
const DEFAULT_RECITER_MATCH = /العفاسي|Alafasi|Afasy/i;

export default function Quran({ now, audio, onBack, onChanged }) {
  const { t, lang, dir } = useI18n();
  const [reciters, setReciters] = useState([]);
  const [surahs, setSurahs] = useState([]);
  const [reciterId, setReciterId] = useState(() => localStorage.getItem(RECITER_KEY) || '');
  const [surah, setSurah] = useState(() => Number(localStorage.getItem(SURAH_KEY)) || 1);
  const [query, setQuery] = useState('');
  const [repeat, setRepeat] = useState(() => localStorage.getItem(REPEAT_KEY) === '1');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const recitersRef = useRef(null);
  const surahsRef = useRef(null);
  useDragScroll(recitersRef);
  useDragScroll(surahsRef);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([getReciters(lang), getSurahs(lang)])
      .then(([r, s]) => {
        if (!alive) return;
        setReciters(r || []);
        setSurahs(s || []);
        setReciterId((cur) => {
          if (cur && r?.some((x) => String(x.id) === cur)) return cur;
          const preferred = r?.find((x) => DEFAULT_RECITER_MATCH.test(x.name)) || r?.[0];
          return preferred ? String(preferred.id) : '';
        });
        setError('');
      })
      .catch(() => alive && setError(t('quranLoadError')))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  // Follow the backend when it auto-advances to the next surah.
  useEffect(() => {
    if (audio?.type === 'quran' && audio.reciter_id && audio.surah) {
      setReciterId(String(audio.reciter_id));
      setSurah(Number(audio.surah));
    }
  }, [audio?.type, audio?.reciter_id, audio?.surah]);

  useEffect(() => {
    recitersRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'center' });
    surahsRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'center' });
  }, [reciters.length, surahs.length]);

  useEffect(() => { localStorage.setItem(REPEAT_KEY, repeat ? '1' : '0'); }, [repeat]);
  useEffect(() => { if (reciterId) localStorage.setItem(RECITER_KEY, reciterId); }, [reciterId]);
  useEffect(() => { localStorage.setItem(SURAH_KEY, String(surah)); }, [surah]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? reciters.filter((r) => String(r.name).toLowerCase().includes(q)) : reciters;
  }, [reciters, query]);

  const playing = audio?.type === 'quran';
  const isCurrent = playing && String(audio.reciter_id) === reciterId && Number(audio.surah) === surah;
  const reciterName = reciters.find((r) => String(r.id) === reciterId)?.name || '';
  const surahName = surahs.find((s) => Number(s.id) === surah)?.name || '';

  const play = async (rid, n) => {
    if (!rid) return;
    setReciterId(String(rid));
    setSurah(n);
    try {
      await playQuran({ reciter_id: String(rid), surah: n, action: 'play', repeat });
      setError('');
    } catch {
      setError(t('quranPlayError'));
    }
    onChanged();
  };

  const toggle = async () => {
    if (isCurrent) {
      await stopAudio().catch(() => {});
      onChanged();
    } else {
      play(reciterId, surah);
    }
  };

  const setRepeatMode = async () => {
    const next = !repeat;
    setRepeat(next);
    if (playing) {
      await setQuranRepeat(next).catch(() => {});
      onChanged();
    }
  };

  const step = (d) => play(reciterId, ((surah - 1 + d + 114) % 114) + 1);
  const PrevIcon = dir === 'rtl' ? SkipForward : SkipBack;
  const NextIcon = dir === 'rtl' ? SkipBack : SkipForward;

  return (
    <>
      <Header now={now} title={t('quran')} onBack={onBack} />
      <div className="flex-1 min-h-0 px-3 pb-3 flex flex-col gap-2">
        <section className="card px-3 py-2 flex items-center gap-2 flex-wrap">
          <div className="min-w-0 flex-1">
            <p className="text-lg font-black truncate font-quran">{surahName || '…'}</p>
            <p className="text-xs text-white/65 truncate">{reciterName}</p>
          </div>
          <button
            type="button"
            onClick={setRepeatMode}
            aria-pressed={repeat}
            className={`touch-btn rounded-2xl px-3 font-black flex items-center gap-1.5 active:scale-95 transition ${
              repeat ? 'bg-family-teal text-white' : 'bg-white/10 text-white/80'
            }`}
          >
            <Repeat className="w-5 h-5" />
            {t('repeatSurah')}
          </button>
          <button type="button" onClick={() => step(-1)} aria-label={t('prevSurah')} className="touch-btn rounded-2xl bg-white/10 flex items-center justify-center active:scale-95 transition">
            <PrevIcon className="w-5 h-5" />
          </button>
          <button type="button" onClick={toggle} className="touch-btn rounded-2xl bg-family-gold text-family-ink px-5 font-black flex items-center gap-2 active:scale-95 transition">
            {isCurrent ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current" />}
            {isCurrent ? t('stop') : t('play')}
          </button>
          <button type="button" onClick={() => step(1)} aria-label={t('nextSurah')} className="touch-btn rounded-2xl bg-white/10 flex items-center justify-center active:scale-95 transition">
            <NextIcon className="w-5 h-5" />
          </button>
        </section>

        {loading && <p className="text-sm text-white/70 px-1">{t('loading')}</p>}
        {error && <p className="text-sm text-rose-300 px-1">{error}</p>}

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-2">
          <section className="card p-2 flex flex-col min-h-0">
            <div className="flex items-center gap-2 px-1 pb-2">
              <h2 className="text-sm font-black shrink-0">{t('reciter')}</h2>
              <label className="flex-1 flex items-center gap-1.5 rounded-xl bg-black/25 px-2 h-9">
                <Search className="w-4 h-4 text-white/50" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('searchReciter')}
                  className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-white/40"
                />
              </label>
            </div>
            <div ref={recitersRef} className="scroll-area flex-1 min-h-0 overflow-y-auto flex flex-col gap-1">
              {filtered.map((r) => {
                const active = String(r.id) === reciterId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    data-active={active}
                    onClick={() => setReciterId(String(r.id))}
                    className={`shrink-0 min-h-[44px] rounded-xl px-3 text-start text-sm font-bold flex items-center justify-between gap-2 ${
                      active ? 'bg-family-teal text-white' : 'bg-white/[0.05] hover:bg-white/10'
                    }`}
                  >
                    <span className="truncate">{r.name}</span>
                    {r.moshaf && <span className={`text-[10px] shrink-0 ${active ? 'text-white/80' : 'text-white/45'}`}>{r.moshaf}</span>}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card p-2 flex flex-col min-h-0">
            <h2 className="text-sm font-black px-1 pb-2">{t('surah')}</h2>
            <div ref={surahsRef} className="scroll-area flex-1 min-h-0 overflow-y-auto grid grid-cols-2 gap-1 content-start">
              {surahs.map((s) => {
                const id = Number(s.id);
                const active = id === surah;
                const live = playing && Number(audio.surah) === id && String(audio.reciter_id) === reciterId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    data-active={active}
                    onClick={() => play(reciterId, id)}
                    className={`min-h-[44px] rounded-xl px-2 flex items-center gap-2 text-start ${
                      active ? 'bg-family-gold text-family-ink' : 'bg-white/[0.05] hover:bg-white/10'
                    }`}
                  >
                    <span className={`w-7 h-7 shrink-0 rounded-lg text-[11px] font-black flex items-center justify-center tabular-nums ${active ? 'bg-family-ink/15' : 'bg-white/10'}`}>
                      {id}
                    </span>
                    <span className="truncate text-sm font-bold font-quran">{s.name}</span>
                    {live && <span className="eq ms-auto" aria-hidden><i /><i /><i /></span>}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
        <p className="text-[11px] text-white/50 px-1">{t('playsOnSpeaker')}</p>
      </div>
    </>
  );
}
