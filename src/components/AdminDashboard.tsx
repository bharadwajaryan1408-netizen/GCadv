import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Database,
  Download,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  isPendingVerification,
  isValidMonthlyWage,
  MAX_VALID_MONTHLY_WAGE,
  MIN_VALID_MONTHLY_WAGE,
  pluralize,
  toMonthlyEquivalent,
} from '../lib/biMetrics';
import {
  ADMIN_ROLE_LABELS,
  canManageAdmins,
  logAdminAudit,
} from '../lib/adminOps';
import {
  DEFAULT_MATCH_WEIGHTS,
  maskName,
  sanitizeMatchWeights,
} from '../lib/matchScore';
import {
  AdminRecord,
  AdminRole,
  AudienceSegment,
  AuditLogEntry,
  CampaignRecord,
  CollarType,
  CouponCode,
  CreditLedgerEntry,
  DigitalResume,
  EmployerEntitlement,
  EmployerProfile,
  HiringBrief,
  JobApplication,
  JobPost,
  KbArticle,
  MatchDebugRecord,
  MatchWeightsConfig,
  PaymentRecord,
  RefundRequest,
  ReplacementClaim,
  ReplacementStatus,
  SubscriptionPlan,
  SupportCallback,
  SupportChatMessage,
  SupportChatSession,
  SupportFeedbackRecord,
  SupportTicket,
  TicketMessage,
  TrustReview,
  UnifiedSupportTicket,
  UserAccount,
  UserPresence,
  VerificationRequest,
  WagePeriod,
} from '../types/hiring';
import {
  DigitalResumeCard,
  ReplacementGuaranteeTag,
  StatusIndicator,
  VerifiedTrustBadge,
} from './TrustBadges';
import { WorkspaceHub } from './WorkspaceHub';
import { WorkforceMapView } from './WorkforceMapView';
import { AiStudioHub } from './AiStudioHub';
import { AdminBiDashboard } from './AdminBiDashboard';
import { AdminSupportTab } from './AdminSupportTab';
import { AdminPaymentsTab } from './AdminPaymentsTab';
import { AdminCampaignsTab } from './AdminCampaignsTab';

export type AdminTab =
  | 'analytics'
  | 'database'
  | 'verifications'
  | 'replacements'
  | 'support'
  | 'payments'
  | 'campaigns'
  | 'oversight'
  | 'reviews'
  | 'map'
  | 'ai'
  | 'workspace';

type DatabaseEntityView =
  | 'active_users'
  | 'employees'
  | 'employers'
  | 'jobs'
  | 'applications'
  | 'users'
  | 'admins'
  | 'match_scoring';

