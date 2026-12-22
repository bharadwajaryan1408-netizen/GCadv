import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  GripHorizontal,
  ListChecks,
  Minimize2,
  Pin,
  PinOff,
  RotateCcw,
  X,
} from 'lucide-react';
import { TaskBarItem, TaskUrgency } from '../types/hiring';

interface SlidingTaskBarProps {
  domain: 'employer' | 'admin';
  currentTab: string;
  tasks: TaskBarItem[];
  onNavigateTab: (targetTab: string) => void;
  onOpenSupport?: (tab: 'chat' | 'raise' | 'tickets' | 'callbacks') => void;
}

interface FloatingPos {
  x: number;
  y: number;
}

const ORB_SIZE = 56;
const VIEWPORT_MARGIN = 12;
const DRAG_THRESHOLD_PX = 6;

const URGENCY_RANK: Record<TaskUrgency, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const URGENCY_STYLES: Record<
  TaskUrgency,
  { badge: string; label: string; border: string }
> = {
  critical: {
    badge: 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/35',
    label: 'Critical',
    border: 'border-[var(--danger)]/45',
  },
  high: {
    badge: 'bg-[var(--amber-tint)] text-[var(--amber)] border-[var(--amber)]/35',
    label: 'High',
    border: 'border-[var(--amber)]/45',
  },
  medium: {
    badge: 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)]/35',
    label: 'Action',
    border: 'border-[var(--blue-text)]/35',
  },
  low: {
    badge: 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35',
    label: 'Suggested',
    border: 'border-[var(--green-text)]/35',
  },
};

function readStorageMap(key: string): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    return {};
  }
}

function clamp(val: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(val, min), max);
}

function getDefaultOrbPos(_domain: 'employer' | 'admin'): FloatingPos {
  if (typeof window === 'undefined') {
    return { x: 24, y: 24 };
  }
  const rightOffset = window.innerWidth >= 640 ? 24 : 14;
  const bottomOffset = window.innerWidth < 1024 ? 72 : 24;
  return {
    x: clamp(
      window.innerWidth - ORB_SIZE - rightOffset,
      VIEWPORT_MARGIN,
      window.innerWidth - ORB_SIZE - VIEWPORT_MARGIN
    ),
    y: clamp(
      window.innerHeight - ORB_SIZE - bottomOffset,
      VIEWPORT_MARGIN,
      window.innerHeight - ORB_SIZE - VIEWPORT_MARGIN
    ),
  };
}

function readStoredPos(
  key: string,
  domain: 'employer' | 'admin'
): { pos: FloatingPos; custom: boolean } {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FloatingPos>;
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        return {
          pos: {
            x: clamp(parsed.x, VIEWPORT_MARGIN, window.innerWidth - ORB_SIZE - VIEWPORT_MARGIN),
            y: clamp(parsed.y, VIEWPORT_MARGIN, window.innerHeight - ORB_SIZE - VIEWPORT_MARGIN),
          },
          custom: true,
        };
      }
    }
  } catch {
    // Ignore storage issues
  }
  return { pos: getDefaultOrbPos(domain), custom: false };
}

