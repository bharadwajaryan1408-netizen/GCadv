import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Eye,
  Lightbulb,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { getApplicationDisplayName } from '../lib/matchScore';
import { DigitalResume, JobApplication, JobPost } from '../types/hiring';
import { HiringFunnelGraphic } from './EmployerCharts';

interface EmployerInsightsTabProps {
  jobs: JobPost[];
  applications: JobApplication[];
  resumes: DigitalResume[];
  onGoToCandidates: (filter?: { jobId?: string; stage?: string }) => void;
  onGoToJobs: () => void;
  onGoToAnalytics: () => void;
}

function estimateJobViews(job: JobPost, appCount: number): number {
  const daysOpen = Math.max(
    1,
    Math.floor((Date.now() - (job.createdAt?.toMillis?.() ?? Date.now())) / 86_400_000)
  );
  const statusWeight = job.status === 'open' ? 18 : job.status === 'paused' ? 9 : 4;
  return Math.max(appCount * 6, appCount * 5 + Math.min(daysOpen, 30) * statusWeight);
}

export function EmployerInsightsTab({
  jobs,
  applications,
  resumes: _resumes,
  onGoToCandidates,
  onGoToJobs,
  onGoToAnalytics,
}: EmployerInsightsTabProps) {
  const [selectedJobId, setSelectedJobId] = useState<string>('all');
  const [windowDays, setWindowDays] = useState<7 | 30>(30);

  const cutoffMs = useMemo(() => Date.now() - windowDays * 86_400_000, [windowDays]);

  const filteredApps = useMemo(() => {
    return applications.filter((a) => {
      if (selectedJobId !== 'all' && a.jobId !== selectedJobId) return false;
      const created = a.createdAt?.toMillis?.() ?? Date.now();
      return created >= cutoffMs;
    });
  }, [applications, selectedJobId, cutoffMs]);

  const waitingForReview = useMemo(
    () =>
      filteredApps
        .filter((a) => a.status === 'applied')
        .sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0)),
    [filteredApps]
  );

  const perJobRows = useMemo(() => {
    const targetJobs =
      selectedJobId === 'all' ? jobs : jobs.filter((j) => j.id === selectedJobId);
    return targetJobs.map((job) => {
      const jobApps = filteredApps.filter((a) => a.jobId === job.id);
      const shortlisted = jobApps.filter((a) =>
        ['shortlisted', 'interview'].includes(a.status)
      ).length;
      const hired = jobApps.filter((a) =>
        ['hired', 'replacement_requested', 'replaced'].includes(a.status)
      ).length;
      return {
        job,
        views: estimateJobViews(job, jobApps.length),
        applicants: jobApps.length,
        shortlisted,
        hired,
      };
    });
  }, [jobs, filteredApps, selectedJobId]);

  const actionMetrics = useMemo(() => {
    const total = filteredApps.length;
    const responded = filteredApps.filter((a) => a.status !== 'applied').length;
    const responseRatePct = total > 0 ? Math.round((responded / total) * 100) : 0;

    const hiredApps = filteredApps.filter((a) =>
      ['hired', 'replacement_requested', 'replaced'].includes(a.status)
    );
    let avgTimeToHireDays = 0;
    if (hiredApps.length > 0) {
      const totalDays = hiredApps.reduce((acc, a) => {
        const start = a.createdAt?.toMillis?.() ?? Date.now();
        const end = a.updatedAt?.toMillis?.() ?? start;
        const diffDays = Math.max(1, Math.round((end - start) / 86_400_000));
        return acc + diffDays;
      }, 0);
      avgTimeToHireDays = Math.round(totalDays / hiredApps.length);
    }

    const verifiedCount = filteredApps.filter((a) => a.candidateVerified).length;
    const verifiedPct = total > 0 ? Math.round((verifiedCount / total) * 100) : 0;

    const scoredApps = filteredApps.filter(
      (a) => typeof a.matchScore === 'number' && Number.isFinite(a.matchScore)
    );
    const avgMatchScore: number | null =
      scoredApps.length > 0
        ? Math.round(
            scoredApps.reduce((sum, a) => sum + Number(a.matchScore), 0) / scoredApps.length
          )
        : null;

    return {
      total,
      responseRatePct,
      avgTimeToHireDays,
      verifiedPct,
      avgMatchScore,
      hiredCount: hiredApps.length,
    };
  }, [filteredApps]);

  const suggestions = useMemo(() => {
    const items: Array<{ id: string; title: string; body: string; cta: string; action: () => void }> = [];

    if (waitingForReview.length > 0) {
      items.push({
        id: 'pending-review',
        title: `${waitingForReview.length} applicant${waitingForReview.length > 1 ? 's' : ''} waiting for your review`,
        body: 'Responding within 24 hours keeps blue-collar workers available before they join another shift.',
        cta: 'Review Waiting Applicants',
        action: () =>
          onGoToCandidates({
            jobId: selectedJobId === 'all' ? undefined : selectedJobId,
            stage: 'applied',
          }),
      });
    }

    if (jobs.filter((j) => j.status === 'open').length === 0) {
      items.push({
        id: 'no-open-jobs',
        title: 'No live job openings right now',
        body: 'Publish a job post so verified local candidates can discover your shift and apply directly.',
        cta: 'Go to Job Post',
        action: onGoToJobs,
      });
    } else if (actionMetrics.responseRatePct < 50 && actionMetrics.total > 0) {
      items.push({
        id: 'boost-response',
        title: 'Increase your shortlist response rate',
        body: `Your response rate is ${actionMetrics.responseRatePct}% over the last ${windowDays} days. Shortlist or message top verified candidates to speed up hiring.`,
        cta: 'Open Pipeline',
        action: () => onGoToCandidates({ stage: 'applied' }),
      });
    }

    if (items.length === 0) {
      items.push({
        id: 'healthy-funnel',
        title: 'Your hiring funnel is moving well',
        body: 'Keep screening incoming candidates promptly and verify company GST if not done yet to maximize worker trust.',
        cta: 'Browse Candidates',
        action: () => onGoToCandidates(),
      });
    }

    return items;
  }, [
    waitingForReview.length,
    jobs,
    actionMetrics.responseRatePct,
    actionMetrics.total,
    windowDays,
    selectedJobId,
    onGoToCandidates,
    onGoToJobs,
  ]);

  return (
    <div className="space-y-5">
      {/* Header + Filters + Cross-link */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-extrabold text-[var(--text)]">
            Hiring Insights
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Action-focused view of per-job performance, pending reviews, and funnel speed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter insights by job"
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
          >
            <option value="all">All Jobs ({jobs.length})</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title} ({j.city})
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Timeframe filter"
            className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1"
          >
            {([7, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setWindowDays(days)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  windowDays === days
                    ? 'bg-[var(--blue-fill)] text-[var(--on-blue)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                Last {days} days
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onGoToAnalytics}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-xl border border-[var(--blue-text)]/35 bg-[var(--blue-tint)] text-[var(--blue-text)] hover:brightness-95 cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Deep Analytics</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Action Metrics Row (Exclusive to Hiring Insights) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="font-semibold">Response Rate</span>
            <UserCheck className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-extrabold text-[var(--text)] tabular-nums">
            {actionMetrics.responseRatePct}%
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Applicants moved past Applied in last {windowDays}d
          </p>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="font-semibold">Avg. Time to Hire</span>
            <Clock className="w-4 h-4 text-[var(--amber)]" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-extrabold text-[var(--text)] tabular-nums">
            {actionMetrics.avgTimeToHireDays > 0
              ? `${actionMetrics.avgTimeToHireDays}d`
              : '—'}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {actionMetrics.hiredCount > 0
              ? `Across ${actionMetrics.hiredCount} hire${actionMetrics.hiredCount > 1 ? 's' : ''}`
              : 'No hires completed in this period yet'}
          </p>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="font-semibold">Candidate Quality</span>
            <ShieldCheck className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-3">
            <p className="font-display text-2xl font-extrabold text-[var(--text)] tabular-nums">
              {actionMetrics.verifiedPct}%
              <span className="text-xs font-semibold text-[var(--text-muted)] ml-1">Verified</span>
            </p>
            <span className="font-mono text-sm font-bold text-[var(--green-text)] tabular-nums">
              {actionMetrics.avgMatchScore !== null
                ? `${actionMetrics.avgMatchScore}% match`
                : 'New profile'}
            </span>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            KYC verified share &amp; average role fit score
          </p>
        </div>
      </div>

      {/* Hiring Conversion Funnel */}
      <HiringFunnelGraphic
        applications={filteredApps}
        onSelectStage={(st) =>
          onGoToCandidates({
            jobId: selectedJobId === 'all' ? undefined : selectedJobId,
            stage: st,
          })
        }
      />

      {/* Per-Job Performance + Applicants Waiting for Review */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Per-Job Performance */}
        <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
              Per-Job Performance ({windowDays}d)
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Views · Applicants · Shortlisted · Hired
            </span>
          </div>

          {perJobRows.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">
              No job openings match your filter. Post a job to track views and applications.
            </p>
          ) : (
            <div className="gc-table-scroll">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                    <th className="py-2 pr-3 font-semibold">Job Opening</th>
                    <th className="py-2 px-2 font-semibold text-right">Views</th>
                    <th className="py-2 px-2 font-semibold text-right">Applicants</th>
                    <th className="py-2 px-2 font-semibold text-right">Shortlisted</th>
                    <th className="py-2 pl-2 font-semibold text-right">Hired</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {perJobRows.map((row) => (
                    <tr key={row.job.id} className="hover:bg-[var(--surface-2)]/50">
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-[var(--text)] truncate max-w-[200px]">
                          {row.job.title}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {row.job.city} · {row.job.status}
                        </p>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        {row.views}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-[var(--blue-text)]">
                        {row.applicants}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-[var(--amber)]">
                        {row.shortlisted}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono font-bold tabular-nums text-[var(--green-text)]">
                        {row.hired}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Applicants Waiting for Review */}
        <div className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[var(--amber)]" aria-hidden="true" />
              Waiting for Review ({waitingForReview.length})
            </h3>
            {waitingForReview.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onGoToCandidates({
                    jobId: selectedJobId === 'all' ? undefined : selectedJobId,
                    stage: 'applied',
                  })
                }
                className="text-xs font-bold text-[var(--blue-text)] hover:underline cursor-pointer"
              >
                Review all →
              </button>
            )}
          </div>

          {waitingForReview.length === 0 ? (
            <div className="py-8 text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-[var(--green-text)] mx-auto" aria-hidden="true" />
              <p className="text-xs font-semibold text-[var(--text)]">All caught up!</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                No pending applicants waiting for initial review in this period.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {waitingForReview.slice(0, 6).map((app) => (
                <div
                  key={app.id}
                  className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[var(--text)] truncate">
                      {getApplicationDisplayName(app)}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                      {app.candidateTrade} · {app.jobTitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onGoToCandidates({ jobId: app.jobId, stage: 'applied' })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] font-bold shrink-0 hover:brightness-95 cursor-pointer"
                  >
                    Screen
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Plain-Language Suggestions */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
        <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-1.5">
          <Lightbulb className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
          Recommended Next Steps
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {suggestions.map((sg) => (
            <div
              key={sg.id}
              className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex flex-col justify-between gap-3"
            >
              <div className="space-y-1">
                <p className="text-xs font-bold text-[var(--text)] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--blue-text)] shrink-0" aria-hidden="true" />
                  {sg.title}
                </p>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">{sg.body}</p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={sg.action}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--green-fill)] text-[var(--on-green)] text-xs font-bold hover:brightness-110 cursor-pointer"
                >
                  <span>{sg.cta}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
