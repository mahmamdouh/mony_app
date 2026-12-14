import { Bell, CalendarDays, Plus } from 'lucide-react';
import { useI18n } from '../i18n';
import { addDays, dateKey, eventDay, eventTime } from '../dates';

export default function AgendaCard({ agenda, now, onOpen }) {
  const { t, weekdayLong } = useI18n();
  const groups = [0, 1, 2].map((offset) => {
    const d = addDays(now, offset);
    const key = dateKey(d);
    const label = offset === 0 ? t('today') : offset === 1 ? t('tomorrow') : weekdayLong(d);
    return { key, label, items: (agenda || []).filter((ev) => eventDay(ev) === key) };
  });
  const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const empty = groups.every((g) => g.items.length === 0);

  return (
    <section className="card p-3 flex flex-col gap-2 min-h-0">
      <button type="button" onClick={() => onOpen(dateKey(now))} className="flex items-center gap-2 text-start">
        <CalendarDays className="w-5 h-5 text-family-teal" />
        <h2 className="flex-1 font-black">{t('agenda')}</h2>
        <span className="w-9 h-9 rounded-full bg-family-gold text-family-ink flex items-center justify-center">
          <Plus className="w-5 h-5" />
        </span>
      </button>
      {empty ? (
        <p className="text-sm text-white/50 text-center py-2">{t('noEvents')}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {groups.filter((g) => g.items.length > 0).map((g) => (
            <div key={g.key} className="flex flex-col gap-1">
              <span className="text-[11px] font-black text-family-gold">{g.label}</span>
              {g.items.map((ev) => {
                const past = g.key === dateKey(now) && eventTime(ev) < nowTime;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onOpen(g.key)}
                    className={`rounded-xl bg-white/[0.06] px-2.5 py-1.5 flex items-center gap-2.5 text-start ${past ? 'opacity-45' : ''}`}
                  >
                    <span className="font-black tabular-nums text-sm" dir="ltr">{eventTime(ev)}</span>
                    <span className="flex-1 min-w-0 truncate font-bold text-sm" dir="auto">{ev.label}</span>
                    {!!ev.alarm && <Bell className="w-3.5 h-3.5 text-family-gold shrink-0" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
