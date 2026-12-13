import { useRef } from 'react';
import { Atom, Blocks, Calculator, Keyboard, Library, Music, Palette, Puzzle, Smile, Sparkles } from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';

const APP_ICONS = {
  gcompris: Puzzle,
  sugarizer: Sparkles,
  feedthemonster: Smile,
  tuxpaint: Palette,
  kiwix: Library,
  scratch3: Blocks,
  phet: Atom,
  tuxmath: Calculator,
  tuxtyping: Keyboard,
  phoniebox: Music,
};

export default function Applications({ now, apps, onBack, onOpen }) {
  const { t, lang } = useI18n();
  const scrollRef = useRef(null);
  useDragScroll(scrollRef);

  return (
    <>
      <Header now={now} title={t('apps')} onBack={onBack} />
      <main ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto px-3 pb-3">
        <div className="grid grid-cols-3 md:grid-cols-5 gap-3">
          {(apps || []).map((app) => {
            const Icon = APP_ICONS[app.id] || Sparkles;
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => onOpen(app)}
                className="card p-3 flex flex-col items-center gap-2 text-center active:scale-[0.96] transition"
              >
                <span
                  className="w-16 h-16 rounded-3xl flex items-center justify-center shadow-lg"
                  style={{ background: `linear-gradient(135deg, ${app.color}, ${app.color}aa)` }}
                >
                  <Icon className="w-9 h-9 text-white drop-shadow" strokeWidth={2} />
                </span>
                <span className="text-sm font-black leading-tight">{lang === 'ar' ? app.nameAr : app.nameEn}</span>
                <span className="text-[10px] font-bold text-white/50">
                  {app.kind === 'web' ? t('webApp') : t('nativeApp')}
                </span>
              </button>
            );
          })}
        </div>
      </main>
    </>
  );
}
