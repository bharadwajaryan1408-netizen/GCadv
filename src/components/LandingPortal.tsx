import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  FileText,
  Globe,
  MessageSquare,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  LANGUAGE_REGIONS,
  START_TRANSLATIONS,
  SupportedLanguage,
} from '../lib/i18n';
import { ActiveWorkspaceRole } from '../types/hiring';
import { BubbleFlowShowcase } from './BubbleThreadFlow';
import { GoConnectLogo } from './GoConnectLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeSwitcher } from './ThemeSwitcher';
import warehouseImg from '../assets/images/india_logistics_warehouse_1796963472216.jpg';
import electricianImg from '../assets/images/india_industrial_technician_1796963472381.jpg';
import deliveryFleetImg from '../assets/images/india_delivery_fleet_1796963473666.jpg';
import workforceFloorImg from '../assets/images/hero_workforce_floor_1796961636461.jpg';

interface LandingPortalProps {
  language: SupportedLanguage;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onSelectDomain: (domain?: ActiveWorkspaceRole) => void;
  signingIn: boolean;
  authError: string | null;
}

const WHATSAPP_SUPPORT_HREF =
  'https://wa.me/918294505617?text=' +
  encodeURIComponent('Hello GoConnect Support, I need help getting started.');

export function LandingPortal({
  language,
  onChangeLanguage,
  onSelectDomain,
  signingIn,
  authError,
}: LandingPortalProps) {
  const t = START_TRANSLATIONS[language];
  const prefersReducedMotion = useReducedMotion();
  const [activeStep, setActiveStep] = useState<0 | 1 | 2 | 3>(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveStep((prev) => ((prev + 1) % 4) as 0 | 1 | 2 | 3);
    }, 3800);
    return () => window.clearInterval(timer);
  }, [prefersReducedMotion]);

  const markImageFailed = (src: string) => {
    setFailedImages((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
  };

  const processSteps = [
    {
      num: '01',
      title: t.step1Title,
      short: t.step1Short,
      image: warehouseImg,
      alt: 'Indian logistics warehouse supervisor and cargo handlers organizing shipments',
      Icon: FileText,
    },
    {
      num: '02',
      title: t.step2Title,
      short: t.step2Short,
      image: electricianImg,
      alt: 'Indian industrial electrician inspecting a machine control cabinet',
      Icon: BadgeCheck,
    },
    {
      num: '03',
      title: t.step3Title,
      short: t.step3Short,
      image: deliveryFleetImg,
      alt: 'Indian fleet drivers and dispatch coordinator checking cargo manifests',
      Icon: MessageSquare,
    },
    {
      num: '04',
      title: t.step4Title,
      short: t.step4Short,
      image: workforceFloorImg,
      alt: 'Indian industrial floor team covered under 30-day replacement guarantee',
      Icon: ShieldCheck,
    },
  ];

  const currentVisual = processSteps[activeStep];

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] flex flex-col overflow-x-clip">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--border)]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <GoConnectLogo size="md" animated reloadOnClick />

          <nav
            aria-label="Landing Navigation"
            className="hidden xl:flex items-center gap-6 text-sm font-medium text-[var(--text-muted)]"
          >
            <a
              href="#how-it-works"
              className="hover:text-[var(--text)] transition-colors whitespace-nowrap shrink-0"
            >
              {t.flowTitle}
            </a>
            <a
              href="#capabilities"
              className="hover:text-[var(--text)] transition-colors whitespace-nowrap shrink-0"
            >
              Journey Flow
            </a>
            <a
              href="#support"
              className="hover:text-[var(--text)] transition-colors whitespace-nowrap shrink-0"
            >
              Support
            </a>
          </nav>

          {/* Right Controls: Theme + Language + Location Detect + Install + Sign In */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <ThemeSwitcher language={language} compact />

            <div
              className="relative inline-flex items-center gap-1 min-h-[48px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--blue-text)] rounded-xl px-3 cursor-pointer"
              title={`${LANGUAGE_REGIONS.find((l) => l.code === language)?.label ?? 'English'} (${LANGUAGE_REGIONS.find((l) => l.code === language)?.region ?? ''})`}
            >
              <Globe className="w-4 h-4 text-[var(--blue-text)] shrink-0" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold text-[var(--text)] tracking-wide">
                {LANGUAGE_REGIONS.find((l) => l.code === language)?.shortCode ?? 'ENG'}
              </span>
              <label htmlFor="region-lang-select" className="sr-only">
                Language by location
              </label>
              <select
                id="region-lang-select"
                value={language}
                onChange={(e) => onChangeLanguage(e.target.value as SupportedLanguage)}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              >
                {LANGUAGE_REGIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.shortCode} · {opt.nativeName} ({opt.region})
                  </option>
                ))}
              </select>
            </div>

            <PWAInstallButton compact />

            <motion.button
              type="button"
              whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
              onClick={() => onSelectDomain()}
              disabled={signingIn}
              className="px-4 min-h-[48px] text-xs sm:text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 disabled:opacity-60 rounded-xl transition-opacity whitespace-nowrap shrink-0"
            >
              {signingIn ? t.connecting : t.signIn}
            </motion.button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full">
        {/* Hero Split */}
        <section id="start" className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-8 lg:pt-10 lg:pb-10">
          {authError && (
            <div className="mb-6 p-3.5 bg-[var(--danger-tint)] border border-[var(--danger)] rounded-xl text-sm text-[var(--danger)] flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{authError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-stretch">
            {/* Left Zone: Headline + Vertical Portal Sign-In Buttons + Theme Picker */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 sm:p-8 shadow-sm flex flex-col justify-between gap-6"
            >
              <div className="space-y-4">
                <h1 className="font-display text-[clamp(1.9rem,3.2vw,2.75rem)] font-extrabold text-[var(--text)] leading-[1.08] tracking-tight text-balance">
                  {language === 'en' ? (
                    <>
                      One trusted hub for{' '}
                      <span className="underline decoration-[var(--green-fill)] decoration-[3px] underline-offset-4">
                        skilled trades
                      </span>{' '}
                      and teams.
                    </>
                  ) : (
                    t.heroTitle
                  )}
                </h1>

                <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
                  {t.heroSubtitle}
                </p>
              </div>

              {/* Vertical Portal Sign-In Buttons */}
              <div className="space-y-4">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t.choosePortal}
                </p>

                <div className="flex flex-col gap-3">
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => onSelectDomain('employer')}
                    className="w-full min-h-[52px] inline-flex items-center justify-between gap-3 px-5 py-3.5 bg-[var(--green-fill)] hover:opacity-90 disabled:opacity-60 text-[var(--on-green)] text-sm font-bold rounded-xl transition-opacity"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{t.employerAction}</span>
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => onSelectDomain('candidate')}
                    className="w-full min-h-[52px] inline-flex items-center justify-between gap-3 px-5 py-3.5 bg-[var(--blue-tint)] hover:bg-[var(--surface-2)] disabled:opacity-60 text-[var(--blue-text)] border border-[var(--border)] text-sm font-bold rounded-xl transition-colors"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{t.employeeAction}</span>
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>
                </div>

                <p className="pt-1 text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="inline-flex items-center gap-1 font-medium text-[var(--green-text)]">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Aadhaar &amp; Trade Verified
                  </span>
                  <span aria-hidden="true" className="text-[var(--text-muted)] opacity-50">
                    ·
                  </span>
                  <span>30-Day ₹0 Replacement</span>
                  <span aria-hidden="true" className="text-[var(--text-muted)] opacity-50">
                    ·
                  </span>
                  <span>Direct WhatsApp Support</span>
                </p>
              </div>
            </motion.div>

            {/* Right Zone: Visual & Interactive Hiring Process Graphic */}
            <motion.div
              id="how-it-works"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 sm:p-8 shadow-sm flex flex-col justify-between gap-5"
            >
              <div className="flex items-center justify-between gap-4">
                <h2 className="font-display text-sm font-bold text-[var(--text)]">{t.flowTitle}</h2>
                <span className="font-mono text-xs font-semibold text-[var(--blue-text)] tabular-nums">
                  {currentVisual.num} / 04
                </span>
              </div>

              {/* Animated Visual Stage Canvas */}
              <div className="relative flex-1 min-h-[240px] sm:min-h-[280px] rounded-xl overflow-hidden border border-[var(--border)] bg-[#0B1220]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeStep}
                    initial={prefersReducedMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0"
                  >
                    {!failedImages[currentVisual.image] ? (
                      <motion.img
                        src={currentVisual.image}
                        alt={currentVisual.alt}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() => markImageFailed(currentVisual.image)}
                        initial={prefersReducedMotion ? false : { scale: 1.04 }}
                        animate={{ scale: 1 }}
                        transition={{ duration: 3.8, ease: 'easeOut' }}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[var(--hero-gradient-from)] via-[var(--hero-gradient-via)] to-[var(--hero-gradient-to)]" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B1220]/95 via-[#0B1220]/40 to-[#1D4ED8]/20" />

                    {/* Animated Progress Bar along top edge of stage */}
                    {!prefersReducedMotion && (
                      <motion.div
                        key={`bar-${activeStep}`}
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 3.8, ease: 'linear' }}
                        style={{ transformOrigin: 'left' }}
                        className="absolute top-0 inset-x-0 h-1 bg-[#22C55E]"
                      />
                    )}

                    {/* Step Overlay Card */}
                    <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 flex items-end justify-between gap-4">
                      <motion.div
                        initial={prefersReducedMotion ? false : { y: 10, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                        className="space-y-1.5 text-[#E6EDF7]"
                      >
                        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#4ADE80]">
                          <currentVisual.Icon className="w-4 h-4" aria-hidden="true" />
                          <span>
                            {currentVisual.num}. {currentVisual.title}
                          </span>
                        </div>
                        <p className="font-display text-lg sm:text-xl font-bold leading-snug">
                          {currentVisual.short}
                        </p>
                      </motion.div>

                      <motion.div
                        initial={prefersReducedMotion ? false : { y: 12, opacity: 0, scale: 0.96 }}
                        animate={{ y: 0, opacity: 1, scale: 1 }}
                        transition={{ duration: 0.32, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                        className="hidden sm:flex items-center gap-3 bg-[var(--bg)]/95 backdrop-blur rounded-xl px-4 py-3 text-[var(--text)] shrink-0 shadow-sm border border-[var(--border)]"
                      >
                        {activeStep === 0 && (
                          <>
                            <div className="w-8 h-8 rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] flex items-center justify-center">
                              <FileText className="w-4 h-4" aria-hidden="true" />
                            </div>
                            <div className="text-xs">
                              <p className="font-bold font-mono">TG-RES-8842</p>
                              <p className="text-[var(--text-muted)]">Digital Resume Saved</p>
                            </div>
                          </>
                        )}
                        {activeStep === 1 && (
                          <>
                            <div className="w-8 h-8 rounded-lg bg-[var(--green-tint)] text-[var(--green-text)] flex items-center justify-center">
                              <BadgeCheck className="w-4 h-4" aria-hidden="true" />
                            </div>
                            <div className="text-xs">
                              <p className="font-bold">Verified Trade</p>
                              <p className="text-[var(--text-muted)]">Admin Approved</p>
                            </div>
                          </>
                        )}
                        {activeStep === 2 && (
                          <>
                            <div className="w-8 h-8 rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] flex items-center justify-center">
                              <Briefcase className="w-4 h-4" aria-hidden="true" />
                            </div>
                            <div className="text-xs">
                              <p className="font-bold">Shift Confirmed</p>
                              <p className="text-[var(--text-muted)]">Direct Chat Active</p>
                            </div>
                          </>
                        )}
                        {activeStep === 3 && (
                          <>
                            <div className="w-8 h-8 rounded-lg bg-[var(--green-tint)] text-[var(--green-text)] flex items-center justify-center">
                              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                            </div>
                            <div className="text-xs">
                              <p className="font-bold font-mono">₹0 Fee</p>
                              <p className="text-[var(--text-muted)]">30-Day Replacement</p>
                            </div>
                          </>
                        )}
                      </motion.div>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Interactive 4-Step Graphic Stepper */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {processSteps.map((stepItem, idx) => {
                  const Icon = stepItem.Icon;
                  const isCurrent = activeStep === idx;
                  return (
                    <motion.button
                      key={stepItem.num}
                      type="button"
                      whileHover={prefersReducedMotion ? undefined : { y: -2 }}
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                      onClick={() => setActiveStep(idx as 0 | 1 | 2 | 3)}
                      className={`text-left p-3 min-h-[48px] rounded-xl border transition-colors duration-150 ${
                        isCurrent
                          ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                          : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:border-[var(--blue-text)]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <Icon
                          className={`w-4 h-4 ${
                            isCurrent ? 'text-[#4ADE80]' : 'text-[var(--blue-text)]'
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            isCurrent ? 'text-[var(--on-blue)] opacity-85' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {stepItem.num}
                        </span>
                      </div>
                      <p className="text-xs font-bold truncate">{stepItem.title}</p>
                      <p
                        className={`text-[11px] truncate mt-0.5 ${
                          isCurrent ? 'text-[var(--on-blue)] opacity-85' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {stepItem.short}
                      </p>
                    </motion.button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        </section>

        {/* Animated Pop-Out Bubbles + Thread Line Flow */}
        <section
          id="capabilities"
          className="max-w-7xl mx-auto px-4 sm:px-6 pt-2 pb-12"
        >
          <BubbleFlowShowcase
            onGetStarted={() => onSelectDomain()}
            disabled={signingIn}
          />
        </section>
      </main>

      {/* Theme-Consistent Footer */}
      <footer id="support" className="border-t border-[var(--border)] bg-[var(--surface)] text-[var(--text)]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-center gap-3 text-center sm:text-left">
            <GoConnectLogo size="sm" />
            <span className="hidden sm:inline text-[var(--border)]" aria-hidden="true">
              |
            </span>
            <p className="font-display text-sm font-semibold text-[var(--green-text)] tracking-tight">
              Go together, Grow together
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => onSelectDomain('candidate')}
              className="text-[var(--text-muted)] hover:text-[var(--text)] font-medium transition-colors whitespace-nowrap min-h-[40px]"
            >
              {t.employeeTitle}
            </button>
            <span className="text-[var(--border)]" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => onSelectDomain('employer')}
              className="text-[var(--text-muted)] hover:text-[var(--text)] font-medium transition-colors whitespace-nowrap min-h-[40px]"
            >
              {t.employerTitle}
            </button>
            <span className="text-[var(--border)]" aria-hidden="true">
              ·
            </span>
            <a
              href={WHATSAPP_SUPPORT_HREF}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[var(--green-text)] hover:underline font-semibold whitespace-nowrap min-h-[40px]"
            >
              <span>WhatsApp: +91 8294505617</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
