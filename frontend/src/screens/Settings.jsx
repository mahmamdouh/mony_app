import { useRef, useState } from 'react';
import { Globe, Languages, MapPin, RefreshCw, Smartphone, Speaker } from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import { Choice, Section } from '../components/SettingsParts';
import { BluetoothSection, DisplaySection, WifiSection } from '../components/SystemSettings';
import { syncPrayers, testSpeaker } from '../api';

export default function Settings({
  now, data, mosques, selectedMosqueId, switchingMosque, onSelectMosque, onBack, onSynced, output,
  onTimeoutChange, onSleepNow,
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
        <div className="grid gap-3 md:grid-cols-2 items-start">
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

          <WifiSection />
          <div className="flex flex-col gap-3">
            <BluetoothSection output={output} />
            <DisplaySection onTimeoutChange={onTimeoutChange} onSleepNow={onSleepNow} />
          </div>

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
