import { Check } from 'lucide-react';

export function Section({ icon, title, hint, children, action }) {
  const Icon = icon;
  return (
    <section className="card p-3 flex flex-col gap-2.5">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <h2 className="flex items-center gap-2 text-base font-black">
            <Icon className="w-5 h-5 text-family-teal" />{title}
          </h2>
          {hint && <p className="text-xs text-white/60 mt-0.5">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Choice({ active, onClick, children, disabled }) {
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

export function SmallButton({ onClick, disabled, children, tone = 'plain', className = '' }) {
  const tones = {
    plain: 'bg-white/10 ring-1 ring-white/15',
    primary: 'bg-family-teal',
    gold: 'bg-family-gold text-family-ink',
    danger: 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/30',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`touch-btn rounded-2xl px-3 font-bold flex items-center justify-center gap-1.5 active:scale-[0.97] transition disabled:opacity-50 ${tones[tone]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Sheet({ onClose, children }) {
  return (
    <div className="fixed inset-0 z-40 bg-black/60 flex items-end md:items-center justify-center p-2" onClick={onClose}>
      <div className="card w-full max-w-lg max-h-[92dvh] overflow-y-auto p-3 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

export function Notice({ tone = 'error', children }) {
  if (!children) return null;
  const cls = tone === 'error' ? 'bg-rose-500/15 text-rose-200' : 'bg-emerald-500/15 text-emerald-200';
  return <p className={`rounded-xl px-3 py-2 text-sm font-semibold ${cls}`}>{children}</p>;
}
