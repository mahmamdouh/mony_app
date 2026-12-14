import { useEffect } from 'react';
import { BellRing } from 'lucide-react';
import { useI18n } from '../i18n';
import { fromKey } from '../dates';

export default function AlarmModal({ alarm, onDismiss }) {
  const { t, weekdayLong, dayMonth } = useI18n();

  useEffect(() => {
    const id = window.setTimeout(onDismiss, 5 * 60 * 1000);
    return () => window.clearTimeout(id);
  }, [alarm, onDismiss]);

  const time = alarm.datetime?.slice(11, 16);
  const day = alarm.datetime ? fromKey(alarm.datetime.slice(0, 10)) : null;

  return (
    <div className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4" data-no-drag>
      <div className="card w-full max-w-md p-5 flex flex-col items-center gap-3 text-center ring-2 ring-family-gold/60">
        <span className="w-20 h-20 rounded-full bg-family-gold/20 flex items-center justify-center eq-pulse">
          <BellRing className="w-11 h-11 text-family-gold animate-bounce" />
        </span>
        <p className="text-sm font-bold text-family-gold">{t('reminder')}</p>
        <p className="text-3xl font-black leading-tight" dir="auto">{alarm.label}</p>
        {time && (
          <p className="text-lg font-bold text-white/80">
            {day && `${weekdayLong(day)} ${dayMonth(day)} · `}<span dir="ltr" className="tabular-nums">{time}</span>
          </p>
        )}
        <button
          type="button"
          onClick={onDismiss}
          className="mt-2 w-full min-h-[60px] rounded-2xl bg-family-gold text-family-ink text-xl font-black active:scale-[0.98] transition"
        >
          {t('dismiss')}
        </button>
      </div>
    </div>
  );
}
