import React, { useMemo, useState } from 'react';
import { sanitizeSafeHttpUrl } from '../lib/safeUrl';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  BarChart3,
  Bot,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  PieChart,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  CollarType,
  DigitalResume,
  EmployerProfile,
  JobApplication,
  JobPost,
  ReplacementClaim,
  ShiftType,
  TrustReview,
  VerificationRequest,
} from '../types/hiring';
import {
  computeMedian,
  isPendingVerification,
  isValidMonthlyWage,
  MAX_VALID_MONTHLY_WAGE,
  MIN_VALID_MONTHLY_WAGE,
  pluralize,
  toDailyEquivalent,
  toMonthlyEquivalent,
} from '../lib/biMetrics';
import { getAuthHeaders } from '../lib/firebase';

type AdminDestinationTab =
  | 'analytics'
  | 'database'
  | 'verifications'
  | 'replacements'
  | 'oversight'
  | 'reviews'
  | 'map'
  | 'ai'
  | 'workspace';

type DbDestinationView = 'active_users' | 'employees' | 'employers' | 'jobs' | 'applications' | 'users' | 'admins';

interface AdminBiDashboardProps {
  resumes: DigitalResume[];
  employers: EmployerProfile[];
  jobs: JobPost[];
  applications: JobApplication[];
  verifications: VerificationRequest[];
  replacements: ReplacementClaim[];
  reviews: TrustReview[];
  liveActiveCount?: number;
  activeTodayCount?: number;
  onNavigateTab: (
    tab: AdminDestinationTab,
    dbView?: DbDestinationView,
    searchQuery?: string
  ) => void;
  onSeedSampleData?: () => void;
  seeding?: boolean;
}

type StudioMode = 'studio' | 'powerbi' | 'analyst';
type TimeWindow = 'all' | '7d' | '30d' | '90d';
type FunnelStageKey =
  | 'all'
  | 'applied'
  | 'shortlisted'
  | 'interview'
  | 'hired'
  | 'replacedFlow'
  | 'rejected';
type DonutDimension = 'collar' | 'shift' | 'verification' | 'reasons';
type TradeChartMode = 'supply_demand' | 'gap' | 'wage';
type WageScaleMode = 'monthly' | 'daily';
type ScatterSeriesMode = 'both' | 'jobs' | 'workers';
type DrillEntityTab = 'workers' | 'jobs' | 'applications' | 'claims';
type CitySortKey = 'city' | 'employers' | 'openSeats' | 'workers' | 'verifiedPct' | 'medianWage' | 'ratio';

interface SavedPowerBiReport {
  id: string;
  name: string;
  embedUrl: string;
  mode: 'publish_to_web' | 'secure_embed';
  addedAt: string;
}

const POWER_BI_STORAGE_KEY = 'goconnect_powerbi_reports_v1';
const ALLOWED_POWERBI_HOSTS = new Set([
  'app.powerbi.com',
  'app.powerbigov.us',
  'app.powerbi.cn',
  'msit.powerbi.com',
]);

