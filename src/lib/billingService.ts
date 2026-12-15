import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { escapeHtml } from './adminOps';
import {
  computeCvUnlockPrice,
  computeGstBreakdown,
  DAILY_UNLOCK_LIMIT,
  getPaymentGateway,
} from './paymentGateway';
import {
  CandidateUnlock,
  CouponCode,
  DigitalResume,
  EmployerEntitlement,
  GstInvoice,
  HiringBrief,
  OrderRecord,
  PaymentGatewayProvider,
  PaymentMethod,
  PaymentRecord,
  RevenueModel,
  UserPrivateInfo,
} from '../types/hiring';

export function isEntitlementActive(ent: EmployerEntitlement | null): boolean {
  if (!ent || ent.status !== 'active') return false;
  const expMs = ent.expiresAt?.toMillis?.() ?? 0;
  return expMs > Date.now();
}

export function canPublishJob(ent: EmployerEntitlement | null): boolean {
  return Boolean(ent && isEntitlementActive(ent) && ent.jobPostsRemaining > 0);
}

export function hasAnyPaidAccess(ent: EmployerEntitlement | null): boolean {
  if (!ent) return false;
  if (ent.creditsBalance > 0) return true;
  if (isEntitlementActive(ent) && (ent.jobPostsRemaining > 0 || ent.cvUnlocksRemaining > 0)) {
    return true;
  }
  return false;
}

export function todayDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getDaysUntilExpiry(ent: EmployerEntitlement | null): number | null {
  if (!ent || ent.status !== 'active') return null;
  const expMs = ent.expiresAt?.toMillis?.() ?? 0;
  if (!expMs) return null;
  return Math.ceil((expMs - Date.now()) / 86400_000);
}

