import { useState } from 'react';
import { Bell, BellOff, Check, ChevronDown, ChevronUp, Trash2, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { addEvent, deleteEvent, errorText, updateEvent } from '../api';
import { addDays, dateKey, fromKey, pad } from '../dates';
import { TextField } from './Osk';
import { Choice, Notice, Sheet, SmallButton } from './SettingsParts';

const REMINDERS = [0, 10, 30, 60];

function Stepper({ value, onUp, onDown, wide = false }) {
  return (
    <div className="flex flex-col items-center">
      <button type="button" onClick={onUp} className="w-14 h-10 rounded-t-2xl bg-white/10 flex items-center justify-center active:bg-family-gold active:text-family-ink">
        <ChevronUp className="w-6 h-6" />
      </button>
      <span className={`h-12 ${wide ? 'min-w-[9rem] px-2' : 'w-14'} bg-black/35 flex items-center justify-center text-2xl font-black tabular-nums`}>{value}</span>
      <button type="button" onClick={onDown} className="w-14 h-10 rounded-b-2xl bg-white/10 flex items-center justify-center active:bg-family-gold active:text-family-ink">
        <ChevronDown className="w-6 h-6" />
      </button>
    </div>
  );
}

/** Create or edit a calendar event; `event` is null for a new one on `day` (YYYY-MM-DD). */
export default function EventEditor({ event, day, onClose, onSaved }) {
  const { t, dayMonth, weekdayShort } = useI18n();
  const nowHour = new Date().getHours();
  const [title, setTitle] = useState(event?.label || '');
  const [date, setDate] = useState(event ? event.datetime.slice(0, 10) : day);
  const [hour, setHour] = useState(event ? Number(event.datetime.slice(11, 13)) : Math.min(23, nowHour + 1));
  const [minute, setMinute] = useState(event ? Number(event.datetime.slice(14, 16)) : 0);
  const [alarm, setAlarm] = useState(event ? !!event.alarm : true);
  const [remind, setRemind] = useState(event?.remind_minutes ?? 0);
  const [notes, setNotes] = useState(event?.notes || '');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!title.trim()) return;
    setBusy(true);
    const body = {
      datetime: `${date}T${pad(hour)}:${pad(minute)}`,
      label: title.trim(),
      alarm,
      remind_minutes: alarm ? remind : 0,
      notes: notes.trim() || null,
    };
    try {
      if (event) await updateEvent(event.id, body);
      else await addEvent(body);
      onSaved(date);
      onClose();
    } catch (err) {
      setError(errorText(err, 'Error'));
      setBusy(false);
    }
  };

  const remove = async () => {
    await deleteEvent(event.id).catch(() => {});
    onSaved(date);
    onClose();
  };

  const d = fromKey(date);

  return (
    <Sheet onClose={onClose}>
      <div className="flex items-center gap-2">
        <p className="flex-1 font-black text-lg">{event ? t('editEvent') : t('addEvent')}</p>
        <button type="button" onClick={onClose} className="touch-btn rounded-full flex items-center justify-center bg-white/10"><X className="w-5 h-5" /></button>
      </div>

      <TextField value={title} onChange={setTitle} placeholder={t('eventTitle')} label={t('eventTitle')} />

      <div className="flex items-center justify-center gap-3 flex-wrap" dir="ltr">
        <Stepper
          wide
          value={<span className="text-lg">{weekdayShort(d)} {dayMonth(d)}</span>}
          onUp={() => setDate(dateKey(addDays(d, 1)))}
          onDown={() => setDate(dateKey(addDays(d, -1)))}
        />
        <div className="flex items-center gap-1">
          <Stepper value={pad(hour)} onUp={() => setHour((hour + 1) % 24)} onDown={() => setHour((hour + 23) % 24)} />
          <span className="text-3xl font-black">:</span>
          <Stepper value={pad(minute)} onUp={() => setMinute((minute + 5) % 60)} onDown={() => setMinute((minute + 55) % 60)} />
        </div>
      </div>

      <button
        type="button"
        onClick={() => setAlarm(!alarm)}
        className={`min-h-[52px] rounded-2xl px-3 flex items-center gap-3 text-start transition ${alarm ? 'bg-family-gold/20 ring-1 ring-family-gold/60' : 'bg-white/[0.06] ring-1 ring-white/10'}`}
      >
        {alarm ? <Bell className="w-6 h-6 text-family-gold" /> : <BellOff className="w-6 h-6 text-white/50" />}
        <span className="flex-1">
          <span className="block font-black">{t('alarm')}</span>
          <span className="block text-xs text-white/60">{t('alarmHint')}</span>
        </span>
        <span className={`w-12 h-7 rounded-full p-1 transition ${alarm ? 'bg-family-gold' : 'bg-white/20'}`}>
          <span className={`block w-5 h-5 rounded-full bg-white transition ${alarm ? 'translate-x-5 rtl:-translate-x-5' : ''}`} />
        </span>
      </button>

      {alarm && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-bold text-white/70">{t('remindBefore')}</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {REMINDERS.map((m) => (
              <Choice key={m} active={remind === m} onClick={() => setRemind(m)}>
                {m === 0 ? t('atTime') : `${m} ${t('min')} ${t('before')}`}
              </Choice>
            ))}
          </div>
        </div>
      )}

      <TextField value={notes} onChange={setNotes} placeholder={t('notes')} label={t('notes')} multiline />

      <div className="flex gap-2">
        <SmallButton tone="gold" className="flex-1" onClick={save} disabled={busy || !title.trim()}>
          <Check className="w-5 h-5" />{t('save')}
        </SmallButton>
        {event && (
          confirm ? (
            <SmallButton tone="danger" onClick={remove}><Trash2 className="w-4 h-4" />{t('confirmDelete')}</SmallButton>
          ) : (
            <SmallButton tone="danger" onClick={() => setConfirm(true)}><Trash2 className="w-4 h-4" />{t('delete')}</SmallButton>
          )
        )}
      </div>
      <Notice>{error}</Notice>
    </Sheet>
  );
}
