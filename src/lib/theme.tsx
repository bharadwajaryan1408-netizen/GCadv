import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import { ThemePreference } from '../types/hiring';

export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'theme';
const THEME_VERSION_KEY = 'themeV';
const THEME_VERSION = '2';

export function isValidThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function readStoredThemePreference(): ThemePreference {
  try {
    const version = window.localStorage.getItem(THEME_VERSION_KEY);
    let saved = window.localStorage.getItem(STORAGE_KEY);
    if (version !== THEME_VERSION) {
      if (saved !== 'dark') {
        saved = 'light';
        window.localStorage.setItem(STORAGE_KEY, 'light');
      }
      window.localStorage.setItem(THEME_VERSION_KEY, THEME_VERSION);
    }
    if (isValidThemePreference(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage errors (private mode / blocked storage)
  }
  return 'light';
}

export function writeStoredThemePreference(pref: ThemePreference): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // Ignore storage errors
  }
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyResolvedThemeToDocument(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.style.colorScheme = resolved;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', resolved === 'dark' ? '#0B1220' : '#FFFFFF');
  }
}

interface ThemeContextValue {
  themePref: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setThemePref: (next: ThemePreference) => void;
  syncFromFirestoreProfile: (uid: string | null, firestorePref?: unknown, hasUserDoc?: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themePref, setThemePrefState] = useState<ThemePreference>(readStoredThemePreference);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemPrefersDark);
  const [activeUserUid, setActiveUserUid] = useState<string | null>(null);
  const [hasUserDoc, setHasUserDoc] = useState<boolean>(false);

  const resolvedTheme: ResolvedTheme = useMemo(
    () => (themePref === 'system' ? (systemPrefersDark ? 'dark' : 'light') : themePref),
    [themePref, systemPrefersDark]
  );

  // Apply resolved theme immediately whenever it changes
  useEffect(() => {
    applyResolvedThemeToDocument(resolvedTheme);
  }, [resolvedTheme]);

  // Enable smooth 200ms colour transitions only after first paint
  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        document.documentElement.classList.add('theme-ready');
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, []);

  // Follow OS / device prefers-color-scheme live changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemPrefersDark(media.matches);
    const onChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  // Sync across tabs when localStorage 'theme' updates
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      if (isValidThemePreference(event.newValue)) {
        setThemePrefState(event.newValue);
      } else if (event.newValue === null) {
        setThemePrefState('light');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setThemePref = useCallback(
    (next: ThemePreference) => {
      setThemePrefState(next);
      writeStoredThemePreference(next);

      if (activeUserUid && hasUserDoc) {
        updateDoc(doc(db, 'users', activeUserUid), {
          themePref: next,
          updatedAt: serverTimestamp(),
        }).catch(() => {
          // Non-blocking: localStorage keeps theme intact even if temporarily offline
        });
      }
    },
    [activeUserUid, hasUserDoc]
  );

  const syncFromFirestoreProfile = useCallback(
    (uid: string | null, firestorePref?: unknown, userDocExists = false) => {
      setActiveUserUid(uid);
      setHasUserDoc(Boolean(uid && userDocExists));
      if (uid && isValidThemePreference(firestorePref)) {
        setThemePrefState(firestorePref);
        writeStoredThemePreference(firestorePref);
      }
    },
    []
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      themePref,
      resolvedTheme,
      setThemePref,
      syncFromFirestoreProfile,
    }),
    [themePref, resolvedTheme, setThemePref, syncFromFirestoreProfile]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      themePref: 'light',
      resolvedTheme: 'light',
      setThemePref: (next) => {
        writeStoredThemePreference(next);
        const resolved = next === 'system' ? (getSystemPrefersDark() ? 'dark' : 'light') : next;
        applyResolvedThemeToDocument(resolved);
      },
      syncFromFirestoreProfile: () => {},
    };
  }
  return ctx;
}
