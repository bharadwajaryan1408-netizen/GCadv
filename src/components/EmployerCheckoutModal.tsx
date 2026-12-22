import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Info,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  createCheckoutOrder,
  downloadGstInvoiceHtml,
  settleCheckoutOrder,
} from '../lib/billingService';
import {
  computeGstBreakdown,
  GST_RATE_PERCENT,
  PAYMENT_GATEWAYS,
  PAYMENT_MODE_OPTIONS,
} from '../lib/paymentGateway';
import {
  CouponCode,
  GstInvoice,
  OrderRecord,
  PaymentGatewayProvider,
  PaymentMethod,
  RevenueModel,
} from '../types/hiring';

export interface CheckoutItem {
  revenueModel: RevenueModel;
  itemType: OrderRecord['itemType'];
  planId: string;
  planName: string;
  baseAmountInr: number;
  includeAssurance: boolean;
  assuranceFeeInr: number;
  creditsToGrant: number;
  jobPostsToGrant: number;
  cvUnlocksToGrant: number;
  validityDays: number;
  hiringBriefId?: string;
  milestoneKind?: 'advance' | 'balance';
}

interface EmployerCheckoutModalProps {
  employerId: string;
  employerName: string;
  item: CheckoutItem;
  coupons: CouponCode[];
  onClose: () => void;
  onCompleted: (result: {
    status: 'paid' | 'pending' | 'failed';
    invoice?: GstInvoice;
  }) => void;
  onGetHelp?: (errorMsg: string, source: string) => void;
}

