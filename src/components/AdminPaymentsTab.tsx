import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Briefcase,
  Check,
  Coins,
  Copy,
  CreditCard,
  Download,
  Edit3,
  Eye,
  History,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ADMIN_ROLE_LABELS,
  AuditContext,
  canManagePayments,
  downloadCsvFile,
  escapeHtml,
  logAdminAudit,
} from '../lib/adminOps';
import { createCheckoutOrder, ensureEmployerEntitlement } from '../lib/billingService';
import { HIRING_PIPELINE_STAGES } from '../lib/paymentGateway';
import {
  AdminRole,
  AuditLogEntry,
  CouponCode,
  CreditLedgerEntry,
  EmployerEntitlement,
  EmployerProfile,
  HiringBrief,
  HiringPipelineStage,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  RefundRequest,
  RevenueModel,
  SubscriptionBillingCycle,
  SubscriptionPlan,
  SubscriptionState,
} from '../types/hiring';

interface AdminPaymentsTabProps {
  payments: PaymentRecord[];
  plans: SubscriptionPlan[];
  coupons: CouponCode[];
  employers: EmployerProfile[];
  entitlements?: EmployerEntitlement[];
  creditLedger?: CreditLedgerEntry[];
  refundRequests?: RefundRequest[];
  hiringBriefs?: HiringBrief[];
  auditLogs: AuditLogEntry[];
  adminRole: AdminRole;
  userId: string;
  userEmail: string | null;
  userName: string;
}

type PaymentsSubTab =
  | 'transactions'
  | 'subscriptions'
  | 'invoices'
  | 'refunds'
  | 'plans'
  | 'wallets'
  | 'hiring_support';

type KpiFilter =
  | 'none'
  | 'month_revenue'
  | 'pending'
  | 'failed'
  | 'refunds'
  | 'active_plans';

const METHOD_LABELS: Record<PaymentMethod, string> = {
  upi: 'UPI',
  card: 'Card',
  netbanking: 'NetBanking',
  bank_transfer: 'Bank Transfer',
  wallet: 'Wallet',
  emi: 'EMI',
  pay_later: 'Pay Later',
  payment_link: 'Payment Link',
};

const STATUS_BADGE: Record<PaymentStatus, string> = {
  paid: 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35',
  pending: 'bg-[var(--amber-tint)] text-[var(--amber)] border-[var(--amber)]/40',
  failed: 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/40',
  refunded: 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]',
  partially_refunded: 'bg-[var(--amber-tint)] text-[var(--amber)] border-[var(--amber)]/40',
};

const STATUS_LABEL: Record<PaymentStatus, string> = {
  paid: 'Paid',
  pending: 'Pending',
  failed: 'Failed',
  refunded: 'Refunded',
  partially_refunded: 'Partial Refund',
};

