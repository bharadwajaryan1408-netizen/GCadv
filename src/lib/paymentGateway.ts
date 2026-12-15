import {
  CollarType,
  HiringPipelineStage,
  PaymentGatewayProvider,
  PaymentMethod,
} from '../types/hiring';

export const DAILY_UNLOCK_LIMIT = 25;
export const GST_RATE_PERCENT = 18;

export interface GatewayOrderDraft {
  provider: PaymentGatewayProvider;
  gatewayOrderId: string;
  paymentLinkUrl: string;
  checkoutReference: string;
}

export interface PaymentGatewayAdapter {
  provider: PaymentGatewayProvider;
  displayName: string;
  supportedModes: PaymentMethod[];
  createOrderPayload: (input: {
    orderCode: string;
    amountInr: number;
    employerId: string;
    planName: string;
  }) => GatewayOrderDraft;
  verifyPaymentSignature: (params: {
    gatewayOrderId: string;
    gatewayPaymentId: string;
    signature: string;
  }) => boolean;
  createRefundReference: (gatewayPaymentId: string) => string;
}

function makeAdapter(
  provider: PaymentGatewayProvider,
  displayName: string,
  prefix: string
): PaymentGatewayAdapter {
  return {
    provider,
    displayName,
    supportedModes: [
      'upi',
      'card',
      'netbanking',
      'wallet',
      'emi',
      'pay_later',
      'bank_transfer',
      'payment_link',
    ],
    createOrderPayload: ({ orderCode, employerId }) => {
      const suffix = `${Date.now().toString(36).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`;
      const gatewayOrderId = `${prefix}_ord_${suffix}`;
      const baseOrigin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : 'https://goconnect.work';
      const paymentLinkUrl = `${baseOrigin}/?pay=${encodeURIComponent(orderCode)}&gw=${provider}&emp=${encodeURIComponent(employerId.slice(0, 8))}`;
      return {
        provider,
        gatewayOrderId,
        paymentLinkUrl,
        checkoutReference: `${prefix.toUpperCase()}-${orderCode}`,
      };
    },
    verifyPaymentSignature: ({ gatewayOrderId, gatewayPaymentId, signature }) => {
      return Boolean(gatewayOrderId && gatewayPaymentId && signature.startsWith('sig_'));
    },
    createRefundReference: (gatewayPaymentId) =>
      `${prefix}_rfnd_${gatewayPaymentId.slice(-6)}_${Date.now().toString(36).toUpperCase()}`,
  };
}

export const PAYMENT_GATEWAYS: Record<PaymentGatewayProvider, PaymentGatewayAdapter> = {
  razorpay: makeAdapter('razorpay', 'Razorpay', 'rzp'),
  cashfree: makeAdapter('cashfree', 'Cashfree Payments', 'cf'),
  payu: makeAdapter('payu', 'PayU India', 'payu'),
};

export function getPaymentGateway(
  provider: PaymentGatewayProvider = 'razorpay'
): PaymentGatewayAdapter {
  return PAYMENT_GATEWAYS[provider] ?? PAYMENT_GATEWAYS.razorpay;
}

export interface BundleTierSpec {
  id: string;
  code: string;
  name: string;
  nameHi: string;
  tagline: string;
  taglineHi: string;
  priceInr: number;
  assuranceAddonInr: number;
  jobPosts: number;
  cvUnlocks: number;
  validityDays: number;
  featuredBoosts: number;
  popular?: boolean;
}

