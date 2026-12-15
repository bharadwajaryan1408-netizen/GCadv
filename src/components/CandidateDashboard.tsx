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
  CheckCircle2,
  ClipboardList,
  Edit3,
  FileText,
  Loader2,
  MapPin,
  MessageSquare,
  Mic,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { runAiSearch } from '../lib/aiSearch';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { getWorkerCopy, SupportedLanguage } from '../lib/i18n';
import {
  BLUE_COLLAR_TRADES,
  FIELD_LIMITS,
  generateResumeCode,
  GREY_COLLAR_TRADES,
  sanitizeString,
  sanitizeStringList,
  validateLength,
} from '../lib/validation';
import {
  AvailabilityWindow,
  CollarType,
  DigitalResume,
  JobApplication,
  JobPost,
  ShiftPreference,
  ShiftType,
  TrustReview,
  VerificationRequest,
  VerificationType,
  WagePeriod,
} from '../types/hiring';
import { MessagingPanel } from './MessagingPanel';
import { RatingReviewModal } from './RatingReviewModal';
import {
  DigitalResumeCard,
  RatingSummaryInline,
  ReplacementGuaranteeTag,
  StatusIndicator,
  VerifiedTrustBadge,
} from './TrustBadges';
import { AiStudioHub } from './AiStudioHub';
import {
  CampaignInboxSection,
  CampaignUnreadBanner,
  useUserNotifications,
} from './CampaignInboxSection';
import { ThemeSwitcher } from './ThemeSwitcher';

export type CandidateTab = 'jobs' | 'applications' | 'messages' | 'profile';

interface CandidateDashboardProps {
  userId: string;
  userEmail?: string | null;
  userName: string;
  language: SupportedLanguage;
  activeTab: CandidateTab;
  onChangeTab: (tab: CandidateTab) => void;
  onCreateResumePrompt?: () => void;
  onThreadViewed?: (threadId: string) => void;
  changedApplicationIds?: string[];
  isAdminMode?: boolean;
}

