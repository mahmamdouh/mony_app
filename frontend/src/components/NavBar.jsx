import { BookOpen, Headphones, House, LayoutGrid, Settings } from 'lucide-react';
import { useI18n } from '../i18n';

const ITEMS = [
  { id: 'home', icon: House, label: 'home' },
  { id: 'listen', icon: Headphones, label: 'listen' },
  { id: 'quran', icon: BookOpen, label: 'quranShort' },
  { id: 'apps', icon: LayoutGrid, label: 'apps' },
  { id: 'settings', icon: Settings, label: 'settings' },
];

/** Side rail on the touchscreen/tablets, bottom tab bar on phones. */
export default function NavBar({ screen, onNavigate, variant }) {
  const { t } = useI18n();
  const active = screen === 'viewer' ? 'apps' : screen;
  const rail = variant === 'rail';

  return (
    <nav
      className={rail
        ? 'nav-rail hidden md:flex shrink-0 w-[84px] flex-col gap-1.5 p-1.5'
        : 'nav-bottom md:hidden shrink-0 flex gap-1 px-1.5 pt-1.5'}
      data-no-drag
    >
      {ITEMS.map((item) => {
        const { id, label } = item;
        const Icon = item.icon;
        const on = active === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            aria-current={on ? 'page' : undefined}
            className={`flex-1 min-h-[52px] rounded-2xl flex flex-col items-center justify-center gap-1 transition active:scale-95 ${
              on ? 'bg-family-gold text-family-ink shadow-lg shadow-family-gold/25' : 'text-white/80 hover:bg-white/10'
            }`}
          >
            <Icon className={rail ? 'w-7 h-7' : 'w-6 h-6'} strokeWidth={on ? 2.4 : 2} />
            <span className={`font-bold leading-none ${rail ? 'text-[12px]' : 'text-[11px]'}`}>{t(label)}</span>
          </button>
        );
      })}
    </nav>
  );
}
