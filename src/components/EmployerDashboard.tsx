import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BadgeCheck,
  Briefcase,
  Building2,
  Coins,
  CreditCard,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { runAiSearch } from '../lib/aiSearch';
import {
  canPublishJob,
  ensureEmployerEntitlement,
  hasAnyPaidAccess,
  isEntitlementActive,
  request48hCreditRefund,
  unlockCandidateProfile,
} from '../lib/billingService';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { getEmployerCopy, SupportedLanguage } from '../lib/i18n';
import { computeCvUnlockPrice } from '../lib/paymentGateway';
import {
  BLUE_COLLAR_TRADES,
  FIELD_LIMITS,
  GREY_COLLAR_TRADES,
  sanitizeString,
  sanitizeStringList,
  validateLength,
} from '../lib/validation';
import {
  ApplicationStatus,
  AvailabilityWindow,
  CandidateUnlock,
  CollarType,
  CouponCode,
  CreditLedgerEntry,
  DigitalResume,
  EmployerEntitlement,
  EmployerProfile,
  GstInvoice,
  HiringBrief,
  JobApplication,
  JobPost,
  PaymentRecord,
  ReplacementClaim,
  ShiftPreference,
  ShiftType,
  SubscriptionPlan,
  TrustReview,
  UserPrivateInfo,
  VerificationRequest,
  WagePeriod,
} from '../types/hiring';
import {
  CampaignInboxSection,
  CampaignUnreadBanner,
  useUserNotifications,
} from './CampaignInboxSection';
import { EmployerBillingTab } from './EmployerBillingTab';
import { CheckoutItem, EmployerCheckoutModal } from './EmployerCheckoutModal';
import { EmployerPlansPage } from './EmployerPlansPage';
import { MessagingPanel } from './MessagingPanel';
import { RatingReviewModal } from './RatingReviewModal';
import { ReplacementClaimModal } from './ReplacementClaimModal';
import { ThemeSwitcher } from './ThemeSwitcher';
import {
  DigitalResumeCard,
  RatingSummaryInline,
  ReplacementGuaranteeTag,
  StatusIndicator,
  VerifiedTrustBadge,
} from './TrustBadges';
import { WorkspaceHub } from './WorkspaceHub';
import { WorkforceMapView } from './WorkforceMapView';
import { AiStudioHub } from './AiStudioHub';

export type EmployerTab =
  | 'jobs'
  | 'talent'
  | 'pipeline'
  | 'plans'
  | 'billing'
  | 'replacements'
  | 'company'
  | 'messages'
  | 'map'
  | 'ai'
  | 'workspace';

interface EmployerDashboardProps {
  userId: string;
  userEmail?: string | null;
  userName: string;
  language?: SupportedLanguage;
  activeTab: EmployerTab;
  onChangeTab: (tab: EmployerTab) => void;
  isAdminMode?: boolean;
  onCreateEmployerPrompt?: () => void;
}