export const BUNDLE_TIERS: BundleTierSpec[] = [
  {
    id: 'bundle_starter',
    code: 'BUNDLE_STARTER',
    name: 'Starter',
    nameHi: 'स्टार्टर पैक',
    tagline: 'Best for 1–2 urgent local shift hires',
    taglineHi: '1–2 जरूरी लोकल शिफ्ट भर्ती के लिए',
    priceInr: 1499,
    assuranceAddonInr: 499,
    jobPosts: 2,
    cvUnlocks: 15,
    validityDays: 30,
    featuredBoosts: 1,
  },
  {
    id: 'bundle_growth',
    code: 'BUNDLE_GROWTH',
    name: 'Growth',
    nameHi: 'ग्रोथ पैक',
    tagline: 'For growing factories, warehouses & sites',
    taglineHi: 'बढ़ती फैक्ट्री, गोदाम और साइट के लिए',
    priceInr: 3999,
    assuranceAddonInr: 999,
    jobPosts: 6,
    cvUnlocks: 60,
    validityDays: 60,
    featuredBoosts: 3,
    popular: true,
  },
  {
    id: 'bundle_pro',
    code: 'BUNDLE_PRO',
    name: 'Pro',
    nameHi: 'प्रो पैक',
    tagline: 'High-volume multi-city blue & grey collar hiring',
    taglineHi: 'बड़े पैमाने पर मल्टी-सिटी भर्ती के लिए',
    priceInr: 8999,
    assuranceAddonInr: 1999,
    jobPosts: 20,
    cvUnlocks: 200,
    validityDays: 90,
    featuredBoosts: 8,
  },
];

export interface CreditPackSpec {
  id: string;
  code: string;
  label: string;
  amountInr: number;
  bonusCreditsInr: number;
  validityDays: number;
}

export const CREDIT_PACKS: CreditPackSpec[] = [
  {
    id: 'pack_500',
    code: 'PACK_500',
    label: '₹500 Starter Wallet',
    amountInr: 500,
    bonusCreditsInr: 0,
    validityDays: 180,
  },
  {
    id: 'pack_1000',
    code: 'PACK_1000',
    label: '₹1,000 Value Wallet',
    amountInr: 1000,
    bonusCreditsInr: 100,
    validityDays: 180,
  },
  {
    id: 'pack_5000',
    code: 'PACK_5000',
    label: '₹5,000 Bulk Wallet',
    amountInr: 5000,
    bonusCreditsInr: 750,
    validityDays: 365,
  },
];

export function computeCvUnlockPrice(params: {
  collarType: CollarType;
  primaryTrade: string;
  verified: boolean;
}): number {
  const trade = params.primaryTrade.toLowerCase();
  const isSpecialist =
    params.collarType === 'grey' ||
    trade.includes('cnc') ||
    trade.includes('plc') ||
    trade.includes('electrician') ||
    trade.includes('welder') ||
    trade.includes('supervisor') ||
    trade.includes('technician') ||
    trade.includes('mechanic') ||
    trade.includes('inspector');

  if (isSpecialist) {
    return params.verified ? 69 : 49;
  }
  return params.verified ? 49 : 29;
}

export interface GstPriceBreakdown {
  baseAmountInr: number;
  assuranceFeeInr: number;
  discountInr: number;
  taxableSubtotalInr: number;
  cgstInr: number;
  sgstInr: number;
  gstTotalInr: number;
  grandTotalInr: number;
}

export function computeGstBreakdown(params: {
  baseAmountInr: number;
  assuranceFeeInr?: number;
  discountInr?: number;
}): GstPriceBreakdown {
  const base = Math.max(0, Math.round(params.baseAmountInr));
  const assurance = Math.max(0, Math.round(params.assuranceFeeInr ?? 0));
  const rawDiscount = Math.max(0, Math.round(params.discountInr ?? 0));
  const preDiscount = base + assurance;
  const discountInr = Math.min(preDiscount, rawDiscount);
  const taxableSubtotalInr = Math.max(0, preDiscount - discountInr);
  const cgstInr = Math.round(taxableSubtotalInr * 0.09);
  const sgstInr = Math.round(taxableSubtotalInr * 0.09);
  const gstTotalInr = cgstInr + sgstInr;
  const grandTotalInr = taxableSubtotalInr + gstTotalInr;

  return {
    baseAmountInr: base,
    assuranceFeeInr: assurance,
    discountInr,
    taxableSubtotalInr,
    cgstInr,
    sgstInr,
    gstTotalInr,
    grandTotalInr,
  };
}

