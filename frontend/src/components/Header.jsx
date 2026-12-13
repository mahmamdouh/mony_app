import { ArrowLeft, ArrowRight, Settings } from 'lucide-react';
import { useI18n } from '../i18n';

const pad = (n) => String(n).padStart(2, '0');

export default function Header({ now, title, onBack, onSettings }) {
  const { t, lang, dir, setLang, gregorian, hijri } = useI18n();
  const BackIcon = dir === 'rtl' ? ArrowRight : ArrowLeft;

  return (
    <header className="shrink-0 h-[64px] px-3 flex items-center gap-3">
      {onBack ? (
        <button type="button" onClick={onBack} aria-label={t('back')} className="touch-btn rounded-2xl bg-white/10 ring-1 ring-white/15 flex items-center justify-center active:scale-95 transition">
          <BackIcon className="w-6 h-6" />
        </button>
      ) : (
        <img src="/family.jpg" alt="" className="w-12 h-12 rounded-2xl object-cover ring-2 ring-family-gold/70 shadow-lg" draggable="false" />
      )}

      <div className="min-w-0">
        <h1 className="text-lg font-black leading-tight truncate">{title || t('appName')}</h1>
        <p className="text-[12px] font-semibold text-white/75 truncate">
          {gregorian(now)} <span className="text-family-gold">·</span> {hijri(now)}
        </p>
      </div>

      <div className="ms-auto flex items-center gap-2">
        <div className="text-end leading-none me-1" dir="ltr">
          <span className="text-[2.5rem] font-black tabular-nums tracking-tight">{pad(now.getHours())}:{pad(now.getMinutes())}</span>
          <span className="text-base font-bold tabular-nums text-family-gold ms-1">{pad(now.getSeconds())}</span>
        </div>
        <button
          type="button"
          onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
          className="touch-btn rounded-2xl bg-white/10 ring-1 ring-white/15 px-3 font-black text-sm active:scale-95 transition"
          aria-label={t('language')}
        >
          {lang === 'ar' ? 'EN' : 'ع'}
        </button>
        {onSettings && (
          <button type="button" onClick={onSettings} aria-label={t('settings')} className="touch-btn rounded-2xl bg-white/10 ring-1 ring-white/15 flex items-center justify-center active:scale-95 transition">
            <Settings className="w-5 h-5" />
          </button>
        )}
      </div>
    </header>
  );
}
