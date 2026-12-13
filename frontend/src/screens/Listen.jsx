import { useRef } from 'react';
import { Music, Play, Radio, Square } from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import { RADIO_STATIONS } from '../constants';

function EqBars() {
  return (
    <span className="eq" aria-hidden>
      <i /><i /><i />
    </span>
  );
}

export default function Listen({ now, audio, songs, onPlayStation, onPlaySong }) {
  const { t, lang } = useI18n();
  const pageRef = useRef(null);
  const songsRef = useRef(null);
  useDragScroll(pageRef);
  useDragScroll(songsRef);

  return (
    <>
      <Header now={now} title={t('listenTitle')} />
      <main ref={pageRef} className="scroll-area flex-1 min-h-0 overflow-y-auto md:overflow-hidden px-3 pb-3">
        <div className="md:h-full grid gap-3 md:grid-cols-2">
          <section className="card p-3 flex flex-col gap-2.5 md:min-h-0">
            <h2 className="flex items-center gap-2 text-base font-black">
              <Radio className="w-5 h-5 text-family-teal" />{t('radio')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-2 md:flex-1 md:auto-rows-fr">
              {RADIO_STATIONS.map((s) => {
                const active = audio?.type === 'radio' && audio?.data === s.url;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onPlayStation(s)}
                    className={`min-h-[56px] rounded-2xl px-3 flex items-center gap-3 text-start transition active:scale-[0.98] ${
                      active ? 'bg-family-teal text-white shadow-lg shadow-family-teal/30' : 'bg-white/[0.07] ring-1 ring-white/10'
                    }`}
                  >
                    <span className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${active ? 'bg-white/20' : 'bg-family-teal/25'}`}>
                      {active ? <Square className="w-4 h-4 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold truncate">{lang === 'ar' ? s.nameAr : s.nameEn}</span>
                      <span className="block text-xs text-white/60">{lang === 'ar' ? s.placeAr : s.placeEn}</span>
                    </span>
                    {active && <EqBars />}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card p-3 flex flex-col gap-2.5 md:min-h-0">
            <h2 className="flex items-center gap-2 text-base font-black">
              <Music className="w-5 h-5 text-family-gold" />{t('music')}
            </h2>
            <div ref={songsRef} className="scroll-area md:flex-1 md:min-h-0 md:overflow-y-auto flex flex-col gap-1.5">
              {songs.length === 0 && <span className="text-sm text-white/50">{t('noSongs')}</span>}
              {songs.map((name) => {
                const active = audio?.type === 'song' && audio?.label === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => onPlaySong(name)}
                    className={`shrink-0 min-h-[50px] rounded-2xl px-3 flex items-center gap-3 text-start font-bold transition active:scale-[0.98] ${
                      active ? 'bg-family-gold text-family-ink' : 'bg-white/[0.07] ring-1 ring-white/10'
                    }`}
                  >
                    {active ? <Square className="w-4 h-4 fill-current shrink-0" /> : <Play className="w-4 h-4 fill-current shrink-0" />}
                    <span className="truncate flex-1">{name.replace(/\.(mp3|wav)$/i, '')}</span>
                    {active && <EqBars />}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
