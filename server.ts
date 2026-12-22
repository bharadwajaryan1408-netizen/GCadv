import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
const DEFAULT_MATCH_WEIGHTS = {
  skillsTrade: 40,
  location: 20,
  experience: 15,
  salaryFit: 10,
  availabilityShift: 5,
  verification: 5,
  language: 5,
};

const REFUND_POLICY_LINE =
  'If the phone number is unreachable or switched off within 48 hours of unlock, you receive an automatic 1 credit / fee refund.';

function maskName(rawName: string | null | undefined): string {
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

function sanitizeMatchWeights(input?: any): typeof DEFAULT_MATCH_WEIGHTS {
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

function computeMatchScore(
  resume: any,
  job: any,
  rawWeights?: any
): {
  matchScore: number | null;
  factorsUsed: number;
  entries: any[];
  breakdownSummary: string;
} {
  const w = sanitizeMatchWeights(rawWeights);
  const entries: any[] = [];

  // 1. Skills & Trade (40%)
  const jobTrade = String(job.tradeCategory || '').trim().toLowerCase();
  const candTrade = String(resume.primaryTrade || '').trim().toLowerCase();
  const jobSkills = Array.isArray(job.requiredSkills)
    ? job.requiredSkills.map((s: string) => String(s || '').toLowerCase().trim()).filter(Boolean)
    : [];
  const candSkills = Array.isArray(resume.skills)
    ? resume.skills.map((s: string) => String(s || '').toLowerCase().trim()).filter(Boolean)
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
      const matched = jobSkills.filter((js: string) =>
        candSkills.some((cs: string) => cs === js || cs.includes(js) || js.includes(cs))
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
    const lowerLangs = langs.map((l: string) => String(l || '').toLowerCase());
    const hasCommonWorkLang =
      lowerLangs.some((l: string) => l.includes('hindi') || l.includes('english')) || langs.length >= 2;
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const BOOTSTRAPPED_ADMIN_EMAIL = 'bharadwajaryan1408@gmail.com';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

let firebaseConfig: FirebaseAppletConfig = {
  projectId: process.env.VITE_FIREBASE_PROJECT_ID || 'wide-computer-plhpf',
  apiKey: process.env.VITE_FIREBASE_API_KEY || '',
  firestoreDatabaseId: process.env.VITE_FIREBASE_DATABASE_ID || 'ai-studio-b7c81d6e-aabf-4890-8a7f-0ed0af1337f7',
};

try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    firebaseConfig = {
      projectId: raw.projectId || firebaseConfig.projectId,
      apiKey: raw.apiKey || firebaseConfig.apiKey,
      firestoreDatabaseId: raw.firestoreDatabaseId || firebaseConfig.firestoreDatabaseId,
    };
  }
} catch (err) {
  console.warn('Unable to load firebase-applet-config.json, using defaults/environment:', err);
}

interface VerifiedCallerIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
  adminRole: 'super_admin' | 'support_agent' | 'finance';
  role: 'candidate' | 'employer' | 'admin';
  claimsRole: string | null;
}

// ----------------------------------------------------------------------------
// Server-side Security Helpers (Validation, Rate Limiting, Lockout, Token Check)
// ----------------------------------------------------------------------------
const SAFE_HTTP_URL_SCHEMA = z
  .string()
  .trim()
  .max(400)
  .refine((val) => {
    if (!val) return true;
    try {
      const u = new URL(val);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'URL must start with http:// or https://');

const DOC_ID_SCHEMA = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid identifier format.');

const OPTIONAL_DOC_ID_SCHEMA = z
  .string()
  .trim()
  .max(128)
  .refine((v) => !v || /^[A-Za-z0-9_-]+$/.test(v), 'Invalid identifier format.')
  .optional();

const aiSearchBodySchema = z.object({
  query: z.string().trim().min(2, 'Please enter a search query of at least 2 characters.').max(300),
  mode: z.enum(['jobs', 'resumes']).optional().default('jobs'),
  items: z.array(z.record(z.string(), z.unknown())).max(50).optional().default([]),
});

const aiDecisionBodySchema = z.object({
  preset: z
    .enum(['candidate_screening', 'claim_triage', 'custom'])
    .optional()
    .default('candidate_screening'),
  inputText: z
    .string()
    .trim()
    .min(10, 'Please provide at least 10 characters of context to evaluate.')
    .max(6000),
  customQuestions: z
    .object({
      yesNoQuestion: z.string().trim().max(500).optional(),
      choiceQuestion: z.string().trim().max(500).optional(),
      choiceOptions: z.record(z.string(), z.string().max(300)).optional(),
      scoreQuestion: z.string().trim().max(500).optional(),
      scoreLevels: z.array(z.string().max(120)).max(10).optional(),
    })
    .optional(),
});

const aiEmbedSearchBodySchema = z.object({
  target: z.enum(['jobs', 'resumes']).optional().default('jobs'),
  queryText: z.string().trim().max(2000).optional().default(''),
  mediaBase64: z.string().trim().max(12_000_000).optional().default(''),
  mediaMimeType: z
    .string()
    .trim()
    .max(100)
    .refine((v) => !v || /^(image|audio)\/[a-zA-Z0-9.+-]+$/.test(v), 'Unsupported media MIME type.')
    .optional()
    .default(''),
  items: z.array(z.record(z.string(), z.unknown())).max(30).optional().default([]),
});

const aiAnalyzeDocBodySchema = z.object({
  fileName: z.string().trim().min(1).max(160).optional().default('document'),
  mimeType: z
    .string()
    .trim()
    .min(3)
    .max(120)
    .regex(/^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/, 'Invalid file MIME type.'),
  dataBase64: z.string().trim().min(4, 'File data is required.').max(14_000_000),
  question: z.string().trim().max(1000).optional(),
});

const aiChatBodySchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty.').max(4000),
  portalRole: z.enum(['candidate', 'employer', 'admin']).optional(),
  model: z.enum(['gemini-4-hydrogen', 'gemini-3.5-flash-lite']).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'model']).optional(),
        text: z.string().max(4000).optional(),
        parts: z.array(z.unknown()).optional(),
      }).passthrough()
    )
    .max(40)
    .optional()
    .default([]),
});

const aiTranscribeBodySchema = z.object({
  audioBase64: z.string().trim().min(4, 'No audio recording received to transcribe.').max(14_000_000),
  mimeType: z
    .string()
    .trim()
    .max(100)
    .refine((v) => !v || /^audio\/[a-zA-Z0-9.+-]+(?:;.*)?$/.test(v), 'Unsupported audio MIME type.')
    .optional()
    .default('audio/webm'),
  languageCode: z
    .string()
    .trim()
    .max(16)
    .regex(/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,4})?$/)
    .optional()
    .default('en-IN'),
});

const supportAiChatBodySchema = z.object({
  message: z.string().trim().max(1500).optional().default(''),
  language: z.string().trim().max(16).optional(),
  domain: z.enum(['candidate', 'employer']).optional(),
  sessionId: OPTIONAL_DOC_ID_SCHEMA,
  history: z
    .array(
      z.object({
        sender: z.string().max(40).optional(),
        text: z.string().max(2000).optional(),
      })
    )
    .max(40)
    .optional()
    .default([]),
  imageBase64: z.string().trim().max(8_000_000).optional().default(''),
  imageMimeType: z
    .string()
    .trim()
    .max(64)
    .refine((v) => !v || ['image/png', 'image/jpeg', 'image/webp'].includes(v), 'Only PNG, JPEG, or WebP screenshots are supported.')
    .optional()
    .default(''),
  context: z
    .object({
      currentPage: z.string().max(120).optional(),
      role: z.string().max(40).optional(),
      plan: z.string().max(80).optional(),
      lastError: z.string().max(500).optional(),
      userPhone: z.string().max(32).optional(),
    })
    .optional(),
});

const syncPreviewBodySchema = z
  .object({
    candidateId: OPTIONAL_DOC_ID_SCHEMA,
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(100),
    email: z
      .string()
      .trim()
      .max(160)
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Please enter a valid email address.')
      .optional(),
    phone: z
      .string()
      .trim()
      .max(24)
      .refine((v) => !v || /^[+\d\s()-]{7,24}$/.test(v), 'Please enter a valid phone number.')
      .optional(),
    whatsapp: z
      .string()
      .trim()
      .max(24)
      .refine((v) => !v || /^[+\d\s()-]{7,24}$/.test(v), 'Please enter a valid WhatsApp number.')
      .optional(),
    streetAddress: z.string().trim().max(240).optional(),
    area: z.string().trim().max(120).optional(),
    city: z.string().trim().max(80).optional(),
    resumePdfUrl: SAFE_HTTP_URL_SCHEMA.optional(),
    resumePdfName: z.string().trim().max(120).optional(),
  })
  .passthrough();

const applicationSubmitBodySchema = z.object({
  jobId: DOC_ID_SCHEMA,
  coverNote: z.string().trim().max(600).optional().default(''),
  screeningAnswers: z.array(z.string().trim().max(240)).max(6).optional().default([]),
  candidateId: OPTIONAL_DOC_ID_SCHEMA,
});

const recalculateMatchesBodySchema = z.object({
  jobId: DOC_ID_SCHEMA,
});

const unlockQuoteBodySchema = z.object({
  workerId: DOC_ID_SCHEMA,
  applicationId: OPTIONAL_DOC_ID_SCHEMA,
});

const unlockCandidateBodySchema = z.object({
  workerId: DOC_ID_SCHEMA,
  applicationId: OPTIONAL_DOC_ID_SCHEMA,
  employerName: z.string().trim().max(120).optional(),
});

function parseBody<T extends z.ZodTypeAny>(
  schema: T,
  rawBody: unknown,
  res: express.Response
): z.infer<T> | null {
  const result = schema.safeParse(rawBody ?? {});
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const field = firstIssue?.path?.length ? firstIssue.path.join('.') : 'input';
    res.status(400).json({
      error: firstIssue?.message || `Invalid ${field} provided.`,
      field,
    });
    return null;
  }
  return result.data;
}

interface RateBucket {
  timestamps: number[];
}

const apiRateBuckets = new Map<string, RateBucket>();
const failedAuthLockouts = new Map<string, { failures: number; lockedUntil: number }>();

const RATE_CLEANUP_TIMER = setInterval(() => {
  const now = Date.now();
  for (const [k, b] of apiRateBuckets.entries()) {
    b.timestamps = b.timestamps.filter((t) => now - t < 15 * 60_000);
    if (b.timestamps.length === 0) apiRateBuckets.delete(k);
  }
  for (const [k, rec] of failedAuthLockouts.entries()) {
    if (rec.lockedUntil > 0 && rec.lockedUntil < now) {
      failedAuthLockouts.delete(k);
    }
  }
}, 5 * 60_000);
RATE_CLEANUP_TIMER.unref();

function getClientIp(req: express.Request | http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const firstFwd = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : '';
  return (firstFwd || req.socket?.remoteAddress || 'unknown').trim().slice(0, 64);
}

function checkWindowRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSecs: number } {
  const now = Date.now();
  const existing = apiRateBuckets.get(key) ?? { timestamps: [] };
  existing.timestamps = existing.timestamps.filter((ts) => now - ts < windowMs);
  if (existing.timestamps.length >= maxRequests) {
    const oldest = existing.timestamps[0] ?? now;
    const retryAfterSecs = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    apiRateBuckets.set(key, existing);
    return { allowed: false, retryAfterSecs };
  }
  existing.timestamps.push(now);
  apiRateBuckets.set(key, existing);
  return { allowed: true, retryAfterSecs: 0 };
}

function enforceRateLimit(
  req: express.Request,
  res: express.Response,
  scope: string,
  maxRequests: number,
  windowMs: number,
  uid?: string
): boolean {
  const ip = getClientIp(req);
  const ipCheck = checkWindowRateLimit(`${scope}:ip:${ip}`, maxRequests, windowMs);
  if (!ipCheck.allowed) {
    res.setHeader('Retry-After', String(ipCheck.retryAfterSecs));
    res.status(429).json({
      error: `Too many requests. Please wait ${ipCheck.retryAfterSecs} seconds and try again.`,
    });
    return false;
  }
  if (uid) {
    const userCheck = checkWindowRateLimit(`${scope}:uid:${uid}`, maxRequests, windowMs);
    if (!userCheck.allowed) {
      res.setHeader('Retry-After', String(userCheck.retryAfterSecs));
      res.status(429).json({
        error: `Too many requests. Please wait ${userCheck.retryAfterSecs} seconds and try again.`,
      });
      return false;
    }
  }
  return true;
}

const AUTH_MAX_FAILED_ATTEMPTS = 10;
const AUTH_LOCKOUT_MS = 15 * 60_000;

function isAuthLockedOut(ip: string): { locked: boolean; retryAfterSecs: number } {
  const rec = failedAuthLockouts.get(ip);
  if (!rec) return { locked: false, retryAfterSecs: 0 };
  const now = Date.now();
  if (rec.lockedUntil > now) {
    return { locked: true, retryAfterSecs: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000)) };
  }
  return { locked: false, retryAfterSecs: 0 };
}

function recordAuthFailure(ip: string): void {
  const now = Date.now();
  const rec = failedAuthLockouts.get(ip) ?? { failures: 0, lockedUntil: 0 };
  if (rec.lockedUntil > 0 && rec.lockedUntil < now) {
    rec.failures = 0;
    rec.lockedUntil = 0;
  }
  rec.failures += 1;
  if (rec.failures >= AUTH_MAX_FAILED_ATTEMPTS) {
    rec.lockedUntil = now + AUTH_LOCKOUT_MS;
  }
  failedAuthLockouts.set(ip, rec);
}

function clearAuthFailures(ip: string): void {
  failedAuthLockouts.delete(ip);
}

async function verifyFirebaseIdTokenOnly(idToken: string): Promise<{
  localId: string;
  email: string;
  emailVerified: boolean;
  customAttributes?: string;
} | null> {
  if (!idToken || idToken.length > 4096 || !firebaseConfig.apiKey) {
    return null;
  }
  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!lookupRes.ok) {
      return null;
    }
    const lookupJson = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        customAttributes?: string;
      }>;
    };
    const account = lookupJson.users?.[0];
    if (!account?.localId) return null;
    return {
      localId: account.localId,
      email: account.email || '',
      emailVerified: account.emailVerified === true,
      customAttributes: account.customAttributes,
    };
  } catch {
    return null;
  }
}

