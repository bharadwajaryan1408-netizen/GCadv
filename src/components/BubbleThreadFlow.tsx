import React, { useEffect, useRef, useState } from 'react';
import { motion, useInView, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  FileText,
  MessageSquare,
  ShieldCheck,
} from 'lucide-react';

interface BubbleThreadLoaderProps {
  label?: string;
}

/**
 * Compact orbital 3-bubble + drawing-thread loader themed via CSS variables.
 */
export function BubbleThreadLoader({ label = 'Connecting workspace...' }: BubbleThreadLoaderProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="flex flex-col items-center justify-center gap-3">
      <div className="relative w-36 h-36 flex items-center justify-center">
        <svg
          viewBox="0 0 180 180"
          className="w-full h-full overflow-visible"
          aria-hidden="true"
        >
          {/* Connecting circular thread drawing smoothly around the 3 bubbles */}
          <motion.circle
            cx="90"
            cy="92"
            r="46"
            fill="none"
            stroke="var(--text)"
            strokeWidth="2.8"
            strokeLinecap="round"
            initial={prefersReducedMotion ? false : { pathLength: 0, rotate: -90 }}
            animate={
              prefersReducedMotion
                ? { pathLength: 1 }
                : { pathLength: [0, 1, 1, 0], rotate: [-90, -90, 270, 270] }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 2.6, repeat: Infinity, ease: 'easeInOut', times: [0, 0.5, 0.85, 1] }
            }
            style={{ originX: '90px', originY: '92px' }}
          />

          {/* Bubble 1: Top-Right Coral Pink */}
          <motion.g
            initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
            animate={
              prefersReducedMotion
                ? { scale: 1, opacity: 1 }
                : { scale: [0, 1.12, 1, 1, 0], opacity: [0, 1, 1, 1, 0] }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 2.6, repeat: Infinity, times: [0, 0.14, 0.22, 0.86, 1] }
            }
            style={{ originX: '104px', originY: '48px' }}
          >
            <circle cx="104" cy="48" r="28" fill="var(--surface)" stroke="var(--text)" strokeWidth="2.8" />
            <path d="M81 62 A27 27 0 0 0 127 62 Q104 52 81 62 Z" fill="#F43F5E" stroke="var(--text)" strokeWidth="2" />
            <circle cx="104" cy="43" r="8.5" fill="var(--amber-tint)" stroke="var(--text)" strokeWidth="2.2" />
            <path d="M84 41 A21 21 0 0 1 93 29" fill="none" stroke="var(--green-fill)" strokeWidth="2" strokeLinecap="round" />
          </motion.g>

          {/* Bubble 2: Left Teal Cyan */}
          <motion.g
            initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
            animate={
              prefersReducedMotion
                ? { scale: 1, opacity: 1 }
                : { scale: [0, 0, 1.12, 1, 1, 0], opacity: [0, 0, 1, 1, 1, 0] }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 2.6, repeat: Infinity, times: [0, 0.16, 0.3, 0.38, 0.88, 1] }
            }
            style={{ originX: '44px', originY: '98px' }}
          >
            <circle cx="44" cy="98" r="26" fill="var(--surface)" stroke="var(--text)" strokeWidth="2.8" />
            <path d="M23 111 A25 25 0 0 0 65 111 Q44 102 23 111 Z" fill="#06B6D4" stroke="var(--text)" strokeWidth="2" />
            <circle cx="44" cy="93" r="8" fill="var(--amber-tint)" stroke="var(--text)" strokeWidth="2.2" />
            <path d="M26 91 A19 19 0 0 1 34 80" fill="none" stroke="var(--green-fill)" strokeWidth="2" strokeLinecap="round" />
          </motion.g>

          {/* Bubble 3: Bottom-Right Amber */}
          <motion.g
            initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
            animate={
              prefersReducedMotion
                ? { scale: 1, opacity: 1 }
                : { scale: [0, 0, 1.12, 1, 1, 0], opacity: [0, 0, 1, 1, 1, 0] }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 2.6, repeat: Infinity, times: [0, 0.32, 0.46, 0.54, 0.9, 1] }
            }
            style={{ originX: '122px', originY: '128px' }}
          >
            <circle cx="122" cy="128" r="27" fill="var(--surface)" stroke="var(--text)" strokeWidth="2.8" />
            <path d="M100 142 A26 26 0 0 0 144 142 Q122 132 100 142 Z" fill="var(--amber)" stroke="var(--text)" strokeWidth="2" />
            <circle cx="122" cy="123" r="8.2" fill="var(--amber-tint)" stroke="var(--text)" strokeWidth="2.2" />
            <path d="M103 121 A20 20 0 0 1 112 109" fill="none" stroke="var(--green-fill)" strokeWidth="2" strokeLinecap="round" />
          </motion.g>
        </svg>
      </div>
      <p className="font-mono text-xs font-semibold text-[var(--text-muted)] tracking-wide">{label}</p>
    </div>
  );
}

