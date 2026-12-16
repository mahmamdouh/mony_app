import { BookOpen, CalendarDays, Clapperboard, Headphones, House, Images, LayoutGrid, Settings } from 'lucide-react';
import { useI18n } from '../i18n';

const ITEMS = [
  { id: 'home', icon: House, label: 'home' },
  { id: 'calendar', icon: CalendarDays, label: 'calendar' },
  { id: 'listen', icon: Headphones, label: 'listen' },
  { id: 'quran', icon: BookOpen, label: 'quranShort' },
  { id: 'videos', icon: Clapperboard, label: 'videos' },
  { id: 'photos', icon: Images, label: 'photos' },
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
        ? 'nav-rail hidden md:flex shrink-0 w-[84px] flex-col gap-1 p-1.5'
        : 'nav-bottom md:hidden shrink-0 flex gap-0.5 px-1 pt-1.5'}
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
            className={`flex-1 min-w-0 ${rail ? 'min-h-[44px]' : 'min-h-[52px]'} rounded-2xl flex flex-col items-center justify-center gap-0.5 transition active:scale-95 ${
              on ? 'bg-family-gold text-family-ink shadow-lg shadow-family-gold/25' : 'text-white/80 hover:bg-white/10'
            }`}
          >
            <Icon className="w-6 h-6" strokeWidth={on ? 2.4 : 2} />
            <span className={`font-bold leading-none truncate max-w-full px-0.5 ${rail ? 'text-[12px]' : 'text-[10px]'}`}>{t(label)}</span>
          </button>
        );
      })}
    </nav>
  );
}
