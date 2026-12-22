import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  BadgeCheck,
  BarChart3,
  Bell,
  Briefcase,
  CalendarClock,
  CheckCheck,
  ClipboardList,
  CreditCard,
  Database,
  Home,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  PlusSquare,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { AdminDashboard, AdminTab } from './components/AdminDashboard';
import { BubbleThreadLoader } from './components/BubbleThreadFlow';
import { CandidateDashboard, CandidateTab } from './components/CandidateDashboard';
import { EmployerDashboard, EmployerTab } from './components/EmployerDashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoConnectLogo } from './components/GoConnectLogo';
import { LandingPortal } from './components/LandingPortal';
import { LanguageSwitcher } from './components/LanguageSwitcher';
import { OnboardingWizard } from './components/OnboardingWizard';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SlidingTaskBar } from './components/SlidingTaskBar';
import { SupportExternalRequest, SupportHub } from './components/SupportHub';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { isEntitlementActive } from './lib/billingService';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  getAuthHeaders,
  getDocWithRetry,
  handleFirestoreError,
  isTransientFirestoreOfflineError,
  OperationType,
  signInWithBasicGoogle,
  signOutAccount,
} from './lib/firebase';
import {
  detectRegionalLanguage,
  getEmployerCopy,
  getWorkerCopy,
  LANGUAGE_REGIONS,
  SupportedLanguage,
} from './lib/i18n';
import { ThemeProvider, useTheme } from './lib/theme';
import { ADMIN_ROLE_LABELS } from './lib/adminOps';
import {
  ActiveWorkspaceRole,
  AdminRole,
  ApplicationStatus,
  AppNotification,
  DigitalResume,
  EmployerEntitlement,
  JobApplication,
  MessageThread,
  PaymentRecord,
  SupportCallback,
  TaskBarItem,
  UnifiedSupportTicket,
  UserAccount,
  UserPrivateInfo,
  UserRole,
} from './types/hiring';

const WHATSAPP_SUPPORT_NUMBER = '918294505617';

// Filled SVG icons (28px+ on mobile bottom bar & desktop worker sidebar)
function JobsFilledIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M9 3a2 2 0 0 0-2 2v1H4.5A2.5 2.5 0 0 0 2 8.5v3.1a1 1 0 0 0 .55.89l.45.22V18.5A2.5 2.5 0 0 0 5.5 21h13a2.5 2.5 0 0 0 2.5-2.5v-5.79l.45-.22a1 1 0 0 0 .55-.89V8.5A2.5 2.5 0 0 0 19.5 6H17V5a2 2 0 0 0-2-2H9Zm0 3V5h6v1H9Zm3 6.25a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Z" />
    </svg>
  );
}

function ApplicationsFilledIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M9 2a2 2 0 0 0-2 2H5.5A2.5 2.5 0 0 0 3 6.5v13A2.5 2.5 0 0 0 5.5 22h13a2.5 2.5 0 0 0 2.5-2.5v-13A2.5 2.5 0 0 0 18.5 4H17a2 2 0 0 0-2-2H9Zm0 2h6v1.5H9V4Zm-1.25 6.25a1 1 0 0 1 1.4 0l1.1 1.1 3.35-3.35a1 1 0 1 1 1.4 1.4l-4.05 4.05a1 1 0 0 1-1.4 0l-1.8-1.8a1 1 0 0 1 0-1.4Zm.25 6.25h8a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2Z" />
    </svg>
  );
}

function MessagesFilledIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M4 3.5A2.5 2.5 0 0 0 1.5 6v10A2.5 2.5 0 0 0 4 18.5h2.25v2.75a.75.75 0 0 0 1.25.56L11.25 18.5H20a2.5 2.5 0 0 0 2.5-2.5V6A2.5 2.5 0 0 0 20 3.5H4Zm3.5 6.25a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Zm4.5 0a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Zm4.5 0a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Z" />
    </svg>
  );
}

function ProfileFilledIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2.5a4.75 4.75 0 1 0 0 9.5 4.75 4.75 0 0 0 0-9.5Zm0 11.25c-4.38 0-8 2.45-8 5.5 0 1.24 1 2.25 2.25 2.25h11.5c1.24 0 2.25-1 2.25-2.25 0-3.05-3.62-5.5-8-5.5Z" />
    </svg>
  );
}

function getInitialLanguage(): SupportedLanguage {
  try {
    const saved = window.localStorage.getItem('goconnect_lang') as SupportedLanguage | null;
    if (saved && LANGUAGE_REGIONS.some((l) => l.code === saved)) {
      return saved;
    }
  } catch {
    // Ignore storage issues
  }
  return detectRegionalLanguage();
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage issues
  }
}

const EMPLOYER_TAB_PATHS: Record<EmployerTab, string> = {
  dashboard: '/employer/dashboard',
  jobs: '/employer/job-post',
  candidates: '/employer/candidates',
  insights: '/employer/insights-analytics',
  ai: '/employer/ai-tools',
  billing: '/employer/billing-plans',
  support: '/employer/help-tickets',
};

function detectEmployerTabFromUrl(): EmployerTab {
  try {
    const pathname = window.location.pathname.toLowerCase();
    if (pathname.includes('/employer/job-post')) return 'jobs';
    if (pathname.includes('/employer/candidates')) return 'candidates';
    if (
      pathname.includes('/employer/insights-analytics') ||
      pathname.includes('/employer/hiring-insights') ||
      pathname.includes('/employer/analytics')
    ) {
      return 'insights';
    }
    if (pathname.includes('/employer/ai-tools')) return 'ai';
    if (pathname.includes('/employer/billing-plans')) return 'billing';
    if (pathname.includes('/employer/help-tickets')) return 'support';
  } catch {
    // Ignore malformed URLs
  }
  return 'dashboard';
}

