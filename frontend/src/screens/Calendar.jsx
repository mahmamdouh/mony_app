import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useI18n } from '../i18n';
import useDragScroll from '../hooks/useDragScroll';
import Header from '../components/Header';
import EventEditor from '../components/EventEditor';
import { getEvents } from '../api';
import { addDays, dateKey, eventDay, eventTime, fromKey } from '../dates';

export default function Calendar({ now, initialDay, onChanged }) {
  const { t, lang, dir, monthYear, hijriMonth, hijriDay, weekdayShort, weekdayLong, dayMonth, hijri } = useI18n();
  const todayKey = dateKey(now);
  const [selected, setSelected] = useState(initialDay || todayKey);
  const [month, setMonth] = useState(() => {
    const d = fromKey(initialDay || todayKey);
    return new Date(d.getFullYear(), d.getMonth(), 1, 12);
  });
  const [events, setEvents] = useState([]);
  const [editor, setEditor] = useState(null);
  const scrollRef = useRef(null);
  const dayRef = useRef(null);
  useDragScroll(scrollRef);
  useDragScroll(dayRef);

  const weekStart = lang === 'ar' ? 6 : 1;
  const gridStart = useMemo(() => addDays(month, -((month.getDay() - weekStart + 7) % 7)), [month, weekStart]);
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart]);

  const load = useCallback(() => {
    getEvents(dateKey(gridStart), dateKey(addDays(gridStart, 42))).then(setEvents).catch(() => {});
  }, [gridStart]);

  useEffect(() => { load(); }, [load]);

  const byDay = useMemo(() => {
    const map = {};
    events.forEach((ev) => { (map[eventDay(ev)] ||= []).push(ev); });
    return map;
  }, [events]);

  const shiftMonth = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1, 12));
  const PrevIcon = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const NextIcon = dir === 'rtl' ? ChevronLeft : ChevronRight;
  const selectedDate = fromKey(selected);
  const dayEvents = byDay[selected] || [];
  const midMonth = new Date(month.getFullYear(), month.getMonth(), 15, 12);

  const onSaved = (day) => {
    setSelected(day);
    load();
    onChanged?.();
  };

  return (
    <>
      <Header now={now} title={t('calendar')} />
      <main ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto md:overflow-hidden px-3 pb-3">
        <div className="grid gap-3 md:grid-cols-[1.25fr_1fr] md:h-full">
          <section className="card p-2 flex flex-col gap-1.5 md:min-h-0">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => shiftMonth(-1)} className="touch-btn rounded-2xl bg-white/10 flex items-center justify-center active:scale-95">
                <PrevIcon className="w-6 h-6" />
              </button>
              <button type="button" onClick={() => { setMonth(new Date(now.getFullYear(), now.getMonth(), 1, 12)); setSelected(todayKey); }} className="flex-1 min-w-0 text-center">
                <p className="font-black text-base leading-tight">{monthYear(month)}</p>
                <p className="text-[11px] text-family-gold font-semibold">{hijriMonth(midMonth)}</p>
              </button>
              <button type="button" onClick={() => shiftMonth(1)} className="touch-btn rounded-2xl bg-white/10 flex items-center justify-center active:scale-95">
                <NextIcon className="w-6 h-6" />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] font-bold text-white/55">
              {days.slice(0, 7).map((d) => <span key={d.getDay()}>{weekdayShort(d)}</span>)}
            </div>
            <div className="grid grid-cols-7 grid-rows-6 gap-0.5 flex-1 md:min-h-0">
              {days.map((d) => {
                const key = dateKey(d);
                const inMonth = d.getMonth() === month.getMonth();
                const isSel = key === selected;
                const isToday = key === todayKey;
                const evs = byDay[key] || [];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelected(key)}
                    className={`relative min-h-[40px] rounded-xl flex flex-col items-center justify-center leading-none transition active:scale-95 ${
                      isSel ? 'bg-family-gold text-family-ink' : isToday ? 'ring-2 ring-family-gold/80 bg-white/[0.06]' : 'hover:bg-white/5'
                    } ${inMonth ? '' : 'opacity-35'}`}
                  >
                    <span className="text-base font-black tabular-nums">{d.getDate()}</span>
                    <span className={`text-[9px] font-semibold tabular-nums ${isSel ? 'text-family-ink/70' : 'text-family-gold/80'}`}>{hijriDay(d)}</span>
                    {evs.length > 0 && (
                      <span className="absolute bottom-0.5 flex gap-0.5">
                        {evs.slice(0, 3).map((ev) => (
                          <i key={ev.id} className={`w-1.5 h-1.5 rounded-full ${isSel ? 'bg-family-ink' : ev.alarm ? 'bg-family-gold' : 'bg-family-teal'}`} />
                        ))}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card p-3 flex flex-col gap-2 md:min-h-0">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-5 h-5 text-family-teal shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="font-black truncate">{weekdayLong(selectedDate)} {dayMonth(selectedDate)}</p>
                <p className="text-[11px] text-family-gold truncate">{hijri(selectedDate)}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditor({ event: null })}
                className="touch-btn rounded-2xl bg-family-gold text-family-ink px-3 font-black flex items-center gap-1 active:scale-95"
              >
                <Plus className="w-5 h-5" />{t('add')}
              </button>
            </div>
            <div ref={dayRef} className="scroll-area flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5">
              {dayEvents.length === 0 && <p className="text-sm text-white/50 py-4 text-center">{t('noEvents')}</p>}
              {dayEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setEditor({ event: ev })}
                  className="rounded-2xl bg-white/[0.06] ring-1 ring-white/10 px-3 py-2 flex items-center gap-3 text-start active:scale-[0.98] transition"
                >
                  <span className="text-lg font-black tabular-nums text-family-gold" dir="ltr">{eventTime(ev)}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold truncate" dir="auto">{ev.label}</span>
                    {ev.notes && <span className="block text-xs text-white/55 truncate" dir="auto">{ev.notes}</span>}
                  </span>
                  {!!ev.alarm && <Bell className="w-4 h-4 text-family-gold shrink-0" />}
                </button>
              ))}
            </div>
          </section>
        </div>
      </main>
      {editor && (
        <EventEditor event={editor.event} day={selected} onClose={() => setEditor(null)} onSaved={onSaved} />
      )}
    </>
  );
}
