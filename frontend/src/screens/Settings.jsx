import { useRef, useState } from 'react';
import { Check, Globe, Languages, MapPin, RefreshCw, Smartphone, Speaker } from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import { syncPrayers, testSpeaker } from '../api';

function Section({ icon, title, hint, children }) {
  const Icon = icon;
  return (
    <section className="card p-3 flex flex-col gap-2.5">
      <div>
        <h2 className="flex items-center gap-2 text-base font-black">
          <Icon className="w-5 h-5 text-family-teal" />{title}
        </h2>
        {hint && <p className="text-xs text-white/60 mt-0.5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Choice({ active, onClick, children, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`touch-btn flex-1 rounded-2xl px-3 py-2 flex items-center gap-2 text-start font-bold transition active:scale-[0.98] ${
        active ? 'bg-family-gold text-family-ink' : 'bg-white/[0.07] ring-1 ring-white/10'
      }`}
    >
      <span className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center ${active ? 'bg-family-ink/15' : 'ring-2 ring-white/25'}`}>
        {active && <Check className="w-4 h-4" />}
      </span>
      <span className="min-w-0">{children}</span>
    </button>
  );
}

export default function Settings({
  now, data, mosques, selectedMosqueId, switchingMosque, onSelectMosque, onBack, onSynced,
}) {
  const { t, lang, setLang } = useI18n();
  const [syncState, setSyncState] = useState('');
  const [testing, setTesting] = useState(false);
  const scrollRef = useRef(null);
  useDragScroll(scrollRef);

  const sync = async () => {
    setSyncState('syncing');
    try {
      const res = await syncPrayers();
      setSyncState(res.status === 'ok' ? 'synced' : 'syncFailed');
      onSynced();
    } catch {
      setSyncState('syncFailed');
    }
  };

  const test = async () => {
    setTesting(true);
    await testSpeaker().catch(() => {});
    window.setTimeout(() => setTesting(false), 3000);
  };

  const source = data?.prayerSource;
  const publicUrl = data?.settings?.publicUrl || window.location.origin;

  return (
    <>
      <Header now={now} title={t('settings')} onBack={onBack} />
      <main ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto px-3 pb-3">
        <div className="grid gap-3 md:grid-cols-2">
          <Section icon={Languages} title={t('language')}>
            <div className="flex gap-2">
              <Choice active={lang === 'ar'} onClick={() => setLang('ar')}>العربية</Choice>
              <Choice active={lang === 'en'} onClick={() => setLang('en')}>English</Choice>
            </div>
          </Section>

          <Section icon={Speaker} title={t('speaker')} hint={t('speakerHint')}>
            <button
              type="button"
              onClick={test}
              disabled={testing}
              className="touch-btn rounded-2xl bg-family-teal font-black flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
            >
              <Speaker className="w-5 h-5" />{testing ? t('testing') : t('testSpeaker')}
            </button>
          </Section>

          <div className="md:col-span-2">
            <Section icon={MapPin} title={t('mosque')} hint={t('mosqueHint')}>
              <div className="flex flex-col md:flex-row gap-2">
                {mosques.map((m) => (
                  <Choice key={m.id} active={m.id === selectedMosqueId} disabled={switchingMosque} onClick={() => onSelectMosque(m.id)}>
                    {lang === 'ar' ? m.nameAr : m.nameEn}
                  </Choice>
                ))}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={sync}
                  className="touch-btn rounded-2xl bg-white/10 ring-1 ring-white/15 px-4 font-bold flex items-center gap-2 active:scale-[0.98] transition"
                >
                  <RefreshCw className={`w-4 h-4 ${syncState === 'syncing' || switchingMosque ? 'animate-spin' : ''}`} />
                  {syncState === 'syncing' ? t('syncing') : t('syncNow')}
                </button>
                {syncState && syncState !== 'syncing' && (
                  <span className={`text-sm font-bold ${syncState === 'synced' ? 'text-emerald-300' : 'text-rose-300'}`}>{t(syncState)}</span>
                )}
              </div>
              {source && (
                <p className="text-xs text-white/55">
                  {t('source')}: {source.source === 'mawaqit' ? 'Mawaqit' : 'Aladhan'} · {source.mosque_name}
                </p>
              )}
            </Section>
          </div>

          <div className="md:col-span-2">
            <Section icon={Smartphone} title={t('phoneControl')} hint={t('phoneControlHint')}>
              <p className="flex items-center gap-2 text-lg font-black text-family-gold" dir="ltr">
                <Globe className="w-5 h-5" />{publicUrl}
              </p>
            </Section>
          </div>
        </div>
      </main>
    </>
  );
}