interface BubbleFlowShowcaseProps {
  onGetStarted?: () => void;
  disabled?: boolean;
}

const FLOW_BUBBLES = [
  {
    num: '01',
    title: 'Profile',
    sub: 'Instant Resume',
    crescent: '#06B6D4',
    glowColor: 'rgba(6, 182, 212, 0.28)',
    Icon: FileText,
    cx: 100,
    cy: 112,
  },
  {
    num: '02',
    title: 'Verify',
    sub: 'KYC & Trade',
    crescent: '#F43F5E',
    glowColor: 'rgba(244, 63, 94, 0.28)',
    Icon: BadgeCheck,
    cx: 300,
    cy: 64,
  },
  {
    num: '03',
    title: 'Connect',
    sub: 'Chat & WhatsApp',
    crescent: '#3B82F6',
    glowColor: 'rgba(59, 130, 246, 0.28)',
    Icon: MessageSquare,
    cx: 500,
    cy: 112,
  },
  {
    num: '04',
    title: 'Hired',
    sub: 'Shift Confirmed',
    crescent: '#F59E0B',
    glowColor: 'rgba(245, 158, 11, 0.28)',
    Icon: Briefcase,
    cx: 700,
    cy: 64,
  },
  {
    num: '05',
    title: '₹0 Shield',
    sub: '30-Day Cover',
    crescent: '#22C55E',
    glowColor: 'rgba(34, 197, 94, 0.28)',
    Icon: ShieldCheck,
    cx: 900,
    cy: 112,
  },
] as const;

const THREAD_SEGMENTS = [
  'M 100 112 C 175 112, 225 64, 300 64',
  'M 300 64 C 375 64, 425 112, 500 112',
  'M 500 112 C 575 112, 625 64, 700 64',
  'M 700 64 C 775 64, 825 112, 900 112',
];

const FULL_THREAD_PATH =
  'M 100 112 C 175 112, 225 64, 300 64 C 375 64, 425 112, 500 112 C 575 112, 625 64, 700 64 C 775 64, 825 112, 900 112';

/**
 * Interactive 5-stage bubble-pop + connected thread showcase for LandingPortal.
 */
