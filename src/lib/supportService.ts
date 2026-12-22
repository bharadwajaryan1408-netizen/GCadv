import { Timestamp } from 'firebase/firestore';
import { SupportedLanguage } from './i18n';
import { KbArticle, RoutingDesk, SupportDomain, TicketCategory, TicketPriority } from '../types/hiring';

export const WHATSAPP_SUPPORT_NUMBER = '918294505617';

export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // 2 MB strict cap
export const ALLOWED_ATTACHMENT_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export type ChatLanguagePreference = 'auto' | SupportedLanguage;

export interface ChatLanguageOption {
  code: ChatLanguagePreference;
  nativeLabel: string;
  englishLabel: string;
  speechLang: string;
}

/**
 * Extensible multilingual registry for in-app AI support chat & callbacks.
 * Add new languages here cleanly without modifying UI components.
 */
export const CHAT_LANGUAGE_OPTIONS: ChatLanguageOption[] = [
  { code: 'auto', nativeLabel: 'Auto-Detect', englishLabel: 'Auto', speechLang: 'en-IN' },
  { code: 'en', nativeLabel: 'English', englishLabel: 'English', speechLang: 'en-IN' },
  { code: 'hi', nativeLabel: 'हिन्दी', englishLabel: 'Hindi', speechLang: 'hi-IN' },
  { code: 'mr', nativeLabel: 'मराठी', englishLabel: 'Marathi', speechLang: 'mr-IN' },
  { code: 'gu', nativeLabel: 'ગુજરાતી', englishLabel: 'Gujarati', speechLang: 'gu-IN' },
  { code: 'ta', nativeLabel: 'தமிழ்', englishLabel: 'Tamil', speechLang: 'ta-IN' },
  { code: 'kn', nativeLabel: 'ಕನ್ನಡ', englishLabel: 'Kannada', speechLang: 'kn-IN' },
];

export const CALLBACK_TIME_SLOTS = [
  '09:00 AM - 11:00 AM',
  '11:00 AM - 01:00 PM',
  '02:00 PM - 04:00 PM',
  '04:00 PM - 06:00 PM',
  '06:00 PM - 08:00 PM',
] as const;

export const DESK_LABELS: Record<RoutingDesk, string> = {
  Verification: 'Verification Desk',
  Finance: 'Finance & Billing',
  'Replacement Desk': 'Replacement Desk',
  Operations: 'Operations Desk',
  'Trust & Safety': 'Trust & Safety',
};

export const CATEGORY_TO_DESK: Record<TicketCategory, RoutingDesk> = {
  account_kyc: 'Verification',
  billing: 'Finance',
  replacement: 'Replacement Desk',
  job_post: 'Operations',
  technical: 'Operations',
  safety: 'Trust & Safety',
};

export interface TicketRoutingResult {
  routingDesk: RoutingDesk;
  priority: TicketPriority;
  slaHours: number;
  slaDueAt: Timestamp;
}

/**
 * Computes destination support desk, priority, and SLA target by category,
 * domain, and whether the caller is an active paying employer.
 */
export function computeTicketRouting(params: {
  category: TicketCategory;
  domain: SupportDomain;
  isPayingEmployer: boolean;
  baseMs?: number;
}): TicketRoutingResult {
  const { category, domain, isPayingEmployer, baseMs = Date.now() } = params;
  const routingDesk = CATEGORY_TO_DESK[category] ?? 'Operations';

  let priority: TicketPriority = 'medium';
  let slaHours = 24;

  if (category === 'safety') {
    priority = 'urgent';
    slaHours = isPayingEmployer ? 1 : 2;
  } else if (category === 'billing' || category === 'replacement') {
    if (domain === 'employer' && isPayingEmployer) {
      priority = 'urgent';
      slaHours = 1;
    } else if (domain === 'employer') {
      priority = 'high';
      slaHours = 4;
    } else {
      priority = 'high';
      slaHours = 6;
    }
  } else if (category === 'account_kyc' || category === 'job_post') {
    if (domain === 'employer' && isPayingEmployer) {
      priority = 'high';
      slaHours = 2;
    } else if (domain === 'employer') {
      priority = 'medium';
      slaHours = 8;
    } else {
      priority = 'medium';
      slaHours = 12;
    }
  } else {
    if (domain === 'employer' && isPayingEmployer) {
      priority = 'high';
      slaHours = 4;
    } else {
      priority = 'medium';
      slaHours = 24;
    }
  }

  return {
    routingDesk,
    priority,
    slaHours,
    slaDueAt: Timestamp.fromMillis(baseMs + slaHours * 3600 * 1000),
  };
}

