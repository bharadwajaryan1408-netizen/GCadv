import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { getThemeCopy, SupportedLanguage } from '../lib/i18n';
import { useTheme } from '../lib/theme';
import { ThemePreference } from '../types/hiring';

interface ThemeSwitcherProps {
  language?: SupportedLanguage;
  compact?: boolean;
  showBilingualLabels?: boolean;
  className?: string;
}

const THEME_CYCLE: {
  id: ThemePreference;
  next: ThemePreference;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'light', next: 'dark', Icon: Sun },
  { id: 'dark', next: 'system', Icon: Moon },
  { id: 'system', next: 'light', Icon: Monitor },
];

export function ThemeSwitcher({
  language = 'en',
  showBilingualLabels = false,
  className = '',
}: ThemeSwitcherProps) {
  const { themePref, setThemePref } = useTheme();
  const current = THEME_CYCLE.find((item) => item.id === themePref) ?? THEME_CYCLE[2];
  const nextOpt = THEME_CYCLE.find((item) => item.id === current.next) ?? THEME_CYCLE[0];
  const Icon = current.Icon;
  const tc = getThemeCopy(language);

  const currentLabel = tc[current.id];
  const nextLabel = tc[nextOpt.id];
  const ariaLabel = `${tc.themeWord}: ${currentLabel} — ${tc.tapSwitchWord} ${nextLabel}`;

  return (
    <div className={`inline-flex items-center gap-2 shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => setThemePref(current.next)}
        title={ariaLabel}
        aria-label={ariaLabel}
        className="w-11 h-11 rounded-full inline-flex items-center justify-center bg-[var(--surface)] border border-[var(--border)] text-[var(--blue-text)] hover:bg-[var(--blue-tint)] hover:border-[var(--blue-text)] transition-colors cursor-pointer shrink-0"
      >
        <Icon className="w-4 h-4" aria-hidden="true" />
      </button>
      {showBilingualLabels && (
        <span className="text-xs font-semibold text-[var(--text-muted)] whitespace-nowrap">
          {currentLabel}
        </span>
      )}
    </div>
  );
}
