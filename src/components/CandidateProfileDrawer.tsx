import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Globe,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Mic,
  Phone,
  ShieldCheck,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import {
  getApplicationDisplayName,
  getPublicCandidateName,
  REFUND_POLICY_LINE,
} from '../lib/matchScore';
import { sanitizeSafeHttpUrl } from '../lib/safeUrl';
import {
  ApplicationStatus,
  CandidateUnlock,
  DigitalResume,
  JobApplication,
  JobPost,
  TrustReview,
  UnlockCandidateResponse,
  UnlockQuoteResponse,
  UserPrivateInfo,
} from '../types/hiring';
import { MatchScoreRing } from './MatchScoreRing';
import { RatingSummaryInline, StatusIndicator, VerifiedTrustBadge } from './TrustBadges';
import { WorkerTradeAvatar } from './EmployerCharts';

interface CandidateProfileDrawerProps {
  open: boolean;
  onClose: () => void;
  workerId: string;
  applicationId?: string;
  resume?: DigitalResume | null;
  application?: JobApplication | null;
  job?: JobPost | null;
  reviews: TrustReview[];
  unlockRecord?: CandidateUnlock | null;
  isAdminUnrestricted?: boolean;
  onGoToBilling: () => void;
  onStatusChange?: (app: JobApplication, nextStatus: ApplicationStatus) => Promise<void> | void;
  onStartMessage?: (workerId: string, displayName: string, jobId?: string, jobTitle?: string) => void;
  onUnlocked?: (result: UnlockCandidateResponse) => void;
  onReportUnreachable?: (unlockRecord: CandidateUnlock) => void;
}

function isValidEmail(email: string | undefined): email is string {
  return Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));
}

function toWhatsappDigits(raw: string | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D+/g, '');
  if (digits.length < 10) return null;
  return digits.length === 10 ? `91${digits}` : digits;
}

function formatAppliedDate(ts: unknown): string {
  try {
    if (!ts) return 'Recent';
    const maybe = ts as { toDate?: () => Date; seconds?: number };
    const d =
      typeof maybe.toDate === 'function'
        ? maybe.toDate()
        : typeof maybe.seconds === 'number'
          ? new Date(maybe.seconds * 1000)
          : new Date(String(ts));
    if (Number.isNaN(d.getTime())) return 'Recent';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return 'Recent';
  }
}