export function normalizeWhatsappPhone(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '').trim();
  if (!digits) return '';
  if (digits.startsWith('+')) return digits.slice(0, 16);
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits.slice(0, 15)}`;
}

export function buildWhatsappThreadLink(params: {
  ticketCode?: string;
  domain: SupportDomain;
  phone?: string;
  subject?: string;
}): string {
  const roleLabel = params.domain === 'employer' ? 'Employer' : 'Employee';
  const parts = [
    `Hi GoConnect Support (${roleLabel})`,
    params.ticketCode ? `Ticket: ${params.ticketCode}` : null,
    params.phone ? `Registered Phone: ${params.phone}` : null,
    params.subject ? `Topic: ${params.subject}` : null,
  ].filter(Boolean);
  return `https://wa.me/${WHATSAPP_SUPPORT_NUMBER}?text=${encodeURIComponent(parts.join(' | '))}`;
}

export const QUICK_ACTIONS_BY_DOMAIN: Record<
  SupportDomain,
  Array<{ id: string; label: string; prompt: string }>
> = {
  candidate: [
    {
      id: 'kyc',
      label: 'Check KYC / Verified Badge',
      prompt: 'How do I get my Verified Trade & KYC badge approved faster?',
    },
    {
      id: 'apply_status',
      label: 'Application & Interview Help',
      prompt: 'Check my account summary and explain how interview shortlisting works.',
    },
    {
      id: 'safety',
      label: 'Report Unsafe Job or Wage Issue',
      prompt: 'I want to report a safety or unpaid wage concern safely.',
    },
    {
      id: 'callback_hi',
      label: 'Hindi / Regional Callback',
      prompt: 'Schedule a support callback for me in my preferred language.',
    },
  ],
  employer: [
    {
      id: 'credits',
      label: 'CV Credits & Plan Expiry',
      prompt: 'Show my current plan, remaining credits, and job post balance.',
    },
    {
      id: 'replacement',
      label: '30-Day Free Replacement',
      prompt: 'How does the ₹0 30-day free replacement guarantee work and how do I claim it?',
    },
    {
      id: 'gst_invoice',
      label: 'GST Invoice & Billing',
      prompt: 'Where can I download my GST invoice or check a pending payment?',
    },
    {
      id: 'post_job',
      label: 'Job Post Not Live',
      prompt: 'Why is my job post saved as draft and how do I publish it live?',
    },
  ],
};

