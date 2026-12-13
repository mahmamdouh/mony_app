import { useRef } from 'react';
import { BookOpen, LayoutGrid, Music, Play, Radio, Square } from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import PrayerCard from '../components/PrayerCard';
import WeatherCard from '../components/WeatherCard';
import { RADIO_STATIONS } from '../constants';

function EqBars() {
  return (
    <span className="eq" aria-hidden>
      <i /><i /><i />
    </span>
  );
}

export default function Home({
  now, data, audio, songs, mosque, switchingMosque, onSwitchMosque, onPlayStation, onPlaySong, onOpen,
}) {
  const { t, lang } = useI18n();
  const scrollRef = useRef(null);
  const songsRef = useRef(null);
  useDragScroll(scrollRef);
  useDragScroll(songsRef, 'x');

  return (
    <>
      <Header now={now} onSettings={() => onOpen('settings')} />
      <main ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto px-3 pb-3 flex flex-col gap-3">
        <div className="grid gap-3 md:grid-cols-[1.2fr_1fr]">
          <PrayerCard
            prayers={data?.prayers}
            iqama={data?.iqama}
            jumua={data?.jumua}
            now={now}
            mosque={mosque}
            switching={switchingMosque}
            onSwitchMosque={onSwitchMosque}
          />
          <WeatherCard weather={data?.weather} />
        </div>

        <div className="grid gap-3 md:grid-cols-[1.6fr_1fr]">
          <section className="card p-3 flex flex-col gap-2.5">
            <h2 className="flex items-center gap-2 text-base font-black">
              <Radio className="w-5 h-5 text-family-teal" />{t('radio')}
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {RADIO_STATIONS.map((s) => {
                const active = audio?.type === 'radio' && audio?.data === s.url;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onPlayStation(s)}
                    className={`touch-btn rounded-2xl px-3 py-2 flex items-center gap-2 text-start transition active:scale-[0.97] ${
                      active ? 'bg-family-teal text-white shadow-lg shadow-family-teal/30' : 'bg-white/[0.07] ring-1 ring-white/10'
                    }`}
                  >
                    <span className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center ${active ? 'bg-white/20' : 'bg-family-teal/25'}`}>
                      {active ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold truncate">{lang === 'ar' ? s.nameAr : s.nameEn}</span>
                      <span className="block text-[11px] text-white/60">{lang === 'ar' ? s.placeAr : s.placeEn}</span>
                    </span>
                    {active && <EqBars />}
                  </button>
                );
              })}
            </div>

            <h3 className="flex items-center gap-2 text-sm font-black mt-1">
              <Music className="w-4 h-4 text-family-gold" />{t('music')}
            </h3>
            <div ref={songsRef} className="flex gap-2 overflow-x-auto touch-pan-x">
              {songs.length === 0 && <span className="text-xs text-white/50">{t('noSongs')}</span>}
              {songs.map((name) => {
                const active = audio?.type === 'song' && audio?.label === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => onPlaySong(name)}
                    className={`touch-btn shrink-0 max-w-[220px] rounded-2xl px-3 flex items-center gap-2 text-sm font-bold transition active:scale-[0.97] ${
                      active ? 'bg-family-gold text-family-ink' : 'bg-white/[0.07] ring-1 ring-white/10'
                    }`}
                  >
                    {active ? <Square className="w-3.5 h-3.5 fill-current shrink-0" /> : <Play className="w-3.5 h-3.5 fill-current shrink-0" />}
                    <span className="truncate">{name.replace(/\.(mp3|wav)$/i, '')}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-2 md:grid-cols-1 gap-3">
            <button type="button" onClick={() => onOpen('quran')} className="tile tile-quran">
              <BookOpen className="w-9 h-9" />
              <span className="text-lg font-black">{t('quran')}</span>
              <span className="text-[11px] font-semibold opacity-85">{t('quranHint')}</span>
            </button>
            <button type="button" onClick={() => onOpen('apps')} className="tile tile-apps">
              <LayoutGrid className="w-9 h-9" />
              <span className="text-lg font-black">{t('apps')}</span>
              <span className="text-[11px] font-semibold opacity-85">{t('appsHint')}</span>
            </button>
          </div>
        </div>
      </main>
    </>
  );
}
