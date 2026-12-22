import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  GripVertical,
  Lock,
  MapPin,
  MessageSquare,
  PhoneCall,
  Plus,
  RefreshCw,
  Star,
  Ticket,
  Unlock,
  UserCheck,
  Users,
} from 'lucide-react';
import { isEntitlementActive } from '../lib/billingService';
import { getApplicationDisplayName, getPublicCandidateName } from '../lib/matchScore';
import {
  ApplicationStatus,
  CreditLedgerEntry,
  DigitalResume,
  EmployerEntitlement,
  EmployerProfile,
  JobApplication,
  JobPost,
  PaymentRecord,
  TrustReview,
} from '../types/hiring';
import { MatchScoreRing } from './MatchScoreRing';
import { RatingSummaryInline, StatusIndicator, VerifiedTrustBadge } from './TrustBadges';

// ============================================================================
// 1. Plan Card with Circular SVG Credit Ring & Live Expiry Countdown
// ============================================================================

// ============================================================================
// 2. Plan Card with Circular SVG Credit Ring & Live Expiry Countdown
// ============================================================================

export function PlanCreditRingCard({
  entitlement,
  paidAccess,
  onUpgrade,
}: {
  entitlement: EmployerEntitlement | null;
  paidAccess: boolean;
  onUpgrade: () => void;
}) {
  const active = isEntitlementActive(entitlement);
  const unlocksTotal = Math.max(1, entitlement?.cvUnlocksTotal || 1);
  const unlocksLeft = Math.max(0, entitlement?.cvUnlocksRemaining ?? 0);
  const walletBalance = Math.max(0, entitlement?.creditsBalance ?? 0);
  const jobPostsLeft = Math.max(0, entitlement?.jobPostsRemaining ?? 0);

  const ringRatio = active
    ? Math.min(1, unlocksLeft / unlocksTotal)
    : walletBalance > 0
      ? Math.min(1, walletBalance / 1000)
      : 0;
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ringRatio);

  const expiryInfo = useMemo(() => {
    const expMs = entitlement?.expiresAt?.toMillis?.() ?? 0;
    if (!expMs) return { label: 'No active expiry', tone: 'neutral' as const };
    const diffMs = expMs - Date.now();
    if (diffMs <= 0) return { label: 'Plan expired', tone: 'error' as const };
    const days = Math.floor(diffMs / 86_400_000);
    const hours = Math.floor((diffMs % 86_400_000) / 3_600_000);
    return {
      label: days > 0 ? `${days}d ${hours}h left` : `${hours}h left`,
      tone: days <= 3 ? ('pending' as const) : ('success' as const),
    };
  }, [entitlement]);

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="flex items-center gap-4">
        {/* SVG Circular Credit Ring */}
        <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
          <svg viewBox="0 0 80 80" className="w-20 h-20 -rotate-90" aria-hidden="true">
            <circle
              cx="40"
              cy="40"
              r={radius}
              fill="none"
              stroke="var(--border)"
              strokeWidth="7"
            />
            <circle
              cx="40"
              cy="40"
              r={radius}
              fill="none"
              stroke={paidAccess ? 'var(--green-fill)' : 'var(--amber)'}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-mono text-sm font-extrabold text-[var(--text)] tabular-nums">
              {active ? unlocksLeft : `₹${walletBalance}`}
            </span>
            <span className="text-[9px] font-semibold uppercase text-[var(--text-muted)]">
              {active ? 'Unlocks' : 'Wallet'}
            </span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm sm:text-base font-bold text-[var(--text)]">
              {entitlement?.activePlanName || 'Starter Free Tier'}
            </h3>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded border ${
                expiryInfo.tone === 'success'
                  ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35'
                  : expiryInfo.tone === 'pending'
                    ? 'bg-[var(--amber-tint)] text-[var(--amber)] border-[var(--amber)]/35'
                    : expiryInfo.tone === 'error'
                      ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/35'
                      : 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]'
              }`}
            >
              <Clock className="w-3 h-3" aria-hidden="true" />
              {expiryInfo.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)] tabular-nums">
            <span>
              Job Posts Left:{' '}
              <strong className="text-[var(--text)] font-mono">{jobPostsLeft}</strong>
            </span>
            <span>
              CV Unlocks:{' '}
              <strong className="text-[var(--text)] font-mono">
                {unlocksLeft} / {entitlement?.cvUnlocksTotal ?? 0}
              </strong>
            </span>
            <span>
              Wallet:{' '}
              <strong className="text-[var(--blue-text)] font-mono">
                ₹{walletBalance.toLocaleString('en-IN')}
              </strong>
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onUpgrade}
        className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-bold rounded-xl bg-[var(--blue-fill)] text-[var(--on-blue)] hover:brightness-110 transition-[filter] duration-200 shrink-0"
      >
        <Coins className="w-4 h-4" aria-hidden="true" />
        {paidAccess ? 'Top Up / Manage Plan' : 'Unlock Plan & Credits'}
      </button>
    </div>
  );
}

// ============================================================================
// 3. 5 KPI Cards with Inline SVG Sparklines
// ============================================================================

function MiniSparkline({
  values,
  strokeVar,
}: {
  values: number[];
  strokeVar: string;
}) {
  const safe = values.length >= 2 ? values : [0, 1, 1, 2];
  const max = Math.max(1, ...safe);
  const min = Math.min(0, ...safe);
  const range = Math.max(1, max - min);
  const w = 88;
  const h = 28;
  const pts = safe
    .map((v, i) => {
      const x = (i / (safe.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-20 h-7 shrink-0" aria-hidden="true">
      <polyline
        fill="none"
        stroke={strokeVar}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

export function SparklineKpiGrid({
  jobs,
  applications,
  entitlement,
  onSelectKpi,
}: {
  jobs: JobPost[];
  applications: JobApplication[];
  entitlement: EmployerEntitlement | null;
  onSelectKpi?: (kpiId: 'jobs' | 'applied' | 'shortlisted' | 'hired' | 'credits') => void;
}) {
  const activeJobs = jobs.filter((j) => j.status === 'open').length;
  const newApplicants = applications.filter((a) => a.status === 'applied').length;
  const shortlisted = applications.filter(
    (a) => a.status === 'shortlisted' || a.status === 'interview'
  ).length;
  const hired = applications.filter((a) => a.status === 'hired').length;
  const creditsLeft =
    (entitlement?.cvUnlocksRemaining ?? 0) + Math.floor((entitlement?.creditsBalance ?? 0) / 50);

  const cards = [
    {
      id: 'jobs' as const,
      label: 'Active Jobs',
      value: activeJobs,
      tag: 'Live',
      toneClass: 'bg-[var(--blue-tint)] text-[var(--blue-text)]',
      stroke: 'var(--blue-fill)',
      spark: [Math.max(0, activeJobs - 2), Math.max(0, activeJobs - 1), activeJobs, activeJobs],
    },
    {
      id: 'applied' as const,
      label: 'New Applicants',
      value: newApplicants,
      tag: 'Pending',
      toneClass: 'bg-[var(--amber-tint)] text-[var(--amber)]',
      stroke: 'var(--amber)',
      spark: [1, Math.max(1, Math.ceil(newApplicants / 2)), newApplicants, newApplicants + 1],
    },
    {
      id: 'shortlisted' as const,
      label: 'Shortlisted',
      value: shortlisted,
      tag: 'Review',
      toneClass: 'bg-[var(--blue-tint)] text-[var(--blue-text)]',
      stroke: 'var(--blue-fill)',
      spark: [0, Math.max(1, Math.floor(shortlisted / 2)), shortlisted, shortlisted],
    },
    {
      id: 'hired' as const,
      label: 'Hired',
      value: hired,
      tag: 'Success',
      toneClass: 'bg-[var(--green-tint)] text-[var(--green-text)]',
      stroke: 'var(--green-fill)',
      spark: [0, 0, Math.max(0, hired - 1), hired],
    },
    {
      id: 'credits' as const,
      label: 'Credits Left',
      value: creditsLeft,
      tag: 'Balance',
      toneClass: 'bg-[var(--green-tint)] text-[var(--green-text)]',
      stroke: 'var(--green-fill)',
      spark: [creditsLeft + 3, creditsLeft + 2, creditsLeft + 1, creditsLeft],
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
      {cards.map((c) => (
        <button
          key={c.label}
          type="button"
          onClick={() => onSelectKpi?.(c.id)}
          className="text-left bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--blue-text)]/60 hover:-translate-y-0.5 active:scale-[0.98] rounded-xl p-3.5 flex flex-col justify-between gap-2 cursor-pointer transition-all"
        >
          <div className="flex items-center justify-between gap-1 w-full">
            <span className="text-[11px] font-medium text-[var(--text-muted)] truncate">
              {c.label}
            </span>
            <span className={`px-1.5 py-0.5 text-[10px] font-semibold rounded ${c.toneClass}`}>
              {c.tag}
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 w-full">
            <span className="font-display text-2xl font-extrabold text-[var(--text)] tabular-nums">
              {c.value}
            </span>
            <MiniSparkline values={c.spark} strokeVar={c.stroke} />
          </div>
        </button>
      ))}
    </div>
  );
}

// ============================================================================
// 4. Hiring Funnel + 4 Responsive Charts (Jobs, Trade Donut, City, Credits)
// ============================================================================

export function HiringFunnelGraphic({
  applications,
  onSelectStage,
}: {
  applications: JobApplication[];
  onSelectStage?: (stage: 'all' | 'shortlisted' | 'interview' | 'hired') => void;
}) {
  const applied = applications.length;
  const shortlisted = applications.filter((a) =>
    ['shortlisted', 'interview', 'hired', 'replacement_requested', 'replaced'].includes(a.status)
  ).length;
  const interview = applications.filter((a) =>
    ['interview', 'hired', 'replacement_requested', 'replaced'].includes(a.status)
  ).length;
  const hired = applications.filter((a) =>
    ['hired', 'replacement_requested', 'replaced'].includes(a.status)
  ).length;

  const stages = [
    { key: 'all' as const, label: 'Applied', count: applied, fill: 'var(--blue-fill)' },
    { key: 'shortlisted' as const, label: 'Shortlisted', count: shortlisted, fill: 'var(--blue-text)' },
    { key: 'interview' as const, label: 'Interview', count: interview, fill: 'var(--amber)' },
    { key: 'hired' as const, label: 'Hired', count: hired, fill: 'var(--green-fill)' },
  ];
  const base = Math.max(1, applied);

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-1.5">
          <BarChart3 className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
          Hiring Conversion Funnel
        </h3>
        <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
          {Math.round((hired / base) * 100)}% hire conversion
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {stages.map((st, idx) => {
          const pct = applied > 0 ? Math.round((st.count / base) * 100) : 0;
          return (
            <button
              key={st.label}
              type="button"
              onClick={() => onSelectStage?.(st.key)}
              className="text-left rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--blue-text)]/60 active:scale-[0.98] p-3 space-y-2 cursor-pointer transition-all"
            >
              <div className="flex items-center justify-between text-xs w-full">
                <span className="font-semibold text-[var(--text)]">{st.label}</span>
                <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {pct}%
                </span>
              </div>
              <div className="flex items-center justify-between w-full">
                <span className="font-display text-xl font-extrabold text-[var(--text)] tabular-nums">
                  {st.count}
                </span>
                {idx < stages.length - 1 && (
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] hidden sm:block" aria-hidden="true" />
                )}
              </div>
              <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden w-full">
                <div
                  className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
                  style={{ width: `${Math.max(pct, st.count > 0 ? 8 : 0)}%`, backgroundColor: st.fill }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const TRADE_COLORS = ['#1D4ED8', '#15803D', '#0EA5E9', '#B45309', '#6366F1'];

export function EmployerAnalyticsGrid({
  jobs,
  applications,
  resumes,
  creditLedger,
  onSelectJob,
  onSelectTrade,
  onSelectCity,
  onSelectBilling,
}: {
  jobs: JobPost[];
  applications: JobApplication[];
  resumes: DigitalResume[];
  creditLedger: CreditLedgerEntry[];
  onSelectJob?: (jobId: string) => void;
  onSelectTrade?: (trade: string) => void;
  onSelectCity?: (city: string) => void;
  onSelectBilling?: () => void;
}) {
  const [hoverTrade, setHoverTrade] = useState<string | null>(null);
  const [selectedTrade, setSelectedTrade] = useState<string | null>(null);
  const activeTradeHighlight = selectedTrade || hoverTrade;

  const byJob = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    applications.forEach((a) => {
      const key = a.jobId || a.jobTitle || 'role';
      const existing = counts.get(key);
      counts.set(key, {
        id: a.jobId,
        name: a.jobTitle || 'Role',
        count: (existing?.count ?? 0) + 1,
      });
    });
    jobs.slice(0, 5).forEach((j) => {
      if (!counts.has(j.id)) {
        counts.set(j.id, { id: j.id, name: j.title, count: j.applicantCount || 0 });
      }
    });
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [jobs, applications]);

  const byTrade = useMemo(() => {
    const counts = new Map<string, number>();
    const source = applications.length > 0 ? applications.map((a) => a.candidateTrade) : resumes.map((r) => r.primaryTrade);
    source.forEach((t) => counts.set(t || 'General', (counts.get(t || 'General') ?? 0) + 1));
    return Array.from(counts.entries())
      .map(([trade, count]) => ({ trade, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [applications, resumes]);

  const byCity = useMemo(() => {
    const counts = new Map<string, number>();
    resumes.forEach((r) => counts.set(r.city || 'India', (counts.get(r.city || 'India') ?? 0) + 1));
    return Array.from(counts.entries())
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [resumes]);

  const creditUsage = useMemo(() => {
    if (creditLedger.length === 0) {
      return [
        { label: 'Top-Ups', amount: 0, color: 'var(--green-fill)' },
        { label: 'Unlock Debits', amount: 0, color: 'var(--blue-fill)' },
        { label: '48h Refunds', amount: 0, color: 'var(--amber)' },
      ];
    }
    const topup = creditLedger
      .filter((c) => c.entryType === 'top_up' || c.entryType === 'admin_credit' || c.entryType === 'auto_top_up')
      .reduce((s, c) => s + Math.abs(c.amountInr), 0);
    const debit = creditLedger
      .filter((c) => c.entryType === 'unlock_debit' || c.entryType === 'admin_debit')
      .reduce((s, c) => s + Math.abs(c.amountInr), 0);
    const refund = creditLedger
      .filter((c) => c.entryType === 'auto_refund')
      .reduce((s, c) => s + Math.abs(c.amountInr), 0);
    return [
      { label: 'Top-Ups', amount: topup, color: 'var(--green-fill)' },
      { label: 'Unlock Debits', amount: debit, color: 'var(--blue-fill)' },
      { label: '48h Refunds', amount: refund, color: 'var(--amber)' },
    ];
  }, [creditLedger]);

  const totalTrade = Math.max(1, byTrade.reduce((s, x) => s + x.count, 0));
  const maxJobCount = Math.max(1, ...byJob.map((x) => x.count));
  const maxCityCount = Math.max(1, ...byCity.map((x) => x.count));
  const maxCreditAmt = Math.max(1, ...creditUsage.map((x) => x.amount));

  // Build SVG Donut segments
  let accumAngle = 0;
  const donutSegments = byTrade.map((item, idx) => {
    const pct = item.count / totalTrade;
    const len = pct * (2 * Math.PI * 36);
    const seg = {
      ...item,
      color: TRADE_COLORS[idx % TRADE_COLORS.length],
      dashArray: `${len.toFixed(1)} ${(2 * Math.PI * 36).toFixed(1)}`,
      dashOffset: -accumAngle,
    };
    accumAngle += len;
    return seg;
  });

  const handleTradeClick = (trade: string) => {
    setSelectedTrade((prev) => (prev === trade ? null : trade));
    onSelectTrade?.(trade);
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* Chart 1: Applications by Job */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
        <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          Applications by Job
        </h4>
        {byJob.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            Post a job to see per-opening applicant velocity.
          </p>
        ) : (
          <div className="space-y-1.5">
            {byJob.map((item) => (
              <button
                key={item.id || item.name}
                type="button"
                onClick={() => onSelectJob?.(item.id)}
                className="w-full text-left space-y-1 text-xs rounded-lg p-1.5 hover:bg-[var(--surface-2)] active:scale-[0.99] cursor-pointer transition-all"
              >
                <div className="flex justify-between gap-2">
                  <span className="font-medium text-[var(--text)] truncate">{item.name}</span>
                  <span className="font-mono font-bold text-[var(--blue-text)] tabular-nums">
                    {item.count}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--blue-fill)] transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${Math.max(item.count > 0 ? 10 : 0, (item.count / maxJobCount) * 100)}%` }}
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Chart 2: Applicants by Trade (Donut) */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Applicants by Trade
          </h4>
          {selectedTrade && (
            <span className="text-[10px] font-semibold text-[var(--blue-text)]">{selectedTrade}</span>
          )}
        </div>
        {byTrade.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            No trade breakdown yet.
          </p>
        ) : (
          <div className="flex items-center gap-4">
            <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 96 96" className="w-28 h-28 -rotate-90" aria-hidden="true">
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.trade}
                    cx="48"
                    cy="48"
                    r="36"
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={activeTradeHighlight === seg.trade ? '16' : '13'}
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    className="cursor-pointer transition-[stroke-width] duration-200 motion-reduce:transition-none"
                    onMouseEnter={() => setHoverTrade(seg.trade)}
                    onMouseLeave={() => setHoverTrade(null)}
                    onClick={() => handleTradeClick(seg.trade)}
                  />
                ))}
              </svg>
              <span className="absolute font-mono text-xs font-bold text-[var(--text)] tabular-nums">
                {totalTrade}
              </span>
            </div>
            <div className="flex-1 space-y-1 min-w-0">
              {donutSegments.map((seg) => (
                <button
                  key={seg.trade}
                  type="button"
                  onMouseEnter={() => setHoverTrade(seg.trade)}
                  onMouseLeave={() => setHoverTrade(null)}
                  onClick={() => handleTradeClick(seg.trade)}
                  className={`w-full flex items-center justify-between gap-2 text-xs text-left rounded px-2 py-1 cursor-pointer active:scale-[0.98] transition-all ${
                    activeTradeHighlight === seg.trade
                      ? 'bg-[var(--blue-tint)] font-semibold'
                      : 'hover:bg-[var(--surface-2)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 truncate text-[var(--text)]">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="truncate">{seg.trade}</span>
                  </span>
                  <span className="font-mono font-semibold text-[var(--text-muted)] tabular-nums">
                    {seg.count}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Chart 3: Applicants by City */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
        <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          Workforce Pool by City
        </h4>
        {byCity.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            No city distribution data yet.
          </p>
        ) : (
          <div className="space-y-1.5">
            {byCity.map((c) => (
              <button
                key={c.city}
                type="button"
                onClick={() => onSelectCity?.(c.city)}
                className="w-full text-left space-y-1 text-xs rounded-lg p-1.5 hover:bg-[var(--surface-2)] active:scale-[0.99] cursor-pointer transition-all"
              >
                <div className="flex justify-between">
                  <span className="font-medium text-[var(--text)]">{c.city}</span>
                  <span className="font-mono font-bold text-[var(--green-text)] tabular-nums">
                    {c.count}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--green-fill)] transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${Math.max(12, (c.count / maxCityCount) * 100)}%` }}
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Chart 4: Credit Usage */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
        <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          Credit Usage Breakdown (₹)
        </h4>
        <div className="space-y-1.5">
          {creditUsage.map((cu) => (
            <button
              key={cu.label}
              type="button"
              onClick={() => onSelectBilling?.()}
              className="w-full text-left space-y-1 text-xs rounded-lg p-1.5 hover:bg-[var(--surface-2)] active:scale-[0.99] cursor-pointer transition-all"
            >
              <div className="flex justify-between">
                <span className="font-medium text-[var(--text)]">{cu.label}</span>
                <span className="font-mono font-bold text-[var(--text)] tabular-nums">
                  ₹{cu.amount.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                <div
                  className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
                  style={{
                    width: `${Math.max(cu.amount > 0 ? 12 : 4, (cu.amount / maxCreditAmt) * 100)}%`,
                    backgroundColor: cu.color,
                  }}
                />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 5. Real-Time Activity Feed
// ============================================================================

export function EmployerActivityFeed({
  applications,
  payments,
  unlockedByWorkerId,
}: {
  employer?: EmployerProfile;
  jobs?: JobPost[];
  applications: JobApplication[];
  payments: PaymentRecord[];
  unlockedByWorkerId?: Map<string, string>;
  onNavigateTab?: (tab: 'jobs' | 'candidates' | 'billing') => void;
}) {
  const feedItems = useMemo(() => {
    const items: Array<{ id: string; text: string; tag: string; tone: 'success' | 'info' | 'pending' | 'error'; ts: number }> = [];
    applications.slice(0, 5).forEach((a) => {
      const unlockedName = unlockedByWorkerId?.get(a.candidateId);
      const displayName = getApplicationDisplayName(a, unlockedName, Boolean(unlockedName));
      items.push({
        id: `app_${a.id}`,
        text: `${displayName} (${a.candidateTrade}) → ${a.status.replace('_', ' ')}`,
        tag: a.status === 'hired' ? 'Success' : 'Info',
        tone: a.status === 'hired' ? 'success' : 'info',
        ts: a.updatedAt?.toMillis?.() ?? 0,
      });
    });
    payments.slice(0, 3).forEach((p) => {
      items.push({
        id: `pay_${p.id}`,
        text: `Invoice ${p.invoiceNumber}: ₹${p.amountInr.toLocaleString('en-IN')} (${p.planName})`,
        tag: p.status === 'paid' ? 'Success' : p.status === 'failed' ? 'Error' : 'Pending',
        tone: p.status === 'paid' ? 'success' : p.status === 'failed' ? 'error' : 'pending',
        ts: p.createdAt?.toMillis?.() ?? 0,
      });
    });
    return items.sort((a, b) => b.ts - a.ts).slice(0, 6);
  }, [applications, payments, unlockedByWorkerId]);

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 space-y-3">
      <h4 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-1.5">
        <Activity className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
        Real-Time Activity Feed
      </h4>
      {feedItems.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)] py-6 text-center">
          Applicant updates and billing confirmations stream here live.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {feedItems.map((it) => (
            <div
              key={it.id}
              className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs"
            >
              <span className="text-[var(--text)] truncate">{it.text}</span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded shrink-0 ${
                  it.tone === 'success'
                    ? 'bg-[var(--green-tint)] text-[var(--green-text)]'
                    : it.tone === 'error'
                      ? 'bg-[var(--danger-tint)] text-[var(--danger)]'
                      : it.tone === 'pending'
                        ? 'bg-[var(--amber-tint)] text-[var(--amber)]'
                        : 'bg-[var(--blue-tint)] text-[var(--blue-text)]'
                }`}
              >
                {it.tone === 'error' && <AlertTriangle className="w-3 h-3" aria-hidden="true" />}
                {it.tag}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 6. Redesigned Candidate Card (Photo SVG, Blurred Name, Distance, Match Ring)
// ============================================================================

function estimateDistanceKm(cityA: string, cityB: string): number {
  const a = (cityA || '').trim().toLowerCase();
  const b = (cityB || '').trim().toLowerCase();
  if (!a || !b || a === b) return 6;
  let hash = 0;
  const combo = `${a}:${b}`;
  for (let i = 0; i < combo.length; i += 1) {
    hash = (hash * 31 + combo.charCodeAt(i)) % 420;
  }
  return 18 + hash;
}

export function WorkerTradeAvatar({ collarType }: { collarType: 'blue' | 'grey' }) {
  const accent = collarType === 'blue' ? 'var(--blue-fill)' : 'var(--green-fill)';
  const tint = collarType === 'blue' ? 'var(--blue-tint)' : 'var(--green-tint)';
  return (
    <svg
      viewBox="0 0 48 48"
      className="w-12 h-12 rounded-xl border border-[var(--border)] shrink-0"
      aria-hidden="true"
    >
      <rect width="48" height="48" rx="12" fill={tint} />
      <circle cx="24" cy="18" r="8" fill={accent} opacity="0.9" />
      <path d="M10 42 C10 32, 38 32, 38 42 Z" fill={accent} opacity="0.85" />
      {collarType === 'blue' && (
        <path d="M14 14 Q24 6 34 14 Z" fill="var(--amber)" />
      )}
    </svg>
  );
}

export function EmployerCandidateCard({
  res,
  employerCity,
  isUnlocked,
  unlockedFullName,
  matchScore,
  unlockPrice,
  hasBundleCredit,
  hasWalletCredit,
  autoTopUpEnabled,
  isAdminUnrestricted,
  isUnlocking,
  reviews,
  onOpenProfile,
  onUnlockOrInspect,
  onMessage,
  onGoToPlans,
  labels,
}: {
  res: DigitalResume;
  employerCity: string;
  isUnlocked: boolean;
  unlockedFullName?: string;
  matchScore: number | null;
  aiReason?: string;
  unlockPrice: number;
  hasBundleCredit: boolean;
  hasWalletCredit: boolean;
  autoTopUpEnabled: boolean;
  isAdminUnrestricted: boolean;
  isUnlocking: boolean;
  reviews: TrustReview[];
  onOpenProfile?: () => void;
  onUnlockOrInspect: () => void;
  onMessage: () => void;
  onGoToPlans: () => void;
  labels: {
    cvLockedPreview: string;
    verifiedLabel: string;
    namePhoneHidden: string;
    unlockToRevealHint: string;
    yrsExp: string;
    unlockPrefix: string;
    oneBundleUnlock: string;
    loadingText: string;
    viewFullCvFree: string;
    messageBtn: string;
    adminInspectCv: string;
    unlockingCv: string;
    unlockCvBundle: string;
    unlockCvPricePrefix: string;
    unlockToViewFrom: string;
  };
}) {
  const distanceKm = estimateDistanceKm(employerCity, res.city);
  const displayName = getPublicCandidateName(res, unlockedFullName, isUnlocked);
  const handleInspect = onOpenProfile ?? onUnlockOrInspect;

  return (
    <div
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('button, a, select, input')) return;
        handleInspect();
      }}
      className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors duration-200 hover:border-[var(--blue-text)]/60 cursor-pointer"
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={isUnlocked ? '' : 'blur-[5px] pointer-events-none select-none'}>
              <WorkerTradeAvatar collarType={res.collarType} />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {isUnlocked ? res.resumeCode : labels.cvLockedPreview}
                </span>
                <VerifiedTrustBadge state={res.verifiedBadge} label={labels.verifiedLabel} />
              </div>

              {isUnlocked ? (
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={handleInspect}
                    title="Click to view profile"
                    className="font-display text-base font-bold text-[var(--blue-text)] underline decoration-dotted underline-offset-2 hover:brightness-110 cursor-pointer text-left truncate min-h-[32px]"
                  >
                    {displayName}
                  </button>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold rounded bg-[var(--green-tint)] text-[var(--green-text)] border border-[var(--green-text)]/30 shrink-0">
                    Unlocked
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={handleInspect}
                    title="Click to view profile"
                    aria-label={`${displayName} — Click to view profile`}
                    className="inline-flex items-center gap-1.5 font-display text-base font-bold text-[var(--blue-text)] underline decoration-dotted underline-offset-2 hover:brightness-110 cursor-pointer text-left min-h-[32px]"
                  >
                    <Lock className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" aria-hidden="true" />
                    <span className="truncate">{displayName}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleInspect}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md bg-[var(--green-tint)] text-[var(--green-text)] border border-[var(--green-text)]/30 hover:brightness-95 shrink-0"
                  >
                    <Unlock className="w-3 h-3" aria-hidden="true" />
                    Unlock
                  </button>
                </div>
              )}
            </div>
          </div>

          <MatchScoreRing score={matchScore} size="md" />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text)]">
          <span className="px-2 py-0.5 rounded bg-[var(--blue-tint)] text-[var(--blue-text)] font-semibold">
            {res.primaryTrade}
          </span>
          <span className="font-medium tabular-nums">
            {res.experienceYears} {labels.yrsExp}
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--text-muted)] tabular-nums">
            <MapPin className="w-3 h-3" aria-hidden="true" />
            {res.area ? `${res.area}, ${res.city}` : res.city} (~{distanceKm} km)
          </span>
        </div>

        <div className="flex items-center justify-between text-xs pt-1">
          <span className="font-mono font-bold text-[var(--text)] tabular-nums">
            ₹{res.expectedWage.toLocaleString('en-IN')}/{res.wagePeriod === 'hourly' ? 'hr' : 'mo'}
          </span>
          {isUnlocked ? (
            <RatingSummaryInline reviews={reviews} targetId={res.candidateId} />
          ) : (
            <span className="font-mono text-xs font-semibold text-[var(--blue-text)]">
              {labels.unlockPrefix} {hasBundleCredit ? labels.oneBundleUnlock : `₹${unlockPrice}`}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border)]">
        {isUnlocked ? (
          <>
            <button
              type="button"
              disabled={isUnlocking}
              onClick={handleInspect}
              className="flex-1 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-[var(--text)] bg-[var(--surface-2)] hover:brightness-95 border border-[var(--border)] rounded-xl"
            >
              {isUnlocking ? labels.loadingText : labels.viewFullCvFree}
            </button>
            <button
              type="button"
              onClick={onMessage}
              className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-xl whitespace-nowrap"
            >
              {labels.messageBtn}
            </button>
          </>
        ) : (
          <div className="w-full flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleInspect}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 hover:brightness-95 rounded-xl"
            >
              View Profile Preview
            </button>
            {isAdminUnrestricted || hasBundleCredit || hasWalletCredit || autoTopUpEnabled ? (
              <button
                type="button"
                disabled={isUnlocking}
                onClick={handleInspect}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-bold text-[var(--on-green)] bg-[var(--green-fill)] hover:brightness-110 disabled:opacity-60 rounded-xl"
              >
                <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                {isUnlocking ? labels.unlockingCv : 'Unlock'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoToPlans}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-bold text-[var(--amber)] bg-[var(--amber-tint)] border border-[var(--amber)]/40 hover:brightness-95 rounded-xl"
              >
                <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                Choose a plan
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 7. Interactive Drag-and-Drop Pipeline Board (+ Accessible Tap Moves)
// ============================================================================

const BOARD_COLUMNS: Array<{
  status: ApplicationStatus;
  title: string;
  badgeClass: string;
}> = [
  { status: 'applied', title: 'Applied', badgeClass: 'bg-[var(--surface-2)] text-[var(--text)]' },
  { status: 'shortlisted', title: 'Shortlisted', badgeClass: 'bg-[var(--blue-tint)] text-[var(--blue-text)]' },
  { status: 'interview', title: 'Interview', badgeClass: 'bg-[var(--amber-tint)] text-[var(--amber)]' },
  { status: 'hired', title: 'Hired', badgeClass: 'bg-[var(--green-tint)] text-[var(--green-text)]' },
  { status: 'rejected', title: 'Rejected', badgeClass: 'bg-[var(--danger-tint)] text-[var(--danger)]' },
];

export function EmployerPipelineBoard({
  applications,
  reviewedAppIds,
  unlockedByWorkerId,
  replacementEnrolled,
  onOpenProfile,
  onUpdateStatus,
  onStartMessage,
  onRateWorker,
  onRequestReplacement,
  labels,
}: {
  applications: JobApplication[];
  reviewedAppIds: Set<string>;
  unlockedByWorkerId?: Map<string, string>;
  replacementEnrolled: boolean;
  onOpenProfile: (workerId: string, applicationId: string) => void;
  onUpdateStatus: (app: JobApplication, nextStatus: ApplicationStatus) => void;
  onStartMessage: (app: JobApplication) => void;
  onRateWorker: (app: JobApplication) => void;
  onRequestReplacement: (app: JobApplication) => void;
  labels: {
    verifiedLabel: string;
    messageBtn: string;
    rateWorkerBtn: string;
    freeReplacementBtn: string;
  };
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<ApplicationStatus | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number; appId: string } | null>(null);
  const didMovePastThresholdRef = useRef(false);

  return (
    <div className="p-3 sm:p-4 gc-table-scroll">
      <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3 min-w-0">
        {BOARD_COLUMNS.map((col) => {
          const cards = applications.filter((a) =>
            col.status === 'hired'
              ? ['hired', 'replacement_requested', 'replaced'].includes(a.status)
              : a.status === col.status
          );
          const isDropTarget = dragOverCol === col.status;

          return (
            <div
              key={col.status}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverCol(col.status);
              }}
              onDragLeave={() => setDragOverCol(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverCol(null);
                const droppedId = e.dataTransfer.getData('text/plain') || draggingId;
                setDraggingId(null);
                const app = applications.find((a) => a.id === droppedId);
                if (app && app.status !== col.status) {
                  onUpdateStatus(app, col.status);
                }
              }}
              className={`rounded-xl border p-3 space-y-2.5 min-h-[220px] transition-colors duration-200 ${
                isDropTarget
                  ? 'border-[var(--blue-fill)] bg-[var(--blue-tint)]'
                  : 'border-[var(--border)] bg-[var(--surface-2)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--border)]">
                <span className={`px-2 py-0.5 text-xs font-bold rounded ${col.badgeClass}`}>
                  {col.title}
                </span>
                <span className="font-mono text-xs font-semibold text-[var(--text-muted)] tabular-nums">
                  {cards.length}
                </span>
              </div>

              <div className="space-y-2.5">
                {cards.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-muted)] text-center py-6">
                    Drag or move cards here
                  </p>
                ) : (
                  cards.map((app) => {
                    const canReview =
                      (app.status === 'hired' || app.status === 'replaced') &&
                      !reviewedAppIds.has(app.id);
                    const canReplace = app.status === 'hired' && replacementEnrolled;
                    const unlockedName = unlockedByWorkerId?.get(app.candidateId);
                    const isUnlocked = Boolean(unlockedName);
                    const displayName = getApplicationDisplayName(app, unlockedName, isUnlocked);

                    return (
                      <div
                        key={app.id}
                        draggable
                        onPointerDown={(e) => {
                          pointerDownPosRef.current = { x: e.clientX, y: e.clientY, appId: app.id };
                          didMovePastThresholdRef.current = false;
                        }}
                        onPointerMove={(e) => {
                          const start = pointerDownPosRef.current;
                          if (!start || start.appId !== app.id) return;
                          const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
                          if (dist >= 6) {
                            didMovePastThresholdRef.current = true;
                          }
                        }}
                        onPointerUp={() => {
                          pointerDownPosRef.current = null;
                        }}
                        onDragStart={(e) => {
                          const target = e.target as HTMLElement;
                          // Prevent accidental drag on small taps unless handle used or pointer moved >= 6px
                          if (!target.closest('[data-drag-handle]') && !didMovePastThresholdRef.current) {
                            e.preventDefault();
                            return;
                          }
                          setDraggingId(app.id);
                          e.dataTransfer.setData('text/plain', app.id);
                        }}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDragOverCol(null);
                          didMovePastThresholdRef.current = false;
                        }}
                        onClick={(e) => {
                          if (didMovePastThresholdRef.current) {
                            didMovePastThresholdRef.current = false;
                            return;
                          }
                          const target = e.target as HTMLElement;
                          if (target.closest('button, a, select, input, [data-drag-handle]')) return;
                          onOpenProfile(app.candidateId, app.id);
                        }}
                        className="bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--blue-text)]/60 rounded-xl p-3 space-y-2 cursor-pointer transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenProfile(app.candidateId, app.id);
                                }}
                                title="Click to view profile"
                                className="inline-flex items-center gap-1 font-display text-xs font-bold text-[var(--blue-text)] underline decoration-dotted underline-offset-2 hover:brightness-110 cursor-pointer text-left truncate max-w-full"
                              >
                                {!isUnlocked && (
                                  <Lock className="w-3 h-3 text-[var(--amber)] shrink-0" aria-hidden="true" />
                                )}
                                <span className="truncate">{displayName}</span>
                              </button>
                              {isUnlocked ? (
                                <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-[var(--green-tint)] text-[var(--green-text)] shrink-0">
                                  Unlocked
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenProfile(app.candidateId, app.id);
                                  }}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-bold rounded bg-[var(--green-tint)] text-[var(--green-text)] border border-[var(--green-text)]/30 hover:brightness-95 shrink-0"
                                >
                                  <Unlock className="w-2.5 h-2.5" aria-hidden="true" />
                                  Unlock
                                </button>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--text-muted)] truncate">
                              {app.candidateTrade} · {app.jobTitle}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <MatchScoreRing score={app.matchScore ?? null} size="sm" />
                            <span
                              data-drag-handle
                              title="Drag card to move stage"
                              className="p-1 rounded cursor-grab active:cursor-grabbing text-[var(--text-muted)] hover:text-[var(--text)]"
                            >
                              <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          <VerifiedTrustBadge state={app.candidateVerified} label={labels.verifiedLabel} />
                          <StatusIndicator status={app.status} />
                        </div>

                        {/* Accessible stage selector (mobile & keyboard alternative to drag) */}
                        <select
                          aria-label={`Move ${displayName} stage`}
                          value={app.status}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onUpdateStatus(app, e.target.value as ApplicationStatus)}
                          className="w-full px-2 py-1 text-[11px] font-medium rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                        >
                          <option value="applied">Stage: Applied</option>
                          <option value="shortlisted">Stage: Shortlisted</option>
                          <option value="interview">Stage: Interview</option>
                          <option value="hired">Stage: Hired</option>
                          <option value="rejected">Stage: Rejected</option>
                        </select>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartMessage(app);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-2)]"
                          >
                            <MessageSquare className="w-3 h-3" aria-hidden="true" />
                            {labels.messageBtn}
                          </button>
                          {canReview && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRateWorker(app);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-[var(--blue-fill)] text-[var(--on-blue)]"
                            >
                              <Star className="w-3 h-3" aria-hidden="true" />
                              {labels.rateWorkerBtn}
                            </button>
                          )}
                          {canReplace && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRequestReplacement(app);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-[var(--blue-tint)] text-[var(--blue-text)]"
                            >
                              <RefreshCw className="w-3 h-3" aria-hidden="true" />
                              {labels.freeReplacementBtn}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// 8. Illustrated Empty States & Theme-Matched Skeletons
// ============================================================================

export function EmployerSkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-hidden="true">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-3"
        >
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl theme-skeleton" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-24 rounded theme-skeleton" />
              <div className="h-4 w-40 rounded theme-skeleton" />
            </div>
          </div>
          <div className="h-3 w-3/4 rounded theme-skeleton" />
          <div className="h-10 w-full rounded-xl theme-skeleton" />
        </div>
      ))}
    </div>
  );
}

