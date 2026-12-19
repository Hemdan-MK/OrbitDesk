import { Droplets, Moon, Sun } from 'lucide-react';
import { useTheme, type OrbitTheme } from '../context/ThemeContext';

const THEME_ITEMS: Array<{
  id: OrbitTheme;
  label: string;
  swatch: string;
  icon: typeof Droplets;
}> = [
  {
    id: 'liquid-glass',
    label: 'Liquid Glass',
    swatch: 'from-teal-500 via-slate-100 to-amber-200',
    icon: Droplets,
  },
  {
    id: 'graphite',
    label: 'Graphite',
    swatch: 'from-zinc-900 via-zinc-600 to-zinc-300',
    icon: Moon,
  },
  {
    id: 'paper',
    label: 'Paper',
    swatch: 'from-amber-100 via-stone-100 to-stone-300',
    icon: Sun,
  },
];

export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();

  return (
    <div
      className="orbit-pill-glass inline-flex items-center gap-1 p-1"
      role="group"
      aria-label="Design Theme"
    >
      {THEME_ITEMS.map((opt) => {
        const Icon = opt.icon;
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => setTheme(opt.id)}
            aria-pressed={active}
            title={`Switch to ${opt.label} theme`}
            className={`group relative inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-200 active:scale-[0.97] ${
              active
                ? 'orbit-pill-active'
                : 'border border-transparent orbit-text-secondary hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full bg-gradient-to-br ${opt.swatch} ${
                active ? 'ring-1 ring-black/15' : 'opacity-85 ring-1 ring-black/10'
              }`}
              aria-hidden="true"
            />
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
