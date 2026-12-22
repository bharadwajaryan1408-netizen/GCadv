import { DigitalResume, JobPost, MatchFactorDebugEntry, MatchWeightsConfig } from '../types/hiring';

export type MatchBand = 'strong' | 'good' | 'low' | 'new';

export const DEFAULT_MATCH_WEIGHTS: Omit<MatchWeightsConfig, 'id' | 'updatedByUid' | 'updatedAt'> = {
  skillsTrade: 40,
  location: 20,
  experience: 15,
  salaryFit: 10,
  availabilityShift: 5,
  verification: 5,
  language: 5,
};

export const REFUND_POLICY_LINE =
  'If the phone number is unreachable or switched off within 48 hours of unlock, you receive an automatic 1 credit / fee refund.';

/**
 * Deterministically masks a full name for public candidate previews.
 * Examples:
 * - "Rahul Kumar" -> "Ra••• K••••"
 * - "Anita"       -> "An•••"
 * - "R K Verma"   -> "R• K• Ve•••"
 */
export function maskName(rawName: string | null | undefined): string {
  const cleaned = String(rawName || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return 'Wo••••';

  return cleaned
    .split(' ')
    .filter(Boolean)
    .slice(0, 4)
    .map((part) => {
      if (part.includes('•')) return part;
      if (part.length <= 1) return `${part}•`;
      if (part.length === 2) return `${part[0]}•`;
      const visibleCount = part.length >= 4 ? 2 : 1;
      const visible = part.slice(0, visibleCount);
      const maskedCount = Math.min(5, Math.max(2, part.length - visibleCount));
      return `${visible}${'•'.repeat(maskedCount)}`;
    })
    .join(' ');
}

export function getPublicCandidateName(
  resume: Pick<DigitalResume, 'maskedName' | 'fullName'> | null | undefined,
  unlockedFullName?: string | null,
  isUnlocked?: boolean
): string {
  if (isUnlocked) {
    if (unlockedFullName && unlockedFullName.trim()) return unlockedFullName.trim();
    if (resume?.fullName && resume.fullName.trim() && !resume.fullName.includes('•')) {
      return resume.fullName.trim();
    }
  }
  if (resume?.maskedName && resume.maskedName.trim()) return resume.maskedName.trim();
  return maskName(resume?.fullName);
}

export function getApplicationDisplayName(
  app: { maskedName?: string; candidateName?: string },
  unlockedFullName?: string | null,
  isUnlocked?: boolean
): string {
  if (isUnlocked) {
    if (unlockedFullName && unlockedFullName.trim()) return unlockedFullName.trim();
    if (app.candidateName && app.candidateName.trim() && !app.candidateName.includes('•')) {
      return app.candidateName.trim();
    }
  }
  if (app.maskedName && app.maskedName.trim()) return app.maskedName.trim();
  return maskName(app.candidateName);
}

export function getMatchBand(score: number | null | undefined): {
  band: MatchBand;
  label: string;
  strokeVar: string;
  textClass: string;
  badgeClass: string;
} {
  if (score === null || score === undefined || Number.isNaN(Number(score))) {
    return {
      band: 'new',
      label: 'New profile',
      strokeVar: 'var(--border)',
      textClass: 'text-[var(--text-muted)]',
      badgeClass: 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]',
    };
  }
  const n = Math.round(Number(score));
  if (n >= 75) {
    return {
      band: 'strong',
      label: 'Strong',
      strokeVar: 'var(--green-fill)',
      textClass: 'text-[var(--green-text)]',
      badgeClass: 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35',
    };
  }
  if (n >= 50) {
    return {
      band: 'good',
      label: 'Good',
      strokeVar: 'var(--blue-fill)',
      textClass: 'text-[var(--blue-text)]',
      badgeClass: 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)]/35',
    };
  }
  return {
    band: 'low',
    label: 'Low',
    strokeVar: 'var(--amber)',
    textClass: 'text-[var(--amber)]',
    badgeClass: 'bg-[var(--amber-tint)] text-[var(--amber)] border-[var(--amber)]/35',
  };
}

function toMonthlyWage(amount: number | undefined, period: 'hourly' | 'monthly' | undefined): number | null {
  if (!amount || amount <= 0) return null;
  return period === 'hourly' ? amount * 8 * 26 : amount;
}

function normalizeCity(value: string | undefined): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
}