export function AdminPaymentsTab({
  payments,
  plans,
  coupons,
  employers,
  entitlements = [],
  creditLedger = [],
  refundRequests = [],
  hiringBriefs = [],
  auditLogs,
  adminRole,
  userId,
  userEmail,
  userName,
}: AdminPaymentsTabProps) {
  const canEdit = canManagePayments(adminRole);
  const auditCtx: AuditContext = {
    actorUid: userId,
    actorEmail: userEmail || BOOTSTRAPPED_ADMIN_EMAIL,
    actorName: userName,
    actorRole: adminRole,
  };

  const [subTab, setSubTab] = useState<PaymentsSubTab>('transactions');
  const [kpiFilter, setKpiFilter] = useState<KpiFilter>('none');

  // Transactions Filters
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d' | 'month'>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [employerFilter, setEmployerFilter] = useState<string>('');
  const [amountFilter, setAmountFilter] = useState<'all' | 'under_2k' | '2k_10k' | 'above_10k'>('all');

  // Modals & Inspection
  const [viewingPayment, setViewingPayment] = useState<PaymentRecord | null>(null);
  const [refundTarget, setRefundTarget] = useState<PaymentRecord | null>(null);
  const [refundMode, setRefundMode] = useState<'full' | 'partial'>('full');
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundReasonInput, setRefundReasonInput] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);

  // Record Payment Modal
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [recEmployerId, setRecEmployerId] = useState('');
  const [recEmployerName, setRecEmployerName] = useState('');
  const [recPlanId, setRecPlanId] = useState('');
  const [recAmount, setRecAmount] = useState('4999');
  const [recMethod, setRecMethod] = useState<PaymentMethod>('upi');
  const [recStatus, setRecStatus] = useState<PaymentStatus>('paid');
  const [recType, setRecType] = useState<'subscription' | 'one_time'>('subscription');
  const [recCoupon, setRecCoupon] = useState('');
  const [recordingPayment, setRecordingPayment] = useState(false);

  // Plan Create / Edit Modal
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planName, setPlanName] = useState('');
  const [planCode, setPlanCode] = useState('');
  const [planAudience, setPlanAudience] = useState('');
  const [planCycle, setPlanCycle] = useState<SubscriptionBillingCycle>('monthly');
  const [planPrice, setPlanPrice] = useState('2999');
  const [planJobLimit, setPlanJobLimit] = useState('10');
  const [planBoosts, setPlanBoosts] = useState('2');
  const [planReplacementDays, setPlanReplacementDays] = useState('30');
  const [planActive, setPlanActive] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);

  // Coupon Create Form
  const [showCouponModal, setShowCouponModal] = useState(false);
  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [couponType, setCouponType] = useState<'percent' | 'flat'>('percent');
  const [couponValue, setCouponValue] = useState('20');
  const [couponPlanId, setCouponPlanId] = useState('all');
  const [couponMaxUses, setCouponMaxUses] = useState('100');
  const [couponExpiry, setCouponExpiry] = useState(() => {
    const d = new Date(Date.now() + 30 * 86400_000);
    return d.toISOString().slice(0, 10);
  });
  const [savingCoupon, setSavingCoupon] = useState(false);

  // Employer Credit Adjustment Modal
  const [creditTargetEmployer, setCreditTargetEmployer] = useState<EmployerProfile | null>(null);
  const [creditMode, setCreditMode] = useState<'add' | 'deduct'>('add');
  const [creditAmountInput, setCreditAmountInput] = useState('500');
  const [creditReasonInput, setCreditReasonInput] = useState('');
  const [creditBusy, setCreditBusy] = useState(false);

  // Custom Plan & Payment Link Modal
  const [showCustomPlanModal, setShowCustomPlanModal] = useState(false);
  const [customEmpId, setCustomEmpId] = useState('');
  const [customPlanName, setCustomPlanName] = useState('Enterprise Custom Hire Pack');
  const [customPriceInr, setCustomPriceInr] = useState('6999');
  const [customJobPosts, setCustomJobPosts] = useState('8');
  const [customCvUnlocks, setCustomCvUnlocks] = useState('45');
  const [customCredits, setCustomCredits] = useState('500');
  const [customValidityDays, setCustomValidityDays] = useState('60');
  const [customIncludeAssurance, setCustomIncludeAssurance] = useState(true);
  const [creatingCustomPlan, setCreatingCustomPlan] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copiedGeneratedLink, setCopiedGeneratedLink] = useState(false);

  // Hiring Brief Quote/Stage Edits
  const [briefEdits, setBriefEdits] = useState<
    Record<
      string,
      {
        stage: HiringPipelineStage;
        quoteTotalInr: string;
        advancePercent: string;
        accountManagerName: string;
        accountManagerPhone: string;
        adminNotes: string;
      }
    >
  >({});
  const [savingBriefId, setSavingBriefId] = useState<string | null>(null);

  const [showAuditPanel, setShowAuditPanel] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // KPI Metrics
  const kpis = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    let revenueMonth = 0;
    let pendingCount = 0;
    let pendingTotal = 0;
    let failedCount = 0;
    let failedTotal = 0;
    let refundsCount = 0;
    let refundsTotal = 0;

    payments.forEach((p) => {
      const createdMs = p.createdAt?.toMillis?.() ?? Date.now();
      const net = Math.max(0, p.amountInr - (p.refundedAmountInr || 0));
      if (
        createdMs >= monthStart &&
        (p.status === 'paid' || p.status === 'partially_refunded')
      ) {
        revenueMonth += net;
      }
      if (p.status === 'pending') {
        pendingCount += 1;
        pendingTotal += p.amountInr;
      }
      if (p.status === 'failed') {
        failedCount += 1;
        failedTotal += p.amountInr;
      }
      if (p.status === 'refunded' || p.status === 'partially_refunded' || p.refundedAmountInr > 0) {
        refundsCount += 1;
        refundsTotal += p.refundedAmountInr || p.amountInr;
      }
    });

    const activeSubsCount = payments.filter(
      (p) => p.recordType === 'subscription' && p.subscriptionStatus === 'active'
    ).length;
    const activePlansCatalogCount = plans.filter((pl) => pl.active).length;

    const revenueByModel: Record<RevenueModel, number> = {
      bundle: 0,
      pay_per_cv: 0,
      hiring_support: 0,
    };
    payments.forEach((p) => {
      if (p.status === 'paid' || p.status === 'partially_refunded') {
        const net = Math.max(0, p.amountInr - (p.refundedAmountInr || 0));
        const model: RevenueModel = p.revenueModel || 'bundle';
        revenueByModel[model] += net;
      }
    });

    return {
      revenueMonth,
      pendingCount,
      pendingTotal,
      failedCount,
      failedTotal,
      refundsCount,
      refundsTotal,
      activePlansCount: activeSubsCount > 0 ? activeSubsCount : activePlansCatalogCount,
      activeSubsCount,
      activePlansCatalogCount,
      revenueByModel,
    };
  }, [payments, plans]);

  const entitlementMap = useMemo(() => {
    const map: Record<string, EmployerEntitlement> = {};
    entitlements.forEach((e) => {
      map[e.employerId] = e;
    });
    return map;
  }, [entitlements]);

  const handleKpiClick = (target: KpiFilter) => {
    if (kpiFilter === target) {
      setKpiFilter('none');
      setStatusFilter('all');
      setDateFilter('all');
      return;
    }
    setKpiFilter(target);
    if (target === 'month_revenue') {
      setSubTab('transactions');
      setStatusFilter('paid');
      setDateFilter('month');
    } else if (target === 'pending') {
      setSubTab('transactions');
      setStatusFilter('pending');
      setDateFilter('all');
    } else if (target === 'failed') {
      setSubTab('transactions');
      setStatusFilter('failed');
      setDateFilter('all');
    } else if (target === 'refunds') {
      setSubTab('refunds');
      setStatusFilter('all');
      setDateFilter('all');
    } else if (target === 'active_plans') {
      setSubTab(kpis.activeSubsCount > 0 ? 'subscriptions' : 'plans');
      setStatusFilter('all');
      setDateFilter('all');
    }
  };

  // Filtered Transactions
  const filteredPayments = useMemo(() => {
    const now = new Date();
    const nowMs = now.getTime();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const empQ = employerFilter.trim().toLowerCase();

    return payments.filter((p) => {
      if (subTab === 'subscriptions' && p.recordType !== 'subscription') return false;
      if (
        subTab === 'refunds' &&
        p.status !== 'refunded' &&
        p.status !== 'partially_refunded' &&
        (p.refundedAmountInr || 0) <= 0
      ) {
        return false;
      }

      if (kpiFilter === 'active_plans' && subTab === 'subscriptions' && p.subscriptionStatus !== 'active') {
        return false;
      }

      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (methodFilter !== 'all' && p.method !== methodFilter) return false;
      if (planFilter !== 'all' && p.planId !== planFilter && p.planName !== planFilter) {
        return false;
      }
      if (empQ) {
        const matchEmp =
          p.employerName.toLowerCase().includes(empQ) ||
          p.employerId.toLowerCase().includes(empQ) ||
          p.invoiceNumber.toLowerCase().includes(empQ);
        if (!matchEmp) return false;
      }

      if (amountFilter === 'under_2k' && p.amountInr >= 2000) return false;
      if (amountFilter === '2k_10k' && (p.amountInr < 2000 || p.amountInr > 10000)) return false;
      if (amountFilter === 'above_10k' && p.amountInr <= 10000) return false;

      if (dateFilter !== 'all') {
        const createdMs = p.createdAt?.toMillis?.() ?? nowMs;
        if (dateFilter === 'today' && createdMs < startToday) return false;
        if (dateFilter === '7d' && createdMs < nowMs - 7 * 86400_000) return false;
        if (dateFilter === '30d' && createdMs < nowMs - 30 * 86400_000) return false;
        if (dateFilter === 'month' && createdMs < monthStart) return false;
      }

      return true;
    });
  }, [
    payments,
    subTab,
    kpiFilter,
    statusFilter,
    methodFilter,
    planFilter,
    employerFilter,
    amountFilter,
    dateFilter,
  ]);

  const paymentAuditLogs = useMemo(
    () => auditLogs.filter((l) => l.module === 'payments').slice(0, 25),
    [auditLogs]
  );

  const handleDownloadInvoice = (payment: PaymentRecord) => {
    const netAmount = Math.max(0, payment.amountInr - (payment.refundedAmountInr || 0));
    const dateStr = payment.createdAt?.toDate
      ? payment.createdAt.toDate().toLocaleDateString('en-IN')
      : new Date().toLocaleDateString('en-IN');

    const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Invoice ${escapeHtml(payment.invoiceNumber)}</title>
<style>
  body { font-family: system-ui, sans-serif; color: #0f172a; margin: 40px; line-height: 1.5; }
  .box { max-width: 720px; margin: auto; border: 1px solid #cbd5e1; border-radius: 12px; padding: 32px; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  .muted { color: #64748b; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin-top: 24px; font-size: 14px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 10px 8px; text-align: left; }
  .right { text-align: right; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
  <div class="box">
    <h1>GoConnect Workforce Platform — Tax Invoice</h1>
    <div class="muted">Invoice #${escapeHtml(payment.invoiceNumber)} · Issued ${escapeHtml(dateStr)}</div>
    <p><strong>Billed To:</strong> ${escapeHtml(payment.employerName)} (${escapeHtml(payment.employerId)})</p>
    <p><strong>Transaction Ref:</strong> ${escapeHtml(payment.transactionRef)} · <strong>Method:</strong> ${escapeHtml(METHOD_LABELS[payment.method])}</p>
    <table>
      <thead><tr><th>Description</th><th>Cycle</th><th class="right">Amount (INR)</th></tr></thead>
      <tbody>
        <tr><td>${escapeHtml(payment.planName)}</td><td>${escapeHtml(payment.billingPeriodLabel || 'Standard')}</td><td class="right">₹${payment.amountInr.toLocaleString('en-IN')}</td></tr>
        ${payment.couponCode ? `<tr><td>Applied Coupon</td><td>${escapeHtml(payment.couponCode)}</td><td class="right">Applied</td></tr>` : ''}
        ${payment.refundedAmountInr > 0 ? `<tr><td>Refunded (${escapeHtml(payment.refundReason)})</td><td>Adjustment</td><td class="right">-₹${payment.refundedAmountInr.toLocaleString('en-IN')}</td></tr>` : ''}
        <tr><th colspan="2">Net Total</th><th class="right">₹${netAmount.toLocaleString('en-IN')}</th></tr>
      </tbody>
    </table>
    <p class="muted" style="margin-top:24px;">Status: ${escapeHtml(STATUS_LABEL[payment.status])}</p>
  </div>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${payment.invoiceNumber}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleOpenRefundModal = (payment: PaymentRecord) => {
    const remaining = Math.max(0, payment.amountInr - (payment.refundedAmountInr || 0));
    setRefundTarget(payment);
    setRefundMode('full');
    setRefundAmountInput(String(remaining));
    setRefundReasonInput('');
    setErrorMsg(null);
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !refundTarget) return;
    setErrorMsg(null);

    const remaining = Math.max(0, refundTarget.amountInr - (refundTarget.refundedAmountInr || 0));
    const parsedAmt = refundMode === 'full' ? remaining : Number(refundAmountInput);
    const reason = refundReasonInput.trim();

    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || parsedAmt > remaining) {
      setErrorMsg(`Refund amount must be between ₹1 and ₹${remaining.toLocaleString('en-IN')}.`);
      return;
    }
    if (reason.length < 3) {
      setErrorMsg('A refund reason (at least 3 characters) is required.');
      return;
    }

    const totalRefunded = (refundTarget.refundedAmountInr || 0) + parsedAmt;
    const nextStatus: PaymentStatus =
      totalRefunded >= refundTarget.amountInr ? 'refunded' : 'partially_refunded';

    setRefundBusy(true);
    try {
      await updateDoc(doc(db, 'payments', refundTarget.id), {
        refundedAmountInr: totalRefunded,
        refundReason: reason.slice(0, 400),
        status: nextStatus,
        subscriptionStatus:
          nextStatus === 'refunded' && refundTarget.recordType === 'subscription'
            ? 'cancelled'
            : refundTarget.subscriptionStatus,
        updatedAt: serverTimestamp(),
      });

      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: nextStatus === 'refunded' ? 'payment_full_refund' : 'payment_partial_refund',
        targetCollection: 'payments',
        targetId: refundTarget.id,
        summary: `Refunded ₹${parsedAmt.toLocaleString('en-IN')} on ${refundTarget.invoiceNumber} (${refundTarget.employerName}). Reason: ${reason}`,
      });

      setFeedback(
        `Processed ${nextStatus === 'refunded' ? 'full' : 'partial'} refund of ₹${parsedAmt.toLocaleString('en-IN')} for ${refundTarget.invoiceNumber}.`
      );
      setRefundTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `payments/${refundTarget.id}`);
    } finally {
      setRefundBusy(false);
    }
  };

  const handleRetryPayment = async (payment: PaymentRecord) => {
    if (!canEdit) return;
    setErrorMsg(null);
    setFeedback(null);
    try {
      const nextRetryCount = (payment.retryCount || 0) + 1;
      await updateDoc(doc(db, 'payments', payment.id), {
        status: 'paid',
        retryCount: nextRetryCount,
        subscriptionStatus:
          payment.recordType === 'subscription' ? 'active' : payment.subscriptionStatus,
        updatedAt: serverTimestamp(),
      });

      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: 'payment_retried',
        targetCollection: 'payments',
        targetId: payment.id,
        summary: `Retried ${payment.invoiceNumber} (${payment.employerName}) attempt #${nextRetryCount} — marked Paid`,
      });

      setFeedback(`Payment ${payment.invoiceNumber} retried (#${nextRetryCount}) and marked Paid.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `payments/${payment.id}`);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg(null);
    const amount = Number(recAmount);
    if (!Number.isFinite(amount) || amount < 0 || amount > 10000000) {
      setErrorMsg('Enter a valid payment amount in INR.');
      return;
    }

    const emp = employers.find((x) => x.employerId === recEmployerId);
    const empName = (emp?.companyName || recEmployerName).trim();
    if (empName.length < 2) {
      setErrorMsg('Select or enter a valid employer name.');
      return;
    }

    const chosenPlan = plans.find((pl) => pl.id === recPlanId);
    const planId = chosenPlan?.id || 'standard_plan';
    const planName = chosenPlan?.name || 'Employer Hiring Plan';
    const invoiceNum = `INV-${Math.floor(10000 + (Date.now() % 90000))}`;
    const txnRef = `TXN-${Date.now().toString(36).toUpperCase()}`;

    setRecordingPayment(true);
    try {
      const subState: SubscriptionState =
        recType === 'subscription'
          ? recStatus === 'paid'
            ? 'active'
            : 'past_due'
          : 'none';

      const ref = await addDoc(collection(db, 'payments'), {
        invoiceNumber: invoiceNum,
        transactionRef: txnRef,
        employerId: emp?.employerId || `emp_${Date.now()}`,
        employerName: empName.slice(0, 120),
        planId,
        planName: planName.slice(0, 80),
        recordType: recType,
        subscriptionStatus: subState,
        amountInr: Math.round(amount),
        refundedAmountInr: 0,
        method: recMethod,
        status: recStatus,
        couponCode: recCoupon.trim().toUpperCase().slice(0, 32),
        refundReason: '',
        retryCount: 0,
        billingPeriodLabel: new Date().toLocaleDateString('en-IN', {
          month: 'short',
          year: 'numeric',
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: 'payment_recorded',
        targetCollection: 'payments',
        targetId: ref.id,
        summary: `Recorded ${invoiceNum} (₹${Math.round(amount).toLocaleString('en-IN')}, ${recStatus}) for ${empName}`,
      });

      setShowRecordModal(false);
      setRecEmployerId('');
      setRecEmployerName('');
      setRecCoupon('');
      setFeedback(`Recorded transaction ${invoiceNum} for ${empName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'payments');
    } finally {
      setRecordingPayment(false);
    }
  };

  const openPlanEditor = (plan?: SubscriptionPlan) => {
    setErrorMsg(null);
    if (plan) {
      setEditingPlan(plan);
      setPlanName(plan.name);
      setPlanCode(plan.code);
      setPlanAudience(plan.targetAudience);
      setPlanCycle(plan.billingCycle);
      setPlanPrice(String(plan.priceInr));
      setPlanJobLimit(String(plan.jobPostLimit));
      setPlanBoosts(String(plan.featuredBoosts));
      setPlanReplacementDays(String(plan.replacementDays));
      setPlanActive(plan.active);
    } else {
      setEditingPlan(null);
      setPlanName('');
      setPlanCode('');
      setPlanAudience('For scaling plant & contractor teams');
      setPlanCycle('monthly');
      setPlanPrice('2999');
      setPlanJobLimit('15');
      setPlanBoosts('3');
      setPlanReplacementDays('30');
      setPlanActive(true);
    }
    setShowPlanModal(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg(null);
    const cleanCode = planCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const price = Number(planPrice);
    const jobsLimit = Number(planJobLimit);
    const boosts = Number(planBoosts);
    const repDays = Number(planReplacementDays);

    if (planName.trim().length < 2 || cleanCode.length < 2) {
      setErrorMsg('Plan name and alphanumeric code (e.g. PRO_MONTHLY) are required.');
      return;
    }
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(jobsLimit) || jobsLimit < 1) {
      setErrorMsg('Enter valid numeric price and job post limit.');
      return;
    }

    setSavingPlan(true);
    try {
      if (editingPlan) {
        await updateDoc(doc(db, 'plans', editingPlan.id), {
          name: planName.trim().slice(0, 80),
          code: cleanCode.slice(0, 32),
          targetAudience: planAudience.trim().slice(0, 120) || 'For hiring employers',
          billingCycle: planCycle,
          priceInr: Math.round(price),
          jobPostLimit: Math.round(jobsLimit),
          featuredBoosts: Math.max(0, Math.round(boosts)),
          replacementDays: Math.max(0, Math.round(repDays)),
          active: planActive,
          updatedAt: serverTimestamp(),
        });
        await logAdminAudit(auditCtx, {
          module: 'payments',
          action: 'plan_updated',
          targetCollection: 'plans',
          targetId: editingPlan.id,
          summary: `Updated plan ${planName.trim()} (${cleanCode}) to ₹${Math.round(price).toLocaleString('en-IN')}/${planCycle}`,
        });
        setFeedback(`Updated plan ${planName.trim()}.`);
      } else {
        const ref = await addDoc(collection(db, 'plans'), {
          name: planName.trim().slice(0, 80),
          code: cleanCode.slice(0, 32),
          targetAudience: planAudience.trim().slice(0, 120) || 'For hiring employers',
          billingCycle: planCycle,
          priceInr: Math.round(price),
          jobPostLimit: Math.round(jobsLimit),
          featuredBoosts: Math.max(0, Math.round(boosts)),
          replacementDays: Math.max(0, Math.round(repDays)),
          active: planActive,
          subscriberCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAdminAudit(auditCtx, {
          module: 'payments',
          action: 'plan_created',
          targetCollection: 'plans',
          targetId: ref.id,
          summary: `Created plan ${planName.trim()} (${cleanCode}) at ₹${Math.round(price).toLocaleString('en-IN')}/${planCycle}`,
        });
        setFeedback(`Created plan ${planName.trim()}.`);
      }
      setShowPlanModal(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'plans');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleTogglePlanActive = async (plan: SubscriptionPlan) => {
    if (!canEdit) return;
    try {
      await updateDoc(doc(db, 'plans', plan.id), {
        active: !plan.active,
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: plan.active ? 'plan_archived' : 'plan_activated',
        targetCollection: 'plans',
        targetId: plan.id,
        summary: `${plan.active ? 'Deactivated' : 'Activated'} plan ${plan.name}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `plans/${plan.id}`);
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg(null);
    const code = couponCodeInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const val = Number(couponValue);
    const maxUses = Number(couponMaxUses);
    if (code.length < 3) {
      setErrorMsg('Coupon code must be at least 3 characters.');
      return;
    }
    if (!Number.isFinite(val) || val < 1 || (couponType === 'percent' && val > 100)) {
      setErrorMsg(
        couponType === 'percent'
          ? 'Percent discount must be between 1 and 100.'
          : 'Flat discount must be at least ₹1.'
      );
      return;
    }

    setSavingCoupon(true);
    try {
      const expMs = new Date(`${couponExpiry}T23:59:59`).getTime();
      const ref = await addDoc(collection(db, 'coupons'), {
        code: code.slice(0, 32),
        discountType: couponType,
        discountValue: Math.round(val),
        applicablePlanId: couponPlanId,
        maxUses: Math.max(1, Math.round(maxUses || 100)),
        usedCount: 0,
        expiresAt: Timestamp.fromMillis(Number.isFinite(expMs) ? expMs : Date.now() + 30 * 86400_000),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: 'coupon_created',
        targetCollection: 'coupons',
        targetId: ref.id,
        summary: `Created coupon ${code} (${couponType === 'percent' ? `${val}% off` : `₹${val} off`})`,
      });
      setCouponCodeInput('');
      setShowCouponModal(false);
      setFeedback(`Coupon ${code} created.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'coupons');
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleCoupon = async (coupon: CouponCode) => {
    if (!canEdit) return;
    try {
      await updateDoc(doc(db, 'coupons', coupon.id), {
        active: !coupon.active,
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: coupon.active ? 'coupon_disabled' : 'coupon_enabled',
        targetCollection: 'coupons',
        targetId: coupon.id,
        summary: `${coupon.active ? 'Disabled' : 'Enabled'} coupon ${coupon.code}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `coupons/${coupon.id}`);
    }
  };

  const handleDeleteCoupon = async (coupon: CouponCode) => {
    if (!canEdit) return;
    try {
      await deleteDoc(doc(db, 'coupons', coupon.id));
      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: 'coupon_deleted',
        targetCollection: 'coupons',
        targetId: coupon.id,
        summary: `Deleted coupon ${coupon.code}`,
      });
      setFeedback(`Deleted coupon ${coupon.code}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `coupons/${coupon.id}`);
    }
  };

  const handleAdjustCredits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !creditTargetEmployer) return;
    setErrorMsg(null);
    const amt = Math.round(Number(creditAmountInput));
    const reason = creditReasonInput.trim();
    if (!Number.isFinite(amt) || amt < 1 || amt > 500000) {
      setErrorMsg('Enter a valid credit amount between ₹1 and ₹5,00,000.');
      return;
    }
    if (reason.length < 3) {
      setErrorMsg('A reason (min 3 characters) is required to add or deduct credits.');
      return;
    }

    setCreditBusy(true);
    try {
      const currentEnt = await ensureEmployerEntitlement(creditTargetEmployer.employerId);
      const nextBal =
        creditMode === 'add'
          ? currentEnt.creditsBalance + amt
          : Math.max(0, currentEnt.creditsBalance - amt);
      const delta = nextBal - currentEnt.creditsBalance;

      await updateDoc(doc(db, 'entitlements', creditTargetEmployer.employerId), {
        creditsBalance: nextBal,
        updatedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'creditLedger'), {
        employerId: creditTargetEmployer.employerId,
        entryType: creditMode === 'add' ? 'admin_credit' : 'admin_debit',
        amountInr: Math.abs(delta),
        creditsDelta: delta,
        balanceAfterInr: nextBal,
        reason: reason.slice(0, 300),
        referenceId: creditTargetEmployer.employerId,
        actorUid: userId,
        actorRole: 'admin',
        createdAt: serverTimestamp(),
      });

      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: creditMode === 'add' ? 'employer_credits_added' : 'employer_credits_deducted',
        targetCollection: 'entitlements',
        targetId: creditTargetEmployer.employerId,
        summary: `${creditMode === 'add' ? 'Added' : 'Deducted'} ₹${Math.abs(delta)} credits for ${creditTargetEmployer.companyName}. Reason: ${reason}`,
      });

      setFeedback(
        `Updated ${creditTargetEmployer.companyName}'s wallet balance to ₹${nextBal.toLocaleString('en-IN')}.`
      );
      setCreditTargetEmployer(null);
      setCreditReasonInput('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `entitlements/${creditTargetEmployer.employerId}`);
    } finally {
      setCreditBusy(false);
    }
  };

  const handleToggleEmployerAssurance = async (emp: EmployerProfile) => {
    if (!canEdit) return;
    setErrorMsg(null);
    try {
      const ent = await ensureEmployerEntitlement(emp.employerId);
      const nextFlag = !(ent.assuranceActive || emp.replacementGuaranteeEnrolled);
      await updateDoc(doc(db, 'entitlements', emp.employerId), {
        assuranceActive: nextFlag,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'employers', emp.employerId), {
        replacementGuaranteeEnrolled: nextFlag,
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: nextFlag ? 'assurance_enabled' : 'assurance_disabled',
        targetCollection: 'entitlements',
        targetId: emp.employerId,
        summary: `${nextFlag ? 'Enabled' : 'Disabled'} GoConnect 30-day Assurance for ${emp.companyName}`,
      });
      setFeedback(
        `${nextFlag ? 'Enabled' : 'Disabled'} GoConnect 30-Day Assurance for ${emp.companyName}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `employers/${emp.employerId}`);
    }
  };

  const handleCreateCustomPlanAndLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg(null);
    const emp = employers.find((x) => x.employerId === customEmpId);
    if (!emp) {
      setErrorMsg('Select an employer for the custom plan & payment link.');
      return;
    }
    const price = Math.max(100, Math.round(Number(customPriceInr) || 0));
    const jobsLimit = Math.max(1, Math.round(Number(customJobPosts) || 1));
    const cvLimit = Math.max(0, Math.round(Number(customCvUnlocks) || 0));
    const credits = Math.max(0, Math.round(Number(customCredits) || 0));
    const days = Math.max(7, Math.round(Number(customValidityDays) || 30));

    setCreatingCustomPlan(true);
    try {
      const code = `CUST_${emp.employerId.slice(0, 5).toUpperCase()}_${Date.now().toString().slice(-4)}`;
      const planRef = await addDoc(collection(db, 'plans'), {
        name: customPlanName.trim().slice(0, 80) || 'Custom Employer Plan',
        code,
        targetAudience: `Custom offer for ${emp.companyName}`,
        billingCycle: 'one_time',
        priceInr: price,
        jobPostLimit: jobsLimit,
        featuredBoosts: 2,
        replacementDays: customIncludeAssurance ? 30 : 0,
        active: true,
        subscriberCount: 0,
        revenueModel: 'bundle',
        cvUnlocksLimit: cvLimit,
        validityDays: days,
        assuranceAddonInr: 0,
        customForEmployerId: emp.employerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const { order } = await createCheckoutOrder({
        employerId: emp.employerId,
        employerName: emp.companyName,
        revenueModel: 'bundle',
        itemType: 'custom_plan',
        planId: planRef.id,
        planName: customPlanName.trim().slice(0, 80) || 'Custom Employer Plan',
        gatewayProvider: 'razorpay',
        paymentMode: 'payment_link',
        baseAmountInr: price,
        includeAssurance: customIncludeAssurance,
        assuranceFeeInr: 0,
        discountInr: 0,
        gstin: '',
        couponCode: '',
        creditsToGrant: credits,
        jobPostsToGrant: jobsLimit,
        cvUnlocksToGrant: cvLimit,
        validityDays: days,
        createdByRole: 'admin',
      });

      await addDoc(collection(db, 'notifications'), {
        recipientId: emp.employerId,
        recipientRole: 'employer',
        campaignId: `custom_plan_${planRef.id}`,
        campaignName: 'Custom Plan Offer',
        channel: 'in_app',
        subject: `Custom Plan Ready: ${customPlanName.trim()} (₹${price.toLocaleString('en-IN')})`,
        body: `GoConnect created a custom plan for ${emp.companyName}: ${jobsLimit} job posts, ${cvLimit} CV unlocks, ${credits > 0 ? `₹${credits} wallet credits, ` : ''}${days} days validity. Payment Link: ${order.paymentLinkUrl}`,
        read: false,
        clicked: false,
        ctaLabel: 'Open Plans & Pay',
        ctaTab: 'plans',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: 'custom_plan_and_link_created',
        targetCollection: 'plans',
        targetId: planRef.id,
        summary: `Created custom plan "${customPlanName.trim()}" (₹${price}) & payment link for ${emp.companyName}`,
      });

      setGeneratedLink(order.paymentLinkUrl);
      setShowCustomPlanModal(false);
      setFeedback(`Custom plan & payment link sent to ${emp.companyName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'plans');
    } finally {
      setCreatingCustomPlan(false);
    }
  };

  const handleSaveBriefUpdate = async (brief: HiringBrief) => {
    if (!canEdit) return;
    const draft = briefEdits[brief.id] || {
      stage: brief.stage,
      quoteTotalInr: String(brief.quoteTotalInr),
      advancePercent: String(brief.advancePercent),
      accountManagerName: brief.accountManagerName,
      accountManagerPhone: brief.accountManagerPhone,
      adminNotes: brief.adminNotes,
    };

    setSavingBriefId(brief.id);
    try {
      const quote = Math.max(0, Math.round(Number(draft.quoteTotalInr) || 0));
      const advPct = Math.max(0, Math.min(100, Math.round(Number(draft.advancePercent) || 30)));
      await updateDoc(doc(db, 'hiringBriefs', brief.id), {
        stage: draft.stage,
        quoteTotalInr: quote,
        advancePercent: advPct,
        accountManagerName: draft.accountManagerName.trim().slice(0, 100),
        accountManagerPhone: draft.accountManagerPhone.trim().slice(0, 32),
        adminNotes: draft.adminNotes.trim().slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'payments',
        action: 'hiring_brief_updated',
        targetCollection: 'hiringBriefs',
        targetId: brief.id,
        summary: `Updated Hiring Brief (${brief.companyName} - ${brief.roleTitle}): stage=${draft.stage}, quote=₹${quote}`,
      });
      setFeedback(`Updated Hiring Brief for ${brief.companyName} (${brief.roleTitle}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `hiringBriefs/${brief.id}`);
    } finally {
      setSavingBriefId(null);
    }
  };

  const handleExportCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (subTab === 'plans') {
      downloadCsvFile(
        `goconnect-plans-${dateStamp}.csv`,
        ['Code', 'Plan Name', 'Billing Cycle', 'Price (INR)', 'Job Limit', 'Boosts', 'Replacement Days', 'Active'],
        plans.map((pl) => [
          pl.code,
          pl.name,
          pl.billingCycle,
          pl.priceInr,
          pl.jobPostLimit,
          pl.featuredBoosts,
          pl.replacementDays,
          pl.active ? 'Active' : 'Inactive',
        ])
      );
      return;
    }

    downloadCsvFile(
      `goconnect-payments-${subTab}-${dateStamp}.csv`,
      [
        'Invoice #',
        'Transaction Ref',
        'Employer',
        'Plan',
        'Type',
        'Method',
        'Amount (INR)',
        'Refunded (INR)',
        'Status',
        'Coupon',
        'Refund Reason',
      ],
      filteredPayments.map((p) => [
        p.invoiceNumber,
        p.transactionRef,
        p.employerName,
        p.planName,
        p.recordType,
        METHOD_LABELS[p.method],
        p.amountInr,
        p.refundedAmountInr,
        STATUS_LABEL[p.status],
        p.couponCode,
        p.refundReason,
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--text)] inline-flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-[var(--blue-text)]" />
            Payments, Invoices &amp; Plans
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Monitor billing collections, process refunds, retry failed payments, and manage pricing plans.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowAuditPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg whitespace-nowrap"
          >
            <History className="w-3.5 h-3.5" />
            Audit Log ({paymentAuditLogs.length})
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setShowCustomPlanModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 hover:brightness-95 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" />
            Custom Plan &amp; Link
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setShowRecordModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Payment
          </button>
        </div>
      </div>

      {!canEdit && (
        <div className="bg-[var(--amber-tint)] border border-[var(--amber)]/40 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-[var(--text)]">
          <Lock className="w-4 h-4 shrink-0 text-[var(--amber)]" />
          <span>
            Financial actions (refunds, retries, plans, coupons) require <strong>Finance</strong>{' '}
            or <strong>Super Admin</strong> role. Your role ({ADMIN_ROLE_LABELS[adminRole]}) can view
            transactions, download invoices, and export CSVs.
          </span>
        </div>
      )}

      {feedback && (
        <div className="bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded-xl px-4 py-2.5 text-xs text-[var(--green-text)] flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-[var(--green-text)]">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="bg-[var(--danger-tint)] border border-[var(--danger)]/40 rounded-xl px-4 py-2.5 text-xs text-[var(--danger)] flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-[var(--danger)]">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 5 Clickable KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {(
          [
            {
              id: 'month_revenue',
              label: 'Revenue this month',
              value: `₹${kpis.revenueMonth.toLocaleString('en-IN')}`,
              sub: 'Net collected this month',
              tone: 'emerald',
            },
            {
              id: 'pending',
              label: 'Pending',
              value: `₹${kpis.pendingTotal.toLocaleString('en-IN')}`,
              sub: `${kpis.pendingCount} invoice(s)`,
              tone: kpis.pendingCount > 0 ? 'amber' : 'neutral',
            },
            {
              id: 'failed',
              label: 'Failed',
              value: `₹${kpis.failedTotal.toLocaleString('en-IN')}`,
              sub: `${kpis.failedCount} failed charge(s)`,
              tone: kpis.failedCount > 0 ? 'red' : 'neutral',
            },
            {
              id: 'refunds',
              label: 'Refunds',
              value: `₹${kpis.refundsTotal.toLocaleString('en-IN')}`,
              sub: `${kpis.refundsCount} refunded txn(s)`,
              tone: 'neutral',
            },
            {
              id: 'active_plans',
              label: 'Active plans',
              value: String(kpis.activePlansCount),
              sub: `${kpis.activePlansCatalogCount} catalog plan(s)`,
              tone: 'blue',
            },
          ] as {
            id: KpiFilter;
            label: string;
            value: string;
            sub: string;
            tone: 'emerald' | 'amber' | 'red' | 'blue' | 'neutral';
          }[]
        ).map((card) => {
          const active = kpiFilter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handleKpiClick(card.id)}
              className={`text-left rounded-xl p-4 border transition-colors ${
                active
                  ? 'border-[var(--blue-text)] ring-1 ring-[var(--blue-text)] bg-[var(--blue-tint)]'
                  : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-2)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">{card.label}</span>
                {active && (
                  <span className="text-[10px] font-semibold text-[var(--blue-text)]">Filtered</span>
                )}
              </div>
              <div
                className={`mt-2 font-mono text-xl font-bold tabular-nums ${
                  card.tone === 'red'
                    ? 'text-[var(--danger)]'
                    : card.tone === 'amber'
                      ? 'text-[var(--amber)]'
                      : card.tone === 'emerald'
                        ? 'text-[var(--green-text)]'
                        : card.tone === 'blue'
                          ? 'text-[var(--blue-text)]'
                          : 'text-[var(--text)]'
                }`}
              >
                {card.value}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">{card.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Revenue by Model Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[var(--text-muted)]">Revenue · Bundles</p>
            <p className="font-mono text-lg font-bold text-[var(--text)] tabular-nums mt-0.5">
              ₹{kpis.revenueByModel.bundle.toLocaleString('en-IN')}
            </p>
          </div>
          <Briefcase className="w-5 h-5 text-[var(--blue-text)]" />
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[var(--text-muted)]">Revenue · Pay per CV</p>
            <p className="font-mono text-lg font-bold text-[var(--text)] tabular-nums mt-0.5">
              ₹{kpis.revenueByModel.pay_per_cv.toLocaleString('en-IN')}
            </p>
          </div>
          <Coins className="w-5 h-5 text-[var(--green-text)]" />
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[var(--text-muted)]">Revenue · Full Hiring Support</p>
            <p className="font-mono text-lg font-bold text-[var(--text)] tabular-nums mt-0.5">
              ₹{kpis.revenueByModel.hiring_support.toLocaleString('en-IN')}
            </p>
          </div>
          <ShieldCheck className="w-5 h-5 text-[var(--amber)]" />
        </div>
      </div>

      {generatedLink && (
        <div className="bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text)]">
          <div className="truncate w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-w-0">
            <strong>Generated Payment Link:</strong>{' '}
            <span className="font-mono">{generatedLink}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(generatedLink);
                  setCopiedGeneratedLink(true);
                  setTimeout(() => setCopiedGeneratedLink(false), 2000);
                } catch {}
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[var(--bg)] text-[var(--text)] border border-[var(--border)] rounded-lg font-semibold"
            >
              {copiedGeneratedLink ? <Check className="w-3.5 h-3.5 text-[var(--green-text)]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedGeneratedLink ? 'Copied' : 'Copy Link'}
            </button>
            <button type="button" onClick={() => setGeneratedLink(null)} className="text-[var(--blue-text)]">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Container with Sub-Tabs */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'transactions', label: 'Transactions' },
                { id: 'subscriptions', label: 'Subscriptions' },
                { id: 'invoices', label: 'Invoices' },
                { id: 'refunds', label: `Refunds (${refundRequests.length})` },
                { id: 'wallets', label: `Wallets & Assurance (${employers.length})` },
                { id: 'hiring_support', label: `Hiring Support (${hiringBriefs.length})` },
                { id: 'plans', label: 'Plans & Pricing' },
              ] as { id: PaymentsSubTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  subTab === t.id
                    ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                    : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {kpiFilter !== 'none' && (
            <button
              type="button"
              onClick={() => {
                setKpiFilter('none');
                setStatusFilter('all');
                setDateFilter('all');
              }}
              className="text-xs font-medium text-[var(--blue-text)] hover:underline"
            >
              Clear KPI Filter
            </button>
          )}
        </div>

        {/* 6 Filters Bar for Transactions / Subscriptions / Invoices / Refunds */}
        {subTab !== 'plans' && subTab !== 'wallets' && subTab !== 'hiring_support' && (
          <div className="p-4 border-b border-[var(--border)] bg-[var(--surface-2)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <select
              aria-label="Filter by payment status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | PaymentStatus)}
              className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
            >
              <option value="all">All Statuses</option>
              <option value="paid">Paid</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
              <option value="partially_refunded">Partially Refunded</option>
            </select>

            <select
              aria-label="Filter by date"
              value={dateFilter}
              onChange={(e) =>
                setDateFilter(e.target.value as 'all' | 'today' | '7d' | '30d' | 'month')
              }
              className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="month">This Month</option>
            </select>

            <select
              aria-label="Filter by payment method"
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
              className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
            >
              <option value="all">All Methods</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="netbanking">NetBanking</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>

            <select
              aria-label="Filter by plan"
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
            >
              <option value="all">All Plans</option>
              {plans.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.name}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={employerFilter}
              onChange={(e) => setEmployerFilter(e.target.value)}
              placeholder="Filter employer or invoice..."
              className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] placeholder:text-[var(--text-muted)]"
            />

            <select
              aria-label="Filter by amount"
              value={amountFilter}
              onChange={(e) =>
                setAmountFilter(e.target.value as 'all' | 'under_2k' | '2k_10k' | 'above_10k')
              }
              className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
            >
              <option value="all">All Amounts</option>
              <option value="under_2k">Under ₹2,000</option>
              <option value="2k_10k">₹2,000 – ₹10,000</option>
              <option value="above_10k">Above ₹10,000</option>
            </select>
          </div>
        )}

        {/* Sub-Tabs 1-4: Transactions / Subscriptions / Invoices / Refunds Table */}
        {subTab !== 'plans' && subTab !== 'wallets' && subTab !== 'hiring_support' && (
          <>
            {filteredPayments.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <div className="w-10 h-10 rounded-full bg-[var(--surface-2)] text-[var(--text-muted)] flex items-center justify-center mx-auto">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[var(--text)]">
                    {payments.length === 0
                      ? `No ${subTab} recorded yet`
                      : `No ${subTab} match the selected filters`}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                    {payments.length === 0
                      ? 'Employer plan charges, invoices, subscription renewals, and refunds will appear here.'
                      : 'Adjust status, date range, payment method, or amount filters to view records.'}
                  </p>
                </div>
                {payments.length === 0 && canEdit && (
                  <button
                    type="button"
                    onClick={() => setShowRecordModal(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Record First Payment
                  </button>
                )}
              </div>
            ) : (
              <div className="gc-table-scroll">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Invoice / Ref</th>
                      <th className="px-4 py-3 font-semibold">Employer</th>
                      <th className="px-4 py-3 font-semibold">Plan</th>
                      <th className="px-4 py-3 font-semibold">Method</th>
                      <th className="px-4 py-3 font-semibold text-right">Amount</th>
                      {subTab === 'refunds' && (
                        <th className="px-4 py-3 font-semibold">Refund Reason</th>
                      )}
                      {subTab === 'subscriptions' && (
                        <th className="px-4 py-3 font-semibold">Subscription</th>
                      )}
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {filteredPayments.map((p) => {
                      const canRefund =
                        canEdit &&
                        (p.status === 'paid' || p.status === 'partially_refunded') &&
                        p.amountInr > (p.refundedAmountInr || 0);
                      const canRetry = canEdit && (p.status === 'failed' || p.status === 'pending');

                      return (
                        <tr key={p.id} className="hover:bg-[var(--surface-2)]/60">
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-mono font-semibold text-[var(--text)]">
                              {p.invoiceNumber}
                            </div>
                            <div className="font-mono text-[11px] text-[var(--text-muted)]">
                              {p.transactionRef}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[var(--text)]">{p.employerName}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {p.billingPeriodLabel || 'Standard'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[var(--text)] whitespace-nowrap">
                            <div>{p.planName}</div>
                            {p.couponCode && (
                              <span className="font-mono text-[10px] text-[var(--green-text)]">
                                Coupon: {p.couponCode}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-muted)] whitespace-nowrap">
                            {METHOD_LABELS[p.method]}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-[var(--text)]">
                              ₹{p.amountInr.toLocaleString('en-IN')}
                            </div>
                            {p.refundedAmountInr > 0 && (
                              <div className="text-[11px] text-[var(--danger)]">
                                -₹{p.refundedAmountInr.toLocaleString('en-IN')} refunded
                              </div>
                            )}
                          </td>
                          {subTab === 'refunds' && (
                            <td className="px-4 py-3 text-[var(--text-muted)] max-w-[220px] truncate">
                              {p.refundReason || '—'}
                            </td>
                          )}
                          {subTab === 'subscriptions' && (
                            <td className="px-4 py-3 capitalize font-medium text-[var(--text)]">
                              {p.subscriptionStatus.replace('_', ' ')}
                            </td>
                          )}
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded-md border ${STATUS_BADGE[p.status]}`}
                            >
                              {STATUS_LABEL[p.status]}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingPayment(p)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-md"
                            >
                              <Eye className="w-3 h-3" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadInvoice(p)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-md"
                            >
                              <Download className="w-3 h-3" />
                              Invoice
                            </button>
                            <button
                              type="button"
                              disabled={!canRefund}
                              onClick={() => handleOpenRefundModal(p)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[var(--danger)] bg-[var(--bg)] border border-[var(--danger)]/40 hover:bg-[var(--danger-tint)] disabled:opacity-40 rounded-md"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Refund
                            </button>
                            <button
                              type="button"
                              disabled={!canRetry}
                              onClick={() => handleRetryPayment(p)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 hover:brightness-95 disabled:opacity-40 rounded-md"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Retry
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {/* Sub-Tab: Employer Wallets, Credits & Assurance */}
        {subTab === 'wallets' && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[var(--text)]">
                  Employer Wallets, Credits &amp; 30-Day Assurance
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Add or deduct wallet credits (reason required &amp; logged to audit trail) and
                  toggle GoConnect 30-day Assurance.
                </p>
              </div>
              <span className="text-xs text-[var(--text-muted)] font-mono">
                {creditLedger.length} ledger event(s) · {refundRequests.length} 48h/gateway refund(s)
              </span>
            </div>

            {employers.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)] border border-[var(--border)] rounded-xl">
                No employer profiles registered yet.
              </div>
            ) : (
              <div className="border border-[var(--border)] rounded-xl gc-table-scroll">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Employer</th>
                      <th className="px-4 py-3 font-semibold">Current Plan</th>
                      <th className="px-4 py-3 font-semibold text-right">Posts Left</th>
                      <th className="px-4 py-3 font-semibold text-right">CV Unlocks</th>
                      <th className="px-4 py-3 font-semibold text-right">Wallet Credits</th>
                      <th className="px-4 py-3 font-semibold">Assurance</th>
                      <th className="px-4 py-3 font-semibold text-right">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {employers.map((emp) => {
                      const ent = entitlementMap[emp.employerId];
                      const assuranceOn = Boolean(
                        ent?.assuranceActive || emp.replacementGuaranteeEnrolled
                      );
                      return (
                        <tr key={emp.employerId} className="hover:bg-[var(--surface-2)]/60">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[var(--text)]">{emp.companyName}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {emp.city}, {emp.state}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[var(--text)]">
                            {ent?.activePlanName || 'Free Preview'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text)]">
                            {ent?.jobPostsRemaining ?? 0}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text)]">
                            {ent?.cvUnlocksRemaining ?? 0}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-[var(--green-text)] tabular-nums">
                            ₹{(ent?.creditsBalance ?? 0).toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => handleToggleEmployerAssurance(emp)}
                              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border disabled:opacity-50 ${
                                assuranceOn
                                  ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35'
                                  : 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]'
                              }`}
                            >
                              {assuranceOn ? '30d Assurance ON' : 'Assurance OFF'}
                            </button>
                          </td>
                          <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => {
                                setCreditTargetEmployer(emp);
                                setCreditMode('add');
                                setCreditAmountInput('500');
                                setCreditReasonInput('');
                              }}
                              className="px-2.5 py-1.5 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 hover:brightness-95 disabled:opacity-40 rounded-lg"
                            >
                              Adjust Credits
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {refundRequests.length > 0 && (
              <div className="pt-2 space-y-2">
                <h4 className="font-display text-xs font-bold text-[var(--text)]">
                  Recent 48h Credit Auto-Refunds ({refundRequests.length})
                </h4>
                <div className="border border-[var(--border)] rounded-xl divide-y divide-[var(--border)] bg-[var(--bg)]">
                  {refundRequests.slice(0, 10).map((r) => (
                    <div
                      key={r.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[var(--text)]">{r.employerName}</span> ·{' '}
                        <span className="text-[var(--text-muted)]">{r.reason}</span>
                      </div>
                      <span className="font-mono font-bold text-[var(--amber)] shrink-0">
                        {r.creditsInr > 0 ? `₹${r.creditsInr}` : '1 Unlock Restored'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sub-Tab: Full Hiring Support Briefs & Pipeline */}
        {subTab === 'hiring_support' && (
          <div className="p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                Full Hiring Support Briefs &amp; Quotes ({hiringBriefs.length})
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Send milestone quotes, assign account managers, and move employers through the
                7-stage managed hiring pipeline.
              </p>
            </div>

            {hiringBriefs.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)] border border-[var(--border)] rounded-xl">
                No Full Hiring Support briefs submitted yet.
              </div>
            ) : (
              <div className="space-y-4">
                {hiringBriefs.map((b) => {
                  const draft = briefEdits[b.id] || {
                    stage: b.stage,
                    quoteTotalInr: String(b.quoteTotalInr),
                    advancePercent: String(b.advancePercent),
                    accountManagerName: b.accountManagerName,
                    accountManagerPhone: b.accountManagerPhone,
                    adminNotes: b.adminNotes,
                  };
                  const setDraftField = (patch: Partial<typeof draft>) =>
                    setBriefEdits((prev) => ({
                      ...prev,
                      [b.id]: { ...draft, ...patch },
                    }));

                  return (
                    <div
                      key={b.id}
                      className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-4 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm text-[var(--text)]">
                            {b.companyName} — {b.roleTitle} ({b.workersCount} workers)
                          </div>
                          <div className="text-[var(--text-muted)]">
                            {b.tradeCategory} · {b.city} · ₹
                            {b.salaryPerMonthInr.toLocaleString('en-IN')}/mo · Start {b.startDate}
                          </div>
                        </div>
                        <div className="font-mono text-[var(--green-text)] font-semibold">
                          Paid: ₹{(b.advancePaidInr + b.balancePaidInr).toLocaleString('en-IN')} / ₹
                          {b.quoteTotalInr.toLocaleString('en-IN')}
                        </div>
                      </div>

                      {b.notes && <p className="text-[var(--text-muted)] bg-[var(--surface-2)] p-2 rounded">{b.notes}</p>}

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                        <div>
                          <label className="block font-semibold text-[var(--text)] mb-1">
                            Pipeline Stage
                          </label>
                          <select
                            value={draft.stage}
                            onChange={(e) =>
                              setDraftField({ stage: e.target.value as HiringPipelineStage })
                            }
                            className="w-full px-2.5 py-2 border border-[var(--border)] rounded-lg bg-[var(--surface)] text-[var(--text)]"
                          >
                            {HIRING_PIPELINE_STAGES.map((st) => (
                              <option key={st.key} value={st.key}>
                                {st.en}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block font-semibold text-[var(--text)] mb-1">
                            Total Quote (₹)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={draft.quoteTotalInr}
                            onChange={(e) => setDraftField({ quoteTotalInr: e.target.value })}
                            className="w-full px-2.5 py-2 font-mono bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[var(--text)] mb-1">
                            Advance %
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={draft.advancePercent}
                            onChange={(e) => setDraftField({ advancePercent: e.target.value })}
                            className="w-full px-2.5 py-2 font-mono bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[var(--text)] mb-1">
                            Account Manager
                          </label>
                          <input
                            type="text"
                            value={draft.accountManagerName}
                            onChange={(e) =>
                              setDraftField({ accountManagerName: e.target.value })
                            }
                            placeholder="e.g. Vikram Kulkarni"
                            className="w-full px-2.5 py-2 bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[var(--text)] mb-1">
                            AM Phone
                          </label>
                          <input
                            type="text"
                            value={draft.accountManagerPhone}
                            onChange={(e) =>
                              setDraftField({ accountManagerPhone: e.target.value })
                            }
                            placeholder="+91 98XXXXXXXX"
                            className="w-full px-2.5 py-2 font-mono bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={!canEdit || savingBriefId === b.id}
                          onClick={() => handleSaveBriefUpdate(b)}
                          className="px-4 py-2 text-xs font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg"
                        >
                          {savingBriefId === b.id ? 'Saving...' : 'Save Quote & Pipeline'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Sub-Tab 5: Editable Plans & Coupon Codes */}
        {subTab === 'plans' && (
          <div className="p-5 space-y-6">
            {/* Editable Plans Table */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-[var(--text)]">
                    Editable Subscription Plans ({plans.length})
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Configure job post limits, featured boosts, and 30-day replacement eligibility.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => openPlanEditor()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Plan
                </button>
              </div>

              {plans.length === 0 ? (
                <div className="p-8 border border-[var(--border)] rounded-xl text-center space-y-2">
                  <p className="text-sm font-semibold text-[var(--text)]">No pricing plans created yet</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Add your employer subscription tiers to link payments and promotional coupons.
                  </p>
                </div>
              ) : (
                <div className="border border-[var(--border)] rounded-xl gc-table-scroll">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Plan</th>
                        <th className="px-4 py-3 font-semibold">Code</th>
                        <th className="px-4 py-3 font-semibold">Cycle</th>
                        <th className="px-4 py-3 font-semibold text-right">Price</th>
                        <th className="px-4 py-3 font-semibold text-right">Job Limit</th>
                        <th className="px-4 py-3 font-semibold text-right">Boosts</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {plans.map((pl) => (
                        <tr key={pl.id} className="hover:bg-[var(--surface-2)]/60">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[var(--text)]">{pl.name}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">{pl.targetAudience}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[var(--text)]">{pl.code}</td>
                          <td className="px-4 py-3 capitalize text-[var(--text-muted)]">
                            {pl.billingCycle.replace('_', ' ')}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[var(--text)]">
                            ₹{pl.priceInr.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text)]">
                            {pl.jobPostLimit}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text)]">
                            {pl.featuredBoosts}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                                pl.active
                                  ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35'
                                  : 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]'
                              }`}
                            >
                              {pl.active ? 'Active' : 'Archived'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => openPlanEditor(pl)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] disabled:opacity-40 rounded-md"
                            >
                              <Edit3 className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => handleTogglePlanActive(pl)}
                              className="px-2.5 py-1 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] disabled:opacity-40 rounded-md"
                            >
                              {pl.active ? 'Archive' : 'Activate'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Coupon Codes Section */}
            <div className="space-y-3 pt-4 border-t border-[var(--border)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-1.5">
                    <Tag className="w-4 h-4 text-[var(--blue-text)]" />
                    Promotional Coupon Codes ({coupons.length})
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Manage percentage or flat INR discounts, max redemptions, and expiry dates.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => setShowCouponModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 hover:brightness-95 disabled:opacity-50 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Coupon
                </button>
              </div>

              {coupons.length === 0 ? (
                <div className="p-8 border border-[var(--border)] rounded-xl text-center text-xs text-[var(--text-muted)]">
                  No coupon codes configured yet.
                </div>
              ) : (
                <div className="border border-[var(--border)] rounded-xl gc-table-scroll">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Coupon Code</th>
                        <th className="px-4 py-3 font-semibold">Discount</th>
                        <th className="px-4 py-3 font-semibold">Scope</th>
                        <th className="px-4 py-3 font-semibold text-right">Usage</th>
                        <th className="px-4 py-3 font-semibold">Expires</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {coupons.map((c) => {
                        const targetPlan = plans.find((pl) => pl.id === c.applicablePlanId);
                        return (
                          <tr key={c.id} className="hover:bg-[var(--surface-2)]/60">
                            <td className="px-4 py-3 font-mono font-bold text-[var(--text)]">
                              {c.code}
                            </td>
                            <td className="px-4 py-3 font-mono font-semibold text-[var(--green-text)] tabular-nums">
                              {c.discountType === 'percent'
                                ? `${c.discountValue}% OFF`
                                : `₹${c.discountValue.toLocaleString('en-IN')} OFF`}
                            </td>
                            <td className="px-4 py-3 text-[var(--text)]">
                              {c.applicablePlanId === 'all'
                                ? 'All Plans'
                                : targetPlan?.name || c.applicablePlanId}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text)]">
                              {c.usedCount} / {c.maxUses}
                            </td>
                            <td className="px-4 py-3 font-mono text-[var(--text-muted)] tabular-nums">
                              {c.expiresAt?.toDate ? c.expiresAt.toDate().toLocaleDateString('en-IN') : '—'}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                                  c.active
                                    ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35'
                                    : 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]'
                                }`}
                              >
                                {c.active ? 'Active' : 'Disabled'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => handleToggleCoupon(c)}
                                className="px-2.5 py-1 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] disabled:opacity-40 rounded-md"
                              >
                                {c.active ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => handleDeleteCoupon(c)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[var(--danger)] bg-[var(--bg)] border border-[var(--danger)]/40 hover:bg-[var(--danger-tint)] disabled:opacity-40 rounded-md"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Payments Audit Log */}
      {showAuditPanel && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">
              Payments &amp; Billing Audit Trail
            </h3>
            <button
              type="button"
              onClick={() => setShowAuditPanel(false)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Close
            </button>
          </div>
          {paymentAuditLogs.length === 0 ? (
            <p className="p-6 text-xs text-[var(--text-muted)] text-center">
              No payment audit entries recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)] max-h-60 overflow-y-auto">
              {paymentAuditLogs.map((log) => (
                <div key={log.id} className="px-5 py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-[var(--text)]">{log.actorName}</span>{' '}
                    <span className="text-[var(--text-muted)]">({ADMIN_ROLE_LABELS[log.actorRole]})</span>:{' '}
                    <span className="text-[var(--text)]">{log.summary}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
                    {log.createdAt?.toDate ? log.createdAt.toDate().toLocaleString() : 'Just now'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* View Transaction Modal */}
      {viewingPayment && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-md w-full max-h-[92dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
                <span className="font-mono text-xs font-bold text-[var(--blue-text)]">
                  {viewingPayment.invoiceNumber}
                </span>
                <h3 className="font-display text-sm font-bold text-[var(--text)]">
                  Transaction Details
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingPayment(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="min-w-0">
                <div className="text-[var(--text-muted)]">Employer</div>
                <div className="font-semibold text-[var(--text)] break-words">{viewingPayment.employerName}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[var(--text-muted)]">Plan</div>
                <div className="font-semibold text-[var(--text)] break-words">{viewingPayment.planName}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[var(--text-muted)]">Amount</div>
                <div className="font-mono font-bold text-[var(--text)] tabular-nums">
                  ₹{viewingPayment.amountInr.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[var(--text-muted)]">Refunded</div>
                <div className="font-mono font-semibold text-[var(--danger)] tabular-nums">
                  ₹{(viewingPayment.refundedAmountInr || 0).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[var(--text-muted)]">Method</div>
                <div className="font-medium text-[var(--text)] break-words">{METHOD_LABELS[viewingPayment.method]}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[var(--text-muted)]">Retries</div>
                <div className="font-mono text-[var(--text)] tabular-nums">{viewingPayment.retryCount}</div>
              </div>
              <div className="col-span-2 min-w-0">
                <div className="text-[var(--text-muted)]">Transaction Ref</div>
                <div className="font-mono text-[var(--text)] break-all">{viewingPayment.transactionRef}</div>
              </div>
              {viewingPayment.refundReason && (
                <div className="col-span-2 p-2.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
                  <div className="text-[var(--text-muted)] font-semibold">Refund Reason</div>
                  <div className="text-[var(--text)] mt-0.5">{viewingPayment.refundReason}</div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => handleDownloadInvoice(viewingPayment)}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-0 sm:py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                Download Invoice
              </button>
              <button
                type="button"
                onClick={() => setViewingPayment(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Refund Modal (Full or Partial with Required Reason) */}
      {refundTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleSubmitRefund}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-md w-full max-h-[92dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                Issue Refund — {refundTarget.invoiceNumber}
              </h3>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-[var(--text-muted)]">
              Employer: <strong className="text-[var(--text)]">{refundTarget.employerName}</strong> ·
              Remaining refundable:{' '}
              <strong className="font-mono text-[var(--text)] tabular-nums">
                ₹
                {Math.max(
                  0,
                  refundTarget.amountInr - (refundTarget.refundedAmountInr || 0)
                ).toLocaleString('en-IN')}
              </strong>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  const rem = Math.max(
                    0,
                    refundTarget.amountInr - (refundTarget.refundedAmountInr || 0)
                  );
                  setRefundMode('full');
                  setRefundAmountInput(String(rem));
                }}
                className={`py-2 text-xs font-semibold rounded-lg border ${
                  refundMode === 'full'
                    ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/50'
                    : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
                }`}
              >
                Full Refund
              </button>
              <button
                type="button"
                onClick={() => setRefundMode('partial')}
                className={`py-2 text-xs font-semibold rounded-lg border ${
                  refundMode === 'partial'
                    ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/50'
                    : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
                }`}
              >
                Partial Refund
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Refund Amount (INR)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={Math.max(
                    1,
                    refundTarget.amountInr - (refundTarget.refundedAmountInr || 0)
                  )}
                  disabled={refundMode === 'full'}
                  value={refundAmountInput}
                  onChange={(e) => setRefundAmountInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg disabled:bg-[var(--surface-2)] disabled:opacity-70"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Refund Reason (Required)
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  value={refundReasonInput}
                  onChange={(e) => setRefundReasonInput(e.target.value)}
                  placeholder="Explain why this refund is being issued (logged in Audit Trail)..."
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={refundBusy}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg"
              >
                {refundBusy ? 'Processing...' : 'Confirm Refund'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Payment Modal */}
      {showRecordModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleRecordPayment}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-lg w-full max-h-[92dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                Record Employer Payment / Subscription
              </h3>
              <button
                type="button"
                onClick={() => setShowRecordModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Registered Employer (Optional)
                </label>
                <select
                  value={recEmployerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setRecEmployerId(id);
                    const found = employers.find((x) => x.employerId === id);
                    if (found) setRecEmployerName(found.companyName);
                  }}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Manual employer entry</option>
                  {employers.map((emp) => (
                    <option key={emp.employerId} value={emp.employerId}>
                      {emp.companyName} ({emp.city})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Employer Name</label>
                <input
                  type="text"
                  required
                  value={recEmployerName}
                  onChange={(e) => setRecEmployerName(e.target.value)}
                  placeholder="e.g. Bharat Logistics Pvt Ltd"
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Plan</label>
                <select
                  value={recPlanId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setRecPlanId(pid);
                    const pl = plans.find((x) => x.id === pid);
                    if (pl) setRecAmount(String(pl.priceInr));
                  }}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Standard Employer Plan</option>
                  {plans.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name} (₹{pl.priceInr.toLocaleString('en-IN')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Amount (INR)</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={recAmount}
                  onChange={(e) => setRecAmount(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Payment Method</label>
                <select
                  value={recMethod}
                  onChange={(e) => setRecMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="netbanking">NetBanking</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Billing Type</label>
                <select
                  value={recType}
                  onChange={(e) => setRecType(e.target.value as 'subscription' | 'one_time')}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="subscription">Recurring Subscription</option>
                  <option value="one_time">One-Time Charge</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Initial Status</label>
                <select
                  value={recStatus}
                  onChange={(e) => setRecStatus(e.target.value as PaymentStatus)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="paid">Paid</option>
                  <option value="pending">Pending</option>
                  <option value="failed">Failed</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Coupon Code (Optional)
                </label>
                <input
                  type="text"
                  value={recCoupon}
                  onChange={(e) => setRecCoupon(e.target.value)}
                  placeholder="e.g. WELCOME20"
                  className="w-full px-3 py-2 font-mono uppercase bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setShowRecordModal(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={recordingPayment}
                className="px-4 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg"
              >
                {recordingPayment ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Plan Modal */}
      {showPlanModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleSavePlan}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-lg w-full max-h-[92dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                {editingPlan ? `Edit Plan: ${editingPlan.name}` : 'Create Subscription Plan'}
              </h3>
              <button
                type="button"
                onClick={() => setShowPlanModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Plan Name</label>
                <input
                  type="text"
                  required
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="e.g. Growth Factory Tier"
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Plan Code</label>
                <input
                  type="text"
                  required
                  value={planCode}
                  onChange={(e) => setPlanCode(e.target.value)}
                  placeholder="GROWTH_MONTHLY"
                  className="w-full px-3 py-2 font-mono uppercase bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">Target Audience</label>
                <input
                  type="text"
                  required
                  value={planAudience}
                  onChange={(e) => setPlanAudience(e.target.value)}
                  placeholder="For scaling industrial & logistics teams"
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Billing Cycle</label>
                <select
                  value={planCycle}
                  onChange={(e) => setPlanCycle(e.target.value as SubscriptionBillingCycle)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                  <option value="one_time">One-Time</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Price (INR)</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={planPrice}
                  onChange={(e) => setPlanPrice(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Job Post Limit</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={planJobLimit}
                  onChange={(e) => setPlanJobLimit(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Featured Boosts</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={planBoosts}
                  onChange={(e) => setPlanBoosts(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Free Replacement Window (Days)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  max={365}
                  value={planReplacementDays}
                  onChange={(e) => setPlanReplacementDays(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div className="flex items-center gap-2 pt-5">
                <input
                  id="plan-active-check"
                  type="checkbox"
                  checked={planActive}
                  onChange={(e) => setPlanActive(e.target.checked)}
                />
                <label htmlFor="plan-active-check" className="font-semibold text-[var(--text)]">
                  Plan Active for Sale
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setShowPlanModal(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPlan}
                className="px-4 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg"
              >
                {savingPlan ? 'Saving...' : 'Save Plan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Coupon Modal */}
      {showCouponModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateCoupon}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-md w-full max-h-[92dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-sm font-bold text-[var(--text)]">Create Coupon Code</h3>
              <button
                type="button"
                onClick={() => setShowCouponModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">Coupon Code</label>
                <input
                  type="text"
                  required
                  value={couponCodeInput}
                  onChange={(e) => setCouponCodeInput(e.target.value)}
                  placeholder="FESTIVE25"
                  className="w-full px-3 py-2 font-mono uppercase bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Discount Type</label>
                <select
                  value={couponType}
                  onChange={(e) => setCouponType(e.target.value as 'percent' | 'flat')}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="percent">Percent (%)</option>
                  <option value="flat">Flat (INR)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Discount Value</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={couponValue}
                  onChange={(e) => setCouponValue(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Applicable Plan</label>
                <select
                  value={couponPlanId}
                  onChange={(e) => setCouponPlanId(e.target.value)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="all">All Plans</option>
                  {plans.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Max Uses</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={couponMaxUses}
                  onChange={(e) => setCouponMaxUses(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">Expiry Date</label>
                <input
                  type="date"
                  required
                  value={couponExpiry}
                  onChange={(e) => setCouponExpiry(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setShowCouponModal(false)}
                className="px-3.5 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCoupon}
                className="px-4 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg"
              >
                {savingCoupon ? 'Creating...' : 'Create Coupon'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Adjust Employer Credits Modal */}
      {creditTargetEmployer && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleAdjustCredits}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-md w-full max-h-[92dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                Adjust Wallet Credits · {creditTargetEmployer.companyName}
              </h3>
              <button
                type="button"
                onClick={() => setCreditTargetEmployer(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCreditMode('add')}
                className={`py-2 font-bold rounded-lg border ${
                  creditMode === 'add'
                    ? 'bg-[var(--green-tint)] border-[var(--green-text)] text-[var(--green-text)]'
                    : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                + Add Credits
              </button>
              <button
                type="button"
                onClick={() => setCreditMode('deduct')}
                className={`py-2 font-bold rounded-lg border ${
                  creditMode === 'deduct'
                    ? 'bg-[var(--danger-tint)] border-[var(--danger)] text-[var(--danger)]'
                    : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                - Deduct Credits
              </button>
            </div>

            <div>
              <label className="block font-semibold text-[var(--text)] mb-1">Amount (₹)</label>
              <input
                type="number"
                required
                min={1}
                value={creditAmountInput}
                onChange={(e) => setCreditAmountInput(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--text)] mb-1">
                Required Audit Reason
              </label>
              <textarea
                rows={2}
                required
                value={creditReasonInput}
                onChange={(e) => setCreditReasonInput(e.target.value)}
                placeholder="e.g. Goodwill credit for duplicate unlock or offline NEFT received"
                className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setCreditTargetEmployer(null)}
                className="px-3.5 py-2 text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creditBusy}
                className="px-4 py-2 font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
              >
                {creditBusy ? 'Updating...' : 'Apply Credit Change'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Custom Plan & Payment Link Modal */}
      {showCustomPlanModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateCustomPlanAndLink}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-lg w-full max-h-[92dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-sm font-bold text-[var(--text)]">
                Create Custom Employer Plan &amp; Payment Link
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomPlanModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">Employer</label>
                <select
                  required
                  value={customEmpId}
                  onChange={(e) => setCustomEmpId(e.target.value)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Select Employer...</option>
                  {employers.map((emp) => (
                    <option key={emp.employerId} value={emp.employerId}>
                      {emp.companyName} ({emp.city})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">Custom Plan Title</label>
                <input
                  type="text"
                  required
                  value={customPlanName}
                  onChange={(e) => setCustomPlanName(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Price (₹ pre-GST)</label>
                <input
                  type="number"
                  required
                  min={100}
                  value={customPriceInr}
                  onChange={(e) => setCustomPriceInr(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Validity (Days)</label>
                <input
                  type="number"
                  required
                  min={7}
                  value={customValidityDays}
                  onChange={(e) => setCustomValidityDays(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Job Posts Included</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={customJobPosts}
                  onChange={(e) => setCustomJobPosts(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">CV Unlocks Included</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={customCvUnlocks}
                  onChange={(e) => setCustomCvUnlocks(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Bonus Wallet Credits (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={customCredits}
                  onChange={(e) => setCustomCredits(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 pt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customIncludeAssurance}
                  onChange={(e) => setCustomIncludeAssurance(e.target.checked)}
                />
                <span className="font-semibold text-[var(--text)]">Include 30-Day Assurance</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setShowCustomPlanModal(false)}
                className="px-3.5 py-2 text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingCustomPlan}
                className="px-4 py-2 font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
              >
                {creatingCustomPlan ? 'Creating...' : 'Create Plan & Send Link'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
