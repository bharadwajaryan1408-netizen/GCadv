import React, { useMemo, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Coins,
  HelpCircle,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { isEntitlementActive } from '../lib/billingService';
import {
  BUNDLE_TIERS,
  CREDIT_PACKS,
  HIRING_PIPELINE_STAGES,
  PLANS_COPY,
} from '../lib/paymentGateway';
import { BLUE_COLLAR_TRADES, GREY_COLLAR_TRADES } from '../lib/validation';
import {
  EmployerEntitlement,
  HiringBrief,
  SubscriptionPlan,
} from '../types/hiring';
import { CheckoutItem } from './EmployerCheckoutModal';

interface EmployerPlansPageProps {
  employerId: string;
  employerName: string;
  entitlement: EmployerEntitlement | null;
  plans: SubscriptionPlan[];
  hiringBriefs: HiringBrief[];
  onStartCheckout: (item: CheckoutItem) => void;
  onUpdateAutoTopUp: (enabled: boolean, packAmountInr: number) => Promise<void>;
  onGoToBilling: () => void;
}

export function EmployerPlansPage({
  employerId,
  employerName,
  entitlement,
  plans,
  hiringBriefs,
  onStartCheckout,
  onUpdateAutoTopUp,
  onGoToBilling,
}: EmployerPlansPageProps) {
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [modelTab, setModelTab] = useState<'bundle' | 'pay_per_cv' | 'hiring_support'>('bundle');
  const [assuranceByPlan, setAssuranceByPlan] = useState<Record<string, boolean>>({});
  const [showAssuranceModal, setShowAssuranceModal] = useState(false);

  // Full Hiring Support brief form
  const [roleTitle, setRoleTitle] = useState('');
  const [tradeCategory, setTradeCategory] = useState<string>(BLUE_COLLAR_TRADES[0]);
  const [city, setCity] = useState('Pune');
  const [workersCount, setWorkersCount] = useState('10');
  const [salaryPerMonthInr, setSalaryPerMonthInr] = useState('22000');
  const [startDate, setStartDate] = useState(() =>
    new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10)
  );
  const [briefNotes, setBriefNotes] = useState('');
  const [submittingBrief, setSubmittingBrief] = useState(false);
  const [briefSuccess, setBriefSuccess] = useState<string | null>(null);
  const [briefError, setBriefError] = useState<string | null>(null);

  const copy = PLANS_COPY[lang];
  const allTrades = useMemo(() => [...BLUE_COLLAR_TRADES, ...GREY_COLLAR_TRADES], []);

  const bundleCards = useMemo(() => {
    const customPlans = plans.filter(
      (p) =>
        p.active &&
        (p.customForEmployerId === employerId ||
          (p.revenueModel === 'bundle' && !BUNDLE_TIERS.some((b) => b.code === p.code)))
    );

    const defaults = BUNDLE_TIERS.map((tier) => {
      const firestoreMatch = plans.find((p) => p.code === tier.code && p.active);
      return {
        id: firestoreMatch?.id || tier.id,
        code: tier.code,
        name: firestoreMatch?.name || (lang === 'hi' ? tier.nameHi : tier.name),
        priceInr: firestoreMatch?.priceInr ?? tier.priceInr,
        jobPostLimit: firestoreMatch?.jobPostLimit ?? tier.jobPosts,
        cvUnlocksLimit: firestoreMatch?.cvUnlocksLimit ?? tier.cvUnlocks,
        validityDays: firestoreMatch?.validityDays ?? tier.validityDays,
        assuranceAddonInr: firestoreMatch?.assuranceAddonInr ?? tier.assuranceAddonInr,
        targetAudience:
          firestoreMatch?.targetAudience || (lang === 'hi' ? tier.taglineHi : tier.tagline),
        isCustom: false,
      };
    });

    const mappedCustom = customPlans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      priceInr: p.priceInr,
      jobPostLimit: p.jobPostLimit,
      cvUnlocksLimit: p.cvUnlocksLimit ?? 15,
      validityDays: p.validityDays ?? 30,
      assuranceAddonInr: p.assuranceAddonInr ?? 500,
      targetAudience: p.targetAudience,
      isCustom: Boolean(p.customForEmployerId),
    }));

    return [...mappedCustom, ...defaults];
  }, [plans, employerId, lang]);

  const handleSubmitHiringBrief = async (e: React.FormEvent) => {
    e.preventDefault();
    setBriefError(null);
    setBriefSuccess(null);
    if (roleTitle.trim().length < 2 || city.trim().length < 2) {
      setBriefError('Please enter a valid role title and city.');
      return;
    }

    setSubmittingBrief(true);
    try {
      await addDoc(collection(db, 'hiringBriefs'), {
        employerId,
        companyName: employerName.trim().slice(0, 120) || 'Employer',
        roleTitle: roleTitle.trim().slice(0, 120),
        tradeCategory: tradeCategory.slice(0, 60),
        city: city.trim().slice(0, 80),
        workersCount: Math.max(1, Math.min(5000, Number(workersCount) || 1)),
        salaryPerMonthInr: Math.max(5000, Math.min(500000, Number(salaryPerMonthInr) || 18000)),
        startDate: startDate.slice(0, 32),
        notes: briefNotes.trim().slice(0, 1000),
        stage: 'brief',
        quoteTotalInr: 0,
        advancePercent: 30,
        advancePaidInr: 0,
        balancePaidInr: 0,
        accountManagerName: '',
        accountManagerPhone: '',
        adminNotes: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setRoleTitle('');
      setBriefNotes('');
      setBriefSuccess(
        'Hiring brief submitted! Our GoConnect Hiring Team will review and send your milestone quote here.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'hiringBriefs');
      setBriefError('Unable to submit hiring brief right now.');
    } finally {
      setSubmittingBrief(false);
    }
  };

  const activeBundle = isEntitlementActive(entitlement);

  return (
    <div className="space-y-6">
      {/* Header + Language Toggle */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--text)]">{copy.heading}</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">{copy.sub}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg border border-[var(--border)] p-1 bg-[var(--surface-2)]">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-bold rounded-md ${
                lang === 'en' ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm' : 'text-[var(--text-muted)]'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLang('hi')}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-bold rounded-md ${
                lang === 'hi' ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm' : 'text-[var(--text-muted)]'
              }`}
            >
              हिंदी
            </button>
          </div>
          <button
            type="button"
            onClick={onGoToBilling}
            className="px-3.5 py-2 min-h-[44px] text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 hover:brightness-95 rounded-lg"
          >
            Wallet &amp; Billing ({entitlement?.creditsBalance ?? 0} ₹ ·{' '}
            {activeBundle ? `${entitlement?.cvUnlocksRemaining ?? 0} unlocks` : 'No bundle'})
          </button>
        </div>
      </div>

      {/* 3 Revenue Model Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setModelTab('bundle')}
          className={`flex items-center justify-center gap-2 px-4 py-3 min-h-[48px] text-sm font-bold rounded-xl border transition-colors ${
            modelTab === 'bundle'
              ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
              : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
          }`}
        >
          <Briefcase className="w-4 h-4" aria-hidden="true" />
          {copy.tabBundles}
        </button>
        <button
          type="button"
          onClick={() => setModelTab('pay_per_cv')}
          className={`flex items-center justify-center gap-2 px-4 py-3 min-h-[48px] text-sm font-bold rounded-xl border transition-colors ${
            modelTab === 'pay_per_cv'
              ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
              : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
          }`}
        >
          <Coins className="w-4 h-4" aria-hidden="true" />
          {copy.tabPayPerCv}
        </button>
        <button
          type="button"
          onClick={() => setModelTab('hiring_support')}
          className={`flex items-center justify-center gap-2 px-4 py-3 min-h-[48px] text-sm font-bold rounded-xl border transition-colors ${
            modelTab === 'hiring_support'
              ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
              : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
          }`}
        >
          <Users className="w-4 h-4" aria-hidden="true" />
          {copy.tabHiringSupport}
        </button>
      </div>

      {/* Model 1: Bundles */}
      {modelTab === 'bundle' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--green-tint)] border border-[var(--green-text)]/30 rounded-xl px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-[var(--text)]">
              <ShieldCheck className="w-4 h-4 text-[var(--green-text)] shrink-0" aria-hidden="true" />
              <span>
                <strong>GoConnect Assurance:</strong> Add 30-day free worker replacement to any
                bundle.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowAssuranceModal(true)}
              className="inline-flex items-center gap-1 text-xs font-bold text-[var(--green-text)] underline min-h-[36px]"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              {copy.howAssuranceWorks}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {bundleCards.map((tier) => {
              const withAssurance = Boolean(assuranceByPlan[tier.id]);
              const displayPrice =
                tier.priceInr + (withAssurance ? tier.assuranceAddonInr : 0);
              const featured = tier.code === 'BUNDLE_GROWTH' || tier.isCustom;
              return (
                <div
                  key={tier.id}
                  className={`bg-[var(--surface)] border rounded-xl p-5 flex flex-col justify-between gap-4 ${
                    featured
                      ? 'border-[var(--blue-text)] ring-1 ring-[var(--blue-tint)]'
                      : 'border-[var(--border)]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-[var(--text)]">
                        {tier.name}
                      </h3>
                      {featured && (
                        <span className="px-2 py-0.5 text-[11px] font-bold bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/30 rounded">
                          {tier.isCustom ? 'Custom Offer' : 'Popular'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">{tier.targetAudience}</p>

                    <div className="pt-1">
                      <span className="font-mono text-2xl font-bold text-[var(--text)] tabular-nums">
                        ₹{displayPrice.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs text-[var(--text-muted)] ml-1.5">+ 18% GST</span>
                    </div>

                    <ul className="space-y-1.5 text-xs text-[var(--text)] pt-1">
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--green-text)] shrink-0" aria-hidden="true" />
                        <span>
                          <strong>{tier.jobPostLimit}</strong> published job posts
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--green-text)] shrink-0" aria-hidden="true" />
                        <span>
                          <strong>{tier.cvUnlocksLimit}</strong> full CV &amp; phone unlocks
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--green-text)] shrink-0" aria-hidden="true" />
                        <span>
                          <strong>{tier.validityDays} days</strong> validity
                        </span>
                      </li>
                    </ul>

                    <label className="flex items-start gap-2 p-2.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg cursor-pointer">
                      <input
                        type="checkbox"
                        checked={withAssurance}
                        onChange={(e) =>
                          setAssuranceByPlan((prev) => ({
                            ...prev,
                            [tier.id]: e.target.checked,
                          }))
                        }
                        className="mt-0.5 rounded border-[var(--border)] accent-[var(--blue-fill)]"
                      />
                      <span className="text-xs text-[var(--text)]">
                        <span className="font-semibold block">{copy.assuranceToggle}</span>
                        <span className="text-[var(--text-muted)] font-mono">
                          +₹{tier.assuranceAddonInr.toLocaleString('en-IN')}
                        </span>
                      </span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onStartCheckout({
                        revenueModel: 'bundle',
                        itemType: 'bundle',
                        planId: tier.id,
                        planName: `${tier.name} Bundle`,
                        baseAmountInr: tier.priceInr,
                        includeAssurance: withAssurance,
                        assuranceFeeInr: tier.assuranceAddonInr,
                        creditsToGrant: 0,
                        jobPostsToGrant: tier.jobPostLimit,
                        cvUnlocksToGrant: tier.cvUnlocksLimit,
                        validityDays: tier.validityDays,
                      })
                    }
                    className="w-full py-3 min-h-[48px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-xl"
                  >
                    {copy.chooseBundle} · ₹{displayPrice.toLocaleString('en-IN')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Model 2: Pay per CV */}
      {modelTab === 'pay_per_cv' && (
        <div className="space-y-5">
          {/* Wallet Balance + Auto Top-Up */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[var(--text-muted)]">Current Wallet Balance</p>
              <p className="font-mono text-2xl font-bold text-[var(--text)] tabular-nums mt-0.5">
                ₹{(entitlement?.creditsBalance ?? 0).toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Same candidate re-unlock is always ₹0 · 48h auto-refund if number is unreachable
              </p>
            </div>
            <label className="flex items-center gap-2.5 px-4 py-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(entitlement?.autoTopUpEnabled)}
                onChange={(e) => onUpdateAutoTopUp(e.target.checked, 500)}
                className="rounded border-[var(--border)] accent-[var(--blue-fill)]"
              />
              <div className="text-xs">
                <span className="font-bold text-[var(--text)] flex items-center gap-1">
                  <RefreshCw className="w-3.5 h-3.5 text-[var(--blue-text)]" aria-hidden="true" />
                  Auto Top-Up ₹500
                </span>
                <span className="text-[var(--text-muted)]">Auto-recharge wallet if credits run low</span>
              </div>
            </label>
          </div>

          {/* Credit Packs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {CREDIT_PACKS.map((pack) => {
              const totalCredits = pack.amountInr + pack.bonusCreditsInr;
              return (
                <div
                  key={pack.id}
                  className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <h3 className="font-display text-base font-bold text-[var(--text)]">
                      {pack.label}
                    </h3>
                    <div className="font-mono text-2xl font-bold text-[var(--text)] tabular-nums">
                      ₹{pack.amountInr.toLocaleString('en-IN')}
                      <span className="text-xs font-sans font-normal text-[var(--text-muted)] ml-1">
                        + GST
                      </span>
                    </div>
                    <p className="text-xs text-[var(--green-text)] font-semibold">
                      Credits added: ₹{totalCredits.toLocaleString('en-IN')}
                      {pack.bonusCreditsInr > 0
                        ? ` (includes ₹${pack.bonusCreditsInr} bonus)`
                        : ''}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Valid for {pack.validityDays} days · Unused balance carries forward
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onStartCheckout({
                        revenueModel: 'pay_per_cv',
                        itemType: 'credit_pack',
                        planId: pack.id,
                        planName: `${pack.label} (₹${totalCredits} Credits)`,
                        baseAmountInr: pack.amountInr,
                        includeAssurance: false,
                        assuranceFeeInr: 0,
                        creditsToGrant: totalCredits,
                        jobPostsToGrant: 0,
                        cvUnlocksToGrant: 0,
                        validityDays: pack.validityDays,
                      })
                    }
                    className="w-full py-3 min-h-[48px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-xl"
                  >
                    Buy ₹{pack.amountInr.toLocaleString('en-IN')} Credits
                  </button>
                </div>
              );
            })}
          </div>

          {/* CV Rate Card */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">
              Pay-per-CV Rate Card &amp; Buyer Protection
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-[var(--surface-2)] rounded-lg border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">Blue Collar · Standard</div>
                <div className="font-mono text-base font-bold text-[var(--text)] mt-0.5">₹29 / CV</div>
              </div>
              <div className="p-3 bg-[var(--surface-2)] rounded-lg border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">Blue Collar · Verified</div>
                <div className="font-mono text-base font-bold text-[var(--green-text)] mt-0.5">₹39 / CV</div>
              </div>
              <div className="p-3 bg-[var(--surface-2)] rounded-lg border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">Grey Collar · Standard</div>
                <div className="font-mono text-base font-bold text-[var(--text)] mt-0.5">₹49 / CV</div>
              </div>
              <div className="p-3 bg-[var(--surface-2)] rounded-lg border border-[var(--border)]">
                <div className="text-[var(--text-muted)]">Grey Collar · Verified</div>
                <div className="font-mono text-base font-bold text-[var(--green-text)] mt-0.5">₹69 / CV</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Model 3: Full Hiring Support */}
      {modelTab === 'hiring_support' && (
        <div className="space-y-5">
          {/* Submit Brief Form */}
          <form
            onSubmit={handleSubmitHiringBrief}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4"
          >
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                Request Managed Hiring Support
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Share your workforce brief. Our team sends a custom milestone quote (e.g. 30%
                advance, 70% on joining) and assigns a dedicated account manager.
              </p>
            </div>

            {briefError && (
              <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-xs text-[var(--danger)] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{briefError}</span>
              </div>
            )}
            {briefSuccess && (
              <div className="p-3 bg-[var(--green-tint)] border border-[var(--green-text)]/30 rounded-lg text-xs text-[var(--green-text)] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{briefSuccess}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  Role Title
                </label>
                <input
                  type="text"
                  required
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="e.g. Warehouse Pickers / CNC Operators"
                  className="w-full px-3 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">Trade</label>
                <select
                  value={tradeCategory}
                  onChange={(e) => setTradeCategory(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  {allTrades.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">City</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  Workers Needed
                </label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={workersCount}
                  onChange={(e) => setWorkersCount(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  Monthly Salary (₹)
                </label>
                <input
                  type="number"
                  min={5000}
                  value={salaryPerMonthInr}
                  onChange={(e) => setSalaryPerMonthInr(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  Target Start Date
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                Shift, Accommodation, or Skill Notes
              </label>
              <textarea
                rows={2}
                value={briefNotes}
                onChange={(e) => setBriefNotes(e.target.value)}
                placeholder="Mention shift timings, ITI/certification needs, or hostel support..."
                className="w-full px-3 py-2 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              />
            </div>

            <button
              type="submit"
              disabled={submittingBrief}
              className="px-5 py-3 min-h-[48px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-xl"
            >
              {submittingBrief ? 'Submitting Brief...' : 'Submit Hiring Brief for Quote'}
            </button>
          </form>

          {/* Active Briefs & Pipeline Tracker */}
          {hiringBriefs.length > 0 && (
            <div className="space-y-4">
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                Your Managed Hiring Briefs ({hiringBriefs.length})
              </h3>
              {hiringBriefs.map((brief) => {
                const stageIdx = Math.max(
                  0,
                  HIRING_PIPELINE_STAGES.findIndex((s) => s.key === brief.stage)
                );
                const advanceTargetInr = Math.round(
                  (brief.quoteTotalInr * brief.advancePercent) / 100
                );
                const advanceDueInr = Math.max(0, advanceTargetInr - brief.advancePaidInr);
                const balanceTargetInr = Math.max(0, brief.quoteTotalInr - advanceTargetInr);
                const balanceDueInr = Math.max(0, balanceTargetInr - brief.balancePaidInr);

                return (
                  <div
                    key={brief.id}
                    className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h4 className="font-display text-base font-bold text-[var(--text)]">
                          {brief.roleTitle} · {brief.workersCount} workers
                        </h4>
                        <p className="text-xs text-[var(--text-muted)]">
                          {brief.tradeCategory} · {brief.city} · ₹
                          {brief.salaryPerMonthInr.toLocaleString('en-IN')}/mo · Start{' '}
                          {brief.startDate}
                        </p>
                      </div>
                      {brief.accountManagerName ? (
                        <div className="px-3 py-2 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg text-xs">
                          <div className="text-[var(--text-muted)]">Account Manager</div>
                          <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                            {brief.accountManagerName}
                            {brief.accountManagerPhone && (
                              <a
                                href={`tel:${brief.accountManagerPhone}`}
                                className="inline-flex items-center gap-1 text-[var(--blue-text)] font-mono"
                              >
                                <PhoneCall className="w-3 h-3" aria-hidden="true" />
                                {brief.accountManagerPhone}
                              </a>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-[var(--amber)] font-semibold">
                          Awaiting Quote &amp; Account Manager Assignment
                        </span>
                      )}
                    </div>

                    {/* 7-Stage Pipeline Tracker */}
                    <div className="overflow-x-auto pb-1">
                      <div className="flex items-center gap-1.5 min-w-[620px]">
                        {HIRING_PIPELINE_STAGES.map((st, idx) => {
                          const completed = idx <= stageIdx;
                          return (
                            <div
                              key={st.key}
                              className={`flex-1 px-2.5 py-2 rounded-lg text-center text-[11px] font-semibold border ${
                                idx === stageIdx
                                  ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                                  : completed
                                    ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/30'
                                    : 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]'
                              }`}
                            >
                              {lang === 'hi' ? st.hi : st.en}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Milestone Quote Payment Actions */}
                    {brief.quoteTotalInr > 0 && (
                      <div className="p-3.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs space-y-0.5">
                          <div className="font-bold text-[var(--text)]">
                            Total Quote: ₹{brief.quoteTotalInr.toLocaleString('en-IN')} + GST (
                            {brief.advancePercent}% Advance / {100 - brief.advancePercent}% Joining)
                          </div>
                          <div className="text-[var(--text-muted)] font-mono tabular-nums">
                            Paid Advance: ₹{brief.advancePaidInr.toLocaleString('en-IN')} · Paid
                            Balance: ₹{brief.balancePaidInr.toLocaleString('en-IN')}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {advanceDueInr > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onStartCheckout({
                                  revenueModel: 'hiring_support',
                                  itemType: 'hiring_milestone',
                                  planId: `hiring_adv_${brief.id}`,
                                  planName: `Hiring Support Advance (${brief.roleTitle})`,
                                  baseAmountInr: advanceDueInr,
                                  includeAssurance: true,
                                  assuranceFeeInr: 0,
                                  creditsToGrant: 0,
                                  jobPostsToGrant: 1,
                                  cvUnlocksToGrant: 0,
                                  validityDays: 60,
                                  hiringBriefId: brief.id,
                                  milestoneKind: 'advance',
                                })
                              }
                              className="px-4 py-2.5 min-h-[44px] text-xs font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                            >
                              Pay Advance (₹{advanceDueInr.toLocaleString('en-IN')})
                            </button>
                          )}
                          {advanceDueInr === 0 && balanceDueInr > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onStartCheckout({
                                  revenueModel: 'hiring_support',
                                  itemType: 'hiring_milestone',
                                  planId: `hiring_bal_${brief.id}`,
                                  planName: `Hiring Support Balance (${brief.roleTitle})`,
                                  baseAmountInr: balanceDueInr,
                                  includeAssurance: true,
                                  assuranceFeeInr: 0,
                                  creditsToGrant: 0,
                                  jobPostsToGrant: 0,
                                  cvUnlocksToGrant: 0,
                                  validityDays: 90,
                                  hiringBriefId: brief.id,
                                  milestoneKind: 'balance',
                                })
                              }
                              className="px-4 py-2.5 min-h-[44px] text-xs font-bold text-[var(--on-green)] bg-[var(--green-fill)] hover:brightness-110 rounded-lg"
                            >
                              Pay Joining Balance (₹{balanceDueInr.toLocaleString('en-IN')})
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* How Assurance Works Popup */}
      {showAssuranceModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="assurance-modal-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[var(--green-text)]" aria-hidden="true" />
                <h3 id="assurance-modal-title" className="font-display text-base font-bold text-[var(--text)]">
                  How GoConnect Assurance Works
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close Assurance info"
                onClick={() => setShowAssuranceModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1.5 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ol className="space-y-2.5 text-xs text-[var(--text)] list-decimal pl-4">
              <li>
                <strong>30-Day Coverage:</strong> If a worker you mark as Hired leaves, fails
                skill checks, or stops reporting within 30 days, file a claim in one tap.
              </li>
              <li>
                <strong>₹0 Replacement Fee:</strong> GoConnect matches and sends verified standby
                candidates at zero additional placement cost.
              </li>
              <li>
                <strong>Verified Badge Boost:</strong> Jobs covered by Assurance receive priority
                visibility to KYC-verified tradespeople.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowAssuranceModal(false)}
              className="w-full py-2.5 min-h-[48px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-xl"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