export const HIRING_PIPELINE_STAGES: {
  key: HiringPipelineStage;
  en: string;
  hi: string;
}[] = [
  { key: 'brief', en: 'Brief', hi: 'विवरण' },
  { key: 'sourcing', en: 'Sourcing', hi: 'खोज' },
  { key: 'shortlisted', en: 'Shortlisted', hi: 'शॉर्टलिस्ट' },
  { key: 'interviews', en: 'Interviews', hi: 'इंटरव्यू' },
  { key: 'offer', en: 'Offer', hi: 'ऑफर' },
  { key: 'joined', en: 'Joined', hi: 'जॉइनिंग' },
  { key: 'replacement_window', en: 'Replacement Window', hi: 'रिप्लेसमेंट सुरक्षा' },
];

export const PAYMENT_MODE_OPTIONS: {
  id: PaymentMethod;
  label: string;
  labelHi: string;
  hint: string;
}[] = [
  { id: 'upi', label: 'UPI (Intent / QR / ID)', labelHi: 'UPI (ऐप / QR / ID)', hint: 'GPay, PhonePe, Paytm, BHIM' },
  { id: 'card', label: 'Debit / Credit Card', labelHi: 'डेबिट / क्रेडिट कार्ड', hint: 'Visa, Mastercard, RuPay' },
  { id: 'netbanking', label: 'Net Banking', labelHi: 'नेट बैंकिंग', hint: 'SBI, HDFC, ICICI, Axis & more' },
  { id: 'wallet', label: 'Wallets', labelHi: 'वॉलेट', hint: 'Paytm, Amazon Pay, Mobikwik' },
  { id: 'emi', label: 'EMI', labelHi: 'EMI किस्तें', hint: '3–12 month card EMI' },
  { id: 'pay_later', label: 'Pay Later', labelHi: 'पे लेटर', hint: 'Simpl, LazyPay, ICICI PayLater' },
  { id: 'bank_transfer', label: 'Bank Transfer (Virtual A/C)', labelHi: 'बैंक ट्रांसफर (NEFT/IMPS)', hint: 'Dedicated NEFT / RTGS / IMPS' },
  { id: 'payment_link', label: 'Payment Link (WhatsApp / SMS)', labelHi: 'पेमेंट लिंक (WhatsApp / SMS)', hint: 'Send link to finance or owner' },
];