interface AdminDashboardProps {
  activeTab: AdminTab;
  onChangeTab: (tab: AdminTab) => void;
  onPendingVerificationCountChange?: (count: number) => void;
  userId?: string;
  userEmail?: string | null;
  userName?: string;
  adminRole?: AdminRole;
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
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

export function AdminDashboard({
  activeTab,
  onChangeTab,
  onPendingVerificationCountChange,
  userId = '',
  userEmail = null,
  userName = 'Platform Admin',
  adminRole = 'super_admin',
}: AdminDashboardProps) {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [verifications, setVerifications] = useState<VerificationRequest[]>([]);
  const [replacements, setReplacements] = useState<ReplacementClaim[]>([]);
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [resumes, setResumes] = useState<DigitalResume[]>([]);
  const [employers, setEmployers] = useState<EmployerProfile[]>([]);
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [reviews, setReviews] = useState<TrustReview[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketMessages, setTicketMessages] = useState<TicketMessage[]>([]);
  const [unifiedTickets, setUnifiedTickets] = useState<UnifiedSupportTicket[]>([]);
  const [chatSessions, setChatSessions] = useState<SupportChatSession[]>([]);
  const [chatMessages, setChatMessages] = useState<SupportChatMessage[]>([]);
  const [callbacks, setCallbacks] = useState<SupportCallback[]>([]);
  const [supportFeedbacks, setSupportFeedbacks] = useState<SupportFeedbackRecord[]>([]);
  const [kbArticles, setKbArticles] = useState<KbArticle[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [coupons, setCoupons] = useState<CouponCode[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [entitlements, setEntitlements] = useState<EmployerEntitlement[]>([]);
  const [creditLedger, setCreditLedger] = useState<CreditLedgerEntry[]>([]);
  const [refundRequests, setRefundRequests] = useState<RefundRequest[]>([]);
  const [hiringBriefs, setHiringBriefs] = useState<HiringBrief[]>([]);
  const [segments, setSegments] = useState<AudienceSegment[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [presenceRecords, setPresenceRecords] = useState<UserPresence[]>([]);
  const [presenceRoleFilter, setPresenceRoleFilter] = useState<'all' | 'candidate' | 'employer' | 'admin'>('all');
  const [presenceWindowFilter, setPresenceWindowFilter] = useState<'live' | 'today' | 'all'>('live');
  const [presenceNowMs, setPresenceNowMs] = useState<number>(() => Date.now());

  // Operational drafts
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [replacementCandidateDrafts, setReplacementCandidateDrafts] = useState<
    Record<string, string>
  >({});
  const [replacementNoteDrafts, setReplacementNoteDrafts] = useState<Record<string, string>>({});
  const [seeding, setSeeding] = useState(false);
  const [seedSuccess, setSeedSuccess] = useState<string | null>(null);

  // Unified Data Hub state
  const [dbView, setDbView] = useState<DatabaseEntityView>('employees');
  const [dbSearch, setDbSearch] = useState('');
  const [dbCollarFilter, setDbCollarFilter] = useState<'all' | CollarType>('all');
  const [dbVerifiedFilter, setDbVerifiedFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [inspectingResume, setInspectingResume] = useState<DigitalResume | null>(null);
  const [inspectingEmployer, setInspectingEmployer] = useState<EmployerProfile | null>(null);

  // Inline Wage Fix state for Data Quality remediation
  const [editingWageTarget, setEditingWageTarget] = useState<{
    kind: 'worker' | 'job';
    id: string;
    amount: string;
    period: WagePeriod;
  } | null>(null);
  const [savingWage, setSavingWage] = useState(false);
  const [wageEditError, setWageEditError] = useState<string | null>(null);

  // Employee Deletion state
  const [pendingDeleteEmployee, setPendingDeleteEmployee] = useState<DigitalResume | null>(null);
  const [deletingEmployee, setDeletingEmployee] = useState(false);
  const [employeeActionFeedback, setEmployeeActionFeedback] = useState<string | null>(null);
  const [employeeActionError, setEmployeeActionError] = useState<string | null>(null);

  // Employer Deletion state
  const [pendingDeleteEmployer, setPendingDeleteEmployer] = useState<EmployerProfile | null>(null);
  const [deletingEmployer, setDeletingEmployer] = useState(false);

  // Admin Access Manager state
  const [adminUidInput, setAdminUidInput] = useState('');
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminRoleInput, setAdminRoleInput] = useState<AdminRole>('support_agent');
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminFeedback, setAdminFeedback] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);

  // Admin Match Scoring & Debug Inspector state
  const [matchWeightsDraft, setMatchWeightsDraft] = useState<
    Omit<MatchWeightsConfig, 'id' | 'updatedByUid' | 'updatedAt'>
  >({ ...DEFAULT_MATCH_WEIGHTS });
  const [savingMatchWeights, setSavingMatchWeights] = useState(false);
  const [matchWeightsNotice, setMatchWeightsNotice] = useState<string | null>(null);
  const [matchDebugRecords, setMatchDebugRecords] = useState<MatchDebugRecord[]>([]);

  useEffect(() => {
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(100)),
      (snap) => {
        setUsers(snap.docs.map((d) => d.data() as UserAccount));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'users')
    );

    const unsubVer = onSnapshot(
      query(collection(db, 'verifications'), limit(100)),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() }) as VerificationRequest
        );
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setVerifications(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'verifications')
    );

    const unsubRep = onSnapshot(
      query(collection(db, 'replacements'), limit(100)),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() }) as ReplacementClaim
        );
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setReplacements(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'replacements')
    );

    const unsubJobs = onSnapshot(
      query(collection(db, 'jobs'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobPost);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setJobs(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'jobs')
    );

    const unsubResumes = onSnapshot(
      query(collection(db, 'resumes'), limit(100)),
      (snap) => {
        setResumes(snap.docs.map((d) => d.data() as DigitalResume));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'resumes')
    );

    const unsubEmployers = onSnapshot(
      query(collection(db, 'employers'), limit(100)),
      (snap) => {
        setEmployers(snap.docs.map((d) => d.data() as EmployerProfile));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'employers')
    );

    const unsubApps = onSnapshot(
      query(collection(db, 'applications'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication);
        list.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
        setApplications(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'applications')
    );

    const unsubReviews = onSnapshot(
      query(collection(db, 'reviews'), limit(100)),
      (snap) => {
        setReviews(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as TrustReview));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'reviews')
    );

    const unsubAdmins = onSnapshot(
      query(collection(db, 'admins'), limit(50)),
      (snap) => {
        setAdmins(snap.docs.map((d) => ({ uid: d.id, ...d.data() }) as AdminRecord));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'admins')
    );

    const unsubTickets = onSnapshot(
      query(collection(db, 'tickets'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SupportTicket);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setTickets(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'tickets')
    );

    const unsubTicketMsgs = onSnapshot(
      query(collection(db, 'ticketMessages'), limit(100)),
      (snap) => {
        setTicketMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as TicketMessage));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'ticketMessages')
    );

    const unsubPlans = onSnapshot(
      query(collection(db, 'plans'), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SubscriptionPlan);
        list.sort((a, b) => a.priceInr - b.priceInr);
        setPlans(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'plans')
    );

    const unsubCoupons = onSnapshot(
      query(collection(db, 'coupons'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CouponCode);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setCoupons(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'coupons')
    );

    const unsubPayments = onSnapshot(
      query(collection(db, 'payments'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PaymentRecord);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setPayments(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'payments')
    );

    const unsubSegments = onSnapshot(
      query(collection(db, 'segments'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AudienceSegment);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setSegments(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'segments')
    );

    const unsubCampaigns = onSnapshot(
      query(collection(db, 'campaigns'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CampaignRecord);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setCampaigns(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'campaigns')
    );

    const unsubAudit = onSnapshot(
      query(collection(db, 'auditLog'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AuditLogEntry);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setAuditLogs(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'auditLog')
    );

    const unsubEntitlements = onSnapshot(
      query(collection(db, 'entitlements'), limit(100)),
      (snap) => {
        setEntitlements(snap.docs.map((d) => d.data() as EmployerEntitlement));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'entitlements')
    );

    const unsubLedger = onSnapshot(
      query(collection(db, 'creditLedger'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CreditLedgerEntry);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setCreditLedger(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'creditLedger')
    );

    const unsubRefunds = onSnapshot(
      query(collection(db, 'refunds'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as RefundRequest);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setRefundRequests(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'refunds')
    );

    const unsubBriefs = onSnapshot(
      query(collection(db, 'hiringBriefs'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as HiringBrief);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setHiringBriefs(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'hiringBriefs')
    );

    const unsubPresence = onSnapshot(
      query(collection(db, 'presence'), orderBy('lastActiveAt', 'desc'), limit(100)),
      (snap) => {
        setPresenceRecords(snap.docs.map((d) => ({ uid: d.id, ...d.data() }) as UserPresence));
        setPresenceNowMs(Date.now());
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'presence')
    );

    const unsubUnifiedTickets = onSnapshot(
      query(collection(db, 'supportTickets'), limit(150)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as UnifiedSupportTicket);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setUnifiedTickets(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'supportTickets')
    );

    const unsubChatSessions = onSnapshot(
      query(collection(db, 'chatSessions'), limit(150)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SupportChatSession);
        list.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
        setChatSessions(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'chatSessions')
    );

    const unsubChatMessages = onSnapshot(
      query(collection(db, 'chatMessages'), limit(300)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SupportChatMessage);
        list.sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
        setChatMessages(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'chatMessages')
    );

    const unsubCallbacks = onSnapshot(
      query(collection(db, 'callbacks'), limit(150)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SupportCallback);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setCallbacks(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'callbacks')
    );

    const unsubSupportFeedback = onSnapshot(
      query(collection(db, 'feedback'), limit(150)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SupportFeedbackRecord);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setSupportFeedbacks(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'feedback')
    );

    const unsubKbArticles = onSnapshot(
      query(collection(db, 'kbArticles'), limit(100)),
      (snap) => {
        setKbArticles(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as KbArticle));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'kbArticles')
    );

    const unsubMatchSettings = onSnapshot(
      doc(db, 'matchSettings', 'default'),
      (snap) => {
        if (snap.exists()) {
          setMatchWeightsDraft(sanitizeMatchWeights(snap.data() as Partial<MatchWeightsConfig>));
        }
      },
      () => {
        // Fallback silently to defaults if not initialized yet
      }
    );

    const unsubMatchDebug = onSnapshot(
      query(collection(db, 'matchDebug'), limit(80)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as MatchDebugRecord);
        list.sort(
          (a, b) =>
            (b.updatedAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0) -
            (a.updatedAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0)
        );
        setMatchDebugRecords(list);
      },
      () => {
        setMatchDebugRecords([]);
      }
    );

    return () => {
      unsubUsers();
      unsubVer();
      unsubRep();
      unsubJobs();
      unsubResumes();
      unsubEmployers();
      unsubApps();
      unsubReviews();
      unsubAdmins();
      unsubTickets();
      unsubTicketMsgs();
      unsubPlans();
      unsubCoupons();
      unsubPayments();
      unsubSegments();
      unsubCampaigns();
      unsubAudit();
      unsubEntitlements();
      unsubLedger();
      unsubRefunds();
      unsubBriefs();
      unsubPresence();
      unsubUnifiedTickets();
      unsubChatSessions();
      unsubChatMessages();
      unsubCallbacks();
      unsubSupportFeedback();
      unsubKbArticles();
      unsubMatchSettings();
      unsubMatchDebug();
    };
  }, []);

  // Lightweight local UI clock refresh every 30s so relative "Xm ago" labels stay fresh (zero Firestore reads)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setPresenceNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // =========================================================================
  // Business Intelligence Computations
  // =========================================================================
  const biMetrics = useMemo(() => {
    const totalEmployees = resumes.length;
    const verifiedEmployees = resumes.filter((r) => r.verifiedBadge === 'verified').length;
    const blueEmployees = resumes.filter((r) => r.collarType === 'blue').length;
    const greyEmployees = resumes.filter((r) => r.collarType === 'grey').length;
    const employeeVerifyPct =
      totalEmployees > 0 ? Math.round((verifiedEmployees / totalEmployees) * 100) : null;

    const totalEmployers = employers.length;
    const verifiedEmployers = employers.filter((e) => e.verifiedEmployer).length;
    const guaranteeEnrolledCount = employers.filter((e) => e.replacementGuaranteeEnrolled).length;
    const employerVerifyPct = totalEmployers
      ? Math.round((verifiedEmployers / totalEmployers) * 100)
      : 0;

    const openJobs = jobs.filter((j) => j.status === 'open');
    const totalOpenSeats = openJobs.reduce((sum, j) => sum + (j.openingsCount || 1), 0);

    const totalApps = applications.length;
    const stageCounts = {
      applied: applications.filter((a) => a.status === 'applied').length,
      shortlisted: applications.filter((a) => a.status === 'shortlisted').length,
      interview: applications.filter((a) => a.status === 'interview').length,
      hired: applications.filter((a) => a.status === 'hired').length,
      replacedFlow: applications.filter(
        (a) => a.status === 'replacement_requested' || a.status === 'replaced'
      ).length,
      rejected: applications.filter((a) => a.status === 'rejected').length,
    };
    const totalSuccessfulHires = stageCounts.hired + stageCounts.replacedFlow;
    const hireConversionPct = totalApps ? Math.round((totalSuccessfulHires / totalApps) * 100) : 0;

    const avgRating = reviews.length
      ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
      : 0;

    const fulfilledReplacements = replacements.filter((r) => r.status === 'fulfilled').length;
    const replacementSlaPct = replacements.length
      ? Math.round((fulfilledReplacements / replacements.length) * 100)
      : 100;

    // Trade Supply vs Demand
    const tradeMap: Record<string, { demandSeats: number; supplyWorkers: number; collar: string }> =
      {};
    openJobs.forEach((j) => {
      if (!tradeMap[j.tradeCategory]) {
        tradeMap[j.tradeCategory] = {
          demandSeats: 0,
          supplyWorkers: 0,
          collar: j.collarType === 'blue' ? 'Blue' : 'Grey',
        };
      }
      tradeMap[j.tradeCategory].demandSeats += j.openingsCount || 1;
    });
    resumes.forEach((r) => {
      if (!tradeMap[r.primaryTrade]) {
        tradeMap[r.primaryTrade] = {
          demandSeats: 0,
          supplyWorkers: 0,
          collar: r.collarType === 'blue' ? 'Blue' : 'Grey',
        };
      }
      tradeMap[r.primaryTrade].supplyWorkers += 1;
    });
    const tradeBreakdown = Object.entries(tradeMap)
      .map(([trade, stats]) => ({
        trade,
        ...stats,
        totalActivity: stats.demandSeats + stats.supplyWorkers,
      }))
      .sort((a, b) => b.totalActivity - a.totalActivity)
      .slice(0, 6);

    // City Footprint
    const cityMap: Record<
      string,
      { employers: number; openSeats: number; workers: number }
    > = {};
    employers.forEach((e) => {
      const key = e.city.trim();
      if (!key) return;
      cityMap[key] = cityMap[key] || { employers: 0, openSeats: 0, workers: 0 };
      cityMap[key].employers += 1;
    });
    openJobs.forEach((j) => {
      const key = j.city.trim();
      if (!key) return;
      cityMap[key] = cityMap[key] || { employers: 0, openSeats: 0, workers: 0 };
      cityMap[key].openSeats += j.openingsCount || 1;
    });
    resumes.forEach((r) => {
      const key = r.city.trim();
      if (!key) return;
      cityMap[key] = cityMap[key] || { employers: 0, openSeats: 0, workers: 0 };
      cityMap[key].workers += 1;
    });
    const topCities = Object.entries(cityMap)
      .map(([city, counts]) => ({
        city,
        ...counts,
        score: counts.employers + counts.openSeats + counts.workers,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    // Wage Benchmarks (Monthly normalized + Daily 8h equivalent for hourly roles)
    const avgMonthlyFor = (arr: number[]) =>
      arr.length ? Math.round(arr.reduce((s, n) => s + n, 0) / arr.length) : 0;

    const blueOfferedMonthly = avgMonthlyFor(
      jobs
        .filter((j) => j.collarType === 'blue' && j.wagePeriod === 'monthly')
        .map((j) => j.wageAmount)
    );
    const blueExpectedMonthly = avgMonthlyFor(
      resumes
        .filter((r) => r.collarType === 'blue' && r.wagePeriod === 'monthly')
        .map((r) => r.expectedWage)
    );
    const greyOfferedMonthly = avgMonthlyFor(
      jobs
        .filter((j) => j.collarType === 'grey' && j.wagePeriod === 'monthly')
        .map((j) => j.wageAmount)
    );
    const greyExpectedMonthly = avgMonthlyFor(
      resumes
        .filter((r) => r.collarType === 'grey' && r.wagePeriod === 'monthly')
        .map((r) => r.expectedWage)
    );
    const avgDailyOffered = avgMonthlyFor(
      jobs.filter((j) => j.wagePeriod === 'hourly').map((j) => j.wageAmount * 8)
    );
    const avgDailyExpected = avgMonthlyFor(
      resumes.filter((r) => r.wagePeriod === 'hourly').map((r) => r.expectedWage * 8)
    );

    return {
      totalEmployees,
      verifiedEmployees,
      blueEmployees,
      greyEmployees,
      employeeVerifyPct,
      totalEmployers,
      verifiedEmployers,
      guaranteeEnrolledCount,
      employerVerifyPct,
      openJobsCount: openJobs.length,
      totalOpenSeats,
      totalApps,
      stageCounts,
      totalSuccessfulHires,
      hireConversionPct,
      avgRating,
      fulfilledReplacements,
      replacementSlaPct,
      tradeBreakdown,
      topCities,
      blueOfferedMonthly,
      blueExpectedMonthly,
      greyOfferedMonthly,
      greyExpectedMonthly,
      avgDailyOffered,
      avgDailyExpected,
    };
  }, [resumes, employers, jobs, applications, reviews, replacements]);

  // =========================================================================
  // Unified Database Hub Filtered Views
  // =========================================================================
  const filteredDbEmployees = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return resumes.filter((r) => {
      if (dbCollarFilter !== 'all' && r.collarType !== dbCollarFilter) return false;
      if (dbVerifiedFilter === 'verified' && r.verifiedBadge !== 'verified') return false;
      if (dbVerifiedFilter === 'unverified' && r.verifiedBadge === 'verified') return false;
      if (!q) return true;
      return (
        (r.fullName || r.maskedName || '').toLowerCase().includes(q) ||
        r.resumeCode.toLowerCase().includes(q) ||
        r.primaryTrade.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q) ||
        r.candidateId.toLowerCase().includes(q)
      );
    });
  }, [resumes, dbSearch, dbCollarFilter, dbVerifiedFilter]);

  const filteredDbEmployers = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return employers.filter((e) => {
      if (dbVerifiedFilter === 'verified' && !e.verifiedEmployer) return false;
      if (dbVerifiedFilter === 'unverified' && e.verifiedEmployer) return false;
      if (!q) return true;
      return (
        e.companyName.toLowerCase().includes(q) ||
        e.industry.toLowerCase().includes(q) ||
        e.city.toLowerCase().includes(q) ||
        e.employerId.toLowerCase().includes(q)
      );
    });
  }, [employers, dbSearch, dbVerifiedFilter]);

  const filteredDbJobs = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return jobs.filter((j) => {
      if (dbCollarFilter !== 'all' && j.collarType !== dbCollarFilter) return false;
      if (dbVerifiedFilter === 'verified' && !j.employerVerified) return false;
      if (dbVerifiedFilter === 'unverified' && j.employerVerified) return false;
      if (!q) return true;
      return (
        j.title.toLowerCase().includes(q) ||
        j.companyName.toLowerCase().includes(q) ||
        j.tradeCategory.toLowerCase().includes(q) ||
        j.city.toLowerCase().includes(q)
      );
    });
  }, [jobs, dbSearch, dbCollarFilter, dbVerifiedFilter]);

  const filteredDbApps = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return applications.filter((a) => {
      if (dbVerifiedFilter === 'verified' && !a.candidateVerified) return false;
      if (dbVerifiedFilter === 'unverified' && a.candidateVerified) return false;
      if (!q) return true;
      return (
        a.candidateName.toLowerCase().includes(q) ||
        a.companyName.toLowerCase().includes(q) ||
        a.jobTitle.toLowerCase().includes(q) ||
        a.candidateTrade.toLowerCase().includes(q)
      );
    });
  }, [applications, dbSearch, dbVerifiedFilter]);

  const filteredDbUsers = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [users, dbSearch]);

  const LIVE_WINDOW_MS = 10 * 60 * 1000;
  const TODAY_WINDOW_MS = 24 * 60 * 60 * 1000;

  const presenceMetrics = useMemo(() => {
    let liveOnlineCount = 0;
    let liveEmployeesCount = 0;
    let liveEmployersCount = 0;
    let liveAdminsCount = 0;
    let activeTodayCount = 0;
    const byUid = new Map<string, UserPresence>();

    presenceRecords.forEach((p) => {
      byUid.set(p.uid, p);
      const lastMs =
        p.lastActiveAt?.toMillis?.() ??
        p.updatedAt?.toMillis?.() ??
        (p.status === 'online' ? presenceNowMs : 0);
      const ageMs = Math.max(0, presenceNowMs - lastMs);
      const isLive = p.status === 'online' && lastMs > 0 && ageMs <= LIVE_WINDOW_MS;
      const isToday = lastMs > 0 && ageMs <= TODAY_WINDOW_MS;
      if (isToday) activeTodayCount += 1;
      if (isLive) {
        liveOnlineCount += 1;
        if (p.activeWorkspace === 'candidate') liveEmployeesCount += 1;
        else if (p.activeWorkspace === 'employer') liveEmployersCount += 1;
        else liveAdminsCount += 1;
      }
    });

    return {
      liveOnlineCount,
      liveEmployeesCount,
      liveEmployersCount,
      liveAdminsCount,
      activeTodayCount,
      byUid,
    };
  }, [presenceRecords, presenceNowMs]);

  const filteredPresenceRows = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return presenceRecords.filter((p) => {
      const lastMs =
        p.lastActiveAt?.toMillis?.() ??
        p.updatedAt?.toMillis?.() ??
        (p.status === 'online' ? presenceNowMs : 0);
      const ageMs = Math.max(0, presenceNowMs - lastMs);
      const isLive = p.status === 'online' && lastMs > 0 && ageMs <= LIVE_WINDOW_MS;
      const isToday = lastMs > 0 && ageMs <= TODAY_WINDOW_MS;

      if (presenceWindowFilter === 'live' && !isLive) return false;
      if (presenceWindowFilter === 'today' && !isToday) return false;
      if (presenceRoleFilter !== 'all' && p.activeWorkspace !== presenceRoleFilter) return false;
      if (!q) return true;
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.uid.toLowerCase().includes(q) ||
        p.role.toLowerCase().includes(q) ||
        p.activeWorkspace.toLowerCase().includes(q) ||
        p.currentSection.toLowerCase().includes(q)
      );
    });
  }, [presenceRecords, presenceNowMs, presenceWindowFilter, presenceRoleFilter, dbSearch]);

  const formatRelativePresence = (tsMs: number) => {
    if (!tsMs) return 'No timestamp';
    const diffSec = Math.max(0, Math.floor((presenceNowMs - tsMs) / 1000));
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    return `${diffDay}d ago`;
  };

  const handleExportCurrentDataset = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (dbView === 'active_users') {
      downloadCsvFile(
        `goconnect-active-users-${dateStamp}.csv`,
        ['User UID', 'Display Name', 'Registered Role', 'Active Workspace', 'Current Section', 'Status', 'Last Active ISO'],
        filteredPresenceRows.map((p) => {
          const ms = p.lastActiveAt?.toMillis?.() ?? 0;
          return [
            p.uid,
            p.displayName,
            p.role,
            p.activeWorkspace,
            p.currentSection,
            p.status,
            ms ? new Date(ms).toISOString() : '',
          ];
        })
      );
    } else if (dbView === 'employees') {
      downloadCsvFile(
        `goconnect-employees-${dateStamp}.csv`,
        [
          'Candidate ID',
          'Resume Code',
          'Full Name',
          'Collar',
          'Primary Trade',
          'Experience (Yrs)',
          'City',
          'State',
          'Expected Wage',
          'Wage Period',
          'Shift',
          'Availability',
          'Verified Badge',
          'Rating Avg',
        ],
        filteredDbEmployees.map((r) => [
          r.candidateId,
          r.resumeCode,
          r.fullName || r.maskedName || r.resumeCode,
          r.collarType,
          r.primaryTrade,
          r.experienceYears,
          r.city,
          r.state,
          r.expectedWage,
          r.wagePeriod,
          r.shiftPreference,
          r.availability,
          r.verifiedBadge,
          r.ratingAvg,
        ])
      );
    } else if (dbView === 'match_scoring') {
      downloadCsvFile(
        `goconnect-match-debug-${dateStamp}.csv`,
        ['Application ID', 'Job ID', 'Candidate ID', 'Match Score', 'Factors Used', 'Breakdown Summary'],
        matchDebugRecords.map((m) => [
          m.applicationId,
          m.jobId,
          m.candidateId,
          m.matchScore ?? 'New profile',
          m.factorsUsed,
          m.breakdownSummary,
        ])
      );
    } else if (dbView === 'employers') {
      downloadCsvFile(
        `goconnect-employers-${dateStamp}.csv`,
        [
          'Employer ID',
          'Company Name',
          'Industry',
          'City',
          'State',
          'Company Size',
          'Verified Employer',
          '30-Day Replacement Enrolled',
          'Rating Avg',
          'Reviews Count',
        ],
        filteredDbEmployers.map((e) => [
          e.employerId,
          e.companyName,
          e.industry,
          e.city,
          e.state,
          e.companySize,
          e.verifiedEmployer ? 'Yes' : 'No',
          e.replacementGuaranteeEnrolled ? 'Yes' : 'No',
          e.ratingAvg,
          e.reviewCount,
        ])
      );
    } else if (dbView === 'jobs') {
      downloadCsvFile(
        `goconnect-jobs-${dateStamp}.csv`,
        [
          'Job ID',
          'Title',
          'Company',
          'Collar',
          'Trade Category',
          'City',
          'State',
          'Wage Amount',
          'Wage Period',
          'Shift',
          'Openings',
          'Status',
          'Replacement Covered',
        ],
        filteredDbJobs.map((j) => [
          j.id,
          j.title,
          j.companyName,
          j.collarType,
          j.tradeCategory,
          j.city,
          j.state,
          j.wageAmount,
          j.wagePeriod,
          j.shiftType,
          j.openingsCount,
          j.status,
          j.replacementCovered ? 'Yes' : 'No',
        ])
      );
    } else if (dbView === 'applications') {
      downloadCsvFile(
        `goconnect-applications-${dateStamp}.csv`,
        [
          'Application ID',
          'Candidate Name',
          'Candidate Trade',
          'Candidate Verified',
          'Company Name',
          'Job Title',
          'Status',
        ],
        filteredDbApps.map((a) => [
          a.id,
          a.candidateName,
          a.candidateTrade,
          a.candidateVerified ? 'Yes' : 'No',
          a.companyName,
          a.jobTitle,
          a.status,
        ])
      );
    } else if (dbView === 'users') {
      downloadCsvFile(
        `goconnect-users-${dateStamp}.csv`,
        ['User UID', 'Display Name', 'Registered Role'],
        filteredDbUsers.map((u) => [u.uid, u.displayName, u.role])
      );
    } else {
      downloadCsvFile(
        `goconnect-admins-${dateStamp}.csv`,
        ['Admin UID', 'Admin Email'],
        [
          ['PRIMARY_BOOTSTRAPPED', BOOTSTRAPPED_ADMIN_EMAIL],
          ...admins.map((a) => [a.uid, a.email]),
        ]
      );
    }
  };

  const handleSelectUserForAdmin = async (targetUid: string) => {
    setAdminUidInput(targetUid);
    setAdminError(null);
    setAdminFeedback(null);
    if (!targetUid) {
      setAdminEmailInput('');
      return;
    }
    try {
      const privSnap = await getDoc(doc(db, 'users', targetUid, 'private', 'info'));
      if (privSnap.exists()) {
        const data = privSnap.data() as { email?: string };
        setAdminEmailInput(data.email || '');
      } else {
        setAdminEmailInput('');
      }
    } catch {
      setAdminEmailInput('');
    }
  };

  const handleGrantAdminAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAdmins(adminRole)) {
      setAdminError('Only Super Admins can grant or modify administrator roles.');
      return;
    }
    const cleanUid = adminUidInput.trim();
    const cleanEmail = adminEmailInput.trim().toLowerCase();

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanUid)) {
      setAdminError('Enter a valid Firebase User UID (letters, numbers, "_" or "-").');
      return;
    }
    if (cleanEmail.length < 3 || cleanEmail.length > 160 || !cleanEmail.includes('@')) {
      setAdminError('Enter a valid Google email address for the new administrator.');
      return;
    }

    setAdminBusy(true);
    setAdminError(null);
    setAdminFeedback(null);
    try {
      await setDoc(doc(db, 'admins', cleanUid), {
        uid: cleanUid,
        email: cleanEmail,
        adminRole: adminRoleInput,
        createdAt: serverTimestamp(),
      });
      await logAdminAudit(
        {
          actorUid: userId,
          actorEmail: userEmail || BOOTSTRAPPED_ADMIN_EMAIL,
          actorName: userName,
          actorRole: adminRole,
        },
        {
          module: 'admins',
          action: 'admin_granted',
          targetCollection: 'admins',
          targetId: cleanUid,
          summary: `Granted ${ADMIN_ROLE_LABELS[adminRoleInput]} access to ${cleanEmail}`,
        }
      );
      setAdminUidInput('');
      setAdminEmailInput('');
      setAdminFeedback(
        `${ADMIN_ROLE_LABELS[adminRoleInput]} access granted to ${cleanEmail} (${cleanUid}).`
      );
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `admins/${cleanUid}`);
    } finally {
      setAdminBusy(false);
    }
  };

  const handleUpdateAdminRole = async (record: AdminRecord, nextRole: AdminRole) => {
    if (!canManageAdmins(adminRole)) {
      setAdminError('Only Super Admins can update administrator roles.');
      return;
    }
    setAdminBusy(true);
    setAdminError(null);
    setAdminFeedback(null);
    try {
      await updateDoc(doc(db, 'admins', record.uid), {
        adminRole: nextRole,
      });
      await logAdminAudit(
        {
          actorUid: userId,
          actorEmail: userEmail || BOOTSTRAPPED_ADMIN_EMAIL,
          actorName: userName,
          actorRole: adminRole,
        },
        {
          module: 'admins',
          action: 'admin_role_updated',
          targetCollection: 'admins',
          targetId: record.uid,
          summary: `Changed ${record.email} admin role to ${ADMIN_ROLE_LABELS[nextRole]}`,
        }
      );
      setAdminFeedback(`Updated ${record.email} to ${ADMIN_ROLE_LABELS[nextRole]}.`);
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `admins/${record.uid}`);
    } finally {
      setAdminBusy(false);
    }
  };

  const handleRevokeAdminAccess = async (record: AdminRecord) => {
    if (!canManageAdmins(adminRole)) {
      setAdminError('Only Super Admins can revoke administrator access.');
      return;
    }
    if (record.uid === userId || record.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
      setAdminError('You cannot revoke the primary administrator or your own active session.');
      return;
    }
    setAdminBusy(true);
    setAdminError(null);
    setAdminFeedback(null);
    try {
      await deleteDoc(doc(db, 'admins', record.uid));
      await logAdminAudit(
        {
          actorUid: userId,
          actorEmail: userEmail || BOOTSTRAPPED_ADMIN_EMAIL,
          actorName: userName,
          actorRole: adminRole,
        },
        {
          module: 'admins',
          action: 'admin_revoked',
          targetCollection: 'admins',
          targetId: record.uid,
          summary: `Revoked admin privileges for ${record.email}`,
        }
      );
      setAdminFeedback(`Removed admin privileges for ${record.email}.`);
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.DELETE, `admins/${record.uid}`);
    } finally {
      setAdminBusy(false);
    }
  };

  // =========================================================================
  // Admin Mutations
  // =========================================================================
  const handleToggleEmployeeVerify = async (res: DigitalResume) => {
    const nextState = res.verifiedBadge === 'verified' ? 'unverified' : 'verified';
    try {
      await updateDoc(doc(db, 'resumes', res.candidateId), {
        verifiedBadge: nextState,
        verificationNote:
          nextState === 'verified'
            ? 'Verified from Admin Database Hub'
            : 'Verification revoked by Admin',
        updatedAt: serverTimestamp(),
      });
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `resumes/${res.candidateId}`);
    }
  };

  const handleToggleEmployerVerify = async (emp: EmployerProfile) => {
    try {
      await updateDoc(doc(db, 'employers', emp.employerId), {
        verifiedEmployer: !emp.verifiedEmployer,
        updatedAt: serverTimestamp(),
      });
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `employers/${emp.employerId}`);
    }
  };

  const handleVerificationDecision = async (
    req: VerificationRequest,
    decision: 'approved' | 'rejected'
  ) => {
    const remark =
      remarkDrafts[req.id]?.trim() ||
      (decision === 'approved' ? 'Verified against registry reference' : 'Document mismatch');

    try {
      await updateDoc(doc(db, 'verifications', req.id), {
        status: decision,
        adminRemark: remark.slice(0, 300),
        updatedAt: serverTimestamp(),
      });

      if (req.userRole === 'candidate') {
        const resumeExists = resumes.some((r) => r.candidateId === req.userId);
        if (resumeExists) {
          await updateDoc(doc(db, 'resumes', req.userId), {
            verifiedBadge: decision === 'approved' ? 'verified' : 'unverified',
            verificationNote: remark.slice(0, 240),
            updatedAt: serverTimestamp(),
          });
        }
      } else if (req.userRole === 'employer') {
        const empExists = employers.some((e) => e.employerId === req.userId);
        if (empExists) {
          await updateDoc(doc(db, 'employers', req.userId), {
            verifiedEmployer: decision === 'approved',
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `verifications/${req.id}`);
    }
  };

  const handleReplacementDecision = async (
    claim: ReplacementClaim,
    nextStatus: ReplacementStatus
  ) => {
    const replacementName =
      replacementCandidateDrafts[claim.id]?.trim() || claim.replacementCandidateName || '';
    const adminNotes =
      replacementNoteDrafts[claim.id]?.trim() ||
      claim.adminNotes ||
      `Updated to ${nextStatus} by Administrator`;

    try {
      await updateDoc(doc(db, 'replacements', claim.id), {
        status: nextStatus,
        replacementCandidateName: replacementName.slice(0, 100),
        adminNotes: adminNotes.slice(0, 400),
        updatedAt: serverTimestamp(),
      });

      if (nextStatus === 'fulfilled') {
        await updateDoc(doc(db, 'applications', claim.applicationId), {
          status: 'replaced',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `replacements/${claim.id}`);
    }
  };

  const handleToggleJob = async (job: JobPost, nextStatus: 'open' | 'paused' | 'closed') => {
    try {
      await updateDoc(doc(db, 'jobs', job.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.UPDATE, `jobs/${job.id}`);
    }
  };

  const handleSaveWageEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWageTarget || savingWage) return;
    const parsedAmount = Math.round(Number(editingWageTarget.amount));
    const monthlyEq = toMonthlyEquivalent(parsedAmount, editingWageTarget.period);
    if (!isValidMonthlyWage(monthlyEq)) {
      setWageEditError(
        `Monthly equivalent (₹${monthlyEq.toLocaleString('en-IN')}/mo) must be between ₹${MIN_VALID_MONTHLY_WAGE.toLocaleString('en-IN')} and ₹${MAX_VALID_MONTHLY_WAGE.toLocaleString('en-IN')}/mo.`
      );
      return;
    }

    setSavingWage(true);
    setWageEditError(null);
    try {
      if (editingWageTarget.kind === 'worker') {
        await updateDoc(doc(db, 'resumes', editingWageTarget.id), {
          expectedWage: parsedAmount,
          wagePeriod: editingWageTarget.period,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(doc(db, 'jobs', editingWageTarget.id), {
          wageAmount: parsedAmount,
          wagePeriod: editingWageTarget.period,
          updatedAt: serverTimestamp(),
        });
      }
      setEditingWageTarget(null);
    } catch (errCause) {
      handleFirestoreError(
        errCause,
        OperationType.UPDATE,
        `${editingWageTarget.kind === 'worker' ? 'resumes' : 'jobs'}/${editingWageTarget.id}`
      );
    } finally {
      setSavingWage(false);
    }
  };

  const handleConfirmDeleteEmployee = async () => {
    const target = pendingDeleteEmployee;
    if (!target || deletingEmployee) return;

    const candidateId = target.candidateId;
    setDeletingEmployee(true);
    setEmployeeActionFeedback(null);
    setEmployeeActionError(null);

    try {
      // 1. Delete the employee's Digital Resume document
      await deleteDoc(doc(db, 'resumes', candidateId));

      // Remove the row from the list right away
      setResumes((prev) => prev.filter((item) => item.candidateId !== candidateId));
      if (inspectingResume?.candidateId === candidateId) {
        setInspectingResume(null);
      }
      if (editingWageTarget?.kind === 'worker' && editingWageTarget.id === candidateId) {
        setEditingWageTarget(null);
        setWageEditError(null);
      }

      // 2. Delete related user account (and isolated private PII) if it exists
      let deletedUserAccount = false;
      const privSnap = await getDocs(
        query(collection(db, 'users', candidateId, 'private'), limit(20))
      );
      for (const privDoc of privSnap.docs) {
        await deleteDoc(privDoc.ref);
      }

      const userRef = doc(db, 'users', candidateId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists() || users.some((u) => u.uid === candidateId)) {
        await deleteDoc(userRef);
        deletedUserAccount = true;
      }

      // 3. Delete any related applications for this person
      const appsSnap = await getDocs(
        query(collection(db, 'applications'), where('candidateId', '==', candidateId), limit(100))
      );
      const appIds = new Set<string>(appsSnap.docs.map((d) => d.id));
      applications.forEach((a) => {
        if (a.candidateId === candidateId) {
          appIds.add(a.id);
        }
      });
      for (const appId of appIds) {
        await deleteDoc(doc(db, 'applications', appId));
      }

      // 4. Clean up any candidate verification requests so KPI counts stay accurate
      const verSnap = await getDocs(
        query(collection(db, 'verifications'), where('userId', '==', candidateId), limit(50))
      );
      const verIds = new Set<string>(verSnap.docs.map((d) => d.id));
      verifications.forEach((v) => {
        if (v.userId === candidateId && v.userRole === 'candidate') {
          verIds.add(v.id);
        }
      });
      for (const verId of verIds) {
        await deleteDoc(doc(db, 'verifications', verId));
      }

      // Update local state right away for related collections
      setUsers((prev) => prev.filter((u) => u.uid !== candidateId));
      setApplications((prev) => prev.filter((a) => a.candidateId !== candidateId));
      setVerifications((prev) =>
        prev.filter((v) => !(v.userId === candidateId && v.userRole === 'candidate'))
      );

      const relatedParts: string[] = [];
      if (deletedUserAccount) relatedParts.push('user account');
      if (appIds.size > 0) relatedParts.push(pluralize(appIds.size, 'application'));
      if (verIds.size > 0) relatedParts.push(pluralize(verIds.size, 'verification request'));

      setPendingDeleteEmployee(null);
      const targetDisplayName = target.fullName || target.maskedName || target.resumeCode;
      setEmployeeActionFeedback(
        relatedParts.length > 0
          ? `Deleted ${targetDisplayName} (${target.resumeCode}) along with ${relatedParts.join(', ')}.`
          : `Deleted ${targetDisplayName} (${target.resumeCode}).`
      );
    } catch (errCause) {
      let readableError = 'Unable to delete employee record. Please verify administrator permissions.';
      try {
        handleFirestoreError(errCause, OperationType.DELETE, `resumes/${candidateId}`);
      } catch {
        if (errCause instanceof Error && errCause.message) {
          readableError = errCause.message;
        }
      }
      setPendingDeleteEmployee(null);
      const targetDisplayName = target.fullName || target.maskedName || target.resumeCode;
      setEmployeeActionError(`Failed to delete ${targetDisplayName} (${target.resumeCode}): ${readableError}`);
    } finally {
      setDeletingEmployee(false);
    }
  };

  const handleConfirmDeleteEmployer = async () => {
    const target = pendingDeleteEmployer;
    if (!target || deletingEmployer) return;

    const employerId = target.employerId;
    setDeletingEmployer(true);
    setEmployeeActionFeedback(null);
    setEmployeeActionError(null);

    try {
      // 1. Delete the employer's profile document from Firestore
      await deleteDoc(doc(db, 'employers', employerId));

      // Remove the row from the list right away
      setEmployers((prev) => prev.filter((item) => item.employerId !== employerId));
      if (inspectingEmployer?.employerId === employerId) {
        setInspectingEmployer(null);
      }

      // 2. Delete related user account (and isolated private PII) if it exists
      let deletedUserAccount = false;
      const privSnap = await getDocs(
        query(collection(db, 'users', employerId, 'private'), limit(20))
      );
      for (const privDoc of privSnap.docs) {
        await deleteDoc(privDoc.ref);
      }

      const userRef = doc(db, 'users', employerId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists() || users.some((u) => u.uid === employerId)) {
        await deleteDoc(userRef);
        deletedUserAccount = true;
      }

      // 3. Delete any related job postings for this employer
      const jobsSnap = await getDocs(
        query(collection(db, 'jobs'), where('employerId', '==', employerId), limit(100))
      );
      const jobIds = new Set<string>(jobsSnap.docs.map((d) => d.id));
      jobs.forEach((j) => {
        if (j.employerId === employerId) {
          jobIds.add(j.id);
        }
      });
      for (const jobId of jobIds) {
        await deleteDoc(doc(db, 'jobs', jobId));
      }
      if (editingWageTarget?.kind === 'job' && jobIds.has(editingWageTarget.id)) {
        setEditingWageTarget(null);
        setWageEditError(null);
      }

      // 4. Delete any related applications for this employer
      const appsSnap = await getDocs(
        query(collection(db, 'applications'), where('employerId', '==', employerId), limit(100))
      );
      const appIds = new Set<string>(appsSnap.docs.map((d) => d.id));
      applications.forEach((a) => {
        if (a.employerId === employerId) {
          appIds.add(a.id);
        }
      });
      for (const appId of appIds) {
        await deleteDoc(doc(db, 'applications', appId));
      }

      // 5. Clean up any employer verification requests so KPI counts stay accurate
      const verSnap = await getDocs(
        query(collection(db, 'verifications'), where('userId', '==', employerId), limit(50))
      );
      const verIds = new Set<string>(verSnap.docs.map((d) => d.id));
      verifications.forEach((v) => {
        if (v.userId === employerId && v.userRole === 'employer') {
          verIds.add(v.id);
        }
      });
      for (const verId of verIds) {
        await deleteDoc(doc(db, 'verifications', verId));
      }

      // Update local state right away for related collections
      setUsers((prev) => prev.filter((u) => u.uid !== employerId));
      setJobs((prev) => prev.filter((j) => j.employerId !== employerId));
      setApplications((prev) => prev.filter((a) => a.employerId !== employerId));
      setVerifications((prev) =>
        prev.filter((v) => !(v.userId === employerId && v.userRole === 'employer'))
      );

      const relatedParts: string[] = [];
      if (deletedUserAccount) relatedParts.push('user account');
      if (jobIds.size > 0) relatedParts.push(pluralize(jobIds.size, 'job posting'));
      if (appIds.size > 0) relatedParts.push(pluralize(appIds.size, 'application'));
      if (verIds.size > 0) relatedParts.push(pluralize(verIds.size, 'verification request'));

      setPendingDeleteEmployer(null);
      setEmployeeActionFeedback(
        relatedParts.length > 0
          ? `Deleted ${target.companyName} (${target.employerId}) along with ${relatedParts.join(', ')}.`
          : `Deleted ${target.companyName} (${target.employerId}).`
      );
    } catch (errCause) {
      let readableError = 'Unable to delete employer record. Please verify administrator permissions.';
      try {
        handleFirestoreError(errCause, OperationType.DELETE, `employers/${employerId}`);
      } catch {
        if (errCause instanceof Error && errCause.message) {
          readableError = errCause.message;
        }
      }
      setPendingDeleteEmployer(null);
      setEmployeeActionError(`Failed to delete ${target.companyName} (${target.employerId}): ${readableError}`);
    } finally {
      setDeletingEmployer(false);
    }
  };

  const handleSeedSampleData = async () => {
    if (seeding) return;
    setSeeding(true);
    setSeedSuccess(null);

    try {
      await setDoc(doc(db, 'employers', 'sample_emp_bharatforge'), {
        employerId: 'sample_emp_bharatforge',
        companyName: 'Kalyani Precision Components',
        industry: 'Automotive Manufacturing',
        city: 'Pune',
        state: 'Maharashtra',
        companySize: '101-500',
        about:
          'ISO-certified automotive forging and CNC machining plant operating three shifts with full ESIC/PF compliance and on-site safety gear.',
        verifiedEmployer: true,
        replacementGuaranteeEnrolled: true,
        ratingAvg: 4.8,
        reviewCount: 2,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'jobs', 'sample_job_cnc_01'), {
        employerId: 'sample_emp_bharatforge',
        companyName: 'Kalyani Precision Components',
        employerVerified: true,
        title: 'CNC Turning & VMC Operator',
        collarType: 'blue',
        tradeCategory: 'CNC & Lathe Machinist',
        city: 'Pune',
        state: 'Maharashtra',
        wageAmount: 28500,
        wagePeriod: 'monthly',
        shiftType: 'rotational',
        openingsCount: 6,
        experienceRequired: 2,
        requiredSkills: ['Fanuc Control', 'Micrometer & Vernier', 'Tool Offset'],
        benefits: ['PF & ESIC', 'Subsidized Canteen', 'Safety Shoes & PPE'],
        description:
          'Operate 3-axis VMC and CNC turning centers for automotive shaft production. Perform first-piece dimensional checks and maintain daily shift logbooks.',
        replacementCovered: true,
        status: 'open',
        applicantCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'jobs', 'sample_job_sup_02'), {
        employerId: 'sample_emp_bharatforge',
        companyName: 'Kalyani Precision Components',
        employerVerified: true,
        title: 'Warehouse Dispatch & Inventory Supervisor',
        collarType: 'grey',
        tradeCategory: 'Logistics & Dispatch Coordinator',
        city: 'Chakan, Pune',
        state: 'Maharashtra',
        wageAmount: 34000,
        wagePeriod: 'monthly',
        shiftType: 'day',
        openingsCount: 2,
        experienceRequired: 3,
        requiredSkills: ['WMS Scanner', 'Dispatch Manifest', 'Forklift Safety'],
        benefits: ['PF & ESIC', 'Transport Allowance', 'Paid Overtime'],
        description:
          'Coordinate outbound pallet dispatches, verify barcode manifests, and supervise a 12-member warehouse loader team during the day shift.',
        replacementCovered: true,
        status: 'open',
        applicantCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'jobs', 'sample_job_elec_03'), {
        employerId: 'sample_emp_bharatforge',
        companyName: 'Kalyani Precision Components',
        employerVerified: true,
        title: 'Industrial HT/LT Maintenance Electrician',
        collarType: 'blue',
        tradeCategory: 'Industrial Electrician',
        city: 'Pune',
        state: 'Maharashtra',
        wageAmount: 220,
        wagePeriod: 'hourly',
        shiftType: 'day',
        openingsCount: 3,
        experienceRequired: 4,
        requiredSkills: ['3-Phase Motors', 'PLC Panel Wiring', 'Lockout/Tagout'],
        benefits: ['PF & ESIC', 'Insulated Tool Kit', 'Overtime Double Rate'],
        description:
          'Preventive and breakdown maintenance of plant transformers, VFD drives, and automated assembly line control cabinets.',
        replacementCovered: true,
        status: 'open',
        applicantCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'resumes', 'sample_cand_ramesh'), {
        candidateId: 'sample_cand_ramesh',
        resumeCode: 'TG-RES-8842',
        maskedName: maskName('Ramesh Shinde'),
        headline: 'Certified Industrial Electrician · HT/LT Panels & VFD Drives',
        collarType: 'blue',
        primaryTrade: 'Industrial Electrician',
        experienceYears: 6,
        area: 'Bhosari MIDC',
        city: 'Pune',
        state: 'Maharashtra',
        expectedWage: 29000,
        wagePeriod: 'monthly',
        shiftPreference: 'day',
        availability: 'immediate',
        educationLevel: 'ITI Electrician (NCVT)',
        skills: ['HT/LT Switchgear', 'VFD Diagnostics', 'Motor Rewinding', 'LOTO Safety'],
        certifications: ['PWD Wireman License', 'OSHA 10 Industrial Safety'],
        languages: ['Marathi', 'Hindi', 'English'],
        workHistorySummary:
          '6 years handling preventive maintenance for automotive press shops, 440V distribution boards, and overhead crane electrical panels with zero lost-time safety incidents.',
        verifiedBadge: 'verified',
        verificationNote: 'PWD Wireman License verified by Admin',
        ratingAvg: 4.9,
        reviewCount: 3,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'users', 'sample_cand_ramesh', 'private', 'info'), {
        uid: 'sample_cand_ramesh',
        fullName: 'Ramesh Shinde',
        email: 'ramesh.shinde@example.com',
        phone: '+91 98230 11223',
        whatsapp: '+91 98230 11223',
        streetAddress: 'Plot 14, Sector 7, Bhosari MIDC, Pune 411026',
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'resumes', 'sample_cand_anita'), {
        candidateId: 'sample_cand_anita',
        resumeCode: 'TG-RES-4109',
        maskedName: maskName('Anita Deshmukh'),
        headline: 'Grey Collar QA & Logistics Floor Supervisor · SAP & WMS',
        collarType: 'grey',
        primaryTrade: 'Quality Assurance Inspector',
        experienceYears: 4,
        area: 'Chinchwad East',
        city: 'Pimpri-Chinchwad',
        state: 'Maharashtra',
        expectedWage: 33500,
        wagePeriod: 'monthly',
        shiftPreference: 'rotational',
        availability: '15_days',
        educationLevel: 'Diploma in Mechanical Engineering',
        skills: ['Incoming QC', 'WMS Inventory', '5S Floor Audits', 'Shift Handover'],
        certifications: ['ISO 9001 Internal Auditor', 'First Aid Certified'],
        languages: ['Marathi', 'Hindi', 'English'],
        workHistorySummary:
          'Supervised 18 warehouse and assembly line associates, reduced dispatch discrepancy below 0.3%, and led daily safety toolbox talks.',
        verifiedBadge: 'pending',
        verificationNote: 'Pending diploma audit',
        ratingAvg: 0,
        reviewCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'users', 'sample_cand_anita', 'private', 'info'), {
        uid: 'sample_cand_anita',
        fullName: 'Anita Deshmukh',
        email: 'anita.deshmukh@example.com',
        phone: '+91 98230 44556',
        whatsapp: '+91 98230 44556',
        streetAddress: 'Flat 202, Akurdi Rd, Chinchwad East, Pune 411019',
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'verifications', 'sample_ver_anita'), {
        userId: 'sample_cand_anita',
        userName: 'Anita Deshmukh',
        userRole: 'candidate',
        verificationType: 'trade_certificate',
        documentReference: 'MSBTE-DIP-2021-4490',
        issuingAuthority: 'Maharashtra State Board of Technical Education',
        notes: 'Diploma & ISO 9001 Internal Auditor credential check',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setSeedSuccess('Sample workforce jobs, digital resumes, and verification queue loaded.');
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, 'sample_seed');
    } finally {
      setSeeding(false);
    }
  };

  const pendingVerCount = useMemo(
    () => verifications.filter(isPendingVerification).length,
    [verifications]
  );

  useEffect(() => {
    onPendingVerificationCountChange?.(pendingVerCount);
  }, [pendingVerCount, onPendingVerificationCountChange]);

  const openRepCount = replacements.filter(
    (r) => r.status === 'open' || r.status === 'reviewing' || r.status === 'matched'
  ).length;

  const jobsByEmployerId = useMemo(() => {
    const counts: Record<string, number> = {};
    jobs.forEach((j) => {
      counts[j.employerId] = (counts[j.employerId] ?? 0) + 1;
    });
    return counts;
  }, [jobs]);

  return (
    <div className="space-y-6">
      {/* Executive Top KPI Strip (BI & Analytics tab only) */}
      {activeTab === 'analytics' && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <button
            type="button"
            onClick={() => {
              setDbView('active_users');
              setPresenceWindowFilter('live');
              onChangeTab('database');
            }}
            className="text-left bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--green-text)]/50 rounded-xl p-4 transition-colors"
          >
            <p className="text-xs text-[var(--text-muted)] inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--green-fill)] animate-pulse" />
              Live Active Users
            </p>
            <p className="font-display text-xl font-bold text-[var(--green-text)] mt-1 tabular-nums">
              {presenceMetrics.liveOnlineCount}{' '}
              <span className="text-xs font-medium text-[var(--text-muted)]">
                ({presenceMetrics.activeTodayCount} today)
              </span>
            </p>
          </button>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
            <p className="text-xs text-[var(--text-muted)]">Workforce (Verified %)</p>
            <p className="font-display text-xl font-bold text-[var(--text)] mt-1 tabular-nums">
              {biMetrics.totalEmployees}{' '}
              <span
                className={`text-xs font-semibold ${
                  biMetrics.employeeVerifyPct === null ? 'text-[var(--text-muted)]' : 'text-[var(--green-text)]'
                }`}
              >
                ({biMetrics.employeeVerifyPct !== null ? `${biMetrics.employeeVerifyPct}% verified` : 'N/A'})
              </span>
            </p>
          </div>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
            <p className="text-xs text-[var(--text-muted)]">Employers / Open Seats</p>
            <p className="font-display text-xl font-bold text-[var(--text)] mt-1 tabular-nums">
              {biMetrics.totalEmployers} / {biMetrics.totalOpenSeats}
            </p>
          </div>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
            <p className="text-xs text-[var(--text-muted)]">Pending Verifications</p>
            <p
              className={`font-display text-xl font-bold mt-1 tabular-nums ${
                pendingVerCount === 0 ? 'text-[var(--green-text)]' : 'text-[var(--amber)]'
              }`}
            >
              {pendingVerCount}
            </p>
          </div>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
            <p className="text-xs text-[var(--text-muted)]">Open Replacement Claims</p>
            <p
              className={`font-display text-xl font-bold mt-1 tabular-nums ${
                openRepCount === 0 ? 'text-[var(--green-text)]' : 'text-[var(--blue-text)]'
              }`}
            >
              {openRepCount}
            </p>
          </div>
        </div>
      )}

      {/* Optional Sample Seeding Toolbar when database has few records */}
      {jobs.length < 3 && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[var(--text)] inline-flex items-center gap-1.5">
              <Database className="w-4 h-4 text-[var(--blue-text)]" />
              Populate Sample Blue & Grey Collar Marketplace Data
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Adds 1 verified employer, 3 open shift postings, 2 digital resumes, and 1 pending
              verification request for testing.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSeedSampleData}
            disabled={seeding}
            className="px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
          >
            {seeding ? 'Loading Sample Data...' : 'Load Sample Workforce Data'}
          </button>
        </div>
      )}

      {seedSuccess && (
        <div className="p-3 bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded-lg text-sm text-[var(--green-text)]">
          {seedSuccess}
        </div>
      )}

      {/* =================================================================== */}
      {/* Tab 1: Super Interactive Business Intelligence & Power BI Studio    */}
      {/* =================================================================== */}
      {activeTab === 'analytics' && (
        <AdminBiDashboard
          resumes={resumes}
          employers={employers}
          jobs={jobs}
          applications={applications}
          verifications={verifications}
          replacements={replacements}
          reviews={reviews}
          liveActiveCount={presenceMetrics.liveOnlineCount}
          activeTodayCount={presenceMetrics.activeTodayCount}
          onNavigateTab={(tab, targetDbView, searchQuery) => {
            if (targetDbView) {
              setDbView(targetDbView);
            }
            if (searchQuery !== undefined) {
              setDbSearch(searchQuery);
            }
            setInspectingResume(null);
            setInspectingEmployer(null);
            setEditingWageTarget(null);
            setWageEditError(null);
            onChangeTab(tab);
          }}
          onSeedSampleData={handleSeedSampleData}
          seeding={seeding}
        />
      )}

      {/* =================================================================== */}
      {/* Tab 2: Unified Database & Employee/Employer Data Hub                */}
      {/* =================================================================== */}
      {activeTab === 'database' && (
        <div className="space-y-5">
          {/* Live Cloud Firestore Directory Header */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--text)] inline-flex items-center gap-2">
                  <Database className="w-5 h-5 text-[var(--blue-text)]" />
                  Unified Database & Master Directory
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Live Cloud Firestore data across Employees, Employers, Jobs, Applications, and
                  User Accounts in one place.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportCurrentDataset}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV ({dbView})
              </button>
            </div>

            {/* Collection Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
              {(
                [
                  { id: 'active_users', label: `Live Active (${presenceMetrics.liveOnlineCount})` },
                  { id: 'employees', label: `Employees (${resumes.length})` },
                  { id: 'employers', label: `Employers (${employers.length})` },
                  { id: 'jobs', label: `Job Postings (${jobs.length})` },
                  { id: 'applications', label: `Applications (${applications.length})` },
                  { id: 'users', label: `User Accounts (${users.length})` },
                  { id: 'admins', label: `Admin Access (${admins.length + 1})` },
                  { id: 'match_scoring', label: `Match Scoring (${matchDebugRecords.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setDbView(tab.id);
                    setInspectingResume(null);
                    setInspectingEmployer(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                    dbView === tab.id
                      ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab.id === 'active_users' && (
                    <span className="w-2 h-2 rounded-full bg-[var(--green-fill)] animate-pulse" />
                  )}
                  {tab.id === 'match_scoring' && (
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  )}
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Unified Search & Filters */}
            {dbView !== 'admins' && dbView !== 'match_scoring' && (
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[220px]">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={dbSearch}
                    onChange={(e) => setDbSearch(e.target.value)}
                    placeholder="Search by name, company, resume code, trade, city, or ID..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
                  />
                </div>

                {dbView === 'active_users' && (
                  <>
                    <select
                      aria-label="Filter activity window"
                      value={presenceWindowFilter}
                      onChange={(e) =>
                        setPresenceWindowFilter(e.target.value as 'live' | 'today' | 'all')
                      }
                      className="px-2.5 py-2 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    >
                      <option value="live">Live Now (Last 10m)</option>
                      <option value="today">Active Today (24h)</option>
                      <option value="all">All Recorded Sessions</option>
                    </select>
                    <select
                      aria-label="Filter active workspace role"
                      value={presenceRoleFilter}
                      onChange={(e) =>
                        setPresenceRoleFilter(
                          e.target.value as 'all' | 'candidate' | 'employer' | 'admin'
                        )
                      }
                      className="px-2.5 py-2 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    >
                      <option value="all">All Portals</option>
                      <option value="candidate">Employee Portal</option>
                      <option value="employer">Employer Portal</option>
                      <option value="admin">Admin Console</option>
                    </select>
                  </>
                )}

                {(dbView === 'employees' || dbView === 'jobs') && (
                  <select
                    aria-label="Filter collar type"
                    value={dbCollarFilter}
                    onChange={(e) => setDbCollarFilter(e.target.value as 'all' | CollarType)}
                    className="px-2.5 py-2 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    <option value="all">All Collar Types</option>
                    <option value="blue">Blue Collar</option>
                    <option value="grey">Grey Collar</option>
                  </select>
                )}

                {dbView !== 'users' && dbView !== 'active_users' && (
                  <select
                    aria-label="Filter verification state"
                    value={dbVerifiedFilter}
                    onChange={(e) =>
                      setDbVerifiedFilter(e.target.value as 'all' | 'verified' | 'unverified')
                    }
                    className="px-2.5 py-2 text-xs font-medium border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    <option value="all">All Trust Statuses</option>
                    <option value="verified">Verified Only</option>
                    <option value="unverified">Unverified / Pending</option>
                  </select>
                )}
              </div>
            )}
          </div>

          {employeeActionFeedback && (
            <div className="p-3 bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded-lg text-xs text-[var(--green-text)] flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--green-text)]" />
                {employeeActionFeedback}
              </span>
              <button
                type="button"
                onClick={() => setEmployeeActionFeedback(null)}
                className="text-[var(--green-text)] hover:underline font-semibold whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          )}

          {employeeActionError && (
            <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/40 rounded-lg text-xs text-[var(--danger)] flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--danger)]" />
                {employeeActionError}
              </span>
              <button
                type="button"
                onClick={() => setEmployeeActionError(null)}
                className="text-[var(--danger)] hover:underline font-semibold whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Inline Detail Inspector */}
          {inspectingResume && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setInspectingResume(null)}
                className="text-xs font-semibold text-[var(--blue-text)] hover:underline"
              >
                ← Back to Unified Database Table
              </button>
              <DigitalResumeCard
                resume={inspectingResume}
                reviews={reviews}
                onPrint={() => window.print()}
                actions={
                  <button
                    type="button"
                    onClick={() => handleToggleEmployeeVerify(inspectingResume)}
                    className="px-3 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                  >
                    {inspectingResume.verifiedBadge === 'verified'
                      ? 'Revoke Verified Badge'
                      : 'Grant Verified Badge'}
                  </button>
                }
              />
            </div>
          )}

          {inspectingEmployer && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <div>
                  <button
                    type="button"
                    onClick={() => setInspectingEmployer(null)}
                    className="text-xs font-semibold text-[var(--blue-text)] hover:underline block mb-1"
                  >
                    ← Back to Employers Table
                  </button>
                  <h3 className="font-display text-lg font-bold text-[var(--text)] inline-flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-[var(--blue-text)]" />
                    {inspectingEmployer.companyName}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    {inspectingEmployer.industry} · {inspectingEmployer.city},{' '}
                    {inspectingEmployer.state} · Size: {inspectingEmployer.companySize}
                  </p>
                </div>
                <VerifiedTrustBadge
                  state={inspectingEmployer.verifiedEmployer}
                  label="Verified Employer"
                />
              </div>
              <p className="text-sm text-[var(--text)]">{inspectingEmployer.about}</p>
              <div className="flex flex-wrap items-center gap-3 pt-2 text-xs text-[var(--text-muted)]">
                <span>
                  Replacement Guarantee:{' '}
                  <strong className="text-[var(--text)]">
                    {inspectingEmployer.replacementGuaranteeEnrolled ? 'Enrolled (₹0)' : 'No'}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Posted Jobs:{' '}
                  <strong className="font-mono text-[var(--text)]">
                    {jobsByEmployerId[inspectingEmployer.employerId] ?? 0}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => handleToggleEmployerVerify(inspectingEmployer)}
                  className="px-3 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                >
                  {inspectingEmployer.verifiedEmployer
                    ? 'Revoke Verification'
                    : 'Verify Company'}
                </button>
              </div>
            </div>
          )}

          {/* Unified Table Views */}
          {!inspectingResume && !inspectingEmployer && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
              {dbView === 'employees' && (
                <div className="gc-table-scroll">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Employee / Code</th>
                        <th className="px-4 py-3 font-semibold">Trade & Collar</th>
                        <th className="px-4 py-3 font-semibold">Location</th>
                        <th className="px-4 py-3 font-semibold">Expected Pay</th>
                        <th className="px-4 py-3 font-semibold">Trust</th>
                        <th className="px-4 py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredDbEmployees.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-muted)]">
                            No matching employee digital resumes.
                          </td>
                        </tr>
                      ) : (
                        filteredDbEmployees.map((r) => {
                          const monthlyEq = toMonthlyEquivalent(r.expectedWage, r.wagePeriod);
                          const hasInvalidWage = !isValidMonthlyWage(monthlyEq);
                          const isEditingThis =
                            editingWageTarget?.kind === 'worker' &&
                            editingWageTarget.id === r.candidateId;

                          return (
                            <tr key={r.candidateId} className="hover:bg-[var(--surface-2)]/60">
                              <td className="px-4 py-3">
                                <p className="font-semibold text-[var(--text)]">
                                  {r.fullName || r.maskedName || r.resumeCode}
                                </p>
                                <p className="font-mono text-[11px] text-[var(--text-muted)]">{r.resumeCode}</p>
                              </td>
                              <td className="px-4 py-3 text-[var(--text)]">
                                <p className="font-medium">{r.primaryTrade}</p>
                                <p className="text-[11px] text-[var(--text-muted)] capitalize">
                                  {r.collarType} · {r.experienceYears} yrs
                                </p>
                              </td>
                              <td className="px-4 py-3 text-[var(--text-muted)]">
                                {r.city}, {r.state}
                              </td>
                              <td className="px-4 py-3 font-mono tabular-nums text-[var(--text)]">
                                {isEditingThis ? (
                                  <form onSubmit={handleSaveWageEdit} className="space-y-1.5">
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="number"
                                        min={1}
                                        max={1000000}
                                        required
                                        value={editingWageTarget.amount}
                                        onChange={(e) =>
                                          setEditingWageTarget({
                                            ...editingWageTarget,
                                            amount: e.target.value,
                                          })
                                        }
                                        className="w-24 px-2 py-1 text-xs border border-[var(--blue-text)] rounded bg-[var(--bg)] text-[var(--text)]"
                                      />
                                      <select
                                        value={editingWageTarget.period}
                                        onChange={(e) =>
                                          setEditingWageTarget({
                                            ...editingWageTarget,
                                            period: e.target.value as WagePeriod,
                                          })
                                        }
                                        className="px-1.5 py-1 text-xs border border-[var(--border)] rounded bg-[var(--bg)] text-[var(--text)]"
                                      >
                                        <option value="monthly">/mo</option>
                                        <option value="hourly">/hr</option>
                                      </select>
                                      <button
                                        type="submit"
                                        disabled={savingWage}
                                        className="px-2 py-1 text-[11px] font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded"
                                      >
                                        {savingWage ? '...' : 'Save'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingWageTarget(null);
                                          setWageEditError(null);
                                        }}
                                        className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                    {wageEditError && (
                                      <p className="text-[11px] font-sans text-[var(--danger)]">
                                        {wageEditError}
                                      </p>
                                    )}
                                  </form>
                                ) : (
                                  <div>
                                    <span>
                                      ₹{r.expectedWage.toLocaleString('en-IN')}/
                                      {r.wagePeriod === 'hourly' ? 'hr' : 'mo'}
                                    </span>
                                    {hasInvalidWage && (
                                      <p className="font-sans text-[11px] font-semibold text-[var(--amber)] mt-0.5">
                                        Invalid wage (excluded from BI)
                                      </p>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3">
                                <VerifiedTrustBadge state={r.verifiedBadge} label="Verified" />
                              </td>
                              <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWageEditError(null);
                                    setEditingWageTarget({
                                      kind: 'worker',
                                      id: r.candidateId,
                                      amount: String(r.expectedWage || ''),
                                      period: r.wagePeriod,
                                    });
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-md"
                                >
                                  Edit Wage
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInspectingResume(r)}
                                  className="px-2.5 py-1 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] hover:brightness-95 rounded-md"
                                >
                                  Resume
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleEmployeeVerify(r)}
                                  className="px-2.5 py-1 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-md"
                                >
                                  {r.verifiedBadge === 'verified' ? 'Unverify' : 'Verify'}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingEmployee}
                                  onClick={() => {
                                    setEmployeeActionFeedback(null);
                                    setEmployeeActionError(null);
                                    setPendingDeleteEmployee(r);
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium text-[var(--danger)] bg-[var(--bg)] border border-[var(--danger)]/40 hover:bg-[var(--danger-tint)] disabled:opacity-50 rounded-md"
                                >
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {dbView === 'employers' && (
                <div className="gc-table-scroll">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Company</th>
                        <th className="px-4 py-3 font-semibold">Industry & Size</th>
                        <th className="px-4 py-3 font-semibold">Location</th>
                        <th className="px-4 py-3 font-semibold">Jobs</th>
                        <th className="px-4 py-3 font-semibold">Trust & Guarantee</th>
                        <th className="px-4 py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredDbEmployers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-muted)]">
                            No matching employer records.
                          </td>
                        </tr>
                      ) : (
                        filteredDbEmployers.map((e) => (
                          <tr key={e.employerId} className="hover:bg-[var(--surface-2)]/60">
                            <td className="px-4 py-3">
                              <p className="font-semibold text-[var(--text)]">{e.companyName}</p>
                              <p className="font-mono text-[11px] text-[var(--text-muted)] truncate max-w-[160px]">
                                {e.employerId}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-[var(--text)]">
                              <p>{e.industry}</p>
                              <p className="text-[11px] text-[var(--text-muted)]">{e.companySize} staff</p>
                            </td>
                            <td className="px-4 py-3 text-[var(--text-muted)]">
                              {e.city}, {e.state}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums font-semibold text-[var(--text)]">
                              {jobsByEmployerId[e.employerId] ?? 0}
                            </td>
                            <td className="px-4 py-3 space-y-1">
                              <VerifiedTrustBadge state={e.verifiedEmployer} label="Verified" />
                              {e.replacementGuaranteeEnrolled && <ReplacementGuaranteeTag compact />}
                            </td>
                            <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setInspectingEmployer(e)}
                                className="px-2.5 py-1 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] hover:brightness-95 rounded-md"
                              >
                                Details
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleEmployerVerify(e)}
                                className="px-2.5 py-1 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-md"
                              >
                                {e.verifiedEmployer ? 'Unverify' : 'Verify'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingEmployer}
                                onClick={() => {
                                  setEmployeeActionFeedback(null);
                                  setEmployeeActionError(null);
                                  setPendingDeleteEmployer(e);
                                }}
                                className="px-2.5 py-1 text-xs font-medium text-[var(--danger)] bg-[var(--bg)] border border-[var(--danger)]/40 hover:bg-[var(--danger-tint)] disabled:opacity-50 rounded-md"
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {dbView === 'jobs' && (
                <div className="gc-table-scroll">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Job Opening</th>
                        <th className="px-4 py-3 font-semibold">Employer</th>
                        <th className="px-4 py-3 font-semibold">City & Shift</th>
                        <th className="px-4 py-3 font-semibold">Pay</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold text-right">Manage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredDbJobs.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-muted)]">
                            No matching job postings.
                          </td>
                        </tr>
                      ) : (
                        filteredDbJobs.map((j) => {
                          const monthlyEq = toMonthlyEquivalent(j.wageAmount, j.wagePeriod);
                          const hasInvalidWage = j.status === 'open' && !isValidMonthlyWage(monthlyEq);
                          const isEditingThis =
                            editingWageTarget?.kind === 'job' && editingWageTarget.id === j.id;

                          return (
                            <tr key={j.id} className="hover:bg-[var(--surface-2)]/60">
                              <td className="px-4 py-3">
                                <p className="font-semibold text-[var(--text)]">{j.title}</p>
                                <p className="text-[11px] text-[var(--text-muted)] capitalize">
                                  {j.collarType} · {j.tradeCategory} ·{' '}
                                  {pluralize(j.openingsCount, 'seat')}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-[var(--text)]">{j.companyName}</td>
                              <td className="px-4 py-3 text-[var(--text-muted)] capitalize">
                                {j.city} · {j.shiftType}
                              </td>
                              <td className="px-4 py-3 font-mono tabular-nums text-[var(--text)]">
                                {isEditingThis ? (
                                  <form onSubmit={handleSaveWageEdit} className="space-y-1.5">
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="number"
                                        min={1}
                                        max={1000000}
                                        required
                                        value={editingWageTarget.amount}
                                        onChange={(e) =>
                                          setEditingWageTarget({
                                            ...editingWageTarget,
                                            amount: e.target.value,
                                          })
                                        }
                                        className="w-24 px-2 py-1 text-xs border border-[var(--blue-text)] rounded bg-[var(--bg)] text-[var(--text)]"
                                      />
                                      <select
                                        value={editingWageTarget.period}
                                        onChange={(e) =>
                                          setEditingWageTarget({
                                            ...editingWageTarget,
                                            period: e.target.value as WagePeriod,
                                          })
                                        }
                                        className="px-1.5 py-1 text-xs border border-[var(--border)] rounded bg-[var(--bg)] text-[var(--text)]"
                                      >
                                        <option value="monthly">/mo</option>
                                        <option value="hourly">/hr</option>
                                      </select>
                                      <button
                                        type="submit"
                                        disabled={savingWage}
                                        className="px-2 py-1 text-[11px] font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded"
                                      >
                                        {savingWage ? '...' : 'Save'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingWageTarget(null);
                                          setWageEditError(null);
                                        }}
                                        className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                    {wageEditError && (
                                      <p className="text-[11px] font-sans text-[var(--danger)]">
                                        {wageEditError}
                                      </p>
                                    )}
                                  </form>
                                ) : (
                                  <div>
                                    <span>
                                      ₹{j.wageAmount.toLocaleString('en-IN')}/
                                      {j.wagePeriod === 'hourly' ? 'hr' : 'mo'}
                                    </span>
                                    {hasInvalidWage && (
                                      <p className="font-sans text-[11px] font-semibold text-[var(--amber)] mt-0.5">
                                        Invalid wage (excluded from BI)
                                      </p>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 font-semibold capitalize text-[var(--text)]">
                                {j.status}
                              </td>
                              <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWageEditError(null);
                                    setEditingWageTarget({
                                      kind: 'job',
                                      id: j.id,
                                      amount: String(j.wageAmount || ''),
                                      period: j.wagePeriod,
                                    });
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-md"
                                >
                                  Edit Wage
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleToggleJob(j, j.status === 'open' ? 'paused' : 'open')
                                  }
                                  className="px-2.5 py-1 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-md"
                                >
                                  {j.status === 'open' ? 'Pause' : 'Open'}
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {dbView === 'applications' && (
                <div className="gc-table-scroll">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Candidate</th>
                        <th className="px-4 py-3 font-semibold">Trade</th>
                        <th className="px-4 py-3 font-semibold">Employer</th>
                        <th className="px-4 py-3 font-semibold">Job Title</th>
                        <th className="px-4 py-3 font-semibold">Pipeline Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredDbApps.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-muted)]">
                            No matching job applications.
                          </td>
                        </tr>
                      ) : (
                        filteredDbApps.map((a) => (
                          <tr key={a.id} className="hover:bg-[var(--surface-2)]/60">
                            <td className="px-4 py-3 font-semibold text-[var(--text)]">
                              {a.candidateName}
                            </td>
                            <td className="px-4 py-3 text-[var(--text)]">{a.candidateTrade}</td>
                            <td className="px-4 py-3 text-[var(--text-muted)]">{a.companyName}</td>
                            <td className="px-4 py-3 text-[var(--text)]">{a.jobTitle}</td>
                            <td className="px-4 py-3">
                              <StatusIndicator status={a.status} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {dbView === 'active_users' && (
                <div className="space-y-4 p-4">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg p-3">
                      <p className="text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-[var(--green-text)]" />
                        Online Now (&le;10m)
                      </p>
                      <p className="font-display text-lg font-bold text-[var(--green-text)] mt-0.5 tabular-nums">
                        {presenceMetrics.liveOnlineCount}
                      </p>
                    </div>
                    <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg p-3">
                      <p className="text-[11px] text-[var(--text-muted)]">Active Today (24h)</p>
                      <p className="font-display text-lg font-bold text-[var(--text)] mt-0.5 tabular-nums">
                        {presenceMetrics.activeTodayCount}
                      </p>
                    </div>
                    <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg p-3">
                      <p className="text-[11px] text-[var(--text-muted)]">Employees Online</p>
                      <p className="font-display text-lg font-bold text-[var(--blue-text)] mt-0.5 tabular-nums">
                        {presenceMetrics.liveEmployeesCount}
                      </p>
                    </div>
                    <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg p-3">
                      <p className="text-[11px] text-[var(--text-muted)]">Employers Online</p>
                      <p className="font-display text-lg font-bold text-[var(--amber)] mt-0.5 tabular-nums">
                        {presenceMetrics.liveEmployersCount}
                      </p>
                    </div>
                  </div>

                  <div className="gc-table-scroll border border-[var(--border)] rounded-lg">
                    <table className="w-full min-w-[560px] text-left text-xs">
                      <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Live Status</th>
                          <th className="px-4 py-3 font-semibold">User</th>
                          <th className="px-4 py-3 font-semibold">Portal</th>
                          <th className="px-4 py-3 font-semibold">Active Screen</th>
                          <th className="px-4 py-3 font-semibold text-right">Last Active</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {filteredPresenceRows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-muted)]">
                              No active user sessions match the selected window or filter. Try switching to &ldquo;Active Today (24h)&rdquo; or &ldquo;All Recorded Sessions&rdquo;.
                            </td>
                          </tr>
                        ) : (
                          filteredPresenceRows.map((p) => {
                            const lastMs =
                              p.lastActiveAt?.toMillis?.() ??
                              p.updatedAt?.toMillis?.() ??
                              (p.status === 'online' ? presenceNowMs : 0);
                            const ageMs = Math.max(0, presenceNowMs - lastMs);
                            const isLive = p.status === 'online' && lastMs > 0 && ageMs <= LIVE_WINDOW_MS;
                            const isRecent = p.status === 'online' && lastMs > 0 && ageMs <= TODAY_WINDOW_MS && !isLive;
                            const portalLabel =
                              p.activeWorkspace === 'candidate'
                                ? 'Employee'
                                : p.activeWorkspace === 'employer'
                                  ? 'Employer'
                                  : 'Admin';
                            return (
                              <tr key={p.uid} className="hover:bg-[var(--surface-2)]/60">
                                <td className="px-4 py-3 whitespace-nowrap">
                                  {isLive ? (
                                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold bg-[var(--green-tint)] text-[var(--green-text)] border border-[var(--green-text)]/35 rounded-md">
                                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--green-fill)] animate-pulse" />
                                      Live Now
                                    </span>
                                  ) : isRecent ? (
                                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold bg-[var(--amber-tint)] text-[var(--amber)] border border-[var(--amber)]/35 rounded-md">
                                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--amber)]" />
                                      Idle
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium bg-[var(--surface-2)] text-[var(--text-muted)] border border-[var(--border)] rounded-md">
                                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)]" />
                                      Offline
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  <p className="font-semibold text-[var(--text)]">{p.displayName}</p>
                                  <p className="font-mono text-[11px] text-[var(--text-muted)]">{p.uid}</p>
                                </td>
                                <td className="px-4 py-3 text-[var(--text)] font-medium">
                                  {portalLabel}
                                </td>
                                <td className="px-4 py-3">
                                  <span className="px-2 py-0.5 text-[11px] font-mono bg-[var(--blue-tint)] text-[var(--blue-text)] rounded-md">
                                    {p.currentSection}
                                  </span>
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                                  <p className="font-medium text-[var(--text)]">
                                    {formatRelativePresence(lastMs)}
                                  </p>
                                  {lastMs > 0 && (
                                    <p className="text-[10px] text-[var(--text-muted)]">
                                      {new Date(lastMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </p>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {dbView === 'users' && (
                <div className="gc-table-scroll">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Display Name</th>
                        <th className="px-4 py-3 font-semibold">Role</th>
                        <th className="px-4 py-3 font-semibold">Live Status</th>
                        <th className="px-4 py-3 font-semibold">User UID</th>
                        <th className="px-4 py-3 font-semibold text-right">Admin Access</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredDbUsers.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-muted)]">
                            No registered user accounts match your search.
                          </td>
                        </tr>
                      ) : (
                        filteredDbUsers.map((u) => {
                          const alreadyAdmin = admins.some((a) => a.uid === u.uid);
                          const presence = presenceMetrics.byUid.get(u.uid);
                          const lastMs =
                            presence?.lastActiveAt?.toMillis?.() ??
                            presence?.updatedAt?.toMillis?.() ??
                            (presence?.status === 'online' ? presenceNowMs : 0);
                          const isLive =
                            presence?.status === 'online' &&
                            lastMs > 0 &&
                            presenceNowMs - lastMs <= LIVE_WINDOW_MS;
                          return (
                            <tr key={u.uid} className="hover:bg-[var(--surface-2)]/60">
                              <td className="px-4 py-3 font-semibold text-[var(--text)]">
                                {u.displayName}
                              </td>
                              <td className="px-4 py-3 capitalize text-[var(--text-muted)]">
                                {u.role === 'candidate' ? 'Employee' : 'Employer'}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                {isLive ? (
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--green-text)]">
                                    <span className="w-2 h-2 rounded-full bg-[var(--green-fill)] animate-pulse" />
                                    Live ({presence?.currentSection})
                                  </span>
                                ) : presence ? (
                                  <span className="text-[11px] text-[var(--text-muted)]">
                                    {formatRelativePresence(lastMs)}
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[var(--text-muted)]">No session</span>
                                )}
                              </td>
                              <td className="px-4 py-3 font-mono text-[var(--text-muted)]">{u.uid}</td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                {alreadyAdmin ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[var(--green-text)] bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded-md">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Admin
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDbView('admins');
                                      handleSelectUserForAdmin(u.uid);
                                    }}
                                    className="px-2.5 py-1 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] hover:brightness-95 rounded-md"
                                  >
                                    Make Admin
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {dbView === 'admins' && (
                <div className="p-5 space-y-6">
                  <form
                    onSubmit={handleGrantAdminAccess}
                    className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 space-y-4"
                  >
                    <div>
                      <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-2">
                        <UserPlus className="w-4 h-4 text-[var(--blue-text)]" />
                        Add Platform Administrator
                      </h3>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">
                        Pick a registered GoConnect user or enter their Firebase User UID and Google
                        email to grant Administrator Console access.
                      </p>
                    </div>

                    {adminError && (
                      <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/40 rounded-lg text-xs text-[var(--danger)]">
                        {adminError}
                      </div>
                    )}
                    {adminFeedback && (
                      <div className="p-3 bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded-lg text-xs text-[var(--green-text)]">
                        {adminFeedback}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                      <div>
                        <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                          Pick Registered User (Optional)
                        </label>
                        <select
                          value={users.some((u) => u.uid === adminUidInput) ? adminUidInput : ''}
                          onChange={(e) => handleSelectUserForAdmin(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                        >
                          <option value="">Choose existing user...</option>
                          {users.map((u) => (
                            <option key={u.uid} value={u.uid}>
                              {u.displayName} ({u.role === 'candidate' ? 'Employee' : 'Employer'})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                          Firebase User UID
                        </label>
                        <input
                          type="text"
                          required
                          value={adminUidInput}
                          onChange={(e) => setAdminUidInput(e.target.value)}
                          placeholder="Paste User UID from Users tab"
                          className="w-full px-3 py-2 text-xs font-mono border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] placeholder:text-[var(--text-muted)]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                          Google Account Email
                        </label>
                        <input
                          type="email"
                          required
                          value={adminEmailInput}
                          onChange={(e) => setAdminEmailInput(e.target.value)}
                          placeholder="co-admin@company.com"
                          className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] placeholder:text-[var(--text-muted)]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                          Admin Role (RBAC)
                        </label>
                        <select
                          value={adminRoleInput}
                          onChange={(e) => setAdminRoleInput(e.target.value as AdminRole)}
                          className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                        >
                          <option value="super_admin">Super Admin</option>
                          <option value="support_agent">Support Agent</option>
                          <option value="finance">Finance</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={adminBusy || !canManageAdmins(adminRole)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {adminBusy ? 'Saving...' : 'Grant Admin Access'}
                      </button>
                    </div>
                  </form>

                  <div className="border border-[var(--border)] rounded-xl gc-table-scroll">
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Admin Email</th>
                          <th className="px-4 py-3 font-semibold">User UID / Scope</th>
                          <th className="px-4 py-3 font-semibold">Access Role</th>
                          <th className="px-4 py-3 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        <tr className="bg-[var(--blue-tint)]">
                          <td className="px-4 py-3 font-semibold text-[var(--text)]">
                            {BOOTSTRAPPED_ADMIN_EMAIL}
                          </td>
                          <td className="px-4 py-3 font-mono text-[var(--text-muted)]">
                            Verified Email Owner
                          </td>
                          <td className="px-4 py-3 font-semibold text-[var(--blue-text)]">
                            Super Admin (Primary)
                          </td>
                          <td className="px-4 py-3 text-right text-[var(--text-muted)]">Protected</td>
                        </tr>
                        {admins.map((admin) => {
                          const isSelf = admin.uid === userId;
                          const effectiveRole: AdminRole = admin.adminRole ?? 'super_admin';
                          return (
                            <tr key={admin.uid} className="hover:bg-[var(--surface-2)]/60">
                              <td className="px-4 py-3 font-semibold text-[var(--text)]">
                                {admin.email}
                              </td>
                              <td className="px-4 py-3 font-mono text-[var(--text-muted)]">{admin.uid}</td>
                              <td className="px-4 py-3">
                                <select
                                  disabled={adminBusy || !canManageAdmins(adminRole)}
                                  value={effectiveRole}
                                  onChange={(e) =>
                                    handleUpdateAdminRole(admin, e.target.value as AdminRole)
                                  }
                                  className="px-2.5 py-1 text-xs border border-[var(--border)] rounded-md bg-[var(--bg)] text-[var(--text)] disabled:opacity-60"
                                >
                                  <option value="super_admin">Super Admin</option>
                                  <option value="support_agent">Support Agent</option>
                                  <option value="finance">Finance</option>
                                </select>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  disabled={adminBusy || isSelf || !canManageAdmins(adminRole)}
                                  onClick={() => handleRevokeAdminAccess(admin)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[var(--danger)] bg-[var(--bg)] border border-[var(--danger)]/40 hover:bg-[var(--danger-tint)] disabled:opacity-40 rounded-md"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Revoke
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {dbView === 'match_scoring' && (
                <div className="p-5 space-y-6">
                  <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-2">
                          <SlidersHorizontal className="w-4 h-4 text-[var(--blue-text)]" />
                          Match Scoring Weights (Server-Computed, Admin-Only)
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Employers only see a single overall percentage ring. Missing factors are skipped and remaining weights renormalized automatically.
                        </p>
                      </div>
                      <span className="px-2.5 py-1 text-xs font-mono font-semibold bg-[var(--bg)] border border-[var(--border)] rounded-md text-[var(--text)] tabular-nums">
                        Total Weight:{' '}
                        {matchWeightsDraft.skillsTrade +
                          matchWeightsDraft.location +
                          matchWeightsDraft.experience +
                          matchWeightsDraft.salaryFit +
                          matchWeightsDraft.availabilityShift +
                          matchWeightsDraft.verification +
                          matchWeightsDraft.language}
                      </span>
                    </div>

                    {matchWeightsNotice && (
                      <div className="p-3 bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded-lg text-xs text-[var(--green-text)]">
                        {matchWeightsNotice}
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                      {(
                        [
                          { key: 'skillsTrade', label: 'Skills & Trade' },
                          { key: 'location', label: 'Location' },
                          { key: 'experience', label: 'Experience' },
                          { key: 'salaryFit', label: 'Salary Fit' },
                          { key: 'availabilityShift', label: 'Avail. & Shift' },
                          { key: 'verification', label: 'Verification' },
                          { key: 'language', label: 'Language' },
                        ] as const
                      ).map((field) => (
                        <div key={field.key} className="space-y-1">
                          <label className="block text-[11px] font-semibold text-[var(--text)]">
                            {field.label}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={matchWeightsDraft[field.key]}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              setMatchWeightsDraft((prev) => ({ ...prev, [field.key]: val }));
                            }}
                            className="w-full px-2.5 py-2 text-xs font-mono border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
                      <button
                        type="button"
                        onClick={() => {
                          setMatchWeightsDraft({ ...DEFAULT_MATCH_WEIGHTS });
                          setMatchWeightsNotice(null);
                        }}
                        className="px-3.5 py-2 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface)] rounded-lg"
                      >
                        Reset Defaults (40/20/15/10/5/5/5)
                      </button>
                      <button
                        type="button"
                        disabled={savingMatchWeights}
                        onClick={async () => {
                          setSavingMatchWeights(true);
                          setMatchWeightsNotice(null);
                          try {
                            const cleaned = sanitizeMatchWeights(matchWeightsDraft);
                            await setDoc(
                              doc(db, 'matchSettings', 'default'),
                              {
                                id: 'default',
                                ...cleaned,
                                updatedByUid: userId || 'admin',
                                updatedAt: serverTimestamp(),
                              },
                              { merge: true }
                            );
                            await logAdminAudit(
                              {
                                actorUid: userId || 'admin',
                                actorEmail: userEmail || '',
                                actorName: userName || 'Platform Admin',
                                actorRole: adminRole,
                              },
                              {
                                module: 'admins',
                                action: 'update_match_weights',
                                targetCollection: 'matchSettings',
                                targetId: 'default',
                                summary: `Updated match weights: ${JSON.stringify(cleaned)}`,
                              }
                            );
                            setMatchWeightsNotice('Match scoring weights saved to matchSettings/default.');
                          } catch (err) {
                            handleFirestoreError(err, OperationType.WRITE, 'matchSettings/default');
                          } finally {
                            setSavingMatchWeights(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg"
                      >
                        {savingMatchWeights ? 'Saving...' : 'Save Match Weights'}
                      </button>
                    </div>
                  </div>

                  <div className="border border-[var(--border)] rounded-xl overflow-hidden">
                    <div className="px-4 py-3 bg-[var(--surface-2)] border-b border-[var(--border)] flex items-center justify-between">
                      <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Admin-Only Match Breakdown Audit (`matchDebug`)
                      </h4>
                      <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                        {matchDebugRecords.length} recent logs
                      </span>
                    </div>
                    <div className="gc-table-scroll">
                      <table className="w-full min-w-[640px] text-left text-xs">
                        <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">Application / Job</th>
                            <th className="px-4 py-2.5 font-semibold">Candidate UID</th>
                            <th className="px-4 py-2.5 font-semibold text-right">Overall</th>
                            <th className="px-4 py-2.5 font-semibold text-right">Factors</th>
                            <th className="px-4 py-2.5 font-semibold">Factor Breakdown Summary</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {matchDebugRecords.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-muted)]">
                                No server match computations logged yet. Submitting an application or opening an employer job populates matchDebug.
                              </td>
                            </tr>
                          ) : (
                            matchDebugRecords.map((m) => (
                              <tr key={m.id} className="hover:bg-[var(--surface-2)]/60">
                                <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--text)]">
                                  <p>{m.applicationId}</p>
                                  <p className="text-[var(--text-muted)]">job: {m.jobId}</p>
                                </td>
                                <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--text-muted)]">
                                  {m.candidateId}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[var(--text)]">
                                  {m.matchScore === null ? 'New profile' : `${m.matchScore}%`}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                                  {m.factorsUsed}/7
                                </td>
                                <td className="px-4 py-2.5 text-[11px] text-[var(--text-muted)] max-w-md">
                                  {m.breakdownSummary || '—'}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* Tab 3: Verification Queue                                           */}
      {/* =================================================================== */}
      {activeTab === 'verifications' && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                <BadgeCheck className="w-5 h-5 text-[var(--green-text)]" />
                Trust Badge Verification Queue
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Approving grants the Verified Badge directly on the candidate resume or employer
                profile.
              </p>
            </div>
            <span
              className={`text-xs font-semibold tabular-nums ${
                pendingVerCount === 0 ? 'text-[var(--green-text)]' : 'text-[var(--amber)]'
              }`}
            >
              {pluralize(pendingVerCount, 'pending verification')}
            </span>
          </div>

          {verifications.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--text-muted)]">
              No verification submissions in queue.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {verifications.map((req) => {
                const actionablePending = isPendingVerification(req);
                const isIncompletePending = req.status === 'pending' && !actionablePending;

                return (
                  <div
                    key={req.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <span className="font-semibold text-[var(--text)] text-sm">{req.userName}</span>
                        <span className="text-[var(--text-muted)] capitalize">({req.userRole})</span>
                        <span
                          className={`font-semibold capitalize ${
                            req.status === 'approved'
                              ? 'text-[var(--green-text)]'
                              : req.status === 'rejected'
                                ? 'text-[var(--danger)]'
                                : actionablePending
                                  ? 'text-[var(--amber)]'
                                  : 'text-[var(--text-muted)]'
                          }`}
                        >
                          · {isIncompletePending ? 'Incomplete KYC submission' : req.status}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text)]">
                        Type: <span className="capitalize">{req.verificationType.replace('_', ' ')}</span>{' '}
                        · Ref:{' '}
                        <span className="font-mono font-semibold">
                          {req.documentReference?.trim() || 'Missing'}
                        </span>{' '}
                        · Authority: {req.issuingAuthority?.trim() || 'Missing'}
                      </p>
                      {req.notes && <p className="text-xs text-[var(--text-muted)]">{req.notes}</p>}
                      {req.adminRemark && (
                        <p className="text-xs text-[var(--text-muted)]">Decision Note: {req.adminRemark}</p>
                      )}
                    </div>

                    {actionablePending && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <input
                          type="text"
                          value={remarkDrafts[req.id] ?? ''}
                          onChange={(e) =>
                            setRemarkDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          placeholder="Verification remark (optional)"
                          className="px-3 py-1.5 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg w-48"
                        />
                        <button
                          type="button"
                          onClick={() => handleVerificationDecision(req, 'approved')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[var(--on-green)] bg-[var(--green-fill)] hover:brightness-110 rounded-lg"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve & Grant Badge
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVerificationDecision(req, 'rejected')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[var(--danger)] bg-[var(--bg)] border border-[var(--danger)]/40 hover:bg-[var(--danger-tint)] rounded-lg"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* Tab 4: Free-of-Cost Replacement Desk                                */}
      {/* =================================================================== */}
      {activeTab === 'replacements' && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[var(--blue-text)]" />
                30-Day Free-of-Cost Replacement Desk (₹0 Fee)
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Assign priority replacement workers for employer claims at zero replacement fee.
              </p>
            </div>
          </div>

          {replacements.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--text-muted)]">
              No replacement claims filed yet.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {replacements.map((claim) => (
                <div key={claim.id} className="p-5 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h4 className="font-display text-base font-bold text-[var(--text)]">
                          {claim.companyName} — {claim.jobTitle}
                        </h4>
                        <StatusIndicator status={claim.status} />
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">
                        Original Hire: {claim.originalCandidateName} · Reason:{' '}
                        <span className="capitalize">{claim.reason.replace('_', ' ')}</span> ·
                        Replacement Fee:{' '}
                        <span className="font-mono font-semibold text-[var(--green-text)]">₹0</span>
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">{claim.details}</p>
                    </div>
                  </div>

                  {claim.status !== 'fulfilled' && claim.status !== 'declined' && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]">
                      <input
                        type="text"
                        value={
                          replacementCandidateDrafts[claim.id] ??
                          claim.replacementCandidateName ??
                          ''
                        }
                        onChange={(e) =>
                          setReplacementCandidateDrafts((prev) => ({
                            ...prev,
                            [claim.id]: e.target.value,
                          }))
                        }
                        placeholder="Replacement candidate name"
                        className="px-3 py-1.5 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg w-full sm:w-48"
                      />
                      <input
                        type="text"
                        value={replacementNoteDrafts[claim.id] ?? claim.adminNotes ?? ''}
                        onChange={(e) =>
                          setReplacementNoteDrafts((prev) => ({
                            ...prev,
                            [claim.id]: e.target.value,
                          }))
                        }
                        placeholder="Admin dispatch notes"
                        className="px-3 py-1.5 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg w-full sm:w-auto sm:flex-1 sm:min-w-[180px]"
                      />
                      <button
                        type="button"
                        onClick={() => handleReplacementDecision(claim, 'matched')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] hover:brightness-95 rounded-lg"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Mark Matched
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReplacementDecision(claim, 'fulfilled')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[var(--on-green)] bg-[var(--green-fill)] hover:brightness-110 rounded-lg"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Fulfill Replacement (₹0)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReplacementDecision(claim, 'declined')}
                        className="px-3 py-1.5 text-xs font-medium text-[var(--danger)] bg-[var(--bg)] border border-[var(--danger)]/40 hover:bg-[var(--danger-tint)] rounded-lg"
                      >
                        Decline
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* Tab 5: Jobs & Resumes Quick Oversight                               */}
      {/* =================================================================== */}
      {activeTab === 'oversight' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                All Job Postings ({jobs.length})
              </h3>
            </div>
            <div className="divide-y divide-[var(--border)] max-h-[500px] overflow-y-auto">
              {jobs.map((job) => (
                <div key={job.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text)] truncate">{job.title}</p>
                    <p className="text-xs text-[var(--text-muted)] truncate">
                      {job.companyName} · {job.city} · Status:{' '}
                      <span className="capitalize font-semibold text-[var(--text)]">{job.status}</span>
                    </p>
                    {job.replacementCovered && (
                      <div className="mt-1">
                        <ReplacementGuaranteeTag compact />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {job.status !== 'open' ? (
                      <button
                        type="button"
                        onClick={() => handleToggleJob(job, 'open')}
                        className="px-2.5 py-1 text-xs font-medium text-[var(--green-text)] bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded"
                      >
                        Open
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleJob(job, 'paused')}
                        className="px-2.5 py-1 text-xs font-medium text-[var(--amber)] bg-[var(--amber-tint)] border border-[var(--amber)]/40 rounded"
                      >
                        Pause
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                Registered Digital Resumes ({resumes.length})
              </h3>
            </div>
            <div className="divide-y divide-[var(--border)] max-h-[500px] overflow-y-auto">
              {resumes.map((res) => (
                <div key={res.candidateId} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-[var(--text)] truncate">
                        {res.fullName || res.maskedName || res.resumeCode}
                      </p>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">{res.resumeCode}</span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] truncate">
                      {res.primaryTrade} · {res.experienceYears} yrs · {res.city}
                    </p>
                  </div>
                  <VerifiedTrustBadge state={res.verifiedBadge} label="Verified" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* Tab 6: Reviews & Trust Audit                                        */}
      {/* =================================================================== */}
      {activeTab === 'reviews' && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-[var(--blue-text)]" />
              Verified Placement Reviews Audit ({reviews.length})
            </h3>
          </div>
          {reviews.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--text-muted)]">
              No post-hire reviews submitted yet.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {reviews.map((rev) => (
                <div key={rev.id} className="p-5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[var(--text)]">
                      {rev.reviewerName}{' '}
                      <span className="text-xs font-normal text-[var(--text-muted)]">
                        ({rev.reviewerRole}) reviewed
                      </span>{' '}
                      {rev.targetName}{' '}
                      <span className="text-xs font-normal text-[var(--text-muted)]">
                        ({rev.targetRole})
                      </span>
                    </p>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text)] tabular-nums">
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                      {rev.rating.toFixed(1)} · Punctuality {rev.punctualityRating}/5 · Safety/Skill{' '}
                      {rev.skillOrWorkplaceRating}/5
                    </span>
                  </div>
                  <p className="text-sm text-[var(--text)]">{rev.comment}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* Tab 7: Google Workspace Hub                                         */}
      {/* =================================================================== */}
      {activeTab === 'workspace' && (
        <WorkspaceHub
          userId={userId}
          userEmail={userEmail}
          userName={userName}
          role="admin"
        />
      )}

      {/* =================================================================== */}
      {/* Tab 8: Google Maps Workforce Explorer                               */}
      {/* =================================================================== */}
      {activeTab === 'map' && (
        <WorkforceMapView
          role="admin"
          jobs={jobs}
          resumes={resumes}
        />
      )}

      {/* =================================================================== */}
      {/* Tab 9: AI Studio Tools                                              */}
      {/* =================================================================== */}
      {activeTab === 'ai' && (
        <AiStudioHub
          role="admin"
          userName={userName}
          jobs={jobs}
          resumes={resumes}
          applications={applications}
          replacements={replacements}
        />
      )}

      {/* =================================================================== */}
      {/* Tab 10: Support Operations & SLA Desk                               */}
      {/* =================================================================== */}
      {activeTab === 'support' && (
        <AdminSupportTab
          tickets={tickets}
          ticketMessages={ticketMessages}
          unifiedTickets={unifiedTickets}
          chatSessions={chatSessions}
          chatMessages={chatMessages}
          callbacks={callbacks}
          supportFeedbacks={supportFeedbacks}
          kbArticles={kbArticles}
          admins={admins}
          users={users}
          resumes={resumes}
          employers={employers}
          auditLogs={auditLogs}
          adminRole={adminRole}
          userId={userId}
          userEmail={userEmail}
          userName={userName}
        />
      )}

      {/* =================================================================== */}
      {/* Tab 11: Payments, Invoices, Plans & Coupons                         */}
      {/* =================================================================== */}
      {activeTab === 'payments' && (
        <AdminPaymentsTab
          payments={payments}
          plans={plans}
          coupons={coupons}
          employers={employers}
          entitlements={entitlements}
          creditLedger={creditLedger}
          refundRequests={refundRequests}
          hiringBriefs={hiringBriefs}
          auditLogs={auditLogs}
          adminRole={adminRole}
          userId={userId}
          userEmail={userEmail}
          userName={userName}
        />
      )}

      {/* =================================================================== */}
      {/* Tab 12: Campaigns Builder & Results                                 */}
      {/* =================================================================== */}
      {activeTab === 'campaigns' && (
        <AdminCampaignsTab
          campaigns={campaigns}
          segments={segments}
          users={users}
          resumes={resumes}
          employers={employers}
          auditLogs={auditLogs}
          adminRole={adminRole}
          userId={userId}
          userEmail={userEmail}
          userName={userName}
        />
      )}

      {/* Confirmation Dialog for Deleting an Employee */}
      {pendingDeleteEmployee && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-employee-dialog-title"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-md w-full p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[var(--danger-tint)] border border-[var(--danger)]/40 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4 text-[var(--danger)]" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3
                  id="delete-employee-dialog-title"
                  className="font-display text-sm font-bold text-[var(--text)]"
                >
                  Delete {pendingDeleteEmployee.fullName || pendingDeleteEmployee.maskedName || pendingDeleteEmployee.resumeCode} ({pendingDeleteEmployee.resumeCode})? This
                  cannot be undone.
                </h3>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  This will permanently delete the employee&apos;s digital resume along with any
                  linked user account and job applications for this person.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                disabled={deletingEmployee}
                onClick={() => setPendingDeleteEmployee(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] disabled:opacity-50 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingEmployee}
                onClick={handleConfirmDeleteEmployee}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg"
              >
                {deletingEmployee ? 'Deleting...' : 'Delete Employee'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog for Deleting an Employer */}
      {pendingDeleteEmployer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-employer-dialog-title"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-md w-full p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[var(--danger-tint)] border border-[var(--danger)]/40 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4 text-[var(--danger)]" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3
                  id="delete-employer-dialog-title"
                  className="font-display text-sm font-bold text-[var(--text)]"
                >
                  Delete {pendingDeleteEmployer.companyName} ({pendingDeleteEmployer.employerId})?
                  This cannot be undone.
                </h3>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  This will permanently delete the employer&apos;s company profile along with any
                  linked user account, job postings, and job applications for this company.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                disabled={deletingEmployer}
                onClick={() => setPendingDeleteEmployer(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] disabled:opacity-50 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingEmployer}
                onClick={handleConfirmDeleteEmployer}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg"
              >
                {deletingEmployer ? 'Deleting...' : 'Delete Employer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