export function CandidateDashboard({
  userId,
  userEmail: _userEmail = null,
  userName,
  language,
  activeTab,
  onChangeTab,
  onCreateResumePrompt,
  onThreadViewed,
  changedApplicationIds = [],
  isAdminMode = false,
}: CandidateDashboardProps) {
  const t = getWorkerCopy(language);
  const [resume, setResume] = useState<DigitalResume | null>(null);
  const [savingAdminResume, setSavingAdminResume] = useState(false);
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [verifications, setVerifications] = useState<VerificationRequest[]>([]);
  const [reviews, setReviews] = useState<TrustReview[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [profileAiMode, setProfileAiMode] = useState<'interview' | 'resume' | null>(null);

  // Filters, AI Search & Apply modal state
  const [searchQuery, setSearchQuery] = useState('');
  const [collarFilter, setCollarFilter] = useState<'all' | CollarType>('all');
  const [wageModeFilter, setWageModeFilter] = useState<'all' | WagePeriod>('all');
  const [wageRangeFilter, setWageRangeFilter] = useState<'all' | 'entry' | 'mid' | 'senior'>('all');
  const [shiftFilter, setShiftFilter] = useState<'all' | ShiftType>('all');
  const [replacementOnly, setReplacementOnly] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiMatches, setAiMatches] = useState<
    Record<string, { reason: string; relevanceScore: number }> | null
  >(null);

  const [applyingJob, setApplyingJob] = useState<JobPost | null>(null);
  const [coverNote, setCoverNote] = useState('');
  const [applyBusy, setApplyBusy] = useState(false);

  // Edit Resume state
  const [editingResume, setEditingResume] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editHeadline, setEditHeadline] = useState('');
  const [editCollar, setEditCollar] = useState<CollarType>('blue');
  const [editTrade, setEditTrade] = useState('');
  const [editExp, setEditExp] = useState('0');
  const [editCity, setEditCity] = useState('');
  const [editState, setEditState] = useState('');
  const [editWage, setEditWage] = useState('0');
  const [editWagePeriod, setEditWagePeriod] = useState<WagePeriod>('monthly');
  const [editShift, setEditShift] = useState<ShiftPreference>('day');
  const [editAvail, setEditAvail] = useState<AvailabilityWindow>('immediate');
  const [editEducation, setEditEducation] = useState('');
  const [editSkills, setEditSkills] = useState('');
  const [editCerts, setEditCerts] = useState('');
  const [editLangs, setEditLangs] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Verification submission state
  const [verType, setVerType] = useState<VerificationType>('trade_certificate');
  const [verDocRef, setVerDocRef] = useState('');
  const [verAuthority, setVerAuthority] = useState('');
  const [verNotes, setVerNotes] = useState('');
  const [verSubmitting, setVerSubmitting] = useState(false);
  const [verMessage, setVerMessage] = useState<string | null>(null);

  // Messaging & Rating modals
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [reviewingApp, setReviewingApp] = useState<JobApplication | null>(null);
  const { notifications } = useUserNotifications(userId);
  const changedAppIdSet = useMemo(() => new Set(changedApplicationIds), [changedApplicationIds]);

  useEffect(() => {
    if (activeTab !== 'profile') {
      setProfileAiMode(null);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!userId) return;

    const unsubResume = onSnapshot(
      doc(db, 'resumes', userId),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as DigitalResume;
          setResume(data);
        } else {
          setResume(null);
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, `resumes/${userId}`)
    );

    const unsubJobs = onSnapshot(
      query(collection(db, 'jobs'), where('status', '==', 'open'), limit(40)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobPost);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setJobs(list);
        setLoadingJobs(false);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'jobs')
    );

    const unsubApps = onSnapshot(
      query(collection(db, 'applications'), where('candidateId', '==', userId), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication);
        list.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
        setApplications(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'applications')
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

    return () => {
      unsubResume();
      unsubJobs();
      unsubApps();
      unsubVer();
      unsubReviews();
    };
  }, [userId]);

  const appliedJobIds = useMemo(() => new Set(applications.map((a) => a.jobId)), [applications]);
  const reviewedAppIds = useMemo(
    () => new Set(reviews.filter((r) => r.reviewerId === userId).map((r) => r.applicationId)),
    [reviews, userId]
  );

  const handleAiJobSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setAiError('Type what role, city, shift, or wage you want before running AI Search.');
      return;
    }

    setAiLoading(true);
    setAiError(null);

    try {
      const items = jobs.map((job) => ({
        id: job.id,
        summary: `Title: ${job.title} | Collar: ${job.collarType} | Trade: ${job.tradeCategory} | Company: ${job.companyName} | Location: ${job.city}, ${job.state} | Pay: ₹${job.wageAmount}/${job.wagePeriod === 'hourly' ? `hr (~₹${job.wageAmount * 8}/day)` : 'mo'} | Shift: ${job.shiftType} | MinExp: ${job.experienceRequired} yrs | Skills: ${job.requiredSkills.join(', ')} | Benefits: ${job.benefits.join(', ')} | ReplacementCovered: ${job.replacementCovered ? 'Yes' : 'No'}`,
      }));

      const result = await runAiSearch({ query: trimmed, mode: 'jobs', items });
      const matchMap: Record<string, { reason: string; relevanceScore: number }> = {};
      result.matches.forEach((m) => {
        if (m.id) {
          matchMap[m.id] = { reason: m.reason, relevanceScore: m.relevanceScore };
        }
      });
      setAiMatches(matchMap);
      setAiSummary(result.summary);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI job search failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const clearAiSearch = () => {
    setAiMatches(null);
    setAiSummary(null);
    setAiError(null);
  };

  const resetAllJobFilters = () => {
    setSearchQuery('');
    setCollarFilter('all');
    setWageModeFilter('all');
    setWageRangeFilter('all');
    setShiftFilter('all');
    setReplacementOnly(false);
    clearAiSearch();
  };

  const hasActiveFilters =
    collarFilter !== 'all' ||
    wageModeFilter !== 'all' ||
    wageRangeFilter !== 'all' ||
    shiftFilter !== 'all' ||
    replacementOnly ||
    searchQuery.trim().length > 0 ||
    aiMatches !== null;

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = jobs.filter((job) => {
      if (collarFilter !== 'all' && job.collarType !== collarFilter) return false;
      if (wageModeFilter !== 'all' && job.wagePeriod !== wageModeFilter) return false;
      if (shiftFilter !== 'all' && job.shiftType !== shiftFilter) return false;
      if (replacementOnly && !job.replacementCovered) return false;

      if (wageRangeFilter !== 'all') {
        if (job.wagePeriod === 'hourly') {
          const daily = job.wageAmount * 8;
          if (wageRangeFilter === 'entry' && daily > 1200) return false;
          if (wageRangeFilter === 'mid' && (daily <= 1200 || daily > 2000)) return false;
          if (wageRangeFilter === 'senior' && daily <= 2000) return false;
        } else {
          if (wageRangeFilter === 'entry' && job.wageAmount > 20000) return false;
          if (wageRangeFilter === 'mid' && (job.wageAmount <= 20000 || job.wageAmount > 35000))
            return false;
          if (wageRangeFilter === 'senior' && job.wageAmount <= 35000) return false;
        }
      }

      if (aiMatches !== null) {
        return Boolean(aiMatches[job.id]);
      }

      if (!q) return true;
      return (
        job.title.toLowerCase().includes(q) ||
        job.tradeCategory.toLowerCase().includes(q) ||
        job.companyName.toLowerCase().includes(q) ||
        job.city.toLowerCase().includes(q) ||
        job.state.toLowerCase().includes(q) ||
        job.requiredSkills.some((s) => s.toLowerCase().includes(q))
      );
    });

    if (aiMatches !== null) {
      return [...list].sort(
        (a, b) => (aiMatches[b.id]?.relevanceScore ?? 0) - (aiMatches[a.id]?.relevanceScore ?? 0)
      );
    }

    return list;
  }, [
    jobs,
    collarFilter,
    wageModeFilter,
    wageRangeFilter,
    shiftFilter,
    replacementOnly,
    searchQuery,
    aiMatches,
  ]);

  const activeResume: DigitalResume | null = useMemo(() => {
    if (resume) return resume;
    if (!isAdminMode) return null;
    const nowTs = Timestamp.now();
    return {
      candidateId: userId,
      resumeCode: generateResumeCode(userId),
      fullName: sanitizeString(userName || 'Admin Preview Worker', FIELD_LIMITS.fullName.max),
      headline: 'Admin Preview · Certified Industrial Operations',
      collarType: 'blue',
      primaryTrade: BLUE_COLLAR_TRADES[0],
      experienceYears: 5,
      city: 'Pune',
      state: 'Maharashtra',
      expectedWage: 25000,
      wagePeriod: 'monthly',
      shiftPreference: 'day',
      availability: 'immediate',
      educationLevel: 'ITI Trade Diploma',
      skills: ['Safety Compliance', 'Equipment Operation', 'Shift Coordination'],
      certifications: ['Admin Verified Preview'],
      languages: ['English', 'Hindi'],
      workHistorySummary:
        'Admin testing profile for reviewing worker jobs, applications, messaging, and AI career tools.',
      verifiedBadge: 'verified',
      ratingAvg: 5,
      reviewCount: 0,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
  }, [resume, isAdminMode, userId, userName]);

  const ensureLiveResumeRecord = async (): Promise<DigitalResume | null> => {
    if (resume) return resume;
    if (!isAdminMode || !activeResume) return null;
    const payload = {
      candidateId: userId,
      resumeCode: activeResume.resumeCode,
      fullName: activeResume.fullName,
      headline: activeResume.headline,
      collarType: activeResume.collarType,
      primaryTrade: activeResume.primaryTrade,
      experienceYears: activeResume.experienceYears,
      city: activeResume.city,
      state: activeResume.state,
      expectedWage: activeResume.expectedWage,
      wagePeriod: activeResume.wagePeriod,
      shiftPreference: activeResume.shiftPreference,
      availability: activeResume.availability,
      educationLevel: activeResume.educationLevel,
      skills: activeResume.skills,
      certifications: activeResume.certifications,
      languages: activeResume.languages,
      workHistorySummary: activeResume.workHistorySummary,
      verifiedBadge: 'verified' as const,
      ratingAvg: 5,
      reviewCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'resumes', userId), payload);
    return activeResume;
  };

  const handleSaveAdminResumeProfile = async () => {
    if (!isAdminMode || savingAdminResume) return;
    setSavingAdminResume(true);
    try {
      await ensureLiveResumeRecord();
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `resumes/${userId}`);
    } finally {
      setSavingAdminResume(false);
    }
  };

  const startEditingResume = () => {
    if (!activeResume) return;
    setEditFullName(activeResume.fullName);
    setEditHeadline(activeResume.headline);
    setEditCollar(activeResume.collarType);
    setEditTrade(activeResume.primaryTrade);
    setEditExp(String(activeResume.experienceYears));
    setEditCity(activeResume.city);
    setEditState(activeResume.state);
    setEditWage(String(activeResume.expectedWage));
    setEditWagePeriod(activeResume.wagePeriod);
    setEditShift(activeResume.shiftPreference);
    setEditAvail(activeResume.availability);
    setEditEducation(activeResume.educationLevel);
    setEditSkills(activeResume.skills.join(', '));
    setEditCerts(activeResume.certifications.join(', '));
    setEditLangs(activeResume.languages.join(', '));
    setEditSummary(activeResume.workHistorySummary);
    setEditError(null);
    setEditingResume(true);
  };

  const handleSaveResumeEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err =
      validateLength(editFullName, 'Full name', FIELD_LIMITS.fullName.min, FIELD_LIMITS.fullName.max) ||
      validateLength(editHeadline, 'Headline', FIELD_LIMITS.headline.min, FIELD_LIMITS.headline.max) ||
      validateLength(editSummary, 'Work history', FIELD_LIMITS.workHistorySummary.min, FIELD_LIMITS.workHistorySummary.max);
    if (err) {
      setEditError(err);
      return;
    }

    setSavingEdit(true);
    try {
      await ensureLiveResumeRecord();
      await updateDoc(doc(db, 'resumes', userId), {
        fullName: sanitizeString(editFullName, FIELD_LIMITS.fullName.max),
        headline: sanitizeString(editHeadline, FIELD_LIMITS.headline.max),
        collarType: editCollar,
        primaryTrade: sanitizeString(editTrade, FIELD_LIMITS.primaryTrade.max),
        experienceYears: Math.min(60, Math.max(0, Number(editExp) || 0)),
        city: sanitizeString(editCity, FIELD_LIMITS.city.max),
        state: sanitizeString(editState, FIELD_LIMITS.state.max),
        expectedWage: Math.min(1000000, Math.max(0, Number(editWage) || 0)),
        wagePeriod: editWagePeriod,
        shiftPreference: editShift,
        availability: editAvail,
        educationLevel: sanitizeString(editEducation, FIELD_LIMITS.educationLevel.max),
        skills: sanitizeStringList(editSkills, FIELD_LIMITS.skillsMaxItems),
        certifications: sanitizeStringList(editCerts, FIELD_LIMITS.certificationsMaxItems),
        languages: sanitizeStringList(editLangs, FIELD_LIMITS.languagesMaxItems),
        workHistorySummary: sanitizeString(editSummary, FIELD_LIMITS.workHistorySummary.max),
        updatedAt: serverTimestamp(),
      });
      setEditingResume(false);
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `resumes/${userId}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleApplyToJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyingJob || !activeResume || applyBusy) return;
    setApplyBusy(true);
    const appId = `${applyingJob.id}_${userId}`;

    try {
      const resolvedResume = resume ?? (await ensureLiveResumeRecord()) ?? activeResume;
      await setDoc(doc(db, 'applications', appId), {
        jobId: applyingJob.id,
        jobTitle: applyingJob.title,
        employerId: applyingJob.employerId,
        companyName: applyingJob.companyName,
        candidateId: userId,
        candidateName: resolvedResume.fullName,
        candidateTrade: resolvedResume.primaryTrade,
        candidateVerified: resolvedResume.verifiedBadge === 'verified',
        coverNote: sanitizeString(coverNote, FIELD_LIMITS.coverNoteMax),
        status: 'applied',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setApplyingJob(null);
      setCoverNote('');
      onChangeTab('applications');
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `applications/${appId}`);
    } finally {
      setApplyBusy(false);
    }
  };

  const handleOpenMessage = async (app: JobApplication) => {
    const threadId = `${app.employerId}_${userId}`;
    try {
      const existingSnap = await getDoc(doc(db, 'threads', threadId));
      if (!existingSnap.exists()) {
        await setDoc(doc(db, 'threads', threadId), {
          employerId: app.employerId,
          candidateId: userId,
          employerName: app.companyName,
          candidateName: activeResume?.fullName ?? userName,
          jobId: app.jobId,
          jobTitle: app.jobTitle,
          lastMessage: `Inquiry regarding ${app.jobTitle}`,
          lastSenderId: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setSelectedThreadId(threadId);
      onThreadViewed?.(threadId);
      onChangeTab('messages');
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `threads/${threadId}`);
    }
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeResume) return;
    if (verDocRef.trim().length < 3 || verAuthority.trim().length < 2) {
      setVerMessage('Please enter both a valid document reference and issuing authority.');
      return;
    }

    setVerSubmitting(true);
    setVerMessage(null);
    const reqId = `ver_${userId}_${Date.now()}`;

    try {
      const resolvedResume = resume ?? (await ensureLiveResumeRecord()) ?? activeResume;
      await setDoc(doc(db, 'verifications', reqId), {
        userId,
        userName: resolvedResume.fullName,
        userRole: 'candidate',
        verificationType: verType,
        documentReference: sanitizeString(verDocRef, FIELD_LIMITS.documentReference.max),
        issuingAuthority: sanitizeString(verAuthority, FIELD_LIMITS.issuingAuthority.max),
        notes: sanitizeString(verNotes, FIELD_LIMITS.verificationNotesMax),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setVerDocRef('');
      setVerAuthority('');
      setVerNotes('');
      setVerMessage('Verification request sent to administrators for review.');
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `verifications/${reqId}`);
    } finally {
      setVerSubmitting(false);
    }
  };

  if (!activeResume) {
    return (
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8 text-center space-y-3">
        <FileText className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
        <h2 className="font-display text-lg font-bold text-[var(--text)]">
          {t.noResumeTitle}
        </h2>
        <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
          {t.noResumeDesc}
        </p>
        {onCreateResumePrompt && (
          <button
            type="button"
            onClick={onCreateResumePrompt}
            className="px-5 py-3 min-h-[48px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-xl"
          >
            {t.buildResumeBtn}
          </button>
        )}
      </div>
    );
  }

  const profileAiPrompt =
    profileAiMode === 'interview'
      ? language === 'hi'
        ? `मेरा नाम ${activeResume.fullName} है और मैं ${activeResume.city}, ${activeResume.state} में ${activeResume.primaryTrade} (${activeResume.experienceYears} साल का अनुभव) हूँ। कृपया मेरे साथ हिंदी में एक सरल प्रैक्टिस इंटरव्यू शुरू करें। एक बार में एक सवाल पूछें और मेरा जवाब सुनने के बाद सुझाव दें।`
        : `Hi, I am ${activeResume.fullName}, a ${activeResume.primaryTrade} with ${activeResume.experienceYears} years of experience in ${activeResume.city}, ${activeResume.state}. Please run a practical shift interview practice with me. Ask one question at a time and give me simple feedback after I answer.`
      : profileAiMode === 'resume'
        ? language === 'hi'
          ? `कृपया मेरे डिजिटल रिज्यूमे को बेहतर बनाने में मदद करें ताकि मुझे अच्छी नौकरी जल्दी मिले।\nट्रेड: ${activeResume.primaryTrade}\nअनुभव: ${activeResume.experienceYears} वर्ष\nहेडलाइन: ${activeResume.headline}\nकौशल: ${activeResume.skills.join(', ')}\nकार्य सारांश: ${activeResume.workHistorySummary}\nसरल हिंदी में बेहतर हेडलाइन और 3 सुधार बताएं।`
          : `Help me improve my GoConnect Digital Resume so factories and employers shortlist me faster:\nTrade: ${activeResume.primaryTrade}\nExperience: ${activeResume.experienceYears} years\nCurrent Headline: ${activeResume.headline}\nSkills: ${activeResume.skills.join(', ')}\nWork Summary: ${activeResume.workHistorySummary}\nSuggest a stronger headline and 3 clear, practical improvements.`
        : undefined;

  return (
    <div className="space-y-6">
      {isAdminMode && (
        <div className="bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] rounded-xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <p className="font-bold text-[var(--text)] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[var(--green-text)] shrink-0" />
              Admin Employee Power Mode
            </p>
            <p className="text-[var(--text-muted)]">
              Browse jobs, applications, messages, profile, and AI career tools without setup blockers.
            </p>
          </div>
          {!resume && (
            <button
              type="button"
              disabled={savingAdminResume}
              onClick={handleSaveAdminResumeProfile}
              className="px-3 py-1.5 text-xs font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg"
            >
              {savingAdminResume ? 'Saving...' : 'Save Live Worker Profile'}
            </button>
          )}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
          <p className="text-xs font-medium text-[var(--text-muted)]">{t.kpiResumeCode}</p>
          <p className="font-mono text-base font-bold text-[var(--text)] mt-1 tabular-nums">
            {activeResume.resumeCode}
          </p>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
          <p className="text-xs font-medium text-[var(--text-muted)]">{t.kpiVerification}</p>
          <div className="mt-1.5">
            <VerifiedTrustBadge state={activeResume.verifiedBadge} label={t.verifiedTradesperson} />
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
          <p className="text-xs font-medium text-[var(--text-muted)]">{t.kpiApplications}</p>
          <p className="font-display text-xl font-bold text-[var(--text)] mt-1 tabular-nums">
            {applications.length}
          </p>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
          <p className="text-xs font-medium text-[var(--text-muted)]">{t.kpiRating}</p>
          <div className="mt-1.5">
            <RatingSummaryInline reviews={reviews} targetId={userId} />
          </div>
        </div>
      </div>

      <CampaignUnreadBanner
        notifications={notifications}
        onOpenMessages={() => onChangeTab('messages')}
      />

      {/* Tab 1: Job Board */}
      {activeTab === 'jobs' && (
        <div className="space-y-5">
          {/* Search + AI Search + Quick-Filter Bar */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3.5">
            <form
              onSubmit={handleAiJobSearch}
              className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (aiMatches !== null && e.target.value.trim() === '') {
                      clearAiSearch();
                    }
                  }}
                  placeholder={t.searchPlaceholder}
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-[var(--bg)] text-[var(--text)] border border-[var(--border)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={aiLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 disabled:opacity-60 rounded-lg transition-opacity whitespace-nowrap"
                >
                  {aiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  {aiLoading ? t.searchingAi : t.aiSmartSearch}
                </button>

                {aiMatches !== null && (
                  <button
                    type="button"
                    onClick={clearAiSearch}
                    className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--border)] hover:opacity-90 rounded-lg whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    {t.clearAi}
                  </button>
                )}

                <div className="flex items-center gap-1 p-1 bg-[var(--surface-2)] rounded-lg">
                  {(['all', 'blue', 'grey'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setCollarFilter(mode)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        collarFilter === mode
                          ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {mode === 'all'
                        ? t.allTrades
                        : mode === 'blue'
                          ? t.blueCollar
                          : t.greyCollar}
                    </button>
                  ))}
                </div>
              </div>
            </form>

            {/* Quick-Filter Bar: Daily Wage vs Monthly Salary Ranges */}
            <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] whitespace-nowrap">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--blue-text)]" />
                <span>{t.payShiftFilters}</span>
              </div>

              {/* Daily Wage vs Monthly Salary Toggle */}
              <div className="flex items-center gap-1 p-1 bg-[var(--surface-2)] rounded-lg">
                {(
                  [
                    { id: 'all', label: t.allPayTypes },
                    { id: 'hourly', label: t.dailyHourlyWage },
                    { id: 'monthly', label: t.monthlySalary },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setWageModeFilter(item.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      wageModeFilter === item.id
                        ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Dynamic Wage / Salary Range Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: t.anyRange },
                    {
                      id: 'entry',
                      label:
                        wageModeFilter === 'hourly'
                          ? '≤ ₹1,200/day'
                          : wageModeFilter === 'monthly'
                            ? '≤ ₹20k/mo'
                            : '≤ ₹1.2k/day · ≤ ₹20k/mo',
                    },
                    {
                      id: 'mid',
                      label:
                        wageModeFilter === 'hourly'
                          ? '₹1,200–₹2,000/day'
                          : wageModeFilter === 'monthly'
                            ? '₹20k–₹35k/mo'
                            : '₹1.2k–₹2k/day · ₹20k–₹35k/mo',
                    },
                    {
                      id: 'senior',
                      label:
                        wageModeFilter === 'hourly'
                          ? '₹2,000+/day'
                          : wageModeFilter === 'monthly'
                            ? '₹35k+/mo'
                            : '₹2k+/day · ₹35k+/mo',
                    },
                  ] as const
                ).map((range) => (
                  <button
                    key={range.id}
                    type="button"
                    onClick={() => setWageRangeFilter(range.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      wageRangeFilter === range.id
                        ? 'bg-[var(--blue-tint)] border-[var(--blue-text)] text-[var(--blue-text)]'
                        : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {range.label}
                  </button>
                ))}
              </div>

              <select
                aria-label={t.allShifts}
                value={shiftFilter}
                onChange={(e) => setShiftFilter(e.target.value as 'all' | ShiftType)}
                className="px-2.5 py-1.5 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="all">{t.allShifts}</option>
                <option value="day">{t.dayShift}</option>
                <option value="night">{t.nightShift}</option>
                <option value="rotational">{t.rotationalShift}</option>
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text)] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={replacementOnly}
                  onChange={(e) => setReplacementOnly(e.target.checked)}
                  className="rounded border-[var(--border)] text-[var(--blue-fill)]"
                />
                {t.replacementProtected}
              </label>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllJobFilters}
                  className="ml-auto text-xs font-semibold text-[var(--blue-text)] hover:underline whitespace-nowrap"
                >
                  {t.resetFilters}
                </button>
              )}
            </div>

            {aiError && (
              <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)] rounded-lg text-xs text-[var(--danger)] flex items-center justify-between gap-2">
                <span>{aiError}</span>
                <button
                  type="button"
                  onClick={() => setAiError(null)}
                  className="font-semibold underline"
                >
                  {t.dismiss}
                </button>
              </div>
            )}

            {aiSummary && (
              <div className="p-3 bg-[var(--blue-tint)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] flex items-center justify-between gap-3">
                <div>
                  <span className="font-semibold">{t.aiMatchSummary}</span> {aiSummary}
                </div>
                <span className="font-mono font-semibold text-[var(--blue-text)] whitespace-nowrap tabular-nums">
                  {filteredJobs.length} {t.resultsSuffix}
                </span>
              </div>
            )}
          </div>

          {loadingJobs ? (
            <div className="space-y-3" aria-busy="true" aria-label="Loading jobs">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-32 theme-skeleton border border-[var(--border)] rounded-xl"
                />
              ))}
            </div>
          ) : filteredJobs.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-10 text-center space-y-2">
              <Briefcase className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
              <h3 className="font-display text-base font-semibold text-[var(--text)]">
                {t.noMatchingJobs}
              </h3>
              <p className="text-sm text-[var(--text-muted)]">
                {t.noMatchingJobsHint}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllJobFilters}
                  className="mt-2 px-4 py-2 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--border)] rounded-lg"
                >
                  {t.showAllOpenJobs}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredJobs.map((job) => {
                const alreadyApplied = appliedJobIds.has(job.id);
                const wageLabel =
                  job.wagePeriod === 'hourly'
                    ? `₹${job.wageAmount.toLocaleString('en-IN')}/hr`
                    : `₹${job.wageAmount.toLocaleString('en-IN')}/mo`;
                const dailyApproxLabel =
                  job.wagePeriod === 'hourly'
                    ? `~₹${(job.wageAmount * 8).toLocaleString('en-IN')}/day (8h)`
                    : null;
                const aiMatch = aiMatches?.[job.id];

                return (
                  <article
                    key={job.id}
                    className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                  >
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                        <span>{job.collarType === 'blue' ? t.blueCollar : t.greyCollar}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.tradeCategory}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">
                          {job.shiftType} {t.shiftSuffix}
                        </span>
                        {job.replacementCovered && (
                          <>
                            <span aria-hidden="true">·</span>
                            <ReplacementGuaranteeTag compact />
                          </>
                        )}
                      </div>

                      <h3 className="font-display text-lg font-bold text-[var(--text)]">
                        {job.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--text)]">{job.companyName}</span>
                        <VerifiedTrustBadge
                          state={job.employerVerified}
                          label={t.verifiedEmployer}
                        />
                        <span aria-hidden="true">·</span>
                        <RatingSummaryInline reviews={reviews} targetId={job.employerId} />
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          {job.city}, {job.state}
                        </span>
                      </div>

                      <p className="text-sm text-[var(--text-muted)] line-clamp-2 pt-1">
                        {job.description}
                      </p>

                      {aiMatch && (
                        <p className="text-xs text-[var(--text)] bg-[var(--blue-tint)] border border-[var(--border)] rounded-lg px-3 py-1.5">
                          <span className="font-semibold text-[var(--blue-text)]">
                            {t.aiMatch} ({aiMatch.relevanceScore}%):
                          </span>{' '}
                          {aiMatch.reason}
                        </p>
                      )}

                      <p className="text-xs text-[var(--text-muted)] pt-1">
                        {t.skillsLabel} {job.requiredSkills.join(' · ') || 'General trade proficiency'}
                        {job.benefits.length > 0 && ` · ${t.benefitsLabel} ${job.benefits.join(' · ')}`}
                      </p>
                    </div>

                    <div className="flex lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0 border-t lg:border-t-0 pt-4 lg:pt-0 border-[var(--border)]">
                      <div className="lg:text-right">
                        <p className="font-mono text-base font-bold text-[var(--text)] tabular-nums">
                          {wageLabel}
                        </p>
                        {dailyApproxLabel && (
                          <p className="text-xs font-medium text-[var(--blue-text)] tabular-nums">
                            {dailyApproxLabel}
                          </p>
                        )}
                        <p className="text-xs text-[var(--text-muted)] tabular-nums">
                          {job.openingsCount} {t.openingsLabel} · {job.experienceRequired}+ {t.yrsExp}
                        </p>
                      </div>

                      {alreadyApplied ? (
                        <button
                          type="button"
                          onClick={() => onChangeTab('applications')}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[var(--green-text)] bg-[var(--green-tint)] border border-[var(--border)] rounded-lg whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {t.appliedTrack}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCoverNote(
                              `Available for ${job.shiftType} shift in ${job.city}. ${activeResume.experienceYears} years experience in ${activeResume.primaryTrade}.`
                            );
                            setApplyingJob(job);
                          }}
                          className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap"
                        >
                          {t.applyWithResume}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: My Profile (Theme Settings + Digital Resume + AI Career Tools + Verification) */}
      {activeTab === 'profile' && (
        <div className="space-y-6">
          {profileAiMode ? (
            <AiStudioHub
              key={profileAiMode}
              role="candidate"
              userName={activeResume.fullName || userName}
              jobs={jobs}
              resumes={[activeResume]}
              applications={applications}
              initialSection="chat"
              initialPrompt={profileAiPrompt}
              autoSendInitialPrompt
              language={language}
              onBack={() => setProfileAiMode(null)}
              backLabel={t.backToProfile}
              headerTitle={profileAiMode === 'interview' ? t.practiceInterview : t.improveResume}
              headerSubtitle={
                profileAiMode === 'interview' ? t.practiceInterviewDesc : t.improveResumeDesc
              }
            />
          ) : (
            <>
              {/* Display & Theme Settings inside Profile */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--text)]">
                    {t.appearanceTitle}
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
                    {t.appearanceDesc}
                  </p>
                </div>
                <ThemeSwitcher language={language} showBilingualLabels />
              </div>

              {/* AI Career Tools inside My Profile */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-[var(--blue-text)]" />
                    {t.aiToolsTitle}
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">{t.aiToolsSubtitle}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <button
                    type="button"
                    onClick={() => setProfileAiMode('interview')}
                    className="min-h-[64px] px-5 py-4 rounded-xl bg-[var(--blue-fill)] hover:opacity-90 text-[var(--on-blue)] flex items-center gap-3.5 text-left shadow-sm transition-opacity"
                  >
                    <span className="w-11 h-11 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                      <Mic className="w-6 h-6" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-base font-bold leading-snug">
                        {t.practiceInterview}
                      </span>
                      <span className="block text-xs opacity-90 mt-0.5">
                        {t.practiceInterviewDesc}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setProfileAiMode('resume')}
                    className="min-h-[64px] px-5 py-4 rounded-xl bg-[var(--green-fill)] hover:opacity-90 text-[var(--on-green)] flex items-center gap-3.5 text-left shadow-sm transition-opacity"
                  >
                    <span className="w-11 h-11 rounded-lg bg-black/10 flex items-center justify-center shrink-0">
                      <FileText className="w-6 h-6" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-base font-bold leading-snug">
                        {t.improveResume}
                      </span>
                      <span className="block text-xs opacity-90 mt-0.5">
                        {t.improveResumeDesc}
                      </span>
                    </span>
                  </button>
                </div>
              </div>

              {!editingResume ? (
                <DigitalResumeCard
                  resume={activeResume}
                  reviews={reviews}
                  onPrint={() => window.print()}
                  actions={
                    <button
                      type="button"
                      onClick={startEditingResume}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {t.editResume}
                    </button>
                  }
                />
              ) : (
            <form
              onSubmit={handleSaveResumeEdit}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <h3 className="font-display text-lg font-bold text-[var(--text)]">
                  {t.updateResumeTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingResume(false)}
                  className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  {t.cancel}
                </button>
              </div>
              {editError && (
                <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)] rounded-lg text-sm text-[var(--danger)]">
                  {editError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.fullNameLabel}
                  </label>
                  <input
                    type="text"
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.collarCategoryLabel}
                  </label>
                  <select
                    value={editCollar}
                    onChange={(e) => {
                      const next = e.target.value as CollarType;
                      setEditCollar(next);
                      setEditTrade(
                        next === 'blue' ? BLUE_COLLAR_TRADES[0] : GREY_COLLAR_TRADES[0]
                      );
                    }}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    <option value="blue">{t.blueCollar}</option>
                    <option value="grey">{t.greyCollar}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.primaryTradeLabel}
                  </label>
                  <input
                    type="text"
                    value={editTrade}
                    onChange={(e) => setEditTrade(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.experienceYearsLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={editExp}
                    onChange={(e) => setEditExp(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  {t.headlineLabel}
                </label>
                <input
                  type="text"
                  value={editHeadline}
                  onChange={(e) => setEditHeadline(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">{t.cityLabel}</label>
                  <input
                    type="text"
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">{t.stateLabel}</label>
                  <input
                    type="text"
                    value={editState}
                    onChange={(e) => setEditState(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.expectedWageLabel}
                  </label>
                  <input
                    type="number"
                    value={editWage}
                    onChange={(e) => setEditWage(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">{t.periodLabel}</label>
                  <select
                    value={editWagePeriod}
                    onChange={(e) => setEditWagePeriod(e.target.value as WagePeriod)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    <option value="monthly">{t.monthlyOption}</option>
                    <option value="hourly">{t.hourlyOption}</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.shiftPrefLabel}
                  </label>
                  <select
                    value={editShift}
                    onChange={(e) => setEditShift(e.target.value as ShiftPreference)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    <option value="day">{t.dayShift}</option>
                    <option value="night">{t.nightShift}</option>
                    <option value="rotational">{t.rotationalShift}</option>
                    <option value="flexible">{t.flexibleShift}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.availabilityLabel}
                  </label>
                  <select
                    value={editAvail}
                    onChange={(e) => setEditAvail(e.target.value as AvailabilityWindow)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    <option value="immediate">{t.immediateOption}</option>
                    <option value="15_days">{t.days15Option}</option>
                    <option value="30_days">{t.days30Option}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.educationLabel}
                  </label>
                  <input
                    type="text"
                    value={editEducation}
                    onChange={(e) => setEditEducation(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.skillsCommaLabel}
                  </label>
                  <input
                    type="text"
                    value={editSkills}
                    onChange={(e) => setEditSkills(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.certificationsLabel}
                  </label>
                  <input
                    type="text"
                    value={editCerts}
                    onChange={(e) => setEditCerts(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                    {t.languagesSpokenLabel}
                  </label>
                  <input
                    type="text"
                    value={editLangs}
                    onChange={(e) => setEditLangs(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  {t.workSummaryLabel}
                </label>
                <textarea
                  rows={3}
                  value={editSummary}
                  onChange={(e) => setEditSummary(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingResume(false)}
                  className="px-4 py-2 text-sm border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] rounded-lg"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg"
                >
                  {savingEdit ? t.saving : t.saveResume}
                </button>
              </div>
            </form>
          )}

          {/* Verification Badge Request Card */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                      <BadgeCheck className="w-5 h-5 text-[var(--green-text)]" />
                      {t.verificationTitle}
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-1">{t.verificationDesc}</p>
                  </div>
                  <VerifiedTrustBadge state={activeResume.verifiedBadge} label={t.badgeActive} />
                </div>

                {verMessage && (
                  <div className="p-3 bg-[var(--blue-tint)] border border-[var(--border)] rounded-lg text-sm text-[var(--text)]">
                    {verMessage}
                  </div>
                )}

                <form
                  onSubmit={handleSubmitVerification}
                  className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                >
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                      {t.credentialType}
                    </label>
                    <select
                      value={verType}
                      onChange={(e) => setVerType(e.target.value as VerificationType)}
                      className="w-full px-3 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    >
                      <option value="trade_certificate">Trade Certificate / License</option>
                      <option value="id_kyc">Government ID KYC</option>
                      <option value="background_check">Prior Employer Reference</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                      {t.docRefLabel}
                    </label>
                    <input
                      type="text"
                      value={verDocRef}
                      onChange={(e) => setVerDocRef(e.target.value)}
                      placeholder="e.g. NCVT-2024-8821"
                      required
                      className="w-full px-3 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                      {t.issuingAuthority}
                    </label>
                    <input
                      type="text"
                      value={verAuthority}
                      onChange={(e) => setVerAuthority(e.target.value)}
                      placeholder="e.g. State Skill Council"
                      required
                      className="w-full px-3 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={verSubmitting}
                    className="px-4 py-2.5 min-h-[42px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg whitespace-nowrap"
                  >
                    {verSubmitting ? t.submitting : t.submitVerification}
                  </button>
                </form>

                {verifications.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border)] divide-y divide-[var(--border)]">
                    {verifications.map((req) => (
                      <div
                        key={req.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="text-[var(--text)]">
                          <span className="font-semibold capitalize">
                            {req.verificationType.replace('_', ' ')}
                          </span>{' '}
                          · <span className="font-mono">{req.documentReference}</span> ·{' '}
                          {req.issuingAuthority}
                          {req.adminRemark && (
                            <span className="text-[var(--text-muted)]"> — Note: {req.adminRemark}</span>
                          )}
                        </div>
                        <span
                          className={`font-semibold capitalize ${
                            req.status === 'approved'
                              ? 'text-[var(--green-text)]'
                              : req.status === 'rejected'
                                ? 'text-[var(--danger)]'
                                : 'text-[var(--amber)]'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab 2: My Applications */}
      {activeTab === 'applications' && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[var(--text)]">{t.myAppsTitle}</h3>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {applications.length} {t.totalAppsSuffix}
            </span>
          </div>

          {applications.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <ClipboardList className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
              <h4 className="font-display text-base font-semibold text-[var(--text)]">
                {t.noAppsYet}
              </h4>
              <p className="text-sm text-[var(--text-muted)]">
                {t.noAppsDesc}
              </p>
              <button
                type="button"
                onClick={() => onChangeTab('jobs')}
                className="mt-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg"
              >
                {t.browseOpenJobs}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {applications.map((app) => {
                const canReview =
                  (app.status === 'hired' || app.status === 'replaced') &&
                  !reviewedAppIds.has(app.id);
                const statusRecentlyChanged = changedAppIdSet.has(app.id);

                return (
                  <div
                    key={app.id}
                    className={`p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[var(--surface-2)] transition-colors ${
                      statusRecentlyChanged ? 'bg-[var(--blue-tint)]' : ''
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        {statusRecentlyChanged && (
                          <span
                            className="w-2.5 h-2.5 rounded-full bg-[var(--danger)] shrink-0"
                            title={t.statusChangedPrefix}
                          />
                        )}
                        <h4 className="font-display text-base font-bold text-[var(--text)]">
                          {app.jobTitle}
                        </h4>
                        <StatusIndicator status={app.status} />
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">
                        {t.employerLabel} <span className="font-semibold text-[var(--text)]">{app.companyName}</span> · {t.tradeLabel}{' '}
                        {app.candidateTrade}
                      </p>
                      {app.coverNote && (
                        <p className="text-xs text-[var(--text-muted)] line-clamp-1">
                          {t.noteLabel} {app.coverNote}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenMessage(app)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        {t.messageEmployer}
                      </button>

                      {canReview && (
                        <button
                          type="button"
                          onClick={() => setReviewingApp(app)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg whitespace-nowrap"
                        >
                          <Star className="w-3.5 h-3.5" />
                          {t.rateWorkplace}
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

      {/* Tab 3: Messages & Platform Notices */}
      {activeTab === 'messages' && (
        <div className="space-y-5">
          <CampaignInboxSection
            notifications={notifications}
            onNavigateTab={(tab) => {
              if (tab === 'verify' || tab === 'resume' || tab === 'profile') {
                onChangeTab('profile');
              } else if (tab === 'jobs' || tab === 'applications') {
                onChangeTab(tab);
              }
            }}
          />
          <MessagingPanel
            currentUserId={userId}
            currentUserName={activeResume.fullName}
            currentRole="candidate"
            selectedThreadId={selectedThreadId}
            onSelectThread={(threadId) => {
              setSelectedThreadId(threadId);
              onThreadViewed?.(threadId);
            }}
          />
        </div>
      )}

      {/* Apply to Job Modal */}
      {applyingJob && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <form
            onSubmit={handleApplyToJob}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl max-w-lg w-full p-6 space-y-4"
          >
            <div>
              <h3 className="font-display text-lg font-bold text-[var(--text)]">
                {t.applyToPrefix} {applyingJob.title}
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {applyingJob.companyName} · {applyingJob.city}, {applyingJob.state}
              </p>
            </div>
            <div className="p-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)]">
              {t.resumeSharedPrefix}{' '}
              <span className="font-mono font-semibold">{activeResume.resumeCode}</span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                {t.coverNoteOptional}
              </label>
              <textarea
                rows={3}
                value={coverNote}
                onChange={(e) => setCoverNote(e.target.value)}
                maxLength={FIELD_LIMITS.coverNoteMax}
                className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] focus:outline-none focus:border-[var(--blue-text)]"
              />
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setApplyingJob(null)}
                className="px-4 py-2 text-sm border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] rounded-lg"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={applyBusy}
                className="px-5 py-2 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg"
              >
                {applyBusy ? t.submittingApp : t.submitApplication}
              </button>
            </div>
          </form>
        </div>
      )}

      {reviewingApp && (
        <RatingReviewModal
          application={reviewingApp}
          reviewerId={userId}
          reviewerName={activeResume.fullName}
          reviewerRole="candidate"
          onClose={() => setReviewingApp(null)}
          onSubmitted={() => setReviewingApp(null)}
        />
      )}
    </div>
  );
}
