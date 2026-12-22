import React from 'react';
import {
  BadgeCheck,
  Clock,
  ShieldCheck,
  Star,
  AlertCircle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  MapPin,
  Briefcase,
  Award,
  Printer,
} from 'lucide-react';
import {
  ApplicationStatus,
  DigitalResume,
  ReplacementStatus,
  TrustReview,
  VerificationBadgeState,
  VerificationDecision,
} from '../types/hiring';

export function VerifiedTrustBadge({
  state,
  label = 'Verified',
}: {
  state: VerificationBadgeState | boolean;
  label?: string;
}) {
  const normalized: VerificationBadgeState =
    typeof state === 'boolean' ? (state ? 'verified' : 'unverified') : state;

  if (normalized === 'verified') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--green-text)] whitespace-nowrap shrink-0">
        <BadgeCheck className="w-4 h-4 text-[var(--green-text)] shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (normalized === 'pending') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--amber)] whitespace-nowrap shrink-0">
        <Clock className="w-4 h-4 text-[var(--amber)] shrink-0" />
        <span>Verification Pending</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] whitespace-nowrap shrink-0">
      <AlertCircle className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
      <span>Unverified</span>
    </span>
  );
}

export function ReplacementGuaranteeTag({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--blue-text)] sm:whitespace-nowrap shrink-0">
      <ShieldCheck className="w-4 h-4 text-[var(--blue-text)] shrink-0" />
      <span>{compact ? '30-Day Free Replacement' : '30-Day Free-of-Cost Replacement Covered'}</span>
    </span>
  );
}