export function CandidateProfileDrawer({
  open,
  onClose,
  workerId,
  applicationId,
  resume,
  application,
  job,
  reviews,
  unlockRecord,
  isAdminUnrestricted = false,
  onGoToBilling,
  onStatusChange,
  onStartMessage,
  onUnlocked,
  onReportUnreachable,
}: CandidateProfileDrawerProps) {
  const [quote, setQuote] = useState<UnlockQuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [justUnlockedAnim, setJustUnlockedAnim] = useState(false);
  const [unlockedPrivateInfo, setUnlockedPrivateInfo] = useState<
    UnlockCandidateResponse['privateInfo'] | UserPrivateInfo | null
  >(null);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState(false);

  const effectiveJobId = job?.id || application?.jobId;

  // Reset transient state when drawer switches target
  useEffect(() => {
    if (!open) return;
    setDrawerError(null);
    setConfirmOpen(false);
    setJustUnlockedAnim(false);
    setUnlockedPrivateInfo(null);
    setCopiedEmail(false);
  }, [open, workerId, applicationId]);

  // Escape key closes modal/drawer
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmOpen) setConfirmOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirmOpen, onClose]);

  // Fetch server-side unlock quote
  useEffect(() => {
    if (!open || !workerId) return;
    let cancelled = false;

    const loadQuote = async () => {
      setQuoteLoading(true);
      setDrawerError(null);
      try {
        const user = auth.currentUser;
        if (!user) {
          throw new Error('Authentication session required to view candidate profile.');
        }
        const token = await user.getIdToken();
        const res = await fetch('/api/employer/unlock-quote', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            workerId,
            applicationId: applicationId || undefined,
            jobId: effectiveJobId || undefined,
          }),
        });
        const data = (await res.json()) as UnlockQuoteResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data?.error || `Failed to load unlock quote (${res.status})`);
        }
        if (!cancelled) {
          setQuote(data);
        }
      } catch (err) {
        console.error('[CandidateProfileDrawer] Quote load failed:', err);
        if (!cancelled) {
          setDrawerError(
            err instanceof Error
              ? err.message
              : 'Could not load unlock status right now. Preview details remain visible below.'
          );
        }
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    };

    void loadQuote();
    return () => {
      cancelled = true;
    };
  }, [open, workerId, applicationId, effectiveJobId]);

  const isUnlocked = Boolean(
    isAdminUnrestricted ||
      unlockRecord ||
      quote?.alreadyUnlocked ||
      unlockedPrivateInfo
  );

  // If already unlocked (or admin unrestricted), load revealed PII safely
  useEffect(() => {
    if (!open || !workerId || !isUnlocked || unlockedPrivateInfo) return;
    if (!quote?.alreadyUnlocked && !unlockRecord && !isAdminUnrestricted) return;
    let cancelled = false;

    const loadUnlockedContact = async () => {
      try {
        if (isAdminUnrestricted) {
          const snap = await getDoc(doc(db, 'users', workerId, 'private', 'info'));
          if (!cancelled && snap.exists()) {
            setUnlockedPrivateInfo(snap.data() as UserPrivateInfo);
          }
          return;
        }
        const user = auth.currentUser;
        if (!user) return;
        const token = await user.getIdToken();
        const res = await fetch('/api/employer/unlock-candidate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            workerId,
            applicationId: applicationId || undefined,
          }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody?.error || `Failed to load unlocked contact (${res.status})`);
        }
        const data = (await res.json()) as UnlockCandidateResponse;
        if (!cancelled && data.privateInfo) {
          setUnlockedPrivateInfo(data.privateInfo);
        }
      } catch (err) {
        console.error('[CandidateProfileDrawer] Load unlocked contact failed:', err);
        if (!cancelled) {
          setDrawerError(err instanceof Error ? err.message : 'Could not load unlocked contact details.');
        }
      }
    };

    void loadUnlockedContact();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    workerId,
    applicationId,
    isUnlocked,
    unlockedPrivateInfo,
    quote?.alreadyUnlocked,
    unlockRecord,
    isAdminUnrestricted,
  ]);

  const maskedDisplayName = useMemo(() => {
    if (resume) return getPublicCandidateName(resume, undefined, false);
    if (application) return getApplicationDisplayName(application, undefined, false);
    return 'Ca•••••••';
  }, [resume, application]);

  const realFullName =
    unlockedPrivateInfo?.fullName ||
    (isUnlocked ? resume?.fullName : undefined) ||
    maskedDisplayName;

  const displayName = isUnlocked ? realFullName : maskedDisplayName;

  const resolvedPhone = unlockedPrivateInfo?.phone || '';
  const resolvedEmail = unlockedPrivateInfo?.email || '';
  const resolvedWhatsapp =
    (unlockedPrivateInfo && 'whatsapp' in unlockedPrivateInfo ? unlockedPrivateInfo.whatsapp : '') ||
    resolvedPhone;
  const resolvedStreetAddress = unlockedPrivateInfo?.streetAddress || '';
  const rawResumePdfUrl =
    unlockedPrivateInfo && 'resumePdfUrl' in unlockedPrivateInfo ? unlockedPrivateInfo.resumePdfUrl || '' : '';
  const resolvedResumePdfUrl = sanitizeSafeHttpUrl(rawResumePdfUrl);
  const resolvedResumePdfName =
    unlockedPrivateInfo && 'resumePdfName' in unlockedPrivateInfo
      ? unlockedPrivateInfo.resumePdfName || 'Resume.pdf'
      : 'Resume.pdf';

  const trade = resume?.primaryTrade || application?.candidateTrade || 'Skilled Worker';
  const collarType = resume?.collarType || 'blue';
  const expYears = resume?.experienceYears ?? 0;
  const area = resume?.area || '';
  const city = resume?.city || job?.city || '';
  const stateName = resume?.state || job?.state || '';
  const areaAndCity = [area, city].filter(Boolean).join(', ') || city || 'India';
  const matchScore = application?.matchScore ?? null;
  const verifiedState = resume?.verifiedBadge || (application?.candidateVerified ? 'verified' : 'unverified');
  const skills = resume?.skills?.length ? resume.skills : [];
  const languages = resume?.languages?.length ? resume.languages : [];

  const handleConfirmUnlock = async () => {
    setUnlocking(true);
    setDrawerError(null);
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Please sign in again to unlock this candidate.');
      const token = await user.getIdToken();
      const res = await fetch('/api/employer/unlock-candidate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          workerId,
          applicationId: applicationId || undefined,
        }),
      });
      const data = (await res.json()) as UnlockCandidateResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data?.error || `Unlock failed (${res.status})`);
      }

      setConfirmOpen(false);
      if (data.privateInfo) {
        setUnlockedPrivateInfo(data.privateInfo);
      }
      setQuote((prev) =>
        prev
          ? {
              ...prev,
              alreadyUnlocked: true,
              creditCost: 0,
              creditsRemaining: data.remainingCredits ?? prev.creditsRemaining,
            }
          : prev
      );
      setJustUnlockedAnim(true);
      window.setTimeout(() => setJustUnlockedAnim(false), 400);
      onUnlocked?.(data);
    } catch (err) {
      console.error('[CandidateProfileDrawer] Unlock failed:', err);
      setConfirmOpen(false);
      setDrawerError(err instanceof Error ? err.message : 'Unable to unlock candidate right now.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleCopyEmail = async () => {
    if (!isValidEmail(resolvedEmail)) return;
    try {
      await navigator.clipboard.writeText(resolvedEmail);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 1800);
    } catch (err) {
      console.error('[CandidateProfileDrawer] Clipboard copy failed:', err);
    }
  };

  const handleStatusSelect = async (next: ApplicationStatus) => {
    if (!application || !onStatusChange) return;
    setStatusUpdating(true);
    setDrawerError(null);
    try {
      await onStatusChange(application, next);
    } catch (err) {
      console.error('[CandidateProfileDrawer] Status update failed:', err);
      setDrawerError(err instanceof Error ? err.message : 'Could not update application status.');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleLockedActionClick = () => {
    if (quote?.canUnlock || isAdminUnrestricted) {
      setConfirmOpen(true);
    } else if (quote && !quote.hasPlanOrCredits) {
      onClose();
      onGoToBilling();
    } else if (quote?.blockReason) {
      setDrawerError(quote.blockReason);
    }
  };

  if (!open) return null;

  const isWalletCost = quote?.unitLabel === 'wallet_inr';
  const mailtoValid = isValidEmail(resolvedEmail);
  const waDigits = toWhatsappDigits(resolvedWhatsapp);
  const mapsQuery = [area, city].filter(Boolean).join(', ');
  const mapsHref = mapsQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`
    : null;
  const within48h = Boolean(
    unlockRecord &&
      unlockRecord.refundStatus !== 'refunded' &&
      (unlockRecord.refundEligibleUntil?.toMillis?.() ?? 0) > Date.now()
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="candidate-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-4xl bg-[var(--bg)] border-l border-[var(--border)] h-[100dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Top Sticky Header */}
        <header className="shrink-0 bg-[var(--surface)] border-b border-[var(--border)] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            <div className={isUnlocked ? '' : 'blur-[5px] pointer-events-none select-none'}>
              <WorkerTradeAvatar collarType={collarType} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="candidate-drawer-title"
                  className="font-display text-base sm:text-lg font-bold text-[var(--text)] truncate"
                >
                  {displayName}
                </h2>
                {isUnlocked ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded bg-[var(--green-tint)] text-[var(--green-text)] border border-[var(--green-text)]/30">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    Unlocked
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded bg-[var(--amber-tint)] text-[var(--amber)] border border-[var(--amber)]/35">
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    Preview
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] truncate">
                {trade} · {expYears} yrs exp · {areaAndCity}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close candidate profile"
            className="w-11 h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)] inline-flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Two-Column Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
          {drawerError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[var(--danger-tint)] border border-[var(--danger)]/40 text-xs text-[var(--danger)] font-medium"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{drawerError}</span>
            </div>
          )}

          {justUnlockedAnim && (
            <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-[var(--green-tint)] border border-[var(--green-text)]/40 text-xs text-[var(--green-text)] font-bold transition-opacity duration-300 motion-reduce:transition-none">
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Contact details and resume unlocked! You can now message, call, or email directly.</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT COLUMN: Public Preview + Locked/Revealed Contact Rows */}
            <div className="lg:col-span-7 space-y-4">
              {/* Public Overview Card */}
              <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <VerifiedTrustBadge state={verifiedState} label="Verified ID" />
                    {resume?.availability && (
                      <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-[var(--blue-tint)] text-[var(--blue-text)] capitalize">
                        {resume.availability.replace('_', ' ')}
                      </span>
                    )}
                    {resume?.shiftPreference && (
                      <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-[var(--surface-2)] text-[var(--text-muted)] capitalize">
                        {resume.shiftPreference} shift
                      </span>
                    )}
                  </div>
                  <RatingSummaryInline reviews={reviews} targetId={workerId} />
                </div>

                {resume?.headline && (
                  <p className="text-sm font-semibold text-[var(--text)] leading-snug">
                    {resume.headline}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
                  <div className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                    <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                      Experience
                    </span>
                    <strong className="font-mono text-sm text-[var(--text)] tabular-nums">
                      {expYears} yrs
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                    <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                      Expected Wage
                    </span>
                    <strong className="font-mono text-sm text-[var(--text)] tabular-nums">
                      {resume?.expectedWage
                        ? `₹${resume.expectedWage.toLocaleString('en-IN')}/${resume.wagePeriod === 'hourly' ? 'hr' : 'mo'}`
                        : 'Open'}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] col-span-2 sm:col-span-1">
                    <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                      Area & City
                    </span>
                    <strong className="text-xs font-semibold text-[var(--text)] truncate block">
                      {areaAndCity}{stateName ? `, ${stateName}` : ''}
                    </strong>
                  </div>
                </div>

                {skills.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Skills & Certifications
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      {skills.map((skill) => (
                        <span
                          key={skill}
                          className="px-2.5 py-1 text-xs font-medium rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)]"
                        >
                          {skill}
                        </span>
                      ))}
                      {resume?.certifications?.map((cert) => (
                        <span
                          key={cert}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-[var(--green-tint)] text-[var(--green-text)]"
                        >
                          <Award className="w-3 h-3" aria-hidden="true" />
                          {cert}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {languages.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Languages:</span>
                    <span className="font-medium text-[var(--text)]">{languages.join(', ')}</span>
                  </div>
                )}

                {resume?.voiceIntroSummary && (
                  <div className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--blue-text)]">
                      <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                      Voice Intro Summary
                    </div>
                    <p className="text-xs text-[var(--text)] leading-relaxed">
                      {resume.voiceIntroSummary}
                    </p>
                  </div>
                )}

                {(application?.coverNote ||
                  (application?.screeningAnswers && application.screeningAnswers.length > 0)) && (
                  <div className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Screening Answers & Applicant Note
                    </h4>
                    {application.coverNote && (
                      <p className="text-xs text-[var(--text)] leading-relaxed">
                        {application.coverNote}
                      </p>
                    )}
                    {application.screeningAnswers?.map((ans, idx) => (
                      <div key={idx} className="text-xs border-t border-[var(--border)] pt-1.5">
                        <p className="text-[var(--text)]">{ans}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Application Date & Status Controls */}
                {application && (
                  <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Applied: {formatAppliedDate(application.createdAt)}</span>
                      <StatusIndicator status={application.status} />
                    </div>
                    {onStatusChange && (
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                        <span>Action:</span>
                        <select
                          aria-label="Update application status"
                          disabled={statusUpdating}
                          value={application.status}
                          onChange={(e) => void handleStatusSelect(e.target.value as ApplicationStatus)}
                          className="px-3 py-2 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
                        >
                          {!['shortlisted', 'interview', 'rejected'].includes(application.status) && (
                            <option value={application.status}>
                              {application.status.replace('_', ' ')}
                            </option>
                          )}
                          <option value="shortlisted">Shortlist</option>
                          <option value="interview">Interview</option>
                          <option value="rejected">Reject</option>
                        </select>
                      </label>
                    )}
                  </div>
                )}
              </section>

              {/* Contact Details & Resume PDF Card (Locked rows -> Unlocked values) */}
              <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-2">
                    {isUnlocked ? (
                      <Unlock className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
                    ) : (
                      <Lock className="w-4 h-4 text-[var(--amber)]" aria-hidden="true" />
                    )}
                    Contact Details & Resume PDF
                  </h3>
                  {isUnlocked && unlockRecord && within48h && onReportUnreachable && (
                    <button
                      type="button"
                      onClick={() => onReportUnreachable(unlockRecord)}
                      className="text-[11px] font-semibold text-[var(--amber)] hover:underline"
                    >
                      Report unreachable (48h refund)
                    </button>
                  )}
                </div>

                <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl bg-[var(--bg)]">
                  {[
                    { label: 'Full name', value: isUnlocked ? realFullName : null },
                    { label: 'Phone', value: isUnlocked ? resolvedPhone || 'Not provided' : null },
                    { label: 'Email', value: isUnlocked ? resolvedEmail || 'Not provided' : null },
                    { label: 'WhatsApp', value: isUnlocked ? resolvedWhatsapp || 'Not provided' : null },
                    {
                      label: 'Exact address',
                      value: isUnlocked ? resolvedStreetAddress || areaAndCity : null,
                    },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="font-medium text-[var(--text-muted)] shrink-0">
                        {row.label}
                      </span>
                      {row.value ? (
                        <span className="font-semibold text-[var(--text)] text-right break-all">
                          {row.value}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                          <Lock className="w-3.5 h-3.5 text-[var(--amber)]" aria-hidden="true" />
                          <span
                            className="blur-[5px] select-none pointer-events-none"
                            aria-hidden="true"
                          >
                            Hidden contact
                          </span>
                        </span>
                      )}
                    </div>
                  ))}

                  {/* Resume PDF Row */}
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-[var(--text-muted)] shrink-0">
                      Resume PDF
                    </span>
                    {isUnlocked ? (
                      resolvedResumePdfUrl ? (
                        <a
                          href={resolvedResumePdfUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-semibold text-[var(--blue-text)] hover:underline"
                        >
                          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                          {resolvedResumePdfName}
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="text-[var(--text-muted)] font-medium">
                          Digital CV only (no PDF uploaded)
                        </span>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                        <Lock className="w-3.5 h-3.5 text-[var(--amber)]" aria-hidden="true" />
                        <span>Locked · PDF included on unlock</span>
                      </span>
                    )}
                  </div>
                </div>
              </section>
            </div>

            {/* RIGHT COLUMN: Overall Match Score Ring + Job Description Card */}
            <aside className="lg:col-span-5 space-y-4">
              {/* Overall Match Score Card (NO factor breakdown) */}
              <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-[var(--text)]">
                      Overall Job Match
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      How well this candidate fits this job.
                    </p>
                  </div>
                  <MatchScoreRing score={matchScore} size="lg" showBandLabel />
                </div>
              </section>

              {/* Job Description Card */}
              <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-[var(--blue-text)] shrink-0" aria-hidden="true" />
                  <h3 className="font-display text-sm font-bold text-[var(--text)]">
                    {job ? 'Job Description' : 'Role Snapshot'}
                  </h3>
                </div>

                {job ? (
                  <div className="space-y-3 text-xs">
                    <div>
                      <h4 className="font-display text-sm font-bold text-[var(--text)]">
                        {job.title}
                      </h4>
                      <p className="text-[var(--text-muted)]">{job.tradeCategory}</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                        <span className="text-[10px] uppercase text-[var(--text-muted)] block">
                          Salary
                        </span>
                        <strong className="font-mono text-[var(--text)] tabular-nums">
                          ₹{job.wageAmount.toLocaleString('en-IN')}/
                          {job.wagePeriod === 'hourly' ? 'hr' : 'mo'}
                        </strong>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                        <span className="text-[10px] uppercase text-[var(--text-muted)] block">
                          Openings
                        </span>
                        <strong className="font-mono text-[var(--text)] tabular-nums">
                          {job.openingsCount} {job.openingsCount === 1 ? 'opening' : 'openings'}
                        </strong>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                        <span className="text-[10px] uppercase text-[var(--text-muted)] block">
                          Location
                        </span>
                        <strong className="text-[var(--text)]">
                          {job.city}, {job.state}
                        </strong>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                        <span className="text-[10px] uppercase text-[var(--text-muted)] block">
                          Shift
                        </span>
                        <strong className="text-[var(--text)] capitalize">{job.shiftType}</strong>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Requirements
                      </span>
                      <p className="text-[var(--text)] leading-relaxed">{job.description}</p>
                    </div>

                    {job.benefits && job.benefits.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          Benefits
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {job.benefits.map((perk) => (
                            <span
                              key={perk}
                              className="px-2 py-0.5 rounded bg-[var(--green-tint)] text-[var(--green-text)] text-[11px] font-semibold"
                            >
                              {perk}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    Opened from your candidate directory for <strong>{trade}</strong> roles in{' '}
                    <strong>{areaAndCity}</strong>. Unlock contact details below to message or call
                    directly.
                  </p>
                )}
              </section>
            </aside>
          </div>
        </div>

        {/* Sticky Bottom Unlock & Contact Actions Panel */}
        <footer className="shrink-0 bg-[var(--surface)] border-t border-[var(--border)] px-3.5 sm:px-6 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] space-y-2.5 sm:space-y-3">
          {/* Contact Action Buttons (Revealed when unlocked, Greyed out + Lock when locked) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {/* Email */}
            {isUnlocked ? (
              <div className="flex items-stretch gap-1">
                {mailtoValid ? (
                  <a
                    href={`mailto:${resolvedEmail}`}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--blue-text)] hover:bg-[var(--blue-tint)]"
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Email
                  </a>
                ) : (
                  <span className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-medium rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)]">
                    <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    No email
                  </span>
                )}
                {mailtoValid && (
                  <button
                    type="button"
                    onClick={() => void handleCopyEmail()}
                    title="Copy email address"
                    aria-label="Copy email address"
                    className="px-2.5 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)] inline-flex items-center justify-center"
                  >
                    {copiedEmail ? (
                      <Check className="w-3.5 h-3.5 text-[var(--green-text)]" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleLockedActionClick}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] opacity-60 hover:opacity-90"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Email
              </button>
            )}

            {/* Phone */}
            {isUnlocked ? (
              resolvedPhone ? (
                <a
                  href={`tel:${resolvedPhone}`}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--blue-text)] hover:bg-[var(--blue-tint)]"
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Call Phone
                </a>
              ) : (
                <span className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-medium rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)]">
                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                  No phone
                </span>
              )
            ) : (
              <button
                type="button"
                onClick={handleLockedActionClick}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] opacity-60 hover:opacity-90"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Phone
              </button>
            )}

            {/* WhatsApp */}
            {isUnlocked ? (
              waDigits ? (
                <a
                  href={`https://wa.me/${waDigits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--green-text)]/35 bg-[var(--green-tint)] text-[var(--green-text)] hover:brightness-95"
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  WhatsApp
                </a>
              ) : (
                <span className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-medium rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)]">
                  <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  No WhatsApp
                </span>
              )
            ) : (
              <button
                type="button"
                onClick={handleLockedActionClick}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] opacity-60 hover:opacity-90"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                WhatsApp
              </button>
            )}

            {/* Location — ALWAYS area & city only, never exact street address */}
            {isUnlocked ? (
              mapsHref ? (
                <a
                  href={mapsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)]"
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0 text-[var(--blue-text)]" aria-hidden="true" />
                  Area Map
                </a>
              ) : (
                <span className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-medium rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)]">
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  Area Map
                </span>
              )
            ) : (
              <button
                type="button"
                onClick={handleLockedActionClick}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] opacity-60 hover:opacity-90"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Location
              </button>
            )}
          </div>

          {/* Unlock CTA Bar */}
          {isUnlocked ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--green-text)]">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Unlocked, no extra credit needed.</span>
              </div>
              {onStartMessage && (
                <button
                  type="button"
                  onClick={() => onStartMessage(workerId, realFullName, job?.id, job?.title)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-bold rounded-xl bg-[var(--blue-fill)] text-[var(--on-blue)] hover:brightness-110"
                >
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  Message Candidate
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <ul className="text-[11px] text-[var(--text-muted)] space-y-0.5 leading-snug">
                <li>• Reveals full name, phone, email, WhatsApp, exact address, and resume PDF.</li>
                <li>
                  • Credits left:{' '}
                  <strong className="font-mono text-[var(--text)] tabular-nums">
                    {quoteLoading
                      ? 'Checking…'
                      : isWalletCost
                        ? `₹${quote?.creditsRemaining ?? 0} wallet`
                        : `${quote?.creditsRemaining ?? 0} credits`}
                  </strong>
                </li>
                <li>• {quote?.refundPolicyText || REFUND_POLICY_LINE}</li>
              </ul>

              {quote && !quote.hasPlanOrCredits && !isAdminUnrestricted ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoToBilling();
                  }}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] text-sm font-bold rounded-xl bg-[var(--blue-fill)] text-[var(--on-blue)] hover:brightness-110 shrink-0"
                >
                  <CreditCard className="w-4 h-4" aria-hidden="true" />
                  Choose a plan
                </button>
              ) : (
                <button
                  type="button"
                  disabled={quoteLoading || unlocking || Boolean(quote && !quote.canUnlock && !isAdminUnrestricted)}
                  onClick={() => setConfirmOpen(true)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] text-sm font-bold rounded-xl bg-[var(--green-fill)] text-[var(--on-green)] hover:brightness-110 disabled:opacity-60 shrink-0"
                >
                  <Unlock className="w-4 h-4" aria-hidden="true" />
                  {isAdminUnrestricted
                    ? 'Unlock contact & resume (Admin)'
                    : isWalletCost
                      ? `Unlock contact & resume · ₹${quote?.creditCost ?? 0}`
                      : `Unlock contact & resume · ${quote?.creditCost ?? 1} credit`}
                </button>
              )}
            </div>
          )}
        </footer>

        {/* Confirm Credit Spend Dialog */}
        {confirmOpen && !isUnlocked && (
          <div
            className="absolute inset-0 z-10 flex items-center justify-center bg-black/45 p-4"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="unlock-confirm-title"
          >
            <div className="w-full max-w-sm bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 shadow-xl space-y-4">
              <div className="space-y-1">
                <h3 id="unlock-confirm-title" className="font-display text-base font-bold text-[var(--text)]">
                  {isAdminUnrestricted
                    ? 'Reveal candidate contact details?'
                    : isWalletCost
                      ? `Use ₹${quote?.creditCost ?? 0}? You'll have ₹${quote?.remainingAfterUnlock ?? 0} left.`
                      : `Use ${quote?.creditCost ?? 1} credit? You'll have ${quote?.remainingAfterUnlock ?? 0} left.`}
                </h3>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Unlocking reveals full name, phone, email, WhatsApp, exact address, and resume PDF for{' '}
                  <strong>{maskedDisplayName}</strong>. {quote?.refundPolicyText || REFUND_POLICY_LINE}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={unlocking}
                  onClick={() => setConfirmOpen(false)}
                  className="px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={unlocking}
                  onClick={() => void handleConfirmUnlock()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-bold rounded-xl bg-[var(--green-fill)] text-[var(--on-green)] hover:brightness-110 disabled:opacity-60"
                >
                  <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                  {unlocking ? 'Unlocking…' : 'Confirm Unlock'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