export function EmployerEmptyIllustration({
  title,
  description,
  ctaLabel,
  onCta,
}: {
  title: string;
  description: string;
  ctaLabel?: string;
  onCta?: () => void;
}) {
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 sm:p-10 text-center space-y-3">
      <svg
        viewBox="0 0 120 84"
        className="w-28 h-20 mx-auto"
        aria-hidden="true"
      >
        <rect x="14" y="14" width="92" height="56" rx="12" fill="var(--surface-2)" stroke="var(--border)" strokeWidth="2" />
        <circle cx="42" cy="40" r="12" fill="var(--blue-tint)" stroke="var(--blue-fill)" strokeWidth="2" />
        <path d="M36 40 L40 44 L48 36" fill="none" stroke="var(--green-fill)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="62" y="32" width="32" height="6" rx="3" fill="var(--border)" />
        <rect x="62" y="44" width="22" height="6" rx="3" fill="var(--blue-tint)" />
      </svg>
      <h3 className="font-display text-base font-bold text-[var(--text)]">{title}</h3>
      <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-md mx-auto">{description}</p>
      {ctaLabel && onCta && (
        <button
          type="button"
          onClick={onCta}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-bold rounded-xl bg-[var(--green-fill)] text-[var(--on-green)] hover:brightness-110"
        >
          <Briefcase className="w-3.5 h-3.5" aria-hidden="true" />
          {ctaLabel}
        </button>
      )}
    </div>
  );
}