export function StatusIndicator({
  status,
}: {
  status: ApplicationStatus | ReplacementStatus | VerificationDecision;
}) {
  const config: Record<string, { label: string; color: string; Icon: React.ComponentType<{ className?: string }> }> = {
    applied: { label: 'Applied', color: 'text-[var(--text-muted)]', Icon: Clock },
    shortlisted: { label: 'Shortlisted', color: 'text-[var(--blue-text)]', Icon: CheckCircle2 },
    interview: { label: 'Interview', color: 'text-[var(--amber)]', Icon: Briefcase },
    hired: { label: 'Hired', color: 'text-[var(--green-text)]', Icon: BadgeCheck },
    rejected: { label: 'Not Selected', color: 'text-[var(--danger)]', Icon: XCircle },
    replacement_requested: { label: 'Replacement Requested', color: 'text-[var(--amber)]', Icon: RefreshCw },
    replaced: { label: 'Replaced (Free)', color: 'text-[var(--green-text)]', Icon: ShieldCheck },
    open: { label: 'Open Claim', color: 'text-[var(--amber)]', Icon: AlertCircle },
    reviewing: { label: 'Under Review', color: 'text-[var(--blue-text)]', Icon: Clock },
    matched: { label: 'Candidate Matched', color: 'text-[var(--blue-text)]', Icon: CheckCircle2 },
    fulfilled: { label: 'Replacement Fulfilled', color: 'text-[var(--green-text)]', Icon: ShieldCheck },
    declined: { label: 'Declined', color: 'text-[var(--danger)]', Icon: XCircle },
    pending: { label: 'Pending Review', color: 'text-[var(--amber)]', Icon: Clock },
    approved: { label: 'Approved', color: 'text-[var(--green-text)]', Icon: BadgeCheck },
  };
  const item = config[status] ?? { label: status, color: 'text-[var(--text-muted)]', Icon: Clock };
  const Icon = item.Icon;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${item.color} whitespace-nowrap shrink-0`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{item.label}</span>
    </span>
  );
}

export function RatingSummaryInline({
  reviews,
  targetId,
}: {
  reviews: TrustReview[];
  targetId: string;
}) {
  const matching = reviews.filter((r) => r.targetId === targetId);
  if (matching.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums whitespace-nowrap">
        <Star className="w-3.5 h-3.5 text-[var(--text-muted)] opacity-60" />
        <span>No ratings yet</span>
      </span>
    );
  }
  const avg = matching.reduce((sum, item) => sum + item.rating, 0) / matching.length;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text)] tabular-nums whitespace-nowrap">
      <Star className="w-3.5 h-3.5 text-[var(--amber)] fill-[var(--amber)]" />
      <span>{avg.toFixed(1)}</span>
      <span className="text-[var(--text-muted)]">({matching.length})</span>
    </span>
  );
}

export function DigitalResumeCard({
  resume,
  reviews = [],
  onPrint,
  actions,
}: {
  resume: DigitalResume;
  reviews?: TrustReview[];
  onPrint?: () => void;
  actions?: React.ReactNode;
}) {
  const wageFormatted =
    resume.wagePeriod === 'hourly'
      ? `₹${resume.expectedWage.toLocaleString('en-IN')}/hr`
      : `₹${resume.expectedWage.toLocaleString('en-IN')}/mo`;

  const availabilityText =
    resume.availability === 'immediate'
      ? 'Immediate Joining'
      : resume.availability === '15_days'
        ? '15 Days Notice'
        : '30 Days Notice';

  return (
    <article className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
      <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 bg-[var(--surface-2)]">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
            <span className="font-mono font-medium text-[var(--text)] tabular-nums">{resume.resumeCode}</span>
            <span aria-hidden="true">·</span>
            <span>{resume.collarType === 'blue' ? 'Blue Collar Skilled Trade' : 'Grey Collar Technical & Ops'}</span>
            <span aria-hidden="true">·</span>
            <VerifiedTrustBadge state={resume.verifiedBadge} label="Verified Tradesperson" />
          </div>
          <h3 className="font-display text-xl font-bold text-[var(--text)] tracking-tight truncate">
            {resume.fullName || resume.maskedName || resume.resumeCode}
          </h3>
          <p className="text-sm font-medium text-[var(--text)]">{resume.headline}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)] pt-1">
            <span className="inline-flex items-center gap-1">
              <Briefcase className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              {resume.primaryTrade}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{resume.experienceYears} yrs experience</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              {resume.city}, {resume.state}
            </span>
            <span aria-hidden="true">·</span>
            <RatingSummaryInline reviews={reviews} targetId={resume.candidateId} />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onPrint && (
            <button
              type="button"
              onClick={onPrint}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg hover:bg-[var(--surface-2)] transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Resume
            </button>
          )}
          {actions}
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pb-5 border-b border-[var(--border)]">
          <div>
            <p className="text-xs text-[var(--text-muted)]">Expected Wage</p>
            <p className="text-sm font-semibold text-[var(--text)] font-mono tabular-nums mt-0.5">
              {wageFormatted}
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--text-muted)]">Shift Preference</p>
            <p className="text-sm font-semibold text-[var(--text)] capitalize mt-0.5">
              {resume.shiftPreference} Shift
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--text-muted)]">Availability</p>
            <p className="text-sm font-semibold text-[var(--text)] mt-0.5">{availabilityText}</p>
          </div>
          <div>
            <p className="text-xs text-[var(--text-muted)]">Education / Trade</p>
            <p className="text-sm font-semibold text-[var(--text)] mt-0.5 truncate">{resume.educationLevel}</p>
          </div>
        </div>

        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-[var(--text-muted)]">Work History & Field Experience</h4>
          <p className="text-sm text-[var(--text)] leading-relaxed whitespace-pre-line">
            {resume.workHistorySummary}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
          <div>
            <h4 className="text-xs font-semibold text-[var(--text-muted)] mb-2">Core Trade Skills</h4>
            <p className="text-sm text-[var(--text)] leading-relaxed">
              {resume.skills.length > 0 ? resume.skills.join(' · ') : 'No skills listed'}
            </p>
          </div>
          <div>
            <h4 className="text-xs font-semibold text-[var(--text-muted)] mb-2 inline-flex items-center gap-1">
              <Award className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Licenses & Certifications
            </h4>
            <p className="text-sm text-[var(--text)] leading-relaxed">
              {resume.certifications.length > 0
                ? resume.certifications.join(' · ')
                : 'Standard trade experience'}
            </p>
          </div>
          <div>
            <h4 className="text-xs font-semibold text-[var(--text-muted)] mb-2">Spoken Languages</h4>
            <p className="text-sm text-[var(--text)] leading-relaxed">
              {resume.languages.length > 0 ? resume.languages.join(' · ') : 'English / Regional'}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}