export const PLANS_COPY = {
  en: {
    heading: 'Employer Hiring Plans & Credits',
    sub: 'Choose Bundles for regular hiring, Pay per CV to unlock contacts directly, or Full Hiring Support where our team hires for you.',
    tabBundles: 'Bundles',
    tabPayPerCv: 'Pay per CV',
    tabHiringSupport: 'Full Hiring Support',
    assuranceToggle: 'Add GoConnect Assurance (30-day free replacement)',
    howAssuranceWorks: 'How Assurance works',
    assuranceTitle: 'GoConnect 30-Day Free Replacement Assurance',
    assurancePoints: [
      'If a hired worker leaves, stops coming, or does not match trade skills within 30 days of joining, raise a claim from your dashboard.',
      'We source and send a verified replacement worker at ₹0 extra hiring fee.',
      'Dedicated verification check on replacement candidate ID and trade skills before joining.',
    ],
    chooseBundle: 'Choose Plan & Pay',
    postsLabel: 'Job Posts',
    unlocksLabel: 'CV Unlocks',
    validityLabel: 'Validity',
    days: 'days',
    plusGst: '+ 18% GST at checkout',
    walletHeading: 'CV Unlock Wallet Packs',
    walletSub: 'Add credits once, unlock worker phone numbers and full CVs anytime. Same CV re-open is always ₹0.',
    buyPack: 'Add Credits',
    autoTopUpLabel: 'Auto top-up ₹500 when wallet drops below ₹50',
    rateCardHeading: 'Pay-per-CV Unlock Rates',
    guaranteeBanner: '48-Hour Auto-Refund Guarantee: If a worker number is invalid or unreachable within 48 hours of unlock, tap "Report Unreachable" to get 100% credit refunded.',
    briefHeading: 'Submit Your Hiring Brief',
    briefSub: 'Tell us what workers you need. Our team sends a clear quote, assigns an Account Manager, and manages everything from sourcing to 30-day replacement.',
    submitBrief: 'Submit Hiring Brief',
    trackersHeading: 'Active Hiring Support Projects',
    payAdvance: 'Pay Advance Milestone',
    payBalance: 'Pay Final Balance',
    assignedAm: 'Assigned Account Manager',
  },
  hi: {
    heading: 'नियोक्ता प्लान और क्रेडिट्स',
    sub: 'नियमित भर्ती के लिए बंडल चुनें, सीधे नंबर देखने के लिए Pay per CV चुनें, या पूरी भर्ती सेवा के लिए Full Hiring Support चुनें।',
    tabBundles: 'बंडल प्लान',
    tabPayPerCv: 'Pay per CV (प्रति CV)',
    tabHiringSupport: 'फुल हायरिंग सपोर्ट',
    assuranceToggle: 'GoConnect Assurance जोड़ें (30-दिन मुफ्त रिप्लेसमेंट)',
    howAssuranceWorks: 'Assurance कैसे काम करता है',
    assuranceTitle: 'GoConnect 30-दिन मुफ्त रिप्लेसमेंट सुरक्षा',
    assurancePoints: [
      'यदि काम पर रखा गया वर्कर 30 दिनों के अंदर काम छोड़ देता है या काम नहीं संभाल पाता, तो डैशबोर्ड से क्लेम दर्ज करें।',
      'हम ₹0 अतिरिक्त शुल्क पर नया वेरीफाइड वर्कर भेजेंगे।',
      'नए वर्कर के आईडी और ट्रेड कौशल की पूरी जांच की जाती है।',
    ],
    chooseBundle: 'प्लान चुनें और भुगतान करें',
    postsLabel: 'जॉब पोस्ट',
    unlocksLabel: 'CV अनलॉक',
    validityLabel: 'वैधता',
    days: 'दिन',
    plusGst: '+ चेकआउट पर 18% GST',
    walletHeading: 'CV अनलॉक वॉलेट पैक',
    walletSub: 'एक बार क्रेडिट जोड़ें, जब चाहें वर्कर का फोन नंबर और पूरा CV देखें। एक ही CV दोबारा खोलना हमेशा ₹0 है।',
    buyPack: 'क्रेडिट जोड़ें',
    autoTopUpLabel: 'बैलेंस ₹50 से कम होने पर ऑटो ₹500 टॉप-अप चालू करें',
    rateCardHeading: 'प्रति CV अनलॉक दरें',
    guaranteeBanner: '48-घंटे ऑटो-रिफंड गारंटी: अनलॉक के 48 घंटे के भीतर वर्कर का नंबर गलत या बंद मिलने पर "Report Unreachable" दबाएं और 100% क्रेडिट वापस पाएं।',
    briefHeading: 'अपनी भर्ती की जरूरत भेजें',
    briefSub: 'बताएं कि आपको कितने और किस ट्रेड के वर्कर चाहिए। हमारी टीम कोटेशन भेजेगी, अकाउंट मैनेजर देगी और जॉइनिंग तक पूरा काम संभालेगी।',
    submitBrief: 'हायरिंग ब्रीफ भेजें',
    trackersHeading: 'आपके चल रहे हायरिंग प्रोजेक्ट्स',
    payAdvance: 'एडवांस किस्त भरें',
    payBalance: 'बकाया राशि भरें',
    assignedAm: 'असाइन अकाउंट मैनेजर',
  },
} as const;
