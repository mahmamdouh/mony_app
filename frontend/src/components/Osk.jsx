import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ArrowBigUp, Check, Delete, Eye, EyeOff, Space } from 'lucide-react';
import { useI18n } from '../i18n';
import { IS_KIOSK } from '../constants';

const LAYOUTS = {
  ar: [
    ['ض', 'ص', 'ث', 'ق', 'ف', 'غ', 'ع', 'ه', 'خ', 'ح', 'ج'],
    ['ش', 'س', 'ي', 'ب', 'ل', 'ا', 'ت', 'ن', 'م', 'ك', 'ط'],
    ['ئ', 'ء', 'ؤ', 'ر', 'ى', 'ة', 'و', 'ز', 'ظ', 'د', 'ذ'],
    ['أ', 'إ', 'آ', '،', '؟', '.'],
  ],
  en: [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
    [',', '.', '-', '_', '@', '?'],
  ],
  num: [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['!', '@', '#', '$', '%', '&', '*', '(', ')', '/'],
    ['-', '_', '+', '=', ':', ';', "'", '"', ',', '.'],
    ['?', '<', '>', '[', ']', '{', '}', '\\', '|', '~'],
  ],
};

const OskContext = createContext(null);

function Key({ children, onPress, className = '', repeat = false, label }) {
  const timer = useRef(null);
  const stop = () => {
    window.clearTimeout(timer.current);
    window.clearInterval(timer.current);
  };
  useEffect(() => stop, []);
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        onPress();
        if (repeat) {
          timer.current = window.setTimeout(() => {
            timer.current = window.setInterval(onPress, 70);
          }, 420);
        }
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      className={`h-11 rounded-xl bg-white/[0.12] ring-1 ring-white/10 text-lg font-bold flex items-center justify-center active:bg-family-gold active:text-family-ink transition-colors ${className}`}
    >
      {children}
    </button>
  );
}

function Keyboard({ target, onClose }) {
  const { t, lang } = useI18n();
  const [text, setText] = useState(target.value || '');
  const [layout, setLayout] = useState(target.type === 'password' ? 'en' : lang);
  const [shift, setShift] = useState(false);
  const [reveal, setReveal] = useState(false);
  const textRef = useRef(text);

  const update = useCallback((next) => {
    textRef.current = next;
    setText(next);
    target.onChange(next);
  }, [target]);

  const type = (ch) => {
    update(textRef.current + (shift ? ch.toUpperCase() : ch));
    if (shift) setShift(false);
  };
  const backspace = () => update(Array.from(textRef.current).slice(0, -1).join(''));
  const done = () => {
    target.onDone?.(textRef.current);
    onClose();
  };

  const rows = LAYOUTS[layout];
  const masked = target.type === 'password' && !reveal;
  const preview = masked ? '•'.repeat(Array.from(text).length) : text;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col justify-end bg-black/40" onPointerDown={(e) => { if (e.target === e.currentTarget) done(); }}>
      <div className="dock p-2 flex flex-col gap-1.5" dir="ltr" data-no-drag>
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 h-11 rounded-xl bg-black/35 ring-1 ring-family-gold/40 px-3 flex items-center gap-2">
            <span className="text-xs text-white/55 shrink-0">{target.label}</span>
            <span className="flex-1 min-w-0 truncate text-lg font-bold" dir="auto">
              {preview}<span className="inline-block w-0.5 h-5 bg-family-gold align-middle animate-pulse ms-0.5" />
            </span>
          </div>
          {target.type === 'password' && (
            <Key className="w-12" label={reveal ? t('hide') : t('show')} onPress={() => setReveal((r) => !r)}>
              {reveal ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </Key>
          )}
          <Key className="px-4 bg-family-teal text-white font-black" label={t('done')} onPress={done}>
            <Check className="w-5 h-5 me-1" />{t('done')}
          </Key>
        </div>

        {rows.map((row, i) => (
          <div key={i} className="flex gap-1 justify-center" dir={layout === 'ar' ? 'rtl' : 'ltr'}>
            {i === 2 && layout === 'en' && (
              <Key className={`w-14 ${shift ? 'bg-family-gold text-family-ink' : ''}`} label="shift" onPress={() => setShift((s) => !s)}>
                <ArrowBigUp className="w-5 h-5" />
              </Key>
            )}
            {row.map((ch) => (
              <Key key={ch} className="flex-1 max-w-[64px]" onPress={() => type(ch)}>
                {shift && layout === 'en' ? ch.toUpperCase() : ch}
              </Key>
            ))}
            {i === 2 && (
              <Key className="w-16" label="backspace" repeat onPress={backspace}>
                <Delete className="w-5 h-5" />
              </Key>
            )}
          </div>
        ))}

        <div className="flex gap-1">
          <Key className="w-16 text-base" onPress={() => setLayout(layout === 'num' ? lang : 'num')}>
            {layout === 'num' ? (lang === 'ar' ? 'أبج' : 'abc') : '123'}
          </Key>
          <Key className="w-16 text-base" onPress={() => setLayout(layout === 'ar' ? 'en' : 'ar')}>
            {layout === 'ar' ? 'EN' : 'ع'}
          </Key>
          <Key className="flex-1" label={t('space')} onPress={() => update(`${textRef.current} `)}>
            <Space className="w-6 h-6" />
          </Key>
          <Key className="w-16" label="backspace" repeat onPress={backspace}>
            <Delete className="w-5 h-5" />
          </Key>
        </div>
      </div>
    </div>
  );
}

export function OskProvider({ children }) {
  const [target, setTarget] = useState(null);
  const open = useCallback((next) => setTarget({ ...next, key: Date.now() }), []);
  return (
    <OskContext.Provider value={open}>
      {children}
      {target && <Keyboard key={target.key} target={target} onClose={() => setTarget(null)} />}
    </OskContext.Provider>
  );
}

/** Text input: native on phones, opens the on-screen keyboard on the kiosk touchscreen. */
export function TextField({ value, onChange, type = 'text', label, placeholder, className = '', onDone, multiline = false }) {
  const open = useContext(OskContext);
  const [reveal, setReveal] = useState(false);
  const kiosk = IS_KIOSK && open;
  const shared = {
    value,
    placeholder,
    readOnly: kiosk,
    dir: 'auto',
    onChange: (e) => onChange(e.target.value),
    onClick: kiosk ? () => open({ value, onChange, type, label: label || placeholder, onDone }) : undefined,
    onKeyDown: !multiline && onDone ? (e) => { if (e.key === 'Enter') onDone(value); } : undefined,
    className: `w-full min-h-[46px] rounded-2xl bg-black/30 ring-1 ring-white/15 focus:ring-family-gold/70 outline-none px-3 py-2 text-base font-semibold placeholder:text-white/35 ${className}`,
  };
  if (multiline) return <textarea rows={2} {...shared} />;
  if (type !== 'password') return <input type="text" {...shared} />;
  return (
    <div className="relative">
      <input type={reveal ? 'text' : 'password'} {...shared} className={`${shared.className} pe-12`} />
      <button
        type="button"
        onClick={() => setReveal((r) => !r)}
        className="absolute inset-y-0 end-0 w-12 flex items-center justify-center text-white/60"
      >
        {reveal ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
      </button>
    </div>
  );
}
