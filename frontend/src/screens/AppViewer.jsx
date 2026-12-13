import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useI18n } from '../i18n';

export default function AppViewer({ app, onBack, message }) {
  const { t, lang, dir } = useI18n();
  const host = window.location.hostname || 'localhost';
  const src = app?.kind === 'web' && app.port ? `http://${host}:${app.port}` : null;
  const BackIcon = dir === 'rtl' ? ArrowRight : ArrowLeft;

  return (
    <div className="h-full w-full bg-black flex flex-col">
      <header className="shrink-0 flex items-center gap-3 px-2 h-[52px] bg-family-ink/95">
        <button type="button" onClick={onBack} aria-label={t('back')} className="touch-btn rounded-2xl bg-white/10 flex items-center justify-center">
          <BackIcon className="w-6 h-6" />
        </button>
        <h2 className="font-black truncate">{lang === 'ar' ? app?.nameAr : app?.nameEn}</h2>
      </header>
      {src ? (
        <iframe title={app.id} src={src} className="flex-1 w-full border-0 bg-white" />
      ) : (
        <div className="flex-1 family-bg flex items-center justify-center p-6 text-center">
          <div className="card p-6 max-w-md">
            <p className="font-bold">{message ? t(message) : t('openingApp')}</p>
            <p className="text-sm text-white/70 mt-2">{t('nativeOnly')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
