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
  updateDoc,
  where,
} from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  BadgeCheck,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCheck,
  ClipboardList,
  CreditCard,
  Database,
  LifeBuoy,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  Wrench,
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
  JobApplication,
  MessageThread,
  UserAccount,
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

function WhatsAppFilledIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2Zm5.76 14.11c-.24.68-1.42 1.3-1.97 1.38-.51.08-1.15.11-1.85-.11-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.27-5.06-4.47-.15-.2-1.21-1.61-1.21-3.07 0-1.46.76-2.18 1.03-2.48.27-.3.59-.37.79-.37h.57c.18 0 .43-.07.67.51.25.6.84 2.07.91 2.22.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.31.39-.45.52-.15.15-.3.31-.13.61.18.3.79 1.31 1.7 2.12 1.17 1.04 2.16 1.37 2.46 1.52.3.15.48.13.66-.08.18-.2.75-.88.95-1.18.2-.3.4-.25.68-.15.28.1 1.77.84 2.08.99.3.15.5.22.58.35.07.12.07.72-.17 1.4Z" />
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
  const [employerTab, setEmployerTab] = useState<EmployerTab>('jobs');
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
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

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

  // Guard URL path/query/hash tampering so workers cannot open employer or admin routes
  useEffect(() => {
    if (!authReady || !user || profileLoading) return;

    const enforceUrlAccess = () => {
      const urlRequested = detectRequestedPortalFromUrl();
      if (!urlRequested) return;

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
      }
    };

    enforceUrlAccess();
    window.addEventListener('popstate', enforceUrlAccess);
    window.addEventListener('hashchange', enforceUrlAccess);
    return () => {
      window.removeEventListener('popstate', enforceUrlAccess);
      window.removeEventListener('hashchange', enforceUrlAccess);
    };
  }, [authReady, user, profileLoading, isAdmin, userAccount, language]);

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
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutAccount();
    setUserAccount(null);
    setIsAdmin(false);
    setShowOnboarding(false);
    setIntendedDomain(undefined);
    setDomainNotice(null);
    setNotifPopoverOpen(false);
  };

  const wt = getWorkerCopy(language);
  const et = getEmployerCopy(language);

  if (fatalAsyncError) {
    throw fatalAsyncError;
  }

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-6">
        <div className="flex flex-col items-center text-center gap-4">
          <BubbleThreadLoader label={wt.connectingWorkspace} />
          <GoConnectLogo size="lg" animated />
        </div>
      </div>
    );
  }

  if (user && profileConnectionError) {
    return (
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
    );
  }

  if (!user) {
    return (
      <LandingPortal
        language={language}
        onChangeLanguage={handleLanguageChange}
        onSelectDomain={handleSelectDomain}
        signingIn={signingIn}
        authError={authError}
      />
    );
  }

  if (showOnboarding || (!userAccount && !isAdmin)) {
    return (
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
            setEmployerTab('jobs');
          }
        }}
      />
    );
  }

  const displayName = userAccount?.displayName || user.displayName || 'Workspace User';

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
    { id: 'jobs', label: et.navJobs, Icon: Briefcase },
    { id: 'talent', label: et.navTalent, Icon: Users },
    { id: 'pipeline', label: et.navPipeline, Icon: ClipboardList },
    { id: 'plans', label: et.navPlans, Icon: CreditCard },
    { id: 'billing', label: et.navBilling, Icon: Receipt },
    { id: 'replacements', label: et.navReplacements, Icon: RefreshCw },
    { id: 'company', label: et.navCompany, Icon: Building2 },
    { id: 'messages', label: et.navMessages, Icon: MessageSquare },
    { id: 'map', label: et.navMap, Icon: MapPin },
    { id: 'ai', label: et.navAi, Icon: Sparkles },
    { id: 'workspace', label: et.navWorkspace, Icon: CalendarClock },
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
        ? employerTab === 'jobs'
          ? et.subJobs
          : employerTab === 'talent'
            ? et.subTalent
            : employerTab === 'pipeline'
              ? et.subPipeline
              : employerTab === 'plans'
                ? et.subPlans
                : employerTab === 'billing'
                  ? et.subBilling
                  : employerTab === 'replacements'
                    ? et.subReplacements
                    : employerTab === 'company'
                      ? et.subCompany
                      : employerTab === 'map'
                        ? et.subMap
                        : employerTab === 'ai'
                          ? et.subAi
                          : employerTab === 'workspace'
                            ? et.subWorkspace
                            : et.subMessages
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

  const whatsappSupportText = encodeURIComponent(
    `${wt.whatsappGreetingPrefix} (${displayName}).`
  );
  const whatsappSupportHref = `https://wa.me/${WHATSAPP_SUPPORT_NUMBER}?text=${whatsappSupportText}`;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col">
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
        {/* Employer / Admin Sidebar (no Domain Switcher for Employers!)     */}
        {/* ================================================================ */}
        {effectiveWorkspace !== 'candidate' && (
          <aside className="lg:w-64 bg-[var(--surface)] border-b lg:border-b-0 lg:border-r border-[var(--border)] flex flex-col justify-between shrink-0">
            <div className="p-5 space-y-5">
              <div className="flex items-center justify-between lg:block">
                <GoConnectLogo size="md" animated reloadOnClick />
                <p className="text-xs text-[var(--text-muted)] mt-1.5 hidden lg:block">{workspaceTitle}</p>
              </div>

              <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
                {effectiveWorkspace === 'employer' &&
                  employerNav.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEmployerTab(id)}
                      className={`flex items-center gap-2.5 px-3 py-2 text-sm rounded-xl transition-colors whitespace-nowrap shrink-0 border ${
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

            <div className="hidden lg:block p-4 border-t border-[var(--border)] space-y-3">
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
                {effectiveWorkspace === 'employer' ? et.signOut : wt.signOut}
              </button>
            </div>
          </aside>
        )}

        {/* ================================================================ */}
        {/* Main Content Area + Sticky Header                                */}
        {/* ================================================================ */}
        <div className="flex-1 flex flex-col min-w-0">
          {effectiveWorkspace === 'candidate' ? (
            <header className="sticky top-0 z-30 bg-[var(--surface)] border-b border-[var(--border)] px-3 sm:px-6 py-2.5 sm:py-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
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
                <span className="lg:hidden font-display text-sm font-bold text-[var(--text)] truncate">
                  {currentSubLabel}
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                <LanguageSwitcher
                  language={language}
                  onChange={handleLanguageChange}
                  ariaLabel={wt.languageLabel}
                />

                {/* 🔔 Notifications Bell */}
                <div ref={notifBellContainerRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setNotifPopoverOpen((prev) => !prev)}
                    aria-label={wt.notificationsTitle}
                    aria-expanded={notifPopoverOpen}
                    className="relative min-w-[44px] min-h-[44px] px-2.5 inline-flex items-center justify-center bg-[var(--bg)] hover:bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] rounded-xl transition-colors"
                  >
                    <Bell className="w-5 h-5" aria-hidden="true" />
                    {bellUnreadCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-[var(--danger)] text-white text-[11px] font-bold inline-flex items-center justify-center ring-2 ring-[var(--bg)] tabular-nums">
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

                {/* WhatsApp Support Help button */}
                <a
                  href={whatsappSupportHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="WhatsApp Support Help"
                  className="min-h-[44px] px-3 sm:px-3.5 inline-flex items-center justify-center gap-1.5 bg-[var(--green-fill)] hover:opacity-90 text-[var(--on-green)] text-xs sm:text-sm font-bold rounded-xl shadow-sm transition-opacity whitespace-nowrap"
                >
                  <WhatsAppFilledIcon className="w-4 h-4 shrink-0" />
                  <span>{wt.helpLabel}</span>
                </a>

                <button
                  type="button"
                  onClick={handleSignOut}
                  aria-label={wt.signOut}
                  title={wt.signOut}
                  className="lg:hidden min-h-[44px] px-2.5 inline-flex items-center justify-center text-xs font-bold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-xl whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </header>
          ) : (
            <header className="bg-[var(--surface)] border-b border-[var(--border)] px-6 py-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs sm:text-sm text-[var(--text-muted)] min-w-0">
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

              <div className="flex items-center gap-2 shrink-0">
                {effectiveWorkspace === 'admin' && isAdmin && (
                  <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-md whitespace-nowrap">
                    Role: {ADMIN_ROLE_LABELS[adminRole]}
                  </span>
                )}
                <LanguageSwitcher
                  compact
                  language={language}
                  onChange={handleLanguageChange}
                  ariaLabel={wt.languageLabel}
                />
                <PWAInstallButton compact />
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  {effectiveWorkspace === 'employer' ? et.signOut : wt.signOut}
                </button>
              </div>
            </header>
          )}

          <main
            className={`flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto ${
              effectiveWorkspace === 'candidate' ? 'pb-24 lg:pb-8' : ''
            }`}
          >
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
                      onChangeTab={setEmployerTab}
                      isAdminMode={isAdmin}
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

          {effectiveWorkspace !== 'candidate' && (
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
      {/* Worker Mobile Bottom Navigation Bar (4 items, >=56px, >=28px icon) */}
      {/* ================================================================== */}
      {effectiveWorkspace === 'candidate' && (
        <nav
          aria-label="Mobile Employee Navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--surface)] border-t-2 border-[var(--border)] grid grid-cols-4 shadow-[0_-4px_16px_rgba(11,27,58,0.08)]"
        >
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
                className={`min-h-[64px] py-2 px-1 flex flex-col items-center justify-center gap-1 transition-colors ${
                  isActive
                    ? 'bg-[var(--blue-fill)] text-[var(--on-blue)]'
                    : 'bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)]'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon className="w-7 h-7" />
                  {showMsgBadge && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--danger)] text-white text-[10px] font-bold inline-flex items-center justify-center ring-2 ring-[var(--bg)] tabular-nums">
                      {messagesBadgeCount > 99 ? '99+' : messagesBadgeCount}
                    </span>
                  )}
                  {showAppDot && (
                    <span
                      className="absolute -top-0.5 -right-1 w-3 h-3 rounded-full bg-[var(--danger)] ring-2 ring-[var(--bg)]"
                      aria-label={wt.statusChangedPrefix}
                    />
                  )}
                </span>
                <span className="text-[11px] font-bold leading-tight text-center truncate max-w-full">
                  {label}
                </span>
              </button>
            );
          })}
        </nav>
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
