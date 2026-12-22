import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Coins,
  Download,
  FileSpreadsheet,
  IndianRupee,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { isEntitlementActive } from '../lib/billingService';
import {
  CreditLedgerEntry,
  DigitalResume,
  EmployerEntitlement,
  EmployerProfile,
  JobApplication,
  JobPost,
  PaymentRecord,
  ReplacementClaim,
} from '../types/hiring';

interface EmployerAnalyticsTabProps {
  employerId: string;
  employer: EmployerProfile;
  jobs: JobPost[];
  applications: JobApplication[];
  resumes: DigitalResume[];
  entitlement: EmployerEntitlement | null;
  creditLedger: CreditLedgerEntry[];
  payments: PaymentRecord[];
  replacements: ReplacementClaim[];
  onGoToInsights: () => void;
  onGoToBilling: () => void;
}

const TRADE_COLORS = ['#1D4ED8', '#15803D', '#0EA5E9', '#B45309', '#6366F1'];

function downloadTextBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function EmployerAnalyticsTab({
  employerId,
  employer,
  jobs,
  applications,
  resumes,
  entitlement,
  creditLedger,
  payments,
  replacements,
  onGoToInsights,
  onGoToBilling,
}: EmployerAnalyticsTabProps) {
  const scheduleStorageKey = `goconnect_scheduled_report_${employerId}`;
  const [reportCadence, setReportCadence] = useState<'off' | 'weekly' | 'monthly'>('off');
  const [reportEmail, setReportEmail] = useState('');
  const [scheduleSavedMsg, setScheduleSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(scheduleStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          cadence?: 'off' | 'weekly' | 'monthly';
          email?: string;
        };
        if (parsed.cadence) setReportCadence(parsed.cadence);
        if (parsed.email) setReportEmail(parsed.email);
      }
    } catch {
      // ignore localStorage read issues
    }
  }, [scheduleStorageKey]);

  const handleSaveSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      window.localStorage.setItem(
        scheduleStorageKey,
        JSON.stringify({ cadence: reportCadence, email: reportEmail.trim() })
      );
      setScheduleSavedMsg(
        reportCadence === 'off'
          ? 'Scheduled reports paused.'
          : `${reportCadence === 'weekly' ? 'Weekly' : 'Monthly'} digest saved for ${reportEmail.trim() || 'your account email'}.`
      );
    } catch {
      setScheduleSavedMsg('Could not save schedule preferences.');
    }
  };

  // 1. Weekly Trends Over Time (last 4 weeks)
  const weeklyTrends = useMemo(() => {
    const now = Date.now();
    const weekMs = 7 * 86_400_000;
    const buckets = [
      { label: '3w ago', apps: 0, hires: 0 },
      { label: '2w ago', apps: 0, hires: 0 },
      { label: 'Last wk', apps: 0, hires: 0 },
      { label: 'This wk', apps: 0, hires: 0 },
    ];
    applications.forEach((a) => {
      const ts = a.createdAt?.toMillis?.() ?? now;
      const ageWeeks = Math.floor((now - ts) / weekMs);
      const idx = 3 - Math.min(3, Math.max(0, ageWeeks));
      buckets[idx].apps += 1;
      if (['hired', 'replacement_requested', 'replaced'].includes(a.status)) {
        buckets[idx].hires += 1;
      }
    });
    return buckets;
  }, [applications]);

  // 2. Period Comparison (last 30d vs previous 30d)
  const periodComparison = useMemo(() => {
    const now = Date.now();
    const d30 = 30 * 86_400_000;
    const d60 = 60 * 86_400_000;

    const currentApps = applications.filter((a) => (a.createdAt?.toMillis?.() ?? now) >= now - d30).length;
    const prevApps = applications.filter((a) => {
      const t = a.createdAt?.toMillis?.() ?? now;
      return t < now - d30 && t >= now - d60;
    }).length;

    const currentSpend = payments
      .filter((p) => p.status === 'paid' && (p.createdAt?.toMillis?.() ?? now) >= now - d30)
      .reduce((s, p) => s + p.amountInr, 0);
    const prevSpend = payments
      .filter((p) => {
        const t = p.createdAt?.toMillis?.() ?? now;
        return p.status === 'paid' && t < now - d30 && t >= now - d60;
      })
      .reduce((s, p) => s + p.amountInr, 0);

    const calcDelta = (curr: number, prev: number) => {
      if (prev === 0) return curr > 0 ? 100 : 0;
      return Math.round(((curr - prev) / prev) * 100);
    };

    return {
      currentApps,
      prevApps,
      appsDelta: calcDelta(currentApps, prevApps),
      currentSpend,
      prevSpend,
      spendDelta: calcDelta(currentSpend, prevSpend),
    };
  }, [applications, payments]);

  // 3. Applicants by Trade (Donut) & By City (Bars)
  const byTrade = useMemo(() => {
    const counts = new Map<string, number>();
    const source =
      applications.length > 0
        ? applications.map((a) => a.candidateTrade)
        : resumes.map((r) => r.primaryTrade);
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

  // 4. Salary vs Market Benchmark
  const salaryBenchmark = useMemo(() => {
    const monthlyPool = resumes.filter((r) => r.wagePeriod === 'monthly' && r.expectedWage > 0);
    const marketAvg =
      monthlyPool.length > 0
        ? Math.round(monthlyPool.reduce((s, r) => s + r.expectedWage, 0) / monthlyPool.length)
        : 18500;

    const monthlyJobs = jobs.filter((j) => j.wagePeriod === 'monthly' && j.wageAmount > 0);
    const yourAvg =
      monthlyJobs.length > 0
        ? Math.round(monthlyJobs.reduce((s, j) => s + j.wageAmount, 0) / monthlyJobs.length)
        : marketAvg;

    const diffPct = Math.round(((yourAvg - marketAvg) / Math.max(1, marketAvg)) * 100);
    return { yourAvg, marketAvg, diffPct };
  }, [jobs, resumes]);

  // 5. Credits Used, Cost per Hire, Cost per Unlock, Plan Usage
  const financeMetrics = useMemo(() => {
    const totalPaidSpend = payments
      .filter((p) => p.status === 'paid')
      .reduce((s, p) => s + (p.amountInr - (p.refundedAmountInr || 0)), 0);

    const debitEntries = creditLedger.filter(
      (c) => c.entryType === 'unlock_debit' || c.entryType === 'admin_debit'
    );
    const creditsUsedInr = debitEntries.reduce((s, c) => s + Math.abs(c.amountInr), 0);
    const refundCreditsInr = creditLedger
      .filter((c) => c.entryType === 'auto_refund')
      .reduce((s, c) => s + Math.abs(c.amountInr), 0);

    const hiresCount = applications.filter((a) =>
      ['hired', 'replacement_requested', 'replaced'].includes(a.status)
    ).length;

    const unlockCount = Math.max(
      debitEntries.length,
      Math.max(0, (entitlement?.cvUnlocksTotal ?? 0) - (entitlement?.cvUnlocksRemaining ?? 0))
    );

    const costPerHire = hiresCount > 0 ? Math.round(totalPaidSpend / hiresCount) : 0;
    const costPerUnlock =
      unlockCount > 0
        ? Math.round((creditsUsedInr || totalPaidSpend) / unlockCount)
        : 0;

    const planActive = isEntitlementActive(entitlement);
    const unlocksTotal = Math.max(1, entitlement?.cvUnlocksTotal ?? 0);
    const unlocksUsed = Math.max(0, unlocksTotal - (entitlement?.cvUnlocksRemaining ?? 0));
    const jobPostsTotal = Math.max(1, entitlement?.jobPostsTotal ?? 0);
    const jobPostsUsed = Math.max(0, jobPostsTotal - (entitlement?.jobPostsRemaining ?? 0));

    return {
      totalPaidSpend,
      creditsUsedInr,
      refundCreditsInr,
      costPerHire,
      costPerUnlock,
      planActive,
      unlocksUsed,
      unlocksTotal,
      jobPostsUsed,
      jobPostsTotal,
    };
  }, [payments, creditLedger, applications, entitlement]);

  // 6. Assurance & Replacement Stats
  const assuranceStats = useMemo(() => {
    const fulfilled = replacements.filter((r) =>
      ['matched', 'fulfilled'].includes(r.status)
    ).length;
    const pending = replacements.filter((r) => ['open', 'reviewing'].includes(r.status)).length;
    const coveredJobs = jobs.filter((j) => j.replacementCovered).length;
    return {
      enrolled: Boolean(employer.replacementGuaranteeEnrolled || entitlement?.assuranceActive),
      totalClaims: replacements.length,
      fulfilled,
      pending,
      coveredJobs,
    };
  }, [replacements, jobs, employer.replacementGuaranteeEnrolled, entitlement?.assuranceActive]);

  const handleExportCsv = () => {
    const rows = [
      ['Metric', 'Value'],
      ['Company', employer.companyName || 'GoConnect Employer'],
      ['Total Jobs', String(jobs.length)],
      ['Total Applications (30d)', String(periodComparison.currentApps)],
      ['Total Spend (INR)', String(financeMetrics.totalPaidSpend)],
      ['Credits Used (INR)', String(financeMetrics.creditsUsedInr)],
      ['Cost Per Hire (INR)', String(financeMetrics.costPerHire)],
      ['Cost Per Unlock (INR)', String(financeMetrics.costPerUnlock)],
      ['Your Avg Monthly Salary (INR)', String(salaryBenchmark.yourAvg)],
      ['Market Avg Monthly Salary (INR)', String(salaryBenchmark.marketAvg)],
      ['Replacement Claims', String(assuranceStats.totalClaims)],
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadTextBlob(csv, `goconnect-analytics-${employerId.slice(0, 6)}.csv`, 'text/csv;charset=utf-8;');
  };

  const handleExportExcel = () => {
    const htmlTable = `<table><tr><th>Job Title</th><th>City</th><th>Monthly/Wage</th><th>Applicants</th><th>Status</th></tr>${jobs
      .map(
        (j) =>
          `<tr><td>${j.title}</td><td>${j.city}</td><td>${j.wageAmount}/${j.wagePeriod}</td><td>${j.applicantCount}</td><td>${j.status}</td></tr>`
      )
      .join('')}</table>`;
    downloadTextBlob(
      htmlTable,
      `goconnect-analytics-${employerId.slice(0, 6)}.xls`,
      'application/vnd.ms-excel'
    );
  };

  const totalTrade = Math.max(1, byTrade.reduce((s, x) => s + x.count, 0));
  const maxCityCount = Math.max(1, ...byCity.map((x) => x.count));
  const maxTrend = Math.max(1, ...weeklyTrends.map((w) => w.apps));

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

  return (
    <div className="space-y-5">
      {/* Header + Cross-link + Export Controls */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-extrabold text-[var(--text)]">
            Analytics &amp; Spend Intelligence
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Trends over time, trade &amp; city pool breakdown, wage benchmarks, ROI, and exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onGoToInsights}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Hiring Insights</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[var(--blue-text)]" aria-hidden="true" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-xl bg-[var(--green-fill)] text-[var(--on-green)] hover:brightness-110 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export Excel</span>
          </button>
        </div>
      </div>

      {/* Period Comparison + Spend & ROI KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-1.5">
          <span className="text-xs font-semibold text-[var(--text-muted)]">30d Period Comparison</span>
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-display text-2xl font-extrabold text-[var(--text)] tabular-nums">
              {periodComparison.currentApps}
            </p>
            <span
              className={`inline-flex items-center gap-0.5 text-xs font-bold tabular-nums ${
                periodComparison.appsDelta >= 0 ? 'text-[var(--green-text)]' : 'text-[var(--danger)]'
              }`}
            >
              {periodComparison.appsDelta >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {periodComparison.appsDelta >= 0 ? '+' : ''}
              {periodComparison.appsDelta}% vs prior 30d
            </span>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Prior period: {periodComparison.prevApps} applications
          </p>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="font-semibold">Credits Used</span>
            <Coins className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-extrabold text-[var(--text)] tabular-nums">
            ₹{financeMetrics.creditsUsedInr.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            48h auto-refunds: ₹{financeMetrics.refundCreditsInr.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="font-semibold">Cost per Hire / Unlock</span>
            <IndianRupee className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
          </div>
          <p className="font-display text-xl font-extrabold text-[var(--text)] tabular-nums">
            {financeMetrics.costPerHire > 0
              ? `₹${financeMetrics.costPerHire.toLocaleString('en-IN')}`
              : '—'}{' '}
            <span className="text-xs font-semibold text-[var(--text-muted)]">/ hire</span>
          </p>
          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Cost per unlock:{' '}
            {financeMetrics.costPerUnlock > 0
              ? `₹${financeMetrics.costPerUnlock.toLocaleString('en-IN')}`
              : '—'}
          </p>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="font-semibold">Salary vs Market Benchmark</span>
            <CheckCircle2 className="w-4 h-4 text-[var(--amber)]" aria-hidden="true" />
          </div>
          <p className="font-display text-xl font-extrabold text-[var(--text)] tabular-nums">
            ₹{salaryBenchmark.yourAvg.toLocaleString('en-IN')}
            <span className="text-xs font-semibold text-[var(--text-muted)]">/mo</span>
          </p>
          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Market avg ₹{salaryBenchmark.marketAvg.toLocaleString('en-IN')} (
            {salaryBenchmark.diffPct >= 0 ? `+${salaryBenchmark.diffPct}%` : `${salaryBenchmark.diffPct}%`})
          </p>
        </div>
      </div>

      {/* Trends Over Time + Plan Usage & Assurance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Trends Over Time */}
        <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">
              Hiring Trends Over Time (Last 4 Weeks)
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--blue-fill)]" />
                Applications
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--green-fill)]" />
                Hires
              </span>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 sm:gap-3 items-end h-40 pt-4">
            {weeklyTrends.map((wk) => (
              <div key={wk.label} className="flex flex-col items-center gap-2 h-full justify-end min-w-0">
                <div className="flex items-end gap-1 sm:gap-1.5 h-28 w-full justify-center">
                  <div
                    className="w-3.5 sm:w-5 rounded-t-md bg-[var(--blue-fill)] transition-[height] duration-300"
                    style={{
                      height: `${Math.max(wk.apps > 0 ? 16 : 6, (wk.apps / maxTrend) * 100)}%`,
                    }}
                    title={`${wk.apps} applications`}
                  />
                  <div
                    className="w-3.5 sm:w-5 rounded-t-md bg-[var(--green-fill)] transition-[height] duration-300"
                    style={{
                      height: `${Math.max(wk.hires > 0 ? 16 : 4, (wk.hires / maxTrend) * 100)}%`,
                    }}
                    title={`${wk.hires} hires`}
                  />
                </div>
                <div className="text-center">
                  <p className="font-mono text-[11px] font-bold text-[var(--text)] tabular-nums">
                    {wk.apps} / {wk.hires}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">{wk.label}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Plan Usage & Assurance / Replacement Stats */}
        <div className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">
              Plan Usage &amp; Assurance Cover
            </h3>
            <button
              type="button"
              onClick={onGoToBilling}
              className="text-xs font-bold text-[var(--blue-text)] hover:underline cursor-pointer"
            >
              Manage Billing →
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--text)]">
                  {entitlement?.activePlanName || 'Starter Free Tier'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                    financeMetrics.planActive
                      ? 'bg-[var(--green-tint)] text-[var(--green-text)]'
                      : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                  }`}
                >
                  {financeMetrics.planActive ? 'Active' : 'Free Tier'}
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span>Job Posts Used</span>
                  <span>
                    {financeMetrics.jobPostsUsed} / {entitlement?.jobPostsTotal ?? 0}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--blue-fill)]"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (financeMetrics.jobPostsUsed / Math.max(1, financeMetrics.jobPostsTotal)) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span>CV Unlocks Used</span>
                  <span>
                    {financeMetrics.unlocksUsed} / {entitlement?.cvUnlocksTotal ?? 0}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--green-fill)]"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (financeMetrics.unlocksUsed / Math.max(1, financeMetrics.unlocksTotal)) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--text)] inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
                  30-Day Assurance &amp; Replacements
                </span>
                <span className="font-mono text-[11px] font-bold text-[var(--blue-text)] tabular-nums">
                  {assuranceStats.coveredJobs} covered shifts
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                <div className="p-1.5 rounded-lg bg-[var(--surface)]">
                  <p className="font-mono text-sm font-extrabold text-[var(--text)] tabular-nums">
                    {assuranceStats.totalClaims}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">Claims</p>
                </div>
                <div className="p-1.5 rounded-lg bg-[var(--surface)]">
                  <p className="font-mono text-sm font-extrabold text-[var(--green-text)] tabular-nums">
                    {assuranceStats.fulfilled}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">Fulfilled</p>
                </div>
                <div className="p-1.5 rounded-lg bg-[var(--surface)]">
                  <p className="font-mono text-sm font-extrabold text-[var(--amber)] tabular-nums">
                    {assuranceStats.pending}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">Active</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Applicants by Trade Donut + Workforce Pool by City */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Applicants by Trade
          </h4>
          {byTrade.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6 text-center">
              No trade breakdown data available yet.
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
                      strokeWidth="13"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                    />
                  ))}
                </svg>
                <span className="absolute font-mono text-xs font-bold text-[var(--text)] tabular-nums">
                  {totalTrade}
                </span>
              </div>
              <div className="flex-1 space-y-1.5 min-w-0">
                {donutSegments.map((seg) => (
                  <div
                    key={seg.trade}
                    className="flex items-center justify-between gap-2 text-xs"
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
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Applicants &amp; Talent by City
          </h4>
          {byCity.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6 text-center">
              No city distribution data yet.
            </p>
          ) : (
            <div className="space-y-2">
              {byCity.map((c) => (
                <div key={c.city} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium text-[var(--text)]">{c.city}</span>
                    <span className="font-mono font-bold text-[var(--green-text)] tabular-nums">
                      {c.count}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--green-fill)]"
                      style={{ width: `${Math.max(12, (c.count / maxCityCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Scheduled Reports Configuration */}
      <form
        onSubmit={handleSaveSchedule}
        className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-1.5">
            <CalendarClock className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
            Scheduled Analytics Reports
          </h3>
          {scheduleSavedMsg && (
            <span className="text-xs font-semibold text-[var(--green-text)]">
              {scheduleSavedMsg}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-[var(--text)] mb-1">Cadence</label>
            <select
              value={reportCadence}
              onChange={(e) =>
                setReportCadence(e.target.value as 'off' | 'weekly' | 'monthly')
              }
              className="w-full min-h-[40px] px-3 py-1.5 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
            >
              <option value="off">Off (Manual Export Only)</option>
              <option value="weekly">Weekly Summary (Mondays)</option>
              <option value="monthly">Monthly Summary (1st of Month)</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-[var(--text)] mb-1">
              Recipient Email
            </label>
            <input
              type="email"
              value={reportEmail}
              onChange={(e) => setReportEmail(e.target.value)}
              placeholder="hr@company.com"
              className="w-full min-h-[40px] px-3 py-1.5 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-[var(--blue-fill)] text-[var(--on-blue)] font-bold hover:brightness-110 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Save Schedule
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