export function SlidingTaskBar({
  domain,
  currentTab,
  tasks,
  onNavigateTab,
  onOpenSupport,
}: SlidingTaskBarProps) {
  const pinKey = `goconnect_taskbar_pin_${domain}`;
  const snoozeKey = `goconnect_taskbar_snooze_${domain}`;
  const dismissKey = `goconnect_taskbar_dismiss_${domain}`;
  const posKey = `goconnect_taskbar_pos_${domain}`;

  // Never open automatically on mount or workspace switch
  const [isOpen, setIsOpen] = useState(false);
  const [pinned, setPinned] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(pinKey) === '1';
    } catch {
      return false;
    }
  });
  const [snoozedUntil, setSnoozedUntil] = useState<Record<string, number>>(() =>
    readStorageMap(snoozeKey)
  );
  const [dismissedIds, setDismissedIds] = useState<Record<string, number>>(() =>
    readStorageMap(dismissKey)
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [urgencyFilter, setUrgencyFilter] = useState<'all' | 'urgent'>('all');

  const [orbPos, setOrbPos] = useState<FloatingPos>(() => readStoredPos(posKey, domain).pos);
  const [hasCustomPos, setHasCustomPos] = useState<boolean>(
    () => readStoredPos(posKey, domain).custom
  );
  const [isDraggingOrb, setIsDraggingOrb] = useState(false);

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  // Explicit top-left position while dragging the open desktop drawer
  const [draggedPanelPos, setDraggedPanelPos] = useState<FloatingPos | null>(null);
  const [isDraggingDrawer, setIsDraggingDrawer] = useState(false);

  const drawerRef = useRef<HTMLDivElement | null>(null);
  const orbBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevTabRef = useRef<string>(currentTab);

  // Drag tracking refs
  const orbDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressNextOrbClickRef = useRef(false);

  const drawerDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    panelW: number;
    panelH: number;
  } | null>(null);

  const mobileTouchRef = useRef<{ y: number } | null>(null);

  // Refresh snooze expiration clock every 30s
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Track viewport size & clamp floating orb inside screen bounds
  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setViewport({ w, h });
      setOrbPos((prev) =>
        hasCustomPos
          ? {
              x: clamp(prev.x, VIEWPORT_MARGIN, w - ORB_SIZE - VIEWPORT_MARGIN),
              y: clamp(prev.y, VIEWPORT_MARGIN, h - ORB_SIZE - VIEWPORT_MARGIN),
            }
          : getDefaultOrbPos(domain)
      );
      setDraggedPanelPos(null);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [domain, hasCustomPos]);

  // Reset closed and load per-domain preferences when switching between Employer & Admin
  useEffect(() => {
    setIsOpen(false);
    setDraggedPanelPos(null);
    try {
      setPinned(window.localStorage.getItem(pinKey) === '1');
      setSnoozedUntil(readStorageMap(snoozeKey));
      setDismissedIds(readStorageMap(dismissKey));
      const stored = readStoredPos(posKey, domain);
      setOrbPos(stored.pos);
      setHasCustomPos(stored.custom);
    } catch {
      // Ignore storage issues
    }
  }, [domain, pinKey, snoozeKey, dismissKey, posKey]);

  const closeDrawer = useCallback(() => {
    setIsOpen(false);
    setDraggedPanelPos(null);
  }, []);

  const togglePin = () => {
    setPinned((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(pinKey, next ? '1' : '0');
      } catch {
        // Ignore storage issues
      }
      return next;
    });
  };

  // Auto-close on tab switch unless pinned
  useEffect(() => {
    if (prevTabRef.current !== currentTab) {
      prevTabRef.current = currentTab;
      if (!pinned && isOpen) {
        closeDrawer();
      }
    }
  }, [currentTab, pinned, isOpen, closeDrawer]);

  // Outside click / pointerdown closes unless pinned
  useEffect(() => {
    if (!isOpen || pinned) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        drawerRef.current &&
        target &&
        !drawerRef.current.contains(target) &&
        !orbBtnRef.current?.contains(target)
      ) {
        closeDrawer();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [isOpen, pinned, closeDrawer]);

  // Escape closes + focus management
  useEffect(() => {
    if (!isOpen) return undefined;
    const focusTimer = window.setTimeout(() => closeBtnRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeDrawer();
        orbBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, closeDrawer]);

  // Circular orb Pointer drag & drop handlers
  const handleOrbPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    orbDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: orbPos.x,
      originY: orbPos.y,
      moved: false,
    };
  };

  const handleOrbPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = orbDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      drag.moved = true;
      setIsDraggingOrb(true);
    }
    if (drag.moved) {
      const nextX = clamp(
        drag.originX + dx,
        VIEWPORT_MARGIN,
        viewport.w - ORB_SIZE - VIEWPORT_MARGIN
      );
      const nextY = clamp(
        drag.originY + dy,
        VIEWPORT_MARGIN,
        viewport.h - ORB_SIZE - VIEWPORT_MARGIN
      );
      setOrbPos({ x: nextX, y: nextY });
    }
  };

  const handleOrbPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = orbDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    orbDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDraggingOrb(false);

    if (drag.moved) {
      suppressNextOrbClickRef.current = true;
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      const finalPos = {
        x: clamp(drag.originX + dx, VIEWPORT_MARGIN, viewport.w - ORB_SIZE - VIEWPORT_MARGIN),
        y: clamp(drag.originY + dy, VIEWPORT_MARGIN, viewport.h - ORB_SIZE - VIEWPORT_MARGIN),
      };
      setOrbPos(finalPos);
      setHasCustomPos(true);
      try {
        window.localStorage.setItem(posKey, JSON.stringify(finalPos));
      } catch {
        // Ignore storage issues
      }
      window.setTimeout(() => {
        suppressNextOrbClickRef.current = false;
      }, 60);
    }
  };

  const handleOrbClick = () => {
    if (suppressNextOrbClickRef.current) return;
    setDraggedPanelPos(null);
    setIsOpen(true);
  };

  const handleResetFloatingPos = (e: React.MouseEvent) => {
    e.stopPropagation();
    const def = getDefaultOrbPos(domain);
    setOrbPos(def);
    setHasCustomPos(false);
    setDraggedPanelPos(null);
    try {
      window.localStorage.removeItem(posKey);
    } catch {
      // Ignore storage issues
    }
  };

  // Compute quadrant-aware anchor style for open desktop drawer so it aligns flush with orb edge
  const isDesktopLayout = viewport.w >= 640;
  const panelMaxW = Math.min(376, viewport.w - VIEWPORT_MARGIN * 2);
  const panelMaxH = Math.min(500, Math.round(viewport.h * 0.76));

  const anchoredStyle: React.CSSProperties | undefined = useMemo(() => {
    if (!isDesktopLayout) return undefined;
    if (draggedPanelPos) {
      return {
        left: `${draggedPanelPos.x}px`,
        top: `${draggedPanelPos.y}px`,
        width: `${panelMaxW}px`,
        maxHeight: `${panelMaxH}px`,
      };
    }

    const orbCenterX = orbPos.x + ORB_SIZE / 2;
    const orbCenterY = orbPos.y + ORB_SIZE / 2;
    const style: React.CSSProperties = {
      width: `${panelMaxW}px`,
      maxHeight: `${panelMaxH}px`,
    };

    if (orbCenterX >= viewport.w / 2) {
      style.right = `${clamp(
        viewport.w - (orbPos.x + ORB_SIZE),
        VIEWPORT_MARGIN,
        viewport.w - panelMaxW - VIEWPORT_MARGIN
      )}px`;
    } else {
      style.left = `${clamp(orbPos.x, VIEWPORT_MARGIN, viewport.w - panelMaxW - VIEWPORT_MARGIN)}px`;
    }

    if (orbCenterY >= viewport.h / 2) {
      style.bottom = `${clamp(
        viewport.h - (orbPos.y + ORB_SIZE),
        VIEWPORT_MARGIN,
        viewport.h - 160
      )}px`;
    } else {
      style.top = `${clamp(orbPos.y, VIEWPORT_MARGIN, viewport.h - 220)}px`;
    }

    return style;
  }, [isDesktopLayout, draggedPanelPos, orbPos, viewport, panelMaxW, panelMaxH]);

  // Open drawer header drag (desktop/tablet)
  const handleDrawerHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDesktopLayout || !drawerRef.current) return;
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const rect = drawerRef.current.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingDrawer(true);
    setDraggedPanelPos({ x: rect.left, y: rect.top });
    drawerDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      panelW: rect.width,
      panelH: rect.height,
    };
  };

  const handleDrawerHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = drawerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    setDraggedPanelPos({
      x: clamp(drag.originX + dx, VIEWPORT_MARGIN, viewport.w - drag.panelW - VIEWPORT_MARGIN),
      y: clamp(drag.originY + dy, VIEWPORT_MARGIN, viewport.h - drag.panelH - VIEWPORT_MARGIN),
    });
  };

  const handleDrawerHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = drawerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    drawerDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDraggingDrawer(false);

    if (drawerRef.current) {
      const rect = drawerRef.current.getBoundingClientRect();
      const alignRight = rect.left + rect.width / 2 >= viewport.w / 2;
      const alignBottom = rect.top + rect.height / 2 >= viewport.h / 2;
      const syncedOrb = {
        x: clamp(
          alignRight ? rect.right - ORB_SIZE : rect.left,
          VIEWPORT_MARGIN,
          viewport.w - ORB_SIZE - VIEWPORT_MARGIN
        ),
        y: clamp(
          alignBottom ? rect.bottom - ORB_SIZE : rect.top,
          VIEWPORT_MARGIN,
          viewport.h - ORB_SIZE - VIEWPORT_MARGIN
        ),
      };
      setOrbPos(syncedOrb);
      setHasCustomPos(true);
      setDraggedPanelPos(null);
      try {
        window.localStorage.setItem(posKey, JSON.stringify(syncedOrb));
      } catch {
        // Ignore storage issues
      }
    }
  };

  // Mobile swipe-down to minimize drawer back to circular orb
  const onMobileSheetTouchStart = (e: React.TouchEvent) => {
    if (isDesktopLayout) return;
    mobileTouchRef.current = { y: e.touches[0].clientY };
  };

  const onMobileSheetTouchEnd = (e: React.TouchEvent) => {
    if (isDesktopLayout || !mobileTouchRef.current) return;
    const dy = e.changedTouches[0].clientY - mobileTouchRef.current.y;
    mobileTouchRef.current = null;
    if (dy > 52) {
      closeDrawer();
    }
  };

  const activeTasks = useMemo(() => {
    return tasks
      .filter((t) => {
        if (dismissedIds[t.id]) return false;
        const snoozeExp = snoozedUntil[t.id] ?? 0;
        if (snoozeExp > nowMs) return false;
        return true;
      })
      .sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency]);
  }, [tasks, dismissedIds, snoozedUntil, nowMs]);

  const urgentCount = useMemo(
    () => activeTasks.filter((t) => t.urgency === 'critical' || t.urgency === 'high').length,
    [activeTasks]
  );

  const visibleTasks = useMemo(() => {
    if (urgencyFilter === 'urgent') {
      return activeTasks.filter((t) => t.urgency === 'critical' || t.urgency === 'high');
    }
    return activeTasks;
  }, [activeTasks, urgencyFilter]);

  const hiddenCount = useMemo(
    () =>
      tasks.filter(
        (t) => Boolean(dismissedIds[t.id]) || (snoozedUntil[t.id] ?? 0) > nowMs
      ).length,
    [tasks, dismissedIds, snoozedUntil, nowMs]
  );

  const handleSnooze = (id: string, durationMs: number) => {
    const next = { ...snoozedUntil, [id]: Date.now() + durationMs };
    setSnoozedUntil(next);
    try {
      window.localStorage.setItem(snoozeKey, JSON.stringify(next));
    } catch {
      // Ignore storage issues
    }
  };

  const handleDismiss = (id: string) => {
    const next = { ...dismissedIds, [id]: Date.now() };
    setDismissedIds(next);
    try {
      window.localStorage.setItem(dismissKey, JSON.stringify(next));
    } catch {
      // Ignore storage issues
    }
  };

  const handleClearDismissed = () => {
    setDismissedIds({});
    setSnoozedUntil({});
    try {
      window.localStorage.removeItem(dismissKey);
      window.localStorage.removeItem(snoozeKey);
    } catch {
      // Ignore storage issues
    }
  };

  const handleTaskAction = (task: TaskBarItem) => {
    if (task.targetTab.startsWith('support:') && onOpenSupport) {
      const sub = task.targetTab.split(':')[1] as 'chat' | 'raise' | 'tickets' | 'callbacks';
      onOpenSupport(sub || 'tickets');
    } else {
      onNavigateTab(task.targetTab);
    }
    if (!pinned) {
      closeDrawer();
    }
  };

  const hasCritical = activeTasks.some((t) => t.urgency === 'critical');

  return (
    <>
      {/* Minimized Circular Floating Task Orb (drag & drop anywhere, tap/click to expand) */}
      {!isOpen && (
        <button
          ref={orbBtnRef}
          type="button"
          onPointerDown={handleOrbPointerDown}
          onPointerMove={handleOrbPointerMove}
          onPointerUp={handleOrbPointerUp}
          onPointerCancel={handleOrbPointerUp}
          onClick={handleOrbClick}
          aria-expanded={false}
          aria-label={`Open ${domain === 'admin' ? 'Admin' : 'Employer'} task bar (${activeTasks.length} pending tasks). Drag to move.`}
          title={`Tasks (${activeTasks.length}) · Click to open or drag to move`}
          style={{
            transform: `translate3d(${orbPos.x}px, ${orbPos.y}px, 0)`,
          }}
          className={`fixed left-0 top-0 z-40 w-14 h-14 rounded-full border-2 ${
            hasCritical
              ? 'border-[var(--danger)]'
              : activeTasks.length > 0
                ? 'border-[var(--blue-fill)]'
                : 'border-[var(--green-fill)]'
          } bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--text)] shadow-xl ${
            domain === 'employer' ? 'hidden md:flex' : 'flex'
          } items-center justify-center touch-none select-none ${
            isDraggingOrb
              ? 'cursor-grabbing scale-105 shadow-2xl transition-none'
              : 'cursor-grab active:scale-95 transition-transform duration-150 motion-reduce:transition-none'
          }`}
        >
          <ListChecks
            className={`w-6 h-6 ${
              hasCritical
                ? 'text-[var(--danger)]'
                : activeTasks.length > 0
                  ? 'text-[var(--blue-text)]'
                  : 'text-[var(--green-text)]'
            }`}
            aria-hidden="true"
          />

          {/* Live Task Count Badge */}
          <span
            className={`absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] px-1.5 rounded-full font-mono text-[11px] font-extrabold tabular-nums flex items-center justify-center border-2 border-[var(--bg)] shadow-sm ${
              hasCritical
                ? 'bg-[var(--danger)] text-white'
                : activeTasks.length > 0
                  ? 'bg-[var(--blue-fill)] text-[var(--on-blue)]'
                  : 'bg-[var(--green-fill)] text-[var(--on-green)]'
            }`}
          >
            {activeTasks.length > 99 ? '99+' : activeTasks.length}
          </span>
        </button>
      )}

      {/* Expanded Interactive Floating Taskbar */}
      {isOpen && (
        <div
          ref={drawerRef}
          role="dialog"
          aria-modal="false"
          aria-label={domain === 'admin' ? 'Admin Operations Task Bar' : 'Employer Action Task Bar'}
          onTouchStart={onMobileSheetTouchStart}
          onTouchEnd={onMobileSheetTouchEnd}
          style={anchoredStyle}
          className={`fixed z-[45] bg-[var(--surface)] border border-[var(--border)] shadow-2xl flex flex-col overflow-hidden ${
            isDesktopLayout
              ? 'rounded-2xl'
              : 'inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-h-[72dvh] rounded-2xl'
          } ${isDraggingDrawer ? 'select-none' : 'transition-opacity duration-150 motion-reduce:transition-none'}`}
        >
          {/* Mobile Swipe Indicator */}
          <div className="sm:hidden pt-2 pb-0.5 flex justify-center">
            <div className="w-10 h-1 rounded-full bg-[var(--border)]" aria-hidden="true" />
          </div>

          {/* Interactive Draggable Drawer Header */}
          <div
            onPointerDown={handleDrawerHeaderPointerDown}
            onPointerMove={handleDrawerHeaderPointerMove}
            onPointerUp={handleDrawerHeaderPointerUp}
            onPointerCancel={handleDrawerHeaderPointerUp}
            className={`px-4 py-3 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-2 ${
              isDesktopLayout ? (isDraggingDrawer ? 'cursor-grabbing' : 'cursor-grab') : ''
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {isDesktopLayout && (
                  <GripHorizontal
                    className="w-4 h-4 text-[var(--text-muted)] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <h3 className="font-display text-sm font-bold text-[var(--text)] flex items-center gap-2 truncate">
                  <ListChecks className="w-4 h-4 text-[var(--blue-text)] shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {domain === 'admin' ? 'Admin Ops Tasks' : 'Employer Task Bar'}
                  </span>
                  <span className="font-mono text-xs font-bold text-[var(--blue-text)] tabular-nums shrink-0">
                    {activeTasks.length}
                  </span>
                </h3>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {domain === 'admin'
                  ? 'Drag bar to move · KYC, claims & support SLAs'
                  : 'Drag bar to move · Applicants, credits & SLAs'}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {hasCustomPos && (
                <button
                  type="button"
                  onClick={handleResetFloatingPos}
                  aria-label="Reset floating position to corner"
                  title="Reset corner position"
                  className="p-2 min-w-[36px] min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer active:scale-95 transition-all"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={togglePin}
                aria-pressed={pinned}
                aria-label={pinned ? 'Unpin task drawer' : 'Pin task drawer open across tabs'}
                title={pinned ? 'Pinned open across tabs' : 'Pin drawer open'}
                className={`p-2 min-w-[36px] min-h-[36px] rounded-lg border text-xs flex items-center justify-center cursor-pointer active:scale-95 transition-all ${
                  pinned
                    ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                    : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
                }`}
              >
                {pinned ? (
                  <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeDrawer();
                  orbBtnRef.current?.focus();
                }}
                aria-label="Minimize task bar to floating circle"
                title="Minimize to circular button"
                className="p-2 min-w-[36px] min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--blue-text)] hover:border-[var(--blue-text)]/40 flex items-center justify-center cursor-pointer active:scale-95 transition-all"
              >
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                ref={closeBtnRef}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeDrawer();
                  orbBtnRef.current?.focus();
                }}
                aria-label="Close task bar"
                title="Close to circular button"
                className="p-2 min-w-[36px] min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--danger-tint)] hover:text-[var(--danger)] hover:border-[var(--danger)]/40 flex items-center justify-center cursor-pointer active:scale-95 transition-all"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Interactive Filter Strip */}
          {activeTasks.length > 0 && (
            <div className="px-3.5 py-2 border-b border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setUrgencyFilter('all')}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                    urgencyFilter === 'all'
                      ? 'bg-[var(--blue-fill)] text-[var(--on-blue)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  All ({activeTasks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setUrgencyFilter('urgent')}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                    urgencyFilter === 'urgent'
                      ? 'bg-[var(--danger)] text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Urgent ({urgentCount})
                </button>
              </div>

              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearDismissed}
                  className="text-[11px] font-bold text-[var(--blue-text)] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Restore {hiddenCount} hidden
                </button>
              )}
            </div>
          )}

          {/* Task List */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
            {visibleTasks.length === 0 ? (
              <div className="py-8 px-4 text-center space-y-2.5">
                <CheckCircle2 className="w-8 h-8 text-[var(--green-text)] mx-auto" aria-hidden="true" />
                <p className="font-display text-sm font-bold text-[var(--text)]">
                  {urgencyFilter === 'urgent' && activeTasks.length > 0
                    ? 'No critical or high-priority tasks'
                    : 'All caught up!'}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {urgencyFilter === 'urgent' && activeTasks.length > 0
                    ? `${activeTasks.length} standard task(s) remain under All.`
                    : 'No pending urgent tasks right now.'}
                </p>
                {urgencyFilter === 'urgent' && activeTasks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setUrgencyFilter('all')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] hover:brightness-95 cursor-pointer active:scale-95 transition-all"
                  >
                    Show all {activeTasks.length} tasks
                  </button>
                )}
                {hiddenCount > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={handleClearDismissed}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] hover:brightness-95 cursor-pointer active:scale-95 transition-all"
                    >
                      Restore {hiddenCount} snoozed / dismissed
                    </button>
                  </div>
                )}
              </div>
            ) : (
              visibleTasks.map((task) => {
                const style = URGENCY_STYLES[task.urgency];
                return (
                  <div
                    key={task.id}
                    className={`rounded-xl border ${style.border} bg-[var(--bg)] p-3 space-y-2`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-bold text-[var(--text)]">
                        {task.urgency === 'critical' && (
                          <AlertTriangle className="w-3.5 h-3.5 text-[var(--danger)]" aria-hidden="true" />
                        )}
                        <span className={`px-1.5 py-0.5 rounded border text-[10px] ${style.badge}`}>
                          {style.label}
                        </span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span className="text-[var(--text-muted)]">{task.categoryLabel}</span>
                      </span>
                      {task.badgeText && (
                        <span className="font-mono text-[11px] font-bold text-[var(--text)] tabular-nums">
                          {task.badgeText}
                        </span>
                      )}
                    </div>

                    <div>
                      <h4 className="font-display text-xs font-bold text-[var(--text)]">
                        {task.title}
                      </h4>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-relaxed">
                        {task.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleTaskAction(task)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] text-xs font-bold rounded-lg bg-[var(--blue-fill)] text-[var(--on-blue)] hover:brightness-110 cursor-pointer active:scale-[0.98] transition-all whitespace-nowrap"
                      >
                        <span>{task.ctaLabel}</span>
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleSnooze(task.id, 3600_000)}
                          title="Snooze 1 hour"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] text-[11px] font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer active:scale-95 transition-all whitespace-nowrap"
                        >
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          1h
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDismiss(task.id)}
                          title="Dismiss task"
                          className="px-2.5 py-1.5 min-h-[32px] text-[11px] font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer active:scale-95 transition-all whitespace-nowrap"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </>
  );
}