export function BubbleFlowShowcase({ onGetStarted, disabled }: BubbleFlowShowcaseProps) {
  const prefersReducedMotion = useReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isInView = useInView(containerRef, { once: true, amount: 0.25 });

  const [poppedCount, setPoppedCount] = useState<number>(prefersReducedMotion ? 5 : 0);
  const [threadStep, setThreadStep] = useState<number>(prefersReducedMotion ? 4 : 0);
  const [flowComplete, setFlowComplete] = useState<boolean>(Boolean(prefersReducedMotion));
  const [runKey, setRunKey] = useState<number>(0);

  useEffect(() => {
    if (prefersReducedMotion) {
      setPoppedCount(5);
      setThreadStep(4);
      setFlowComplete(true);
      return;
    }
    if (!isInView && runKey === 0) return;

    setPoppedCount(0);
    setThreadStep(0);
    setFlowComplete(false);

    const timers: number[] = [];

    for (let i = 0; i < 5; i += 1) {
      const popDelay = i * 540 + 120;
      timers.push(window.setTimeout(() => setPoppedCount(i + 1), popDelay));
      if (i < 4) {
        timers.push(window.setTimeout(() => setThreadStep(i + 1), popDelay + 230));
      }
    }
    timers.push(window.setTimeout(() => setFlowComplete(true), 4 * 540 + 580));
    timers.push(window.setTimeout(() => setRunKey((prev) => prev + 1), 6400));

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [isInView, runKey, prefersReducedMotion]);

  return (
    <div
      ref={containerRef}
      className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 sm:p-8 shadow-sm space-y-6 overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg sm:text-2xl font-extrabold text-[var(--text)] tracking-tight">
          How Everything Connects
        </h2>
      </div>

      {/* Desktop Animated Curved Thread + Pop-Out Vector Bubbles */}
      <div className="hidden lg:block relative">
        <svg
          key={`svg-desktop-${runKey}`}
          viewBox="0 0 1000 190"
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label="GoConnect 5-stage connected workflow from Profile to 30-day replacement cover"
        >
          {/* Faint guide thread */}
          <path
            d={FULL_THREAD_PATH}
            fill="none"
            stroke="var(--border)"
            strokeWidth="3"
            strokeDasharray="6 6"
          />

          {/* Drawing thread segments connecting each bubble as it pops out */}
          {THREAD_SEGMENTS.map((d, idx) => {
            const isDrawn = threadStep >= idx + 1;
            return (
              <motion.path
                key={`seg-${runKey}-${idx}`}
                d={d}
                fill="none"
                stroke="var(--text)"
                strokeWidth="3.2"
                strokeLinecap="round"
                initial={prefersReducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
                animate={{ pathLength: isDrawn ? 1 : 0 }}
                transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
              />
            );
          })}

          {/* Traveling pulse along completed thread */}
          {flowComplete && !prefersReducedMotion && (
            <motion.path
              d={FULL_THREAD_PATH}
              fill="none"
              stroke="var(--green-fill)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray="18 220"
              initial={{ strokeDashoffset: 0 }}
              animate={{ strokeDashoffset: -960 }}
              transition={{ duration: 2.4, repeat: Infinity, ease: 'linear' }}
            />
          )}

          {/* 5 Vector Bubbles popping out sequentially */}
          {FLOW_BUBBLES.map((bubble, idx) => {
            const isPopped = poppedCount >= idx + 1;
            const Icon = bubble.Icon;
            const r = 42;
            return (
              <motion.g
                key={`bubble-${runKey}-${bubble.num}`}
                initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
                animate={
                  isPopped
                    ? { scale: 1, opacity: 1 }
                    : { scale: 0, opacity: 0 }
                }
                whileHover={prefersReducedMotion ? undefined : { scale: 1.09, y: -4 }}
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 18,
                }}
                style={{ originX: `${bubble.cx}px`, originY: `${bubble.cy}px`, cursor: 'pointer' }}
              >
                {/* Glow ring on final flow completion */}
                {flowComplete && (
                  <motion.circle
                    cx={bubble.cx}
                    cy={bubble.cy}
                    r={r + 8}
                    fill={bubble.glowColor}
                    initial={prefersReducedMotion ? { opacity: 0.45 } : { opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 0.55, scale: 1 }}
                    transition={{ duration: 0.4 }}
                  />
                )}

                {/* Crisp Surface Circle + Bold Theme Ink Border */}
                <circle
                  cx={bubble.cx}
                  cy={bubble.cy}
                  r={r}
                  fill="var(--bg)"
                  stroke="var(--text)"
                  strokeWidth="3"
                />

                {/* Vibrant Bottom Crescent Accent */}
                <path
                  d={`M ${bubble.cx - 34} ${bubble.cy + 21} A ${r - 1} ${r - 1} 0 0 0 ${bubble.cx + 34} ${bubble.cy + 21} Q ${bubble.cx} ${bubble.cy + 6} ${bubble.cx - 34} ${bubble.cy + 21} Z`}
                  fill={bubble.crescent}
                  stroke="var(--text)"
                  strokeWidth="2.2"
                />

                {/* Top-Left Specular Reflection Arcs */}
                <path
                  d={`M ${bubble.cx - 28} ${bubble.cy - 10} A 30 30 0 0 1 ${bubble.cx - 14} ${bubble.cy - 27}`}
                  fill="none"
                  stroke="var(--green-fill)"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <circle cx={bubble.cx - 8} cy={bubble.cy - 30} r="1.6" fill="var(--text)" />

                {/* Stage Number Dot */}
                <circle
                  cx={bubble.cx + 28}
                  cy={bubble.cy - 28}
                  r="11"
                  fill="var(--text)"
                  stroke="var(--bg)"
                  strokeWidth="2"
                />
                <text
                  x={bubble.cx + 28}
                  y={bubble.cy - 24}
                  textAnchor="middle"
                  fill="var(--bg)"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {bubble.num}
                </text>

                {/* Crisp Center Icon via foreignObject */}
                <foreignObject
                  x={bubble.cx - 14}
                  y={bubble.cy - 22}
                  width="28"
                  height="28"
                >
                  <div className="w-7 h-7 flex items-center justify-center text-[var(--text)]">
                    <Icon className="w-6 h-6" strokeWidth={2.2} />
                  </div>
                </foreignObject>

                {/* Clean Title + Sub below bubble */}
                <text
                  x={bubble.cx}
                  y={bubble.cy + 64}
                  textAnchor="middle"
                  fill="var(--text)"
                  fontSize="14"
                  fontWeight="800"
                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                >
                  {bubble.title}
                </text>
                <text
                  x={bubble.cx}
                  y={bubble.cy + 81}
                  textAnchor="middle"
                  fill="var(--text-muted)"
                  fontSize="11.5"
                  fontWeight="600"
                  fontFamily="Public Sans, system-ui, sans-serif"
                >
                  {bubble.sub}
                </text>
              </motion.g>
            );
          })}
        </svg>
      </div>

      {/* Mobile / Tablet Vertical Bubble + Thread Layout */}
      <div className="lg:hidden relative flex flex-col items-center gap-1 py-2">
        {FLOW_BUBBLES.map((bubble, idx) => {
          const Icon = bubble.Icon;
          const isPopped = poppedCount >= idx + 1;
          const showThread = threadStep >= idx + 1;

          return (
            <React.Fragment key={`mob-${runKey}-${bubble.num}`}>
              <motion.div
                initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
                animate={isPopped ? { scale: 1, opacity: 1 } : { scale: 0.4, opacity: 0.12 }}
                transition={{ type: 'spring', stiffness: 400, damping: 19 }}
                className="flex items-center gap-4 w-full max-w-xs"
              >
                {/* Vector Bubble */}
                <div
                  className="relative w-16 h-16 rounded-full bg-[var(--bg)] border-[2.5px] border-[var(--text)] flex items-center justify-center shrink-0 overflow-hidden shadow-sm"
                  style={
                    flowComplete
                      ? { boxShadow: `0 0 0 4px ${bubble.glowColor}` }
                      : undefined
                  }
                >
                  <div
                    className="absolute inset-x-0 bottom-0 h-4 border-t-[2px] border-[var(--text)]"
                    style={{ backgroundColor: bubble.crescent }}
                  />
                  <Icon className="w-6 h-6 text-[var(--text)] -mt-2 relative z-10" strokeWidth={2.2} />
                  <span className="absolute top-1.5 left-2.5 w-2 h-2 rounded-full border-t-2 border-l-2 border-[var(--green-fill)] rotate-12" />
                </div>

                {/* Bubble Label */}
                <div className="min-w-0">
                  <span className="font-mono text-[11px] font-bold text-[var(--text-muted)] tabular-nums">
                    {bubble.num}
                  </span>
                  <h3 className="font-display text-sm font-extrabold text-[var(--text)]">
                    {bubble.title}
                  </h3>
                  <p className="text-xs font-medium text-[var(--text-muted)]">{bubble.sub}</p>
                </div>
              </motion.div>

              {/* Vertical Drawing Thread between mobile bubbles */}
              {idx < FLOW_BUBBLES.length - 1 && (
                <div className="w-full max-w-xs pl-[30px] h-6 flex items-center">
                  <div className="w-[3px] h-full bg-[var(--border)] rounded-full overflow-hidden">
                    <motion.div
                      initial={prefersReducedMotion ? { scaleY: 1 } : { scaleY: 0 }}
                      animate={{ scaleY: showThread ? 1 : 0 }}
                      transition={{ duration: 0.28, ease: 'easeOut' }}
                      style={{ transformOrigin: 'top' }}
                      className="w-full h-full bg-[var(--text)]"
                    />
                  </div>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Final Connected Flow Reveal Bar (adapts cleanly to Light & Dark themes) */}
      <motion.div
        animate={flowComplete ? { scale: 1, opacity: 1 } : { scale: 0.995, opacity: 0.95 }}
        transition={{ duration: 0.35 }}
        className="bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] rounded-xl px-4 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 sm:gap-2 text-xs font-bold">
          {FLOW_BUBBLES.map((b, i) => {
            const active = poppedCount >= i + 1;
            return (
              <React.Fragment key={`pill-${b.num}`}>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-all duration-300 ${
                    active
                      ? 'bg-[var(--bg)] text-[var(--text)] border-[var(--blue-text)]/40 shadow-xs'
                      : 'bg-[var(--surface)] text-[var(--text-muted)] border-[var(--border)] opacity-70'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: b.crescent }}
                    aria-hidden="true"
                  />
                  <span>{b.title}</span>
                </span>
                {i < FLOW_BUBBLES.length - 1 && (
                  <ArrowRight
                    className={`w-3.5 h-3.5 transition-colors duration-300 ${
                      threadStep >= i + 1
                        ? 'text-[var(--green-text)]'
                        : 'text-[var(--text-muted)] opacity-40'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {onGetStarted && (
          <button
            type="button"
            disabled={disabled}
            onClick={onGetStarted}
            className="inline-flex items-center gap-1.5 px-4 min-h-[40px] py-1.5 bg-[var(--green-fill)] hover:opacity-90 text-[var(--on-green)] text-xs font-extrabold rounded-lg transition-opacity whitespace-nowrap shrink-0"
          >
            <span>Start Now</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </motion.div>
    </div>
  );
}