export const DEFAULT_KB_ARTICLES: KbArticle[] = [
  {
    id: 'kb_worker_kyc',
    slug: 'worker-verified-badge-kyc',
    audience: 'worker',
    category: 'account_kyc',
    title: 'How to get your Verified Trade & KYC Badge',
    summary: 'Upload your Aadhaar/ID reference or ITI trade certificate from Profile to unlock trusted employer priority.',
    body: 'Open Profile -> Verification Badge section -> select ID KYC or Trade Certificate -> enter your document reference and issuing authority. Our Verification Desk reviews submissions within 12 hours (or faster for active shift applicants). Verified workers appear higher in employer searches.',
    tags: ['kyc', 'verification', 'badge', 'certificate', 'aadhaar', 'iti'],
    published: true,
  },
  {
    id: 'kb_worker_privacy',
    slug: 'worker-contact-privacy',
    audience: 'both',
    category: 'safety',
    title: 'How worker phone & address details are protected',
    summary: 'Personal phone numbers and street addresses are hidden behind blur and unlock controls.',
    body: 'GoConnect isolates phone numbers, emails, and street addresses inside a private vault. Employers only see masked previews until they unlock your CV with paid credits or you reply to their direct message.',
    tags: ['privacy', 'phone', 'contact', 'safety', 'blur'],
    published: true,
  },
  {
    id: 'kb_employer_credits',
    slug: 'employer-cv-unlock-credits-and-48h-refund',
    audience: 'employer',
    category: 'billing',
    title: 'CV Unlock Credits, Bundles & 48-Hour Unreachable Guarantee',
    summary: 'Use bundle unlocks or pay-per-CV credits to reveal full CVs. Unreachable contacts qualify for 48h refund requests.',
    body: 'Active Job Bundles include job post quotas and CV unlocks. Pay-per-CV credits let you unlock verified resumes on demand. If a newly unlocked worker phone is unreachable within 48 hours, open Talent -> Unlocked Card -> Report Unreachable (48h) for review.',
    tags: ['credits', 'unlock', 'bundle', 'refund', '48h', 'billing', 'gst'],
    published: true,
  },
  {
    id: 'kb_employer_replacement',
    slug: 'employer-30-day-free-replacement',
    audience: 'employer',
    category: 'replacement',
    title: '30-Day Free-of-Cost (₹0) Worker Replacement Guarantee',
    summary: 'Request a ₹0 replacement candidate if a hired worker leaves or no-shows within 30 days.',
    body: 'Go to Pipeline -> select a Hired candidate -> click Free Replacement. Choose the reason (no-show, early attrition, skill mismatch, safety compliance). Our Replacement Desk prioritizes matching a verified backup worker at ₹0 replacement fee.',
    tags: ['replacement', 'guarantee', '30-day', 'free', 'hired', 'attrition'],
    published: true,
  },
  {
    id: 'kb_employer_job_drafts',
    slug: 'employer-publish-draft-jobs',
    audience: 'employer',
    category: 'job_post',
    title: 'Publishing Saved Draft Jobs Live',
    summary: 'Jobs saved as Draft require an active Job Bundle quota to publish live.',
    body: 'Visit Plans & Credits to activate a Job Bundle with job post credits. Once active, open Manage Jobs -> click Publish on any Draft job to make it visible to verified blue and grey collar workers immediately.',
    tags: ['job', 'draft', 'publish', 'plan', 'quota'],
    published: true,
  },
  {
    id: 'kb_shared_whatsapp_support',
    slug: 'whatsapp-shared-support-thread',
    audience: 'both',
    category: 'technical',
    title: 'Continuity between In-App Support & WhatsApp (+91 8294505617)',
    summary: 'Link your mobile number once to continue the exact same support conversation on WhatsApp or inside GoConnect.',
    body: 'Provide your WhatsApp mobile number in the Help drawer or when raising a ticket. Every ticket code and conversation thread stays linked by your phone number so our Verification, Finance, and Replacement desks always see full context.',
    tags: ['whatsapp', 'phone', 'ticket', 'support', 'chat'],
    published: true,
  },
];

export function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_ATTACHMENT_MIMES.includes(file.type as (typeof ALLOWED_ATTACHMENT_MIMES)[number])) {
      reject(new Error('Only PNG, JPEG, or WebP screenshots are allowed.'));
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      reject(new Error('Screenshot must be 2 MB or smaller.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(rawUrl.slice(0, 350000));
      img.onload = () => {
        const maxDim = 960;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl.slice(0, 350000));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/webp', 0.72);
        resolve(compressed.length <= 350000 ? compressed : canvas.toDataURL('image/jpeg', 0.6));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}