export function sanitizeMatchWeights(
  input?: Partial<Omit<MatchWeightsConfig, 'id' | 'updatedByUid' | 'updatedAt'>> | null
): Omit<MatchWeightsConfig, 'id' | 'updatedByUid' | 'updatedAt'> {
  const num = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : fallback;
  };
  return {
    skillsTrade: num(input?.skillsTrade, DEFAULT_MATCH_WEIGHTS.skillsTrade),
    location: num(input?.location, DEFAULT_MATCH_WEIGHTS.location),
    experience: num(input?.experience, DEFAULT_MATCH_WEIGHTS.experience),
    salaryFit: num(input?.salaryFit, DEFAULT_MATCH_WEIGHTS.salaryFit),
    availabilityShift: num(input?.availabilityShift, DEFAULT_MATCH_WEIGHTS.availabilityShift),
    verification: num(input?.verification, DEFAULT_MATCH_WEIGHTS.verification),
    language: num(input?.language, DEFAULT_MATCH_WEIGHTS.language),
  };
}

/**
 * Pure non-discriminatory job-candidate match computation.
 * - Never inspects gender, age, religion, caste, or marital status.
 * - Skips factors where data is missing and renormalizes remaining weights.
 * - Returns null (displaying "New profile") when fewer than 3 factors have data.
 */