async function verifyCallerIdentity(req: express.Request): Promise<VerifiedCallerIdentity | null> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    return null;
  }

  const account = await verifyFirebaseIdTokenOnly(idToken);
  if (!account) {
    return null;
  }

  const uid = account.localId;
  const email = account.email || '';
  const emailVerified = account.emailVerified === true;

  let claims: Record<string, unknown> = {};
  if (account.customAttributes) {
    try {
      claims = JSON.parse(account.customAttributes) as Record<string, unknown>;
    } catch {
      claims = {};
    }
  }

  const claimsRole = typeof claims.role === 'string' ? claims.role : null;
  const claimsAdmin = claims.admin === true || claimsRole === 'admin';
  const bootstrappedAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL && emailVerified;

  const firestoreBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;

  let isAdminDoc = false;
  let adminRole: 'super_admin' | 'support_agent' | 'finance' =
    claims.adminRole === 'support_agent' || claims.adminRole === 'finance'
      ? claims.adminRole
      : 'super_admin';

  if (!claimsAdmin && !bootstrappedAdmin) {
    try {
      const adminDocRes = await fetch(`${firestoreBase}/admins/${encodeURIComponent(uid)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (adminDocRes.ok) {
        isAdminDoc = true;
        const adminDoc = (await adminDocRes.json()) as {
          fields?: { adminRole?: { stringValue?: string } };
        };
        const rawAdminRole = adminDoc.fields?.adminRole?.stringValue;
        if (rawAdminRole === 'support_agent' || rawAdminRole === 'finance') {
          adminRole = rawAdminRole;
        }
      }
    } catch {
      // Non-admin caller
    }
  }

  const isAdmin = claimsAdmin || bootstrappedAdmin || isAdminDoc;
  let profileRole: 'candidate' | 'employer' | null = null;

  try {
    const userDocRes = await fetch(`${firestoreBase}/users/${encodeURIComponent(uid)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (userDocRes.ok) {
      const userDoc = (await userDocRes.json()) as {
        fields?: { role?: { stringValue?: string } };
      };
      const rawRole = userDoc.fields?.role?.stringValue;
      if (rawRole === 'employer' || rawRole === 'candidate') {
        profileRole = rawRole;
      }
    }
  } catch {
    // Profile may not exist yet for first-time onboarding
  }

  const resolvedRole: 'candidate' | 'employer' | 'admin' = isAdmin
    ? 'admin'
    : profileRole ?? (claimsRole === 'employer' ? 'employer' : 'candidate');

  return {
    uid,
    email,
    emailVerified,
    isAdmin,
    adminRole,
    role: resolvedRole,
    claimsRole,
  };
}

let cachedAiKey: string | undefined;
let standardAiClient: GoogleGenAI | null = null;
let betaAiClient: GoogleGenAI | null = null;

function getAiClients(): { ai: GoogleGenAI; betaAi: GoogleGenAI } {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Server Gemini API key is not configured. Please add GEMINI_API_KEY in Secrets.');
  }
  if (!standardAiClient || !betaAiClient || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    standardAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    betaAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return { ai: standardAiClient, betaAi: betaAiClient };
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

interface SearchItemPayload {
  id: string;
  summary: string;
}

interface AiSearchRequestBody {
  query?: string;
  mode?: 'jobs' | 'resumes';
  items?: SearchItemPayload[];
}

interface DecisionRequestBody {
  preset?: 'candidate_screening' | 'claim_triage' | 'custom';
  inputText?: string;
  customQuestions?: {
    yesNoQuestion?: string;
    choiceQuestion?: string;
    choiceOptions?: Record<string, string>;
    scoreQuestion?: string;
    scoreLevels?: string[];
  };
}

interface EmbedSearchRequestBody {
  queryText?: string;
  mediaBase64?: string;
  mediaMimeType?: string;
  target?: 'jobs' | 'resumes';
  items?: Array<{ id: string; title?: string; summary: string }>;
}

interface AnalyzeDocRequestBody {
  fileName?: string;
  mimeType?: string;
  dataBase64?: string;
  question?: string;
}

interface ChatMessageTurn {
  role: 'user' | 'model';
  text: string;
}

interface ChatRequestBody {
  model?: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  portalRole?: 'candidate' | 'employer' | 'admin';
  history?: ChatMessageTurn[];
  message?: string;
}

function formatGeminiErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  // Unwrap JSON error payloads returned by @google/genai
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { code?: number; message?: string; status?: string };
        message?: string;
      };
      const code = parsed?.error?.code;
      const status = parsed?.error?.status;
      const msg = parsed?.error?.message || parsed?.message;
      if (code === 503 || status === 'UNAVAILABLE') {
        return 'The AI model is temporarily busy due to high demand. Please try again in a few seconds.';
      }
      if (code === 429 || status === 'RESOURCE_EXHAUSTED') {
        return 'AI request quota reached. Please wait a moment and try again.';
      }
      if (code === 403 || code === 401 || status === 'PERMISSION_DENIED') {
        return 'Gemini API key is missing or unauthorized. Please check GEMINI_API_KEY in Settings > Secrets.';
      }
      if (msg) {
        if (/unsupported mime type/i.test(msg)) {
          return `${msg} (If uploading legacy .doc/.xls/.ppt files, please save as PDF or .docx/.xlsx/.pptx first.)`;
        }
        return msg;
      }
    } catch {
      // Fall through to plain-text error classification
    }
  }

  if (/429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(trimmed)) {
    return 'AI request quota reached. Please wait a moment and try again.';
  }
  if (/503|UNAVAILABLE/i.test(trimmed)) {
    return 'The AI model is temporarily busy due to high demand. Please try again in a few seconds.';
  }
  if (/403|401|PERMISSION_DENIED|API_KEY_INVALID|unauthorized/i.test(trimmed)) {
    return 'Gemini API key is missing or unauthorized. Please check GEMINI_API_KEY in Settings > Secrets.';
  }
  if (/unsupported mime type/i.test(trimmed)) {
    return `${trimmed} (If uploading legacy .doc/.xls/.ppt files, please save as PDF or .docx/.xlsx/.pptx first.)`;
  }

  return trimmed;
}

function isQuotaOrModelUnavailableError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /429|RESOURCE_EXHAUSTED|rate limit|quota|503|UNAVAILABLE|404|NOT_FOUND|GenerateRequestsPerDay|PerDay/i.test(
    msg
  );
}

function isRetryableGeminiError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  // Do not waste retries on 429/daily quota errors so fallback models engage immediately
  if (/429|RESOURCE_EXHAUSTED|rate limit|quota|PerDay|GenerateRequestsPerDay/i.test(msg)) {
    return false;
  }
  return /503|UNAVAILABLE|500|INTERNAL|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries || !isRetryableGeminiError(err)) {
        throw err;
      }
      const delayMs = 450 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

async function withModelFallback<T>(
  models: string[],
  fn: (model: string) => Promise<T>
): Promise<{ result: T; modelUsed: string }> {
  let lastError: unknown;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      const result = await withGeminiRetry(() => fn(model));
      return { result, modelUsed: model };
    } catch (err) {
      lastError = err;
      const hasNext = i < models.length - 1;
      if (!hasNext || !isQuotaOrModelUnavailableError(err)) {
        throw err;
      }
      console.warn(`Model "${model}" unavailable/quota-limited; falling back to "${models[i + 1]}"`);
    }
  }
  throw lastError;
}