function detectInsightsSubTabFromUrl(): 'insights' | 'analytics' {
  try {
    const pathname = window.location.pathname.toLowerCase();
    if (pathname.includes('/employer/analytics')) return 'analytics';
  } catch {
    // Ignore malformed URLs
  }
  return 'insights';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function detectRequestedPortalFromUrl(): ActiveWorkspaceRole | null {
  try {
    const pathname = window.location.pathname.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    const portalParam = (params.get('portal') || params.get('role') || '').toLowerCase();
    const hash = window.location.hash.toLowerCase();

    if (
      pathname.includes('/admin') ||
      portalParam === 'admin' ||
      hash.includes('admin')
    ) {
      return 'admin';
    }
    if (
      pathname.includes('/employer') ||
      portalParam === 'employer' ||
      hash.includes('employer')
    ) {
      return 'employer';
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

function AppShell() {
  const { syncFromFirestoreProfile } = useTheme();
  const [language, setLanguage] = useState<SupportedLanguage>(getInitialLanguage);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [intendedDomain, setIntendedDomain] = useState<ActiveWorkspaceRole | undefined>(undefined);

  const [profileLoading, setProfileLoading] = useState(false);
  const [profileConnectionError, setProfileConnectionError] = useState(false);
  const [fatalAsyncError, setFatalAsyncError] = useState<Error | null>(null);
  const [profileReloadNonce, setProfileReloadNonce] = useState(0);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<AdminRole>('super_admin');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingRole, setOnboardingRole] = useState<UserRole | undefined>(undefined);
  const [domainNotice, setDomainNotice] = useState<string | null>(null);

  const [activeWorkspace, setActiveWorkspace] = useState<ActiveWorkspaceRole>('candidate');
  const [candidateTab, setCandidateTab] = useState<CandidateTab>('jobs');
  const [employerTab, setEmployerTab] = useState<EmployerTab>(() => detectEmployerTabFromUrl());
  const [employerInsightsSubTab, setEmployerInsightsSubTab] = useState<'insights' | 'analytics'>(() =>
    detectInsightsSubTabFromUrl()
  );
  const [adminTab, setAdminTab] = useState<AdminTab>('analytics');
  const [pendingVerificationCount, setPendingVerificationCount] = useState<number>(0);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  // Worker header notifications & unread badges
  const [workerThreads, setWorkerThreads] = useState<MessageThread[]>([]);
  const [workerNotifications, setWorkerNotifications] = useState<AppNotification[]>([]);
  const [workerApplications, setWorkerApplications] = useState<JobApplication[]>([]);
  const [seenThreadTimestamps, setSeenThreadTimestamps] = useState<Record<string, number>>({});
  const [seenAppStatuses, setSeenAppStatuses] = useState<Record<string, ApplicationStatus> | null>(
    null
  );
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);
  const [markingNotifsRead, setMarkingNotifsRead] = useState(false);
  const notifBellContainerRef = useRef<HTMLDivElement | null>(null);

  // Employer initials avatar menu, settings modal & mobile navigation drawer
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [showEmployerSettings, setShowEmployerSettings] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const avatarMenuRef = useRef<HTMLDivElement | null>(null);

  // Browser Back/Forward page-restore fade transition key
  const [restoreAnimKey, setRestoreAnimKey] = useState(0);

  // Startup loading screen timers (once per session, >=700ms minimum + 400ms fade-out -> unmount)
  const [startupMinElapsed, setStartupMinElapsed] = useState(false);
  const [startupFadingOut, setStartupFadingOut] = useState(false);
  const [startupDismissed, setStartupDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem('goconnect_splash_seen') === '1';
    } catch {
      return false;
    }
  });

  // Global context & scoped summary state for SupportHub + SlidingTaskBar
  const [lastAppError, setLastAppError] = useState('');
  const [supportOpenRequest, setSupportOpenRequest] = useState<SupportExternalRequest | null>(null);
  const [userPhone, setUserPhone] = useState('');
  const [userEntitlement, setUserEntitlement] = useState<EmployerEntitlement | null>(null);
  const [employerApps, setEmployerApps] = useState<JobApplication[]>([]);
  const [employerPayments, setEmployerPayments] = useState<PaymentRecord[]>([]);
  const [workerResume, setWorkerResume] = useState<DigitalResume | null>(null);
  const [myUnifiedTickets, setMyUnifiedTickets] = useState<UnifiedSupportTicket[]>([]);
  const [myCallbacks, setMyCallbacks] = useState<SupportCallback[]>([]);
  const [adminOpenTicketsCount, setAdminOpenTicketsCount] = useState(0);
  const [adminOpenReplacementsCount, setAdminOpenReplacementsCount] = useState(0);
  const [adminOpenCallbacksCount, setAdminOpenCallbacksCount] = useState(0);
  const [adminFailedPaymentsCount, setAdminFailedPaymentsCount] = useState(0);

  const handleLanguageChange = (next: SupportedLanguage) => {
    setLanguage(next);
    try {
      window.localStorage.setItem('goconnect_lang', next);
    } catch {
      // Ignore storage issues
    }
  };

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    const onWindowError = (ev: ErrorEvent) => {
      if (ev.message) setLastAppError(String(ev.message).slice(0, 300));
    };
    const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
      const msg = ev.reason instanceof Error ? ev.reason.message : String(ev.reason || '');
      if (msg) setLastAppError(msg.slice(0, 300));
    };
    const onPageShow = (ev: PageTransitionEvent) => {
      if (ev.persisted) {
        setRestoreAnimKey((k) => k + 1);
      }
    };
    const onPopStateFade = () => {
      setRestoreAnimKey((k) => k + 1);
    };
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('popstate', onPopStateFade);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('popstate', onPopStateFade);
    };
  }, []);

  // Enforce >= 700ms visibility once per session, then 400ms fade-out, then remove loader from DOM
  useEffect(() => {
    if (startupDismissed) return undefined;
    const minTimer = window.setTimeout(() => setStartupMinElapsed(true), 700);
    return () => window.clearTimeout(minTimer);
  }, [startupDismissed]);

  useEffect(() => {
    if (startupDismissed) return;
    if (startupMinElapsed && authReady && !profileLoading) {
      try {
        window.sessionStorage.setItem('goconnect_splash_seen', '1');
      } catch {
        // Ignore storage restrictions
      }
      setStartupFadingOut(true);
      const fadeTimer = window.setTimeout(() => setStartupDismissed(true), 400);
      return () => window.clearTimeout(fadeTimer);
    }
    return undefined;
  }, [startupDismissed, startupMinElapsed, authReady, profileLoading]);

  useEffect(() => {
    const handleAvatarOutside = (event: MouseEvent) => {
      if (avatarMenuRef.current && !avatarMenuRef.current.contains(event.target as Node)) {
        setAvatarMenuOpen(false);
      }
    };
    if (avatarMenuOpen) {
      document.addEventListener('mousedown', handleAvatarOutside);
    }
    return () => document.removeEventListener('mousedown', handleAvatarOutside);
  }, [avatarMenuOpen]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        notifBellContainerRef.current &&
        !notifBellContainerRef.current.contains(event.target as Node)
      ) {
        setNotifPopoverOpen(false);
      }
    };
    if (notifPopoverOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [notifPopoverOpen]);

  // Close mobile nav drawer on Escape and lock body scroll while open
  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [activeWorkspace, employerTab, adminTab, candidateTab]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Authoritative role resolution from Firestore profile + Firebase custom claims + server verify
  useEffect(() => {
    if (!authReady || !user) {
      setUserAccount(null);
      setIsAdmin(false);
      setProfileLoading(false);
      syncFromFirestoreProfile(null, undefined, false);
      return;
    }

    let cancelled = false;
    setProfileLoading(true);
    setProfileConnectionError(false);
    setFatalAsyncError(null);
    setDomainNotice(null);

    async function loadUserState() {
      if (!user) return;
      try {
        const [tokenResult, userSnap] = await Promise.all([
          user.getIdTokenResult(),
          getDocWithRetry(doc(db, 'users', user.uid)),
        ]);

        const claims = tokenResult.claims as Record<string, unknown>;
        const claimsRole = typeof claims.role === 'string' ? claims.role : null;
        const claimsAdmin = claims.admin === true || claimsRole === 'admin';

        let adminFlag =
          claimsAdmin || (user.email === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified === true);
        let resolvedAdminRole: AdminRole =
          claims.adminRole === 'support_agent' || claims.adminRole === 'finance'
            ? claims.adminRole
            : 'super_admin';

        if (!adminFlag) {
          try {
            const adminSnap = await getDocWithRetry(doc(db, 'admins', user.uid), 1);
            if (adminSnap.exists()) {
              adminFlag = true;
              const rawRole = (adminSnap.data() as { adminRole?: AdminRole }).adminRole;
              resolvedAdminRole =
                rawRole === 'support_agent' || rawRole === 'finance' ? rawRole : 'super_admin';
            }
          } catch {
            // Non-admin user
          }
        }

        // Cross-verify role with server endpoint (non-blocking if offline)
        try {
          const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
          const serverRes = await fetch('/api/auth/verify-role', {
            method: 'POST',
            headers,
          });
          if (serverRes.ok) {
            const verified = (await serverRes.json()) as {
              isAdmin?: boolean;
              adminRole?: AdminRole;
            };
            if (typeof verified.isAdmin === 'boolean') {
              adminFlag = verified.isAdmin;
            }
            if (
              verified.adminRole === 'support_agent' ||
              verified.adminRole === 'finance' ||
              verified.adminRole === 'super_admin'
            ) {
              resolvedAdminRole = verified.adminRole;
            }
          }
        } catch {
          // Keep verified client claims/Firestore role if network check skips
        }

        if (cancelled) return;
        setIsAdmin(adminFlag);
        setAdminRole(resolvedAdminRole);

        if (intendedDomain === 'admin' && !adminFlag) {
          setDomainNotice(
            'Administrator access is restricted to verified platform admins.'
          );
        }

        if (userSnap.exists()) {
          const acct = userSnap.data() as UserAccount;
          const authoritativeRole: UserRole =
            acct.role === 'employer' || claimsRole === 'employer' ? 'employer' : 'candidate';
          const normalizedAcct: UserAccount = { ...acct, role: authoritativeRole };
          setUserAccount(normalizedAcct);
          syncFromFirestoreProfile(user.uid, acct.themePref, true);

          if (adminFlag) {
            setActiveWorkspace(intendedDomain ?? 'admin');
          } else {
            setActiveWorkspace(authoritativeRole);
            if (intendedDomain && intendedDomain !== authoritativeRole && intendedDomain !== 'admin') {
              setDomainNotice(
                authoritativeRole === 'candidate'
                  ? 'Your account is registered as an Employee. Employer and Admin screens are restricted.'
                  : 'Your account is registered as an Employer. Opening your Employer portal.'
              );
            }
          }
          setShowOnboarding(false);
        } else {
          setUserAccount(null);
          syncFromFirestoreProfile(user.uid, undefined, false);
          if (adminFlag) {
            setActiveWorkspace(intendedDomain ?? 'admin');
            setShowOnboarding(false);
          } else {
            setOnboardingRole(
              intendedDomain === 'candidate' || intendedDomain === 'employer'
                ? intendedDomain
                : undefined
            );
            setShowOnboarding(true);
          }
        }
      } catch (error) {
        if (cancelled) return;
        if (isTransientFirestoreOfflineError(error)) {
          setProfileConnectionError(true);
        } else {
          try {
            handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
          } catch (formattedError) {
            setFatalAsyncError(
              formattedError instanceof Error
                ? formattedError
                : new Error(String(formattedError))
            );
          }
        }
      } finally {
        if (!cancelled) {
          setProfileLoading(false);
        }
      }
    }

    loadUserState();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, intendedDomain, profileReloadNonce, syncFromFirestoreProfile]);

  // Strict effective workspace lock (workers can NEVER render employer or admin even via local state tampering)
  const effectiveWorkspace: ActiveWorkspaceRole = useMemo(() => {
    if (isAdmin) return activeWorkspace;
    if (userAccount?.role === 'employer') return 'employer';
    return 'candidate';
  }, [isAdmin, activeWorkspace, userAccount]);

  // Guard URL path/query/hash tampering & keep Employer tab routes synchronized
  useEffect(() => {
    if (!authReady || !user || profileLoading) return;

    const enforceAndSyncRoutes = () => {
      const urlRequested = detectRequestedPortalFromUrl();
      if (urlRequested) {
        const allowed =
          isAdmin ||
          (urlRequested === 'employer' && userAccount?.role === 'employer');

        if (!allowed) {
          try {
            window.history.replaceState(null, '', '/');
          } catch {
            // Ignore history errors
          }
          setDomainNotice(getWorkerCopy(language).accessDeniedWorker);
          return;
        }
      }

      if (effectiveWorkspace === 'employer' && window.location.pathname.toLowerCase().includes('/employer')) {
        setEmployerTab(detectEmployerTabFromUrl());
        setEmployerInsightsSubTab(detectInsightsSubTabFromUrl());
      }
    };

    enforceAndSyncRoutes();
    window.addEventListener('popstate', enforceAndSyncRoutes);
    window.addEventListener('hashchange', enforceAndSyncRoutes);
    return () => {
      window.removeEventListener('popstate', enforceAndSyncRoutes);
      window.removeEventListener('hashchange', enforceAndSyncRoutes);
    };
  }, [authReady, user, profileLoading, isAdmin, userAccount, language, effectiveWorkspace]);

  const navigateEmployerTab = useCallback((nextTab: EmployerTab) => {
    setEmployerTab(nextTab);
    const targetPath = EMPLOYER_TAB_PATHS[nextTab];
    try {
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ employerTab: nextTab }, '', targetPath);
      }
    } catch {
      // Ignore history pushState restrictions
    }
  }, []);

  const handleEmployerSupportRequest = useCallback(
    (req: Omit<SupportExternalRequest, 'nonce'>) => {
      setSupportOpenRequest({ ...req, nonce: Date.now() });
      navigateEmployerTab('support');
    },
    [navigateEmployerTab]
  );

  useEffect(() => {
    if (!authReady || !user || profileLoading || showOnboarding) return;
    if (effectiveWorkspace !== 'employer') return;
    const expectedPath = EMPLOYER_TAB_PATHS[employerTab];
    try {
      if (!window.location.pathname.toLowerCase().startsWith('/employer')) {
        window.history.replaceState({ employerTab }, '', expectedPath);
      }
    } catch {
      // Ignore history replaceState restrictions
    }
  }, [authReady, user, profileLoading, showOnboarding, effectiveWorkspace, employerTab]);

  // Lightweight, quota-efficient live session presence tracker (no polling)
  const lastPresenceRef = useRef<{
    at: number;
    workspace: string;
    section: string;
    status: 'online' | 'offline';
  } | null>(null);
  const presenceInitializedUidsRef = useRef<Set<string>>(new Set());
  const currentPresenceSection =
    effectiveWorkspace === 'admin'
      ? adminTab
      : effectiveWorkspace === 'employer'
        ? employerTab
        : candidateTab;

  const syncUserPresence = useCallback(
    async (status: 'online' | 'offline', force = false) => {
      if (!authReady || !user || !user.emailVerified || profileLoading || showOnboarding) return;
      if (!userAccount && !isAdmin) return;

      const now = Date.now();
      const prev = lastPresenceRef.current;
      const safeSection = (currentPresenceSection || 'jobs').slice(0, 40);
      const workspaceChanged = !prev || prev.workspace !== effectiveWorkspace;
      const sectionChanged = !prev || prev.section !== safeSection;
      const statusChanged = !prev || prev.status !== status;

      if (
        !force &&
        status === 'online' &&
        prev &&
        !workspaceChanged &&
        !sectionChanged &&
        !statusChanged &&
        now - prev.at < 45_000
      ) {
        return;
      }

      lastPresenceRef.current = {
        at: now,
        workspace: effectiveWorkspace,
        section: safeSection,
        status,
      };

      const rawName = (userAccount?.displayName || user.displayName || 'GoConnect User').trim();
      const safeDisplayName = (rawName.length >= 2 ? rawName : 'GoConnect User').slice(0, 100);
      const presenceRole: ActiveWorkspaceRole = isAdmin
        ? 'admin'
        : userAccount?.role === 'employer'
          ? 'employer'
          : 'candidate';
      const presenceRef = doc(db, 'presence', user.uid);

      const updatePayload = {
        displayName: safeDisplayName,
        role: presenceRole,
        activeWorkspace: effectiveWorkspace,
        currentSection: safeSection,
        status,
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const createPayload = {
        uid: user.uid,
        ...updatePayload,
        createdAt: serverTimestamp(),
      };

      try {
        if (!presenceInitializedUidsRef.current.has(user.uid)) {
          const existingSnap = await getDoc(presenceRef);
          if (!existingSnap.exists()) {
            await setDoc(presenceRef, createPayload);
            presenceInitializedUidsRef.current.add(user.uid);
            return;
          }
          presenceInitializedUidsRef.current.add(user.uid);
        }

        await updateDoc(presenceRef, updatePayload);
      } catch (err) {
        const code = (err as { code?: unknown })?.code;
        if (code === 'not-found' || code === 'permission-denied') {
          try {
            await setDoc(presenceRef, createPayload);
            presenceInitializedUidsRef.current.add(user.uid);
            return;
          } catch {
            // Non-blocking presence write
          }
        }
        lastPresenceRef.current = null;
      }
    },
    [
      authReady,
      user,
      profileLoading,
      showOnboarding,
      userAccount,
      isAdmin,
      effectiveWorkspace,
      currentPresenceSection,
    ]
  );

  useEffect(() => {
    if (!authReady || !user || profileLoading || showOnboarding) {
      lastPresenceRef.current = null;
      if (!user) {
        presenceInitializedUidsRef.current.clear();
      }
      return;
    }
    if (!userAccount && !isAdmin) return;

    void syncUserPresence('online');

    const heartbeatTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncUserPresence('online', true);
      }
    }, 240_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const prev = lastPresenceRef.current;
        if (!prev || prev.status === 'offline' || Date.now() - prev.at >= 60_000) {
          void syncUserPresence('online', true);
        }
      }
    };

    const handlePageShow = (ev: PageTransitionEvent) => {
      const prev = lastPresenceRef.current;
      if (ev.persisted || !prev || prev.status === 'offline') {
        void syncUserPresence('online', true);
      }
    };

    const handlePageHide = () => {
      void syncUserPresence('offline', true);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [authReady, user, profileLoading, showOnboarding, userAccount, isAdmin, syncUserPresence]);

  // Load persisted seen-states for worker badges when user changes
  useEffect(() => {
    if (!user) {
      setSeenThreadTimestamps({});
      setSeenAppStatuses(null);
      return;
    }
    setSeenThreadTimestamps(readJsonStorage<Record<string, number>>(`gc_seen_threads_${user.uid}`, {}));
    setSeenAppStatuses(
      readJsonStorage<Record<string, ApplicationStatus> | null>(
        `gc_seen_app_statuses_${user.uid}`,
        null
      )
    );
  }, [user]);

  // Live worker listeners for Messages unread count & Application status-change dot
  useEffect(() => {
    if (!user || showOnboarding || effectiveWorkspace !== 'candidate') {
      setWorkerThreads([]);
      setWorkerNotifications([]);
      setWorkerApplications([]);
      return;
    }

    const unsubThreads = onSnapshot(
      query(collection(db, 'threads'), where('candidateId', '==', user.uid), limit(40)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as MessageThread);
        setWorkerThreads(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'threads')
    );

    const unsubNotifs = onSnapshot(
      query(collection(db, 'notifications'), where('recipientId', '==', user.uid), limit(30)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AppNotification);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setWorkerNotifications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    const unsubApps = onSnapshot(
      query(collection(db, 'applications'), where('candidateId', '==', user.uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication);
        list.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
        setWorkerApplications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'applications')
    );

    return () => {
      unsubThreads();
      unsubNotifs();
      unsubApps();
    };
  }, [user, showOnboarding, effectiveWorkspace]);

  // Scoped lightweight listeners for SupportHub & SlidingTaskBar (candidate, employer, and admin)
  useEffect(() => {
    if (!user || !user.emailVerified || showOnboarding) {
      setUserPhone('');
      setMyUnifiedTickets([]);
      setMyCallbacks([]);
      setUserEntitlement(null);
      setEmployerApps([]);
      setEmployerPayments([]);
      setWorkerResume(null);
      setAdminOpenTicketsCount(0);
      setAdminOpenReplacementsCount(0);
      setAdminOpenCallbacksCount(0);
      setAdminFailedPaymentsCount(0);
      return;
    }

    if (effectiveWorkspace === 'admin' && isAdmin) {
      setUserPhone('');
      setMyUnifiedTickets([]);
      setMyCallbacks([]);
      setUserEntitlement(null);
      setEmployerApps([]);
      setEmployerPayments([]);
      setWorkerResume(null);

      let unifiedOpen = 0;
      let opsOpen = 0;
      const syncTicketCount = () => setAdminOpenTicketsCount(unifiedOpen + opsOpen);

      const unsubAdminUnified = onSnapshot(
        query(collection(db, 'supportTickets'), limit(150)),
        (snap) => {
          unifiedOpen = snap.docs.filter((d) => d.data()?.status !== 'resolved').length;
          syncTicketCount();
        },
        () => {}
      );
      const unsubAdminOps = onSnapshot(
        query(collection(db, 'tickets'), limit(150)),
        (snap) => {
          opsOpen = snap.docs.filter((d) => d.data()?.status !== 'resolved').length;
          syncTicketCount();
        },
        () => {}
      );
      const unsubAdminRepl = onSnapshot(
        query(collection(db, 'replacements'), where('status', '==', 'open'), limit(50)),
        (snap) => setAdminOpenReplacementsCount(snap.size),
        () => {}
      );
      const unsubAdminCb = onSnapshot(
        query(collection(db, 'callbacks'), limit(80)),
        (snap) => {
          setAdminOpenCallbacksCount(
            snap.docs.filter((d) => {
              const s = d.data()?.status;
              return s === 'scheduled' || s === 'rescheduled';
            }).length
          );
        },
        () => {}
      );
      const unsubAdminPay = onSnapshot(
        query(collection(db, 'payments'), where('status', '==', 'failed'), limit(40)),
        (snap) => setAdminFailedPaymentsCount(snap.size),
        () => {}
      );

      return () => {
        unsubAdminUnified();
        unsubAdminOps();
        unsubAdminRepl();
        unsubAdminCb();
        unsubAdminPay();
      };
    }

    const unsubPriv = onSnapshot(
      doc(db, 'users', user.uid, 'private', 'info'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserPrivateInfo;
          setUserPhone(data.phone || '');
        }
      },
      () => {}
    );

    const unsubTickets = onSnapshot(
      query(collection(db, 'supportTickets'), where('uid', '==', user.uid), limit(30)),
      (snap) => {
        setMyUnifiedTickets(
          snap.docs.map((d) => ({ id: d.id, ...d.data() }) as UnifiedSupportTicket)
        );
      },
      () => {}
    );

    const unsubCallbacks = onSnapshot(
      query(collection(db, 'callbacks'), where('uid', '==', user.uid), limit(20)),
      (snap) => {
        setMyCallbacks(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SupportCallback));
      },
      () => {}
    );

    let unsubEnt: (() => void) | undefined;
    let unsubEmpApps: (() => void) | undefined;
    let unsubEmpPays: (() => void) | undefined;
    let unsubResume: (() => void) | undefined;

    if (effectiveWorkspace === 'employer') {
      unsubEnt = onSnapshot(
        doc(db, 'entitlements', user.uid),
        (snap) => {
          setUserEntitlement(snap.exists() ? (snap.data() as EmployerEntitlement) : null);
        },
        () => {}
      );
      unsubEmpApps = onSnapshot(
        query(collection(db, 'applications'), where('employerId', '==', user.uid), limit(50)),
        (snap) => {
          setEmployerApps(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication));
        },
        () => {}
      );
      unsubEmpPays = onSnapshot(
        query(collection(db, 'payments'), where('employerId', '==', user.uid), limit(25)),
        (snap) => {
          setEmployerPayments(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PaymentRecord));
        },
        () => {}
      );
    } else if (effectiveWorkspace === 'candidate') {
      unsubResume = onSnapshot(
        doc(db, 'resumes', user.uid),
        (snap) => {
          setWorkerResume(snap.exists() ? (snap.data() as DigitalResume) : null);
        },
        () => {}
      );
    }

    return () => {
      unsubPriv();
      unsubTickets();
      unsubCallbacks();
      unsubEnt?.();
      unsubEmpApps?.();
      unsubEmpPays?.();
      unsubResume?.();
    };
  }, [user, showOnboarding, effectiveWorkspace, isAdmin]);

  const markThreadSeen = useCallback(
    (threadId: string) => {
      if (!user) return;
      const matched = workerThreads.find((t) => t.id === threadId);
      const ts = Math.max(Date.now(), matched?.updatedAt?.toMillis?.() ?? 0);
      setSeenThreadTimestamps((prev) => {
        if ((prev[threadId] ?? 0) >= ts) return prev;
        const next = { ...prev, [threadId]: ts };
        writeJsonStorage(`gc_seen_threads_${user.uid}`, next);
        return next;
      });
    },
    [user, workerThreads]
  );

  const markAllWorkerApplicationsSeen = useCallback(() => {
    if (!user) return;
    setSeenAppStatuses((prev) => {
      const next: Record<string, ApplicationStatus> = { ...(prev ?? {}) };
      let changed = prev === null;
      workerApplications.forEach((app) => {
        if (next[app.id] !== app.status) {
          next[app.id] = app.status;
          changed = true;
        }
      });
      if (!changed) return prev;
      writeJsonStorage(`gc_seen_app_statuses_${user.uid}`, next);
      return next;
    });
  }, [user, workerApplications]);

  // Clear unread indicators when user views Messages or My Applications
  useEffect(() => {
    if (!user || effectiveWorkspace !== 'candidate') return;
    if (candidateTab === 'messages' && workerThreads.length > 0) {
      setSeenThreadTimestamps((prev) => {
        const next = { ...prev };
        let dirty = false;
        workerThreads.forEach((thread) => {
          const ts = thread.updatedAt?.toMillis?.() ?? Date.now();
          if (thread.lastSenderId !== user.uid && (next[thread.id] ?? 0) < ts) {
            next[thread.id] = ts;
            dirty = true;
          }
        });
        if (!dirty) return prev;
        writeJsonStorage(`gc_seen_threads_${user.uid}`, next);
        return next;
      });
    }
    if (candidateTab === 'applications' && workerApplications.length > 0) {
      markAllWorkerApplicationsSeen();
    }
  }, [
    user,
    effectiveWorkspace,
    candidateTab,
    workerThreads,
    workerApplications,
    markAllWorkerApplicationsSeen,
  ]);

  const unreadThreadsCount = useMemo(() => {
    if (!user) return 0;
    return workerThreads.filter((thread) => {
      if (!thread.lastSenderId || thread.lastSenderId === user.uid) return false;
      const updatedMs = thread.updatedAt?.toMillis?.() ?? 0;
      const seenMs = seenThreadTimestamps[thread.id] ?? 0;
      return updatedMs > seenMs;
    }).length;
  }, [user, workerThreads, seenThreadTimestamps]);

  const unreadNoticesCount = useMemo(
    () => workerNotifications.filter((n) => !n.read).length,
    [workerNotifications]
  );

  const changedApplications = useMemo(() => {
    return workerApplications.filter((app) => {
      if (seenAppStatuses === null) {
        return app.status !== 'applied';
      }
      const prevStatus = seenAppStatuses[app.id];
      if (!prevStatus) {
        return app.status !== 'applied';
      }
      return prevStatus !== app.status;
    });
  }, [workerApplications, seenAppStatuses]);

  const changedApplicationIds = useMemo(
    () => changedApplications.map((a) => a.id),
    [changedApplications]
  );

  const messagesBadgeCount = unreadThreadsCount + unreadNoticesCount;
  const hasApplicationsStatusDot = changedApplications.length > 0;
  const bellUnreadCount = unreadNoticesCount + changedApplications.length;

  const handleMarkAllBellNotificationsRead = async () => {
    setMarkingNotifsRead(true);
    try {
      const unread = workerNotifications.filter((n) => !n.read);
      if (unread.length > 0) {
        await Promise.all(
          unread.map((n) =>
            updateDoc(doc(db, 'notifications', n.id), {
              read: true,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }
      markAllWorkerApplicationsSeen();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'notifications');
    } finally {
      setMarkingNotifsRead(false);
    }
  };

  const handleSelectDomain = async (domain?: ActiveWorkspaceRole) => {
    setAuthError(null);
    setIntendedDomain(domain);
    setSigningIn(true);
    try {
      await signInWithBasicGoogle();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Sign-in was cancelled. Please try again.');
      } else {
        setAuthError('Unable to sign in right now. Please try again.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await syncUserPresence('offline', true);
    } catch {
      // Proceed with sign-out even if offline
    }
    lastPresenceRef.current = null;
    await signOutAccount();
    setUserAccount(null);
    setIsAdmin(false);
    setShowOnboarding(false);
    setIntendedDomain(undefined);
    setDomainNotice(null);
    setNotifPopoverOpen(false);
  };

  const taskBarItems: TaskBarItem[] = useMemo(() => {
    const items: TaskBarItem[] = [];
    if (effectiveWorkspace === 'employer') {
      const appliedCount = employerApps.filter((a) => a.status === 'applied').length;
      if (appliedCount > 0) {
        items.push({
          id: 'emp_unreviewed',
          domain: 'employer',
          title: `${appliedCount} applicant(s) waiting for review`,
          description: 'Shortlist or reject new workers before they accept competing shifts.',
          urgency: appliedCount >= 5 ? 'critical' : 'high',
          categoryLabel: 'Candidates',
          ctaLabel: 'Review Applicants',
          targetTab: 'candidates',
          badgeText: `${appliedCount} new`,
        });
      }
      const interviewCount = employerApps.filter((a) => a.status === 'interview').length;
      if (interviewCount > 0) {
        items.push({
          id: 'emp_interviews',
          domain: 'employer',
          title: `${interviewCount} interview(s) awaiting decision`,
          description: 'Mark candidates Hired to start their 30-day free replacement cover.',
          urgency: 'high',
          categoryLabel: 'Interviews',
          ctaLabel: 'Open Candidates',
          targetTab: 'candidates',
          badgeText: `${interviewCount}`,
        });
      }
      const unlocksLeft = userEntitlement?.cvUnlocksRemaining ?? 0;
      const walletLeft = userEntitlement?.creditsBalance ?? 0;
      if (unlocksLeft < 2 && walletLeft < 250) {
        items.push({
          id: 'emp_low_credits',
          domain: 'employer',
          title: 'Low CV unlock & job credits',
          description: 'Top up your wallet or activate a bundle to unlock verified phone numbers.',
          urgency: 'high',
          categoryLabel: 'Credits',
          ctaLabel: 'Billing & Plans',
          targetTab: 'billing',
          badgeText: `₹${walletLeft}`,
        });
      }
      const failedPay = employerPayments.filter((p) => p.status === 'failed' || p.status === 'pending').length;
      if (failedPay > 0) {
        items.push({
          id: 'emp_pending_pay',
          domain: 'employer',
          title: `${failedPay} pending/failed payment(s)`,
          description: 'Retry checkout or contact Finance desk for GST invoice settlement.',
          urgency: 'critical',
          categoryLabel: 'Billing',
          ctaLabel: 'Open Billing',
          targetTab: 'billing',
          badgeText: `${failedPay}`,
        });
      }

      const activeCallbacks = myCallbacks.filter(
        (c) => c.status === 'scheduled' || c.status === 'rescheduled'
      );
      if (activeCallbacks.length > 0) {
        items.push({
          id: 'cb_employer',
          domain: 'employer',
          title: `${activeCallbacks.length} scheduled support callback(s)`,
          description: `Next slot: ${activeCallbacks[0].slotDate} (${activeCallbacks[0].slotWindow})`,
          urgency: 'medium',
          categoryLabel: 'Callback',
          ctaLabel: 'Manage Callbacks',
          targetTab: 'support:callbacks',
        });
      }

      const openTickets = myUnifiedTickets.filter((t) => t.status !== 'resolved');
      if (openTickets.length > 0) {
        items.push({
          id: 'tkt_employer',
          domain: 'employer',
          title: `${openTickets.length} active support ticket(s)`,
          description: `${openTickets[0].ticketCode}: ${openTickets[0].subject}`,
          urgency: openTickets[0].status === 'in_progress' ? 'medium' : 'low',
          categoryLabel: 'Support',
          ctaLabel: 'Track Ticket',
          targetTab: 'support:tickets',
          badgeText: openTickets[0].ticketCode,
        });
      }
    } else if (effectiveWorkspace === 'admin' && isAdmin) {
      if (adminOpenTicketsCount > 0) {
        items.push({
          id: 'adm_open_tickets',
          domain: 'admin',
          title: `${adminOpenTicketsCount} unresolved support ticket(s)`,
          description: 'Review user-raised, AI-escalated, and ops tickets inside Support Desk.',
          urgency: adminOpenTicketsCount >= 3 ? 'critical' : 'high',
          categoryLabel: 'Support Desk',
          ctaLabel: 'Open Support Tab',
          targetTab: 'support',
          badgeText: `${adminOpenTicketsCount}`,
        });
      }
      if (pendingVerificationCount > 0) {
        items.push({
          id: 'adm_kyc_queue',
          domain: 'admin',
          title: `${pendingVerificationCount} pending KYC verification(s)`,
          description: 'Approve or reject worker ID and employer GST submissions.',
          urgency: pendingVerificationCount >= 5 ? 'critical' : 'high',
          categoryLabel: 'Verification',
          ctaLabel: 'Review Queue',
          targetTab: 'verifications',
          badgeText: `${pendingVerificationCount}`,
        });
      }
      if (adminOpenReplacementsCount > 0) {
        items.push({
          id: 'adm_replacements',
          domain: 'admin',
          title: `${adminOpenReplacementsCount} open 30-day replacement claim(s)`,
          description: 'Assign replacement coordinators for ₹0 guarantee claims.',
          urgency: 'high',
          categoryLabel: 'Replacement',
          ctaLabel: 'Replacement Desk',
          targetTab: 'replacements',
          badgeText: `${adminOpenReplacementsCount}`,
        });
      }
      if (adminOpenCallbacksCount > 0) {
        items.push({
          id: 'adm_callbacks',
          domain: 'admin',
          title: `${adminOpenCallbacksCount} scheduled user callback(s)`,
          description: 'Language-matched support specialist calls queued for action.',
          urgency: 'medium',
          categoryLabel: 'Callbacks',
          ctaLabel: 'View Callbacks',
          targetTab: 'support',
          badgeText: `${adminOpenCallbacksCount}`,
        });
      }
      if (adminFailedPaymentsCount > 0) {
        items.push({
          id: 'adm_failed_pay',
          domain: 'admin',
          title: `${adminFailedPaymentsCount} failed payment alert(s)`,
          description: 'Audit checkout retries, webhook logs, or manual credit adjustments.',
          urgency: 'medium',
          categoryLabel: 'Finance',
          ctaLabel: 'Open Payments',
          targetTab: 'payments',
          badgeText: `${adminFailedPaymentsCount}`,
        });
      }
    }

    return items;
  }, [
    effectiveWorkspace,
    isAdmin,
    employerApps,
    userEntitlement,
    employerPayments,
    myCallbacks,
    myUnifiedTickets,
    adminOpenTicketsCount,
    pendingVerificationCount,
    adminOpenReplacementsCount,
    adminOpenCallbacksCount,
    adminFailedPaymentsCount,
  ]);

  const wt = getWorkerCopy(language);
  const et = getEmployerCopy(language);

  if (fatalAsyncError) {
    throw fatalAsyncError;
  }

  const startupOverlay = !startupDismissed ? (
    <div
      className={`fixed inset-0 z-[70] bg-[var(--bg)] flex items-center justify-center p-6 transition-opacity duration-[400ms] motion-reduce:transition-none ${
        startupFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <BubbleThreadLoader
        logo={<GoConnectLogo size="lg" variant="transparent" />}
        label="Connecting workforce"
      />
    </div>
  ) : null;

  if (!authReady || profileLoading) {
    return startupOverlay;
  }

  if (user && profileConnectionError) {
    return (
      <>
        {startupOverlay}
        <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 text-center space-y-4 shadow-sm">
            <GoConnectLogo size="md" />
            <h2 className="font-display text-lg font-bold text-[var(--text)]">
              {wt.connectionUnavailable}
            </h2>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              {wt.connectionRetryDesc}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setProfileReloadNonce((n) => n + 1)}
                className="px-5 py-2.5 min-h-[48px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-xl"
              >
                {wt.retryConnection}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-4 py-2.5 min-h-[48px] text-sm font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-xl"
              >
                {wt.signOut}
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (!user) {
    return (
      <>
        {startupOverlay}
        <LandingPortal
          language={language}
          onChangeLanguage={handleLanguageChange}
          onSelectDomain={handleSelectDomain}
          signingIn={signingIn}
          authError={authError}
        />
      </>
    );
  }

  if (showOnboarding || (!userAccount && !isAdmin)) {
    return (
      <>
        {startupOverlay}
        <OnboardingWizard
          user={user}
          initialRole={onboardingRole}
          onSignOut={handleSignOut}
          onComplete={async (createdRole) => {
            setShowOnboarding(false);
            setActiveWorkspace(createdRole);
            const snap = await getDoc(doc(db, 'users', user.uid));
            if (snap.exists()) {
              const acct = snap.data() as UserAccount;
              setUserAccount(acct);
              syncFromFirestoreProfile(user.uid, acct.themePref, true);
            }
            if (createdRole === 'candidate') {
              setCandidateTab('profile');
            } else {
              navigateEmployerTab('dashboard');
            }
          }}
        />
      </>
    );
  }

  const displayName = userAccount?.displayName || user.displayName || 'Workspace User';
  const userInitials = getInitials(displayName);

  const workerNavItems: {
    id: CandidateTab;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'jobs', label: wt.navJobs, Icon: JobsFilledIcon },
    { id: 'applications', label: wt.navApplications, Icon: ApplicationsFilledIcon },
    { id: 'messages', label: wt.navMessages, Icon: MessagesFilledIcon },
    { id: 'profile', label: wt.navProfile, Icon: ProfileFilledIcon },
  ];

  const employerNav: {
    id: EmployerTab;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'dashboard', label: et.navDashboard, Icon: LayoutDashboard },
    { id: 'jobs', label: et.navJobs, Icon: Briefcase },
    { id: 'candidates', label: et.navCandidates, Icon: Users },
    { id: 'insights', label: et.navInsights, Icon: TrendingUp },
    { id: 'ai', label: et.navAi, Icon: Sparkles },
    { id: 'billing', label: et.navBillingPlans, Icon: CreditCard },
    { id: 'support', label: et.navHelpTickets, Icon: LifeBuoy },
  ];

  const adminNav: {
    id: AdminTab;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'analytics', label: 'BI Analytics', Icon: BarChart3 },
    { id: 'database', label: 'Database Hub', Icon: Database },
    { id: 'verifications', label: 'Verification Queue', Icon: BadgeCheck },
    { id: 'replacements', label: 'Replacement Desk', Icon: ShieldCheck },
    { id: 'support', label: 'Support', Icon: LifeBuoy },
    { id: 'payments', label: 'Payments', Icon: CreditCard },
    { id: 'campaigns', label: 'Campaigns', Icon: Megaphone },
    { id: 'oversight', label: 'Jobs & Resumes', Icon: Users },
    { id: 'reviews', label: 'Reviews Audit', Icon: ShieldAlert },
    { id: 'map', label: 'Workforce Map', Icon: MapPin },
    { id: 'ai', label: 'AI Tools', Icon: Sparkles },
    { id: 'workspace', label: 'Google Workspace', Icon: CalendarClock },
  ];

  const workspaceTitle =
    effectiveWorkspace === 'admin'
      ? 'Administrator Console'
      : effectiveWorkspace === 'employer'
        ? et.portalTitle
        : wt.portalTitle;

  const currentSubLabel =
    effectiveWorkspace === 'candidate'
      ? workerNavItems.find((i) => i.id === candidateTab)?.label ?? wt.navJobs
      : effectiveWorkspace === 'employer'
        ? employerTab === 'dashboard'
          ? et.subDashboard
          : employerTab === 'jobs'
            ? et.subJobs
            : employerTab === 'candidates'
              ? et.subCandidates
              : employerTab === 'insights'
                ? et.subInsights
                : employerTab === 'ai'
                  ? et.subAi
                  : employerTab === 'billing'
                    ? et.subBillingPlans
                    : et.subHelpTickets
        : adminTab === 'analytics'
          ? 'BI Analytics'
          : adminTab === 'database'
            ? 'Database Hub'
            : adminTab === 'verifications'
              ? 'Verification Queue'
              : adminTab === 'replacements'
                ? 'Replacement Desk'
                : adminTab === 'support'
                  ? 'Support'
                  : adminTab === 'payments'
                    ? 'Payments'
                    : adminTab === 'campaigns'
                      ? 'Campaigns'
                      : adminTab === 'oversight'
                        ? 'Jobs & Resumes'
                        : adminTab === 'map'
                          ? 'Workforce Map'
                          : adminTab === 'ai'
                            ? 'AI Tools'
                            : adminTab === 'workspace'
                              ? 'Google Workspace'
                              : 'Reviews Audit';

  return (
    <div
      key={`shell-${restoreAnimKey}`}
      className={`min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] flex flex-col overflow-x-clip ${
        restoreAnimKey > 0 ? 'page-restore-fade' : ''
      }`}
    >
      {startupOverlay}
      {mapsQuotaExceeded && (
        <div className="bg-[var(--amber-tint)] border-b border-[var(--amber)] text-[var(--text)] px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-[var(--amber)]"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Admin-Only Panel Switcher Bar (visible ONLY to Admin accounts across all panels) */}
      {isAdmin && (
        <div
          className="bg-[var(--surface-2)] text-[var(--text)] px-3 sm:px-6 py-2 text-xs flex flex-wrap items-center justify-between gap-2 z-50 border-b border-[var(--border)]"
          aria-label="Admin Panel Switcher"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Wrench className="w-3.5 h-3.5 text-[var(--green-text)] shrink-0" aria-hidden="true" />
            <span>
              Admin Access:{' '}
              <strong className="text-[var(--text)]">
                {effectiveWorkspace === 'admin'
                  ? 'Admin Console'
                  : effectiveWorkspace === 'employer'
                    ? 'Employer Panel'
                    : 'Employee Panel'}
              </strong>
            </span>
          </span>
          <div className="inline-flex items-center gap-1 bg-[var(--surface)] border border-[var(--border)] p-0.5 rounded-lg">
            {(
              [
                { id: 'admin', label: 'Admin' },
                { id: 'employer', label: 'Employer' },
                { id: 'candidate', label: 'Employee' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setActiveWorkspace(opt.id)}
                className={`px-3 py-1.5 min-h-[32px] text-xs font-bold rounded-md transition-colors ${
                  effectiveWorkspace === opt.id
                    ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row">
        {/* ================================================================ */}
        {/* Worker Desktop Left Sidebar (hidden on mobile; bottom nav used)  */}
        {/* ================================================================ */}
        {effectiveWorkspace === 'candidate' && (
          <aside className="hidden lg:flex lg:flex-col lg:w-72 bg-[var(--surface)] border-r border-[var(--border)] justify-between shrink-0 lg:sticky lg:top-0 lg:h-screen">
            <div className="p-5 space-y-6">
              <div>
                <GoConnectLogo size="md" animated reloadOnClick />
                <p className="text-xs font-semibold text-[var(--text-muted)] mt-1.5">{wt.portalTitle}</p>
              </div>

              <nav className="flex flex-col gap-2" aria-label="Employee Navigation">
                {workerNavItems.map(({ id, label, Icon }) => {
                  const isActive = candidateTab === id;
                  const showMsgBadge = id === 'messages' && messagesBadgeCount > 0;
                  const showAppDot = id === 'applications' && hasApplicationsStatusDot;

                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCandidateTab(id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`min-h-[58px] w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl text-base font-bold transition-colors border ${
                        isActive
                          ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)] shadow-sm'
                          : 'text-[var(--text)] bg-[var(--bg)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-3.5 min-w-0">
                        <Icon className="w-7 h-7 shrink-0" />
                        <span className="truncate">{label}</span>
                      </span>

                      {showMsgBadge && (
                        <span className="min-w-[24px] h-6 px-1.5 rounded-full bg-[var(--danger)] text-white text-xs font-bold inline-flex items-center justify-center tabular-nums shrink-0">
                          {messagesBadgeCount > 99 ? '99+' : messagesBadgeCount}
                        </span>
                      )}

                      {showAppDot && (
                        <span
                          className="w-3 h-3 rounded-full bg-[var(--danger)] ring-2 ring-[var(--bg)] shrink-0"
                          aria-label={wt.statusChangedPrefix}
                        />
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="p-4 border-t border-[var(--border)] space-y-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[var(--text)] truncate">{displayName}</p>
                <p className="text-xs text-[var(--text-muted)] truncate">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-3 py-2 text-sm font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-xl"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                {wt.signOut}
              </button>
            </div>
          </aside>
        )}

        {/* ================================================================ */}
        {/* Employer / Admin Desktop Sidebar (mobile uses Drawer + BottomBar)*/}
        {/* ================================================================ */}
        {effectiveWorkspace !== 'candidate' && (
          <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-[var(--surface)] border-r border-[var(--border)] justify-between shrink-0 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto">
            <div className="p-5 space-y-5">
              <div>
                <GoConnectLogo size="md" animated reloadOnClick />
                <p className="text-xs text-[var(--text-muted)] mt-1.5">{workspaceTitle}</p>
              </div>

              <nav className="flex flex-col gap-1" aria-label={effectiveWorkspace === 'admin' ? 'Admin Navigation' : 'Employer Navigation'}>
                {effectiveWorkspace === 'employer' &&
                  employerNav.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigateEmployerTab(id)}
                      className={`flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-xl transition-colors whitespace-nowrap shrink-0 border ${
                        employerTab === id
                          ? 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)] font-semibold'
                          : 'text-[var(--text-muted)] border-transparent font-medium hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}

                {effectiveWorkspace === 'admin' &&
                  isAdmin &&
                  adminNav.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAdminTab(id)}
                      className={`flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-xl transition-colors whitespace-nowrap shrink-0 border ${
                        adminTab === id
                          ? 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)] font-semibold'
                          : 'text-[var(--text-muted)] border-transparent font-medium hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{label}</span>
                      </span>
                      {id === 'verifications' && (
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            pendingVerificationCount === 0
                              ? 'text-[var(--green-text)]'
                              : 'text-[var(--amber)]'
                          }`}
                        >
                          {pendingVerificationCount}
                        </span>
                      )}
                    </button>
                  ))}
              </nav>
            </div>

            {effectiveWorkspace === 'admin' && (
              <div className="p-4 border-t border-[var(--border)] space-y-3">
                <LanguageSwitcher
                  language={language}
                  onChange={handleLanguageChange}
                  direction="up"
                  align="left"
                  fullWidth
                  ariaLabel={wt.languageLabel}
                />

                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text)] truncate">{displayName}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">{user.email}</p>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  {wt.signOut}
                </button>
              </div>
            )}
          </aside>
        )}

        {/* ================================================================ */}
        {/* Mobile Slide-Over Navigation Drawer (Employer & Admin)           */}
        {/* ================================================================ */}
        <AnimatePresence>
          {effectiveWorkspace !== 'candidate' && mobileMenuOpen && (
            <div className="lg:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Navigation menu">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
                onClick={() => setMobileMenuOpen(false)}
                aria-hidden="true"
              />
              <motion.aside
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="relative z-10 w-[82vw] max-w-[300px] h-[100dvh] bg-[var(--surface)] border-r border-[var(--border)] shadow-2xl flex flex-col justify-between overflow-hidden"
              >
                <div className="px-4 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <GoConnectLogo size="sm" animated reloadOnClick />
                    <p className="text-[11px] font-medium text-[var(--text-muted)] truncate mt-0.5">
                      {workspaceTitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close navigation menu"
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-11 h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center justify-center shrink-0"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>

                <nav className="flex-1 overflow-y-auto p-3 space-y-1">
                  {effectiveWorkspace === 'employer' &&
                    employerNav.map(({ id, label, Icon }) => {
                      const active = employerTab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-current={active ? 'page' : undefined}
                          onClick={() => {
                            navigateEmployerTab(id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full min-h-[48px] flex items-center gap-3 px-3.5 py-2.5 text-sm rounded-xl border transition-colors ${
                            active
                              ? 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)] font-bold'
                              : 'text-[var(--text)] border-transparent font-medium hover:bg-[var(--surface-2)]'
                          }`}
                        >
                          <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}

                  {effectiveWorkspace === 'admin' &&
                    isAdmin &&
                    adminNav.map(({ id, label, Icon }) => {
                      const active = adminTab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-current={active ? 'page' : undefined}
                          onClick={() => {
                            setAdminTab(id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full min-h-[48px] flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm rounded-xl border transition-colors ${
                            active
                              ? 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)] font-bold'
                              : 'text-[var(--text)] border-transparent font-medium hover:bg-[var(--surface-2)]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-3 min-w-0">
                            <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{label}</span>
                          </span>
                          {id === 'verifications' && (
                            <span
                              className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                                pendingVerificationCount === 0
                                  ? 'text-[var(--green-text)]'
                                  : 'text-[var(--amber)]'
                              }`}
                            >
                              {pendingVerificationCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                </nav>

                <div className="p-3.5 border-t border-[var(--border)] bg-[var(--surface-2)]/60 space-y-2.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] shrink-0">
                  <div className="space-y-2">
                    <ThemeSwitcher language={language} showBilingualLabels />
                    <LanguageSwitcher
                      language={language}
                      onChange={handleLanguageChange}
                      direction="up"
                      align="left"
                      fullWidth
                      ariaLabel={wt.languageLabel}
                    />
                  </div>
                  <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[var(--text)] truncate">{displayName}</p>
                      {user.email && (
                        <p className="text-[11px] text-[var(--text-muted)] truncate">{user.email}</p>
                      )}
                    </div>
                    <PWAInstallButton compact />
                  </div>
                  {effectiveWorkspace === 'employer' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setShowEmployerSettings(true);
                      }}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-xl"
                    >
                      <Settings className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
                      Settings
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void handleSignOut();
                    }}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold text-[var(--danger)] bg-[var(--bg)] border border-[var(--danger)]/35 rounded-xl"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    {wt.signOut}
                  </button>
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        {/* ================================================================ */}
        {/* Main Content Area + Sticky Header                                */}
        {/* ================================================================ */}
        <div className="flex-1 flex flex-col min-w-0">
          {effectiveWorkspace === 'candidate' ? (
            <header className="sticky top-0 z-30 h-[52px] lg:h-auto bg-[var(--bg)]/95 lg:bg-[var(--surface)] backdrop-blur-md lg:backdrop-blur-none border-b border-[var(--border)]/80 px-3 sm:px-6 lg:py-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="lg:hidden shrink-0">
                  <GoConnectLogo size="sm" animated reloadOnClick />
                </div>
                <div className="hidden lg:flex items-center gap-2 text-sm text-[var(--text-muted)] min-w-0">
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    title="Reload GoConnect"
                    className="font-bold text-[var(--text)] hover:text-[var(--blue-text)] active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                  >
                    GoConnect
                  </button>
                  <span aria-hidden="true">/</span>
                  <span className="truncate font-medium">{wt.portalTitle}</span>
                  <span aria-hidden="true">/</span>
                  <span className="font-bold text-[var(--blue-text)] truncate">{currentSubLabel}</span>
                </div>
              </div>

              <div className="flex items-center gap-0.5 sm:gap-2.5 shrink-0">
                <LanguageSwitcher
                  iconOnlyMobile
                  language={language}
                  onChange={handleLanguageChange}
                  ariaLabel={wt.languageLabel}
                />

                {/* Activity / Notifications Bell */}
                <div ref={notifBellContainerRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setNotifPopoverOpen((prev) => !prev)}
                    aria-label={wt.notificationsTitle}
                    aria-expanded={notifPopoverOpen}
                    className="relative w-10 h-10 sm:min-w-[44px] sm:min-h-[44px] sm:px-2.5 inline-flex items-center justify-center bg-transparent sm:bg-[var(--bg)] hover:bg-[var(--surface-2)] border-0 sm:border sm:border-[var(--border)] text-[var(--text)] rounded-full sm:rounded-xl transition-colors gc-ig-tap"
                  >
                    <Bell className="w-[22px] h-[22px] sm:w-5 sm:h-5" strokeWidth={2} aria-hidden="true" />
                    {bellUnreadCount > 0 && (
                      <span className="absolute top-1 right-1 sm:-top-1.5 sm:-right-1.5 min-w-[16px] h-[16px] sm:min-w-[20px] sm:h-5 px-1 rounded-full bg-[var(--danger)] text-white text-[10px] sm:text-[11px] font-bold inline-flex items-center justify-center ring-2 ring-[var(--bg)] tabular-nums">
                        {bellUnreadCount > 99 ? '99+' : bellUnreadCount}
                      </span>
                    )}
                  </button>

                  {notifPopoverOpen && (
                    <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-full sm:mt-2 sm:w-96 bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-xl z-50 overflow-hidden">
                      <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--surface-2)]">
                        <span className="font-display text-sm font-bold text-[var(--text)]">
                          {wt.notificationsTitle} ({bellUnreadCount})
                        </span>
                        {bellUnreadCount > 0 && (
                          <button
                            type="button"
                            disabled={markingNotifsRead}
                            onClick={() => void handleMarkAllBellNotificationsRead()}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[var(--blue-text)] hover:underline"
                          >
                            <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            {wt.markAllRead}
                          </button>
                        )}
                      </div>

                      <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border)]">
                        {changedApplications.map((app) => (
                          <button
                            key={`app-alert-${app.id}`}
                            type="button"
                            onClick={() => {
                              setNotifPopoverOpen(false);
                              setCandidateTab('applications');
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-[var(--surface-2)] bg-[var(--blue-tint)] flex items-start gap-2.5"
                          >
                            <span className="w-2.5 h-2.5 rounded-full bg-[var(--danger)] mt-1.5 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-[var(--text)] truncate">
                                {wt.statusChangedPrefix}: {app.jobTitle}
                              </p>
                              <p className="text-xs text-[var(--text-muted)] mt-0.5 capitalize">
                                {app.companyName} · {app.status.replace('_', ' ')}
                              </p>
                            </div>
                          </button>
                        ))}

                        {workerNotifications.slice(0, 8).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              setNotifPopoverOpen(false);
                              setCandidateTab('messages');
                            }}
                            className={`w-full text-left px-4 py-3 hover:bg-[var(--surface-2)] flex items-start gap-2.5 ${
                              n.read ? 'bg-[var(--surface)]' : 'bg-[var(--blue-tint)]'
                            }`}
                          >
                            {!n.read && (
                              <span className="w-2.5 h-2.5 rounded-full bg-[var(--danger)] mt-1.5 shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-[var(--text)] truncate">{n.subject}</p>
                              <p className="text-xs text-[var(--text-muted)] line-clamp-2 mt-0.5">{n.body}</p>
                            </div>
                          </button>
                        ))}

                        {changedApplications.length === 0 && workerNotifications.length === 0 && (
                          <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                            {wt.noNotifications}
                          </div>
                        )}
                      </div>

                      <div className="px-4 py-2.5 border-t border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setNotifPopoverOpen(false);
                            setCandidateTab('applications');
                          }}
                          className="text-xs font-bold text-[var(--blue-text)] hover:underline"
                        >
                          {wt.viewApplications}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNotifPopoverOpen(false);
                            setCandidateTab('messages');
                          }}
                          className="text-xs font-bold text-[var(--blue-text)] hover:underline"
                        >
                          {wt.viewMessages}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* In-app Support, Raise Ticket & Callback Launcher */}
                <button
                  type="button"
                  onClick={() => setSupportOpenRequest({ tab: 'raise', nonce: Date.now() })}
                  aria-label="Open Help, Raise Ticket & Callbacks"
                  className="w-10 h-10 sm:w-auto sm:min-w-[44px] sm:min-h-[44px] sm:px-3.5 inline-flex items-center justify-center gap-1.5 bg-transparent sm:bg-[var(--green-fill)] hover:bg-[var(--surface-2)] sm:hover:brightness-110 active:scale-95 text-[var(--text)] sm:text-[var(--on-green)] text-xs sm:text-sm font-bold rounded-full sm:rounded-xl sm:shadow-sm transition-all whitespace-nowrap cursor-pointer shrink-0 gc-ig-tap"
                >
                  <LifeBuoy className="w-[22px] h-[22px] sm:w-4 sm:h-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span className="hidden sm:inline">{wt.helpLabel} / Ticket</span>
                </button>

                <button
                  type="button"
                  onClick={handleSignOut}
                  aria-label={wt.signOut}
                  title={wt.signOut}
                  className="hidden md:inline-flex lg:hidden w-10 h-10 items-center justify-center text-xs font-bold text-[var(--text)] bg-transparent hover:bg-[var(--surface-2)] rounded-full whitespace-nowrap shrink-0 gc-ig-tap"
                >
                  <LogOut className="w-[21px] h-[21px]" strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </header>
          ) : (
            <header className="sticky top-0 z-30 h-[52px] lg:h-auto bg-[var(--bg)]/95 lg:bg-[var(--surface)] backdrop-blur-md lg:backdrop-blur-none border-b border-[var(--border)]/80 px-3 sm:px-6 lg:py-4 flex items-center justify-between gap-2 sm:gap-4">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <button
                  type="button"
                  aria-label="Open navigation menu"
                  aria-expanded={mobileMenuOpen}
                  onClick={() => setMobileMenuOpen(true)}
                  className={`${
                    effectiveWorkspace === 'employer' ? 'hidden md:flex lg:hidden' : 'lg:hidden flex'
                  } w-10 h-10 rounded-full bg-transparent text-[var(--text)] hover:bg-[var(--surface-2)] items-center justify-center shrink-0 gc-ig-tap`}
                >
                  <Menu className="w-[22px] h-[22px]" strokeWidth={2} aria-hidden="true" />
                </button>

                <div className="lg:hidden flex items-center gap-2 min-w-0">
                  <GoConnectLogo size="sm" animated reloadOnClick />
                  <span className="hidden sm:inline text-[var(--border)]" aria-hidden="true">·</span>
                  <span className="hidden sm:inline font-display text-sm font-bold text-[var(--blue-text)] truncate">
                    {currentSubLabel}
                  </span>
                </div>

                <div className="hidden lg:flex items-center gap-2 text-sm text-[var(--text-muted)] min-w-0">
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    title="Reload GoConnect"
                    className="font-semibold text-[var(--text)] hover:text-[var(--blue-text)] active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                  >
                    GoConnect
                  </button>
                  <span aria-hidden="true">/</span>
                  <span className="truncate">{workspaceTitle}</span>
                  <span aria-hidden="true">/</span>
                  <span className="font-bold text-[var(--blue-text)] truncate">{currentSubLabel}</span>
                </div>
              </div>

              {effectiveWorkspace === 'employer' ? (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Post a new job"
                    onClick={() => navigateEmployerTab('jobs')}
                    className="lg:hidden w-10 h-10 rounded-full inline-flex items-center justify-center text-[var(--text)] hover:bg-[var(--surface-2)] gc-ig-tap"
                  >
                    <PlusSquare className="w-[22px] h-[22px]" strokeWidth={2} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Open support and help"
                    onClick={() => navigateEmployerTab('support')}
                    className="lg:hidden w-10 h-10 rounded-full inline-flex items-center justify-center text-[var(--text)] hover:bg-[var(--surface-2)] gc-ig-tap"
                  >
                    <LifeBuoy className="w-[22px] h-[22px]" strokeWidth={2} aria-hidden="true" />
                  </button>
                  <div ref={avatarMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      aria-label="Account menu"
                      aria-expanded={avatarMenuOpen}
                      onClick={() => setAvatarMenuOpen((prev) => !prev)}
                      className="gc-story-ring gc-ig-tap"
                    >
                      <span className="w-8 h-8 lg:w-9 lg:h-9 rounded-full bg-[var(--blue-fill)] text-[var(--on-blue)] font-display text-[11px] font-bold flex items-center justify-center ring-2 ring-[var(--bg)]">
                        {userInitials}
                      </span>
                    </button>

                    {avatarMenuOpen && (
                      <div className="absolute right-0 top-full mt-2 w-56 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl z-50 overflow-hidden">
                        <div className="px-3.5 py-2.5 border-b border-[var(--border)] bg-[var(--surface-2)]">
                          <p className="text-xs font-bold text-[var(--text)] truncate">{displayName}</p>
                          {user.email && (
                            <p className="text-[11px] text-[var(--text-muted)] truncate">{user.email}</p>
                          )}
                        </div>
                        <div className="p-1.5 space-y-1">
                          <div className="md:hidden pb-1 mb-1 border-b border-[var(--border)] space-y-1">
                            <button
                              type="button"
                              onClick={() => {
                                setAvatarMenuOpen(false);
                                navigateEmployerTab('ai');
                              }}
                              className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg text-left ${
                                employerTab === 'ai'
                                  ? 'bg-[var(--blue-tint)] text-[var(--blue-text)] font-semibold'
                                  : 'text-[var(--text)] hover:bg-[var(--surface-2)]'
                              }`}
                            >
                              <Sparkles className="w-3.5 h-3.5 text-[var(--blue-text)]" aria-hidden="true" />
                              {et.navAi}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAvatarMenuOpen(false);
                                navigateEmployerTab('billing');
                              }}
                              className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg text-left ${
                                employerTab === 'billing'
                                  ? 'bg-[var(--blue-tint)] text-[var(--blue-text)] font-semibold'
                                  : 'text-[var(--text)] hover:bg-[var(--surface-2)]'
                              }`}
                            >
                              <CreditCard className="w-3.5 h-3.5 text-[var(--blue-text)]" aria-hidden="true" />
                              {et.navBillingPlans}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setAvatarMenuOpen(false);
                              setShowEmployerSettings(true);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-2)] rounded-lg text-left"
                          >
                            <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                            Settings
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAvatarMenuOpen(false);
                              void handleSignOut();
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger-tint)] rounded-lg text-left"
                          >
                            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                            Logout
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                  {effectiveWorkspace === 'admin' && isAdmin && (
                    <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-md whitespace-nowrap">
                      Role: {ADMIN_ROLE_LABELS[adminRole]}
                    </span>
                  )}
                  <LanguageSwitcher
                    compact
                    iconOnlyMobile
                    language={language}
                    onChange={handleLanguageChange}
                    ariaLabel={wt.languageLabel}
                  />
                  <PWAInstallButton compact />
                  <button
                    type="button"
                    onClick={handleSignOut}
                    aria-label={wt.signOut}
                    className="lg:hidden w-10 h-10 inline-flex items-center justify-center text-xs font-medium text-[var(--text)] bg-transparent hover:bg-[var(--surface-2)] rounded-full whitespace-nowrap shrink-0 gc-ig-tap"
                  >
                    <LogOut className="w-[21px] h-[21px]" strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              )}
            </header>
          )}

          <main className="flex-1 min-w-0 p-3 sm:p-6 max-w-6xl w-full mx-auto pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-8">
            {domainNotice && (
              <div className="mb-5 p-3.5 bg-[var(--amber-tint)] border border-[var(--amber)] rounded-xl text-sm text-[var(--text)] flex items-center justify-between gap-3">
                <span>{domainNotice}</span>
                <button
                  type="button"
                  onClick={() => setDomainNotice(null)}
                  className="text-xs font-bold text-[var(--amber)] underline shrink-0"
                >
                  OK
                </button>
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={`${effectiveWorkspace}-${currentSubLabel}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {effectiveWorkspace === 'candidate' && (
                  <CandidateDashboard
                    userId={user.uid}
                    userEmail={user.email}
                    userName={displayName}
                    language={language}
                    activeTab={candidateTab}
                    onChangeTab={setCandidateTab}
                    onThreadViewed={markThreadSeen}
                    changedApplicationIds={changedApplicationIds}
                    isAdminMode={isAdmin}
                    onOpenSupport={(tab) => setSupportOpenRequest({ tab, nonce: Date.now() })}
                    onSignOut={handleSignOut}
                    onCreateResumePrompt={() => {
                      setOnboardingRole('candidate');
                      setShowOnboarding(true);
                    }}
                  />
                )}

                {effectiveWorkspace === 'employer' &&
                  (userAccount?.role === 'employer' || isAdmin) && (
                    <EmployerDashboard
                      userId={user.uid}
                      userEmail={user.email}
                      userName={displayName}
                      language={language}
                      activeTab={employerTab}
                      onChangeTab={navigateEmployerTab}
                      initialInsightsSubTab={employerInsightsSubTab}
                      isAdminMode={isAdmin}
                      supportExternalRequest={supportOpenRequest}
                      onRequestHelp={handleEmployerSupportRequest}
                      userPhone={userPhone}
                      lastAppError={lastAppError || authError || ''}
                      onCreateEmployerPrompt={() => {
                        setOnboardingRole('employer');
                        setShowOnboarding(true);
                      }}
                    />
                  )}

                {effectiveWorkspace === 'admin' && isAdmin && (
                  <AdminDashboard
                    activeTab={adminTab}
                    onChangeTab={setAdminTab}
                    onPendingVerificationCountChange={setPendingVerificationCount}
                    userId={user.uid}
                    userEmail={user.email}
                    userName={displayName}
                    adminRole={adminRole}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>

          {effectiveWorkspace === 'admin' && (
            <footer className="hidden lg:flex items-center justify-between gap-4 px-6 py-3 bg-[var(--surface)] text-[var(--text-muted)] text-xs border-t border-[var(--border)]">
              <div className="flex items-center gap-3">
                <GoConnectLogo size="sm" />
                <span className="text-[var(--border)]" aria-hidden="true">
                  |
                </span>
                <span className="font-medium text-[var(--green-text)]">Go together, Grow together</span>
              </div>
              <a
                href={`https://wa.me/${WHATSAPP_SUPPORT_NUMBER}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-xs text-[var(--text)] hover:text-[var(--blue-text)] transition-colors"
              >
                Support: +91 {WHATSAPP_SUPPORT_NUMBER.replace(/^91/, '')}
              </a>
            </footer>
          )}
        </div>
      </div>

      {/* ================================================================== */}
      {/* Instagram-Style Worker Mobile Bottom Tab Bar (5 icon slots)        */}
      {/* ================================================================== */}
      {effectiveWorkspace === 'candidate' && (
        <nav
          aria-label="Mobile Employee Navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg)]/95 backdrop-blur-md border-t border-[var(--border)]/80 grid grid-cols-5 h-[calc(52px+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)]"
        >
          {/* 1. Home / Jobs Feed */}
          <button
            type="button"
            aria-label={wt.navJobs}
            aria-current={candidateTab === 'jobs' ? 'page' : undefined}
            onClick={() => {
              setCandidateTab('jobs');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex flex-col items-center justify-center min-h-[44px] gc-ig-tap"
          >
            <Home
              className={`w-[24px] h-[24px] ${
                candidateTab === 'jobs'
                  ? 'text-[var(--text)]'
                  : 'text-[var(--text-muted)]'
              }`}
              strokeWidth={candidateTab === 'jobs' ? 2.6 : 1.8}
              aria-hidden="true"
            />
            {candidateTab === 'jobs' && (
              <span className="w-1 h-1 rounded-full bg-[var(--blue-text)] mt-0.5" aria-hidden="true" />
            )}
          </button>

          {/* 2. Search Jobs */}
          <button
            type="button"
            aria-label="Search jobs"
            onClick={() => {
              setCandidateTab('jobs');
              window.setTimeout(() => {
                const el = document.getElementById('gc-job-search-input');
                if (el) {
                  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  el.focus();
                }
              }, 120);
            }}
            className="flex flex-col items-center justify-center min-h-[44px] gc-ig-tap"
          >
            <Search
              className="w-[24px] h-[24px] text-[var(--text-muted)]"
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </button>

          {/* 3. Applications */}
          <button
            type="button"
            aria-label={wt.navApplications}
            aria-current={candidateTab === 'applications' ? 'page' : undefined}
            onClick={() => setCandidateTab('applications')}
            className="flex flex-col items-center justify-center min-h-[44px] gc-ig-tap"
          >
            <span className="relative inline-flex items-center justify-center">
              <ClipboardList
                className={`w-[24px] h-[24px] ${
                  candidateTab === 'applications'
                    ? 'text-[var(--text)]'
                    : 'text-[var(--text-muted)]'
                }`}
                strokeWidth={candidateTab === 'applications' ? 2.5 : 1.8}
                aria-hidden="true"
              />
              {hasApplicationsStatusDot && (
                <span
                  className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-[var(--danger)] ring-2 ring-[var(--bg)]"
                  aria-label={wt.statusChangedPrefix}
                />
              )}
            </span>
            {candidateTab === 'applications' && (
              <span className="w-1 h-1 rounded-full bg-[var(--blue-text)] mt-0.5" aria-hidden="true" />
            )}
          </button>

          {/* 4. Direct Messages */}
          <button
            type="button"
            aria-label={wt.navMessages}
            aria-current={candidateTab === 'messages' ? 'page' : undefined}
            onClick={() => setCandidateTab('messages')}
            className="flex flex-col items-center justify-center min-h-[44px] gc-ig-tap"
          >
            <span className="relative inline-flex items-center justify-center">
              <Send
                className={`w-[23px] h-[23px] ${
                  candidateTab === 'messages'
                    ? 'text-[var(--text)]'
                    : 'text-[var(--text-muted)]'
                }`}
                strokeWidth={candidateTab === 'messages' ? 2.5 : 1.8}
                aria-hidden="true"
              />
              {messagesBadgeCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[var(--danger)] text-white text-[10px] font-bold inline-flex items-center justify-center ring-2 ring-[var(--bg)] tabular-nums">
                  {messagesBadgeCount > 99 ? '99+' : messagesBadgeCount}
                </span>
              )}
            </span>
            {candidateTab === 'messages' && (
              <span className="w-1 h-1 rounded-full bg-[var(--blue-text)] mt-0.5" aria-hidden="true" />
            )}
          </button>

          {/* 5. Profile Avatar Tab */}
          <button
            type="button"
            aria-label={wt.navProfile}
            aria-current={candidateTab === 'profile' ? 'page' : undefined}
            onClick={() => setCandidateTab('profile')}
            className="flex flex-col items-center justify-center min-h-[44px] gc-ig-tap"
          >
            <span
              className={`rounded-full p-[2px] ${
                candidateTab === 'profile'
                  ? 'bg-[var(--text)]'
                  : 'bg-transparent'
              }`}
            >
              <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[var(--blue-fill)] to-[var(--green-fill)] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[var(--bg)]">
                {userInitials}
              </span>
            </span>
          </button>
        </nav>
      )}

      {/* ================================================================== */}
      {/* Instagram-Style Employer Mobile Bottom Tab Bar (5 icon slots)      */}
      {/* ================================================================== */}
      {effectiveWorkspace === 'employer' && (
        <nav
          aria-label="Mobile Employer Navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg)]/95 backdrop-blur-md border-t border-[var(--border)]/80 grid grid-cols-5 h-[calc(52px+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)]"
        >
          {(
            [
              { id: 'dashboard', label: et.navDashboard, Icon: Home },
              { id: 'jobs', label: et.navJobs, Icon: PlusSquare },
              { id: 'candidates', label: et.navCandidates, Icon: Users },
              { id: 'insights', label: et.navInsights, Icon: TrendingUp },
            ] as const
          ).map(({ id, label, Icon }) => {
            const isActive = employerTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => navigateEmployerTab(id)}
                className="flex flex-col items-center justify-center min-h-[44px] gc-ig-tap"
              >
                <Icon
                  className={`w-[24px] h-[24px] ${
                    isActive ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'
                  }`}
                  strokeWidth={isActive ? 2.6 : 1.8}
                  aria-hidden="true"
                />
                {isActive && (
                  <span className="w-1 h-1 rounded-full bg-[var(--blue-text)] mt-0.5" aria-hidden="true" />
                )}
              </button>
            );
          })}
          <button
            type="button"
            aria-label="Open more navigation options"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center min-h-[44px] gc-ig-tap"
          >
            <span
              className={`rounded-full p-[2px] ${
                ['ai', 'billing', 'support'].includes(employerTab)
                  ? 'bg-[var(--text)]'
                  : 'bg-transparent'
              }`}
            >
              <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[var(--blue-fill)] to-[var(--green-fill)] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[var(--bg)]">
                {userInitials}
              </span>
            </span>
          </button>
        </nav>
      )}

      {/* ================================================================== */}
      {/* Instagram-Style Admin Mobile Bottom Tab Bar (5 icon slots)         */}
      {/* ================================================================== */}
      {effectiveWorkspace === 'admin' && isAdmin && (
        <nav
          aria-label="Mobile Admin Navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg)]/95 backdrop-blur-md border-t border-[var(--border)]/80 grid grid-cols-5 h-[calc(52px+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)]"
        >
          {(
            [
              { id: 'analytics', label: 'BI Analytics', Icon: BarChart3 },
              { id: 'verifications', label: 'Verification Queue', Icon: BadgeCheck },
              { id: 'support', label: 'Support', Icon: LifeBuoy },
              { id: 'payments', label: 'Payments', Icon: CreditCard },
            ] as const
          ).map(({ id, label, Icon }) => {
            const isActive = adminTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setAdminTab(id)}
                className="flex flex-col items-center justify-center min-h-[44px] gc-ig-tap"
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon
                    className={`w-[24px] h-[24px] ${
                      isActive ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'
                    }`}
                    strokeWidth={isActive ? 2.5 : 1.8}
                    aria-hidden="true"
                  />
                  {id === 'verifications' && pendingVerificationCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--amber)] text-white text-[9px] font-bold inline-flex items-center justify-center ring-2 ring-[var(--bg)] tabular-nums">
                      {pendingVerificationCount > 99 ? '99+' : pendingVerificationCount}
                    </span>
                  )}
                </span>
                {isActive && (
                  <span className="w-1 h-1 rounded-full bg-[var(--blue-text)] mt-0.5" aria-hidden="true" />
                )}
              </button>
            );
          })}
          <button
            type="button"
            aria-label="Open all admin sections"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center min-h-[44px] gc-ig-tap"
          >
            <span
              className={`rounded-full p-[2px] ${
                !['analytics', 'verifications', 'support', 'payments'].includes(adminTab)
                  ? 'bg-[var(--text)]'
                  : 'bg-transparent'
              }`}
            >
              <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[var(--blue-fill)] to-[var(--green-fill)] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[var(--bg)]">
                {userInitials}
              </span>
            </span>
          </button>
        </nav>
      )}
      {/* ================================================================== */}
      {/* Employer Settings Modal (Theme, Language & App Install)            */}
      {/* ================================================================== */}
      {effectiveWorkspace === 'employer' && showEmployerSettings && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Employer Settings"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                Workspace Settings
              </h3>
              <button
                type="button"
                aria-label="Close Settings"
                onClick={() => setShowEmployerSettings(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[var(--text)]">Appearance Theme</p>
                <ThemeSwitcher language={language} showBilingualLabels />
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[var(--text)]">{wt.languageLabel}</p>
                <LanguageSwitcher
                  language={language}
                  onChange={handleLanguageChange}
                  fullWidth
                  ariaLabel={wt.languageLabel}
                />
              </div>

              <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between">
                <span className="text-xs text-[var(--text-muted)]">Install desktop/mobile app</span>
                <PWAInstallButton compact />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* Unified Floating Help / AI Support Hub (Employee Portal ONLY)      */}
      {/* ================================================================== */}
      {effectiveWorkspace === 'candidate' && (
        <SupportHub
          userId={user.uid}
          userEmail={user.email}
          userName={displayName}
          isPayingEmployer={false}
          context={{
            currentPage: currentSubLabel,
            role: effectiveWorkspace,
            domain: 'candidate',
            plan: workerResume?.verifiedBadge === 'verified' ? 'Verified Worker' : 'Worker Account',
            lastError: lastAppError || authError || '',
            userPhone,
          }}
          externalOpenRequest={supportOpenRequest}
        />
      )}

      {/* ================================================================== */}
      {/* Bottom-Right Sliding Task Bar (Employer & Admin ONLY)              */}
      {/* ================================================================== */}
      {(effectiveWorkspace === 'employer' || effectiveWorkspace === 'admin') && (
        <SlidingTaskBar
          domain={effectiveWorkspace}
          currentTab={effectiveWorkspace === 'employer' ? employerTab : adminTab}
          tasks={taskBarItems}
          onNavigateTab={(target) => {
            if (effectiveWorkspace === 'employer') {
              navigateEmployerTab(target as EmployerTab);
            } else {
              setAdminTab(target as AdminTab);
            }
          }}
          onOpenSupport={
            effectiveWorkspace === 'employer'
              ? (tab) => handleEmployerSupportRequest({ tab })
              : undefined
          }
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AppShell />
        <OfflineIndicator />
      </ThemeProvider>
    </ErrorBoundary>
  );
}