export function EmployerCheckoutModal({
  employerId,
  employerName,
  item,
  coupons,
  onClose,
  onCompleted,
  onGetHelp,
}: EmployerCheckoutModalProps) {
  const [gatewayProvider, setGatewayProvider] =
    useState<PaymentGatewayProvider>('razorpay');
  const [paymentMode, setPaymentMode] = useState<PaymentMethod>('upi');
  const [upiSubMode, setUpiSubMode] = useState<'intent' | 'qr' | 'vpa'>('intent');
  const [upiId, setUpiId] = useState('');
  const [includeAssurance, setIncludeAssurance] = useState(item.includeAssurance);
  const [gstin, setGstin] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponCode | null>(null);
  const [couponMessage, setCouponMessage] = useState<string | null>(null);
  const [showRefundPolicy, setShowRefundPolicy] = useState(false);

  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);
  const [txStatus, setTxStatus] = useState<'idle' | 'processing' | 'paid' | 'pending' | 'failed'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [issuedInvoice, setIssuedInvoice] = useState<GstInvoice | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const assuranceFee =
    item.revenueModel === 'bundle' && includeAssurance ? item.assuranceFeeInr : 0;

  const discountInr = useMemo(() => {
    if (!appliedCoupon) return 0;
    const gross = item.baseAmountInr + assuranceFee;
    if (appliedCoupon.discountType === 'percent') {
      return Math.min(gross, Math.round((gross * appliedCoupon.discountValue) / 100));
    }
    return Math.min(gross, appliedCoupon.discountValue);
  }, [appliedCoupon, item.baseAmountInr, assuranceFee]);

  const gst = useMemo(
    () =>
      computeGstBreakdown({
        baseAmountInr: item.baseAmountInr,
        assuranceFeeInr: assuranceFee,
        discountInr,
      }),
    [item.baseAmountInr, assuranceFee, discountInr]
  );

  const handleApplyCoupon = () => {
    const code = couponInput.trim().toUpperCase();
    setCouponMessage(null);
    if (!code) {
      setAppliedCoupon(null);
      return;
    }
    const found = coupons.find((c) => c.code.toUpperCase() === code);
    if (!found) {
      setAppliedCoupon(null);
      setCouponMessage('Coupon code not found.');
      return;
    }
    if (!found.active) {
      setAppliedCoupon(null);
      setCouponMessage('This coupon is inactive.');
      return;
    }
    if (found.usedCount >= found.maxUses) {
      setAppliedCoupon(null);
      setCouponMessage('This coupon has reached its usage limit.');
      return;
    }
    const expMs = found.expiresAt?.toMillis?.() ?? 0;
    if (expMs > 0 && expMs < Date.now()) {
      setAppliedCoupon(null);
      setCouponMessage('This coupon has expired.');
      return;
    }
    if (
      found.applicablePlanId &&
      found.applicablePlanId !== 'all' &&
      found.applicablePlanId !== item.planId
    ) {
      setAppliedCoupon(null);
      setCouponMessage('This coupon is not valid for this plan.');
      return;
    }
    setAppliedCoupon(found);
    setCouponMessage(
      found.discountType === 'percent'
        ? `Applied ${found.code} (${found.discountValue}% off)`
        : `Applied ${found.code} (₹${found.discountValue} off)`
    );
  };

  const ensureOrderCreated = async (): Promise<OrderRecord> => {
    if (activeOrder) return activeOrder;
    const { order } = await createCheckoutOrder({
      employerId,
      employerName,
      revenueModel: item.revenueModel,
      itemType: item.itemType,
      planId: item.planId,
      planName: item.planName,
      gatewayProvider,
      paymentMode,
      upiSubMode: paymentMode === 'upi' ? upiSubMode : undefined,
      baseAmountInr: item.baseAmountInr,
      includeAssurance,
      assuranceFeeInr: item.assuranceFeeInr,
      discountInr,
      gstin,
      couponCode: appliedCoupon?.code || '',
      creditsToGrant: item.creditsToGrant,
      jobPostsToGrant: item.jobPostsToGrant,
      cvUnlocksToGrant: item.cvUnlocksToGrant,
      validityDays: item.validityDays,
      hiringBriefId: item.hiringBriefId,
      milestoneKind: item.milestoneKind,
    });
    setActiveOrder(order);
    return order;
  };

  const handleGeneratePaymentLink = async () => {
    setErrorMsg(null);
    setTxStatus('processing');
    try {
      const order = await ensureOrderCreated();
      const settled = await settleCheckoutOrder({
        order,
        outcome: 'pending',
        appliedCoupon,
      });
      setActiveOrder({ ...order, status: 'pending' });
      setTxStatus('pending');
      onCompleted({ status: 'pending' });
      void settled;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate payment link.');
      setTxStatus('failed');
    }
  };

  const handleSettle = async (outcome: 'paid' | 'pending' | 'failed') => {
    if (paymentMode === 'upi' && upiSubMode === 'vpa' && outcome === 'paid' && !upiId.includes('@')) {
      setErrorMsg('Please enter a valid UPI ID (e.g. name@okicici).');
      return;
    }
    setErrorMsg(null);
    setTxStatus('processing');
    try {
      const order = await ensureOrderCreated();
      const result = await settleCheckoutOrder({
        order,
        outcome,
        failureReason:
          outcome === 'failed'
            ? 'Payment declined by bank or UPI app timeout. You can safely retry.'
            : '',
        appliedCoupon,
      });
      setActiveOrder({
        ...order,
        status: outcome,
        retryCount: outcome === 'failed' ? order.retryCount + 1 : order.retryCount,
      });
      setTxStatus(outcome);
      if (result.invoice) {
        setIssuedInvoice(result.invoice);
      }
      onCompleted({ status: outcome, invoice: result.invoice });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Checkout error occurred.');
      setTxStatus('failed');
    }
  };

  const shareText = activeOrder
    ? `GoConnect Payment Link for ${item.planName} (₹${gst.grandTotalInr.toLocaleString('en-IN')} incl. 18% GST): ${activeOrder.paymentLinkUrl}`
    : '';

  const handleCopyLink = async () => {
    const order = await ensureOrderCreated();
    try {
      await navigator.clipboard.writeText(order.paymentLinkUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
      className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
    >
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl max-w-2xl w-full max-h-[94dvh] overflow-y-auto pb-[env(safe-area-inset-bottom)] shadow-xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between sticky top-0 bg-[var(--surface)] z-10">
          <div>
            <h2 id="checkout-modal-title" className="font-display text-base font-bold text-[var(--text)]">
              Employer Checkout
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {item.planName} · {PAYMENT_GATEWAYS[gatewayProvider].displayName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="p-2 rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] min-h-[44px] min-w-[44px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Paid Receipt State (Always Light Receipt Card) */}
          {txStatus === 'paid' && (
            <div className="always-light p-5 border border-[#D9E3F2] rounded-xl space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-[#15803D] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-base font-bold text-[#15803D]">
                    Payment Successful! Access Activated
                  </h3>
                  <p className="text-xs text-[#1E293B] mt-1">
                    Paid ₹{gst.grandTotalInr.toLocaleString('en-IN')} via{' '}
                    {paymentMode.replace('_', ' ').toUpperCase()}. Your plan or wallet credits are
                    ready to use right away.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {issuedInvoice && (
                  <button
                    type="button"
                    onClick={() => downloadGstInvoiceHtml(issuedInvoice)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-xl"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    Download GST Invoice ({issuedInvoice.invoiceNumber})
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[#1E293B] bg-[#F4F8FF] border border-[#D9E3F2] hover:bg-[#EAF2FF] rounded-xl"
                >
                  Done &amp; Continue
                </button>
              </div>
            </div>
          )}

          {/* Pending State */}
          {txStatus === 'pending' && (
            <div className="p-4 bg-[var(--amber-tint)] border border-[var(--amber)]/35 rounded-xl space-y-3">
              <div className="flex items-start gap-3">
                <Clock className="w-5 h-5 text-[var(--amber)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--text)]">
                    Payment Pending Confirmation
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Waiting for bank, UPI, or payment-link settlement for order{' '}
                    <span className="font-mono font-semibold text-[var(--text)]">{activeOrder?.orderCode}</span>.
                  </p>
                </div>
              </div>
              {activeOrder?.paymentLinkUrl && (
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] text-xs font-semibold text-[var(--on-green)] bg-[var(--green-fill)] hover:brightness-110 rounded-lg"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    Send on WhatsApp
                  </a>
                  <a
                    href={`sms:?body=${encodeURIComponent(shareText)}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 rounded-lg"
                  >
                    <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                    Send via SMS
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] text-xs font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5 text-[var(--green-text)]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedLink ? 'Copied Link' : 'Copy Link'}
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleSettle('paid')}
                  className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-xl"
                >
                  Confirm Payment Completed
                </button>
                <button
                  type="button"
                  onClick={() => setTxStatus('idle')}
                  className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-xl"
                >
                  Switch Payment Method
                </button>
              </div>
            </div>
          )}

          {/* Failed State */}
          {txStatus === 'failed' && (
            <div className="p-4 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-xl space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 text-[var(--danger)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--danger)]">Payment Failed</h3>
                  <p className="text-xs text-[var(--text)] mt-0.5">
                    {errorMsg ||
                      'Your bank or UPI app did not confirm the charge. No money was deducted.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleSettle('paid')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[#F8FAFC] bg-[#DC2626] hover:bg-[#B91C1C] rounded-xl"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  Retry Payment
                </button>
                {onGetHelp && (
                  <button
                    type="button"
                    onClick={() => {
                      const err =
                        errorMsg ||
                        `Checkout payment failed for ${item.planName} (₹${gst.grandTotalInr})`;
                      onClose();
                      onGetHelp(err, 'Checkout');
                    }}
                    className="text-xs font-bold underline text-[var(--text)] hover:text-[var(--blue-text)] cursor-pointer"
                  >
                    Get help
                  </button>
                )}
              </div>
            </div>
          )}

          {errorMsg && txStatus !== 'failed' && (
            <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-xs text-[var(--danger)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
              {onGetHelp && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGetHelp(errorMsg, 'Checkout');
                  }}
                  className="underline font-bold text-[var(--text)] hover:text-[var(--blue-text)] cursor-pointer"
                >
                  Get help
                </button>
              )}
            </div>
          )}

          {txStatus !== 'paid' && (
            <>
              {/* Order Summary Card */}
              <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-[var(--text-muted)]">Selected Item</p>
                    <p className="text-sm font-bold text-[var(--text)]">{item.planName}</p>
                  </div>
                  <span className="font-mono text-sm font-bold text-[var(--text)] tabular-nums">
                    ₹{item.baseAmountInr.toLocaleString('en-IN')}
                  </span>
                </div>

                {item.revenueModel === 'bundle' && item.assuranceFeeInr > 0 && (
                  <label className="flex items-start gap-2.5 p-3 bg-[var(--surface)] border border-[var(--border)] rounded-lg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeAssurance}
                      onChange={(e) => setIncludeAssurance(e.target.checked)}
                      className="mt-0.5 rounded border-[var(--border)] accent-[var(--blue-fill)]"
                    />
                    <div className="flex-1 text-xs">
                      <span className="font-bold text-[var(--text)] flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
                        Add GoConnect Assurance (30-Day Free Replacement) — +₹
                        {item.assuranceFeeInr.toLocaleString('en-IN')}
                      </span>
                      <span className="text-[var(--text-muted)] block mt-0.5">
                        Free replacement worker if a hired candidate leaves within 30 days.
                      </span>
                    </div>
                  </label>
                )}

                {/* Coupon + GSTIN */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                      Coupon Code
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder="e.g. WELCOME20"
                        className="flex-1 px-3 py-2 text-xs font-mono uppercase border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      />
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        className="px-3 py-2 min-h-[38px] text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] hover:brightness-95 border border-[var(--blue-text)]/30 rounded-lg"
                      >
                        Apply
                      </button>
                    </div>
                    {couponMessage && (
                      <p className="text-[11px] mt-1 text-[var(--text)] font-medium">{couponMessage}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                      Company GSTIN (Optional)
                    </label>
                    <input
                      type="text"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      placeholder="27AABCG1234R1Z5"
                      maxLength={15}
                      className="w-full px-3 py-2 text-xs font-mono uppercase border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>
                </div>

                {/* GST Breakdown */}
                <div className="border-t border-[var(--border)] pt-3 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">
                      ₹{(gst.baseAmountInr + gst.assuranceFeeInr).toLocaleString('en-IN')}
                    </span>
                  </div>
                  {gst.discountInr > 0 && (
                    <div className="flex justify-between text-[var(--green-text)] font-semibold">
                      <span>Coupon Discount</span>
                      <span className="font-mono tabular-nums">
                        -₹{gst.discountInr.toLocaleString('en-IN')}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>CGST (9%) + SGST (9%) — {GST_RATE_PERCENT}% GST</span>
                    <span className="font-mono tabular-nums">
                      ₹{gst.gstTotalInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-[var(--text)] pt-1.5 border-t border-[var(--border)]">
                    <span>Total Payable (incl. GST)</span>
                    <span className="font-mono tabular-nums">
                      ₹{gst.grandTotalInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Payment Gateway & Modes */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[var(--text)]">
                    Choose Payment Method
                  </label>
                  <select
                    aria-label="Payment gateway adapter"
                    value={gatewayProvider}
                    onChange={(e) => {
                      setGatewayProvider(e.target.value as PaymentGatewayProvider);
                      setActiveOrder(null);
                    }}
                    className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  >
                    {Object.values(PAYMENT_GATEWAYS).map((gw) => (
                      <option key={gw.provider} value={gw.provider}>
                        {gw.displayName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PAYMENT_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPaymentMode(opt.id)}
                      className={`p-2.5 min-h-[56px] text-left border rounded-xl transition-colors ${
                        paymentMode === opt.id
                          ? 'border-[var(--blue-text)] bg-[var(--blue-tint)] text-[var(--text)]'
                          : 'border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-2)] text-[var(--text)]'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">{opt.label}</div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-tight">
                        {opt.hint}
                      </div>
                    </button>
                  ))}
                </div>

                {/* UPI Sub-options */}
                {paymentMode === 'upi' && (
                  <div className="p-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl space-y-2.5">
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: 'intent', label: 'UPI App (Intent)' },
                          { id: 'qr', label: 'UPI QR Code' },
                          { id: 'vpa', label: 'Enter UPI ID' },
                        ] as const
                      ).map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setUpiSubMode(sub.id)}
                          className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border ${
                            upiSubMode === sub.id
                              ? 'bg-[var(--bg)] border-[var(--blue-text)] text-[var(--blue-text)]'
                              : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-muted)]'
                          }`}
                        >
                          {sub.label}
                        </button>
                      ))}
                    </div>
                    {upiSubMode === 'vpa' && (
                      <input
                        type="text"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="company@okaxis or 98XXXXXXXX@ybl"
                        className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      />
                    )}
                    {upiSubMode === 'qr' && (
                      <div className="p-3 bg-[var(--bg)] border border-dashed border-[var(--border)] rounded-lg text-center text-xs text-[var(--text-muted)]">
                        Dynamic UPI QR ready for ₹{gst.grandTotalInr.toLocaleString('en-IN')} · Pay
                        from GPay, PhonePe, Paytm, or BHIM
                      </div>
                    )}
                  </div>
                )}

                {/* Virtual Bank Account Transfer */}
                {paymentMode === 'bank_transfer' && (
                  <div className="p-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl text-xs text-[var(--text-muted)] space-y-1">
                    <div className="font-bold text-[var(--text)]">NEFT / RTGS / IMPS Virtual Account</div>
                    <div>
                      Account No:{' '}
                      <span className="font-mono font-semibold text-[var(--text)]">
                        GCPL{employerId.slice(0, 8).toUpperCase()}
                      </span>
                    </div>
                    <div>
                      IFSC: <span className="font-mono font-semibold text-[var(--text)]">HDFC0009012</span> · Beneficiary:{' '}
                      <strong className="text-[var(--text)]">GoConnect Workforce Escrow</strong>
                    </div>
                  </div>
                )}
              </div>

              {/* Refund Policy Link & Action Buttons */}
              <div className="space-y-3 pt-2 border-t border-[var(--border)]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowRefundPolicy((p) => !p)}
                    className="inline-flex items-center gap-1 text-[var(--blue-text)] hover:underline font-medium"
                  >
                    <Info className="w-3.5 h-3.5" aria-hidden="true" />
                    Refund &amp; 48-Hour Credit Policy
                  </button>
                  <span className="text-[var(--text-muted)]">GST tax invoice issued immediately</span>
                </div>

                {showRefundPolicy && (
                  <div className="p-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text-muted)] space-y-1">
                    <p>
                      <strong className="text-[var(--text)]">1. Pay-per-CV 48h Guarantee:</strong> Automatic credit refund if an
                      unlocked candidate number is invalid or unreachable within 48 hours.
                    </p>
                    <p>
                      <strong className="text-[var(--text)]">2. GoConnect Assurance:</strong> Free worker replacement if a hired
                      employee leaves within 30 days.
                    </p>
                    <p>
                      <strong className="text-[var(--text)]">3. Plan Refunds:</strong> Unused bundle plans may be refunded within
                      7 days via Admin Finance review.
                    </p>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5">
                  {paymentMode === 'payment_link' ? (
                    <button
                      type="button"
                      disabled={txStatus === 'processing'}
                      onClick={handleGeneratePaymentLink}
                      className="flex-1 px-5 py-3 min-h-[48px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-xl"
                    >
                      {txStatus === 'processing'
                        ? 'Creating Payment Link...'
                        : `Create Shareable Link (₹${gst.grandTotalInr.toLocaleString('en-IN')})`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={txStatus === 'processing'}
                      onClick={() => handleSettle('paid')}
                      className="flex-1 px-5 py-3 min-h-[48px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-xl"
                    >
                      {txStatus === 'processing'
                        ? 'Processing...'
                        : `Pay ₹${gst.grandTotalInr.toLocaleString('en-IN')} Now`}
                    </button>
                  )}
                </div>

                {/* Non-blocking test state controls for end-to-end verification */}
                <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>Test checkout state:</span>
                  <button
                    type="button"
                    disabled={txStatus === 'processing'}
                    onClick={() => handleSettle('pending')}
                    className="px-2.5 py-1 border border-[var(--border)] rounded hover:bg-[var(--surface-2)] text-[var(--text)]"
                  >
                    Simulate Pending
                  </button>
                  <button
                    type="button"
                    disabled={txStatus === 'processing'}
                    onClick={() => handleSettle('failed')}
                    className="px-2.5 py-1 border border-[var(--danger)]/40 rounded hover:bg-[var(--danger-tint)] text-[var(--danger)]"
                  >
                    Simulate Failed
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