function parseModelJson<T>(rawText: string, fallbackObj: T): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallbackObj;
  return JSON.parse(cleaned) as T;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Iframe-safe HTTP security headers (avoid X-Frame-Options: DENY for AI Studio preview iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Global API rate limit (excludes lightweight health probes)
  app.use('/api', (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }
    if (!enforceRateLimit(req, res, 'api-global', 120, 60_000)) {
      return;
    }
    next();
  });

  app.use(express.json({ limit: '15mb' }));

  // --------------------------------------------------------------------------
  // 0. Server-side Role Verification (Firebase ID Token + Claims + Firestore)
  // --------------------------------------------------------------------------
  app.post('/api/auth/verify-role', async (req, res) => {
    const ip = getClientIp(req);
    const lockout = isAuthLockedOut(ip);
    if (lockout.locked) {
      res.setHeader('Retry-After', String(lockout.retryAfterSecs));
      res.status(429).json({
        error: 'Authentication temporarily locked. Please try again later.',
      });
      return;
    }
    if (!enforceRateLimit(req, res, 'auth-verify', 20, 60_000)) {
      return;
    }
    try {
      const caller = await verifyCallerIdentity(req);
      if (!caller) {
        recordAuthFailure(ip);
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      clearAuthFailures(ip);
      res.json(caller);
    } catch (error) {
      recordAuthFailure(ip);
      console.error('Role verification error:', error);
      res.status(500).json({ error: 'Unable to verify account role.' });
    }
  });

  // --------------------------------------------------------------------------
  // 1. Existing Smart Catalog Search (gemini-4-hydrogen)
  // --------------------------------------------------------------------------
  app.post('/api/ai-search', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to run AI search.' });
      return;
    }
    if (!enforceRateLimit(req, res, 'ai-search', 30, 60_000, caller.uid)) {
      return;
    }

    const body = parseBody(aiSearchBodySchema, req.body, res);
    if (!body) return;
    const rawQuery = body.query;
    const mode = body.mode;
    const items = body.items as unknown as SearchItemPayload[];

    if (mode === 'resumes' && caller.role !== 'employer' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Employee accounts cannot search employer candidate resumes.',
      });
      return;
    }

    if (items.length === 0) {
      res.json({
        summary: 'No records are currently available to search.',
        matches: [],
      });
      return;
    }

    try {
      const { ai } = getAiClients();
      const systemInstruction =
        mode === 'jobs'
          ? 'You are an intelligent Indian blue and grey collar job matching assistant for GoConnect. Given a candidate search query (which may be in English, Hindi, Hinglish, or regional terms and mention daily wages, monthly salary, shift, city, or trade) and a list of open job records, return the best matching job IDs ranked by relevance, with a concise 1-sentence reason for each match. Note: 1 hourly rate * 8 equals approximate daily wage. Only include IDs that genuinely match or closely fit the query.'
          : 'You are an intelligent Indian blue and grey collar recruitment assistant for GoConnect. Given an employer hiring query (mentioning trade skills, verification badge, experience, shift, city, availability, or wage) and a list of candidate digital resumes, return the best matching candidate IDs ranked by relevance, with a concise 1-sentence reason for each match. Only include IDs that genuinely match or closely fit the query.';

      const catalogText = items.map((item) => `ID: ${item.id} | ${item.summary}`).join('\n');

      const { result: response } = await withModelFallback(
        ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        (model) =>
          ai.models.generateContent({
            model,
            contents: `User Search Query: "${rawQuery.slice(0, 300)}"\n\nAvailable Records:\n${catalogText}`,
            config: {
              systemInstruction,
              ...(model.startsWith('gemini-4')
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: {
                    type: Type.STRING,
                    description: 'A brief 1-sentence summary of the search intent and match count.',
                  },
                  matches: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: {
                          type: Type.STRING,
                          description: 'Exact ID from the Available Records list.',
                        },
                        reason: {
                          type: Type.STRING,
                          description: 'Short 1-line explanation of why this record matches.',
                        },
                        relevanceScore: {
                          type: Type.NUMBER,
                          description: 'Relevance score from 1 to 100.',
                        },
                      },
                      required: ['id', 'reason', 'relevanceScore'],
                    },
                  },
                },
                required: ['summary', 'matches'],
              },
            },
          })
      );

      const rawText = (response.text ?? '').trim();
      const parsed = parseModelJson<{ summary?: string; matches?: unknown[] }>(rawText, {
        summary: 'Search complete.',
        matches: [],
      });
      res.json({
        summary: typeof parsed.summary === 'string' ? parsed.summary : 'AI search complete.',
        matches: Array.isArray(parsed.matches) ? parsed.matches : [],
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'AI search request failed.');
      console.error('AI search error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 2. Sort, Score & Decide — Decisions API (gemini-decision-1, v1beta)
  // --------------------------------------------------------------------------
  app.post('/api/ai/decision', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to use decision evaluation.' });
      return;
    }
    if (caller.role !== 'employer' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Screening & triage decisions are restricted to employers and admins.',
      });
      return;
    }

    if (!enforceRateLimit(req, res, 'ai-decision', 30, 60_000, caller.uid)) {
      return;
    }

    const body = parseBody(aiDecisionBodySchema, req.body, res);
    if (!body) return;
    const preset = body.preset;
    const inputText = body.inputText;

    try {
      const { betaAi } = getAiClients();

      let questions: Record<string, any> = {};

      if (preset === 'candidate_screening') {
        questions = {
          eligible_for_role: {
            type: 'noul',
            instructions:
              'Does the applicant meet the core trade, shift, and safety eligibility described in the record?',
            criteria: {
              true_description: 'Trade background, experience, and shift preference align well.',
              false_description: 'Major trade mismatch, safety concern, or incompatible requirements.',
            },
          },
          routing_action: {
            type: 'choice',
            instructions: 'Which hiring pipeline action should the recruiter take next?',
            criteria: {
              fast_track_interview: 'Strong trade match with relevant experience and readiness.',
              request_trade_verification: 'Promising profile that needs trade certificate or KYC check first.',
              shortlist_for_review: 'Moderate fit; keep in shortlist pool for hiring manager comparison.',
              decline_mismatch: 'Does not meet core trade or shift qualifications.',
            },
          },
          readiness_score: {
            type: 'score',
            instructions: 'Rate overall workforce readiness for immediate site deployment.',
            criteria: [
              'Unqualified: lacks required trade or availability.',
              'Developing: partial trade exposure, requires supervision.',
              'Qualified: solid match for standard supervised shift.',
              'Site-Ready Pro: strong verified skills and immediate readiness.',
            ],
          },
        };
      } else if (preset === 'claim_triage') {
        questions = {
          guarantee_valid: {
            type: 'noul',
            instructions:
              'Does this replacement claim fall under standard 30-day free replacement policy coverage?',
            criteria: {
              true_description: 'Within 30 days due to no-show, early attrition, skill mismatch, or safety issue.',
              false_description: 'Outside policy scope, duplicate claim, or vague unjustified dispute.',
            },
          },
          triage_desk: {
            type: 'choice',
            instructions: 'Which admin resolution track should handle this claim?',
            criteria: {
              auto_match_replacement: 'Clear policy coverage; immediately source a replacement worker.',
              request_attendance_proof: 'Need employer muster roll or shift attendance confirmation.',
              safety_compliance_audit: 'Involves workplace safety concern requiring audit.',
              decline_outside_policy: 'Claim falls outside the 30-day replacement guarantee.',
            },
          },
          urgency_level: {
            type: 'score',
            instructions: 'How urgent is the staffing disruption described in this claim?',
            criteria: [
              'Low: minor delay, shift still covered.',
              'Moderate: partial crew shortage affecting throughput.',
              'High: critical trade vacancy halting shift work.',
              'Critical: immediate plant/safety stoppage risk.',
            ],
          },
        };
      } else {
        const cq = body.customQuestions;
        if (cq?.yesNoQuestion?.trim()) {
          questions.yes_no_check = {
            type: 'noul',
            instructions: cq.yesNoQuestion.trim(),
          };
        }
        if (
          cq?.choiceQuestion?.trim() &&
          cq.choiceOptions &&
          Object.keys(cq.choiceOptions).length >= 2
        ) {
          questions.category_choice = {
            type: 'choice',
            instructions: cq.choiceQuestion.trim(),
            criteria: cq.choiceOptions,
          };
        }
        if (cq?.scoreQuestion?.trim() && Array.isArray(cq.scoreLevels) && cq.scoreLevels.length >= 2) {
          questions.rubric_score = {
            type: 'score',
            instructions: cq.scoreQuestion.trim(),
            criteria: cq.scoreLevels,
          };
        }
        if (Object.keys(questions).length === 0) {
          res.status(400).json({ error: 'Provide at least one valid yes/no, choice, or rubric question.' });
          return;
        }
      }

      const result = await withGeminiRetry(() =>
        betaAi.decisions.create({
          model: 'gemini-decision-2',
          input: inputText.slice(0, 12000),
          questions,
        })
      );

      if (!result.answers) {
        res.status(400).json({
          error: 'Decision evaluation returned no answers (content may have been filtered).',
          promptFeedback: result.prompt_feedback ?? null,
        });
        return;
      }

      res.json({
        answers: result.answers,
        usage: result.usage ?? null,
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Decisions API request failed.');
      console.error('Decisions API error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 3. Smart Search & Match — Multimodal Embeddings (gemini-embedding-2)
  // --------------------------------------------------------------------------
  app.post('/api/ai/embed-search', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to run semantic search.' });
      return;
    }

    if (!enforceRateLimit(req, res, 'ai-embed', 20, 60_000, caller.uid)) {
      return;
    }

    const body = parseBody(aiEmbedSearchBodySchema, req.body, res);
    if (!body) return;
    const target = body.target;
    if (target === 'resumes' && caller.role !== 'employer' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Candidate resume matching is restricted to employers and admins.',
      });
      return;
    }

    const queryText = body.queryText;
    const mediaBase64 = body.mediaBase64;
    const mediaMimeType = body.mediaMimeType;
    const items = body.items as unknown as NonNullable<EmbedSearchRequestBody['items']>;

    if (!queryText && !mediaBase64) {
      res.status(400).json({ error: 'Provide a search description or upload an image/audio file.' });
      return;
    }

    if (items.length === 0) {
      res.json({ matches: [] });
      return;
    }

    try {
      const { ai } = getAiClients();

      const queryParts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
      if (queryText) {
        queryParts.push({ text: queryText.slice(0, 2000) });
      }
      if (mediaBase64 && mediaMimeType) {
        queryParts.push({
          inlineData: {
            data: mediaBase64,
            mimeType: mediaMimeType,
          },
        });
      }

      // Wrap as a single Content object so text + media produce one fused multimodal vector
      const queryEmbedRes = await withGeminiRetry(() =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: { parts: queryParts },
        })
      );

      const queryVec = queryEmbedRes.embeddings?.[0]?.values;
      if (!queryVec || queryVec.length === 0) {
        res.status(502).json({ error: 'Failed to generate query embedding vector.' });
        return;
      }

      // Wrap each catalog item as its own Content object so embedContent returns 1 vector per item
      const itemContents = items.map((item) => {
        const raw = item.title ? `${item.title} — ${item.summary}` : item.summary;
        const cleanText = (raw || item.id).trim().slice(0, 1800) || 'Record';
        return { parts: [{ text: cleanText }] };
      });

      const itemsEmbedRes = await withGeminiRetry(() =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: itemContents,
        })
      );

      const embeddings = itemsEmbedRes.embeddings ?? [];
      const scored = items
        .map((item, idx) => {
          const vec = embeddings[idx]?.values ?? [];
          const sim = cosineSimilarity(queryVec, vec);
          return {
            id: item.id,
            title: item.title || item.id,
            summary: item.summary,
            similarity: Number(sim.toFixed(4)),
            matchPercent: Math.max(0, Math.min(100, Math.round(sim * 100))),
          };
        })
        .sort((a, b) => b.similarity - a.similarity);

      res.json({
        dimensions: queryVec.length,
        matches: scored,
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Multimodal embedding search failed.');
      console.error('Embed search error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 4. Analyze Docs & Files (gemini-4-hydrogen)
  // --------------------------------------------------------------------------
  app.post('/api/ai/analyze-doc', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to analyze documents.' });
      return;
    }

    if (!enforceRateLimit(req, res, 'ai-docs', 15, 60_000, caller.uid)) {
      return;
    }

    const body = parseBody(aiAnalyzeDocBodySchema, req.body, res);
    if (!body) return;
    const fileName = body.fileName;
    const mimeType = body.mimeType;
    const dataBase64 = body.dataBase64;
    const question =
      body.question && body.question.trim()
        ? body.question.trim()
        : 'Summarize this document, extract key trade credentials, compliance details, and action items.';

    try {
      const { ai } = getAiClients();

      const isPlainTextMime =
        mimeType.startsWith('text/') ||
        mimeType === 'application/json' ||
        mimeType === 'application/csv';

      const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
      if (isPlainTextMime) {
        const decodedText = Buffer.from(dataBase64, 'base64').toString('utf8').slice(0, 60000);
        parts.push({
          text: `File Name: ${fileName}\nDocument Content:\n${decodedText}\n\nUser Request: ${question}`,
        });
      } else {
        parts.push({
          inlineData: {
            data: dataBase64,
            mimeType,
          },
        });
        parts.push({
          text: `File Name: ${fileName}\nUser Request: ${question}`,
        });
      }

      const { result: response } = await withModelFallback(
        ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        (model) =>
          ai.models.generateContent({
            model,
            contents: { parts },
            config: {
              systemInstruction:
                'You are a GoConnect document and compliance analyst. Carefully read the uploaded PDF, Word, Excel, PowerPoint, CSV, text, or image file. Never fabricate missing figures. Return clean structured findings.',
              ...(model.startsWith('gemini-4')
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: {
                    type: Type.STRING,
                    description: 'Clear 2-4 sentence executive summary of the document.',
                  },
                  answer: {
                    type: Type.STRING,
                    description: 'Direct answer to the user request/question about the document.',
                  },
                  keyDetails: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING },
                        value: { type: Type.STRING },
                      },
                      required: ['label', 'value'],
                    },
                    description:
                      'Key extracted fields (names, dates, GST/IDs, wages, certifications, totals).',
                  },
                  actionItems: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: 'Practical verification checks or next steps.',
                  },
                },
                required: ['summary', 'answer', 'keyDetails', 'actionItems'],
              },
            },
          })
      );

      const rawText = (response.text ?? '').trim();
      const parsed = parseModelJson<{
        summary?: string;
        answer?: string;
        keyDetails?: unknown[];
        actionItems?: unknown[];
      }>(rawText, {});
      res.json({
        fileName,
        summary: parsed.summary || 'Analysis complete.',
        answer: parsed.answer || '',
        keyDetails: Array.isArray(parsed.keyDetails) ? parsed.keyDetails : [],
        actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Document analysis failed.');
      console.error('Analyze doc error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 5. Gemini Assistant Chatbot (gemini-4-hydrogen / gemini-3.5-flash-lite)
  // --------------------------------------------------------------------------
  app.post('/api/ai/chat', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to chat with GoConnect Assistant.' });
      return;
    }

    if (!enforceRateLimit(req, res, 'ai-chat', 30, 60_000, caller.uid)) {
      return;
    }

    const body = parseBody(aiChatBodySchema, req.body, res);
    if (!body) return;
    const message = body.message;
    const requestedPortalRole = body.portalRole || caller.role;

    if (requestedPortalRole === 'admin' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Only administrators can use admin assistant mode.',
      });
      return;
    }
    if (requestedPortalRole === 'employer' && caller.role !== 'employer' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Workers cannot switch to employer assistant mode.',
      });
      return;
    }

    const portalRole = caller.isAdmin
      ? requestedPortalRole
      : caller.role === 'employer'
        ? 'employer'
        : 'candidate';
    const requestedModel =
      body.model === 'gemini-3.5-flash-lite' ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen';
    const rawHistory = body.history.slice(-16) as Array<{ role?: string; text?: string }>;

    try {
      const { ai } = getAiClients();

      const roleContext =
        portalRole === 'employer'
          ? 'The user is an Employer on GoConnect hiring verified blue and grey collar workers (welders, electricians, forklift operators, drivers, CNC technicians, supervisors) with 30-day free replacement protection.'
          : portalRole === 'admin'
            ? 'The user is a Platform Administrator overseeing GoConnect verification queues, 30-day replacement claims, employer compliance, and workforce analytics.'
            : 'The user is an Employee / Candidate on GoConnect building their Digital Resume, verifying trade certificates, and applying to shift-based blue and grey collar jobs.';

      // Normalize history: drop leading model greeting turns and merge consecutive same-role turns
      const normalizedTurns: Array<{ role: 'user' | 'model'; text: string }> = [];
      for (const turn of rawHistory) {
        if (
          (turn.role !== 'user' && turn.role !== 'model') ||
          typeof turn.text !== 'string' ||
          !turn.text.trim()
        ) {
          continue;
        }
        const text = turn.text.trim();
        if (normalizedTurns.length === 0 && turn.role === 'model') {
          continue;
        }
        const prev = normalizedTurns[normalizedTurns.length - 1];
        if (prev && prev.role === turn.role) {
          prev.text = `${prev.text}\n${text}`;
        } else {
          normalizedTurns.push({ role: turn.role, text });
        }
      }
      const systemInstruction = `You are GoConnect Assistant — a practical, multilingual workforce hiring helper. ${roleContext} Give concise, actionable advice in plain language (including wage comparisons, interview prep, safety checklists, and job description drafting).`;
      const interactionTurns = [
        ...normalizedTurns.map((turn) => ({
          type: turn.role === 'user' ? ('user_input' as const) : ('model_output' as const),
          content: [{ type: 'text' as const, text: turn.text }],
        })),
        {
          type: 'user_input' as const,
          content: [{ type: 'text' as const, text: message }],
        },
      ];

      const candidateModels =
        requestedModel === 'gemini-3.5-flash-lite'
          ? ['gemini-3.5-flash-lite']
          : ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];

      const { result: interaction, modelUsed } = await withModelFallback(
        candidateModels,
        (model) =>
          ai.interactions.create({
            model,
            store: false,
            system_instruction: systemInstruction,
            ...(model.startsWith('gemini-4')
              ? { generation_config: { thinking_level: 'low' as const } }
              : {}),
            input: interactionTurns as any,
          })
      );

      const replyText = interaction.output_text?.trim() || 'I could not generate a response.';

      res.json({
        reply: replyText,
        model: modelUsed,
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Chat request failed.');
      console.error('Gemini chat error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 5b. Audio Transcription for Chatbot Voice Input (gemini-3.5-transcribe)
  // --------------------------------------------------------------------------
  app.post('/api/ai/transcribe', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to use voice transcription.' });
      return;
    }

    if (!enforceRateLimit(req, res, 'ai-transcribe', 20, 60_000, caller.uid)) {
      return;
    }

    const body = parseBody(aiTranscribeBodySchema, req.body, res);
    if (!body) return;
    const audioBase64 = body.audioBase64;
    const mimeType = body.mimeType.split(';')[0] || 'audio/webm';
    const languageCode = body.languageCode;

    try {
      const { betaAi } = getAiClients();
      const langHint = languageCode.startsWith('hi')
        ? 'Hindi or Hinglish (prefer clear Devanagari or natural Hinglish as spoken)'
        : 'English (India) or Hindi/Hinglish if spoken';

      const response = await withGeminiRetry(() =>
        betaAi.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: audioBase64,
                },
              },
              {
                text: `Transcribe the spoken voice command or message accurately (${langHint}). Output only the exact spoken words with clean punctuation and no commentary.`,
              },
            ],
          },
        })
      );

      res.json({
        transcript: (response.text ?? '').trim(),
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Audio transcription failed.');
      console.error('Audio transcribe error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 5c. Unified AI Support Chat Agent (Interactions API + 6 Server Tools)
  // --------------------------------------------------------------------------
  const SUPPORT_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
  const SUPPORT_RATE_LIMIT_MAX_REQS = 20;
  const supportRateMap = new Map<string, number[]>();

  function checkSupportRateLimit(uid: string): { allowed: boolean; retryAfterSecs: number } {
    const now = Date.now();
    const recent = (supportRateMap.get(uid) || []).filter(
      (ts) => now - ts < SUPPORT_RATE_LIMIT_WINDOW_MS
    );
    if (recent.length >= SUPPORT_RATE_LIMIT_MAX_REQS) {
      const oldest = recent[0];
      const retryAfterSecs = Math.max(
        1,
        Math.ceil((SUPPORT_RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000)
      );
      supportRateMap.set(uid, recent);
      return { allowed: false, retryAfterSecs };
    }
    recent.push(now);
    supportRateMap.set(uid, recent);
    return { allowed: true, retryAfterSecs: 0 };
  }

  const SERVER_KB_FALLBACK = [
    {
      slug: 'worker-verified-badge-kyc',
      audience: 'worker',
      category: 'account_kyc',
      title: 'How to get your Verified Trade & KYC Badge',
      summary: 'Submit Aadhaar/ID reference or ITI certificate in Profile to earn Verified status.',
      body: 'Open Profile -> Verification Badge -> choose ID KYC or Trade Certificate -> submit document reference. Verification Desk audits within 12 hours.',
    },
    {
      slug: 'worker-contact-privacy',
      audience: 'both',
      category: 'safety',
      title: 'Worker phone and address privacy protection',
      summary: 'Personal contact details remain masked until paid employer unlock or worker reply.',
      body: 'Worker phone, email, and street address are isolated. Unverified or unpaid accounts cannot view worker phone numbers.',
    },
    {
      slug: 'employer-cv-unlock-credits-and-48h-refund',
      audience: 'employer',
      category: 'billing',
      title: 'CV Unlock Credits, Bundles & 48-Hour Unreachable Guarantee',
      summary: 'Use bundle unlocks or pay-per-CV credits to reveal full CVs and submit 48h unreachable refund requests.',
      body: 'Active Job Bundles include job post quotas and CV unlocks. Report an unreachable worker within 48 hours on the unlocked card for Operations review.',
    },
    {
      slug: 'employer-30-day-free-replacement',
      audience: 'employer',
      category: 'replacement',
      title: '30-Day Free-of-Cost (₹0) Worker Replacement Guarantee',
      summary: 'Claim a ₹0 replacement worker if a hire no-shows or leaves within 30 days.',
      body: 'Open Pipeline -> select Hired candidate -> Free Replacement. Replacement Desk matches a verified backup worker at ₹0 replacement fee.',
    },
    {
      slug: 'employer-publish-draft-jobs',
      audience: 'employer',
      category: 'job_post',
      title: 'Publishing Saved Draft Jobs Live',
      summary: 'Draft jobs publish live as soon as an active Job Bundle quota is available.',
      body: 'Go to Plans & Credits to activate a bundle with job post credits, then click Publish on any Draft job in Manage Jobs.',
    },
    {
      slug: 'whatsapp-shared-support-thread',
      audience: 'both',
      category: 'technical',
      title: 'WhatsApp & In-App Unified Support Thread (+91 8294505617)',
      summary: 'Share your phone number to keep one linked conversation across WhatsApp and GoConnect.',
      body: 'Add your WhatsApp number in the Help drawer or ticket form so Verification, Finance, and Replacement desks see one unified thread.',
    },
  ];

  type FsValue =
    | { stringValue: string }
    | { integerValue: string }
    | { doubleValue: number }
    | { booleanValue: boolean }
    | { timestampValue: string }
    | { arrayValue: { values?: FsValue[] } };

  function toFsFields(obj: Record<string, unknown>): Record<string, FsValue> {
    const out: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined || v === null) continue;
      if (typeof v === 'string') {
        out[k] = { stringValue: v };
      } else if (typeof v === 'boolean') {
        out[k] = { booleanValue: v };
      } else if (typeof v === 'number') {
        out[k] = Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
      } else if (v instanceof Date) {
        out[k] = { timestampValue: v.toISOString() };
      } else if (Array.isArray(v)) {
        out[k] = {
          arrayValue: {
            values: v.map((item) => ({ stringValue: String(item) })),
          },
        };
      }
    }
    return out;
  }

  function readFsString(fields: Record<string, any> | undefined, key: string, fallback = ''): string {
    return typeof fields?.[key]?.stringValue === 'string' ? fields[key].stringValue : fallback;
  }

  function readFsNum(fields: Record<string, any> | undefined, key: string, fallback = 0): number {
    const f = fields?.[key];
    if (!f) return fallback;
    if (typeof f.integerValue === 'string') return Number(f.integerValue) || fallback;
    if (typeof f.doubleValue === 'number') return f.doubleValue;
    return fallback;
  }

  function computeServerTicketRouting(
    category: string,
    domain: 'candidate' | 'employer',
    isPayingEmployer: boolean
  ) {
    const cat = [
      'account_kyc',
      'job_post',
      'replacement',
      'billing',
      'technical',
      'safety',
    ].includes(category)
      ? category
      : 'technical';

    const deskMap: Record<string, string> = {
      account_kyc: 'Verification',
      billing: 'Finance',
      replacement: 'Replacement Desk',
      safety: 'Trust & Safety',
      job_post: 'Operations',
      technical: 'Operations',
    };
    const routingDesk = deskMap[cat] || 'Operations';

    let priority: 'urgent' | 'high' | 'medium' | 'low' = 'medium';
    let slaHours = 24;

    if (cat === 'safety') {
      priority = 'urgent';
      slaHours = isPayingEmployer ? 1 : 2;
    } else if (cat === 'billing' || cat === 'replacement') {
      if (domain === 'employer' && isPayingEmployer) {
        priority = 'urgent';
        slaHours = 1;
      } else if (domain === 'employer') {
        priority = 'high';
        slaHours = 4;
      } else {
        priority = 'high';
        slaHours = 6;
      }
    } else if (cat === 'account_kyc' || cat === 'job_post') {
      if (domain === 'employer' && isPayingEmployer) {
        priority = 'high';
        slaHours = 2;
      } else if (domain === 'employer') {
        priority = 'medium';
        slaHours = 8;
      } else {
        priority = 'medium';
        slaHours = 12;
      }
    } else if (domain === 'employer' && isPayingEmployer) {
      priority = 'high';
      slaHours = 4;
    }

    return { category: cat, routingDesk, priority, slaHours };
  }

  async function fsCommitDoc(params: {
    idToken: string;
    collectionName: string;
    docId: string;
    data: Record<string, unknown>;
    serverTimestampFields: string[];
    updateMask?: string[];
  }): Promise<boolean> {
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents:commit`;
    const docPath = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${params.collectionName}/${params.docId}`;

    const writeOp: Record<string, unknown> = {
      update: {
        name: docPath,
        fields: toFsFields(params.data),
      },
      updateTransforms: params.serverTimestampFields.map((fieldPath) => ({
        fieldPath,
        setToServerValue: 'REQUEST_TIME',
      })),
    };
    if (params.updateMask && params.updateMask.length > 0) {
      writeOp.updateMask = { fieldPaths: params.updateMask };
    }

    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.idToken}`,
      },
      body: JSON.stringify({ writes: [writeOp] }),
    });
    return res.ok;
  }

  async function appendAiSupportAudit(params: {
    idToken: string;
    uid: string;
    email: string;
    domain: 'candidate' | 'employer';
    action: string;
    targetCollection: string;
    targetId: string;
    summary: string;
  }) {
    const logId = `aiaudit_${params.uid.slice(0, 8)}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    await fsCommitDoc({
      idToken: params.idToken,
      collectionName: 'auditLog',
      docId: logId,
      data: {
        actorUid: params.uid,
        actorEmail: (params.email || 'user@goconnect.local').slice(0, 160),
        actorName: `AI Support (${params.domain})`,
        actorRole: 'ai_agent',
        module: 'ai_support',
        action: params.action.slice(0, 80),
        targetCollection: params.targetCollection.slice(0, 60),
        targetId: params.targetId.slice(0, 128),
        summary: params.summary.slice(0, 500),
      },
      serverTimestampFields: ['createdAt'],
    }).catch(() => {});
  }

  app.post('/api/support/ai-chat', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to use GoConnect Support AI.' });
      return;
    }
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.replace(/^Bearer\s+/i, '').trim();

    const rate = checkSupportRateLimit(caller.uid);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Support chat rate limit reached. Please try again in ${rate.retryAfterSecs} seconds or schedule a callback.`,
      });
      return;
    }

    const body = parseBody(supportAiChatBodySchema, req.body, res);
    if (!body) return;

    const rawMessage = body.message;
    const imageBase64 = body.imageBase64;
    const imageMimeType = body.imageMimeType;

    if (!rawMessage && !imageBase64) {
      res.status(400).json({ error: 'Please enter a message or attach a screenshot.' });
      return;
    }

    if (imageBase64) {
      const allowedMimes = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowedMimes.includes(imageMimeType)) {
        res.status(400).json({ error: 'Only PNG, JPEG, or WebP screenshots are supported.' });
        return;
      }
      const approxBytes = Math.ceil((imageBase64.length * 3) / 4);
      if (approxBytes > 2 * 1024 * 1024) {
        res.status(400).json({ error: 'Screenshot exceeds the 2 MB upload limit.' });
        return;
      }
    }

    // Enforce strict domain scoping (non-admins locked to their authoritative role)
    const domain: 'candidate' | 'employer' = caller.isAdmin
      ? body.domain === 'employer'
        ? 'employer'
        : 'candidate'
      : caller.role === 'employer'
        ? 'employer'
        : 'candidate';

    const requestedLang = typeof body.language === 'string' ? body.language.trim() : 'auto';
    const ctxPage = String(body.context?.currentPage || 'dashboard').slice(0, 80);
    const ctxPlan = String(body.context?.plan || 'Free / Unpaid').slice(0, 100);
    const ctxLastError = String(body.context?.lastError || '').slice(0, 400);
    const ctxPhone = String(body.context?.userPhone || '').replace(/[^\d+]/g, '').slice(0, 20);
    const sessionId =
      typeof body.sessionId === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(body.sessionId)
        ? body.sessionId
        : `sess_${caller.uid.slice(0, 8)}_${Date.now()}`;

    const firestoreBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;

    // Check paying employer status server-side
    let isPayingEmployer = false;
    let livePlanName = ctxPlan;
    let liveCredits = 0;
    let liveJobQuota = 0;
    let liveDisplayName = caller.email ? caller.email.split('@')[0] : 'GoConnect User';

    try {
      const userSnapRes = await fetch(`${firestoreBase}/users/${encodeURIComponent(caller.uid)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (userSnapRes.ok) {
        const userJson = (await userSnapRes.json()) as { fields?: Record<string, any> };
        const dName = readFsString(userJson.fields, 'displayName').trim();
        if (dName.length >= 2) liveDisplayName = dName;
      }
      if (!liveDisplayName || liveDisplayName.trim().length < 2) {
        liveDisplayName = 'GoConnect User';
      }
      if (domain === 'employer') {
        const entRes = await fetch(
          `${firestoreBase}/entitlements/${encodeURIComponent(caller.uid)}`,
          { headers: { Authorization: `Bearer ${idToken}` } }
        );
        if (entRes.ok) {
          const entJson = (await entRes.json()) as { fields?: Record<string, any> };
          const entStatus = readFsString(entJson.fields, 'status');
          livePlanName = readFsString(entJson.fields, 'activePlanName', ctxPlan);
          liveCredits = readFsNum(entJson.fields, 'creditsBalance', 0);
          liveJobQuota = readFsNum(entJson.fields, 'jobPostsRemaining', 0);
          const cvUnlocks = readFsNum(entJson.fields, 'cvUnlocksRemaining', 0);
          isPayingEmployer =
            entStatus === 'active' || liveCredits > 0 || liveJobQuota > 0 || cvUnlocks > 0;
        }
      }
    } catch {
      // Non-fatal account lookup fallback
    }

    const tools = [
      {
        type: 'function' as const,
        name: 'search_knowledge_base',
        description:
          'Search GoConnect help articles for employees, employers, or shared workflows (KYC, CV credits, GST invoices, 30-day replacement, WhatsApp support).',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Keywords or question to look up.' },
            category: {
              type: 'string',
              description: 'Optional category: account_kyc, billing, replacement, job_post, technical, safety.',
            },
          },
          required: ['query'],
        },
      },
      {
        type: 'function' as const,
        name: 'get_my_account_summary',
        description:
          'Get the signed-in caller account summary including role, active plan, credit/job quota, and recent support ticket or callback status. Never returns worker PII or private contact details.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
      {
        type: 'function' as const,
        name: 'create_ticket',
        description:
          'Raise a routed support ticket on behalf of the signed-in user. Automatically routes to Verification, Finance, Replacement Desk, Trust & Safety, or Operations.',
        parameters: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              description: 'One of: account_kyc, job_post, replacement, billing, technical, safety',
            },
            subject: { type: 'string', description: 'Short 3-120 char ticket summary.' },
            description: { type: 'string', description: 'Detailed description of the issue.' },
          },
          required: ['category', 'subject', 'description'],
        },
      },
      {
        type: 'function' as const,
        name: 'schedule_callback',
        description:
          'Schedule a language-matched phone callback slot for the signed-in user.',
        parameters: {
          type: 'object',
          properties: {
            phone: { type: 'string', description: 'User mobile number if provided.' },
            preferredLanguage: {
              type: 'string',
              description: 'Language code: en, hi, mr, gu, ta, kn',
            },
            slotWindow: {
              type: 'string',
              description: 'Preferred time window, e.g. 11:00 AM - 01:00 PM',
            },
            topic: { type: 'string', description: 'Reason for callback.' },
          },
          required: ['topic'],
        },
      },
      {
        type: 'function' as const,
        name: 'submit_feedback',
        description: 'Record satisfaction feedback or rating for support.',
        parameters: {
          type: 'object',
          properties: {
            vote: { type: 'string', description: 'up or down' },
            rating: { type: 'number', description: '1 to 5 score' },
            comment: { type: 'string', description: 'Short feedback comment' },
          },
          required: ['vote'],
        },
      },
      {
        type: 'function' as const,
        name: 'escalate_to_human',
        description:
          'Escalate the chat session to a live GoConnect human support specialist and return estimated wait time.',
        parameters: {
          type: 'object',
          properties: {
            reason: { type: 'string', description: 'Why human specialist attention is needed.' },
          },
          required: ['reason'],
        },
      },
    ];

    const toolEvents: Array<{ tool: string; summary: string; data?: Record<string, unknown> }> = [];
    let humanHandoff: { escalated: boolean; waitMinutes: number; reason: string } | null = null;

    async function executeSupportTool(
      name: string,
      args: Record<string, any>
    ): Promise<Record<string, unknown>> {
      const authenticatedUid = caller!.uid; // Server-injected UID ONLY

      if (name === 'search_knowledge_base') {
        const q = String(args.query || '').toLowerCase();
        const audienceTarget = domain === 'employer' ? 'employer' : 'worker';

        type KbEntry = {
          slug: string;
          audience: string;
          category: string;
          title: string;
          summary: string;
          body: string;
        };
        let firestoreArticles: KbEntry[] = [];
        try {
          const kbRes = await fetch(`${firestoreBase}/kbArticles?pageSize=30`, {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (kbRes.ok) {
            const kbJson = (await kbRes.json()) as { documents?: Array<{ fields?: Record<string, any> }> };
            firestoreArticles = (kbJson.documents || [])
              .filter((d) => d.fields?.published?.booleanValue === true)
              .map((d) => ({
                slug: readFsString(d.fields, 'slug'),
                audience: readFsString(d.fields, 'audience'),
                category: readFsString(d.fields, 'category'),
                title: readFsString(d.fields, 'title'),
                summary: readFsString(d.fields, 'summary'),
                body: readFsString(d.fields, 'body'),
              }));
          }
        } catch {
          // Use bundled KB articles
        }

        const pool = firestoreArticles.length > 0 ? firestoreArticles : SERVER_KB_FALLBACK;
        const terms = q.split(/\s+/).filter((w) => w.length > 1);
        const ranked = pool
          .filter((a) => a.audience === 'both' || a.audience === audienceTarget)
          .map((a) => {
            const hay = `${a.title} ${a.summary} ${a.body} ${a.category}`.toLowerCase();
            const hits = terms.reduce((acc, term) => acc + (hay.includes(term) ? 1 : 0), 0);
            return { ...a, score: hits + (args.category && a.category === args.category ? 2 : 0) };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, 3);

        await appendAiSupportAudit({
          idToken,
          uid: authenticatedUid,
          email: caller!.email,
          domain,
          action: 'ai_tool_search_knowledge_base',
          targetCollection: 'kbArticles',
          targetId: ranked[0]?.slug || 'default',
          summary: `Searched KB (${audienceTarget}) for "${q.slice(0, 80)}" (${ranked.length} matches)`,
        });
        toolEvents.push({
          tool: 'search_knowledge_base',
          summary: `Matched ${ranked.length} help guide(s)`,
        });
        return { articles: ranked };
      }

      if (name === 'get_my_account_summary') {
        const ticketRes = await fetch(`${firestoreBase}:runQuery`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'supportTickets' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'uid' },
                  op: 'EQUAL',
                  value: { stringValue: authenticatedUid },
                },
              },
              limit: 5,
            },
          }),
        }).catch(() => null);

        let recentTickets: Array<{ ticketCode: string; status: string; desk: string }> = [];
        if (ticketRes && ticketRes.ok) {
          const rows = (await ticketRes.json()) as Array<{ document?: { fields?: Record<string, any> } }>;
          recentTickets = rows
            .filter((r) => r.document?.fields)
            .map((r) => ({
              ticketCode: readFsString(r.document!.fields, 'ticketCode'),
              status: readFsString(r.document!.fields, 'status'),
              desk: readFsString(r.document!.fields, 'routingDesk'),
            }));
        }

        await appendAiSupportAudit({
          idToken,
          uid: authenticatedUid,
          email: caller!.email,
          domain,
          action: 'ai_tool_get_my_account_summary',
          targetCollection: 'users',
          targetId: authenticatedUid,
          summary: `Fetched non-PII account summary for ${domain} portal`,
        });
        toolEvents.push({ tool: 'get_my_account_summary', summary: 'Checked account & plan status' });

        // Strictly NO worker PII (phone/address/email of any worker)
        return {
          domain,
          displayName: liveDisplayName,
          currentPage: ctxPage,
          activePlan: livePlanName,
          isPayingEmployer,
          creditsBalanceInr: domain === 'employer' ? liveCredits : 0,
          jobPostsRemaining: domain === 'employer' ? liveJobQuota : 0,
          recentSupportTickets: recentTickets,
        };
      }

      if (name === 'create_ticket') {
        const routing = computeServerTicketRouting(
          String(args.category || 'technical'),
          domain,
          isPayingEmployer
        );
        const ticketId = `utkt_${authenticatedUid.slice(0, 8)}_${Date.now()}`;
        const ticketCode = `TKT-${Math.floor(1000 + (Date.now() % 9000))}`;
        const subject = String(args.subject || rawMessage || 'Support Request').trim().slice(0, 160);
        const description = String(args.description || rawMessage || subject).trim().slice(0, 2500);
        const dueDate = new Date(Date.now() + routing.slaHours * 3600 * 1000);

        const ok = await fsCommitDoc({
          idToken,
          collectionName: 'supportTickets',
          docId: ticketId,
          data: {
            ticketCode,
            domain,
            uid: authenticatedUid,
            raisedByName: liveDisplayName.slice(0, 120),
            raisedByEmail: caller!.email.slice(0, 160),
            whatsappPhone: ctxPhone,
            category: routing.category,
            routingDesk: routing.routingDesk,
            priority: routing.priority,
            isPayingEmployer,
            slaHours: routing.slaHours,
            slaDueAt: dueDate,
            status: 'received',
            subject: subject.length >= 3 ? subject : 'Support Request',
            description: description.length >= 5 ? description : `${subject} — created via AI chat`,
            attachmentNames: [],
            attachmentDataUrls: [],
            contextPage: ctxPage,
            contextRole: caller!.role,
            contextPlan: livePlanName,
            contextLastError: ctxLastError,
            contextLanguage: requestedLang,
            assigneeUid: '',
            assigneeName: '',
            escalated: false,
            reopenCount: 0,
            feedbackRating: 0,
          },
          serverTimestampFields: ['createdAt', 'updatedAt'],
        });

        await appendAiSupportAudit({
          idToken,
          uid: authenticatedUid,
          email: caller!.email,
          domain,
          action: 'ai_tool_create_ticket',
          targetCollection: 'supportTickets',
          targetId: ticketId,
          summary: `AI created ${ticketCode} (${routing.routingDesk}, ${routing.priority}, ${routing.slaHours}h SLA)`,
        });
        toolEvents.push({
          tool: 'create_ticket',
          summary: `Ticket ${ticketCode} routed to ${routing.routingDesk} (${routing.slaHours}h SLA)`,
          data: { ticketId, ticketCode, routingDesk: routing.routingDesk, slaHours: routing.slaHours },
        });
        return {
          created: ok,
          ticketId,
          ticketCode,
          routingDesk: routing.routingDesk,
          priority: routing.priority,
          slaHours: routing.slaHours,
        };
      }

      if (name === 'schedule_callback') {
        const callbackId = `cb_${authenticatedUid.slice(0, 8)}_${Date.now()}`;
        const phone =
          String(args.phone || ctxPhone || '').replace(/[^\d+]/g, '').slice(0, 20) || '+910000000000';
        const prefLang = ['en', 'hi', 'mr', 'gu', 'ta', 'kn'].includes(String(args.preferredLanguage))
          ? String(args.preferredLanguage)
          : requestedLang === 'auto'
            ? 'en'
            : requestedLang;
        const tomorrow = new Date(Date.now() + 3600 * 1000);
        const slotDate = tomorrow.toISOString().slice(0, 10);
        const slotWindow = String(args.slotWindow || '11:00 AM - 01:00 PM').slice(0, 60);
        const topic = String(args.topic || 'Support follow-up').trim().slice(0, 200);

        const ok = await fsCommitDoc({
          idToken,
          collectionName: 'callbacks',
          docId: callbackId,
          data: {
            uid: authenticatedUid,
            domain,
            requesterName: liveDisplayName.slice(0, 120),
            phone: phone.length >= 7 ? phone : '+910000000000',
            preferredLanguage: prefLang,
            slotDate,
            slotWindow,
            topic: topic.length >= 3 ? topic : 'Support follow-up',
            ticketId: '',
            status: 'scheduled',
            notes: `Scheduled via AI chat on ${ctxPage}`,
          },
          serverTimestampFields: ['createdAt', 'updatedAt'],
        });

        await appendAiSupportAudit({
          idToken,
          uid: authenticatedUid,
          email: caller!.email,
          domain,
          action: 'ai_tool_schedule_callback',
          targetCollection: 'callbacks',
          targetId: callbackId,
          summary: `Scheduled ${prefLang} callback on ${slotDate} (${slotWindow})`,
        });
        toolEvents.push({
          tool: 'schedule_callback',
          summary: `Callback booked for ${slotDate} (${slotWindow}) in ${prefLang}`,
          data: { callbackId, slotDate, slotWindow, preferredLanguage: prefLang },
        });
        return { scheduled: ok, callbackId, slotDate, slotWindow, preferredLanguage: prefLang };
      }

      if (name === 'submit_feedback') {
        const fbId = `fb_${authenticatedUid.slice(0, 8)}_${Date.now()}`;
        const vote = args.vote === 'down' ? 'down' : 'up';
        const rating = Math.min(5, Math.max(1, Number(args.rating) || (vote === 'up' ? 5 : 2)));
        const comment = String(args.comment || '').trim().slice(0, 500);

        const ok = await fsCommitDoc({
          idToken,
          collectionName: 'feedback',
          docId: fbId,
          data: {
            uid: authenticatedUid,
            domain,
            source: 'ai_chat',
            targetId: sessionId,
            vote,
            rating,
            comment,
            language: requestedLang,
          },
          serverTimestampFields: ['createdAt'],
        });

        await appendAiSupportAudit({
          idToken,
          uid: authenticatedUid,
          email: caller!.email,
          domain,
          action: 'ai_tool_submit_feedback',
          targetCollection: 'feedback',
          targetId: fbId,
          summary: `Recorded ${vote} feedback (${rating}/5)`,
        });
        toolEvents.push({ tool: 'submit_feedback', summary: 'Feedback recorded' });
        return { recorded: ok, feedbackId: fbId };
      }

      if (name === 'escalate_to_human') {
        const reason = String(args.reason || 'User requested human specialist').slice(0, 300);
        const waitMinutes = isPayingEmployer ? 3 : 8;
        humanHandoff = { escalated: true, waitMinutes, reason };

        const sessionExistsRes = await fetch(
          `${firestoreBase}/chatSessions/${encodeURIComponent(sessionId)}`,
          { headers: { Authorization: `Bearer ${idToken}` } }
        ).catch(() => null);
        const sessionExists = Boolean(sessionExistsRes && sessionExistsRes.ok);

        const sessionData = {
          uid: authenticatedUid,
          domain,
          language: requestedLang,
          status: 'escalated',
          whatsappPhone: ctxPhone,
          estimatedWaitMins: waitMinutes,
          escalatedReason: reason,
          contextPage: ctxPage,
          contextPlan: livePlanName,
          lastError: ctxLastError,
          unreadCount: 0,
          lastMessagePreview: reason.slice(0, 180),
        };

        await fsCommitDoc({
          idToken,
          collectionName: 'chatSessions',
          docId: sessionId,
          data: sessionData,
          serverTimestampFields: sessionExists ? ['updatedAt'] : ['createdAt', 'updatedAt'],
          updateMask: sessionExists
            ? [
                'uid',
                'domain',
                'language',
                'status',
                'whatsappPhone',
                'estimatedWaitMins',
                'escalatedReason',
                'contextPage',
                'contextPlan',
                'lastError',
                'unreadCount',
                'lastMessagePreview',
                'updatedAt',
              ]
            : undefined,
        });

        await appendAiSupportAudit({
          idToken,
          uid: authenticatedUid,
          email: caller!.email,
          domain,
          action: 'ai_tool_escalate_to_human',
          targetCollection: 'chatSessions',
          targetId: sessionId,
          summary: `Escalated ${domain} chat to human agent (~${waitMinutes} min wait): ${reason.slice(0, 120)}`,
        });
        toolEvents.push({
          tool: 'escalate_to_human',
          summary: `Human specialist assigned (~${waitMinutes} min wait)`,
          data: humanHandoff,
        });
        return {
          escalated: true,
          estimatedWaitMinutes: waitMinutes,
          whatsappSupport: '+91 8294505617',
        };
      }

      return { error: `Unknown tool ${name}` };
    }

    try {
      const { ai } = getAiClients();

      const recentHistory = Array.isArray(body.history)
        ? body.history
            .slice(-8)
            .filter((h) => typeof h?.text === 'string' && h.text.trim())
            .map((h) => `${h.sender === 'user' ? 'User' : 'Assistant'}: ${h.text!.trim().slice(0, 500)}`)
            .join('\n')
        : '';

      const langRule =
        requestedLang === 'auto'
          ? 'Detect the user message language (English, Hindi, Marathi, Gujarati, Tamil, or Kannada) and reply clearly in that same language and script.'
          : `Reply strictly in language code "${requestedLang}" using its native script (hi=हिन्दी, mr=मराठी, gu=ગુજરાતી, ta=தமிழ், kn=ಕನ್ನಡ, en=English).`;

      const systemInstruction = `You are GoConnect Support AI for India's blue & grey collar workforce platform.
Caller domain: ${domain === 'employer' ? 'Employer (hiring verified trades, paying-employer priority=' + isPayingEmployer + ')' : 'Employee / Worker'}.
Context: Page=${ctxPage}, Plan=${livePlanName}, LastError=${ctxLastError || 'none'}.
${langRule}
HARD GUARDRAILS (NEVER VIOLATE):
1. NEVER issue refunds, add wallet credits, approve replacement claims, or promise instant financial payouts. Only Verification/Finance/Replacement teams decide claims — offer to raise a routed ticket or schedule a callback instead.
2. NEVER reveal any worker phone number, street address, or personal email.
3. Keep answers clear, concise, friendly, and formatted for mobile screens (<= 140 words).
4. Use tools when helpful (search_knowledge_base for policy questions, get_my_account_summary for plan/ticket checks, create_ticket when user asks to file a ticket, schedule_callback when user wants a phone call, escalate_to_human when user wants a live human agent or issue is urgent/unresolved).
5. At the VERY END of your response, append a single line: [[META:{"lang":"<2-letter code>","confidence":<0.0 to 1.0>,"actions":["raise_ticket","schedule_callback"]}]] (include only genuinely useful actions from raise_ticket, schedule_callback, human_handoff).`;

      const userParts: Array<Record<string, unknown>> = [];
      const promptBlock = [
        recentHistory ? `Recent Conversation:\n${recentHistory}\n` : '',
        `Current User Message: ${rawMessage || '(Attached screenshot for review)'}`,
      ]
        .filter(Boolean)
        .join('\n');
      userParts.push({ type: 'text', text: promptBlock });
      if (imageBase64 && imageMimeType) {
        userParts.push({
          type: 'image',
          mime_type: imageMimeType,
          data: imageBase64,
        });
      }

      let conversationInput: unknown = [{ type: 'user_input', content: userParts }];
      const { result: initialInteraction, modelUsed: initialModel } = await withModelFallback(
        ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        (model) =>
          ai.interactions.create({
            model,
            store: false,
            system_instruction: systemInstruction,
            tools,
            ...(model.startsWith('gemini-4')
              ? { generation_config: { thinking_level: 'low' as const } }
              : {}),
            input: conversationInput as any,
          })
      );

      let interaction = initialInteraction;
      let activeModel = initialModel;

      // Process up to 3 rounds of server-side tool execution
      for (let round = 0; round < 3; round++) {
        const calls = ((interaction.steps ?? []) as Array<any>).filter(
          (s) => s.type === 'function_call'
        );
        if (calls.length === 0) break;

        const resultSteps = await Promise.all(
          calls.map(async (call) => {
            const output = await executeSupportTool(
              String(call.name || ''),
              (call.arguments && typeof call.arguments === 'object' ? call.arguments : {}) as Record<
                string,
                any
              >
            );
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify(output),
            };
          })
        );

        const prevInput = Array.isArray(conversationInput) ? conversationInput : [];
        conversationInput = [...prevInput, ...(interaction.steps ?? []), ...resultSteps];
        const nextModels =
          activeModel === 'gemini-4-hydrogen'
            ? ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']
            : ['gemini-3.5-flash-lite'];
        const nextTurn = await withModelFallback(nextModels, (model) =>
          ai.interactions.create({
            model,
            store: false,
            system_instruction: systemInstruction,
            tools,
            ...(model.startsWith('gemini-4')
              ? { generation_config: { thinking_level: 'low' as const } }
              : {}),
            input: conversationInput as any,
          })
        );
        interaction = nextTurn.result;
        activeModel = nextTurn.modelUsed;
      }

      let rawReply =
        interaction.output_text ||
        'I am here to help. You can also raise a routed ticket or book a language-matched callback below.';
      let detectedLanguage = requestedLang === 'auto' ? 'en' : requestedLang;
      let confidence = 0.88;
      let suggestedActions: string[] = ['raise_ticket', 'schedule_callback'];

      const metaMatch = rawReply.match(/\[\[META:(\{.*?\})\]\]\s*$/);
      if (metaMatch) {
        rawReply = rawReply.replace(/\[\[META:\{.*?\}\]\]\s*$/, '').trim();
        try {
          const parsedMeta = JSON.parse(metaMatch[1]) as {
            lang?: string;
            confidence?: number;
            actions?: string[];
          };
          if (typeof parsedMeta.lang === 'string' && parsedMeta.lang.length <= 6) {
            detectedLanguage = parsedMeta.lang;
          }
          if (typeof parsedMeta.confidence === 'number') {
            confidence = Math.min(1, Math.max(0, parsedMeta.confidence));
          }
          if (Array.isArray(parsedMeta.actions)) {
            suggestedActions = parsedMeta.actions.slice(0, 4);
          }
        } catch {
          // Ignore malformed meta tail
        }
      }

      const lowConfidence = confidence < 0.62;
      if (lowConfidence && !suggestedActions.includes('schedule_callback')) {
        suggestedActions.push('schedule_callback');
      }

      res.json({
        sessionId,
        model: activeModel,
        reply: rawReply,
        detectedLanguage,
        confidence,
        lowConfidence,
        suggestedActions,
        toolEvents,
        humanHandoff,
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Support AI could not process this request.');
      console.error('Support AI chat error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 5d. Privacy Data Splitting, Server Match Scoring & Candidate Unlock APIs
  // --------------------------------------------------------------------------
  const firestoreRestBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;

  function toFsAnyValue(v: unknown): Record<string, unknown> {
    if (v === null) return { nullValue: null };
    if (typeof v === 'string') return { stringValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return { integerValue: '0' };
      return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    }
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (Array.isArray(v)) {
      return {
        arrayValue: {
          values: v.filter((x) => x !== undefined).map((item) => toFsAnyValue(item)),
        },
      };
    }
    if (typeof v === 'object') {
      const nestedFields: Record<string, unknown> = {};
      for (const [nk, nv] of Object.entries(v as Record<string, unknown>)) {
        if (nv !== undefined) {
          nestedFields[nk] = toFsAnyValue(nv);
        }
      }
      return { mapValue: { fields: nestedFields } };
    }
    return { stringValue: String(v) };
  }

  function toFsFieldsRich(obj: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined) continue;
      out[k] = toFsAnyValue(v);
    }
    return out;
  }

  function fromFsValue(val: any): any {
    if (!val || typeof val !== 'object') return undefined;
    if ('nullValue' in val) return null;
    if ('stringValue' in val) return val.stringValue;
    if ('booleanValue' in val) return Boolean(val.booleanValue);
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('timestampValue' in val) return String(val.timestampValue);
    if ('arrayValue' in val) {
      return Array.isArray(val.arrayValue?.values)
        ? val.arrayValue.values.map(fromFsValue)
        : [];
    }
    if ('mapValue' in val) {
      const out: Record<string, any> = {};
      const f = val.mapValue?.fields || {};
      for (const [k, v] of Object.entries(f)) {
        out[k] = fromFsValue(v);
      }
      return out;
    }
    return undefined;
  }

  function fsDocToJs(fields: Record<string, any> | undefined): Record<string, any> {
    const out: Record<string, any> = {};
    if (!fields) return out;
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFsValue(v);
    }
    return out;
  }

  async function fsGetDoc(
    idToken: string,
    collectionName: string,
    docId: string
  ): Promise<{ exists: boolean; data: Record<string, any> }> {
    const url = `${firestoreRestBase}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${idToken}` } });
    if (r.status === 404) return { exists: false, data: {} };
    if (!r.ok) {
      const txt = await r.text().catch(() => '');
      throw new Error(`Firestore read failed (${r.status}) on ${collectionName}/${docId}: ${txt}`);
    }
    const json = (await r.json()) as { fields?: Record<string, any> };
    return { exists: true, data: fsDocToJs(json.fields) };
  }

  async function fsQueryEq(
    idToken: string,
    collectionId: string,
    fieldPath: string,
    value: string,
    maxRows = 50
  ): Promise<Array<{ id: string; data: Record<string, any> }>> {
    const r = await fetch(`${firestoreRestBase}:runQuery`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: 'EQUAL',
              value: { stringValue: value },
            },
          },
          limit: maxRows,
        },
      }),
    });
    if (!r.ok) return [];
    const rows = (await r.json()) as Array<{ document?: { name?: string; fields?: Record<string, any> } }>;
    return rows
      .filter((row) => row.document?.fields && row.document?.name)
      .map((row) => ({
        id: row.document!.name!.split('/').pop() || '',
        data: fsDocToJs(row.document!.fields),
      }));
  }

  async function fsCommitDocRich(params: {
    idToken: string;
    collectionPath: string;
    docId: string;
    data: Record<string, unknown>;
    serverTimestampFields?: string[];
    updateMask?: string[];
  }): Promise<{ ok: boolean; status: number; detail?: string }> {
    const commitUrl = `${firestoreRestBase}:commit`;
    const docPath = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${params.collectionPath}/${params.docId}`;
    const writeOp: Record<string, unknown> = {
      update: {
        name: docPath,
        fields: toFsFieldsRich(params.data),
      },
    };
    if (params.serverTimestampFields && params.serverTimestampFields.length > 0) {
      writeOp.updateTransforms = params.serverTimestampFields.map((fieldPath) => ({
        fieldPath,
        setToServerValue: 'REQUEST_TIME',
      }));
    }
    if (params.updateMask && params.updateMask.length > 0) {
      writeOp.updateMask = { fieldPaths: params.updateMask };
    }
    const r = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.idToken}`,
      },
      body: JSON.stringify({ writes: [writeOp] }),
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => '');
      return { ok: false, status: r.status, detail };
    }
    return { ok: true, status: r.status };
  }

  async function getActiveMatchWeights(idToken: string) {
    try {
      const res = await fsGetDoc(idToken, 'matchSettings', 'default');
      if (res.exists) return res.data;
    } catch {
      // Fallback to default match weights
    }
    return DEFAULT_MATCH_WEIGHTS;
  }

  function computeServerCvUnlockPrice(params: {
    collarType?: string;
    primaryTrade?: string;
    verified?: boolean;
  }): number {
    const trade = String(params.primaryTrade || '').toLowerCase();
    const isHighDemand =
      trade.includes('cnc') ||
      trade.includes('electrician') ||
      trade.includes('welder') ||
      trade.includes('machinist') ||
      trade.includes('supervisor');
    if (params.collarType === 'grey') {
      if (params.verified) return isHighDemand ? 69 : 59;
      return isHighDemand ? 49 : 39;
    }
    if (params.verified) return isHighDemand ? 45 : 39;
    return isHighDemand ? 35 : 29;
  }

  function isValidDocId(id: string): boolean {
    return /^[a-zA-Z0-9_-]{2,128}$/.test(id);
  }

  function todayDateIsoServer(): string {
    return new Date().toISOString().slice(0, 10);
  }

  // 5d-1. Worker Preview Sync (splits PII into /private/info and generates maskedName)
  app.post('/api/worker/sync-preview', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to save your profile.' });
      return;
    }
    if (!enforceRateLimit(req, res, 'worker-sync', 20, 60_000, caller.uid)) {
      return;
    }
    const idToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const parsedBody = parseBody(syncPreviewBodySchema, req.body, res);
    if (!parsedBody) return;
    const body = parsedBody as Record<string, any>;
    const targetUid =
      caller.isAdmin && typeof body.candidateId === 'string' && isValidDocId(body.candidateId)
        ? body.candidateId
        : caller.uid;

    const cleanFullName = String(body.fullName).trim().slice(0, 100);
    const maskedName = maskName(cleanFullName);

    try {
      const existingResumeSnap = await fsGetDoc(idToken, 'resumes', targetUid);
      const existingPrivSnap = await fsGetDoc(idToken, `users/${targetUid}/private`, 'info');
      const existingResume = existingResumeSnap.data;
      const existingPriv = existingPrivSnap.data;

      const email = String(body.email ?? existingPriv.email ?? caller.email ?? 'worker@goconnect.in')
        .trim()
        .slice(0, 160);
      const phone = String(body.phone ?? existingPriv.phone ?? '+910000000000')
        .trim()
        .slice(0, 24);
      const whatsapp = String(body.whatsapp ?? existingPriv.whatsapp ?? phone)
        .trim()
        .slice(0, 24);
      const streetAddress = String(
        body.streetAddress ?? existingPriv.streetAddress ?? `${body.area || body.city || 'India'}`
      )
        .trim()
        .slice(0, 240);
      const resumePdfUrl = String(body.resumePdfUrl ?? existingPriv.resumePdfUrl ?? '').trim().slice(0, 400);
      const resumePdfName = String(body.resumePdfName ?? existingPriv.resumePdfName ?? '').trim().slice(0, 120);

      // Persist PII strictly into users/{uid}/private/info
      const privWrite = await fsCommitDocRich({
        idToken,
        collectionPath: `users/${targetUid}/private`,
        docId: 'info',
        data: {
          uid: targetUid,
          fullName: cleanFullName,
          email: email.length >= 3 ? email : 'worker@goconnect.in',
          phone: phone.length >= 7 ? phone : '+910000000000',
          whatsapp: whatsapp.length >= 7 ? whatsapp : undefined,
          streetAddress: streetAddress.length >= 3 ? streetAddress : 'Verified Local Area',
          resumePdfUrl: resumePdfUrl || undefined,
          resumePdfName: resumePdfName || undefined,
        },
        serverTimestampFields: ['updatedAt'],
      });
      if (!privWrite.ok) {
        res.status(400).json({ error: `Unable to save private contact info: ${privWrite.detail}` });
        return;
      }

      const nowCode =
        existingResume.resumeCode ||
        `GC-${targetUid.slice(0, 4).toUpperCase()}-${String(Date.now()).slice(-4)}`;
      const resumePayload: Record<string, unknown> = {
        candidateId: targetUid,
        resumeCode: nowCode,
        maskedName,
        headline: String(body.headline ?? existingResume.headline ?? 'Skilled Trade Professional').trim().slice(0, 140),
        collarType: body.collarType === 'grey' ? 'grey' : existingResume.collarType === 'grey' ? 'grey' : 'blue',
        primaryTrade: String(body.primaryTrade ?? existingResume.primaryTrade ?? 'General Technician').trim().slice(0, 60),
        experienceYears: Math.min(60, Math.max(0, Number(body.experienceYears ?? existingResume.experienceYears ?? 0))),
        area: String(body.area ?? existingResume.area ?? '').trim().slice(0, 80),
        city: String(body.city ?? existingResume.city ?? 'Pune').trim().slice(0, 80),
        state: String(body.state ?? existingResume.state ?? 'Maharashtra').trim().slice(0, 80),
        expectedWage: Math.min(1000000, Math.max(0, Number(body.expectedWage ?? existingResume.expectedWage ?? 18000))),
        wagePeriod: body.wagePeriod === 'hourly' ? 'hourly' : existingResume.wagePeriod === 'hourly' ? 'hourly' : 'monthly',
        shiftPreference: ['day', 'night', 'rotational', 'flexible'].includes(body.shiftPreference)
          ? body.shiftPreference
          : existingResume.shiftPreference || 'day',
        availability: ['immediate', '15_days', '30_days'].includes(body.availability)
          ? body.availability
          : existingResume.availability || 'immediate',
        educationLevel: String(body.educationLevel ?? existingResume.educationLevel ?? 'ITI / High School').trim().slice(0, 80),
        skills: Array.isArray(body.skills) ? body.skills.slice(0, 12).map((s: any) => String(s).trim()).filter(Boolean) : existingResume.skills || ['Safety Compliance'],
        certifications: Array.isArray(body.certifications) ? body.certifications.slice(0, 8).map((s: any) => String(s).trim()).filter(Boolean) : existingResume.certifications || [],
        languages: Array.isArray(body.languages) ? body.languages.slice(0, 6).map((s: any) => String(s).trim()).filter(Boolean) : existingResume.languages || ['Hindi'],
        workHistorySummary: String(
          body.workHistorySummary ?? existingResume.workHistorySummary ?? 'Verified hands-on shift experience.'
        )
          .trim()
          .slice(0, 1000),
        voiceIntroSummary: String(body.voiceIntroSummary ?? existingResume.voiceIntroSummary ?? '').trim().slice(0, 280),
        verifiedBadge: existingResume.verifiedBadge || (caller.isAdmin ? 'verified' : 'unverified'),
        ratingAvg: typeof existingResume.ratingAvg === 'number' ? existingResume.ratingAvg : 0,
        reviewCount: typeof existingResume.reviewCount === 'number' ? existingResume.reviewCount : 0,
      };
      if (existingResume.verificationNote) {
        resumePayload.verificationNote = existingResume.verificationNote;
      }
      if (typeof existingResume.suspended === 'boolean') {
        resumePayload.suspended = existingResume.suspended;
      }
      if (existingResumeSnap.exists && existingResume.createdAt) {
        resumePayload.createdAt = new Date(existingResume.createdAt);
      }

      const resWrite = await fsCommitDocRich({
        idToken,
        collectionPath: 'resumes',
        docId: targetUid,
        data: resumePayload,
        serverTimestampFields: existingResumeSnap.exists ? ['updatedAt'] : ['createdAt', 'updatedAt'],
      });
      if (!resWrite.ok) {
        res.status(400).json({ error: `Unable to save public resume preview: ${resWrite.detail}` });
        return;
      }

      // Recalculate match scores on worker's existing open applications
      const weights = await getActiveMatchWeights(idToken);
      const apps = await fsQueryEq(idToken, 'applications', 'candidateId', targetUid, 25);
      let recalculatedCount = 0;
      const nowIso = new Date().toISOString();

      await Promise.all(
        apps.map(async ({ id: appId, data: app }) => {
          if (app.withdrawn === true || app.status === 'rejected' || app.status === 'replaced') return;
          const jobSnap = await fsGetDoc(idToken, 'jobs', String(app.jobId || ''));
          if (!jobSnap.exists) return;
          const matchRes = computeMatchScore(resumePayload as any, jobSnap.data as any, weights);
          const prevHist = Array.isArray(app.matchHistory) ? app.matchHistory.slice(-9) : [];
          const nextHist = [...prevHist, { score: matchRes.matchScore, reason: 'worker_updated', atIso: nowIso }];

          await fsCommitDocRich({
            idToken,
            collectionPath: 'applications',
            docId: appId,
            data: {
              ...app,
              createdAt: app.createdAt ? new Date(app.createdAt) : new Date(),
              maskedName,
              candidateName: maskedName,
              candidateTrade: String(resumePayload.primaryTrade),
              matchScore: matchRes.matchScore,
              matchHistory: nextHist,
            },
            serverTimestampFields: ['matchUpdatedAt', 'updatedAt'],
            updateMask: [
              'maskedName',
              'candidateName',
              'candidateTrade',
              'matchScore',
              'matchHistory',
              'matchUpdatedAt',
              'updatedAt',
            ],
          });

          await fsCommitDocRich({
            idToken,
            collectionPath: 'matchDebug',
            docId: appId,
            data: {
              applicationId: appId,
              jobId: String(app.jobId),
              candidateId: targetUid,
              matchScore: matchRes.matchScore,
              factorsUsed: matchRes.factorsUsed,
              breakdownSummary: matchRes.breakdownSummary,
            },
            serverTimestampFields: ['createdAt', 'updatedAt'],
          });
          recalculatedCount += 1;
        })
      );

      res.json({ ok: true, maskedName, recalculatedCount });
    } catch (error) {
      console.error('sync-preview error:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to sync profile.' });
    }
  });

  // 5d-2. Application Submit + Server Match Score + Masked Notification (onApplicationCreate)
  app.post('/api/applications/submit', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to apply for jobs.' });
      return;
    }
    if (!enforceRateLimit(req, res, 'app-submit', 20, 60_000, caller.uid)) {
      return;
    }
    const idToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const body = parseBody(applicationSubmitBodySchema, req.body, res);
    if (!body) return;
    const jobId = body.jobId;

    const candidateId =
      caller.isAdmin && typeof body.candidateId === 'string' && isValidDocId(body.candidateId)
        ? body.candidateId
        : caller.uid;

    try {
      const [jobSnap, resumeSnap, weights] = await Promise.all([
        fsGetDoc(idToken, 'jobs', jobId),
        fsGetDoc(idToken, 'resumes', candidateId),
        getActiveMatchWeights(idToken),
      ]);

      if (!jobSnap.exists) {
        res.status(404).json({ error: 'Job opening not found.' });
        return;
      }
      const job = jobSnap.data;
      if (job.status !== 'open') {
        res.status(400).json({ error: 'This job opening is no longer accepting applications.' });
        return;
      }
      if (!resumeSnap.exists) {
        res.status(400).json({ error: 'Please complete your Digital Resume before applying.' });
        return;
      }
      const resume = resumeSnap.data;
      if (resume.suspended === true) {
        res.status(403).json({ error: 'Your worker profile is currently suspended from applying.' });
        return;
      }

      const maskedName = String(resume.maskedName || maskName(resume.fullName));
      const matchRes = computeMatchScore(resume as any, job as any, weights);
      const appId = `${jobId}_${candidateId}`;
      const nowIso = new Date().toISOString();
      const screeningAnswers = Array.isArray(body.screeningAnswers)
        ? body.screeningAnswers.slice(0, 6).map((s) => String(s).trim().slice(0, 240)).filter(Boolean)
        : [];
      const coverNote = String(body.coverNote || '').trim().slice(0, 600);

      const appWrite = await fsCommitDocRich({
        idToken,
        collectionPath: 'applications',
        docId: appId,
        data: {
          jobId,
          jobTitle: String(job.title || 'Job Opening').slice(0, 120),
          employerId: String(job.employerId),
          companyName: String(job.companyName || 'Employer').slice(0, 120),
          candidateId,
          candidateName: maskedName,
          maskedName,
          candidateTrade: String(resume.primaryTrade || 'General Worker').slice(0, 60),
          candidateVerified: resume.verifiedBadge === 'verified',
          coverNote,
          screeningAnswers,
          status: 'applied',
          withdrawn: false,
          matchScore: matchRes.matchScore,
          matchHistory: [{ score: matchRes.matchScore, reason: 'applied', atIso: nowIso }],
        },
        serverTimestampFields: ['matchUpdatedAt', 'createdAt', 'updatedAt'],
      });

      if (!appWrite.ok) {
        res.status(400).json({ error: `Unable to submit application: ${appWrite.detail}` });
        return;
      }

      // Admin-only breakdown record (NEVER exposed to employers)
      await fsCommitDocRich({
        idToken,
        collectionPath: 'matchDebug',
        docId: appId,
        data: {
          applicationId: appId,
          jobId,
          candidateId,
          matchScore: matchRes.matchScore,
          factorsUsed: matchRes.factorsUsed,
          breakdownSummary: matchRes.breakdownSummary,
        },
        serverTimestampFields: ['createdAt', 'updatedAt'],
      }).catch(() => {});

      // Masked notification to Employer
      const matchBadgeText =
        matchRes.matchScore !== null ? `${matchRes.matchScore}% match` : 'New profile';
      const notifId = `notif_app_${appId.slice(0, 90)}`;
      await fsCommitDocRich({
        idToken,
        collectionPath: 'notifications',
        docId: notifId,
        data: {
          recipientId: String(job.employerId),
          recipientRole: 'employer',
          campaignId: `app_match_${jobId.slice(0, 24)}`,
          campaignName: 'Applicant Match Alert',
          channel: 'in_app',
          subject: `${maskedName} applied to ${String(job.title).slice(0, 60)} · ${matchBadgeText}`,
          body: `${maskedName} (${resume.primaryTrade}, ${resume.city}) applied for ${job.title}. Open Candidates to view the preview and unlock contact details.`,
          read: false,
          clicked: false,
          ctaLabel: 'Review Applicant',
          ctaTab: 'candidates',
        },
        serverTimestampFields: ['createdAt', 'updatedAt'],
      }).catch(() => {});

      res.json({
        ok: true,
        applicationId: appId,
        maskedName,
        matchScore: matchRes.matchScore,
      });
    } catch (error) {
      console.error('application submit error:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to submit application.' });
    }
  });

  // 5d-3. Recalculate Match Scores when Employer updates a Job
  app.post('/api/employer/recalculate-matches', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller || (caller.role !== 'employer' && !caller.isAdmin)) {
      res.status(403).json({ error: 'Employer access required.' });
      return;
    }
    if (!enforceRateLimit(req, res, 'recalc-matches', 10, 60_000, caller.uid)) {
      return;
    }
    const idToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const body = parseBody(recalculateMatchesBodySchema, req.body, res);
    if (!body) return;
    const jobId = body.jobId;

    try {
      const jobSnap = await fsGetDoc(idToken, 'jobs', jobId);
      if (!jobSnap.exists) {
        res.status(404).json({ error: 'Job not found.' });
        return;
      }
      if (!caller.isAdmin && jobSnap.data.employerId !== caller.uid) {
        res.status(403).json({ error: 'You do not own this job posting.' });
        return;
      }

      const [weights, apps] = await Promise.all([
        getActiveMatchWeights(idToken),
        fsQueryEq(idToken, 'applications', 'jobId', jobId, 50),
      ]);
      const nowIso = new Date().toISOString();
      let updatedCount = 0;

      await Promise.all(
        apps.map(async ({ id: appId, data: app }) => {
          if (app.withdrawn === true || app.status === 'rejected' || app.status === 'replaced') return;
          const resSnap = await fsGetDoc(idToken, 'resumes', String(app.candidateId || ''));
          if (!resSnap.exists) return;
          const matchRes = computeMatchScore(resSnap.data as any, jobSnap.data as any, weights);
          const prevHist = Array.isArray(app.matchHistory) ? app.matchHistory.slice(-9) : [];
          const nextHist = [...prevHist, { score: matchRes.matchScore, reason: 'job_updated', atIso: nowIso }];

          const appUpdate = await fsCommitDocRich({
            idToken,
            collectionPath: 'applications',
            docId: appId,
            data: {
              ...app,
              createdAt: app.createdAt ? new Date(app.createdAt) : new Date(),
              matchScore: matchRes.matchScore,
              matchHistory: nextHist,
            },
            serverTimestampFields: ['matchUpdatedAt', 'updatedAt'],
            updateMask: ['matchScore', 'matchHistory', 'matchUpdatedAt', 'updatedAt'],
          });
          if (appUpdate.ok) {
            updatedCount += 1;
          }
          await fsCommitDocRich({
            idToken,
            collectionPath: 'matchDebug',
            docId: appId,
            data: {
              applicationId: appId,
              jobId,
              candidateId: String(app.candidateId),
              matchScore: matchRes.matchScore,
              factorsUsed: matchRes.factorsUsed,
              breakdownSummary: matchRes.breakdownSummary,
            },
            serverTimestampFields: ['createdAt', 'updatedAt'],
          }).catch(() => {});
        })
      );

      res.json({ ok: true, updatedCount });
    } catch (error) {
      console.error('recalculate-matches error:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to recalculate matches.' });
    }
  });

  // 5d-4. Server Unlock Quote (getUnlockQuote)
  app.post('/api/employer/unlock-quote', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller || (caller.role !== 'employer' && !caller.isAdmin)) {
      res.status(403).json({ error: 'Employer access required to quote unlock.' });
      return;
    }
    if (!enforceRateLimit(req, res, 'unlock-quote', 20, 60_000, caller.uid)) {
      return;
    }
    const idToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const body = parseBody(unlockQuoteBodySchema, req.body, res);
    if (!body) return;
    const workerId = body.workerId;
    const applicationId = body.applicationId || '';

    const employerId = caller.uid;
    const unlockId = `${employerId}_${workerId}`;

    try {
      const [unlockSnap, resumeSnap, entSnap, appSnap] = await Promise.all([
        fsGetDoc(idToken, 'unlocks', unlockId),
        fsGetDoc(idToken, 'resumes', workerId),
        fsGetDoc(idToken, 'entitlements', employerId),
        isValidDocId(applicationId)
          ? fsGetDoc(idToken, 'applications', applicationId)
          : Promise.resolve({ exists: false, data: {} as Record<string, any> }),
      ]);

      const ent = entSnap.exists ? entSnap.data : {};
      const expMs = ent.expiresAt ? new Date(ent.expiresAt).getTime() : 0;
      const activeBundle =
        ent.status === 'active' && expMs > Date.now() && Number(ent.cvUnlocksRemaining || 0) > 0;
      const bundleCredits = activeBundle ? Math.max(0, Number(ent.cvUnlocksRemaining || 0)) : 0;
      const walletBalance = Math.max(0, Number(ent.creditsBalance || 0));
      const today = todayDateIsoServer();
      const unlocksToday = ent.dailyUnlockDate === today ? Number(ent.unlocksTodayCount || 0) : 0;
      const dailyRemaining = Math.max(0, 25 - unlocksToday);

      const resume = resumeSnap.data;
      const workerSuspended = resumeSnap.exists && resume.suspended === true;
      const workerWithdrawn = appSnap.exists && appSnap.data.withdrawn === true;

      let jobClosed = false;
      if (appSnap.exists && isValidDocId(String(appSnap.data.jobId || ''))) {
        const jobSnap = await fsGetDoc(idToken, 'jobs', String(appSnap.data.jobId));
        if (jobSnap.exists && jobSnap.data.status === 'closed') {
          jobClosed = true;
        }
      }

      if (unlockSnap.exists) {
        const remainingCredits = bundleCredits > 0 ? bundleCredits : walletBalance;
        res.json({
          alreadyUnlocked: true,
          creditCost: 0,
          unitLabel: bundleCredits > 0 ? 'credit' : 'wallet_inr',
          creditsRemaining: remainingCredits,
          remainingAfterUnlock: remainingCredits,
          hasPlanOrCredits: true,
          canUnlock: true,
          jobClosed,
          workerWithdrawn,
          workerSuspended,
          dailyRemaining,
          refundPolicyText: REFUND_POLICY_LINE,
        });
        return;
      }

      const rupeeCost = computeServerCvUnlockPrice({
        collarType: resume.collarType,
        primaryTrade: resume.primaryTrade,
        verified: resume.verifiedBadge === 'verified',
      });

      const useBundle = bundleCredits > 0;
      const hasWallet = walletBalance >= rupeeCost || Boolean(ent.autoTopUpEnabled);
      const hasPlanOrCredits = useBundle || hasWallet;

      const creditCost = useBundle ? 1 : hasWallet ? rupeeCost : 1;
      const unitLabel = useBundle || !hasWallet ? 'credit' : 'wallet_inr';
      const creditsRemaining = useBundle ? bundleCredits : hasWallet ? walletBalance : 0;
      const remainingAfterUnlock = useBundle
        ? Math.max(0, bundleCredits - 1)
        : hasWallet
          ? Math.max(0, walletBalance - rupeeCost)
          : 0;

      let blockReason: string | undefined;
      if (!resumeSnap.exists) blockReason = 'Candidate profile is no longer available.';
      else if (workerSuspended) blockReason = 'This worker profile is currently suspended.';
      else if (workerWithdrawn) blockReason = 'This applicant withdrew their application.';
      else if (jobClosed) blockReason = 'This job post is closed. Reopen it to unlock applicants.';
      else if (dailyRemaining <= 0) blockReason = 'Daily limit reached (25 unlocks/day). Try again tomorrow.';
      else if (!hasPlanOrCredits) blockReason = 'You have 0 unlock credits remaining. Choose a plan to continue.';

      res.json({
        alreadyUnlocked: false,
        creditCost,
        unitLabel,
        creditsRemaining,
        remainingAfterUnlock,
        hasPlanOrCredits,
        canUnlock: !blockReason,
        jobClosed,
        workerWithdrawn,
        workerSuspended,
        dailyRemaining,
        refundPolicyText: REFUND_POLICY_LINE,
        blockReason,
      });
    } catch (error) {
      console.error('unlock-quote error:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch unlock quote.' });
    }
  });

  // 5d-5. Idempotent Server Candidate Unlock (unlockCandidate)
  app.post('/api/employer/unlock-candidate', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller || (caller.role !== 'employer' && !caller.isAdmin)) {
      res.status(403).json({ error: 'Employer access required to unlock candidates.' });
      return;
    }
    if (!enforceRateLimit(req, res, 'unlock-candidate', 15, 60_000, caller.uid)) {
      return;
    }
    const idToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const body = parseBody(unlockCandidateBodySchema, req.body, res);
    if (!body) return;
    const workerId = body.workerId;
    const applicationId = body.applicationId || '';

    const employerId = caller.uid;
    const unlockId = `${employerId}_${workerId}`;

    try {
      const [unlockSnap, resumeSnap, entSnap, empSnap, appSnap] = await Promise.all([
        fsGetDoc(idToken, 'unlocks', unlockId),
        fsGetDoc(idToken, 'resumes', workerId),
        fsGetDoc(idToken, 'entitlements', employerId),
        fsGetDoc(idToken, 'employers', employerId),
        isValidDocId(applicationId)
          ? fsGetDoc(idToken, 'applications', applicationId)
          : Promise.resolve({ exists: false, data: {} as Record<string, any> }),
      ]);

      // Helper to read unlocked private info only when access rule is satisfied
      const loadPrivateInfoSafe = async () => {
        try {
          const privSnap = await fsGetDoc(idToken, `users/${workerId}/private`, 'info');
          if (!privSnap.exists) return null;
          const d = privSnap.data;
          return {
            uid: String(d.uid || workerId),
            fullName: String(d.fullName || ''),
            email: String(d.email || ''),
            phone: String(d.phone || ''),
            whatsapp: String(d.whatsapp || d.phone || ''),
            streetAddress: String(d.streetAddress || ''),
            resumePdfUrl: String(d.resumePdfUrl || ''),
            resumePdfName: String(d.resumePdfName || ''),
          };
        } catch {
          return null;
        }
      };

      // Idempotent path: already unlocked -> return PII with 0 charge
      if (unlockSnap.exists) {
        const priv = await loadPrivateInfoSafe();
        const ent = entSnap.data;
        const bundleCredits = Math.max(0, Number(ent.cvUnlocksRemaining || 0));
        const walletBalance = Math.max(0, Number(ent.creditsBalance || 0));
        res.json({
          alreadyUnlocked: true,
          unlockId,
          costCredits: 0,
          remainingCredits: bundleCredits > 0 ? bundleCredits : walletBalance,
          usedBundleUnlock: Boolean(unlockSnap.data.usedBundleUnlock),
          refundEligibleUntilIso: String(
            unlockSnap.data.refundEligibleUntil || new Date(Date.now() + 48 * 3600_000).toISOString()
          ),
          privateInfo: priv,
        });
        return;
      }

      if (!resumeSnap.exists) {
        res.status(404).json({ error: 'Candidate profile not found.' });
        return;
      }
      const resume = resumeSnap.data;
      if (resume.suspended === true) {
        res.status(403).json({ error: 'This worker profile is currently suspended.' });
        return;
      }
      if (appSnap.exists && appSnap.data.withdrawn === true) {
        res.status(400).json({ error: 'Applicant has withdrawn their application.' });
        return;
      }
      if (appSnap.exists && isValidDocId(String(appSnap.data.jobId || ''))) {
        const jobSnap = await fsGetDoc(idToken, 'jobs', String(appSnap.data.jobId));
        if (jobSnap.exists && jobSnap.data.status === 'closed') {
          res.status(400).json({ error: 'This job post is closed. Reopen it before unlocking.' });
          return;
        }
      }

      if (!entSnap.exists) {
        res.status(402).json({ error: 'No active plan or credits found. Please choose a plan.' });
        return;
      }
      const ent = entSnap.data;
      const today = todayDateIsoServer();
      const unlocksToday = ent.dailyUnlockDate === today ? Number(ent.unlocksTodayCount || 0) : 0;
      if (unlocksToday >= 25) {
        res.status(429).json({ error: 'Daily unlock limit reached (25/day). Please try again tomorrow.' });
        return;
      }

      const expMs = ent.expiresAt ? new Date(ent.expiresAt).getTime() : 0;
      const activeBundle =
        ent.status === 'active' && expMs > Date.now() && Number(ent.cvUnlocksRemaining || 0) > 0;
      const rupeeCost = computeServerCvUnlockPrice({
        collarType: resume.collarType,
        primaryTrade: resume.primaryTrade,
        verified: resume.verifiedBadge === 'verified',
      });
      const walletBalance = Math.max(0, Number(ent.creditsBalance || 0));

      if (!activeBundle && walletBalance < rupeeCost) {
        res.status(402).json({
          error: `Insufficient credits (0 bundle credits and ₹${walletBalance} wallet balance). Choose a plan to unlock.`,
        });
        return;
      }

      const refundUntil = new Date(Date.now() + 48 * 3600_000);
      const unlockPayload = {
        employerId,
        candidateId: workerId,
        candidateTrade: String(resume.primaryTrade || 'General').slice(0, 60),
        candidateVerified: resume.verifiedBadge === 'verified',
        resumeCode: String(resume.resumeCode || `GC-${workerId.slice(0, 6).toUpperCase()}`),
        costCredits: activeBundle ? 0 : rupeeCost,
        usedBundleUnlock: activeBundle,
        refundEligibleUntil: refundUntil,
        refundStatus: 'none',
        paymentModel: activeBundle ? 'bundle' : 'pay_per_cv',
      };

      const unlockCommit = await fsCommitDocRich({
        idToken,
        collectionPath: 'unlocks',
        docId: unlockId,
        data: unlockPayload,
        serverTimestampFields: ['unlockedAt', 'createdAt', 'updatedAt'],
      });
      if (!unlockCommit.ok) {
        res.status(400).json({ error: `Could not record unlock: ${unlockCommit.detail}` });
        return;
      }

      const nextBundleUnlocks = activeBundle
        ? Math.max(0, Number(ent.cvUnlocksRemaining || 0) - 1)
        : Number(ent.cvUnlocksRemaining || 0);
      const nextWalletBalance = activeBundle
        ? walletBalance
        : Math.max(0, walletBalance - rupeeCost);

      const entCommit = await fsCommitDocRich({
        idToken,
        collectionPath: 'entitlements',
        docId: employerId,
        data: {
          ...ent,
          expiresAt: ent.expiresAt ? new Date(ent.expiresAt) : new Date(),
          createdAt: ent.createdAt ? new Date(ent.createdAt) : new Date(),
          cvUnlocksRemaining: nextBundleUnlocks,
          creditsBalance: nextWalletBalance,
          dailyUnlockDate: today,
          unlocksTodayCount: unlocksToday + 1,
        },
        serverTimestampFields: ['updatedAt'],
        updateMask: [
          'cvUnlocksRemaining',
          'creditsBalance',
          'dailyUnlockDate',
          'unlocksTodayCount',
          'updatedAt',
        ],
      });
      if (!entCommit.ok) {
        console.error('Entitlement debit failed after unlock:', entCommit.detail);
      }

      // Ledger entry
      const ledgerId = `led_unlock_${employerId.slice(0, 8)}_${Date.now()}`;
      await fsCommitDocRich({
        idToken,
        collectionPath: 'creditLedger',
        docId: ledgerId,
        data: {
          employerId,
          entryType: 'unlock_debit',
          amountInr: activeBundle ? 0 : rupeeCost,
          creditsDelta: activeBundle ? -1 : -rupeeCost,
          balanceAfterInr: activeBundle ? nextBundleUnlocks : nextWalletBalance,
          reason: activeBundle
            ? `Unlocked ${resume.resumeCode} (1 bundle credit)`
            : `Unlocked ${resume.resumeCode} (₹${rupeeCost} wallet credit)`,
          referenceId: unlockId,
          actorUid: employerId,
          actorRole: caller.isAdmin ? 'admin' : 'employer',
        },
        serverTimestampFields: ['createdAt'],
      }).catch(() => {});

      // Audit log entry
      const auditId = `aud_unlock_${employerId.slice(0, 8)}_${Date.now()}`;
      await fsCommitDocRich({
        idToken,
        collectionPath: 'auditLog',
        docId: auditId,
        data: {
          actorUid: employerId,
          actorEmail: (caller.email || 'employer@goconnect.in').slice(0, 160),
          actorName: String(body.employerName || empSnap.data.companyName || 'Employer').slice(0, 120),
          actorRole: caller.isAdmin ? 'super_admin' : 'employer',
          module: 'payments',
          action: 'candidate_unlock',
          targetCollection: 'unlocks',
          targetId: unlockId,
          summary: `Unlocked worker ${workerId} (${activeBundle ? '1 bundle credit' : `₹${rupeeCost} wallet`})`,
        },
        serverTimestampFields: ['createdAt'],
      }).catch(() => {});

      // ONLY NOW fetch private PII (authorized because unlocks/{employerId}_{workerId} exists!)
      const privateInfo = await loadPrivateInfoSafe();

      res.json({
        alreadyUnlocked: false,
        unlockId,
        costCredits: activeBundle ? 1 : rupeeCost,
        remainingCredits: activeBundle ? nextBundleUnlocks : nextWalletBalance,
        usedBundleUnlock: activeBundle,
        refundEligibleUntilIso: refundUntil.toISOString(),
        privateInfo,
      });
    } catch (error) {
      console.error('unlock-candidate error:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to unlock candidate.' });
    }
  });

  const httpServer = http.createServer(app);

  // --------------------------------------------------------------------------
  // 6. Live Speech-to-Speech Translation WebSocket (gemini-4-live-translate)
  // --------------------------------------------------------------------------
  const liveTranslateWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrlStr = request.url || '';
    if (!reqUrlStr.startsWith('/ws/live-translate')) return;

    const ip = getClientIp(request);
    const wsRate = checkWindowRateLimit(`ws-translate:ip:${ip}`, 12, 60_000);
    if (!wsRate.allowed) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
      socket.destroy();
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(reqUrlStr, 'http://localhost');
    } catch {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    const token = (parsedUrl.searchParams.get('token') || '').trim();
    if (!token) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    void verifyFirebaseIdTokenOnly(token)
      .then((account) => {
        if (!account) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        liveTranslateWss.handleUpgrade(request, socket, head, (ws) => {
          liveTranslateWss.emit('connection', ws, request);
        });
      })
      .catch(() => {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
      });
  });

  liveTranslateWss.on('connection', (clientWs: WebSocket, request) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    const reqUrl = new URL(request.url || '/ws/live-translate', 'http://localhost');
    const rawLang = (reqUrl.searchParams.get('targetLang') || 'hi').trim();
    const targetLanguageCode = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,4})?$/.test(rawLang)
      ? rawLang
      : 'hi';
    const rawVoice = (reqUrl.searchParams.get('voiceName') || '').trim();
    const voiceName = /^[a-zA-Z0-9_-]{1,40}$/.test(rawVoice) ? rawVoice : '';

    (async () => {
      try {
        const { betaAi } = getAiClients();

        const liveConfig: Record<string, any> = {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode,
            echoTargetLanguage: false,
          },
        };

        if (voiceName) {
          liveConfig.speechConfig = {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          };
        }

        const session = await betaAi.live.connect({
          model: 'gemini-4-live-translate',
          config: liveConfig,
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (closed || clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ interrupted: true }));
              }
              if (content?.inputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ inputTranscript: content.inputTranscription.text })
                );
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ outputTranscript: content.outputTranscription.text })
                );
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                }
              }
            },
            onerror: (err) => {
              if (!closed && clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(
                  JSON.stringify({
                    error: formatGeminiErrorMessage(err, 'Live translation session error.'),
                  })
                );
              }
            },
            onclose: () => {
              if (!closed && clientWs.readyState === WebSocket.OPEN) {
                clientWs.close();
              }
            },
          },
        });

        if (closed) {
          session.close();
          return;
        }
        liveSession = session;
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ ready: true, targetLanguageCode }));
        }
      } catch (err) {
        const msg = formatGeminiErrorMessage(err, 'Failed to connect live translator.');
        console.error('Live translate connect error:', err);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ error: msg }));
          clientWs.close();
        }
      }
    })();

    clientWs.on('message', (data) => {
      if (!liveSession || closed) return;
      const rawLen = Array.isArray(data)
        ? data.reduce((s, b) => s + b.length, 0)
        : Buffer.isBuffer(data)
          ? data.length
          : data instanceof ArrayBuffer
            ? data.byteLength
            : Buffer.byteLength(String(data));
      if (rawLen > 512 * 1024) return;
      try {
        const parsed = JSON.parse(data.toString());
        if (
          typeof parsed.audio === 'string' &&
          parsed.audio.length > 0 &&
          parsed.audio.length <= 512 * 1024
        ) {
          liveSession.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      closed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    });
  });

  // Lightweight healthcheck endpoints for Cloud Run & uptime probes
  app.get(['/healthz', '/api/health'], (_req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtml);
      });
    } else {
      console.warn('Production build dist/index.html not found; falling back to Vite middleware');
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          allowedHosts: true,
          ws: { server: httpServer },
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    }
  }

  const serverInstance = httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`GoConnect server running on http://0.0.0.0:${PORT}`);
  });

  const handleShutdown = () => {
    serverInstance.close(() => {
      process.exit(0);
    });
  };
  process.on('SIGTERM', handleShutdown);
  process.on('SIGINT', handleShutdown);
}

startServer();
