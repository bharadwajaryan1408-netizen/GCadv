import React from 'react';
import { getMatchBand } from '../lib/matchScore';

interface MatchScoreRingProps {
  score: number | null | undefined;
  size?: 'sm' | 'md' | 'lg';
  showBandLabel?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'w-9 h-9', r: 23, stroke: 5, text: 'text-[10px]' },
  md: { box: 'w-11 h-11', r: 23, stroke: 5, text: 'text-[11px]' },
  lg: { box: 'w-16 h-16', r: 24, stroke: 5, text: 'text-sm' },
} as const;

export function MatchScoreRing({
  score,
  size = 'md',
  showBandLabel = false,
  className = '',
}: MatchScoreRingProps) {
  const validScore = typeof score === 'number' && Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null;
  const band = getMatchBand(validScore);
  const cfg = SIZE_MAP[size];

  const circumference = 2 * Math.PI * cfg.r;
  const offset = validScore === null ? circumference : circumference * (1 - validScore / 100);
  const tooltipText =
    validScore === null
      ? 'Not enough profile details to compute an overall match yet'
      : `${validScore}% overall match (${band.label})`;

  if (validScore === null) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 shrink-0 ${className}`}
        title={tooltipText}
        aria-label={`New profile. ${tooltipText}`}
      >
        <span className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[10px] font-semibold text-[var(--text-muted)] whitespace-nowrap">
          New profile
        </span>
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center gap-2 shrink-0 ${className}`}
      title={tooltipText}
      aria-label={tooltipText}
    >
      <div className={`relative ${cfg.box} shrink-0 flex items-center justify-center`}>
        <svg viewBox="0 0 60 60" className={`${cfg.box} -rotate-90`} aria-hidden="true">
          <circle
            cx="30"
            cy="30"
            r={cfg.r}
            fill="none"
            stroke="var(--border)"
            strokeWidth={cfg.stroke}
          />
          <circle
            cx="30"
            cy="30"
            r={cfg.r}
            fill="none"
            stroke={band.strokeVar}
            strokeWidth={cfg.stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        </svg>
        <span className={`absolute font-mono ${cfg.text} font-bold text-[var(--text)] tabular-nums`}>
          {validScore}%
        </span>
      </div>
      {showBandLabel && (
        <span
          className={`px-2 py-0.5 text-[11px] font-bold rounded border whitespace-nowrap ${band.badgeClass}`}
        >
          {band.label}
        </span>
      )}
    </div>
  );
}
