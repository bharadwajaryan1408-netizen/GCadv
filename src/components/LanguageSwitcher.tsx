import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { LANGUAGE_REGIONS, SupportedLanguage } from '../lib/i18n';

interface LanguageSwitcherProps {
  language: SupportedLanguage;
  onChange: (lang: SupportedLanguage) => void;
  compact?: boolean;
  iconOnlyMobile?: boolean;
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  fullWidth?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function LanguageSwitcher({
  language,
  onChange,
  compact = false,
  iconOnlyMobile = false,
  align = 'right',
  direction = 'down',
  fullWidth = false,
  ariaLabel = 'Language',
  className = '',
}: LanguageSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const current =
    LANGUAGE_REGIONS.find((item) => item.code === language) ?? LANGUAGE_REGIONS[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const menuPositionClasses =
    direction === 'up'
      ? `bottom-full mb-2 ${align === 'left' ? 'left-0' : 'right-0'}`
      : `top-full mt-2 ${align === 'left' ? 'left-0' : 'right-0'}`;

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex ${fullWidth ? 'w-full' : 'shrink-0'} ${className}`}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${ariaLabel}: ${current.nativeName} (${current.label})`}
        className={`${
          fullWidth ? 'w-full justify-between' : ''
        } inline-flex items-center justify-center gap-1.5 ${
          iconOnlyMobile
            ? 'w-10 h-10 sm:w-auto sm:min-h-[44px] sm:px-3 bg-transparent sm:bg-[var(--bg)] border-0 sm:border sm:border-[var(--border)] rounded-full sm:rounded-xl hover:bg-[var(--surface-2)]'
            : `${compact ? 'min-h-[40px] px-2.5 sm:px-3' : 'min-h-[44px] px-3'} bg-[var(--bg)] hover:bg-[var(--surface-2)] border border-[var(--border)] rounded-xl`
        } text-[var(--text)] transition-colors cursor-pointer gc-ig-tap`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <Globe className={`${iconOnlyMobile ? 'w-[22px] h-[22px] sm:w-4 sm:h-4 text-[var(--text)] sm:text-[var(--blue-text)]' : 'w-4 h-4 text-[var(--blue-text)]'} shrink-0`} aria-hidden="true" />
          <span className={`${iconOnlyMobile ? 'hidden sm:inline' : ''} text-xs font-bold text-[var(--text)] whitespace-nowrap truncate max-w-[96px] sm:max-w-none`}>
            {current.nativeName}
          </span>
        </span>
        <ChevronDown
          className={`${iconOnlyMobile ? 'hidden sm:inline' : ''} w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute ${menuPositionClasses} z-50 min-w-[200px] max-w-[calc(100vw-1.5rem)] w-max bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl py-1.5 overflow-hidden`}
        >
          {LANGUAGE_REGIONS.map((opt) => {
            const selected = opt.code === language;
            return (
              <button
                key={opt.code}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.code);
                  setOpen(false);
                }}
                className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[var(--blue-tint)] text-[var(--blue-text)]'
                    : 'text-[var(--text)] hover:bg-[var(--surface-2)]'
                }`}
              >
                <span className="min-w-0">
                  <span className="block text-xs font-bold leading-tight truncate">
                    {opt.nativeName}
                  </span>
                  <span className="block text-[11px] text-[var(--text-muted)] leading-tight mt-0.5 truncate">
                    {opt.label} · {opt.region}
                  </span>
                </span>
                {selected && (
                  <Check className="w-4 h-4 text-[var(--blue-text)] shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