export function computeMatchScore(
  resume: Partial<DigitalResume>,
  job: Partial<JobPost>,
  rawWeights?: Partial<Omit<MatchWeightsConfig, 'id' | 'updatedByUid' | 'updatedAt'>> | null
): {
  matchScore: number | null;
  factorsUsed: number;
  entries: MatchFactorDebugEntry[];
  breakdownSummary: string;
} {
  const w = sanitizeMatchWeights(rawWeights);
  const entries: MatchFactorDebugEntry[] = [];

  // 1. Skills & Trade (40%)
  const jobTrade = String(job.tradeCategory || '').trim().toLowerCase();
  const candTrade = String(resume.primaryTrade || '').trim().toLowerCase();
  const jobSkills = Array.isArray(job.requiredSkills)
    ? job.requiredSkills.map((s) => s.toLowerCase().trim()).filter(Boolean)
    : [];
  const candSkills = Array.isArray(resume.skills)
    ? resume.skills.map((s) => s.toLowerCase().trim()).filter(Boolean)
    : [];
  const hasSkillsData = Boolean((jobTrade || jobSkills.length > 0) && (candTrade || candSkills.length > 0));
  if (hasSkillsData) {
    let tradeScore = 0;
    if (jobTrade && candTrade) {
      if (jobTrade === candTrade) tradeScore = 1;
      else if (jobTrade.includes(candTrade) || candTrade.includes(jobTrade)) tradeScore = 0.8;
      else if (job.collarType && resume.collarType && job.collarType === resume.collarType) tradeScore = 0.45;
      else tradeScore = 0.2;
    } else {
      tradeScore = 0.5;
    }
    let skillScore = tradeScore;
    if (jobSkills.length > 0 && candSkills.length > 0) {
      const matched = jobSkills.filter((js) =>
        candSkills.some((cs) => cs === js || cs.includes(js) || js.includes(cs))
      ).length;
      skillScore = matched / jobSkills.length;
    }
    const raw = Math.round((tradeScore * 0.6 + skillScore * 0.4) * 100);
    entries.push({
      key: 'skillsTrade',
      weight: w.skillsTrade,
      rawScore: raw,
      weightedContribution: 0,
      available: true,
      note: `Trade & ${jobSkills.length} required skills`,
    });
  } else {
    entries.push({
      key: 'skillsTrade',
      weight: w.skillsTrade,
      rawScore: 0,
      weightedContribution: 0,
      available: false,
      note: 'Missing trade or skills',
    });
  }

  // 2. Location (20%)
  const jobCity = normalizeCity(job.city);
  const candCity = normalizeCity(resume.city);
  const jobState = normalizeCity(job.state);
  const candState = normalizeCity(resume.state);
  if (jobCity && candCity) {
    let raw = 30;
    if (jobCity === candCity) raw = 100;
    else if (jobCity.includes(candCity) || candCity.includes(jobCity)) raw = 90;
    else if (jobState && candState && jobState === candState) raw = 65;
    entries.push({
      key: 'location',
      weight: w.location,
      rawScore: raw,
      weightedContribution: 0,
      available: true,
      note: `${resume.city} vs ${job.city}`,
    });
  } else {
    entries.push({
      key: 'location',
      weight: w.location,
      rawScore: 0,
      weightedContribution: 0,
      available: false,
      note: 'Missing city',
    });
  }

  // 3. Experience (15%)
  if (typeof resume.experienceYears === 'number' && typeof job.experienceRequired === 'number') {
    const req = Math.max(0, job.experienceRequired);
    const have = Math.max(0, resume.experienceYears);
    let raw = 100;
    if (req > 0 && have < req) {
      raw = Math.max(25, Math.round((have / req) * 100));
    }
    entries.push({
      key: 'experience',
      weight: w.experience,
      rawScore: raw,
      weightedContribution: 0,
      available: true,
      note: `${have}y vs ${req}y req`,
    });
  } else {
    entries.push({
      key: 'experience',
      weight: w.experience,
      rawScore: 0,
      weightedContribution: 0,
      available: false,
      note: 'Missing experience',
    });
  }

  // 4. Salary Fit (10%)
  const jobMonthly = toMonthlyWage(job.wageAmount, job.wagePeriod);
  const candMonthly = toMonthlyWage(resume.expectedWage, resume.wagePeriod);
  if (jobMonthly && candMonthly) {
    let raw = 100;
    if (candMonthly > jobMonthly) {
      const overRatio = (candMonthly - jobMonthly) / jobMonthly;
      raw = Math.max(15, Math.round(100 - overRatio * 140));
    }
    entries.push({
      key: 'salaryFit',
      weight: w.salaryFit,
      rawScore: raw,
      weightedContribution: 0,
      available: true,
      note: `Worker ₹${candMonthly}/mo vs Job ₹${jobMonthly}/mo`,
    });
  } else {
    entries.push({
      key: 'salaryFit',
      weight: w.salaryFit,
      rawScore: 0,
      weightedContribution: 0,
      available: false,
      note: 'Missing wage expectation or offer',
    });
  }

  // 5. Availability / Shift (5%)
  if (resume.availability && resume.shiftPreference && job.shiftType) {
    const availScore =
      resume.availability === 'immediate' ? 100 : resume.availability === '15_days' ? 75 : 50;
    const shiftScore =
      resume.shiftPreference === 'flexible' || resume.shiftPreference === job.shiftType ? 100 : 40;
    entries.push({
      key: 'availabilityShift',
      weight: w.availabilityShift,
      rawScore: Math.round((availScore + shiftScore) / 2),
      weightedContribution: 0,
      available: true,
      note: `${resume.availability}, ${resume.shiftPreference} vs ${job.shiftType}`,
    });
  } else {
    entries.push({
      key: 'availabilityShift',
      weight: w.availabilityShift,
      rawScore: 0,
      weightedContribution: 0,
      available: false,
      note: 'Missing shift or availability',
    });
  }

  // 6. Verification (5%)
  if (resume.verifiedBadge) {
    const raw =
      resume.verifiedBadge === 'verified' ? 100 : resume.verifiedBadge === 'pending' ? 60 : 25;
    entries.push({
      key: 'verification',
      weight: w.verification,
      rawScore: raw,
      weightedContribution: 0,
      available: true,
      note: resume.verifiedBadge,
    });
  } else {
    entries.push({
      key: 'verification',
      weight: w.verification,
      rawScore: 0,
      weightedContribution: 0,
      available: false,
      note: 'Missing verification state',
    });
  }

  // 7. Language (5%)
  const langs = Array.isArray(resume.languages) ? resume.languages.filter(Boolean) : [];
  if (langs.length > 0) {
    const lowerLangs = langs.map((l) => l.toLowerCase());
    const hasCommonWorkLang =
      lowerLangs.some((l) => l.includes('hindi') || l.includes('english')) || langs.length >= 2;
    const raw = hasCommonWorkLang ? 100 : 75;
    entries.push({
      key: 'language',
      weight: w.language,
      rawScore: raw,
      weightedContribution: 0,
      available: true,
      note: langs.join(', '),
    });
  } else {
    entries.push({
      key: 'language',
      weight: w.language,
      rawScore: 0,
      weightedContribution: 0,
      available: false,
      note: 'Missing languages',
    });
  }

  const activeEntries = entries.filter((e) => e.available && e.weight > 0);
  const factorsUsed = activeEntries.length;

  if (factorsUsed < 3) {
    return {
      matchScore: null,
      factorsUsed,
      entries,
      breakdownSummary: `Insufficient profile data (${factorsUsed}/7 factors present; need >= 3).`,
    };
  }

  const activeWeightSum = activeEntries.reduce((acc, e) => acc + e.weight, 0);
  if (activeWeightSum <= 0) {
    return {
      matchScore: null,
      factorsUsed: 0,
      entries,
      breakdownSummary: 'Match weights are all 0.',
    };
  }

  let total = 0;
  for (const e of entries) {
    if (e.available && e.weight > 0) {
      const normalizedWeight = (e.weight / activeWeightSum) * 100;
      const contrib = (e.rawScore * normalizedWeight) / 100;
      e.weightedContribution = Math.round(contrib * 10) / 10;
      total += contrib;
    }
  }

  const matchScore = Math.max(0, Math.min(100, Math.round(total)));
  const breakdownSummary = entries
    .map((e) => `${e.key}: ${e.available ? `${e.rawScore}/100 (w=${e.weight} -> +${e.weightedContribution})` : 'skipped'}`)
    .join(' | ');

  return {
    matchScore,
    factorsUsed,
    entries,
    breakdownSummary,
  };
}