function validatePowerBiUrl(rawUrl: string): { ok: true; url: string; mode: 'publish_to_web' | 'secure_embed' } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please paste a Microsoft Power BI embed or Publish-to-Web URL.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Power BI URLs must use HTTPS.' };
    }
    if (!ALLOWED_POWERBI_HOSTS.has(parsed.hostname.toLowerCase())) {
      return {
        ok: false,
        error:
          'Only official Microsoft Power BI hosts (app.powerbi.com, app.powerbigov.us, app.powerbi.cn, msit.powerbi.com) are allowed.',
      };
    }
    const mode = parsed.pathname.toLowerCase().includes('/view') ? 'publish_to_web' : 'secure_embed';
    return { ok: true, url: parsed.toString(), mode };
  } catch {
    return { ok: false, error: 'Invalid URL format. Paste a valid https://app.powerbi.com/... link.' };
  }
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function downloadJsonFile(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function normalizeCity(city?: string): string {
  return (city || '').trim();
}

function getTimestampMillis(ts: { toMillis?: () => number } | undefined | null): number {
  try {
    return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
  } catch {
    return 0;
  }
}

function loadSavedPowerBiReports(): SavedPowerBiReport[] {
  try {
    const raw = localStorage.getItem(POWER_BI_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedPowerBiReport =>
        item &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.embedUrl === 'string' &&
        validatePowerBiUrl(item.embedUrl).ok
    );
  } catch {
    return [];
  }
}

export function AdminBiDashboard({
  resumes,
  employers,
  jobs,
  applications,
  verifications,
  replacements,
  reviews,
  liveActiveCount = 0,
  activeTodayCount = 0,
  onNavigateTab,
  onSeedSampleData,
  seeding = false,
}: AdminBiDashboardProps) {
  // Studio View Mode
  const [studioMode, setStudioMode] = useState<StudioMode>('studio');

  // Interactive Power BI-Style Global Slicers & Cross-Filter State
  const [collarFilter, setCollarFilter] = useState<'all' | CollarType>('all');
  const [cityFilter, setCityFilter] = useState<string>('all');
  const [tradeFilter, setTradeFilter] = useState<string>('all');
  const [shiftFilter, setShiftFilter] = useState<'all' | ShiftType>('all');
  const [verifiedFilter, setVerifiedFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [timeWindow, setTimeWindow] = useState<TimeWindow>('all');
  const [stageFilter, setStageFilter] = useState<FunnelStageKey>('all');

  // Visual Controls
  const [donutDim, setDonutDim] = useState<DonutDimension>('collar');
  const [hoveredDonutId, setHoveredDonutId] = useState<string | null>(null);
  const [hoveredFunnelKey, setHoveredFunnelKey] = useState<string | null>(null);
  const [tradeMode, setTradeMode] = useState<TradeChartMode>('supply_demand');
  const [tradeLimit, setTradeLimit] = useState<number>(8);
  const [hoveredTrade, setHoveredTrade] = useState<string | null>(null);
  const [wageScale, setWageScale] = useState<WageScaleMode>('monthly');
  const [scatterSeries, setScatterSeries] = useState<ScatterSeriesMode>('both');
  const [hoveredScatterId, setHoveredScatterId] = useState<string | null>(null);

  // City Matrix Sorting
  const [citySortKey, setCitySortKey] = useState<CitySortKey>('openSeats');
  const [citySortAsc, setCitySortAsc] = useState<boolean>(false);

  // What-If Parameter Sliders
  const [simTargetFillPct, setSimTargetFillPct] = useState<number>(85);
  const [simWageAdjustPct, setSimWageAdjustPct] = useState<number>(5);
  const [simVerifyBoostPct, setSimVerifyBoostPct] = useState<number>(20);

  // Drill-Through Inspector State
  const [drillTab, setDrillTab] = useState<DrillEntityTab>('workers');
  const [drillSearch, setDrillSearch] = useState<string>('');
  const [selectedRecordPreview, setSelectedRecordPreview] = useState<{
    kind: 'worker' | 'job';
    title: string;
    subtitle: string;
    details: Array<{ label: string; value: string }>;
  } | null>(null);

  // Power BI Embed State
  const [savedReports, setSavedReports] = useState<SavedPowerBiReport[]>(() => loadSavedPowerBiReports());
  const [activeReportId, setActiveReportId] = useState<string>(() => loadSavedPowerBiReports()[0]?.id || '');
  const [pbiNameInput, setPbiNameInput] = useState('');
  const [pbiUrlInput, setPbiUrlInput] = useState('');
  const [pbiError, setPbiError] = useState<string | null>(null);
  const [pbiHeight, setPbiHeight] = useState<560 | 680 | 840>(680);
  const [pbiFullscreen, setPbiFullscreen] = useState(false);
  const [copiedMQuery, setCopiedMQuery] = useState(false);

  // AI BI Analyst State
  const [analystQuestion, setAnalystQuestion] = useState('');
  const [analystBusy, setAnalystBusy] = useState(false);
  const [analystError, setAnalystError] = useState<string | null>(null);
  const [analystHistory, setAnalystHistory] = useState<Array<{ role: 'user' | 'model'; text: string }>>([]);

  // Lookup Maps for Cross-Entity Star-Schema Joins
  const jobById = useMemo(() => {
    const map = new Map<string, JobPost>();
    jobs.forEach((j) => map.set(j.id, j));
    return map;
  }, [jobs]);

  const resumeByCandidateId = useMemo(() => {
    const map = new Map<string, DigitalResume>();
    resumes.forEach((r) => map.set(r.candidateId, r));
    return map;
  }, [resumes]);

  const employerById = useMemo(() => {
    const map = new Map<string, EmployerProfile>();
    employers.forEach((e) => map.set(e.employerId, e));
    return map;
  }, [employers]);

  // Dynamic Slicer Options
  const availableCities = useMemo(() => {
    const set = new Set<string>();
    employers.forEach((e) => normalizeCity(e.city) && set.add(normalizeCity(e.city)));
    jobs.forEach((j) => normalizeCity(j.city) && set.add(normalizeCity(j.city)));
    resumes.forEach((r) => normalizeCity(r.city) && set.add(normalizeCity(r.city)));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [employers, jobs, resumes]);

  const availableTrades = useMemo(() => {
    const set = new Set<string>();
    jobs.forEach((j) => j.tradeCategory && set.add(j.tradeCategory));
    resumes.forEach((r) => r.primaryTrade && set.add(r.primaryTrade));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [jobs, resumes]);

  const cutoffMillis = useMemo(() => {
    if (timeWindow === 'all') return 0;
    const days = timeWindow === '7d' ? 7 : timeWindow === '30d' ? 30 : 90;
    return Date.now() - days * 24 * 60 * 60 * 1000;
  }, [timeWindow]);

  const hasActiveFilters =
    collarFilter !== 'all' ||
    cityFilter !== 'all' ||
    tradeFilter !== 'all' ||
    shiftFilter !== 'all' ||
    verifiedFilter !== 'all' ||
    timeWindow !== 'all' ||
    stageFilter !== 'all';

  const resetAllFilters = () => {
    setCollarFilter('all');
    setCityFilter('all');
    setTradeFilter('all');
    setShiftFilter('all');
    setVerifiedFilter('all');
    setTimeWindow('all');
    setStageFilter('all');
  };

  // =========================================================================
  // Core Star-Schema Cross-Filtered Datasets
  // =========================================================================
  const filteredBaseApps = useMemo(() => {
    return applications.filter((a) => {
      const linkedJob = jobById.get(a.jobId);
      const linkedResume = resumeByCandidateId.get(a.candidateId);

      if (cutoffMillis > 0) {
        const ts = getTimestampMillis(a.updatedAt) || getTimestampMillis(a.createdAt);
        if (ts > 0 && ts < cutoffMillis) return false;
      }
      if (collarFilter !== 'all') {
        const collar = linkedJob?.collarType ?? linkedResume?.collarType;
        if (collar && collar !== collarFilter) return false;
      }
      if (cityFilter !== 'all') {
        const appCity = normalizeCity(linkedJob?.city) || normalizeCity(linkedResume?.city);
        if (appCity.toLowerCase() !== cityFilter.toLowerCase()) return false;
      }
      if (tradeFilter !== 'all') {
        const trade = linkedJob?.tradeCategory || a.candidateTrade || linkedResume?.primaryTrade;
        if (trade !== tradeFilter) return false;
      }
      if (shiftFilter !== 'all') {
        const shift = linkedJob?.shiftType;
        if (shift && shift !== shiftFilter) return false;
      }
      if (verifiedFilter === 'verified' && !a.candidateVerified) return false;
      if (verifiedFilter === 'unverified' && a.candidateVerified) return false;
      return true;
    });
  }, [
    applications,
    jobById,
    resumeByCandidateId,
    cutoffMillis,
    collarFilter,
    cityFilter,
    tradeFilter,
    shiftFilter,
    verifiedFilter,
  ]);

  const filteredApplications = useMemo(() => {
    if (stageFilter === 'all') return filteredBaseApps;
    return filteredBaseApps.filter((a) => {
      if (stageFilter === 'replacedFlow') {
        return a.status === 'replacement_requested' || a.status === 'replaced';
      }
      return a.status === stageFilter;
    });
  }, [filteredBaseApps, stageFilter]);

  const stageMatchedJobIds = useMemo(() => {
    if (stageFilter === 'all') return null;
    return new Set(filteredApplications.map((a) => a.jobId));
  }, [filteredApplications, stageFilter]);

  const stageMatchedCandidateIds = useMemo(() => {
    if (stageFilter === 'all') return null;
    return new Set(filteredApplications.map((a) => a.candidateId));
  }, [filteredApplications, stageFilter]);

  const filteredResumes = useMemo(() => {
    return resumes.filter((r) => {
      if (cutoffMillis > 0) {
        const ts = getTimestampMillis(r.createdAt) || getTimestampMillis(r.updatedAt);
        if (ts > 0 && ts < cutoffMillis) return false;
      }
      if (collarFilter !== 'all' && r.collarType !== collarFilter) return false;
      if (cityFilter !== 'all' && normalizeCity(r.city).toLowerCase() !== cityFilter.toLowerCase()) {
        return false;
      }
      if (tradeFilter !== 'all' && r.primaryTrade !== tradeFilter) return false;
      if (shiftFilter !== 'all' && r.shiftPreference !== 'flexible' && r.shiftPreference !== shiftFilter) {
        return false;
      }
      if (verifiedFilter === 'verified' && r.verifiedBadge !== 'verified') return false;
      if (verifiedFilter === 'unverified' && r.verifiedBadge === 'verified') return false;
      if (stageMatchedCandidateIds && !stageMatchedCandidateIds.has(r.candidateId)) return false;
      return true;
    });
  }, [
    resumes,
    cutoffMillis,
    collarFilter,
    cityFilter,
    tradeFilter,
    shiftFilter,
    verifiedFilter,
    stageMatchedCandidateIds,
  ]);

  const filteredJobs = useMemo(() => {
    return jobs.filter((j) => {
      if (cutoffMillis > 0) {
        const ts = getTimestampMillis(j.createdAt) || getTimestampMillis(j.updatedAt);
        if (ts > 0 && ts < cutoffMillis) return false;
      }
      if (collarFilter !== 'all' && j.collarType !== collarFilter) return false;
      if (cityFilter !== 'all' && normalizeCity(j.city).toLowerCase() !== cityFilter.toLowerCase()) {
        return false;
      }
      if (tradeFilter !== 'all' && j.tradeCategory !== tradeFilter) return false;
      if (shiftFilter !== 'all' && j.shiftType !== shiftFilter) return false;
      if (verifiedFilter === 'verified' && !j.employerVerified) return false;
      if (verifiedFilter === 'unverified' && j.employerVerified) return false;
      if (stageMatchedJobIds && !stageMatchedJobIds.has(j.id)) return false;
      return true;
    });
  }, [
    jobs,
    cutoffMillis,
    collarFilter,
    cityFilter,
    tradeFilter,
    shiftFilter,
    verifiedFilter,
    stageMatchedJobIds,
  ]);

  const filteredEmployers = useMemo(() => {
    return employers.filter((e) => {
      if (cutoffMillis > 0) {
        const ts = getTimestampMillis(e.createdAt) || getTimestampMillis(e.updatedAt);
        if (ts > 0 && ts < cutoffMillis) return false;
      }
      if (cityFilter !== 'all' && normalizeCity(e.city).toLowerCase() !== cityFilter.toLowerCase()) {
        return false;
      }
      if (verifiedFilter === 'verified' && !e.verifiedEmployer) return false;
      if (verifiedFilter === 'unverified' && e.verifiedEmployer) return false;
      if (tradeFilter !== 'all' || collarFilter !== 'all' || shiftFilter !== 'all') {
        const empHasMatchingJob = filteredJobs.some((j) => j.employerId === e.employerId);
        if (!empHasMatchingJob) return false;
      }
      return true;
    });
  }, [employers, cutoffMillis, cityFilter, verifiedFilter, tradeFilter, collarFilter, shiftFilter, filteredJobs]);

  const filteredReplacements = useMemo(() => {
    return replacements.filter((r) => {
      const linkedJob = jobById.get(r.jobId);
      const linkedEmp = employerById.get(r.employerId);
      if (cutoffMillis > 0) {
        const ts = getTimestampMillis(r.createdAt) || getTimestampMillis(r.updatedAt);
        if (ts > 0 && ts < cutoffMillis) return false;
      }
      if (collarFilter !== 'all' && linkedJob && linkedJob.collarType !== collarFilter) return false;
      if (cityFilter !== 'all') {
        const c = normalizeCity(linkedJob?.city) || normalizeCity(linkedEmp?.city);
        if (c.toLowerCase() !== cityFilter.toLowerCase()) return false;
      }
      if (tradeFilter !== 'all' && linkedJob && linkedJob.tradeCategory !== tradeFilter) return false;
      if (shiftFilter !== 'all' && linkedJob && linkedJob.shiftType !== shiftFilter) return false;
      return true;
    });
  }, [replacements, jobById, employerById, cutoffMillis, collarFilter, cityFilter, tradeFilter, shiftFilter]);

  // =========================================================================
  // Data Quality Audit (tracks excluded out-of-range wages & incomplete KYC)
  // =========================================================================
  const dataQuality = useMemo(() => {
    const invalidWageWorkers = resumes
      .map((r) => ({
        resume: r,
        monthlyEq: toMonthlyEquivalent(r.expectedWage, r.wagePeriod),
      }))
      .filter(({ monthlyEq }) => !isValidMonthlyWage(monthlyEq));

    const invalidWageJobs = jobs
      .filter((j) => j.status === 'open')
      .map((j) => ({
        job: j,
        monthlyEq: toMonthlyEquivalent(j.wageAmount, j.wagePeriod),
      }))
      .filter(({ monthlyEq }) => !isValidMonthlyWage(monthlyEq));

    const incompleteVerifications = verifications.filter(
      (v) => v.status === 'pending' && !isPendingVerification(v)
    );

    return {
      invalidWageWorkers,
      invalidWageJobs,
      incompleteVerifications,
      totalExcludedCount:
        invalidWageWorkers.length + invalidWageJobs.length + incompleteVerifications.length,
    };
  }, [resumes, jobs, verifications]);

  // =========================================================================
  // Aggregated BI Metrics for Visuals & What-If Simulator
  // =========================================================================
  const metrics = useMemo(() => {
    const openJobs = filteredJobs.filter((j) => j.status === 'open');
    const totalOpenSeats = openJobs.reduce((sum, j) => sum + (j.openingsCount || 1), 0);
    const totalWorkers = filteredResumes.length;
    const verifiedWorkers = filteredResumes.filter((r) => r.verifiedBadge === 'verified').length;
    const workerVerifyPct =
      totalWorkers > 0 ? Math.round((verifiedWorkers / totalWorkers) * 100) : null;

    const supplyDemandRatio =
      totalOpenSeats > 0 ? Number((totalWorkers / totalOpenSeats).toFixed(2)) : null;

    const stageCounts = {
      applied: filteredBaseApps.filter((a) => a.status === 'applied').length,
      shortlisted: filteredBaseApps.filter((a) => a.status === 'shortlisted').length,
      interview: filteredBaseApps.filter((a) => a.status === 'interview').length,
      hired: filteredBaseApps.filter((a) => a.status === 'hired').length,
      replacedFlow: filteredBaseApps.filter(
        (a) => a.status === 'replacement_requested' || a.status === 'replaced'
      ).length,
      rejected: filteredBaseApps.filter((a) => a.status === 'rejected').length,
    };
    const totalApps = filteredBaseApps.length;
    const successfulHires = stageCounts.hired + stageCounts.replacedFlow;
    const activePipeline = stageCounts.shortlisted + stageCounts.interview;
    const hireConversionPct =
      totalApps > 0 ? Math.round((successfulHires / totalApps) * 100) : null;

    // Normalized Monthly Wages constrained to valid monthly range (₹5,000–₹1,50,000/mo), using Median
    const jobMonthlyWages = openJobs
      .map((j) => toMonthlyEquivalent(j.wageAmount, j.wagePeriod))
      .filter(isValidMonthlyWage);
    const workerMonthlyWages = filteredResumes
      .map((r) => toMonthlyEquivalent(r.expectedWage, r.wagePeriod))
      .filter(isValidMonthlyWage);

    const medianOfferedMonthly = computeMedian(jobMonthlyWages);
    const medianExpectedMonthly = computeMedian(workerMonthlyWages);
    const wageSpreadPct =
      medianOfferedMonthly !== null &&
      medianExpectedMonthly !== null &&
      medianExpectedMonthly > 0
        ? Math.round(((medianOfferedMonthly - medianExpectedMonthly) / medianExpectedMonthly) * 100)
        : null;

    const fulfilledClaims = filteredReplacements.filter((r) => r.status === 'fulfilled').length;
    const activeClaims = filteredReplacements.filter(
      (r) => r.status === 'open' || r.status === 'reviewing' || r.status === 'matched'
    ).length;
    const replacementSlaPct =
      filteredReplacements.length > 0
        ? Math.round((fulfilledClaims / filteredReplacements.length) * 100)
        : null;

    const avgRating =
      reviews.length > 0
        ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1))
        : null;

    const pendingVerifications = verifications.filter(isPendingVerification).length;

    return {
      openJobsCount: openJobs.length,
      openJobs,
      totalOpenSeats,
      totalWorkers,
      verifiedWorkers,
      workerVerifyPct,
      supplyDemandRatio,
      stageCounts,
      totalApps,
      successfulHires,
      activePipeline,
      hireConversionPct,
      medianOfferedMonthly,
      medianExpectedMonthly,
      wageSpreadPct,
      fulfilledClaims,
      activeClaims,
      replacementSlaPct,
      avgRating,
      pendingVerifications,
    };
  }, [
    filteredJobs,
    filteredResumes,
    filteredBaseApps,
    filteredReplacements,
    reviews,
    verifications,
  ]);

  // Funnel Stages with Step-to-Step Conversion (zero-denominator guarded)
  const funnelStages = useMemo(() => {
    const sc = metrics.stageCounts;
    const total = metrics.totalApps;
    const progressedToShortlist = sc.shortlisted + sc.interview + sc.hired + sc.replacedFlow;
    const progressedToInterview = sc.interview + sc.hired + sc.replacedFlow;
    const progressedToHired = sc.hired + sc.replacedFlow;

    return [
      {
        key: 'applied' as FunnelStageKey,
        label: 'Applied',
        count: sc.applied,
        cumulativeReach: metrics.totalApps,
        pctOfTotal: total > 0 ? Math.round((sc.applied / total) * 100) : null,
        stepRate: total > 0 ? 100 : null,
        color: 'var(--text-muted)',
      },
      {
        key: 'shortlisted' as FunnelStageKey,
        label: 'Shortlisted',
        count: sc.shortlisted,
        cumulativeReach: progressedToShortlist,
        pctOfTotal: total > 0 ? Math.round((sc.shortlisted / total) * 100) : null,
        stepRate: total > 0 ? Math.round((progressedToShortlist / total) * 100) : null,
        color: 'var(--blue-fill)',
      },
      {
        key: 'interview' as FunnelStageKey,
        label: 'Interview',
        count: sc.interview,
        cumulativeReach: progressedToInterview,
        pctOfTotal: total > 0 ? Math.round((sc.interview / total) * 100) : null,
        stepRate:
          progressedToShortlist > 0
            ? Math.round((progressedToInterview / progressedToShortlist) * 100)
            : null,
        color: 'var(--amber)',
      },
      {
        key: 'hired' as FunnelStageKey,
        label: 'Hired',
        count: sc.hired,
        cumulativeReach: progressedToHired,
        pctOfTotal: total > 0 ? Math.round((sc.hired / total) * 100) : null,
        stepRate:
          progressedToInterview > 0
            ? Math.round((progressedToHired / progressedToInterview) * 100)
            : null,
        color: 'var(--green-fill)',
      },
      {
        key: 'replacedFlow' as FunnelStageKey,
        label: '30-Day Replaced',
        count: sc.replacedFlow,
        cumulativeReach: sc.replacedFlow,
        pctOfTotal: total > 0 ? Math.round((sc.replacedFlow / total) * 100) : null,
        stepRate:
          progressedToHired > 0
            ? Math.round((sc.replacedFlow / progressedToHired) * 100)
            : null,
        color: '#14B8A6',
      },
      {
        key: 'rejected' as FunnelStageKey,
        label: 'Rejected',
        count: sc.rejected,
        cumulativeReach: sc.rejected,
        pctOfTotal: total > 0 ? Math.round((sc.rejected / total) * 100) : null,
        stepRate: total > 0 ? Math.round((sc.rejected / total) * 100) : null,
        color: 'var(--danger)',
      },
    ];
  }, [metrics]);

  // Donut Chart Slices
  const donutSlices = useMemo(() => {
    type SliceItem = {
      id: string;
      label: string;
      value: number;
      color: string;
      onClickFilter?: () => void;
      isActive?: boolean;
    };

    let items: SliceItem[] = [];
    if (donutDim === 'collar') {
      const blueCount = filteredResumes.filter((r) => r.collarType === 'blue').length +
        filteredJobs.filter((j) => j.collarType === 'blue').length;
      const greyCount = filteredResumes.filter((r) => r.collarType === 'grey').length +
        filteredJobs.filter((j) => j.collarType === 'grey').length;
      items = [
        {
          id: 'blue',
          label: 'Blue Collar (Workers + Jobs)',
          value: blueCount,
          color: 'var(--blue-fill)',
          isActive: collarFilter === 'blue',
          onClickFilter: () => setCollarFilter((prev) => (prev === 'blue' ? 'all' : 'blue')),
        },
        {
          id: 'grey',
          label: 'Grey Collar (Workers + Jobs)',
          value: greyCount,
          color: '#14B8A6',
          isActive: collarFilter === 'grey',
          onClickFilter: () => setCollarFilter((prev) => (prev === 'grey' ? 'all' : 'grey')),
        },
      ];
    } else if (donutDim === 'shift') {
      const dayCount = filteredJobs.filter((j) => j.shiftType === 'day').reduce((s, j) => s + (j.openingsCount || 1), 0);
      const nightCount = filteredJobs.filter((j) => j.shiftType === 'night').reduce((s, j) => s + (j.openingsCount || 1), 0);
      const rotCount = filteredJobs.filter((j) => j.shiftType === 'rotational').reduce((s, j) => s + (j.openingsCount || 1), 0);
      items = [
        {
          id: 'day',
          label: 'Day Shift Seats',
          value: dayCount,
          color: 'var(--blue-fill)',
          isActive: shiftFilter === 'day',
          onClickFilter: () => setShiftFilter((prev) => (prev === 'day' ? 'all' : 'day')),
        },
        {
          id: 'rotational',
          label: 'Rotational Shift Seats',
          value: rotCount,
          color: 'var(--amber)',
          isActive: shiftFilter === 'rotational',
          onClickFilter: () => setShiftFilter((prev) => (prev === 'rotational' ? 'all' : 'rotational')),
        },
        {
          id: 'night',
          label: 'Night Shift Seats',
          value: nightCount,
          color: 'var(--text-muted)',
          isActive: shiftFilter === 'night',
          onClickFilter: () => setShiftFilter((prev) => (prev === 'night' ? 'all' : 'night')),
        },
      ];
    } else if (donutDim === 'verification') {
      const verified = filteredResumes.filter((r) => r.verifiedBadge === 'verified').length;
      const pending = filteredResumes.filter((r) => r.verifiedBadge === 'pending').length;
      const unverified = filteredResumes.filter((r) => r.verifiedBadge === 'unverified').length;
      items = [
        {
          id: 'verified',
          label: 'Verified Workers',
          value: verified,
          color: 'var(--green-fill)',
          isActive: verifiedFilter === 'verified',
          onClickFilter: () => setVerifiedFilter((prev) => (prev === 'verified' ? 'all' : 'verified')),
        },
        {
          id: 'pending',
          label: 'Pending Verification',
          value: pending,
          color: 'var(--amber)',
          isActive: verifiedFilter === 'unverified',
          onClickFilter: () => setVerifiedFilter((prev) => (prev === 'unverified' ? 'all' : 'unverified')),
        },
        {
          id: 'unverified',
          label: 'Unverified Workers',
          value: unverified,
          color: 'var(--text-muted)',
          isActive: verifiedFilter === 'unverified',
          onClickFilter: () => setVerifiedFilter((prev) => (prev === 'unverified' ? 'all' : 'unverified')),
        },
      ];
    } else {
      const noShow = filteredReplacements.filter((r) => r.reason === 'no_show').length;
      const attrition = filteredReplacements.filter((r) => r.reason === 'early_attrition').length;
      const mismatch = filteredReplacements.filter((r) => r.reason === 'skill_mismatch').length;
      const safety = filteredReplacements.filter((r) => r.reason === 'safety_compliance').length;
      items = [
        { id: 'no_show', label: 'No-Show', value: noShow, color: 'var(--danger)' },
        { id: 'early_attrition', label: 'Early Attrition', value: attrition, color: 'var(--amber)' },
        { id: 'skill_mismatch', label: 'Skill Mismatch', value: mismatch, color: 'var(--blue-fill)' },
        { id: 'safety_compliance', label: 'Safety Compliance', value: safety, color: 'var(--text-muted)' },
      ];
    }

    const total = items.reduce((s, item) => s + item.value, 0);
    let offsetAccum = 0;
    return {
      total,
      slices: items.map((item) => {
        const pct = total > 0 ? (item.value / total) * 100 : 0;
        const startPct = offsetAccum;
        offsetAccum += pct;
        return {
          ...item,
          pct: Math.round(pct),
          exactPct: pct,
          startPct,
        };
      }),
    };
  }, [donutDim, filteredResumes, filteredJobs, filteredReplacements, collarFilter, shiftFilter, verifiedFilter]);

  // Trade Supply vs Demand Breakdown (Median wages within ₹5,000–₹1,50,000/mo)
  const tradeAnalysis = useMemo(() => {
    const map = new Map<
      string,
      {
        trade: string;
        collar: string;
        demandSeats: number;
        supplyWorkers: number;
        offeredWages: number[];
        expectedWages: number[];
      }
    >();

    metrics.openJobs.forEach((j) => {
      const entry = map.get(j.tradeCategory) || {
        trade: j.tradeCategory,
        collar: j.collarType === 'blue' ? 'Blue' : 'Grey',
        demandSeats: 0,
        supplyWorkers: 0,
        offeredWages: [],
        expectedWages: [],
      };
      entry.demandSeats += j.openingsCount || 1;
      const monthly = toMonthlyEquivalent(j.wageAmount, j.wagePeriod);
      if (isValidMonthlyWage(monthly)) entry.offeredWages.push(monthly);
      map.set(j.tradeCategory, entry);
    });

    filteredResumes.forEach((r) => {
      const entry = map.get(r.primaryTrade) || {
        trade: r.primaryTrade,
        collar: r.collarType === 'blue' ? 'Blue' : 'Grey',
        demandSeats: 0,
        supplyWorkers: 0,
        offeredWages: [],
        expectedWages: [],
      };
      entry.supplyWorkers += 1;
      const monthly = toMonthlyEquivalent(r.expectedWage, r.wagePeriod);
      if (isValidMonthlyWage(monthly)) entry.expectedWages.push(monthly);
      map.set(r.primaryTrade, entry);
    });

    const rows = Array.from(map.values()).map((entry) => {
      const medianOffered = computeMedian(entry.offeredWages);
      const medianExpected = computeMedian(entry.expectedWages);
      return {
        trade: entry.trade,
        collar: entry.collar,
        demandSeats: entry.demandSeats,
        supplyWorkers: entry.supplyWorkers,
        netGap: entry.supplyWorkers - entry.demandSeats,
        medianOffered,
        medianExpected,
        activity: entry.demandSeats + entry.supplyWorkers,
      };
    });

    rows.sort((a, b) => {
      if (tradeMode === 'gap') return a.netGap - b.netGap; // most negative shortage first
      if (tradeMode === 'wage') {
        return (
          Math.max(b.medianOffered ?? 0, b.medianExpected ?? 0) -
          Math.max(a.medianOffered ?? 0, a.medianExpected ?? 0)
        );
      }
      return b.activity - a.activity;
    });

    return rows.slice(0, tradeLimit);
  }, [metrics.openJobs, filteredResumes, tradeMode, tradeLimit]);

  // Wage vs Experience Scatter Points (excludes wages outside ₹5,000–₹1,50,000/mo)
  const scatterData = useMemo(() => {
    type ScatterPoint = {
      id: string;
      kind: 'job' | 'worker';
      title: string;
      subtitle: string;
      city: string;
      exp: number;
      wage: number;
      rawLabel: string;
      sourceJob?: JobPost;
      sourceResume?: DigitalResume;
    };

    const points: ScatterPoint[] = [];

    if (scatterSeries === 'both' || scatterSeries === 'jobs') {
      metrics.openJobs.forEach((j) => {
        const monthly = toMonthlyEquivalent(j.wageAmount, j.wagePeriod);
        if (!isValidMonthlyWage(monthly)) return;
        const wage =
          wageScale === 'monthly' ? monthly : toDailyEquivalent(j.wageAmount, j.wagePeriod);
        if (wage > 0) {
          points.push({
            id: `job_${j.id}`,
            kind: 'job',
            title: j.title,
            subtitle: `${j.companyName} · ${j.tradeCategory}`,
            city: j.city,
            exp: Number(j.experienceRequired || 0),
            wage,
            rawLabel:
              j.wagePeriod === 'hourly'
                ? `₹${j.wageAmount}/hr (≈₹${wage.toLocaleString('en-IN')}/${wageScale === 'monthly' ? 'mo' : 'day'})`
                : `₹${wage.toLocaleString('en-IN')}/${wageScale === 'monthly' ? 'mo' : 'day'}`,
            sourceJob: j,
          });
        }
      });
    }

    if (scatterSeries === 'both' || scatterSeries === 'workers') {
      filteredResumes.forEach((r) => {
        const monthly = toMonthlyEquivalent(r.expectedWage, r.wagePeriod);
        if (!isValidMonthlyWage(monthly)) return;
        const wage =
          wageScale === 'monthly' ? monthly : toDailyEquivalent(r.expectedWage, r.wagePeriod);
        if (wage > 0) {
          points.push({
            id: `res_${r.candidateId}`,
            kind: 'worker',
            title: r.fullName || r.maskedName || r.resumeCode || 'Worker',
            subtitle: `${r.primaryTrade} · ${r.resumeCode}`,
            city: r.city,
            exp: Number(r.experienceYears || 0),
            wage,
            rawLabel: `₹${wage.toLocaleString('en-IN')}/${wageScale === 'monthly' ? 'mo' : 'day'}`,
            sourceResume: r,
          });
        }
      });
    }

    const maxExp = Math.max(8, ...points.map((p) => p.exp));
    const maxWageRaw = Math.max(wageScale === 'monthly' ? 40000 : 1600, ...points.map((p) => p.wage));
    const maxWage =
      Math.ceil(maxWageRaw / (wageScale === 'monthly' ? 5000 : 200)) *
      (wageScale === 'monthly' ? 5000 : 200);

    return { points, maxExp, maxWage };
  }, [metrics.openJobs, filteredResumes, scatterSeries, wageScale]);

  // Sortable Regional City Hub Matrix (uses Median wages & safe division)
  const cityMatrix = useMemo(() => {
    const map = new Map<
      string,
      {
        city: string;
        employers: number;
        openSeats: number;
        workers: number;
        verifiedWorkers: number;
        offeredWages: number[];
      }
    >();

    const ensure = (cityName: string) => {
      const key = normalizeCity(cityName);
      if (!key) return null;
      const existing = map.get(key);
      if (existing) return existing;
      const fresh = {
        city: key,
        employers: 0,
        openSeats: 0,
        workers: 0,
        verifiedWorkers: 0,
        offeredWages: [] as number[],
      };
      map.set(key, fresh);
      return fresh;
    };

    filteredEmployers.forEach((e) => {
      const row = ensure(e.city);
      if (row) row.employers += 1;
    });
    metrics.openJobs.forEach((j) => {
      const row = ensure(j.city);
      if (row) {
        row.openSeats += j.openingsCount || 1;
        const m = toMonthlyEquivalent(j.wageAmount, j.wagePeriod);
        if (isValidMonthlyWage(m)) row.offeredWages.push(m);
      }
    });
    filteredResumes.forEach((r) => {
      const row = ensure(r.city);
      if (row) {
        row.workers += 1;
        if (r.verifiedBadge === 'verified') row.verifiedWorkers += 1;
      }
    });

    const rows = Array.from(map.values()).map((r) => {
      const verifiedPct = r.workers > 0 ? Math.round((r.verifiedWorkers / r.workers) * 100) : null;
      const medianWage = computeMedian(r.offeredWages);
      const ratio = r.openSeats > 0 ? Number((r.workers / r.openSeats).toFixed(2)) : null;
      return {
        city: r.city,
        employers: r.employers,
        openSeats: r.openSeats,
        workers: r.workers,
        verifiedPct,
        medianWage,
        ratio,
      };
    });

    rows.sort((a, b) => {
      const dir = citySortAsc ? 1 : -1;
      if (citySortKey === 'city') return a.city.localeCompare(b.city) * dir;
      const aVal = a[citySortKey] ?? -1;
      const bVal = b[citySortKey] ?? -1;
      return (aVal - bVal) * dir;
    });

    return rows;
  }, [filteredEmployers, metrics.openJobs, filteredResumes, citySortKey, citySortAsc]);

  // What-If Simulator Projection
  const simulation = useMemo(() => {
    const seats = metrics.totalOpenSeats;
    const baseWage = metrics.medianOfferedMonthly ?? metrics.medianExpectedMonthly ?? 0;
    const adjustedWage = baseWage > 0 ? Math.round(baseWage * (1 + simWageAdjustPct / 100)) : 0;
    const projectedHires = Math.round((seats * simTargetFillPct) / 100);
    const remainingGap = Math.max(0, seats - projectedHires);
    const monthlyPayroll = projectedHires * adjustedWage;
    const basePayroll = projectedHires * baseWage;
    const wageLiftConversionFactor = simWageAdjustPct > 0 ? Math.round(simWageAdjustPct * 0.6) : 0;
    const projectedConversion =
      metrics.hireConversionPct !== null
        ? Math.min(
            95,
            metrics.hireConversionPct + Math.round(simVerifyBoostPct * 0.35) + wageLiftConversionFactor
          )
        : null;
    return {
      baseWage,
      projectedHires,
      remainingGap,
      adjustedWage,
      monthlyPayroll,
      payrollDelta: monthlyPayroll - basePayroll,
      projectedConversion,
    };
  }, [metrics, simTargetFillPct, simWageAdjustPct, simVerifyBoostPct]);

  // Drill-Through Search Results
  const drillRows = useMemo(() => {
    const q = drillSearch.trim().toLowerCase();
    return {
      workers: filteredResumes.filter(
        (r) =>
          !q ||
          (r.fullName || r.maskedName || '').toLowerCase().includes(q) ||
          r.primaryTrade.toLowerCase().includes(q) ||
          r.city.toLowerCase().includes(q) ||
          r.resumeCode.toLowerCase().includes(q)
      ),
      jobs: filteredJobs.filter(
        (j) =>
          !q ||
          j.title.toLowerCase().includes(q) ||
          j.companyName.toLowerCase().includes(q) ||
          j.tradeCategory.toLowerCase().includes(q) ||
          j.city.toLowerCase().includes(q)
      ),
      applications: filteredApplications.filter(
        (a) =>
          !q ||
          a.candidateName.toLowerCase().includes(q) ||
          a.jobTitle.toLowerCase().includes(q) ||
          a.companyName.toLowerCase().includes(q) ||
          a.candidateTrade.toLowerCase().includes(q)
      ),
      claims: filteredReplacements.filter(
        (c) =>
          !q ||
          c.companyName.toLowerCase().includes(q) ||
          c.jobTitle.toLowerCase().includes(q) ||
          c.originalCandidateName.toLowerCase().includes(q) ||
          c.reason.toLowerCase().includes(q)
      ),
    };
  }, [drillSearch, filteredResumes, filteredJobs, filteredApplications, filteredReplacements]);

  // Handlers
  const handleToggleCitySort = (key: CitySortKey) => {
    if (citySortKey === key) {
      setCitySortAsc((prev) => !prev);
    } else {
      setCitySortKey(key);
      setCitySortAsc(key === 'city');
    }
  };

  const handleExportDrillSlice = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (drillTab === 'workers') {
      downloadCsvFile(
        `goconnect-bi-workers-${dateStamp}.csv`,
        ['Resume Code', 'Name', 'Collar', 'Trade', 'City', 'Exp (Yrs)', 'Expected Wage', 'Period', 'Verified', 'Availability'],
        drillRows.workers.map((r) => [
          r.resumeCode,
          r.fullName || r.maskedName || r.resumeCode || 'Worker',
          r.collarType,
          r.primaryTrade,
          r.city,
          r.experienceYears,
          r.expectedWage,
          r.wagePeriod,
          r.verifiedBadge,
          r.availability,
        ])
      );
    } else if (drillTab === 'jobs') {
      downloadCsvFile(
        `goconnect-bi-jobs-${dateStamp}.csv`,
        ['Job ID', 'Title', 'Company', 'Collar', 'Trade', 'City', 'Shift', 'Openings', 'Wage', 'Period', 'Status'],
        drillRows.jobs.map((j) => [
          j.id,
          j.title,
          j.companyName,
          j.collarType,
          j.tradeCategory,
          j.city,
          j.shiftType,
          j.openingsCount,
          j.wageAmount,
          j.wagePeriod,
          j.status,
        ])
      );
    } else if (drillTab === 'applications') {
      downloadCsvFile(
        `goconnect-bi-applications-${dateStamp}.csv`,
        ['App ID', 'Candidate', 'Trade', 'Job Title', 'Company', 'Verified', 'Status'],
        drillRows.applications.map((a) => [
          a.id,
          a.candidateName,
          a.candidateTrade,
          a.jobTitle,
          a.companyName,
          a.candidateVerified ? 'Yes' : 'No',
          a.status,
        ])
      );
    } else {
      downloadCsvFile(
        `goconnect-bi-claims-${dateStamp}.csv`,
        ['Claim ID', 'Company', 'Job Title', 'Original Candidate', 'Reason', 'Status', 'Fee'],
        drillRows.claims.map((c) => [
          c.id,
          c.companyName,
          c.jobTitle,
          c.originalCandidateName,
          c.reason,
          c.status,
          c.replacementFee,
        ])
      );
    }
  };

  // Power BI Dataset Exporters
  const handleExportPowerBiTable = (table: 'dim_workforce' | 'dim_jobs' | 'dim_employers' | 'fact_applications' | 'dim_cities' | 'star_json') => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (table === 'dim_workforce') {
      downloadCsvFile(
        `powerbi_dim_workforce_${dateStamp}.csv`,
        ['CandidateKey', 'ResumeCode', 'FullName', 'CollarType', 'PrimaryTrade', 'ExperienceYears', 'City', 'State', 'ExpectedWageRaw', 'WagePeriod', 'NormalizedMonthlyINR', 'ShiftPreference', 'Availability', 'VerificationStatus', 'RatingAvg'],
        resumes.map((r) => [
          r.candidateId,
          r.resumeCode,
          r.fullName || r.maskedName || r.resumeCode || 'Worker',
          r.collarType,
          r.primaryTrade,
          r.experienceYears,
          r.city,
          r.state,
          r.expectedWage,
          r.wagePeriod,
          toMonthlyEquivalent(r.expectedWage, r.wagePeriod),
          r.shiftPreference,
          r.availability,
          r.verifiedBadge,
          r.ratingAvg,
        ])
      );
    } else if (table === 'dim_jobs') {
      downloadCsvFile(
        `powerbi_dim_jobs_${dateStamp}.csv`,
        ['JobKey', 'EmployerKey', 'Title', 'CompanyName', 'CollarType', 'TradeCategory', 'City', 'State', 'ShiftType', 'OpeningsCount', 'ExperienceRequired', 'WageRaw', 'WagePeriod', 'NormalizedMonthlyINR', 'Status', 'ReplacementCovered', 'ApplicantCount'],
        jobs.map((j) => [
          j.id,
          j.employerId,
          j.title,
          j.companyName,
          j.collarType,
          j.tradeCategory,
          j.city,
          j.state,
          j.shiftType,
          j.openingsCount,
          j.experienceRequired,
          j.wageAmount,
          j.wagePeriod,
          toMonthlyEquivalent(j.wageAmount, j.wagePeriod),
          j.status,
          j.replacementCovered ? 1 : 0,
          j.applicantCount,
        ])
      );
    } else if (table === 'dim_employers') {
      downloadCsvFile(
        `powerbi_dim_employers_${dateStamp}.csv`,
        ['EmployerKey', 'CompanyName', 'Industry', 'City', 'State', 'CompanySize', 'VerifiedEmployer', 'ReplacementEnrolled', 'RatingAvg', 'ReviewCount'],
        employers.map((e) => [
          e.employerId,
          e.companyName,
          e.industry,
          e.city,
          e.state,
          e.companySize,
          e.verifiedEmployer ? 1 : 0,
          e.replacementGuaranteeEnrolled ? 1 : 0,
          e.ratingAvg,
          e.reviewCount,
        ])
      );
    } else if (table === 'fact_applications') {
      downloadCsvFile(
        `powerbi_fact_applications_${dateStamp}.csv`,
        ['ApplicationKey', 'JobKey', 'EmployerKey', 'CandidateKey', 'JobTitle', 'CompanyName', 'CandidateTrade', 'CandidateVerified', 'PipelineStatus', 'CreatedAtISO', 'UpdatedAtISO'],
        applications.map((a) => {
          const cMs = getTimestampMillis(a.createdAt);
          const uMs = getTimestampMillis(a.updatedAt);
          return [
            a.id,
            a.jobId,
            a.employerId,
            a.candidateId,
            a.jobTitle,
            a.companyName,
            a.candidateTrade,
            a.candidateVerified ? 1 : 0,
            a.status,
            cMs ? new Date(cMs).toISOString() : '',
            uMs ? new Date(uMs).toISOString() : '',
          ];
        })
      );
    } else if (table === 'dim_cities') {
      downloadCsvFile(
        `powerbi_dim_cities_${dateStamp}.csv`,
        ['City', 'Employers', 'OpenSeats', 'Workers', 'VerifiedPct', 'MedianOfferedMonthlyINR', 'SupplyToSeatRatio'],
        cityMatrix.map((c) => [
          c.city,
          c.employers,
          c.openSeats,
          c.workers,
          c.verifiedPct ?? 'N/A',
          c.medianWage ?? 'N/A',
          c.ratio ?? 'N/A',
        ])
      );
    } else {
      downloadJsonFile(`goconnect_powerbi_star_schema_${dateStamp}.json`, {
        exportedAt: new Date().toISOString(),
        schemaVersion: '1.0',
        summary: {
          openSeats: metrics.totalOpenSeats,
          workers: metrics.totalWorkers,
          hireConversionPct: metrics.hireConversionPct,
          medianOfferedMonthlyINR: metrics.medianOfferedMonthly,
          medianExpectedMonthlyINR: metrics.medianExpectedMonthly,
        },
        dim_workforce: resumes.map((r) => ({
          CandidateKey: r.candidateId,
          ResumeCode: r.resumeCode,
          CollarType: r.collarType,
          PrimaryTrade: r.primaryTrade,
          ExperienceYears: r.experienceYears,
          City: r.city,
          State: r.state,
          NormalizedMonthlyINR: toMonthlyEquivalent(r.expectedWage, r.wagePeriod),
          ShiftPreference: r.shiftPreference,
          VerificationStatus: r.verifiedBadge,
          RatingAvg: r.ratingAvg,
        })),
        dim_employers: employers.map((e) => ({
          EmployerKey: e.employerId,
          CompanyName: e.companyName,
          Industry: e.industry,
          City: e.city,
          State: e.state,
          CompanySize: e.companySize,
          VerifiedEmployer: e.verifiedEmployer,
          ReplacementEnrolled: e.replacementGuaranteeEnrolled,
        })),
        dim_jobs: jobs.map((j) => ({
          JobKey: j.id,
          EmployerKey: j.employerId,
          Title: j.title,
          CollarType: j.collarType,
          TradeCategory: j.tradeCategory,
          City: j.city,
          ShiftType: j.shiftType,
          OpeningsCount: j.openingsCount,
          NormalizedMonthlyINR: toMonthlyEquivalent(j.wageAmount, j.wagePeriod),
          Status: j.status,
        })),
        fact_applications: applications.map((a) => ({
          ApplicationKey: a.id,
          JobKey: a.jobId,
          EmployerKey: a.employerId,
          CandidateKey: a.candidateId,
          PipelineStatus: a.status,
          CandidateVerified: a.candidateVerified,
        })),
        fact_replacements: replacements.map((r) => ({
          ClaimKey: r.id,
          JobKey: r.jobId,
          EmployerKey: r.employerId,
          Reason: r.reason,
          Status: r.status,
          ReplacementFee: r.replacementFee,
        })),
      });
    }
  };

  // Power BI Report CRUD
  const activePowerBiReport = useMemo(
    () => savedReports.find((r) => r.id === activeReportId) || savedReports[0] || null,
    [savedReports, activeReportId]
  );

  const handleAddPowerBiReport = (e: React.FormEvent) => {
    e.preventDefault();
    setPbiError(null);
    const check = validatePowerBiUrl(pbiUrlInput);
    if (!check.ok) {
      setPbiError(check.error);
      return;
    }
    const cleanName = pbiNameInput.trim() || `Power BI Report ${savedReports.length + 1}`;
    const nextItem: SavedPowerBiReport = {
      id: `pbi_${Date.now()}`,
      name: cleanName,
      embedUrl: check.url,
      mode: check.mode,
      addedAt: new Date().toISOString().slice(0, 10),
    };
    const nextList = [nextItem, ...savedReports];
    setSavedReports(nextList);
    setActiveReportId(nextItem.id);
    localStorage.setItem(POWER_BI_STORAGE_KEY, JSON.stringify(nextList));
    setPbiNameInput('');
    setPbiUrlInput('');
  };

  const handleRemovePowerBiReport = (id: string) => {
    const nextList = savedReports.filter((r) => r.id !== id);
    setSavedReports(nextList);
    localStorage.setItem(POWER_BI_STORAGE_KEY, JSON.stringify(nextList));
    if (activeReportId === id) {
      setActiveReportId(nextList[0]?.id || '');
    }
  };

  const powerQueryMScript = `let
    // Load exported goconnect_powerbi_star_schema.json in Power BI Desktop (Get Data -> Blank Query)
    Source = Json.Document(File.Contents("C:\\\\Exports\\\\goconnect_powerbi_star_schema.json")),
    FactApps = Table.FromRecords(Source[fact_applications]),
    TypedApps = Table.TransformColumnTypes(FactApps, {
        {"ApplicationKey", type text},
        {"JobKey", type text},
        {"EmployerKey", type text},
        {"CandidateKey", type text},
        {"PipelineStatus", type text},
        {"CandidateVerified", type logical}
    })
in
    TypedApps`;

  const handleCopyMQuery = async () => {
    try {
      await navigator.clipboard.writeText(powerQueryMScript);
      setCopiedMQuery(true);
      setTimeout(() => setCopiedMQuery(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  // AI BI Analyst handler (sends ONLY anonymized aggregated slice metrics, no PII)
  const handleAskBiAnalyst = async (promptOverride?: string) => {
    const question = (promptOverride ?? analystQuestion).trim();
    if (!question || analystBusy) return;

    const contextPayload = {
      activeSlice: {
        collarFilter,
        cityFilter,
        tradeFilter,
        shiftFilter,
        verifiedFilter,
        timeWindow,
        stageFilter,
      },
      kpis: {
        openJobsCount: metrics.openJobsCount,
        totalOpenSeats: metrics.totalOpenSeats,
        totalWorkers: metrics.totalWorkers,
        verifiedWorkersPct: metrics.workerVerifyPct,
        supplyToSeatRatio: metrics.supplyDemandRatio,
        totalApplications: metrics.totalApps,
        hireConversionPct: metrics.hireConversionPct,
        medianOfferedMonthlyINR: metrics.medianOfferedMonthly,
        medianExpectedMonthlyINR: metrics.medianExpectedMonthly,
        wageSpreadPct: metrics.wageSpreadPct,
        replacementSlaPct: metrics.replacementSlaPct,
        activeClaims: metrics.activeClaims,
      },
      funnelStages: funnelStages.map((f) => ({
        stage: f.label,
        count: f.count,
        stepRatePct: f.stepRate,
      })),
      topTrades: tradeAnalysis.map((t) => ({
        trade: t.trade,
        collar: t.collar,
        openSeats: t.demandSeats,
        workers: t.supplyWorkers,
        netGap: t.netGap,
        medianOfferedINR: t.medianOffered,
        medianExpectedINR: t.medianExpected,
      })),
      topCities: cityMatrix.slice(0, 8),
    };

    const fullMessage = `Analyze the current live GoConnect Admin BI slice below (strictly aggregated marketplace numbers) and answer concisely with specific figures, root causes, and concrete operational recommendations.\n\nQuestion: ${question}\n\nLive BI Slice JSON:\n${JSON.stringify(contextPayload, null, 2)}`;

    setAnalystError(null);
    setAnalystBusy(true);
    setAnalystHistory((prev) => [...prev, { role: 'user', text: question }]);
    if (!promptOverride) setAnalystQuestion('');

    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: 'gemini-4-hydrogen',
          portalRole: 'admin',
          history: analystHistory.slice(-6),
          message: fullMessage,
        }),
      });
      const rawText = await res.text();
      let data: { reply?: string; error?: string } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText) as { reply?: string; error?: string };
        } catch {
          throw new Error(res.ok ? 'Invalid BI server response.' : `BI analysis failed (HTTP ${res.status}).`);
        }
      }
      if (!res.ok) {
        throw new Error(data.error || 'BI analysis failed.');
      }
      setAnalystHistory((prev) => [...prev, { role: 'model', text: data.reply || 'No response.' }]);
    } catch (err) {
      setAnalystError(err instanceof Error ? err.message : 'Unable to reach BI analyst.');
    } finally {
      setAnalystBusy(false);
    }
  };

  // =========================================================================
  // Render
  // =========================================================================
  const hoveredScatterPoint = scatterData.points.find((p) => p.id === hoveredScatterId) || null;
  const maxTradeBar = Math.max(
    1,
    ...tradeAnalysis.map((t) =>
      tradeMode === 'wage'
        ? Math.max(t.medianOffered ?? 0, t.medianExpected ?? 0)
        : Math.max(t.demandSeats, t.supplyWorkers)
    )
  );
  const maxAbsGap = Math.max(1, ...tradeAnalysis.map((t) => Math.abs(t.netGap)));

  return (
    <div className="space-y-6">
      {/* Studio Header & Mode Switcher */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-[var(--text)]">
            Workforce Business Intelligence Studio
          </h2>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            Live Firestore dataset · {pluralize(jobs.length, 'job')} ·{' '}
            {pluralize(resumes.length, 'worker')} · {pluralize(applications.length, 'application')} ·{' '}
            {pluralize(employers.length, 'employer')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
            <button
              type="button"
              onClick={() => setStudioMode('studio')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                studioMode === 'studio'
                  ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Interactive BI Studio
            </button>
            <button
              type="button"
              onClick={() => setStudioMode('powerbi')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                studioMode === 'powerbi'
                  ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Power BI Connect & Embed
            </button>
            <button
              type="button"
              onClick={() => setStudioMode('analyst')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                studioMode === 'analyst'
                  ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              AI BI Analyst
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('database', 'active_users')}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-[var(--green-text)] bg-[var(--green-tint)] border border-[var(--green-text)]/35 hover:brightness-95 rounded-lg whitespace-nowrap shrink-0 tabular-nums"
            title={`${activeTodayCount} active in last 24h — click to inspect live users`}
          >
            <span className="w-2 h-2 rounded-full bg-[var(--green-fill)] animate-pulse" />
            {liveActiveCount} Live Now
          </button>

          <button
            type="button"
            onClick={() => handleExportPowerBiTable('star_json')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[var(--blue-text)]" />
            Export BI JSON
          </button>
        </div>
      </div>

      {/* Empty Dataset Helper */}
      {jobs.length === 0 && resumes.length === 0 && onSeedSampleData && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--text)]">No marketplace records loaded yet</p>
            <p className="text-xs text-[var(--text-muted)]">
              Load sample employers, jobs, and digital resumes to explore cross-filtering charts immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onSeedSampleData}
            disabled={seeding}
            className="px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
          >
            {seeding ? 'Loading Data...' : 'Load Sample Workforce Data'}
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODE 1: INTERACTIVE POWER-BI-STYLE CROSS-FILTERING STUDIO           */}
      {/* =================================================================== */}
      {studioMode === 'studio' && (
        <div className="space-y-6">
          {/* Global Slicers Toolbar */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                <SlidersHorizontal className="w-4 h-4 text-[var(--blue-text)]" />
                <span>Interactive Slicers</span>
                <span className="text-[var(--text-muted)] font-normal">·</span>
                <span className="text-[var(--text-muted)] font-normal">
                  Click any chart bar, funnel stage, donut slice, or city row to cross-filter
                </span>
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[var(--blue-text)] hover:bg-[var(--blue-tint)] rounded-md whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset All Filters
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {/* Collar */}
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Collar</label>
                <select
                  value={collarFilter}
                  onChange={(e) => setCollarFilter(e.target.value as 'all' | CollarType)}
                  className="w-full px-2.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
                >
                  <option value="all">All Collars</option>
                  <option value="blue">Blue Collar</option>
                  <option value="grey">Grey Collar</option>
                </select>
              </div>

              {/* City */}
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">City Hub</label>
                <select
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
                >
                  <option value="all">All Cities ({availableCities.length})</option>
                  {availableCities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              {/* Trade */}
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Trade Category</label>
                <select
                  value={tradeFilter}
                  onChange={(e) => setTradeFilter(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
                >
                  <option value="all">All Trades ({availableTrades.length})</option>
                  {availableTrades.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {/* Shift */}
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Shift Type</label>
                <select
                  value={shiftFilter}
                  onChange={(e) => setShiftFilter(e.target.value as 'all' | ShiftType)}
                  className="w-full px-2.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
                >
                  <option value="all">All Shifts</option>
                  <option value="day">Day Shift</option>
                  <option value="night">Night Shift</option>
                  <option value="rotational">Rotational</option>
                </select>
              </div>

              {/* Verification */}
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Verification</label>
                <select
                  value={verifiedFilter}
                  onChange={(e) => setVerifiedFilter(e.target.value as 'all' | 'verified' | 'unverified')}
                  className="w-full px-2.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
                >
                  <option value="all">All Trust States</option>
                  <option value="verified">Verified Only</option>
                  <option value="unverified">Pending / Unverified</option>
                </select>
              </div>

              {/* Time Window */}
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Time Window</label>
                <select
                  value={timeWindow}
                  onChange={(e) => setTimeWindow(e.target.value as TimeWindow)}
                  className="w-full px-2.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
                >
                  <option value="all">All Time</option>
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="90d">Last 90 Days</option>
                </select>
              </div>
            </div>

            {/* Active Cross-Filter Interactive Buttons */}
            {hasActiveFilters && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)] text-xs">
                <span className="text-[var(--text-muted)] inline-flex items-center gap-1">
                  <Filter className="w-3 h-3" /> Active Filters:
                </span>
                {collarFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCollarFilter('all')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/30 rounded-md font-medium whitespace-nowrap"
                  >
                    Collar: {collarFilter === 'blue' ? 'Blue' : 'Grey'} <X className="w-3 h-3" />
                  </button>
                )}
                {cityFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCityFilter('all')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/30 rounded-md font-medium whitespace-nowrap"
                  >
                    City: {cityFilter} <X className="w-3 h-3" />
                  </button>
                )}
                {tradeFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setTradeFilter('all')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/30 rounded-md font-medium whitespace-nowrap"
                  >
                    Trade: {tradeFilter} <X className="w-3 h-3" />
                  </button>
                )}
                {shiftFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setShiftFilter('all')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/30 rounded-md font-medium whitespace-nowrap"
                  >
                    Shift: {shiftFilter} <X className="w-3 h-3" />
                  </button>
                )}
                {verifiedFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setVerifiedFilter('all')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/30 rounded-md font-medium whitespace-nowrap"
                  >
                    Trust: {verifiedFilter} <X className="w-3 h-3" />
                  </button>
                )}
                {timeWindow !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setTimeWindow('all')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/30 rounded-md font-medium whitespace-nowrap"
                  >
                    Window: {timeWindow} <X className="w-3 h-3" />
                  </button>
                )}
                {stageFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setStageFilter('all')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[var(--amber-tint)] text-[var(--amber)] border border-[var(--amber)]/35 rounded-md font-medium whitespace-nowrap"
                  >
                    Stage: {stageFilter} <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 5-Column Dynamic KPI Scorecard */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {/* KPI 1: Filtered Workforce */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col justify-between gap-2.5 min-w-0">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">Filtered Workforce</p>
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <p className="font-display text-2xl font-bold text-[var(--text)] tabular-nums">
                    {metrics.totalWorkers}
                  </p>
                  <span
                    className={`text-[11px] font-mono font-medium tabular-nums ${
                      metrics.workerVerifyPct === null ? 'text-[var(--text-muted)]' : 'text-[var(--green-text)]'
                    }`}
                  >
                    {metrics.workerVerifyPct !== null ? `${metrics.workerVerifyPct}% verified` : 'N/A verified'}
                  </span>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="w-full h-1.5 bg-[var(--surface-2)] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[var(--green-fill)] transition-all duration-200"
                    style={{ width: `${metrics.workerVerifyPct ?? 0}%` }}
                  />
                </div>
                <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {metrics.verifiedWorkers} verified · {metrics.totalWorkers - metrics.verifiedWorkers} unverified
                </p>
              </div>
            </div>

            {/* KPI 2: Open Seat Demand */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col justify-between gap-2.5 min-w-0">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">Open Seat Demand</p>
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <p className="font-display text-2xl font-bold text-[var(--text)] tabular-nums">
                    {metrics.totalOpenSeats}
                  </p>
                  <span className="text-[11px] font-mono text-[var(--blue-text)] tabular-nums">
                    {pluralize(metrics.openJobsCount, 'job')}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                Supply ratio:{' '}
                <span
                  className={`font-semibold ${
                    metrics.supplyDemandRatio === null
                      ? 'text-[var(--text-muted)]'
                      : metrics.supplyDemandRatio < 1
                        ? 'text-[var(--amber)]'
                        : 'text-[var(--green-text)]'
                  }`}
                >
                  {metrics.supplyDemandRatio !== null
                    ? `${metrics.supplyDemandRatio}x workers/seat`
                    : 'N/A'}
                </span>
              </p>
            </div>

            {/* KPI 3: Hire Conversion */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col justify-between gap-2.5 min-w-0">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">Hire Conversion</p>
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <p
                    className={`font-display text-2xl font-bold tabular-nums ${
                      metrics.hireConversionPct === null ? 'text-[var(--text-muted)]' : 'text-[var(--blue-text)]'
                    }`}
                  >
                    {metrics.hireConversionPct !== null ? `${metrics.hireConversionPct}%` : 'N/A'}
                  </p>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                    {pluralize(metrics.totalApps, 'application')}
                  </span>
                </div>
                {metrics.totalApps < 10 && (
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">Low data</p>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {pluralize(metrics.successfulHires, 'hire')} · {metrics.activePipeline} active pipeline
              </p>
            </div>

            {/* KPI 4: Offered vs Expected Wage */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col justify-between gap-2.5 min-w-0">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">Offered vs Expected Wage</p>
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <p className="font-display text-xl font-bold text-[var(--text)] tabular-nums">
                    {metrics.medianOfferedMonthly !== null
                      ? `₹${metrics.medianOfferedMonthly.toLocaleString('en-IN')}`
                      : 'N/A'}
                  </p>
                  <span
                    className={`text-[11px] font-mono font-semibold tabular-nums ${
                      metrics.wageSpreadPct === null
                        ? 'text-[var(--text-muted)]'
                        : metrics.wageSpreadPct >= 0
                          ? 'text-[var(--green-text)]'
                          : 'text-[var(--amber)]'
                    }`}
                  >
                    {metrics.wageSpreadPct === null
                      ? 'N/A'
                      : metrics.wageSpreadPct >= 0
                        ? `+${metrics.wageSpreadPct}%`
                        : `${metrics.wageSpreadPct}%`}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                Offered median vs{' '}
                {metrics.medianExpectedMonthly !== null
                  ? `₹${metrics.medianExpectedMonthly.toLocaleString('en-IN')} expected`
                  : 'N/A expected'}
              </p>
            </div>

            {/* KPI 5: 30-Day Guarantee SLA & Shared Pending KYC Count */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col justify-between gap-2.5 min-w-0">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">30-Day Guarantee SLA</p>
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <p
                    className={`font-display text-2xl font-bold tabular-nums ${
                      metrics.replacementSlaPct === null ? 'text-[var(--text-muted)]' : 'text-[var(--text)]'
                    }`}
                  >
                    {metrics.replacementSlaPct !== null ? `${metrics.replacementSlaPct}%` : 'N/A'}
                  </p>
                  <span
                    className={`text-[11px] font-mono font-medium tabular-nums ${
                      metrics.activeClaims === 0 ? 'text-[var(--green-text)]' : 'text-[var(--amber)]'
                    }`}
                  >
                    {pluralize(metrics.activeClaims, 'open claim')}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-[var(--text-muted)]">
                <span className="tabular-nums">
                  {metrics.avgRating !== null ? `${metrics.avgRating} / 5.0 trust` : 'No reviews'}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('verifications')}
                  className={`font-semibold hover:underline whitespace-nowrap ${
                    metrics.pendingVerifications === 0 ? 'text-[var(--green-text)]' : 'text-[var(--amber)]'
                  }`}
                >
                  {metrics.pendingVerifications} KYC pending
                </button>
              </div>
            </div>
          </div>

          {/* Data Quality Note for Excluded Records */}
          {dataQuality.totalExcludedCount > 0 && (
            <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--text)]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text)]">
                  <AlertTriangle className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                  Data quality:
                </span>

                {dataQuality.invalidWageWorkers.length > 0 && (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className="text-[var(--text-muted)]">
                      {pluralize(dataQuality.invalidWageWorkers.length, 'worker')} excluded: invalid
                      wage (outside ₹{MIN_VALID_MONTHLY_WAGE.toLocaleString('en-IN')}–₹
                      {MAX_VALID_MONTHLY_WAGE.toLocaleString('en-IN')}/mo)
                    </span>
                    {dataQuality.invalidWageWorkers.slice(0, 3).map(({ resume }) => (
                      <button
                        key={resume.candidateId}
                        type="button"
                        onClick={() =>
                          onNavigateTab(
                            'database',
                            'employees',
                            resume.resumeCode || resume.fullName || resume.maskedName || ''
                          )
                        }
                        className="font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
                      >
                        Fix {resume.fullName || resume.maskedName || resume.resumeCode}
                      </button>
                    ))}
                    {dataQuality.invalidWageWorkers.length > 3 && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab('database', 'employees', '')}
                        className="font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
                      >
                        View all in Database Hub
                      </button>
                    )}
                  </span>
                )}

                {dataQuality.invalidWageJobs.length > 0 && (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className="text-[var(--text-muted)]">
                      {pluralize(dataQuality.invalidWageJobs.length, 'job')} excluded: invalid wage
                      (outside ₹{MIN_VALID_MONTHLY_WAGE.toLocaleString('en-IN')}–₹
                      {MAX_VALID_MONTHLY_WAGE.toLocaleString('en-IN')}/mo)
                    </span>
                    {dataQuality.invalidWageJobs.slice(0, 3).map(({ job }) => (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() => onNavigateTab('database', 'jobs', job.title)}
                        className="font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
                      >
                        Fix {job.title}
                      </button>
                    ))}
                    {dataQuality.invalidWageJobs.length > 3 && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab('database', 'jobs', '')}
                        className="font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
                      >
                        View all in Database Hub
                      </button>
                    )}
                  </span>
                )}

                {dataQuality.incompleteVerifications.length > 0 && (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className="text-[var(--text-muted)]">
                      {pluralize(dataQuality.incompleteVerifications.length, 'verification')}{' '}
                      excluded: KYC details not submitted
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('verifications')}
                      className="font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
                    >
                      Inspect Verification Queue
                    </button>
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Row 1: Interactive Hiring Pipeline Funnel (7 cols) + Interactive Multi-Dimension Donut (5 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Hiring Pipeline Funnel */}
            <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[var(--blue-text)]" />
                    Interactive Hiring Pipeline Funnel
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Click any stage to cross-filter jobs, workers, and applications
                  </p>
                </div>
                {stageFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setStageFilter('all')}
                    className="text-xs font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
                  >
                    Clear Stage Selection
                  </button>
                )}
              </div>

              {metrics.totalApps === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-sm text-[var(--text-muted)]">No applications match the current slicer selection.</p>
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="text-xs font-semibold text-[var(--blue-text)] hover:underline"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {funnelStages.map((stage, idx) => {
                    const isSelected = stageFilter === stage.key;
                    const isHovered = hoveredFunnelKey === stage.key;
                    const barWidth = Math.max(stage.pctOfTotal ?? 0, stage.count > 0 ? 5 : 0);

                    return (
                      <button
                        key={stage.key}
                        type="button"
                        onClick={() =>
                          setStageFilter((prev) => (prev === stage.key ? 'all' : stage.key))
                        }
                        onMouseEnter={() => setHoveredFunnelKey(stage.key)}
                        onMouseLeave={() => setHoveredFunnelKey(null)}
                        className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                          isSelected
                            ? 'bg-[var(--blue-tint)] border-[var(--blue-text)]/40'
                            : isHovered
                              ? 'bg-[var(--surface-2)] border-[var(--border)]'
                              : 'bg-[var(--bg)] border-[var(--border)]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-semibold text-[var(--text)]">
                            {idx + 1}. {stage.label}
                          </span>
                          <span className="font-mono text-[var(--text)] tabular-nums">
                            {pluralize(stage.count, 'application')} ·{' '}
                            {stage.pctOfTotal !== null ? `${stage.pctOfTotal}%` : 'N/A'} share ·{' '}
                            <span className="text-[var(--text-muted)]">
                              step {stage.stepRate !== null ? `${stage.stepRate}%` : 'N/A'}
                            </span>
                          </span>
                        </div>
                        <div className="w-full h-3 bg-[var(--surface-2)] rounded-md overflow-hidden">
                          <div
                            className="h-full rounded-md transition-all duration-200"
                            style={{
                              width: `${barWidth}%`,
                              backgroundColor: stage.color,
                              opacity: stageFilter !== 'all' && !isSelected ? 0.35 : 1,
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Interactive SVG Donut Breakdown */}
            <div className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                  <PieChart className="w-4 h-4 text-[var(--blue-text)]" />
                  Mix Breakdown
                </h3>
                <div className="flex items-center gap-1 p-0.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
                  {(
                    [
                      { id: 'collar', label: 'Collar' },
                      { id: 'shift', label: 'Shift' },
                      { id: 'verification', label: 'Trust' },
                      { id: 'reasons', label: 'Claims' },
                    ] as const
                  ).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDonutDim(d.id)}
                      className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                        donutDim === d.id
                          ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              {donutSlices.total === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                  No data available in this dimension for the current filter slice.
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5 pt-1">
                  {/* SVG Donut */}
                  <div className="relative w-44 h-44 shrink-0">
                    <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                      <circle
                        cx="60"
                        cy="60"
                        r="44"
                        fill="none"
                        stroke="var(--surface-2)"
                        strokeWidth="18"
                      />
                      {donutSlices.slices.map((slice) => {
                        if (slice.value <= 0) return null;
                        const circumference = 2 * Math.PI * 44;
                        const dashLen = (slice.exactPct / 100) * circumference;
                        const dashOffset = -((slice.startPct / 100) * circumference);
                        const isHovered = hoveredDonutId === slice.id;

                        return (
                          <circle
                            key={slice.id}
                            cx="60"
                            cy="60"
                            r="44"
                            fill="none"
                            stroke={slice.color}
                            strokeWidth={isHovered || slice.isActive ? 22 : 18}
                            strokeDasharray={`${dashLen} ${circumference}`}
                            strokeDashoffset={dashOffset}
                            className="cursor-pointer transition-all duration-200"
                            onMouseEnter={() => setHoveredDonutId(slice.id)}
                            onMouseLeave={() => setHoveredDonutId(null)}
                            onClick={() => slice.onClickFilter?.()}
                          />
                        );
                      })}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
                      <span className="font-display text-xl font-bold text-[var(--text)] tabular-nums">
                        {hoveredDonutId
                          ? donutSlices.slices.find((s) => s.id === hoveredDonutId)?.value ?? donutSlices.total
                          : donutSlices.total}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)] truncate max-w-[90px]">
                        {hoveredDonutId
                          ? donutSlices.slices.find((s) => s.id === hoveredDonutId)?.label.split(' ')[0]
                          : 'Total'}
                      </span>
                    </div>
                  </div>

                  {/* Interactive Legend */}
                  <div className="flex-1 w-full space-y-2">
                    {donutSlices.slices.map((slice) => {
                      const isHovered = hoveredDonutId === slice.id;
                      return (
                        <button
                          key={slice.id}
                          type="button"
                          onMouseEnter={() => setHoveredDonutId(slice.id)}
                          onMouseLeave={() => setHoveredDonutId(null)}
                          onClick={() => slice.onClickFilter?.()}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left text-xs transition-colors ${
                            slice.isActive
                              ? 'bg-[var(--blue-tint)] border-[var(--blue-text)]/40'
                              : isHovered
                                ? 'bg-[var(--surface-2)] border-[var(--border)]'
                                : 'bg-[var(--bg)] border-[var(--border)]'
                          } ${slice.onClickFilter ? 'cursor-pointer' : 'cursor-default'}`}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-sm shrink-0"
                              style={{ backgroundColor: slice.color }}
                            />
                            <span className="font-medium text-[var(--text)] truncate">{slice.label}</span>
                          </span>
                          <span className="font-mono font-semibold text-[var(--text)] tabular-nums shrink-0">
                            {slice.value} ({slice.pct}%)
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Trade Supply vs Demand (6 cols) + Wage vs Experience Scatter Plot (6 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Trade Supply vs Demand */}
            <div className="lg:col-span-6 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--text)]">
                    Trade Supply vs. Seat Demand
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Click any trade row to filter dashboard · {pluralize(tradeAnalysis.length, 'trade')} shown
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="flex items-center gap-0.5 p-0.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
                    {(
                      [
                        { id: 'supply_demand', label: 'Volume' },
                        { id: 'gap', label: 'Gap' },
                        { id: 'wage', label: 'Wages' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setTradeMode(m.id)}
                        className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                          tradeMode === m.id
                            ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <select
                    value={tradeLimit}
                    onChange={(e) => setTradeLimit(Number(e.target.value))}
                    className="px-2 py-1 text-[11px] font-semibold bg-[var(--bg)] border border-[var(--border)] rounded-lg text-[var(--text)]"
                  >
                    <option value={6}>Top 6</option>
                    <option value={12}>Top 12</option>
                    <option value={50}>All</option>
                  </select>
                </div>
              </div>

              {tradeAnalysis.length === 0 ? (
                <p className="py-10 text-center text-xs text-[var(--text-muted)]">
                  No trades match the active slicers.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {tradeAnalysis.map((row) => {
                    const isSelected = tradeFilter === row.trade;
                    const isHovered = hoveredTrade === row.trade;
                    const gapLabel =
                      row.netGap < 0
                        ? `Shortage (${row.netGap})`
                        : row.netGap > 0
                          ? `Surplus (+${row.netGap})`
                          : 'Balanced (0)';

                    return (
                      <button
                        key={row.trade}
                        type="button"
                        onClick={() =>
                          setTradeFilter((prev) => (prev === row.trade ? 'all' : row.trade))
                        }
                        onMouseEnter={() => setHoveredTrade(row.trade)}
                        onMouseLeave={() => setHoveredTrade(null)}
                        className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                          isSelected
                            ? 'bg-[var(--blue-tint)] border-[var(--blue-text)]/40'
                            : isHovered
                              ? 'bg-[var(--surface-2)] border-[var(--border)]'
                              : 'bg-[var(--bg)] border-[var(--border)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                          <span className="font-semibold text-[var(--text)] truncate">
                            {row.trade}{' '}
                            <span className="text-[var(--text-muted)] font-normal">· {row.collar}</span>
                          </span>
                          <span
                            className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                              row.netGap < 0
                                ? 'text-[var(--amber)]'
                                : row.netGap > 0
                                  ? 'text-[var(--green-text)]'
                                  : 'text-[var(--blue-text)]'
                            }`}
                          >
                            {tradeMode === 'wage'
                              ? `Off ${row.medianOffered !== null ? `₹${row.medianOffered.toLocaleString('en-IN')}` : 'N/A'} / Exp ${row.medianExpected !== null ? `₹${row.medianExpected.toLocaleString('en-IN')}` : 'N/A'}`
                              : `${pluralize(row.demandSeats, 'seat')} · ${pluralize(row.supplyWorkers, 'worker')} · ${gapLabel}`}
                          </span>
                        </div>

                        {tradeMode === 'gap' ? (
                          <div className="grid grid-cols-2 gap-1 items-center">
                            <div className="h-2 bg-[var(--surface-2)] rounded-l-full flex justify-end overflow-hidden">
                              {row.netGap < 0 && (
                                <div
                                  className="h-full bg-[var(--amber)] rounded-l-full"
                                  style={{
                                    width: `${Math.round((Math.abs(row.netGap) / maxAbsGap) * 100)}%`,
                                  }}
                                />
                              )}
                            </div>
                            <div className="h-2 bg-[var(--surface-2)] rounded-r-full overflow-hidden">
                              {row.netGap > 0 && (
                                <div
                                  className="h-full bg-[var(--green-fill)] rounded-r-full"
                                  style={{
                                    width: `${Math.round((row.netGap / maxAbsGap) * 100)}%`,
                                  }}
                                />
                              )}
                            </div>
                          </div>
                        ) : tradeMode === 'wage' ? (
                          <div className="grid grid-cols-2 gap-2">
                            <div className="h-2 bg-[var(--surface-2)] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[var(--blue-fill)] rounded-full"
                                style={{ width: `${Math.round(((row.medianOffered ?? 0) / maxTradeBar) * 100)}%` }}
                              />
                            </div>
                            <div className="h-2 bg-[var(--surface-2)] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[var(--green-fill)] rounded-full"
                                style={{ width: `${Math.round(((row.medianExpected ?? 0) / maxTradeBar) * 100)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            <div className="h-2 bg-[var(--surface-2)] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[var(--amber)] rounded-full"
                                style={{ width: `${Math.round((row.demandSeats / maxTradeBar) * 100)}%` }}
                              />
                            </div>
                            <div className="h-2 bg-[var(--surface-2)] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[var(--blue-fill)] rounded-full"
                                style={{ width: `${Math.round((row.supplyWorkers / maxTradeBar) * 100)}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-[11px] text-[var(--text-muted)]">
                {tradeMode === 'supply_demand' && (
                  <span>Amber: Open Seat Demand · Blue: Available Workers</span>
                )}
                {tradeMode === 'gap' && <span>Left (Amber): Seat Shortage · Right (Green): Worker Surplus</span>}
                {tradeMode === 'wage' && <span>Blue: Median Offered Monthly · Green: Median Expected Monthly</span>}
              </div>
            </div>

            {/* Wage vs Experience Interactive Scatter Plot */}
            <div className="lg:col-span-6 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--text)]">
                    Wage vs. Experience Scatter Explorer
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Hover or click any point to inspect job offer or worker profile
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="flex items-center gap-0.5 p-0.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
                    {(
                      [
                        { id: 'both', label: 'Both' },
                        { id: 'jobs', label: 'Jobs' },
                        { id: 'workers', label: 'Workers' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setScatterSeries(s.id)}
                        className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                          scatterSeries === s.id
                            ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-0.5 p-0.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setWageScale('monthly')}
                      className={`px-2 py-1 text-[11px] font-semibold rounded-md whitespace-nowrap ${
                        wageScale === 'monthly' ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      ₹/Mo
                    </button>
                    <button
                      type="button"
                      onClick={() => setWageScale('daily')}
                      className={`px-2 py-1 text-[11px] font-semibold rounded-md whitespace-nowrap ${
                        wageScale === 'daily' ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      ₹/Day
                    </button>
                  </div>
                </div>
              </div>

              <div className="relative">
                <svg viewBox="0 0 520 260" className="w-full h-64 overflow-visible">
                  {/* Horizontal Gridlines & Y Labels */}
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const y = 220 - t * 190;
                    const val = Math.round(t * scatterData.maxWage);
                    return (
                      <g key={t}>
                        <line x1="56" y1={y} x2="500" y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
                        <text
                          x="48"
                          y={y + 4}
                          textAnchor="end"
                          className="fill-[var(--text-muted)] text-[10px] font-mono"
                        >
                          {val >= 1000 ? `${Math.round(val / 1000)}k` : val}
                        </text>
                      </g>
                    );
                  })}

                  {/* X Axis */}
                  <line x1="56" y1="220" x2="500" y2="220" stroke="var(--border)" strokeWidth="1" />
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const x = 56 + t * 444;
                    const yr = Math.round(t * scatterData.maxExp);
                    return (
                      <text
                        key={t}
                        x={x}
                        y="238"
                        textAnchor="middle"
                        className="fill-[var(--text-muted)] text-[10px] font-mono"
                      >
                        {yr}y
                      </text>
                    );
                  })}

                  {/* Data Points */}
                  {scatterData.points.map((pt) => {
                    const cx = 56 + (pt.exp / scatterData.maxExp) * 444;
                    const cy = 220 - (pt.wage / scatterData.maxWage) * 190;
                    const isHovered = hoveredScatterId === pt.id;

                    return (
                      <circle
                        key={pt.id}
                        cx={cx}
                        cy={cy}
                        r={isHovered ? 7.5 : 5.5}
                        fill={pt.kind === 'job' ? 'var(--blue-text)' : 'var(--green-text)'}
                        fillOpacity={isHovered ? 1 : 0.85}
                        stroke="var(--surface)"
                        strokeWidth={isHovered ? 2 : 1.5}
                        className="cursor-pointer transition-all duration-150"
                        onMouseEnter={() => setHoveredScatterId(pt.id)}
                        onMouseLeave={() => setHoveredScatterId(null)}
                        onClick={() => {
                          if (pt.sourceJob) {
                            const j = pt.sourceJob;
                            setSelectedRecordPreview({
                              kind: 'job',
                              title: j.title,
                              subtitle: `${j.companyName} · ${j.city}, ${j.state}`,
                              details: [
                                { label: 'Trade', value: j.tradeCategory },
                                { label: 'Collar / Shift', value: `${j.collarType} · ${j.shiftType}` },
                                { label: 'Openings', value: String(j.openingsCount) },
                                { label: 'Wage', value: pt.rawLabel },
                                { label: 'Min Experience', value: `${j.experienceRequired} yrs` },
                                { label: 'Status', value: j.status },
                              ],
                            });
                          } else if (pt.sourceResume) {
                            const r = pt.sourceResume;
                            setSelectedRecordPreview({
                              kind: 'worker',
                              title: r.fullName || r.maskedName || r.resumeCode || 'Worker',
                              subtitle: `${r.resumeCode} · ${r.city}, ${r.state}`,
                              details: [
                                { label: 'Primary Trade', value: r.primaryTrade },
                                { label: 'Collar / Shift', value: `${r.collarType} · ${r.shiftPreference}` },
                                { label: 'Experience', value: `${r.experienceYears} yrs` },
                                { label: 'Expected Wage', value: pt.rawLabel },
                                { label: 'Availability', value: r.availability },
                                { label: 'Trust Badge', value: r.verifiedBadge },
                              ],
                            });
                          }
                        }}
                      />
                    );
                  })}
                </svg>

                {/* Hover Readout Bar */}
                <div className="mt-2 min-h-[34px] px-3 py-1.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg flex items-center justify-between gap-3 text-xs">
                  {hoveredScatterPoint ? (
                    <>
                      <span className="font-semibold text-[var(--text)] truncate">
                        {hoveredScatterPoint.kind === 'job' ? 'Job Offer' : 'Worker'}:{' '}
                        {hoveredScatterPoint.title} ({hoveredScatterPoint.city})
                      </span>
                      <span className="font-mono text-[var(--blue-text)] tabular-nums shrink-0">
                        {hoveredScatterPoint.exp} yrs · {hoveredScatterPoint.rawLabel}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-[var(--text-muted)]">
                        Blue dots: Job Offers · Green dots: Worker Expectations
                      </span>
                      <span className="font-mono text-[var(--text-muted)] tabular-nums">
                        {scatterData.points.length} plotted
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: Regional City Hub Matrix (7 cols) + What-If Simulator (5 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Sortable Regional Matrix */}
            <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[var(--blue-text)]" />
                    Regional City Hub Matrix
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Click column headers to sort · Click any city row to cross-filter
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleExportPowerBiTable('dim_cities')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
              </div>

              {cityMatrix.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                  No city records match the active slicers.
                </p>
              ) : (
                <div className="gc-table-scroll">
                  <table className="w-full min-w-[560px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                        {(
                          [
                            { key: 'city', label: 'City Hub', align: 'left' },
                            { key: 'employers', label: 'Employers', align: 'right' },
                            { key: 'openSeats', label: 'Seats', align: 'right' },
                            { key: 'workers', label: 'Workers', align: 'right' },
                            { key: 'verifiedPct', label: 'Verified', align: 'right' },
                            { key: 'medianWage', label: 'Med ₹/Mo', align: 'right' },
                            { key: 'ratio', label: 'Ratio', align: 'right' },
                          ] as const
                        ).map((col) => (
                          <th key={col.key} className={`pb-2 font-semibold text-${col.align}`}>
                            <button
                              type="button"
                              onClick={() => handleToggleCitySort(col.key)}
                              className="inline-flex items-center gap-1 hover:text-[var(--text)] whitespace-nowrap"
                            >
                              {col.label}
                              <ArrowDownUp className="w-3 h-3 opacity-60" />
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {cityMatrix.map((c) => {
                        const isSelected = cityFilter.toLowerCase() === c.city.toLowerCase();
                        return (
                          <tr
                            key={c.city}
                            onClick={() =>
                              setCityFilter((prev) =>
                                prev.toLowerCase() === c.city.toLowerCase() ? 'all' : c.city
                              )
                            }
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-[var(--blue-tint)]' : 'hover:bg-[var(--surface-2)]'
                            }`}
                          >
                            <td className="py-2.5 font-semibold text-[var(--text)]">{c.city}</td>
                            <td className="py-2.5 text-right font-mono tabular-nums text-[var(--text)]">
                              {c.employers}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums text-[var(--blue-text)] font-semibold">
                              {c.openSeats}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums text-[var(--green-text)] font-semibold">
                              {c.workers}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums text-[var(--text)]">
                              {c.verifiedPct !== null ? `${c.verifiedPct}%` : 'N/A'}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums text-[var(--text)]">
                              {c.medianWage !== null
                                ? `₹${c.medianWage.toLocaleString('en-IN')}`
                                : 'N/A'}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                              {c.ratio !== null ? `${c.ratio}x` : 'N/A'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Interactive What-If Simulator */}
            <div className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="border-b border-[var(--border)] pb-3">
                <h3 className="font-display text-base font-bold text-[var(--text)]">
                  What-If Workforce & Payroll Simulator
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Model seat fill targets and wage adjustments on the active filtered slice
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-[var(--text)]">Target Seat Fill Rate</span>
                    <span className="font-mono font-semibold text-[var(--blue-text)] tabular-nums">
                      {simTargetFillPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={simTargetFillPct}
                    onChange={(e) => setSimTargetFillPct(Number(e.target.value))}
                    className="w-full accent-[var(--blue-fill)]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-[var(--text)]">Wage Offer Adjustment</span>
                    <span className="font-mono font-semibold text-[var(--blue-text)] tabular-nums">
                      {simWageAdjustPct >= 0 ? `+${simWageAdjustPct}%` : `${simWageAdjustPct}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-15}
                    max={25}
                    step={1}
                    value={simWageAdjustPct}
                    onChange={(e) => setSimWageAdjustPct(Number(e.target.value))}
                    className="w-full accent-[var(--blue-fill)]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-[var(--text)]">KYC Verification Boost</span>
                    <span className="font-mono font-semibold text-[var(--green-text)] tabular-nums">
                      +{simVerifyBoostPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={5}
                    value={simVerifyBoostPct}
                    onChange={(e) => setSimVerifyBoostPct(Number(e.target.value))}
                    className="w-full accent-[var(--green-fill)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--border)]">
                <div className="p-3 rounded-lg bg-[var(--surface-2)] border border-[var(--border)]">
                  <p className="text-[11px] text-[var(--text-muted)]">Projected Placements</p>
                  <p className="font-display text-lg font-bold text-[var(--text)] tabular-nums mt-0.5">
                    {simulation.projectedHires}{' '}
                    <span className="text-xs font-normal text-[var(--text-muted)]">
                      / {pluralize(metrics.totalOpenSeats, 'seat')}
                    </span>
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[var(--surface-2)] border border-[var(--border)]">
                  <p className="text-[11px] text-[var(--text-muted)]">Projected Conversion</p>
                  <p className="font-display text-lg font-bold text-[var(--green-text)] tabular-nums mt-0.5">
                    {simulation.projectedConversion !== null
                      ? `${simulation.projectedConversion}%`
                      : 'N/A'}
                  </p>
                </div>
                <div className="col-span-2 p-3 rounded-lg bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 flex items-center justify-between">
                  <div>
                    <p className="text-[11px] text-[var(--blue-text)] font-medium">
                      Est. Monthly Payroll ({pluralize(simulation.projectedHires, 'hire')} @{' '}
                      {simulation.adjustedWage > 0
                        ? `₹${simulation.adjustedWage.toLocaleString('en-IN')}`
                        : 'N/A'}
                      )
                    </p>
                    <p className="font-display text-lg font-bold text-[var(--text)] tabular-nums mt-0.5">
                      {simulation.baseWage > 0
                        ? `₹${simulation.monthlyPayroll.toLocaleString('en-IN')}/mo`
                        : 'N/A'}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-[var(--blue-text)] tabular-nums">
                    {simulation.baseWage > 0
                      ? `${simulation.payrollDelta >= 0 ? '+' : ''}₹${simulation.payrollDelta.toLocaleString('en-IN')}`
                      : 'N/A'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Drill-Through Record Inspector */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                  <Database className="w-4 h-4 text-[var(--blue-text)]" />
                  Live Drill-Through Record Explorer
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Underlying records matching your active BI slicers and chart selections
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
                  {(
                    [
                      { id: 'workers', label: `Workers (${drillRows.workers.length})` },
                      { id: 'jobs', label: `Jobs (${drillRows.jobs.length})` },
                      { id: 'applications', label: `Apps (${drillRows.applications.length})` },
                      { id: 'claims', label: `Claims (${drillRows.claims.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDrillTab(t.id)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                        drillTab === t.id
                          ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleExportDrillSlice}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Slice CSV
                </button>
              </div>
            </div>

            {selectedRecordPreview && (
              <div className="p-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-[var(--text)]">{selectedRecordPreview.title}</p>
                    <p className="text-xs text-[var(--text-muted)]">{selectedRecordPreview.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedRecordPreview(null)}
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] rounded"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                  {selectedRecordPreview.details.map((d) => (
                    <div key={d.label}>
                      <p className="text-[var(--text-muted)]">{d.label}</p>
                      <p className="font-semibold text-[var(--text)] mt-0.5 tabular-nums">{d.value}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={drillSearch}
                  onChange={(e) => setDrillSearch(e.target.value)}
                  placeholder={`Search filtered ${drillTab}...`}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  onNavigateTab(
                    'database',
                    drillTab === 'workers'
                      ? 'employees'
                      : drillTab === 'jobs'
                        ? 'jobs'
                        : drillTab === 'applications'
                          ? 'applications'
                          : 'employers'
                  )
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
              >
                Open Full Master Directory <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="gc-table-scroll">
              {drillTab === 'workers' && (
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                      <th className="pb-2 font-semibold">Worker</th>
                      <th className="pb-2 font-semibold">Trade</th>
                      <th className="pb-2 font-semibold">City</th>
                      <th className="pb-2 font-semibold text-right">Exp</th>
                      <th className="pb-2 font-semibold text-right">Expected Wage</th>
                      <th className="pb-2 font-semibold text-right">Trust</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {drillRows.workers.slice(0, 15).map((r) => (
                      <tr key={r.candidateId} className="hover:bg-[var(--surface-2)]">
                        <td className="py-2 font-semibold text-[var(--text)]">
                          {r.fullName || r.maskedName || r.resumeCode}{' '}
                          <span className="font-mono text-[11px] font-normal text-[var(--text-muted)]">
                            · {r.resumeCode}
                          </span>
                        </td>
                        <td className="py-2 text-[var(--text)]">
                          {r.primaryTrade} · {r.collarType === 'blue' ? 'Blue' : 'Grey'}
                        </td>
                        <td className="py-2 text-[var(--text-muted)]">{r.city}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-[var(--text)]">
                          {r.experienceYears}y
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums text-[var(--text)]">
                          ₹{r.expectedWage.toLocaleString('en-IN')}/{r.wagePeriod === 'hourly' ? 'hr' : 'mo'}
                        </td>
                        <td className="py-2 text-right font-semibold">
                          <span
                            className={
                              r.verifiedBadge === 'verified'
                                ? 'text-[var(--green-text)]'
                                : r.verifiedBadge === 'pending'
                                  ? 'text-[var(--amber)]'
                                  : 'text-[var(--text-muted)]'
                            }
                          >
                            {r.verifiedBadge}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {drillRows.workers.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                          No workers match this slice.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {drillTab === 'jobs' && (
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                      <th className="pb-2 font-semibold">Role / Company</th>
                      <th className="pb-2 font-semibold">Trade & Shift</th>
                      <th className="pb-2 font-semibold">City</th>
                      <th className="pb-2 font-semibold text-right">Seats</th>
                      <th className="pb-2 font-semibold text-right">Offered Wage</th>
                      <th className="pb-2 font-semibold text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {drillRows.jobs.slice(0, 15).map((j) => (
                      <tr key={j.id} className="hover:bg-[var(--surface-2)]">
                        <td className="py-2 font-semibold text-[var(--text)]">
                          {j.title}{' '}
                          <span className="font-normal text-[var(--text-muted)]">· {j.companyName}</span>
                        </td>
                        <td className="py-2 text-[var(--text)]">
                          {j.tradeCategory} · {j.shiftType}
                        </td>
                        <td className="py-2 text-[var(--text-muted)]">{j.city}</td>
                        <td className="py-2 text-right font-mono tabular-nums font-semibold text-[var(--blue-text)]">
                          {j.openingsCount}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums text-[var(--text)]">
                          ₹{j.wageAmount.toLocaleString('en-IN')}/{j.wagePeriod === 'hourly' ? 'hr' : 'mo'}
                        </td>
                        <td className="py-2 text-right font-semibold text-[var(--text)]">{j.status}</td>
                      </tr>
                    ))}
                    {drillRows.jobs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                          No jobs match this slice.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {drillTab === 'applications' && (
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                      <th className="pb-2 font-semibold">Candidate</th>
                      <th className="pb-2 font-semibold">Trade</th>
                      <th className="pb-2 font-semibold">Job & Company</th>
                      <th className="pb-2 font-semibold text-right">Verified</th>
                      <th className="pb-2 font-semibold text-right">Stage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {drillRows.applications.slice(0, 15).map((a) => (
                      <tr key={a.id} className="hover:bg-[var(--surface-2)]">
                        <td className="py-2 font-semibold text-[var(--text)]">{a.candidateName}</td>
                        <td className="py-2 text-[var(--text)]">{a.candidateTrade}</td>
                        <td className="py-2 text-[var(--text-muted)]">
                          {a.jobTitle} · {a.companyName}
                        </td>
                        <td className="py-2 text-right font-semibold">
                          {a.candidateVerified ? (
                            <span className="text-[var(--green-text)]">Verified</span>
                          ) : (
                            <span className="text-[var(--text-muted)]">Pending</span>
                          )}
                        </td>
                        <td className="py-2 text-right font-mono font-semibold text-[var(--blue-text)]">
                          {a.status}
                        </td>
                      </tr>
                    ))}
                    {drillRows.applications.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-[var(--text-muted)]">
                          No applications match this slice.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {drillTab === 'claims' && (
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                      <th className="pb-2 font-semibold">Employer & Role</th>
                      <th className="pb-2 font-semibold">Original Candidate</th>
                      <th className="pb-2 font-semibold">Reason</th>
                      <th className="pb-2 font-semibold text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {drillRows.claims.slice(0, 15).map((c) => (
                      <tr key={c.id} className="hover:bg-[var(--surface-2)]">
                        <td className="py-2 font-semibold text-[var(--text)]">
                          {c.companyName} · {c.jobTitle}
                        </td>
                        <td className="py-2 text-[var(--text)]">{c.originalCandidateName}</td>
                        <td className="py-2 text-[var(--text-muted)]">{c.reason.replace(/_/g, ' ')}</td>
                        <td className="py-2 text-right font-semibold text-[var(--blue-text)]">{c.status}</td>
                      </tr>
                    ))}
                    {drillRows.claims.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-[var(--text-muted)]">
                          No replacement claims match this slice.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODE 2: POWER BI CONNECT, LIVE EMBED & STAR SCHEMA EXPORT           */}
      {/* =================================================================== */}
      {studioMode === 'powerbi' && (
        <div className="space-y-6">
          {/* Live Power BI Report Embed Workspace */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text)]">
                  Embed Live Microsoft Power BI Report
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Paste your Power BI Publish-to-Web link or Secure Embed URL (app.powerbi.com) to view and interact inside GoConnect
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={pbiHeight}
                  onChange={(e) => setPbiHeight(Number(e.target.value) as 560 | 680 | 840)}
                  className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value={560}>Compact (560px)</option>
                  <option value={680}>Standard (680px)</option>
                  <option value={840}>Tall (840px)</option>
                </select>
                {activePowerBiReport && (
                  <button
                    type="button"
                    onClick={() => setPbiFullscreen((p) => !p)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)] whitespace-nowrap"
                  >
                    {pbiFullscreen ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5" /> Exit Full Height
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5" /> Expand Canvas
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={handleAddPowerBiReport} className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-3">
                <input
                  type="text"
                  value={pbiNameInput}
                  onChange={(e) => setPbiNameInput(e.target.value)}
                  placeholder="Report name (e.g. Executive P&L)"
                  className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
                />
              </div>
              <div className="md:col-span-7">
                <input
                  type="url"
                  value={pbiUrlInput}
                  onChange={(e) => setPbiUrlInput(e.target.value)}
                  placeholder="https://app.powerbi.com/view?r=... or https://app.powerbi.com/reportEmbed?reportId=..."
                  className="w-full px-3 py-2 text-xs font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Connect Report
                </button>
              </div>
            </form>

            {pbiError && (
              <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/40 rounded-lg text-xs text-[var(--danger)]">
                {pbiError}
              </div>
            )}

            {savedReports.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {savedReports.map((rep) => (
                  <div
                    key={rep.id}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs ${
                      activePowerBiReport?.id === rep.id
                        ? 'bg-[var(--blue-tint)] border-[var(--blue-text)]/40 text-[var(--blue-text)] font-semibold'
                        : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveReportId(rep.id)}
                      className="whitespace-nowrap"
                    >
                      {rep.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemovePowerBiReport(rep.id)}
                      aria-label={`Remove ${rep.name}`}
                      className="text-[var(--text-muted)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {activePowerBiReport ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>
                    Showing: <strong className="text-[var(--text)]">{activePowerBiReport.name}</strong> ·{' '}
                    {activePowerBiReport.mode === 'publish_to_web'
                      ? 'Public Publish-to-Web Embed'
                      : 'Microsoft Organizational Embed'}
                  </span>
                  {sanitizeSafeHttpUrl(activePowerBiReport.embedUrl) && (
                    <a
                      href={sanitizeSafeHttpUrl(activePowerBiReport.embedUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[var(--blue-text)] font-semibold hover:underline"
                    >
                      Open in Power BI <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
                <div className="border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--surface-2)]">
                  {sanitizeSafeHttpUrl(activePowerBiReport.embedUrl) ? (
                    <iframe
                      title={activePowerBiReport.name}
                      src={sanitizeSafeHttpUrl(activePowerBiReport.embedUrl)}
                      style={{ height: pbiFullscreen ? '82vh' : `${pbiHeight}px` }}
                      className="w-full border-0"
                      sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allowFullScreen
                    />
                  ) : (
                    <div className="p-6 text-sm text-[var(--text-muted)]">
                      Invalid report URL. Please provide an https:// Power BI embed link.
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-8 bg-[var(--surface-2)] border border-dashed border-[var(--border)] rounded-xl text-center space-y-2">
                <p className="text-sm font-semibold text-[var(--text)]">
                  No Power BI report embedded yet
                </p>
                <p className="text-xs text-[var(--text-muted)] max-w-xl mx-auto">
                  In Power BI Service, open any report and choose{' '}
                  <strong>File → Embed report → Publish to web</strong> (or{' '}
                  <strong>Website or portal</strong>), then paste the URL above to render your live Power BI visuals right here.
                </p>
              </div>
            )}
          </div>

          {/* Star-Schema Export & Google Sheets Bridge */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="border-b border-[var(--border)] pb-3">
                <h3 className="font-display text-base font-bold text-[var(--text)]">
                  Power BI Star-Schema Dataset Exporter
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Download pre-normalized Fact & Dimension tables ready for Power BI Desktop relationships
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    {
                      id: 'fact_applications',
                      title: 'fact_applications.csv',
                      desc: `${applications.length} pipeline events with JobKey, EmployerKey, CandidateKey`,
                    },
                    {
                      id: 'dim_jobs',
                      title: 'dim_jobs.csv',
                      desc: `${jobs.length} shift postings with normalized monthly INR wages`,
                    },
                    {
                      id: 'dim_workforce',
                      title: 'dim_workforce.csv',
                      desc: `${resumes.length} worker digital resumes & verification states`,
                    },
                    {
                      id: 'dim_employers',
                      title: 'dim_employers.csv',
                      desc: `${employers.length} companies with 30-day replacement enrollment`,
                    },
                    {
                      id: 'dim_cities',
                      title: 'dim_cities.csv',
                      desc: `${cityMatrix.length} city hub rollups & supply-to-seat ratios`,
                    },
                    {
                      id: 'star_json',
                      title: 'goconnect_powerbi_star_schema.json',
                      desc: 'Complete multi-table JSON bundle for Power Query M',
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleExportPowerBiTable(item.id)}
                    className="p-3.5 text-left bg-[var(--bg)] border border-[var(--border)] rounded-xl hover:bg-[var(--surface-2)] hover:border-[var(--blue-text)]/50 transition-colors flex items-start justify-between gap-3"
                  >
                    <div>
                      <p className="font-mono text-xs font-semibold text-[var(--text)]">{item.title}</p>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1">{item.desc}</p>
                    </div>
                    <Download className="w-4 h-4 text-[var(--blue-text)] shrink-0 mt-0.5" />
                  </button>
                ))}
              </div>

              <div className="p-3.5 bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5">
                    <FileSpreadsheet className="w-4 h-4 text-[var(--blue-text)]" />
                    Automated Refresh via Google Sheets Connector
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Sync GoConnect tables to Google Sheets in the Workspace tab, then use Power BI Desktop&apos;s built-in Google Sheets connector for scheduled refreshes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab('workspace')}
                  className="px-3 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg whitespace-nowrap shrink-0"
                >
                  Open Google Sheets Sync
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <h3 className="font-display text-base font-bold text-[var(--text)]">
                  Power Query M Template
                </h3>
                <button
                  type="button"
                  onClick={handleCopyMQuery}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[var(--blue-text)] hover:bg-[var(--blue-tint)] rounded-md"
                >
                  {copiedMQuery ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy M Script
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 bg-[#0B1220] text-[#E6EDF7] border border-[var(--border)] rounded-lg text-[11px] font-mono overflow-x-auto leading-relaxed">
                {powerQueryMScript}
              </pre>
              <p className="text-[11px] text-[var(--text-muted)]">
                Link <span className="font-mono">JobKey</span>, <span className="font-mono">EmployerKey</span>, and{' '}
                <span className="font-mono">CandidateKey</span> in Power BI&apos;s Model View for instant cross-filtering.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODE 3: AI BI ANALYST (GEMINI EXECUTIVE BRIEFING ON LIVE SLICE)      */}
      {/* =================================================================== */}
      {studioMode === 'analyst' && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                <Bot className="w-4 h-4 text-[var(--blue-text)]" />
                Executive BI Analyst (Grounded in Active Metrics)
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Ask questions about wage gaps, trade shortages, conversion drop-offs, and regional hubs using anonymized aggregate numbers
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStudioMode('studio')}
              className="text-xs font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
            >
              Adjust Slicers in BI Studio
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              'Diagnose our biggest hiring pipeline bottleneck right now',
              'Which trades have the sharpest worker shortage or wage mismatch?',
              'Give 3 concrete actions to improve seat fill rate and trust score',
            ].map((q) => (
              <button
                key={q}
                type="button"
                disabled={analystBusy}
                onClick={() => handleAskBiAnalyst(q)}
                className="px-3 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--surface-2)] hover:bg-[var(--blue-tint)] hover:text-[var(--blue-text)] border border-[var(--border)] rounded-lg transition-colors"
              >
                {q}
              </button>
            ))}
          </div>

          {analystError && (
            <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/40 rounded-lg text-xs text-[var(--danger)]">
              {analystError}
            </div>
          )}

          <div className="space-y-3 max-h-[380px] overflow-y-auto p-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl">
            {analystHistory.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                Select a quick executive prompt above or type a custom BI question below.
              </p>
            ) : (
              analystHistory.map((turn, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                    turn.role === 'user'
                      ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] ml-8'
                      : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] mr-8'
                  }`}
                >
                  {turn.text}
                </div>
              ))
            )}
            {analystBusy && (
              <div className="inline-flex items-center gap-2 text-xs text-[var(--text-muted)] px-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--blue-text)]" />
                Analyzing live marketplace metrics...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAskBiAnalyst();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={analystQuestion}
              onChange={(e) => setAnalystQuestion(e.target.value)}
              placeholder="Ask about trade shortages, city supply ratios, wage spreads, or conversion..."
              className="flex-1 px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
            />
            <button
              type="submit"
              disabled={analystBusy || !analystQuestion.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Analyze
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