export async function ensureEmployerEntitlement(employerId: string): Promise<EmployerEntitlement> {
  const ref = doc(db, 'entitlements', employerId);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    return snap.data() as EmployerEntitlement;
  }

  const nowTs = Timestamp.now();
  const initial: Omit<EmployerEntitlement, 'createdAt' | 'updatedAt'> = {
    employerId,
    activePlanId: '',
    activePlanCode: '',
    activePlanName: 'Free Preview',
    revenueModel: 'bundle',
    status: 'none',
    jobPostsTotal: 0,
    jobPostsRemaining: 0,
    cvUnlocksTotal: 0,
    cvUnlocksRemaining: 0,
    creditsBalance: 0,
    assuranceActive: false,
    autoTopUpEnabled: false,
    autoTopUpPackAmountInr: 500,
    dailyUnlockDate: todayDateIso(),
    unlocksTodayCount: 0,
    expiresAt: nowTs,
  };

  await setDoc(ref, {
    ...initial,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return {
    ...initial,
    createdAt: nowTs,
    updatedAt: nowTs,
  };
}

export interface CreateOrderInput {
  employerId: string;
  employerName: string;
  revenueModel: RevenueModel;
  itemType: OrderRecord['itemType'];
  planId: string;
  planName: string;
  gatewayProvider: PaymentGatewayProvider;
  paymentMode: PaymentMethod;
  upiSubMode?: 'intent' | 'qr' | 'vpa';
  baseAmountInr: number;
  includeAssurance: boolean;
  assuranceFeeInr: number;
  discountInr: number;
  gstin: string;
  couponCode: string;
  creditsToGrant: number;
  jobPostsToGrant: number;
  cvUnlocksToGrant: number;
  validityDays: number;
  hiringBriefId?: string;
  milestoneKind?: 'advance' | 'balance';
  createdByRole?: 'employer' | 'admin';
}

export async function createCheckoutOrder(
  input: CreateOrderInput
): Promise<{ orderId: string; order: OrderRecord }> {
  const adapter = getPaymentGateway(input.gatewayProvider);
  const orderCode = `ORD-${Math.floor(100000 + Math.random() * 899999)}`;
  const gw = adapter.createOrderPayload({
    orderCode,
    amountInr: input.baseAmountInr,
    employerId: input.employerId,
    planName: input.planName,
  });

  const gst = computeGstBreakdown({
    baseAmountInr: input.baseAmountInr,
    assuranceFeeInr: input.includeAssurance ? input.assuranceFeeInr : 0,
    discountInr: input.discountInr,
  });

  const payload: Record<string, unknown> = {
    orderCode,
    employerId: input.employerId,
    employerName: input.employerName.trim().slice(0, 120) || 'Employer',
    revenueModel: input.revenueModel,
    itemType: input.itemType,
    planId: input.planId.slice(0, 128),
    planName: input.planName.trim().slice(0, 100),
    gatewayProvider: input.gatewayProvider,
    gatewayOrderId: gw.gatewayOrderId,
    paymentMode: input.paymentMode,
    baseAmountInr: gst.baseAmountInr,
    discountInr: gst.discountInr,
    gstAmountInr: gst.gstTotalInr,
    totalAmountInr: gst.grandTotalInr,
    gstin: input.gstin.trim().toUpperCase().slice(0, 32),
    couponCode: input.couponCode.trim().toUpperCase().slice(0, 32),
    includeAssurance: input.includeAssurance,
    assuranceFeeInr: input.includeAssurance ? gst.assuranceFeeInr : 0,
    creditsToGrant: Math.max(0, Math.round(input.creditsToGrant)),
    jobPostsToGrant: Math.max(0, Math.round(input.jobPostsToGrant)),
    cvUnlocksToGrant: Math.max(0, Math.round(input.cvUnlocksToGrant)),
    validityDays: Math.max(1, Math.round(input.validityDays)),
    paymentLinkUrl: gw.paymentLinkUrl,
    status: 'created',
    failureReason: '',
    retryCount: 0,
    createdByRole: input.createdByRole ?? 'employer',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.paymentMode === 'upi' && input.upiSubMode) {
    payload.upiSubMode = input.upiSubMode;
  }
  if (input.hiringBriefId) {
    payload.hiringBriefId = input.hiringBriefId;
  }
  if (input.milestoneKind) {
    payload.milestoneKind = input.milestoneKind;
  }

  const ref = await addDoc(collection(db, 'orders'), payload);
  const nowTs = Timestamp.now();

  return {
    orderId: ref.id,
    order: {
      ...(payload as unknown as Omit<OrderRecord, 'id' | 'createdAt' | 'updatedAt'>),
      id: ref.id,
      createdAt: nowTs,
      updatedAt: nowTs,
    },
  };
}

async function generateSequentialInvoiceNumber(): Promise<string> {
  const year = new Date().getFullYear();
  try {
    const snap = await getDocs(query(collection(db, 'invoices'), limit(200)));
    const seq = snap.size + 1;
    return `GC-INV-${year}-${String(seq).padStart(4, '0')}`;
  } catch {
    return `GC-INV-${year}-${String(Date.now()).slice(-4)}`;
  }
}

export async function settleCheckoutOrder(params: {
  order: OrderRecord;
  outcome: 'paid' | 'pending' | 'failed';
  failureReason?: string;
  appliedCoupon?: CouponCode | null;
}): Promise<{
  paymentId: string;
  invoice?: GstInvoice;
  entitlement?: EmployerEntitlement;
}> {
  const { order, outcome, failureReason = '', appliedCoupon } = params;
  const adapter = getPaymentGateway(order.gatewayProvider);
  const nextRetry = outcome === 'failed' || order.status === 'failed' ? (order.retryCount || 0) + 1 : order.retryCount || 0;

  const eventId = `evt_${order.orderCode}_${outcome}_${nextRetry}`;
  const webhookDocId = `${order.gatewayProvider}_${eventId}`;
  const webhookRef = doc(db, 'webhookEvents', webhookDocId);
  const existingWebhook = await getDoc(webhookRef);
  const gatewayPaymentId = `${order.gatewayProvider === 'razorpay' ? 'pay' : order.gatewayProvider}_${Date.now().toString(36).toUpperCase()}`;
  const signature = `sig_${order.gatewayOrderId}_${gatewayPaymentId}`;
  const sigOk = adapter.verifyPaymentSignature({
    gatewayOrderId: order.gatewayOrderId,
    gatewayPaymentId,
    signature,
  });

  if (existingWebhook.exists()) {
    throw new Error('Duplicate payment webhook detected (already processed).');
  }

  await updateDoc(doc(db, 'orders', order.id), {
    status: outcome,
    failureReason: outcome === 'failed' ? failureReason || 'Bank or UPI authorization failed.' : '',
    retryCount: nextRetry,
    updatedAt: serverTimestamp(),
  });

  const invoiceNum = await generateSequentialInvoiceNumber();
  const paymentPayload: Record<string, unknown> = {
    invoiceNumber: invoiceNum,
    transactionRef: gatewayPaymentId,
    employerId: order.employerId,
    employerName: order.employerName,
    planId: order.planId,
    planName: order.planName,
    recordType: order.revenueModel === 'bundle' ? 'subscription' : 'one_time',
    subscriptionStatus:
      order.revenueModel === 'bundle'
        ? outcome === 'paid'
          ? 'active'
          : 'past_due'
        : 'none',
    amountInr: order.totalAmountInr,
    refundedAmountInr: 0,
    method: order.paymentMode,
    status: outcome,
    couponCode: order.couponCode,
    refundReason: '',
    retryCount: nextRetry,
    billingPeriodLabel: new Date().toLocaleDateString('en-IN', {
      month: 'short',
      year: 'numeric',
    }),
    revenueModel: order.revenueModel,
    orderId: order.id,
    gatewayProvider: order.gatewayProvider,
    gstAmountInr: order.gstAmountInr,
    gstin: order.gstin,
    paymentLinkUrl: order.paymentLinkUrl,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const paymentRef = await addDoc(collection(db, 'payments'), paymentPayload);

  await setDoc(webhookRef, {
    provider: order.gatewayProvider,
    eventId,
    eventType:
      outcome === 'paid'
        ? 'payment.captured'
        : outcome === 'pending'
          ? 'payment.pending'
          : 'payment.failed',
    orderId: order.id,
    paymentId: paymentRef.id,
    signatureVerified: sigOk,
    idempotencyKey: webhookDocId,
    status: outcome === 'failed' ? 'failed' : 'processed',
    payloadSummary: `${order.orderCode} -> ${outcome} (${order.paymentMode})`,
    processedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  });

  if (outcome !== 'paid') {
    return { paymentId: paymentRef.id };
  }

  // Coupon usage increment
  if (appliedCoupon && appliedCoupon.usedCount < appliedCoupon.maxUses) {
    try {
      await updateDoc(doc(db, 'coupons', appliedCoupon.id), {
        usedCount: appliedCoupon.usedCount + 1,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if already maxed out
    }
  }

  // Grant Entitlements
  const currentEnt = await ensureEmployerEntitlement(order.employerId);
  const currentExpMs = currentEnt.expiresAt?.toMillis?.() ?? 0;
  const baseTimeMs = Math.max(Date.now(), currentExpMs);
  const nextExpiry = Timestamp.fromMillis(baseTimeMs + order.validityDays * 86400_000);

  const nextJobPosts =
    (isEntitlementActive(currentEnt) ? currentEnt.jobPostsRemaining : 0) + order.jobPostsToGrant;
  const nextCvUnlocks =
    (isEntitlementActive(currentEnt) ? currentEnt.cvUnlocksRemaining : 0) + order.cvUnlocksToGrant;
  const nextCredits = currentEnt.creditsBalance + order.creditsToGrant;
  const nextAssurance = currentEnt.assuranceActive || order.includeAssurance;

  const entUpdate = {
    employerId: order.employerId,
    activePlanId: order.planId,
    activePlanCode: order.orderCode,
    activePlanName: order.planName,
    revenueModel: order.revenueModel,
    status: 'active' as const,
    jobPostsTotal: Math.max(currentEnt.jobPostsTotal, nextJobPosts),
    jobPostsRemaining: nextJobPosts,
    cvUnlocksTotal: Math.max(currentEnt.cvUnlocksTotal, nextCvUnlocks),
    cvUnlocksRemaining: nextCvUnlocks,
    creditsBalance: nextCredits,
    assuranceActive: nextAssurance,
    autoTopUpEnabled: currentEnt.autoTopUpEnabled,
    autoTopUpPackAmountInr: currentEnt.autoTopUpPackAmountInr || 500,
    dailyUnlockDate: currentEnt.dailyUnlockDate || todayDateIso(),
    unlocksTodayCount: currentEnt.unlocksTodayCount || 0,
    expiresAt: nextExpiry,
    updatedAt: serverTimestamp(),
  };

  await updateDoc(doc(db, 'entitlements', order.employerId), entUpdate);

  // Sync replacementGuaranteeEnrolled flag on employer profile if Assurance purchased
  if (order.includeAssurance) {
    try {
      await updateDoc(doc(db, 'employers', order.employerId), {
        replacementGuaranteeEnrolled: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if profile missing
    }
  }

  // Append Credit Ledger if credits granted
  if (order.creditsToGrant > 0) {
    await addDoc(collection(db, 'creditLedger'), {
      employerId: order.employerId,
      entryType: 'top_up',
      amountInr: order.creditsToGrant,
      creditsDelta: order.creditsToGrant,
      balanceAfterInr: nextCredits,
      reason: `Wallet top-up via ${order.planName} (${order.orderCode})`,
      referenceId: paymentRef.id,
      actorUid: order.employerId,
      actorRole: order.createdByRole === 'admin' ? 'admin' : 'employer',
      createdAt: serverTimestamp(),
    });
  }

  // Update HiringBrief milestone if applicable
  if (order.hiringBriefId && order.milestoneKind) {
    const briefRef = doc(db, 'hiringBriefs', order.hiringBriefId);
    const briefSnap = await getDoc(briefRef);
    if (briefSnap.exists()) {
      const brief = briefSnap.data() as HiringBrief;
      await updateDoc(briefRef, {
        advancePaidInr:
          order.milestoneKind === 'advance'
            ? brief.advancePaidInr + order.baseAmountInr
            : brief.advancePaidInr,
        balancePaidInr:
          order.milestoneKind === 'balance'
            ? brief.balancePaidInr + order.baseAmountInr
            : brief.balancePaidInr,
        updatedAt: serverTimestamp(),
      });
    }
  }

  // Generate Sequential GST Tax Invoice
  const gstBreak = computeGstBreakdown({
    baseAmountInr: order.baseAmountInr,
    assuranceFeeInr: order.assuranceFeeInr,
    discountInr: order.discountInr,
  });

  const invoicePayload = {
    invoiceNumber: invoiceNum,
    orderId: order.id,
    paymentId: paymentRef.id,
    employerId: order.employerId,
    employerName: order.employerName,
    gstin: order.gstin,
    itemName: order.includeAssurance
      ? `${order.planName} + 30-Day Assurance`
      : order.planName,
    revenueModel: order.revenueModel,
    subtotalInr: gstBreak.baseAmountInr + gstBreak.assuranceFeeInr,
    discountInr: gstBreak.discountInr,
    cgstInr: gstBreak.cgstInr,
    sgstInr: gstBreak.sgstInr,
    gstTotalInr: gstBreak.gstTotalInr,
    grandTotalInr: gstBreak.grandTotalInr,
    paymentMode: order.paymentMode,
    status: 'issued' as const,
    issuedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  };

  const invRef = await addDoc(collection(db, 'invoices'), invoicePayload);
  const nowTs = Timestamp.now();

  return {
    paymentId: paymentRef.id,
    invoice: {
      ...invoicePayload,
      id: invRef.id,
      issuedAt: nowTs,
      createdAt: nowTs,
    },
    entitlement: {
      ...entUpdate,
      createdAt: currentEnt.createdAt,
      updatedAt: nowTs,
    },
  };
}

export async function unlockCandidateProfile(params: {
  employerId: string;
  employerName: string;
  resume: DigitalResume;
}): Promise<{
  alreadyUnlocked: boolean;
  unlock: CandidateUnlock;
  privateInfo: UserPrivateInfo | null;
  autoTopUpTriggered: boolean;
}> {
  const { employerId, employerName, resume } = params;
  const unlockId = `${employerId}_${resume.candidateId}`;
  const unlockRef = doc(db, 'unlocks', unlockId);
  const existingUnlockSnap = await getDoc(unlockRef);

  if (existingUnlockSnap.exists()) {
    let privateInfo: UserPrivateInfo | null = null;
    try {
      const privSnap = await getDoc(doc(db, 'users', resume.candidateId, 'private', 'info'));
      if (privSnap.exists()) {
        privateInfo = privSnap.data() as UserPrivateInfo;
      }
    } catch {
      // Private doc may not exist for legacy seeded candidate
    }
    return {
      alreadyUnlocked: true,
      unlock: { id: existingUnlockSnap.id, ...existingUnlockSnap.data() } as CandidateUnlock,
      privateInfo,
      autoTopUpTriggered: false,
    };
  }

  let ent = await ensureEmployerEntitlement(employerId);
  const today = todayDateIso();
  const unlocksToday = ent.dailyUnlockDate === today ? ent.unlocksTodayCount : 0;

  if (unlocksToday >= DAILY_UNLOCK_LIMIT) {
    throw new Error(
      `Daily safety limit reached (${DAILY_UNLOCK_LIMIT} CV unlocks/day). Try again tomorrow.`
    );
  }

  const activeBundle = isEntitlementActive(ent) && ent.cvUnlocksRemaining > 0;
  const unlockCost = computeCvUnlockPrice({
    collarType: resume.collarType,
    primaryTrade: resume.primaryTrade,
    verified: resume.verifiedBadge === 'verified',
  });

  let autoTopUpTriggered = false;
  if (!activeBundle && ent.creditsBalance < unlockCost) {
    if (ent.autoTopUpEnabled) {
      const topUpAmt = ent.autoTopUpPackAmountInr || 500;
      const { order } = await createCheckoutOrder({
        employerId,
        employerName,
        revenueModel: 'pay_per_cv',
        itemType: 'credit_pack',
        planId: 'pack_auto_topup',
        planName: `Auto Top-Up ₹${topUpAmt} Wallet`,
        gatewayProvider: 'razorpay',
        paymentMode: 'upi',
        baseAmountInr: topUpAmt,
        includeAssurance: false,
        assuranceFeeInr: 0,
        discountInr: 0,
        gstin: '',
        couponCode: '',
        creditsToGrant: topUpAmt,
        jobPostsToGrant: 0,
        cvUnlocksToGrant: 0,
        validityDays: 180,
      });
      const settled = await settleCheckoutOrder({ order, outcome: 'paid' });
      if (settled.entitlement) {
        ent = settled.entitlement;
      }
      autoTopUpTriggered = true;
    } else {
      throw new Error(
        `Insufficient balance (needs ₹${unlockCost} credits or 1 active Bundle CV unlock). Buy a Bundle or Wallet Pack first.`
      );
    }
  }

  const refundDeadline = Timestamp.fromMillis(Date.now() + 48 * 3600_000);
  const unlockData = {
    employerId,
    candidateId: resume.candidateId,
    candidateTrade: resume.primaryTrade,
    candidateVerified: resume.verifiedBadge === 'verified',
    resumeCode: resume.resumeCode,
    costCredits: activeBundle ? 0 : unlockCost,
    usedBundleUnlock: activeBundle,
    refundEligibleUntil: refundDeadline,
    refundStatus: 'none' as const,
    paymentModel: activeBundle ? ('bundle' as const) : ('pay_per_cv' as const),
    unlockedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(unlockRef, unlockData);

  const nextCredits = activeBundle ? ent.creditsBalance : Math.max(0, ent.creditsBalance - unlockCost);
  const nextBundleUnlocks = activeBundle ? Math.max(0, ent.cvUnlocksRemaining - 1) : ent.cvUnlocksRemaining;

  await updateDoc(doc(db, 'entitlements', employerId), {
    cvUnlocksRemaining: nextBundleUnlocks,
    creditsBalance: nextCredits,
    dailyUnlockDate: today,
    unlocksTodayCount: unlocksToday + 1,
    updatedAt: serverTimestamp(),
  });

  if (!activeBundle) {
    await addDoc(collection(db, 'creditLedger'), {
      employerId,
      entryType: 'unlock_debit',
      amountInr: unlockCost,
      creditsDelta: -unlockCost,
      balanceAfterInr: nextCredits,
      reason: `Unlocked CV ${resume.resumeCode} (${resume.primaryTrade})`,
      referenceId: unlockId,
      actorUid: employerId,
      actorRole: 'employer',
      createdAt: serverTimestamp(),
    });
  }

  let privateInfo: UserPrivateInfo | null = null;
  try {
    const privSnap = await getDoc(doc(db, 'users', resume.candidateId, 'private', 'info'));
    if (privSnap.exists()) {
      privateInfo = privSnap.data() as UserPrivateInfo;
    }
  } catch {
    // Graceful fallback if candidate has no private/info doc
  }

  const nowTs = Timestamp.now();
  return {
    alreadyUnlocked: false,
    unlock: {
      ...unlockData,
      id: unlockId,
      unlockedAt: nowTs,
      createdAt: nowTs,
      updatedAt: nowTs,
    },
    privateInfo,
    autoTopUpTriggered,
  };
}

export async function request48hCreditRefund(params: {
  employerId: string;
  employerName: string;
  unlock: CandidateUnlock;
  reason: string;
}): Promise<void> {
  const { employerId, employerName, unlock, reason } = params;
  if (unlock.refundStatus !== 'none') {
    throw new Error('A credit refund has already been processed for this candidate unlock.');
  }
  const deadlineMs = unlock.refundEligibleUntil?.toMillis?.() ?? 0;
  if (Date.now() > deadlineMs) {
    throw new Error('The 48-hour auto-refund window for this unlock has expired.');
  }

  const ent = await ensureEmployerEntitlement(employerId);
  await updateDoc(doc(db, 'unlocks', unlock.id), {
    refundStatus: 'refunded',
    updatedAt: serverTimestamp(),
  });

  if (unlock.usedBundleUnlock) {
    await updateDoc(doc(db, 'entitlements', employerId), {
      cvUnlocksRemaining: ent.cvUnlocksRemaining + 1,
      updatedAt: serverTimestamp(),
    });
  } else {
    const nextCredits = ent.creditsBalance + unlock.costCredits;
    await updateDoc(doc(db, 'entitlements', employerId), {
      creditsBalance: nextCredits,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'creditLedger'), {
      employerId,
      entryType: 'auto_refund',
      amountInr: unlock.costCredits,
      creditsDelta: unlock.costCredits,
      balanceAfterInr: nextCredits,
      reason: `48h unreachable worker auto-refund (${unlock.resumeCode}): ${reason}`,
      referenceId: unlock.id,
      actorUid: employerId,
      actorRole: 'system',
      createdAt: serverTimestamp(),
    });
  }

  await addDoc(collection(db, 'refunds'), {
    employerId,
    employerName: employerName.trim().slice(0, 120) || 'Employer',
    refundType: 'cv_unreachable_48h',
    paymentId: '',
    unlockId: unlock.id,
    candidateId: unlock.candidateId,
    amountInr: unlock.costCredits,
    creditsInr: unlock.costCredits,
    reason: reason.trim().slice(0, 400),
    status: 'processed',
    gatewayRefundId: `auto_48h_${Date.now().toString(36).toUpperCase()}`,
    processedByUid: 'system_48h_policy',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export function downloadGstInvoiceHtml(invoice: GstInvoice): void {
  const issuedStr = invoice.issuedAt?.toDate
    ? invoice.issuedAt.toDate().toLocaleDateString('en-IN')
    : new Date().toLocaleDateString('en-IN');

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>GST Tax Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 36px; line-height: 1.5; }
  .sheet { max-width: 760px; margin: auto; border: 1px solid #cbd5e1; border-radius: 12px; padding: 32px; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #e2e8f0; padding-bottom: 16px; }
  h1 { margin: 0; font-size: 20px; }
  .muted { color: #64748b; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 13px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 10px 8px; text-align: left; }
  .right { text-align: right; font-variant-numeric: tabular-nums; }
  .total { font-size: 15px; font-weight: 700; background: #f8fafc; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="top">
      <div>
        <h1>GoConnect Workforce Services Pvt. Ltd.</h1>
        <div class="muted">Tax Invoice · SAC 998519 (Employment &amp; Placement Services)</div>
        <div class="muted">Platform GSTIN: 27AABCG9012R1Z8 · Maharashtra</div>
      </div>
      <div class="right">
        <div style="font-weight:700;font-size:15px;">${escapeHtml(invoice.invoiceNumber)}</div>
        <div class="muted">Issued: ${escapeHtml(issuedStr)}</div>
        <div class="muted">Status: ${escapeHtml(invoice.status.toUpperCase())}</div>
      </div>
    </div>
    <p style="margin-top:16px;font-size:13px;">
      <strong>Billed To:</strong> ${escapeHtml(invoice.employerName)} (${escapeHtml(invoice.employerId)})<br/>
      <strong>Employer GSTIN:</strong> ${escapeHtml(invoice.gstin || 'Unregistered / B2C')}<br/>
      <strong>Payment Mode:</strong> ${escapeHtml(invoice.paymentMode.toUpperCase())}
    </p>
    <table>
      <thead>
        <tr><th>Particulars</th><th>Model</th><th class="right">Amount (INR)</th></tr>
      </thead>
      <tbody>
        <tr><td>${escapeHtml(invoice.itemName)}</td><td>${escapeHtml(invoice.revenueModel.replace(/_/g, ' '))}</td><td class="right">₹${invoice.subtotalInr.toLocaleString('en-IN')}</td></tr>
        ${invoice.discountInr > 0 ? `<tr><td>Coupon Discount</td><td>Promo</td><td class="right">-₹${invoice.discountInr.toLocaleString('en-IN')}</td></tr>` : ''}
        <tr><td>CGST @ 9%</td><td>Tax</td><td class="right">₹${invoice.cgstInr.toLocaleString('en-IN')}</td></tr>
        <tr><td>SGST @ 9%</td><td>Tax</td><td class="right">₹${invoice.sgstInr.toLocaleString('en-IN')}</td></tr>
        <tr class="total"><td colspan="2">Grand Total (incl. 18% GST)</td><td class="right">₹${invoice.grandTotalInr.toLocaleString('en-IN')}</td></tr>
      </tbody>
    </table>
    <p class="muted" style="margin-top:24px;">Computer-generated GST invoice for GoConnect Employer Billing.</p>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${invoice.invoiceNumber}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