export function EmployerDashboard({
  userId,
  userEmail = null,
  userName,
  language = 'en',
  activeTab,
  onChangeTab,
  isAdminMode = false,
  onCreateEmployerPrompt,
}: EmployerDashboardProps) {
  const et = getEmployerCopy(language);
  const [employer, setEmployer] = useState<EmployerProfile | null>(null);
  const [adminUnrestricted, setAdminUnrestricted] = useState(true);
  const [savingAdminEmployer, setSavingAdminEmployer] = useState(false);
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [resumes, setResumes] = useState<DigitalResume[]>([]);
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [replacements, setReplacements] = useState<ReplacementClaim[]>([]);
  const [verifications, setVerifications] = useState<VerificationRequest[]>([]);
  const [reviews, setReviews] = useState<TrustReview[]>([]);

  // Billing, Entitlements & Access Gating State
  const [entitlement, setEntitlement] = useState<EmployerEntitlement | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [coupons, setCoupons] = useState<CouponCode[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [invoices, setInvoices] = useState<GstInvoice[]>([]);
  const [creditLedger, setCreditLedger] = useState<CreditLedgerEntry[]>([]);
  const [unlocks, setUnlocks] = useState<CandidateUnlock[]>([]);
  const [hiringBriefs, setHiringBriefs] = useState<HiringBrief[]>([]);
  const [checkoutItem, setCheckoutItem] = useState<CheckoutItem | null>(null);
  const [privateInfoByCandidate, setPrivateInfoByCandidate] = useState<
    Record<string, UserPrivateInfo | null>
  >({});
  const [unlockingCandidateId, setUnlockingCandidateId] = useState<string | null>(null);
  const [talentActionFeedback, setTalentActionFeedback] = useState<string | null>(null);
  const [talentActionError, setTalentActionError] = useState<string | null>(null);
  const [refundingUnlock, setRefundingUnlock] = useState<CandidateUnlock | null>(null);
  const [refundReason, setRefundReason] = useState(
    'Worker phone number unreachable / switched off for 24+ hours'
  );
  const [submittingRefund, setSubmittingRefund] = useState(false);

  const { notifications } = useUserNotifications(userId);

  // Post job form state
  const [showPostForm, setShowPostForm] = useState(false);
  const [jobTitle, setJobTitle] = useState('');
  const [jobCollar, setJobCollar] = useState<CollarType>('blue');
  const [jobTrade, setJobTrade] = useState<string>(BLUE_COLLAR_TRADES[0]);
  const [jobCity, setJobCity] = useState('Pune');
  const [jobState, setJobState] = useState('Maharashtra');
  const [jobWage, setJobWage] = useState('26000');
  const [jobWagePeriod, setJobWagePeriod] = useState<WagePeriod>('monthly');
  const [jobShift, setJobShift] = useState<ShiftType>('day');
  const [jobOpenings, setJobOpenings] = useState('4');
  const [jobExpReq, setJobExpReq] = useState('2');
  const [jobSkills, setJobSkills] = useState('Safety Compliance, Equipment Operation');
  const [jobBenefits, setJobBenefits] = useState('PF & ESIC, Safety PPE Provided, Overtime Pay');
  const [jobDesc, setJobDesc] = useState('');
  const [jobReplacementCovered, setJobReplacementCovered] = useState(true);
  const [postError, setPostError] = useState<string | null>(null);
  const [postSuccess, setPostSuccess] = useState<string | null>(null);
  const [postingJob, setPostingJob] = useState(false);

  // Company job filters
  const [jobSearchQuery, setJobSearchQuery] = useState('');
  const [jobStatusFilter, setJobStatusFilter] = useState<
    'all' | 'draft' | 'open' | 'paused' | 'closed'
  >('all');
  const [jobCollarFilter, setJobCollarFilter] = useState<'all' | CollarType>('all');

  // Talent search & company filtering state
  const [talentQuery, setTalentQuery] = useState('');
  const [talentCollar, setTalentCollar] = useState<'all' | CollarType>('all');
  const [talentTrade, setTalentTrade] = useState<string>('all');
  const [talentExpFilter, setTalentExpFilter] = useState<'all' | '0_2' | '3_5' | '5_plus'>('all');
  const [talentAvailability, setTalentAvailability] = useState<'all' | AvailabilityWindow>('all');
  const [talentShift, setTalentShift] = useState<'all' | ShiftPreference>('all');
  const [talentWageMode, setTalentWageMode] = useState<'all' | WagePeriod>('all');
  const [talentWageCap, setTalentWageCap] = useState<'all' | 'entry' | 'mid' | 'high'>('all');
  const [talentCityFilter, setTalentCityFilter] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [inspectingResume, setInspectingResume] = useState<DigitalResume | null>(null);

  // Talent AI search state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiMatches, setAiMatches] = useState<
    Record<string, { reason: string; relevanceScore: number }> | null
  >(null);

  // Pipeline filters
  const [pipelineSearch, setPipelineSearch] = useState('');
  const [pipelineJobFilter, setPipelineJobFilter] = useState<string>('all');
  const [pipelineStatusFilter, setPipelineStatusFilter] = useState<'all' | ApplicationStatus>('all');
  const [pipelineVerifiedOnly, setPipelineVerifiedOnly] = useState(false);

  // Verification submission for employer
  const [gstRef, setGstRef] = useState('');
  const [gstAuthority, setGstAuthority] = useState('GSTIN / Factory Registration');
  const [gstMessage, setGstMessage] = useState<string | null>(null);
  const [submittingVer, setSubmittingVer] = useState(false);

  // Modals & messaging
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [reviewingApp, setReviewingApp] = useState<JobApplication | null>(null);
  const [replacingApp, setReplacingApp] = useState<JobApplication | null>(null);

  useEffect(() => {
    if (!userId) return;

    const unsubEmp = onSnapshot(
      doc(db, 'employers', userId),
      (snap) => {
        setEmployer(snap.exists() ? (snap.data() as EmployerProfile) : null);
      },
      (error) => handleFirestoreError(error, OperationType.GET, `employers/${userId}`)
    );

    const unsubJobs = onSnapshot(
      query(collection(db, 'jobs'), where('employerId', '==', userId), limit(40)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobPost);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setJobs(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'jobs')
    );

    const unsubResumes = onSnapshot(
      query(collection(db, 'resumes'), where('collarType', 'in', ['blue', 'grey']), limit(50)),
      (snap) => {
        setResumes(snap.docs.map((d) => d.data() as DigitalResume));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'resumes')
    );

    const unsubApps = onSnapshot(
      query(collection(db, 'applications'), where('employerId', '==', userId), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication);
        list.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
        setApplications(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'applications')
    );

    const unsubReplacements = onSnapshot(
      query(collection(db, 'replacements'), where('employerId', '==', userId), limit(30)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ReplacementClaim);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setReplacements(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'replacements')
    );

    const unsubVer = onSnapshot(
      query(collection(db, 'verifications'), where('userId', '==', userId), limit(20)),
      (snap) => {
        setVerifications(
          snap.docs.map((d) => ({ id: d.id, ...d.data() }) as VerificationRequest)
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'verifications')
    );

    const unsubReviews = onSnapshot(
      query(collection(db, 'reviews'), where('verifiedHire', '==', true), limit(50)),
      (snap) => {
        setReviews(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as TrustReview));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'reviews')
    );

    ensureEmployerEntitlement(userId).catch(() => {});

    const unsubEntitlement = onSnapshot(
      doc(db, 'entitlements', userId),
      (snap) => {
        setEntitlement(snap.exists() ? (snap.data() as EmployerEntitlement) : null);
      },
      (error) => handleFirestoreError(error, OperationType.GET, `entitlements/${userId}`)
    );

    const unsubPlans = onSnapshot(
      query(collection(db, 'plans'), limit(30)),
      (snap) => {
        setPlans(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SubscriptionPlan));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'plans')
    );

    const unsubCoupons = onSnapshot(
      query(collection(db, 'coupons'), limit(30)),
      (snap) => {
        setCoupons(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CouponCode));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'coupons')
    );

    const unsubPayments = onSnapshot(
      query(collection(db, 'payments'), where('employerId', '==', userId), limit(40)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PaymentRecord);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setPayments(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'payments')
    );

    const unsubInvoices = onSnapshot(
      query(collection(db, 'invoices'), where('employerId', '==', userId), limit(40)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as GstInvoice);
        list.sort((a, b) => (b.issuedAt?.toMillis?.() ?? 0) - (a.issuedAt?.toMillis?.() ?? 0));
        setInvoices(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'invoices')
    );

    const unsubLedger = onSnapshot(
      query(collection(db, 'creditLedger'), where('employerId', '==', userId), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CreditLedgerEntry);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setCreditLedger(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'creditLedger')
    );

    const unsubUnlocks = onSnapshot(
      query(collection(db, 'unlocks'), where('employerId', '==', userId), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CandidateUnlock);
        list.sort((a, b) => (b.unlockedAt?.toMillis?.() ?? 0) - (a.unlockedAt?.toMillis?.() ?? 0));
        setUnlocks(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'unlocks')
    );

    const unsubBriefs = onSnapshot(
      query(collection(db, 'hiringBriefs'), where('employerId', '==', userId), limit(25)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as HiringBrief);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setHiringBriefs(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'hiringBriefs')
    );

    return () => {
      unsubEmp();
      unsubJobs();
      unsubResumes();
      unsubApps();
      unsubReplacements();
      unsubVer();
      unsubReviews();
      unsubEntitlement();
      unsubPlans();
      unsubCoupons();
      unsubPayments();
      unsubInvoices();
      unsubLedger();
      unsubUnlocks();
      unsubBriefs();
    };
  }, [userId]);

  const unlocksByCandidate = useMemo(() => {
    const map: Record<string, CandidateUnlock> = {};
    unlocks.forEach((u) => {
      map[u.candidateId] = u;
    });
    return map;
  }, [unlocks]);

  const activeEmployer: EmployerProfile | null = useMemo(() => {
    if (employer) return employer;
    if (!isAdminMode) return null;
    const nowTs = Timestamp.now();
    return {
      employerId: userId,
      companyName: userName ? `${userName} (Admin Preview)` : 'GoConnect Admin Preview',
      industry: 'Platform Administration & Hiring Operations',
      city: 'Pune',
      state: 'Maharashtra',
      companySize: '101-500',
      about: 'Admin preview company profile with full access to test and operate Employer workflows.',
      verifiedEmployer: true,
      replacementGuaranteeEnrolled: true,
      ratingAvg: 5,
      reviewCount: 0,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
  }, [employer, isAdminMode, userId, userName]);

  const paidAccess = useMemo(
    () => (isAdminMode && adminUnrestricted) || hasAnyPaidAccess(entitlement),
    [isAdminMode, adminUnrestricted, entitlement]
  );
  const publishAllowed = useMemo(
    () => (isAdminMode && adminUnrestricted) || canPublishJob(entitlement),
    [isAdminMode, adminUnrestricted, entitlement]
  );

  const applicantCountByJob = useMemo(() => {
    const map: Record<string, number> = {};
    applications.forEach((a) => {
      map[a.jobId] = (map[a.jobId] ?? 0) + 1;
    });
    return map;
  }, [applications]);

  const reviewedAppIds = useMemo(
    () => new Set(reviews.filter((r) => r.reviewerId === userId).map((r) => r.applicationId)),
    [reviews, userId]
  );

  const availableTalentTrades = useMemo(() => {
    if (talentCollar === 'blue') return [...BLUE_COLLAR_TRADES];
    if (talentCollar === 'grey') return [...GREY_COLLAR_TRADES];
    return [...BLUE_COLLAR_TRADES, ...GREY_COLLAR_TRADES];
  }, [talentCollar]);

  const handleAiTalentSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = talentQuery.trim();
    if (trimmed.length < 2) {
      setAiError('Describe the skills, trade, city, experience, or shift needed for AI Search.');
      return;
    }

    setAiLoading(true);
    setAiError(null);
    setInspectingResume(null);

    try {
      const items = resumes.map((r) => ({
        id: r.candidateId,
        summary: `Name: ${r.fullName} | Collar: ${r.collarType} | Trade: ${r.primaryTrade} | Exp: ${r.experienceYears} yrs | City: ${r.city}, ${r.state} | ExpectedPay: ₹${r.expectedWage}/${r.wagePeriod === 'hourly' ? `hr (~₹${r.expectedWage * 8}/day)` : 'mo'} | Shift: ${r.shiftPreference} | Availability: ${r.availability} | Verified: ${r.verifiedBadge} | Skills: ${r.skills.join(', ')} | Certs: ${r.certifications.join(', ')} | Languages: ${r.languages.join(', ')} | Headline: ${r.headline}`,
      }));

      const result = await runAiSearch({ query: trimmed, mode: 'resumes', items });
      const matchMap: Record<string, { reason: string; relevanceScore: number }> = {};
      result.matches.forEach((m) => {
        if (m.id) {
          matchMap[m.id] = { reason: m.reason, relevanceScore: m.relevanceScore };
        }
      });
      setAiMatches(matchMap);
      setAiSummary(result.summary);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI candidate search failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const clearAiTalentSearch = () => {
    setAiMatches(null);
    setAiSummary(null);
    setAiError(null);
  };

  const resetTalentFilters = () => {
    setTalentQuery('');
    setTalentCollar('all');
    setTalentTrade('all');
    setTalentExpFilter('all');
    setTalentAvailability('all');
    setTalentShift('all');
    setTalentWageMode('all');
    setTalentWageCap('all');
    setTalentCityFilter('');
    setVerifiedOnly(false);
    clearAiTalentSearch();
  };

  const hasTalentFilters =
    talentQuery.trim().length > 0 ||
    talentCollar !== 'all' ||
    talentTrade !== 'all' ||
    talentExpFilter !== 'all' ||
    talentAvailability !== 'all' ||
    talentShift !== 'all' ||
    talentWageMode !== 'all' ||
    talentWageCap !== 'all' ||
    talentCityFilter.trim().length > 0 ||
    verifiedOnly ||
    aiMatches !== null;

  const filteredJobsList = useMemo(() => {
    const q = jobSearchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (jobStatusFilter !== 'all' && job.status !== jobStatusFilter) return false;
      if (jobCollarFilter !== 'all' && job.collarType !== jobCollarFilter) return false;
      if (!q) return true;
      return (
        job.title.toLowerCase().includes(q) ||
        job.tradeCategory.toLowerCase().includes(q) ||
        job.city.toLowerCase().includes(q)
      );
    });
  }, [jobs, jobSearchQuery, jobStatusFilter, jobCollarFilter]);

  const filteredResumes = useMemo(() => {
    const q = talentQuery.trim().toLowerCase();
    const cityQ = talentCityFilter.trim().toLowerCase();

    const list = resumes.filter((r) => {
      if (talentCollar !== 'all' && r.collarType !== talentCollar) return false;
      if (talentTrade !== 'all' && r.primaryTrade !== talentTrade) return false;
      if (verifiedOnly && r.verifiedBadge !== 'verified') return false;
      if (talentAvailability !== 'all' && r.availability !== talentAvailability) return false;
      if (
        talentShift !== 'all' &&
        r.shiftPreference !== talentShift &&
        r.shiftPreference !== 'flexible'
      ) {
        return false;
      }
      if (talentWageMode !== 'all' && r.wagePeriod !== talentWageMode) return false;

      if (talentExpFilter === '0_2' && r.experienceYears > 2) return false;
      if (talentExpFilter === '3_5' && (r.experienceYears < 3 || r.experienceYears > 5))
        return false;
      if (talentExpFilter === '5_plus' && r.experienceYears < 5) return false;

      if (talentWageCap !== 'all') {
        if (r.wagePeriod === 'hourly') {
          const daily = r.expectedWage * 8;
          if (talentWageCap === 'entry' && daily > 1200) return false;
          if (talentWageCap === 'mid' && daily > 2000) return false;
          if (talentWageCap === 'high' && daily > 2800) return false;
        } else {
          if (talentWageCap === 'entry' && r.expectedWage > 20000) return false;
          if (talentWageCap === 'mid' && r.expectedWage > 35000) return false;
          if (talentWageCap === 'high' && r.expectedWage > 45000) return false;
        }
      }

      if (cityQ && !`${r.city} ${r.state}`.toLowerCase().includes(cityQ)) return false;

      if (aiMatches !== null) {
        return Boolean(aiMatches[r.candidateId]);
      }

      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) ||
        r.primaryTrade.toLowerCase().includes(q) ||
        r.headline.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q) ||
        r.skills.some((s) => s.toLowerCase().includes(q)) ||
        r.certifications.some((c) => c.toLowerCase().includes(q))
      );
    });

    if (aiMatches !== null) {
      return [...list].sort(
        (a, b) =>
          (aiMatches[b.candidateId]?.relevanceScore ?? 0) -
          (aiMatches[a.candidateId]?.relevanceScore ?? 0)
      );
    }

    return list;
  }, [
    resumes,
    talentQuery,
    talentCollar,
    talentTrade,
    talentExpFilter,
    talentAvailability,
    talentShift,
    talentWageMode,
    talentWageCap,
    talentCityFilter,
    verifiedOnly,
    aiMatches,
  ]);

  const filteredApplications = useMemo(() => {
    const q = pipelineSearch.trim().toLowerCase();
    return applications.filter((app) => {
      if (pipelineJobFilter !== 'all' && app.jobId !== pipelineJobFilter) return false;
      if (pipelineStatusFilter !== 'all' && app.status !== pipelineStatusFilter) return false;
      if (pipelineVerifiedOnly && !app.candidateVerified) return false;
      if (!q) return true;
      return (
        app.candidateName.toLowerCase().includes(q) ||
        app.candidateTrade.toLowerCase().includes(q) ||
        app.jobTitle.toLowerCase().includes(q)
      );
    });
  }, [applications, pipelineSearch, pipelineJobFilter, pipelineStatusFilter, pipelineVerifiedOnly]);

  const ensureLiveEmployerRecord = async (): Promise<EmployerProfile | null> => {
    if (employer) return employer;
    if (!isAdminMode) return null;
    const cleanCompany = sanitizeString(
      userName ? `${userName} Admin Co` : 'GoConnect Admin Co',
      FIELD_LIMITS.companyName.max
    );
    const payload = {
      employerId: userId,
      companyName: cleanCompany,
      industry: 'Manufacturing & Logistics',
      city: 'Pune',
      state: 'Maharashtra',
      companySize: '101-500' as const,
      about: 'Admin-enabled employer workspace for live operations and platform testing.',
      verifiedEmployer: true,
      replacementGuaranteeEnrolled: true,
      ratingAvg: 5,
      reviewCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'employers', userId), payload);
    return activeEmployer;
  };

  const handleSaveAdminEmployerProfile = async () => {
    if (!isAdminMode || savingAdminEmployer) return;
    setSavingAdminEmployer(true);
    try {
      await ensureLiveEmployerRecord();
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `employers/${userId}`);
    } finally {
      setSavingAdminEmployer(false);
    }
  };

  const saveJobPost = async (targetStatus: 'draft' | 'open') => {
    const resolvedEmployer = employer ?? (await ensureLiveEmployerRecord());
    if (!resolvedEmployer) return;
    const err =
      validateLength(jobTitle, 'Job title', FIELD_LIMITS.jobTitle.min, FIELD_LIMITS.jobTitle.max) ||
      validateLength(jobDesc, 'Job description', FIELD_LIMITS.jobDescription.min, FIELD_LIMITS.jobDescription.max);
    if (err) {
      setPostError(err);
      return;
    }

    if (targetStatus === 'open' && !publishAllowed) {
      setPostError(
        'Publishing requires an active Job Bundle with remaining job posts. Save as Draft now or buy a plan.'
      );
      return;
    }

    setPostError(null);
    setPostSuccess(null);
    setPostingJob(true);
    const jobId = `job_${userId.slice(0, 8)}_${Date.now()}`;

    try {
      await setDoc(doc(db, 'jobs', jobId), {
        employerId: userId,
        companyName: resolvedEmployer.companyName,
        employerVerified: resolvedEmployer.verifiedEmployer,
        title: sanitizeString(jobTitle, FIELD_LIMITS.jobTitle.max),
        collarType: jobCollar,
        tradeCategory: sanitizeString(jobTrade, FIELD_LIMITS.primaryTrade.max),
        city: sanitizeString(jobCity, FIELD_LIMITS.city.max),
        state: sanitizeString(jobState, FIELD_LIMITS.state.max),
        wageAmount: Math.min(1000000, Math.max(1, Number(jobWage) || 15000)),
        wagePeriod: jobWagePeriod,
        shiftType: jobShift,
        openingsCount: Math.min(500, Math.max(1, Number(jobOpenings) || 1)),
        experienceRequired: Math.min(40, Math.max(0, Number(jobExpReq) || 0)),
        requiredSkills: sanitizeStringList(jobSkills, FIELD_LIMITS.requiredSkillsMaxItems),
        benefits: sanitizeStringList(jobBenefits, FIELD_LIMITS.benefitsMaxItems),
        description: sanitizeString(jobDesc, FIELD_LIMITS.jobDescription.max),
        replacementCovered: jobReplacementCovered,
        status: targetStatus,
        applicantCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (targetStatus === 'open' && entitlement && entitlement.jobPostsRemaining > 0) {
        await updateDoc(doc(db, 'entitlements', userId), {
          jobPostsRemaining: Math.max(0, entitlement.jobPostsRemaining - 1),
          updatedAt: serverTimestamp(),
        });
      }

      setJobTitle('');
      setJobDesc('');
      setShowPostForm(false);
      setPostSuccess(
        targetStatus === 'draft'
          ? 'Job saved as draft. Publish it anytime once your plan is active.'
          : 'Job post published live for workers.'
      );
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `jobs/${jobId}`);
    } finally {
      setPostingJob(false);
    }
  };

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveJobPost('open');
  };

  const handleToggleJobStatus = async (job: JobPost, nextStatus: 'open' | 'paused' | 'closed') => {
    setPostError(null);
    setPostSuccess(null);
    if (nextStatus === 'open' && job.status === 'draft') {
      if (!publishAllowed) {
        setPostError('Activate a Bundle plan with job post credits to publish this draft.');
        return;
      }
    }
    try {
      await updateDoc(doc(db, 'jobs', job.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      if (
        nextStatus === 'open' &&
        job.status === 'draft' &&
        entitlement &&
        entitlement.jobPostsRemaining > 0
      ) {
        await updateDoc(doc(db, 'entitlements', userId), {
          jobPostsRemaining: Math.max(0, entitlement.jobPostsRemaining - 1),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `jobs/${job.id}`);
    }
  };

  const handleUnlockAndInspect = async (res: DigitalResume) => {
    const resolvedEmployer = employer ?? activeEmployer;
    if (!resolvedEmployer) return;
    setTalentActionError(null);
    setTalentActionFeedback(null);
    setUnlockingCandidateId(res.candidateId);
    try {
      if (isAdminMode && adminUnrestricted && !unlocksByCandidate[res.candidateId]) {
        const privateSnap = await getDoc(doc(db, 'users', res.candidateId, 'private', 'info'));
        const privData = privateSnap.exists() ? (privateSnap.data() as UserPrivateInfo) : null;
        setPrivateInfoByCandidate((prev) => ({
          ...prev,
          [res.candidateId]: privData,
        }));
        setInspectingResume(res);
        setTalentActionFeedback(
          `Admin view: opened ${res.fullName}'s full CV & contact details without deducting credits.`
        );
        return;
      }

      const liveEmp = employer ?? (await ensureLiveEmployerRecord()) ?? resolvedEmployer;
      const result = await unlockCandidateProfile({
        employerId: userId,
        employerName: liveEmp.companyName,
        resume: res,
      });
      setPrivateInfoByCandidate((prev) => ({
        ...prev,
        [res.candidateId]: result.privateInfo,
      }));
      setInspectingResume(res);
      if (result.alreadyUnlocked) {
        setTalentActionFeedback(
          `Re-opened ${res.fullName}'s profile at ₹0 (previously unlocked).`
        );
      } else {
        setTalentActionFeedback(
          result.autoTopUpTriggered
            ? `Auto top-up applied and unlocked ${res.fullName}'s CV & contact details.`
            : `Unlocked ${res.fullName}'s full CV & contact details.`
        );
      }
    } catch (errCause) {
      setTalentActionError(
        errCause instanceof Error ? errCause.message : 'Could not unlock candidate CV.'
      );
    } finally {
      setUnlockingCandidateId(null);
    }
  };

  const handleSubmit48hRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEmployer || !refundingUnlock) return;
    setSubmittingRefund(true);
    setTalentActionError(null);
    try {
      await request48hCreditRefund({
        employerId: userId,
        employerName: activeEmployer.companyName,
        unlock: refundingUnlock,
        reason: refundReason,
      });
      setTalentActionFeedback(
        refundingUnlock.usedBundleUnlock
          ? '48-hour Guarantee applied: 1 Bundle CV unlock restored.'
          : `48-hour Guarantee applied: ₹${refundingUnlock.costCredits} refunded to your wallet.`
      );
      setRefundingUnlock(null);
    } catch (errCause) {
      setTalentActionError(
        errCause instanceof Error ? errCause.message : 'Unable to process 48-hour refund.'
      );
    } finally {
      setSubmittingRefund(false);
    }
  };

  const handleUpdateAutoTopUp = async (enabled: boolean, packAmountInr: number) => {
    try {
      await ensureEmployerEntitlement(userId);
      await updateDoc(doc(db, 'entitlements', userId), {
        autoTopUpEnabled: enabled,
        autoTopUpPackAmountInr: packAmountInr,
        updatedAt: serverTimestamp(),
      });
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `entitlements/${userId}`);
    }
  };

  const handleUpdateApplicationStatus = async (app: JobApplication, status: ApplicationStatus) => {
    try {
      await updateDoc(doc(db, 'applications', app.id), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `applications/${app.id}`);
    }
  };

  const handleStartMessage = async (
    candidateId: string,
    candidateName: string,
    jobId: string,
    jobTitleText: string
  ) => {
    const resolvedEmployer = employer ?? (await ensureLiveEmployerRecord());
    if (!resolvedEmployer) return;
    const threadId = `${userId}_${candidateId}`;
    try {
      const existingSnap = await getDoc(doc(db, 'threads', threadId));
      if (!existingSnap.exists()) {
        await setDoc(doc(db, 'threads', threadId), {
          employerId: userId,
          candidateId,
          employerName: resolvedEmployer.companyName,
          candidateName,
          jobId,
          jobTitle: jobTitleText,
          lastMessage: `Message from ${resolvedEmployer.companyName}`,
          lastSenderId: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setSelectedThreadId(threadId);
      onChangeTab('messages');
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `threads/${threadId}`);
    }
  };

  const handleSubmitEmployerVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedEmployer = employer ?? (await ensureLiveEmployerRecord());
    if (!resolvedEmployer) return;
    if (gstRef.trim().length < 3) {
      setGstMessage('Enter a valid GSTIN or business registration number.');
      return;
    }
    setSubmittingVer(true);
    setGstMessage(null);
    const reqId = `ver_${userId}_${Date.now()}`;
    try {
      await setDoc(doc(db, 'verifications', reqId), {
        userId,
        userName: resolvedEmployer.companyName,
        userRole: 'employer',
        verificationType: 'company_gst',
        documentReference: sanitizeString(gstRef, FIELD_LIMITS.documentReference.max),
        issuingAuthority: sanitizeString(gstAuthority, FIELD_LIMITS.issuingAuthority.max),
        notes: `${resolvedEmployer.industry} · ${resolvedEmployer.city}, ${resolvedEmployer.state}`,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setGstRef('');
      setGstMessage('Business verification submitted to administrators.');
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `verifications/${reqId}`);
    } finally {
      setSubmittingVer(false);
    }
  };

  if (activeTab === 'workspace') {
    return (
      <WorkspaceHub
        userId={userId}
        userEmail={userEmail}
        userName={employer?.companyName || userName}
        role="employer"
      />
    );
  }

  if (activeTab === 'map') {
    return (
      <WorkforceMapView
        role="employer"
        jobs={jobs}
        resumes={resumes}
      />
    );
  }

  if (activeTab === 'ai') {
    return (
      <AiStudioHub
        role="employer"
        userName={employer?.companyName || userName}
        jobs={jobs}
        resumes={resumes}
        applications={applications}
        replacements={replacements}
        language={language}
      />
    );
  }

  if (!activeEmployer) {
    return (
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8 text-center space-y-3">
        <Building2 className="w-8 h-8 text-[var(--text-muted)] mx-auto" aria-hidden="true" />
        <h2 className="font-display text-lg font-bold text-[var(--text)]">
          {et.notConfiguredTitle}
        </h2>
        <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
          {et.notConfiguredDesc}
        </p>
        {onCreateEmployerPrompt && (
          <button
            type="button"
            onClick={onCreateEmployerPrompt}
            className="px-4 py-2 min-h-[44px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
          >
            {et.setupProfileBtn}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {isAdminMode && (
        <div className="bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] rounded-xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <p className="font-bold text-[var(--text)] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[var(--green-text)] shrink-0" aria-hidden="true" />
              Admin Employer Power Mode
            </p>
            <p className="text-[var(--text-muted)]">
              {adminUnrestricted
                ? 'Full access enabled: post jobs, view & unlock full CVs, and browse all tabs freely.'
                : 'Unpaid Employer Preview: paywalls and credit gates are active for testing.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!employer && (
              <button
                type="button"
                disabled={savingAdminEmployer}
                onClick={handleSaveAdminEmployerProfile}
                className="px-3 py-1.5 min-h-[38px] text-xs font-bold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface)] rounded-lg"
              >
                {savingAdminEmployer ? 'Creating...' : 'Save Live Company Profile'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setAdminUnrestricted((prev) => !prev)}
              className={`px-3 py-1.5 min-h-[38px] text-xs font-bold rounded-lg transition-colors border ${
                adminUnrestricted
                  ? 'bg-[var(--amber-tint)] text-[var(--amber)] border-[var(--amber)]/40 hover:brightness-95'
                  : 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)] hover:brightness-110'
              }`}
            >
              {adminUnrestricted ? 'Preview Unpaid Paywall' : 'Enable Full Admin Access'}
            </button>
          </div>
        </div>
      )}

      {/* Employer KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-muted)]">{et.kpiOpenJobs}</p>
          <p className="font-display text-xl font-bold text-[var(--text)] mt-1 tabular-nums">
            {jobs.filter((j) => j.status === 'open').length}
          </p>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-muted)]">{et.kpiTotalApplicants}</p>
          <p className="font-display text-xl font-bold text-[var(--text)] mt-1 tabular-nums">
            {applications.length}
          </p>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-muted)]">{et.kpiVerification}</p>
          <div className="mt-1.5">
            <VerifiedTrustBadge state={activeEmployer.verifiedEmployer} label={et.verifiedEmployer} />
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-muted)]">{et.kpiReplacement}</p>
          <div className="mt-1.5">
            {activeEmployer.replacementGuaranteeEnrolled || entitlement?.assuranceActive ? (
              <ReplacementGuaranteeTag compact />
            ) : (
              <span className="text-xs text-[var(--text-muted)]">{et.notEnrolled}</span>
            )}
          </div>
        </div>
      </div>

      {/* Unread Campaign Notices Banner */}
      <CampaignUnreadBanner
        notifications={notifications}
        onOpenMessages={() => onChangeTab('messages')}
      />

      {/* Unlock to Continue Banner for Unpaid Employers */}
      {!paidAccess && activeTab !== 'plans' && activeTab !== 'billing' && (
        <div className="bg-[var(--amber-tint)] border border-[var(--amber)]/40 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[var(--amber)] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                {et.unlockBannerTitle}
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                {et.unlockBannerDesc}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onChangeTab('plans')}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[48px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-xl shrink-0"
          >
            <CreditCard className="w-4 h-4" aria-hidden="true" />
            {et.viewPlansUnlock}
          </button>
        </div>
      )}

      {/* Tab 1: Manage Jobs & Post New Job */}
      {activeTab === 'jobs' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--text)]">
                {et.postedJobsTitle}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {et.postedJobsSubtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPostForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {showPostForm ? et.closeForm : et.postNewJob}
            </button>
          </div>

          {showPostForm && (
            <form
              onSubmit={handleCreateJob}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 space-y-4"
            >
              <h3 className="font-display text-base font-bold text-[var(--text)] border-b border-[var(--border)] pb-3">
                {et.publishFormTitle}
              </h3>
              {postError && (
                <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-sm text-[var(--danger)]">
                  {postError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.jobTitleLabel}
                  </label>
                  <input
                    type="text"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    required
                    placeholder="e.g. Senior CNC Lathe Operator (Day Shift)"
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.collarClassLabel}
                  </label>
                  <select
                    value={jobCollar}
                    onChange={(e) => {
                      const next = e.target.value as CollarType;
                      setJobCollar(next);
                      setJobTrade(
                        next === 'blue' ? BLUE_COLLAR_TRADES[0] : GREY_COLLAR_TRADES[0]
                      );
                    }}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    <option value="blue">{et.blueCollarOpt}</option>
                    <option value="grey">{et.greyCollarOpt}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.tradeCategoryLabel}
                  </label>
                  <select
                    value={jobTrade}
                    onChange={(e) => setJobTrade(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    {(jobCollar === 'blue' ? BLUE_COLLAR_TRADES : GREY_COLLAR_TRADES).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">{et.cityLabel}</label>
                  <input
                    type="text"
                    value={jobCity}
                    onChange={(e) => setJobCity(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">{et.stateLabel}</label>
                  <input
                    type="text"
                    value={jobState}
                    onChange={(e) => setJobState(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.payLabel}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={jobWage}
                    onChange={(e) => setJobWage(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.wageBasisLabel}
                  </label>
                  <select
                    value={jobWagePeriod}
                    onChange={(e) => setJobWagePeriod(e.target.value as WagePeriod)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    <option value="monthly">{et.monthlyOpt}</option>
                    <option value="hourly">{et.hourlyOpt}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">{et.shiftLabel}</label>
                  <select
                    value={jobShift}
                    onChange={(e) => setJobShift(e.target.value as ShiftType)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    <option value="day">{et.dayOpt}</option>
                    <option value="night">{et.nightOpt}</option>
                    <option value="rotational">{et.rotationalOpt}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.openingsLabel}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={jobOpenings}
                    onChange={(e) => setJobOpenings(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.minExpLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={jobExpReq}
                    onChange={(e) => setJobExpReq(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.requiredSkillsLabel}
                  </label>
                  <input
                    type="text"
                    value={jobSkills}
                    onChange={(e) => setJobSkills(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.shiftBenefitsLabel}
                  </label>
                  <input
                    type="text"
                    value={jobBenefits}
                    onChange={(e) => setJobBenefits(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  {et.roleNotesLabel}
                </label>
                <textarea
                  rows={3}
                  value={jobDesc}
                  onChange={(e) => setJobDesc(e.target.value)}
                  required
                  placeholder="Outline daily machinery, shift handoffs, safety certifications required..."
                  className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-[var(--text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={jobReplacementCovered}
                  onChange={(e) => setJobReplacementCovered(e.target.checked)}
                  className="rounded border-[var(--border)] accent-[var(--blue-fill)]"
                />
                <span>{et.guaranteeCheckboxLabel}</span>
              </label>

              <div className="flex flex-wrap justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowPostForm(false)}
                  className="px-4 py-2.5 min-h-[44px] text-sm border border-[var(--border)] text-[var(--text)] rounded-lg"
                >
                  {et.cancel}
                </button>
                <button
                  type="button"
                  disabled={postingJob}
                  onClick={() => saveJobPost('draft')}
                  className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[var(--text)] bg-[var(--surface-2)] hover:brightness-95 border border-[var(--border)] rounded-lg"
                >
                  {postingJob ? et.saving : et.saveDraftBtn}
                </button>
                <button
                  type="submit"
                  disabled={postingJob}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                >
                  {!publishAllowed && <Lock className="w-3.5 h-3.5" aria-hidden="true" />}
                  {postingJob
                    ? et.publishing
                    : publishAllowed
                      ? `${et.publishJobLeftPrefix} (${entitlement?.jobPostsRemaining ?? 0} ${et.leftSuffix})`
                      : et.unlockPlanPublish}
                </button>
              </div>
            </form>
          )}

          {postSuccess && (
            <div className="p-3 bg-[var(--green-tint)] border border-[var(--green-text)]/30 rounded-xl text-xs text-[var(--green-text)] flex items-center justify-between gap-2">
              <span>{postSuccess}</span>
              <button
                type="button"
                onClick={() => setPostSuccess(null)}
                className="font-semibold underline"
              >
                {et.dismiss}
              </button>
            </div>
          )}

          {postError && !showPostForm && (
            <div className="p-3.5 bg-[var(--amber-tint)] border border-[var(--amber)]/35 rounded-xl text-xs text-[var(--text)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>{postError}</span>
              <button
                type="button"
                onClick={() => onChangeTab('plans')}
                className="px-3.5 py-2 min-h-[40px] text-xs font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg shrink-0"
              >
                {et.goToPlans}
              </button>
            </div>
          )}

          {jobs.length > 0 && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={jobSearchQuery}
                  onChange={(e) => setJobSearchQuery(e.target.value)}
                  placeholder={et.filterJobsPlaceholder}
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={et.allStatuses}
                  value={jobStatusFilter}
                  onChange={(e) =>
                    setJobStatusFilter(
                      e.target.value as 'all' | 'draft' | 'open' | 'paused' | 'closed'
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="all">{et.allStatuses}</option>
                  <option value="draft">{et.draftsOpt}</option>
                  <option value="open">{et.openOnlyOpt}</option>
                  <option value="paused">{et.pausedOpt}</option>
                  <option value="closed">{et.closedOpt}</option>
                </select>
                <select
                  aria-label={et.allCollarTypes}
                  value={jobCollarFilter}
                  onChange={(e) => setJobCollarFilter(e.target.value as 'all' | CollarType)}
                  className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="all">{et.allCollarTypes}</option>
                  <option value="blue">{et.blueCollar}</option>
                  <option value="grey">{et.greyCollar}</option>
                </select>
              </div>
            </div>
          )}

          {jobs.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-10 text-center space-y-2">
              <Briefcase className="w-8 h-8 text-[var(--text-muted)] mx-auto" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold text-[var(--text)]">
                {et.noJobsYetTitle}
              </h3>
              <p className="text-sm text-[var(--text-muted)]">
                {et.noJobsYetDesc}
              </p>
            </div>
          ) : filteredJobsList.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-medium text-[var(--text)]">
                {et.noJobsMatch}
              </p>
              <button
                type="button"
                onClick={() => {
                  setJobSearchQuery('');
                  setJobStatusFilter('all');
                  setJobCollarFilter('all');
                }}
                className="px-3 py-1.5 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] rounded-lg"
              >
                {et.resetJobFilters}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredJobsList.map((job) => {
                const count = applicantCountByJob[job.id] ?? 0;
                return (
                  <div
                    key={job.id}
                    className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                        <span
                          className={`capitalize font-semibold ${
                            job.status === 'draft'
                              ? 'text-[var(--amber)]'
                              : job.status === 'open'
                                ? 'text-[var(--green-text)]'
                                : 'text-[var(--text)]'
                          }`}
                        >
                          {job.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{job.collarType === 'blue' ? et.blueCollar : et.greyCollar}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.tradeCategory}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {job.city}, {job.state}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-[var(--text)]">
                        {job.title}
                      </h3>
                      <p className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                        ₹{job.wageAmount.toLocaleString('en-IN')}/
                        {job.wagePeriod === 'hourly' ? 'hr' : 'mo'} · {job.openingsCount} {et.openingsWord} ·{' '}
                        {count} {et.applicantsWord}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {job.status !== 'open' && (
                        <button
                          type="button"
                          onClick={() => handleToggleJobStatus(job, 'open')}
                          className="px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[var(--green-text)] border border-[var(--green-text)]/35 rounded-lg hover:bg-[var(--green-tint)]"
                        >
                          {job.status === 'draft' ? et.publishJobBtn : et.reopenBtn}
                        </button>
                      )}
                      {job.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => handleToggleJobStatus(job, 'paused')}
                          className="px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[var(--amber)] border border-[var(--amber)]/40 rounded-lg hover:bg-[var(--amber-tint)]"
                        >
                          {et.pauseBtn}
                        </button>
                      )}
                      {job.status !== 'closed' && (
                        <button
                          type="button"
                          onClick={() => handleToggleJobStatus(job, 'closed')}
                          className="px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[var(--text)] border border-[var(--border)] rounded-lg hover:bg-[var(--surface-2)]"
                        >
                          {et.closeBtn}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Browse Talent & Digital Resumes */}
      {activeTab === 'talent' && (
        <div className="space-y-5">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3.5">
            <form
              onSubmit={handleAiTalentSearch}
              className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={talentQuery}
                  onChange={(e) => {
                    setTalentQuery(e.target.value);
                    if (aiMatches !== null && e.target.value.trim() === '') {
                      clearAiTalentSearch();
                    }
                  }}
                  placeholder={et.searchResumesPlaceholder}
                  className="w-full pl-10 pr-4 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={aiLoading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {aiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {aiLoading ? et.searchingAi : et.aiTalentSearch}
                </button>

                {aiMatches !== null && (
                  <button
                    type="button"
                    onClick={clearAiTalentSearch}
                    className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[40px] text-xs font-medium text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 hover:brightness-95 rounded-lg whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    {et.clearAi}
                  </button>
                )}

                <div className="flex items-center gap-1 p-1 bg-[var(--surface-2)] rounded-lg">
                  {(['all', 'blue', 'grey'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setTalentCollar(mode);
                        setTalentTrade('all');
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        talentCollar === mode
                          ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {mode === 'all' ? et.allOpt : mode === 'blue' ? et.blueCollar : et.greyCollar}
                    </button>
                  ))}
                </div>
              </div>
            </form>

            {/* Company Screening Filter Bar */}
            <div className="pt-3 border-t border-[var(--border)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-center">
              <select
                aria-label={et.allTradeCategories}
                value={talentTrade}
                onChange={(e) => setTalentTrade(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="all">{et.allTradeCategories}</option>
                {availableTalentTrades.map((trade) => (
                  <option key={trade} value={trade}>
                    {trade}
                  </option>
                ))}
              </select>

              <select
                aria-label={et.anyExperience}
                value={talentExpFilter}
                onChange={(e) =>
                  setTalentExpFilter(e.target.value as 'all' | '0_2' | '3_5' | '5_plus')
                }
                className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="all">{et.anyExperience}</option>
                <option value="0_2">0 – 2 {et.yrsExp}</option>
                <option value="3_5">3 – 5 {et.yrsExp}</option>
                <option value="5_plus">5+ {et.yrsExp}</option>
              </select>

              <select
                aria-label={et.anyAvailability}
                value={talentAvailability}
                onChange={(e) =>
                  setTalentAvailability(e.target.value as 'all' | AvailabilityWindow)
                }
                className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="all">{et.anyAvailability}</option>
                <option value="immediate">{et.immediateJoiner}</option>
                <option value="15_days">{et.within15Days}</option>
                <option value="30_days">{et.within30Days}</option>
              </select>

              <select
                aria-label={et.allShifts}
                value={talentShift}
                onChange={(e) => setTalentShift(e.target.value as 'all' | ShiftPreference)}
                className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="all">{et.allShifts}</option>
                <option value="day">{et.dayShiftOpt}</option>
                <option value="night">{et.nightShiftOpt}</option>
                <option value="rotational">{et.rotationalShiftOpt}</option>
                <option value="flexible">{et.flexibleShiftOpt}</option>
              </select>

              <select
                aria-label={et.allPayTypes}
                value={talentWageMode}
                onChange={(e) => setTalentWageMode(e.target.value as 'all' | WagePeriod)}
                className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="all">{et.allPayTypes}</option>
                <option value="hourly">{et.dailyHourlyWage}</option>
                <option value="monthly">{et.monthlySalary}</option>
              </select>

              <select
                aria-label={et.anyPayBudget}
                value={talentWageCap}
                onChange={(e) =>
                  setTalentWageCap(e.target.value as 'all' | 'entry' | 'mid' | 'high')
                }
                className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="all">{et.anyPayBudget}</option>
                <option value="entry">≤ ₹1.2k/day · ≤ ₹20k/mo</option>
                <option value="mid">≤ ₹2.0k/day · ≤ ₹35k/mo</option>
                <option value="high">≤ ₹2.8k/day · ≤ ₹45k/mo</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--blue-text)]" aria-hidden="true" />
                  <span>{et.locationTrustLabel}</span>
                </div>
                <input
                  type="text"
                  value={talentCityFilter}
                  onChange={(e) => setTalentCityFilter(e.target.value)}
                  placeholder={et.filterCityPlaceholder}
                  className="px-2.5 py-1 text-xs border border-[var(--border)] rounded-lg w-44 bg-[var(--bg)] text-[var(--text)]"
                />
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text)] cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={verifiedOnly}
                    onChange={(e) => setVerifiedOnly(e.target.checked)}
                    className="rounded border-[var(--border)] accent-[var(--blue-fill)]"
                  />
                  {et.verifiedBadgesOnly}
                </label>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs text-[var(--text-muted)] tabular-nums">
                  {et.showingLabel} {filteredResumes.length} {et.ofLabel} {resumes.length} {et.resumesWord}
                </span>
                {hasTalentFilters && (
                  <button
                    type="button"
                    onClick={resetTalentFilters}
                    className="text-xs font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
                  >
                    {et.resetFilters}
                  </button>
                )}
              </div>
            </div>

            {aiError && (
              <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-xs text-[var(--danger)] flex items-center justify-between gap-2">
                <span>{aiError}</span>
                <button
                  type="button"
                  onClick={() => setAiError(null)}
                  className="font-semibold underline"
                >
                  {et.dismiss}
                </button>
              </div>
            )}

            {aiSummary && (
              <div className="p-3 bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 rounded-lg text-xs text-[var(--text)] flex items-center justify-between gap-3">
                <div>
                  <span className="font-semibold">{et.aiScreeningLabel}</span> {aiSummary}
                </div>
                <span className="font-mono font-semibold text-[var(--blue-text)] whitespace-nowrap tabular-nums">
                  {filteredResumes.length} {et.matchesWord}
                </span>
              </div>
            )}
          </div>

          {talentActionFeedback && (
            <div className="p-3.5 bg-[var(--green-tint)] border border-[var(--green-text)]/30 rounded-xl text-xs text-[var(--green-text)] flex items-center justify-between gap-2">
              <span>{talentActionFeedback}</span>
              <button
                type="button"
                onClick={() => setTalentActionFeedback(null)}
                className="font-semibold underline"
              >
                {et.dismiss}
              </button>
            </div>
          )}

          {talentActionError && (
            <div className="p-3.5 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-xl text-xs text-[var(--danger)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>{talentActionError}</span>
              <button
                type="button"
                onClick={() => onChangeTab('plans')}
                className="px-3.5 py-2 min-h-[40px] text-xs font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg shrink-0"
              >
                {et.addCreditsBuyPlan}
              </button>
            </div>
          )}

          {inspectingResume && unlocksByCandidate[inspectingResume.candidateId] ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setInspectingResume(null)}
                className="text-xs font-semibold text-[var(--blue-text)] hover:underline"
              >
                {et.backToDirectory}
              </button>

              {/* Unlocked Contact Card & 48h Guarantee */}
              {(() => {
                const unlockRec = unlocksByCandidate[inspectingResume.candidateId];
                const priv = privateInfoByCandidate[inspectingResume.candidateId];
                const within48h =
                  (unlockRec.refundEligibleUntil?.toMillis?.() ?? 0) > Date.now();
                return (
                  <div className="bg-[var(--green-tint)] border border-[var(--green-text)]/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 text-xs">
                      <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                        <Unlock className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
                        {et.unlockedContactHeader}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-[var(--text)] pt-0.5">
                        <span className="inline-flex items-center gap-1 font-mono font-semibold">
                          <PhoneCall className="w-3.5 h-3.5 text-[var(--green-text)]" aria-hidden="true" />
                          {priv?.phone ? (
                            <a href={`tel:${priv.phone}`} className="underline">
                              {priv.phone}
                            </a>
                          ) : (
                            et.phoneViaDm
                          )}
                        </span>
                        {priv?.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="w-3.5 h-3.5 text-[var(--green-text)]" aria-hidden="true" />
                            {priv.email}
                          </span>
                        )}
                        {priv?.streetAddress && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-[var(--green-text)]" aria-hidden="true" />
                            {priv.streetAddress}
                          </span>
                        )}
                      </div>
                    </div>

                    {unlockRec.refundStatus === 'refunded' ? (
                      <span className="px-3 py-1.5 text-xs font-semibold bg-[var(--surface)] border border-[var(--green-text)]/30 text-[var(--green-text)] rounded-lg">
                        {et.refunded48hBadge}
                      </span>
                    ) : within48h ? (
                      <button
                        type="button"
                        onClick={() => setRefundingUnlock(unlockRec)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[var(--amber)] bg-[var(--amber-tint)] hover:brightness-95 border border-[var(--amber)]/40 rounded-lg shrink-0"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                        {et.reportUnreachable48h}
                      </button>
                    ) : null}
                  </div>
                );
              })()}

              <DigitalResumeCard
                resume={inspectingResume}
                reviews={reviews}
                onPrint={() => window.print()}
                actions={
                  <button
                    type="button"
                    onClick={() =>
                      handleStartMessage(
                        inspectingResume.candidateId,
                        inspectingResume.fullName,
                        jobs[0]?.id ?? 'general_inquiry',
                        jobs[0]?.title ?? 'Direct Shift Inquiry'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    {et.messageCandidate}
                  </button>
                }
              />
            </div>
          ) : filteredResumes.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-10 text-center space-y-2">
              <Users className="w-8 h-8 text-[var(--text-muted)] mx-auto" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold text-[var(--text)]">
                {et.noResumesFoundTitle}
              </h3>
              <p className="text-sm text-[var(--text-muted)]">
                {et.noResumesFoundDesc}
              </p>
              {hasTalentFilters && (
                <button
                  type="button"
                  onClick={resetTalentFilters}
                  className="mt-2 px-4 py-2 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] hover:brightness-95 rounded-lg"
                >
                  {et.resetTalentFilters}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredResumes.map((res) => {
                const aiMatch = aiMatches?.[res.candidateId];
                const isUnlocked = Boolean(unlocksByCandidate[res.candidateId]);
                const unlockPrice = computeCvUnlockPrice({
                  collarType: res.collarType,
                  primaryTrade: res.primaryTrade,
                  verified: res.verifiedBadge === 'verified',
                });
                const hasBundleCredit =
                  isEntitlementActive(entitlement) && (entitlement?.cvUnlocksRemaining ?? 0) > 0;
                const hasWalletCredit = (entitlement?.creditsBalance ?? 0) >= unlockPrice;
                const isUnlocking = unlockingCandidateId === res.candidateId;

                return (
                  <div
                    key={res.candidateId}
                    className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                        <span className="font-mono">
                          {isUnlocked ? res.resumeCode : et.cvLockedPreview}
                        </span>
                        <VerifiedTrustBadge state={res.verifiedBadge} label={et.verifiedLabel} />
                      </div>

                      {isUnlocked ? (
                        <>
                          <h3 className="font-display text-base font-bold text-[var(--text)]">
                            {res.fullName}
                          </h3>
                          <p className="text-xs font-medium text-[var(--text-muted)]">{res.headline}</p>
                        </>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <div
                              aria-label={et.namePhoneHidden}
                              className="h-5 w-40 rounded bg-[var(--skeleton)] blur-[3px] select-none"
                            />
                            <span className="text-[11px] font-semibold text-[var(--amber)] bg-[var(--amber-tint)] border border-[var(--amber)]/35 px-2 py-0.5 rounded">
                              {et.namePhoneHidden}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--text-muted)]">
                            {et.unlockToRevealHint}
                          </p>
                        </div>
                      )}

                      <p className="text-xs text-[var(--text)] font-medium">
                        {res.primaryTrade} · {res.experienceYears} {et.yrsExp} · {res.city}, {res.state} ·{' '}
                        <span className="capitalize">{res.availability.replace('_', ' ')}</span>
                      </p>

                      {aiMatch && (
                        <p className="text-xs text-[var(--text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 rounded-lg px-2.5 py-1.5 mt-1">
                          <span className="font-semibold text-[var(--blue-text)]">AI Match ({aiMatch.relevanceScore}%):</span>{' '}
                          {aiMatch.reason}
                        </p>
                      )}

                      <div className="pt-1 flex items-center justify-between text-xs">
                        <span className="font-mono font-semibold text-[var(--text)] tabular-nums">
                          ₹{res.expectedWage.toLocaleString('en-IN')}/
                          {res.wagePeriod === 'hourly' ? 'hr' : 'mo'}
                        </span>
                        {isUnlocked ? (
                          <RatingSummaryInline reviews={reviews} targetId={res.candidateId} />
                        ) : (
                          <span className="font-mono text-xs font-semibold text-[var(--blue-text)]">
                            {et.unlockPrefix} {hasBundleCredit ? et.oneBundleUnlock : `₹${unlockPrice}`}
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
                            onClick={() => handleUnlockAndInspect(res)}
                            className="flex-1 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-[var(--text)] bg-[var(--surface-2)] hover:brightness-95 border border-[var(--border)] rounded-xl"
                          >
                            {isUnlocking ? et.loadingText : et.viewFullCvFree}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleStartMessage(
                                res.candidateId,
                                res.fullName,
                                jobs[0]?.id ?? 'general_inquiry',
                                jobs[0]?.title ?? 'Direct Shift Inquiry'
                              )
                            }
                            className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-xl whitespace-nowrap"
                          >
                            {et.messageBtn}
                          </button>
                        </>
                      ) : isAdminMode && adminUnrestricted ? (
                        <button
                          type="button"
                          disabled={isUnlocking}
                          onClick={() => handleUnlockAndInspect(res)}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[48px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-xl"
                        >
                          <Unlock className="w-4 h-4" aria-hidden="true" />
                          {isUnlocking ? et.loadingText : et.adminInspectCv}
                        </button>
                      ) : hasBundleCredit || hasWalletCredit || entitlement?.autoTopUpEnabled ? (
                        <button
                          type="button"
                          disabled={isUnlocking}
                          onClick={() => handleUnlockAndInspect(res)}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[48px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-xl"
                        >
                          <Unlock className="w-4 h-4" aria-hidden="true" />
                          {isUnlocking
                            ? et.unlockingCv
                            : hasBundleCredit
                              ? et.unlockCvBundle
                              : `${et.unlockCvPricePrefix} (₹${unlockPrice})`}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onChangeTab('plans')}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[48px] text-sm font-bold text-[var(--amber)] bg-[var(--amber-tint)] border border-[var(--amber)]/40 hover:brightness-95 rounded-xl"
                        >
                          <Coins className="w-4 h-4" aria-hidden="true" />
                          {et.unlockToViewFrom} ₹{unlockPrice})
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Applicant Pipeline */}
      {activeTab === 'pipeline' && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border)] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                {et.pipelineTitle}
              </h3>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                {filteredApplications.length} {et.ofLabel} {applications.length} {et.applicationsWord}
              </span>
            </div>

            {applications.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="text"
                    value={pipelineSearch}
                    onChange={(e) => setPipelineSearch(e.target.value)}
                    placeholder={et.filterPipelinePlaceholder}
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <select
                  aria-label={et.allJobOpenings}
                  value={pipelineJobFilter}
                  onChange={(e) => setPipelineJobFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="all">{et.allJobOpenings}</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={et.allPipelineStages}
                  value={pipelineStatusFilter}
                  onChange={(e) =>
                    setPipelineStatusFilter(e.target.value as 'all' | ApplicationStatus)
                  }
                  className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="all">{et.allPipelineStages}</option>
                  <option value="applied">{et.stageApplied}</option>
                  <option value="shortlisted">{et.stageShortlisted}</option>
                  <option value="interview">{et.stageInterview}</option>
                  <option value="hired">{et.stageHired}</option>
                  <option value="replacement_requested">{et.stageReplacementReq}</option>
                  <option value="replaced">{et.stageReplaced}</option>
                  <option value="rejected">{et.stageRejected}</option>
                </select>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text)] cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={pipelineVerifiedOnly}
                    onChange={(e) => setPipelineVerifiedOnly(e.target.checked)}
                    className="rounded border-[var(--border)] accent-[var(--blue-fill)]"
                  />
                  {et.verifiedOnly}
                </label>
              </div>
            )}
          </div>

          {applications.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Users className="w-8 h-8 text-[var(--text-muted)] mx-auto" aria-hidden="true" />
              <h4 className="font-display text-base font-semibold text-[var(--text)]">
                {et.noApplicantsTitle}
              </h4>
              <p className="text-sm text-[var(--text-muted)]">
                {et.noApplicantsDesc}
              </p>
            </div>
          ) : filteredApplications.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-medium text-[var(--text)]">
                {et.noApplicantsMatch}
              </p>
              <button
                type="button"
                onClick={() => {
                  setPipelineSearch('');
                  setPipelineJobFilter('all');
                  setPipelineStatusFilter('all');
                  setPipelineVerifiedOnly(false);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] rounded-lg"
              >
                {et.resetPipelineFilters}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {filteredApplications.map((app) => {
                const canReview =
                  (app.status === 'hired' || app.status === 'replaced') &&
                  !reviewedAppIds.has(app.id);
                const canReplace =
                  app.status === 'hired' && activeEmployer.replacementGuaranteeEnrolled;

                return (
                  <div
                    key={app.id}
                    className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h4 className="font-display text-base font-bold text-[var(--text)]">
                          {app.candidateName}
                        </h4>
                        <VerifiedTrustBadge state={app.candidateVerified} label={et.verifiedLabel} />
                        <StatusIndicator status={app.status} />
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">
                        {et.appliedForPrefix}{' '}
                        <span className="font-semibold text-[var(--text)]">{app.jobTitle}</span> ·{' '}
                        {et.tradeWord} {app.candidateTrade}
                      </p>
                      {app.coverNote && (
                        <p className="text-xs text-[var(--text-muted)]">
                          {et.noteWord} {app.coverNote}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {app.status === 'applied' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateApplicationStatus(app, 'shortlisted')}
                          className="px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] hover:brightness-95 rounded-lg"
                        >
                          {et.shortlistBtn}
                        </button>
                      )}
                      {(app.status === 'applied' || app.status === 'shortlisted') && (
                        <button
                          type="button"
                          onClick={() => handleUpdateApplicationStatus(app, 'interview')}
                          className="px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[var(--amber)] bg-[var(--amber-tint)] hover:brightness-95 rounded-lg"
                        >
                          {et.interviewBtn}
                        </button>
                      )}
                      {(app.status === 'applied' ||
                        app.status === 'shortlisted' ||
                        app.status === 'interview') && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleUpdateApplicationStatus(app, 'hired')}
                            className="px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[var(--on-green)] bg-[var(--green-fill)] hover:brightness-110 rounded-lg"
                          >
                            {et.markHiredBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateApplicationStatus(app, 'rejected')}
                            className="px-3 py-1.5 min-h-[38px] text-xs font-medium text-[var(--danger)] border border-[var(--danger)]/35 hover:bg-[var(--danger-tint)] rounded-lg"
                          >
                            {et.rejectBtn}
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          handleStartMessage(
                            app.candidateId,
                            app.candidateName,
                            app.jobId,
                            app.jobTitle
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[38px] text-xs font-medium text-[var(--text)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
                      >
                        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        {et.messageBtn}
                      </button>

                      {canReview && (
                        <button
                          type="button"
                          onClick={() => setReviewingApp(app)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                        >
                          <Star className="w-3.5 h-3.5" aria-hidden="true" />
                          {et.rateWorkerBtn}
                        </button>
                      )}

                      {canReplace && (
                        <button
                          type="button"
                          onClick={() => setReplacingApp(app)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 hover:brightness-95 rounded-lg"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          {et.freeReplacementBtn}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Free-of-Cost Replacement Claims */}
      {activeTab === 'replacements' && (
        <div className="space-y-5">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--blue-text)]">
                <ShieldCheck className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
                <span>{et.replacementModelBadge}</span>
              </div>
              <h3 className="font-display text-lg font-bold text-[var(--text)]">
                {et.replacementClaimsTitle}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {et.replacementClaimsDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeTab('pipeline')}
              className="px-4 py-2 min-h-[44px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg whitespace-nowrap"
            >
              {et.goToPipelineBtn}
            </button>
          </div>

          {replacements.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-10 text-center text-sm text-[var(--text-muted)]">
              {et.noReplacementsText}
            </div>
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]">
              {replacements.map((claim) => (
                <div
                  key={claim.id}
                  className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h4 className="font-display text-base font-bold text-[var(--text)]">
                        {claim.jobTitle}
                      </h4>
                      <StatusIndicator status={claim.status} />
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      {et.originalHireLabel} {claim.originalCandidateName} · {et.reasonLabel}{' '}
                      <span className="capitalize">{claim.reason.replace('_', ' ')}</span> · {et.feeLabel}{' '}
                      <span className="font-mono font-semibold text-[var(--green-text)]">₹0</span>
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">{claim.details}</p>
                    {claim.replacementCandidateName && (
                      <p className="text-xs font-semibold text-[var(--green-text)] pt-1">
                        {et.assignedReplacementLabel} {claim.replacementCandidateName}
                      </p>
                    )}
                    {claim.adminNotes && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {et.adminNoteLabel} {claim.adminNotes}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Company & Verification + Appearance Settings */}
      {activeTab === 'company' && (
        <div className="space-y-5">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[var(--text)]">
                  {activeEmployer.companyName}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {activeEmployer.industry} · {activeEmployer.city}, {activeEmployer.state} ·{' '}
                  {activeEmployer.companySize} {et.employeesWord}
                </p>
              </div>
              <VerifiedTrustBadge state={activeEmployer.verifiedEmployer} label={et.verifiedEmployer} />
            </div>

            <p className="text-sm text-[var(--text)] leading-relaxed">{activeEmployer.about}</p>

            {/* Appearance & Display Theme */}
            <div className="pt-4 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-display text-sm font-bold text-[var(--text)]">
                  {et.appearanceHeading}
                </h4>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {et.appearanceSubheading}
                </p>
              </div>
              <ThemeSwitcher language={language} showBilingualLabels />
            </div>

            <div className="pt-4 border-t border-[var(--border)] space-y-4">
              <div>
                <h4 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-1.5">
                  <BadgeCheck className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
                  {et.submitGstTitle}
                </h4>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {et.submitGstDesc}
                </p>
              </div>

              {gstMessage && (
                <div className="p-3 bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 rounded-lg text-sm text-[var(--text)]">
                  {gstMessage}
                </div>
              )}

              <form
                onSubmit={handleSubmitEmployerVerification}
                className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.gstNumberLabel}
                  </label>
                  <input
                    type="text"
                    value={gstRef}
                    onChange={(e) => setGstRef(e.target.value)}
                    placeholder="e.g. 27AAACP1234F1Z5"
                    required
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {et.issuingRegistryLabel}
                  </label>
                  <input
                    type="text"
                    value={gstAuthority}
                    onChange={(e) => setGstAuthority(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingVer}
                  className="px-4 py-2 min-h-[44px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg whitespace-nowrap"
                >
                  {submittingVer ? et.submittingBtn : et.requestEmployerBadgeBtn}
                </button>
              </form>

              {verifications.length > 0 && (
                <div className="pt-2 divide-y divide-[var(--border)]">
                  {verifications.map((req) => (
                    <div
                      key={req.id}
                      className="py-2 flex items-center justify-between text-xs text-[var(--text)]"
                    >
                      <span>
                        <span className="font-mono">{req.documentReference}</span> ·{' '}
                        {req.issuingAuthority}
                        {req.adminRemark ? ` — ${req.adminRemark}` : ''}
                      </span>
                      <StatusIndicator status={req.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 6: Plans & Credits */}
      {activeTab === 'plans' && (
        <EmployerPlansPage
          employerId={userId}
          employerName={activeEmployer.companyName || userName}
          entitlement={entitlement}
          plans={plans}
          hiringBriefs={hiringBriefs}
          onStartCheckout={(item) => setCheckoutItem(item)}
          onUpdateAutoTopUp={handleUpdateAutoTopUp}
          onGoToBilling={() => onChangeTab('billing')}
        />
      )}

      {/* Tab 7: Billing & Invoices */}
      {activeTab === 'billing' && (
        <EmployerBillingTab
          entitlement={entitlement}
          payments={payments}
          invoices={invoices}
          creditLedger={creditLedger}
          onGoToPlans={() => onChangeTab('plans')}
          onRetryPayment={(p) =>
            setCheckoutItem({
              revenueModel: p.revenueModel || 'bundle',
              itemType: p.revenueModel === 'pay_per_cv' ? 'credit_pack' : 'bundle',
              planId: p.planId,
              planName: p.planName,
              baseAmountInr: p.amountInr,
              includeAssurance: false,
              assuranceFeeInr: 0,
              creditsToGrant: p.revenueModel === 'pay_per_cv' ? p.amountInr : 0,
              jobPostsToGrant: p.revenueModel === 'bundle' ? 3 : 0,
              cvUnlocksToGrant: p.revenueModel === 'bundle' ? 15 : 0,
              validityDays: 30,
            })
          }
        />
      )}

      {/* Tab 8: Messages & Campaign Notices */}
      {activeTab === 'messages' && (
        <div className="space-y-5">
          <CampaignInboxSection
            notifications={notifications}
            onNavigateTab={(tab) => {
              if (tab === 'plans' || tab === 'billing' || tab === 'jobs' || tab === 'talent') {
                onChangeTab(tab);
              }
            }}
          />
          <MessagingPanel
            currentUserId={userId}
            currentUserName={activeEmployer.companyName || userName}
            currentRole="employer"
            selectedThreadId={selectedThreadId}
            onSelectThread={setSelectedThreadId}
          />
        </div>
      )}

      {checkoutItem && (
        <EmployerCheckoutModal
          employerId={userId}
          employerName={activeEmployer.companyName || userName}
          item={checkoutItem}
          coupons={coupons}
          onClose={() => setCheckoutItem(null)}
          onCompleted={() => {}}
        />
      )}

      {refundingUnlock && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmit48hRefund}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                {et.refundModalTitle}
              </h3>
              <button
                type="button"
                aria-label={et.cancel}
                onClick={() => setRefundingUnlock(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              {et.refundModalDescPrefix}{' '}
              {refundingUnlock.usedBundleUnlock
                ? et.oneBundleUnlock
                : `₹${refundingUnlock.costCredits}`}
            </p>
            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                {et.refundReasonLabel}
              </label>
              <textarea
                rows={2}
                required
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundingUnlock(null)}
                className="px-4 py-2 min-h-[44px] text-xs font-medium border border-[var(--border)] text-[var(--text)] rounded-lg"
              >
                {et.cancel}
              </button>
              <button
                type="submit"
                disabled={submittingRefund}
                className="px-4 py-2 min-h-[44px] text-xs font-bold text-[var(--amber)] bg-[var(--amber-tint)] border border-[var(--amber)]/40 hover:brightness-95 rounded-lg"
              >
                {submittingRefund ? et.refundingBtn : et.confirmRefundBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {reviewingApp && (
        <RatingReviewModal
          application={reviewingApp}
          reviewerId={userId}
          reviewerName={activeEmployer.companyName}
          reviewerRole="employer"
          onClose={() => setReviewingApp(null)}
          onSubmitted={() => setReviewingApp(null)}
        />
      )}

      {replacingApp && (
        <ReplacementClaimModal
          application={replacingApp}
          onClose={() => setReplacingApp(null)}
          onSubmitted={() => {
            setReplacingApp(null);
            onChangeTab('replacements');
          }}
        />
      )}
    </div>
  );
}
