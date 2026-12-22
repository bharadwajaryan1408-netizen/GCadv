import { Timestamp } from 'firebase/firestore';

export type UserRole = 'candidate' | 'employer';
export type ActiveWorkspaceRole = 'candidate' | 'employer' | 'admin';
export type CollarType = 'blue' | 'grey';
export type WagePeriod = 'hourly' | 'monthly';
export type ShiftType = 'day' | 'night' | 'rotational';
export type ShiftPreference = ShiftType | 'flexible';
export type AvailabilityWindow = 'immediate' | '15_days' | '30_days';
export type VerificationBadgeState = 'unverified' | 'pending' | 'verified';
export type ApplicationStatus =
  | 'applied'
  | 'shortlisted'
  | 'interview'
  | 'hired'
  | 'rejected'
  | 'replacement_requested'
  | 'replaced';
export type VerificationType =
  | 'id_kyc'
  | 'trade_certificate'
  | 'background_check'
  | 'company_gst';
export type VerificationDecision = 'pending' | 'approved' | 'rejected';
export type ReplacementReason =
  | 'no_show'
  | 'early_attrition'
  | 'skill_mismatch'
  | 'safety_compliance';
export type ReplacementStatus =
  | 'open'
  | 'reviewing'
  | 'matched'
  | 'fulfilled'
  | 'declined';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface UserAccount {
  uid: string;
  displayName: string;
  role: UserRole;
  themePref?: ThemePreference;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UserPrivateInfo {
  uid: string;
  fullName?: string;
  email: string;
  phone: string;
  whatsapp?: string;
  streetAddress: string;
  resumePdfUrl?: string;
  resumePdfName?: string;
  updatedAt: Timestamp;
}

export interface DigitalResume {
  candidateId: string;
  resumeCode: string;
  maskedName?: string;
  /** @deprecated Legacy field; keep private PII in users/{uid}/private/info. Use maskedName on public previews. */
  fullName?: string;
  headline: string;
  collarType: CollarType;
  primaryTrade: string;
  experienceYears: number;
  area?: string;
  city: string;
  state: string;
  expectedWage: number;
  wagePeriod: WagePeriod;
  shiftPreference: ShiftPreference;
  availability: AvailabilityWindow;
  educationLevel: string;
  skills: string[];
  certifications: string[];
  languages: string[];
  workHistorySummary: string;
  voiceIntroSummary?: string;
  verifiedBadge: VerificationBadgeState;
  verificationNote?: string;
  ratingAvg: number;
  reviewCount: number;
  suspended?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface EmployerProfile {
  employerId: string;
  companyName: string;
  industry: string;
  city: string;
  state: string;
  companySize: '1-20' | '21-100' | '101-500' | '500+';
  about: string;
  verifiedEmployer: boolean;
  replacementGuaranteeEnrolled: boolean;
  ratingAvg: number;
  reviewCount: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface JobPost {
  id: string;
  employerId: string;
  companyName: string;
  employerVerified: boolean;
  title: string;
  collarType: CollarType;
  tradeCategory: string;
  city: string;
  state: string;
  wageAmount: number;
  wagePeriod: WagePeriod;
  shiftType: ShiftType;
  openingsCount: number;
  experienceRequired: number;
  requiredSkills: string[];
  benefits: string[];
  description: string;
  replacementCovered: boolean;
  status: 'draft' | 'open' | 'paused' | 'closed';
  applicantCount: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface MatchHistoryItem {
  score: number | null;
  reason: 'applied' | 'job_updated' | 'worker_updated' | 'weights_updated';
  atIso: string;
}

export interface JobApplication {
  id: string;
  jobId: string;
  jobTitle: string;
  employerId: string;
  companyName: string;
  candidateId: string;
  /** Masked display name for pre-unlock privacy (e.g. Ra••• K••••). */
  candidateName: string;
  maskedName?: string;
  candidateTrade: string;
  candidateVerified: boolean;
  coverNote: string;
  screeningAnswers?: string[];
  status: ApplicationStatus;
  withdrawn?: boolean;
  matchScore?: number | null;
  matchUpdatedAt?: Timestamp;
  matchHistory?: MatchHistoryItem[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface MessageThread {
  id: string;
  employerId: string;
  candidateId: string;
  employerName: string;
  candidateName: string;
  jobId: string;
  jobTitle: string;
  lastMessage: string;
  lastSenderId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: ActiveWorkspaceRole;
  text: string;
  createdAt: Timestamp;
}

export interface TrustReview {
  id: string;
  applicationId: string;
  reviewerId: string;
  reviewerName: string;
  reviewerRole: UserRole;
  targetId: string;
  targetRole: UserRole;
  targetName: string;
  rating: number;
  punctualityRating: number;
  skillOrWorkplaceRating: number;
  comment: string;
  verifiedHire: boolean;
  createdAt: Timestamp;
}

export interface VerificationRequest {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  verificationType: VerificationType;
  documentReference: string;
  issuingAuthority: string;
  notes: string;
  status: VerificationDecision;
  adminRemark?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ReplacementClaim {
  id: string;
  applicationId: string;
  jobId: string;
  jobTitle: string;
  employerId: string;
  companyName: string;
  originalCandidateId: string;
  originalCandidateName: string;
  reason: ReplacementReason;
  details: string;
  replacementFee: number;
  status: ReplacementStatus;
  replacementCandidateName?: string;
  adminNotes?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type AdminRole = 'super_admin' | 'support_agent' | 'finance';

export interface AdminRecord {
  uid: string;
  email: string;
  adminRole?: AdminRole;
  createdAt?: Timestamp;
}

export type TicketCategory =
  | 'account_kyc'
  | 'job_post'
  | 'replacement'
  | 'billing'
  | 'technical'
  | 'safety';

export type TicketPriority = 'urgent' | 'high' | 'medium' | 'low';

export type TicketStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_on_user'
  | 'resolved';

export interface SupportTicket {
  id: string;
  ticketCode: string;
  subject: string;
  description: string;
  userId: string;
  raisedByName: string;
  raisedByEmail: string;
  userType: UserRole;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  assigneeUid: string;
  assigneeName: string;
  slaHours: number;
  slaDueAt: Timestamp;
  escalated: boolean;
  mergedIntoTicketId: string;
  firstRespondedAt?: Timestamp;
  resolvedAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface TicketMessage {
  id: string;
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: ActiveWorkspaceRole;
  isInternal: boolean;
  body: string;
  createdAt: Timestamp;
}

export type PaymentGatewayProvider = 'razorpay' | 'cashfree' | 'payu';

export type PaymentMethod =
  | 'upi'
  | 'card'
  | 'netbanking'
  | 'bank_transfer'
  | 'wallet'
  | 'emi'
  | 'pay_later'
  | 'payment_link';

export type PaymentStatus =
  | 'paid'
  | 'pending'
  | 'failed'
  | 'refunded'
  | 'partially_refunded';

export type SubscriptionBillingCycle =
  | 'monthly'
  | 'quarterly'
  | 'annual'
  | 'one_time';

export type SubscriptionState = 'active' | 'past_due' | 'cancelled' | 'none';
export type RevenueModel = 'bundle' | 'pay_per_cv' | 'hiring_support';

export interface SubscriptionPlan {
  id: string;
  name: string;
  code: string;
  targetAudience: string;
  billingCycle: SubscriptionBillingCycle;
  priceInr: number;
  jobPostLimit: number;
  featuredBoosts: number;
  replacementDays: number;
  active: boolean;
  subscriberCount: number;
  revenueModel?: RevenueModel;
  cvUnlocksLimit?: number;
  validityDays?: number;
  assuranceAddonInr?: number;
  customForEmployerId?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface CouponCode {
  id: string;
  code: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  applicablePlanId: string;
  maxUses: number;
  usedCount: number;
  expiresAt: Timestamp;
  active: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PaymentRecord {
  id: string;
  invoiceNumber: string;
  transactionRef: string;
  employerId: string;
  employerName: string;
  planId: string;
  planName: string;
  recordType: 'subscription' | 'one_time';
  subscriptionStatus: SubscriptionState;
  amountInr: number;
  refundedAmountInr: number;
  method: PaymentMethod;
  status: PaymentStatus;
  couponCode: string;
  refundReason: string;
  retryCount: number;
  billingPeriodLabel: string;
  revenueModel?: RevenueModel;
  orderId?: string;
  gatewayProvider?: PaymentGatewayProvider;
  gstAmountInr?: number;
  gstin?: string;
  paymentLinkUrl?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface OrderRecord {
  id: string;
  orderCode: string;
  employerId: string;
  employerName: string;
  revenueModel: RevenueModel;
  itemType: 'bundle' | 'credit_pack' | 'hiring_milestone' | 'custom_plan';
  planId: string;
  planName: string;
  gatewayProvider: PaymentGatewayProvider;
  gatewayOrderId: string;
  paymentMode: PaymentMethod;
  upiSubMode?: 'intent' | 'qr' | 'vpa';
  baseAmountInr: number;
  discountInr: number;
  gstAmountInr: number;
  totalAmountInr: number;
  gstin: string;
  couponCode: string;
  includeAssurance: boolean;
  assuranceFeeInr: number;
  creditsToGrant: number;
  jobPostsToGrant: number;
  cvUnlocksToGrant: number;
  validityDays: number;
  hiringBriefId?: string;
  milestoneKind?: 'advance' | 'balance';
  paymentLinkUrl: string;
  status: 'created' | 'pending' | 'paid' | 'failed';
  failureReason: string;
  retryCount: number;
  createdByRole: 'employer' | 'admin';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface EmployerEntitlement {
  employerId: string;
  activePlanId: string;
  activePlanCode: string;
  activePlanName: string;
  revenueModel: RevenueModel;
  status: 'none' | 'active' | 'expired';
  jobPostsTotal: number;
  jobPostsRemaining: number;
  cvUnlocksTotal: number;
  cvUnlocksRemaining: number;
  creditsBalance: number;
  assuranceActive: boolean;
  autoTopUpEnabled: boolean;
  autoTopUpPackAmountInr: number;
  dailyUnlockDate: string;
  unlocksTodayCount: number;
  expiresAt: Timestamp;
  lowCreditNotifiedAt?: Timestamp;
  expiryNotifiedAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type CreditLedgerEntryType =
  | 'top_up'
  | 'unlock_debit'
  | 'auto_refund'
  | 'admin_credit'
  | 'admin_debit'
  | 'auto_top_up';

export interface CreditLedgerEntry {
  id: string;
  employerId: string;
  entryType: CreditLedgerEntryType;
  amountInr: number;
  creditsDelta: number;
  balanceAfterInr: number;
  reason: string;
  referenceId: string;
  actorUid: string;
  actorRole: 'employer' | 'admin' | 'system';
  createdAt: Timestamp;
}

export interface CandidateUnlock {
  id: string;
  employerId: string;
  candidateId: string;
  candidateTrade: string;
  candidateVerified: boolean;
  resumeCode: string;
  costCredits: number;
  usedBundleUnlock: boolean;
  refundEligibleUntil: Timestamp;
  refundStatus: 'none' | 'requested' | 'refunded';
  paymentModel: 'bundle' | 'pay_per_cv';
  unlockedAt: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface GstInvoice {
  id: string;
  invoiceNumber: string;
  orderId: string;
  paymentId: string;
  employerId: string;
  employerName: string;
  gstin: string;
  itemName: string;
  revenueModel: RevenueModel;
  subtotalInr: number;
  discountInr: number;
  cgstInr: number;
  sgstInr: number;
  gstTotalInr: number;
  grandTotalInr: number;
  paymentMode: PaymentMethod;
  status: 'issued' | 'refunded' | 'partially_refunded';
  issuedAt: Timestamp;
  createdAt: Timestamp;
}

export interface RefundRequest {
  id: string;
  employerId: string;
  employerName: string;
  refundType: 'gateway_payment' | 'cv_unreachable_48h';
  paymentId: string;
  unlockId: string;
  candidateId: string;
  amountInr: number;
  creditsInr: number;
  reason: string;
  status: 'requested' | 'processed' | 'rejected';
  gatewayRefundId: string;
  processedByUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface WebhookEventRecord {
  id: string;
  provider: PaymentGatewayProvider;
  eventId: string;
  eventType: string;
  orderId: string;
  paymentId: string;
  signatureVerified: boolean;
  idempotencyKey: string;
  status: 'processed' | 'duplicate_ignored' | 'failed';
  payloadSummary: string;
  processedAt: Timestamp;
  createdAt: Timestamp;
}

export type HiringPipelineStage =
  | 'brief'
  | 'sourcing'
  | 'shortlisted'
  | 'interviews'
  | 'offer'
  | 'joined'
  | 'replacement_window';

export interface HiringBrief {
  id: string;
  employerId: string;
  companyName: string;
  roleTitle: string;
  tradeCategory: string;
  city: string;
  workersCount: number;
  salaryPerMonthInr: number;
  startDate: string;
  notes: string;
  stage: HiringPipelineStage;
  quoteTotalInr: number;
  advancePercent: number;
  advancePaidInr: number;
  balancePaidInr: number;
  accountManagerName: string;
  accountManagerPhone: string;
  adminNotes: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AppNotification {
  id: string;
  recipientId: string;
  recipientRole: UserRole;
  campaignId: string;
  campaignName: string;
  channel: CampaignChannel;
  subject: string;
  body: string;
  read: boolean;
  clicked: boolean;
  ctaLabel: string;
  ctaTab: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AudienceSegmentFilters {
  userRole: 'all' | UserRole;
  collarType: 'all' | CollarType;
  city: string;
  primaryTrade: string;
  verifiedOnly: boolean;
}

export interface AudienceSegment {
  id: string;
  name: string;
  description: string;
  userRole: 'all' | UserRole;
  collarType: 'all' | CollarType;
  city: string;
  primaryTrade: string;
  verifiedOnly: boolean;
  estimatedCount: number;
  createdByUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type CampaignChannel = 'in_app' | 'email' | 'sms' | 'whatsapp';
export type CampaignStatus = 'draft' | 'scheduled' | 'sent' | 'completed';

export interface CampaignRecord {
  id: string;
  name: string;
  segmentId: string;
  segmentName: string;
  userRole: 'all' | UserRole;
  collarType: 'all' | CollarType;
  city: string;
  primaryTrade: string;
  verifiedOnly: boolean;
  audienceCount: number;
  channel: CampaignChannel;
  templateKey: string;
  subject: string;
  messageBody: string;
  variablesUsed: string[];
  testRecipient: string;
  scheduleMode: 'immediate' | 'scheduled';
  scheduledFor: Timestamp;
  frequencyCapPerWeek: number;
  status: CampaignStatus;
  sentCount: number;
  deliveredCount: number;
  clickedCount: number;
  failedCount: number;
  lastTestSentAt?: Timestamp;
  createdByUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type AuditModule = 'support' | 'payments' | 'campaigns' | 'admins' | 'ai_support';

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  actorRole: AdminRole | 'candidate' | 'employer' | 'ai_agent';
  module: AuditModule;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt: Timestamp;
}

export interface UserPresence {
  uid: string;
  displayName: string;
  role: ActiveWorkspaceRole;
  activeWorkspace: ActiveWorkspaceRole;
  currentSection: string;
  status: 'online' | 'offline';
  lastActiveAt: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type SupportDomain = 'candidate' | 'employer';
export type RoutingDesk =
  | 'Verification'
  | 'Finance'
  | 'Replacement Desk'
  | 'Operations'
  | 'Trust & Safety';
export type UnifiedTicketStatus = 'received' | 'assigned' | 'in_progress' | 'resolved';

export interface UnifiedSupportTicket {
  id: string;
  ticketCode: string;
  domain: SupportDomain;
  uid: string;
  raisedByName: string;
  raisedByEmail: string;
  whatsappPhone: string;
  category: TicketCategory;
  routingDesk: RoutingDesk;
  priority: TicketPriority;
  isPayingEmployer: boolean;
  slaHours: number;
  slaDueAt: Timestamp;
  status: UnifiedTicketStatus;
  subject: string;
  description: string;
  attachmentNames: string[];
  attachmentDataUrls: string[];
  contextPage: string;
  contextRole: string;
  contextPlan: string;
  contextLastError: string;
  contextLanguage: string;
  assigneeUid: string;
  assigneeName: string;
  escalated: boolean;
  reopenCount: number;
  feedbackRating: number;
  assignedAt?: Timestamp;
  inProgressAt?: Timestamp;
  resolvedAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface SupportChatSession {
  id: string;
  uid: string;
  domain: SupportDomain;
  language: string;
  status: 'active' | 'escalated' | 'closed';
  whatsappPhone: string;
  estimatedWaitMins: number;
  escalatedReason: string;
  contextPage: string;
  contextPlan: string;
  lastError: string;
  unreadCount: number;
  lastMessagePreview: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface SupportChatMessage {
  id: string;
  sessionId: string;
  ticketId: string;
  uid: string;
  domain: SupportDomain;
  channel: 'in_app' | 'whatsapp' | 'system';
  sender: 'user' | 'ai' | 'agent' | 'system';
  senderName: string;
  text: string;
  language: string;
  confidence: number;
  lowConfidence: boolean;
  attachmentName: string;
  attachmentDataUrl: string;
  suggestedActions: string[];
  feedbackVote: 'none' | 'up' | 'down';
  whatsappPhone: string;
  createdAt: Timestamp;
}

export interface SupportCallback {
  id: string;
  uid: string;
  domain: SupportDomain;
  requesterName: string;
  phone: string;
  preferredLanguage: string;
  slotDate: string;
  slotWindow: string;
  topic: string;
  ticketId: string;
  status: 'scheduled' | 'rescheduled' | 'completed' | 'cancelled';
  notes: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface SupportFeedbackRecord {
  id: string;
  uid: string;
  domain: SupportDomain;
  source: 'ai_chat' | 'ticket_close';
  targetId: string;
  vote: 'up' | 'down';
  rating: number;
  comment: string;
  language: string;
  createdAt: Timestamp;
}

export interface KbArticle {
  id: string;
  slug: string;
  audience: 'worker' | 'employer' | 'both';
  category: string;
  title: string;
  summary: string;
  body: string;
  tags: string[];
  published: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FloatingHelpContext {
  currentPage: string;
  role: ActiveWorkspaceRole;
  domain: SupportDomain;
  plan: string;
  lastError: string;
  userPhone: string;
}

export type TaskUrgency = 'critical' | 'high' | 'medium' | 'low';

export interface TaskBarItem {
  id: string;
  domain: ActiveWorkspaceRole;
  title: string;
  description: string;
  urgency: TaskUrgency;
  categoryLabel: string;
  ctaLabel: string;
  targetTab: string;
  badgeText?: string;
}

export interface MatchWeightsConfig {
  id?: string;
  skillsTrade: number;
  location: number;
  experience: number;
  salaryFit: number;
  availabilityShift: number;
  verification: number;
  language: number;
  updatedByUid?: string;
  updatedAt?: Timestamp;
}

export interface MatchFactorDebugEntry {
  key: keyof Omit<MatchWeightsConfig, 'id' | 'updatedByUid' | 'updatedAt'>;
  weight: number;
  rawScore: number;
  weightedContribution: number;
  available: boolean;
  note: string;
}

export interface MatchDebugRecord {
  id: string;
  applicationId: string;
  jobId: string;
  candidateId: string;
  matchScore: number | null;
  factorsUsed: number;
  breakdownSummary: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UnlockQuoteResponse {
  alreadyUnlocked: boolean;
  creditCost: number;
  unitLabel: string;
  creditsRemaining: number;
  remainingAfterUnlock: number;
  hasPlanOrCredits: boolean;
  canUnlock: boolean;
  jobClosed: boolean;
  workerWithdrawn: boolean;
  workerSuspended: boolean;
  dailyRemaining: number;
  refundPolicyText: string;
  blockReason?: string;
}

export interface UnlockCandidateResponse {
  alreadyUnlocked: boolean;
  unlockId: string;
  costCredits: number;
  remainingCredits: number;
  usedBundleUnlock: boolean;
  refundEligibleUntilIso: string;
  privateInfo: {
    uid: string;
    fullName: string;
    email: string;
    phone: string;
    whatsapp: string;
    streetAddress: string;
    resumePdfUrl: string;
    resumePdfName: string;
  } | null;
}


