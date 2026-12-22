import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Headphones,
  HelpCircle,
  ImagePlus,
  LifeBuoy,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  PhoneCall,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Ticket,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { db, getAuthHeaders, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatSlaCountdown } from '../lib/adminOps';
import {
  buildWhatsappThreadLink,
  CALLBACK_TIME_SLOTS,
  CHAT_LANGUAGE_OPTIONS,
  ChatLanguagePreference,
  compressImageToDataUrl,
  computeTicketRouting,
  DESK_LABELS,
  normalizeWhatsappPhone,
  QUICK_ACTIONS_BY_DOMAIN,
} from '../lib/supportService';
import {
  FloatingHelpContext,
  KbArticle,
  SupportCallback,
  SupportChatMessage,
  TicketCategory,
  UnifiedSupportTicket,
} from '../types/hiring';

export type HubTab = 'chat' | 'raise' | 'tickets' | 'callbacks' | 'faqs';

export interface SupportExternalRequest {
  tab?: HubTab;
  subject?: string;
  description?: string;
  category?: TicketCategory;
  nonce: number;
}

interface SupportHubProps {
  userId: string;
  userEmail: string | null;
  userName: string;
  isPayingEmployer: boolean;
  context: FloatingHelpContext;
  externalOpenRequest?: SupportExternalRequest | null;
}

interface SupportWorkspacePanelProps extends SupportHubProps {
  mode?: 'drawer' | 'inline';
  isOpen?: boolean;
  onCloseDrawer?: () => void;
  onUnreadBadgeChange?: (count: number) => void;
}

async function parseSupportApiJson<T>(res: Response, fallbackErr: string): Promise<T> {
  const rawText = await res.text();
  let parsed: (T & { error?: string }) | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as T & { error?: string };
    } catch {
      throw new Error(res.ok ? 'Received an invalid server response.' : `${fallbackErr} (HTTP ${res.status}).`);
    }
  }
  if (!res.ok) {
    throw new Error(parsed?.error || `${fallbackErr} (HTTP ${res.status}).`);
  }
  if (!parsed) {
    throw new Error(fallbackErr);
  }
  return parsed;
}

const EMPLOYER_FALLBACK_FAQS: KbArticle[] = [
  {
    id: 'emp_faq_1',
    slug: 'credits-unlock-48h-refund',
    audience: 'employer',
    category: 'Billing & Credits',
    title: 'How do CV unlock credits and the 48-hour unreachable refund work?',
    summary: 'Automatic credit protection when a candidate number is invalid or unreachable.',
    body: 'Each plan gives bundle CV unlocks or wallet credits. Once you unlock a candidate resume, their full name and verified phone stay free to view forever. If a worker’s number is switched off or unreachable within 48 hours of unlock, click "Report Unreachable (48h Refund)" on their profile to automatically restore your credit.',
    tags: ['credits', 'refund', 'unlock'],
    published: true,
  },
  {
    id: 'emp_faq_2',
    slug: '30-day-free-replacement-claim',
    audience: 'employer',
    category: '30-Day Replacement',
    title: 'How do I claim a ₹0 30-day replacement if a hired worker leaves?',
    summary: 'Protected shifts include one free replacement candidate within 30 days of hire.',
    body: 'Go to Candidates → Pipeline, locate the hired worker card, and click "Free Replacement (₹0)". Describe the reason and our Replacement Desk will assign a verified backup candidate at zero extra cost within the SLA window.',
    tags: ['replacement', 'guarantee', 'hired'],
    published: true,
  },
  {
    id: 'emp_faq_3',
    slug: 'gst-employer-verification',
    audience: 'employer',
    category: 'Account & KYC',
    title: 'How long does GST / company verification take?',
    summary: 'Verified employers earn a trust badge and receive up to 2x higher applicant turnout.',
    body: 'Open Job Post → Edit Company Details, enter your 15-character GSTIN or Shop Act registration number, and submit. Our Verification Desk reviews company badges within 4–12 business hours.',
    tags: ['gst', 'verification', 'badge'],
    published: true,
  },
  {
    id: 'emp_faq_4',
    slug: 'whatsapp-shared-support-thread',
    audience: 'both',
    category: 'Support & Callbacks',
    title: 'Can I continue a support ticket on WhatsApp or request a phone callback?',
    summary: 'Every ticket and chat links seamlessly with your WhatsApp number.',
    body: 'Enter your 10-digit WhatsApp number when raising a ticket or chatting in Ask AI. All replies stay synced to the same ticket thread, or book a language-matched phone callback from the Callbacks tab.',
    tags: ['whatsapp', 'callback', 'support'],
    published: true,
  },
];

const WORKER_FALLBACK_FAQS: KbArticle[] = [
  {
    id: 'wrk_faq_1',
    slug: 'worker-kyc-verified-badge',
    audience: 'worker',
    category: 'Account & KYC',
    title: 'How do I get the Verified Worker badge on my Digital Resume?',
    summary: 'Upload your Aadhaar/ID or trade certificate from your profile to boost employer calls.',
    body: 'Open your Profile & KYC section, upload a clear photo of your ID and select your primary trade. Verification takes under 24 hours and puts your resume at the top of employer searches.',
    tags: ['kyc', 'verified', 'resume'],
    published: true,
  },
  {
    id: 'wrk_faq_2',
    slug: 'worker-zero-fees',
    audience: 'worker',
    category: 'Safety & Trust',
    title: 'Is GoConnect completely free for workers?',
    summary: 'Yes. Applying for jobs, creating a Digital Resume, and interviews cost ₹0.',
    body: 'Workers never pay registration, placement, or interview fees on GoConnect. If any employer or agent asks you for money, report them immediately using Raise a Ticket under Safety & Trust.',
    tags: ['free', 'safety', 'scam'],
    published: true,
  },
];

const CATEGORY_OPTIONS: Array<{ value: TicketCategory; label: string }> = [
  { value: 'account_kyc', label: 'Account & KYC' },
  { value: 'billing', label: 'Billing & Credits' },
  { value: 'replacement', label: '30-Day Replacement' },
  { value: 'job_post', label: 'Job Posts' },
  { value: 'technical', label: 'Technical / App Issue' },
  { value: 'safety', label: 'Safety & Trust' },
];

const TIMELINE_STEPS: Array<{ key: UnifiedSupportTicket['status']; label: string }> = [
  { key: 'received', label: 'Received' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'resolved', label: 'Resolved' },
];

function getNextDates(count = 4): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.now() + i * 86400_000);
    const iso = d.toISOString().slice(0, 10);
    const label =
      i === 0
        ? `Today (${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})`
        : i === 1
          ? `Tomorrow (${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})`
          : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    out.push({ value: iso, label });
  }
  return out;
}

export function SupportWorkspacePanel({
  mode = 'inline',
  isOpen = true,
  onCloseDrawer,
  onUnreadBadgeChange,
  userId,
  userEmail,
  userName,
  isPayingEmployer,
  context,
  externalOpenRequest,
}: SupportWorkspacePanelProps) {
  const [activeTab, setActiveTab] = useState<HubTab>(
    externalOpenRequest?.tab || 'chat'
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Firestore synced records scoped strictly to caller's uid
  const [myTickets, setMyTickets] = useState<UnifiedSupportTicket[]>([]);
  const [myMessages, setMyMessages] = useState<SupportChatMessage[]>([]);
  const [myCallbacks, setMyCallbacks] = useState<SupportCallback[]>([]);
  const [kbArticles, setKbArticles] = useState<KbArticle[]>([]);
  const [faqQuery, setFaqQuery] = useState('');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);
  const [seenUpdateCount, setSeenUpdateCount] = useState(0);

  // Chat state
  const [sessionId] = useState(() => `sess_${userId.slice(0, 8)}_${Date.now()}`);
  const [chatLang, setChatLang] = useState<ChatLanguagePreference>('auto');
  const [chatInput, setChatInput] = useState('');
  const [chatTyping, setChatTyping] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [whatsappPhone, setWhatsappPhone] = useState(context.userPhone || '');
  const [chatAttachment, setChatAttachment] = useState<{
    name: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);
  const [humanHandoffInfo, setHumanHandoffInfo] = useState<{
    escalated: boolean;
    waitMinutes: number;
    reason: string;
  } | null>(null);

  // Voice input & read-aloud TTS
  const [recordingFor, setRecordingFor] = useState<'chat' | 'ticket' | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const createdSessionsRef = useRef<Set<string>>(new Set());
  const safeUserName =
    userName && userName.trim().length >= 2 ? userName.trim().slice(0, 120) : 'GoConnect User';

  // Raise Ticket form state
  const [ticketCategory, setTicketCategory] = useState<TicketCategory>(
    context.domain === 'employer' ? 'billing' : 'account_kyc'
  );
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDescription, setTicketDescription] = useState('');
  const [ticketAttachments, setTicketAttachments] = useState<Array<{ name: string; dataUrl: string }>>([]);
  const [ticketAttachmentErr, setTicketAttachmentErr] = useState<string | null>(null);
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [ticketNotice, setTicketNotice] = useState<string | null>(null);

  // Active Ticket detail + thread reply + feedback
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketThreadReply, setTicketThreadReply] = useState('');
  const [sendingTicketReply, setSendingTicketReply] = useState(false);

  // Callback booking & reschedule state
  const dateOptions = useMemo(() => getNextDates(4), []);
  const [cbDate, setCbDate] = useState(dateOptions[0].value);
  const [cbSlot, setCbSlot] = useState<string>(CALLBACK_TIME_SLOTS[1]);
  const [cbLang, setCbLang] = useState<string>('hi');
  const [cbPhone, setCbPhone] = useState(context.userPhone || '');
  const [cbTopic, setCbTopic] = useState('');
  const [submittingCb, setSubmittingCb] = useState(false);
  const [cbNotice, setCbNotice] = useState<string | null>(null);
  const [reschedulingCbId, setReschedulingCbId] = useState<string | null>(null);
  const [reschedDate, setReschedDate] = useState(dateOptions[0].value);
  const [reschedSlot, setReschedSlot] = useState<string>(CALLBACK_TIME_SLOTS[2]);

  useEffect(() => {
    if (context.userPhone && !whatsappPhone) {
      setWhatsappPhone(context.userPhone);
    }
    if (context.userPhone && !cbPhone) {
      setCbPhone(context.userPhone);
    }
  }, [context.userPhone, whatsappPhone, cbPhone]);

  useEffect(() => {
    if (!externalOpenRequest) return;
    if (externalOpenRequest.tab) {
      setActiveTab(externalOpenRequest.tab);
    }
    if (externalOpenRequest.category) {
      setTicketCategory(externalOpenRequest.category);
    }
    if (externalOpenRequest.subject) {
      setTicketSubject(externalOpenRequest.subject);
    }
    if (externalOpenRequest.description) {
      setTicketDescription(externalOpenRequest.description);
    }
  }, [externalOpenRequest]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Real-time Firestore listeners for user's own unified tickets, messages, callbacks, and published KB articles
  useEffect(() => {
    if (!userId) return;

    const unsubTickets = onSnapshot(
      query(collection(db, 'supportTickets'), where('uid', '==', userId), limit(40)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as UnifiedSupportTicket);
        list.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
        setMyTickets(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'supportTickets')
    );

    const unsubMsgs = onSnapshot(
      query(collection(db, 'chatMessages'), where('uid', '==', userId), limit(80)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SupportChatMessage);
        list.sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
        setMyMessages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'chatMessages')
    );

    const unsubCallbacks = onSnapshot(
      query(collection(db, 'callbacks'), where('uid', '==', userId), limit(30)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SupportCallback);
        list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setMyCallbacks(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'callbacks')
    );

    const unsubKb = onSnapshot(
      query(collection(db, 'kbArticles'), where('published', '==', true), limit(50)),
      (snap) => {
        const targetAudience = context.domain === 'employer' ? 'employer' : 'worker';
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as KbArticle)
          .filter((art) => art.audience === targetAudience || art.audience === 'both');
        setKbArticles(list);
      },
      () => {
        // Non-blocking fallback FAQs remain visible
      }
    );

    return () => {
      unsubTickets();
      unsubMsgs();
      unsubCallbacks();
      unsubKb();
    };
  }, [userId, context.domain]);

  const currentChatMessages = useMemo(
    () => myMessages.filter((m) => !m.ticketId),
    [myMessages]
  );

  const activeItemsCount = useMemo(() => {
    const activeTickets = myTickets.filter((t) => t.status !== 'resolved').length;
    const agentReplies = myMessages.filter((m) => m.sender === 'agent').length;
    const upcomingCallbacks = myCallbacks.filter(
      (c) => c.status === 'scheduled' || c.status === 'rescheduled'
    ).length;
    return activeTickets + agentReplies + upcomingCallbacks;
  }, [myTickets, myMessages, myCallbacks]);

  const unreadBadge = isOpen ? 0 : Math.max(0, activeItemsCount - seenUpdateCount);

  useEffect(() => {
    if (isOpen) {
      setSeenUpdateCount(activeItemsCount);
    }
  }, [isOpen, activeItemsCount]);

  useEffect(() => {
    onUnreadBadgeChange?.(unreadBadge);
  }, [unreadBadge, onUnreadBadgeChange]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [currentChatMessages.length, chatTyping, isOpen]);

  const faqItems = useMemo(() => {
    const fallbacks =
      context.domain === 'employer' ? EMPLOYER_FALLBACK_FAQS : WORKER_FALLBACK_FAQS;
    const seenSlugs = new Set(kbArticles.map((a) => a.slug));
    const combined = [...kbArticles, ...fallbacks.filter((f) => !seenSlugs.has(f.slug))];
    const q = faqQuery.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter(
      (art) =>
        art.title.toLowerCase().includes(q) ||
        art.summary.toLowerCase().includes(q) ||
        art.body.toLowerCase().includes(q) ||
        art.category.toLowerCase().includes(q)
    );
  }, [kbArticles, faqQuery, context.domain]);

  const routingPreview = useMemo(
    () =>
      computeTicketRouting({
        category: ticketCategory,
        domain: context.domain,
        isPayingEmployer,
      }),
    [ticketCategory, context.domain, isPayingEmployer]
  );

  const selectedTicket = useMemo(
    () => myTickets.find((t) => t.id === selectedTicketId) ?? myTickets[0] ?? null,
    [myTickets, selectedTicketId]
  );

  const selectedTicketMessages = useMemo(() => {
    if (!selectedTicket) return [];
    const normalizedPhone = normalizeWhatsappPhone(selectedTicket.whatsappPhone);
    return myMessages.filter(
      (m) =>
        m.ticketId === selectedTicket.id ||
        (normalizedPhone && m.whatsappPhone === normalizedPhone && m.ticketId === selectedTicket.id)
    );
  }, [myMessages, selectedTicket]);

  const handleStopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  }, []);

  const handleSpeakText = (msgId: string, text: string, langCode: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingMessageId === msgId) {
      handleStopSpeaking();
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const matchedOpt = CHAT_LANGUAGE_OPTIONS.find((o) => o.code === langCode);
    utter.lang = matchedOpt?.speechLang || 'en-IN';
    utter.rate = 0.96;
    utter.onend = () => setSpeakingMessageId(null);
    utter.onerror = () => setSpeakingMessageId(null);
    setSpeakingMessageId(msgId);
    window.speechSynthesis.speak(utter);
  };

  const handleToggleVoiceInput = async (target: 'chat' | 'ticket') => {
    if (recordingFor === target && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecordingFor(null);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setChatError('Microphone access is unavailable in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;

        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.split(',')[1] || '';
          if (!base64) return;
          try {
            const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
            const langOpt = CHAT_LANGUAGE_OPTIONS.find((l) => l.code === chatLang);
            const resp = await fetch('/api/ai/transcribe', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                audioBase64: base64,
                mimeType: blob.type || 'audio/webm',
                languageCode: langOpt?.speechLang || 'en-IN',
              }),
            });
            const json = await parseSupportApiJson<{ transcript?: string; error?: string }>(
              resp,
              'Voice transcription failed.'
            );
            if (json.transcript) {
              if (target === 'chat') {
                setChatInput((prev) => (prev ? `${prev} ${json.transcript}` : json.transcript!));
              } else {
                setTicketDescription((prev) =>
                  prev ? `${prev}\n${json.transcript}` : json.transcript!
                );
              }
            }
          } catch {
            setChatError('Voice transcription could not complete. You can type your message instead.');
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setRecordingFor(target);
    } catch {
      setChatError('Please allow microphone permission to record voice support notes.');
    }
  };

  const persistChatMessage = async (payload: {
    sessionId: string;
    ticketId?: string;
    channel?: 'in_app' | 'whatsapp' | 'system';
    sender: 'user' | 'ai' | 'agent' | 'system';
    senderName: string;
    text: string;
    language: string;
    confidence?: number;
    lowConfidence?: boolean;
    attachmentName?: string;
    attachmentDataUrl?: string;
    suggestedActions?: string[];
  }): Promise<string> => {
    const ref = await addDoc(collection(db, 'chatMessages'), {
      sessionId: payload.sessionId,
      ticketId: payload.ticketId || '',
      uid: userId,
      domain: context.domain,
      channel: payload.channel || 'in_app',
      sender: payload.sender,
      senderName: payload.senderName.slice(0, 120),
      text: payload.text.slice(0, 4000),
      language: payload.language.slice(0, 16),
      confidence: typeof payload.confidence === 'number' ? payload.confidence : 1,
      lowConfidence: Boolean(payload.lowConfidence),
      attachmentName: (payload.attachmentName || '').slice(0, 160),
      attachmentDataUrl: (payload.attachmentDataUrl || '').slice(0, 380000),
      suggestedActions: (payload.suggestedActions || []).slice(0, 6),
      feedbackVote: 'none',
      whatsappPhone: normalizeWhatsappPhone(whatsappPhone),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  };

  const handleChatScreenshotSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setChatError(null);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setChatAttachment({ name: file.name, mimeType: file.type, dataUrl });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Invalid screenshot file.');
    }
  };

  const handleSendChatMessage = async (overrideText?: string) => {
    const messageText = (overrideText ?? chatInput).trim();
    if ((!messageText && !chatAttachment) || chatTyping) return;

    setChatError(null);
    if (!overrideText) setChatInput('');
    const pendingAtt = chatAttachment;
    setChatAttachment(null);
    setChatTyping(true);

    try {
      const sessionRef = doc(db, 'chatSessions', sessionId);
      const sessionUpdatePayload = {
        uid: userId,
        domain: context.domain,
        language: chatLang,
        status: humanHandoffInfo?.escalated ? 'escalated' : 'active',
        whatsappPhone: normalizeWhatsappPhone(whatsappPhone),
        estimatedWaitMins: humanHandoffInfo?.waitMinutes ?? 0,
        escalatedReason: humanHandoffInfo?.reason ?? '',
        contextPage: context.currentPage,
        contextPlan: context.plan,
        lastError: context.lastError,
        unreadCount: 0,
        lastMessagePreview: (messageText || pendingAtt?.name || 'Screenshot').slice(0, 180),
        updatedAt: serverTimestamp(),
      };
      try {
        if (createdSessionsRef.current.has(sessionId)) {
          await updateDoc(sessionRef, sessionUpdatePayload);
        } else {
          const existingSessionSnap = await getDoc(sessionRef);
          if (existingSessionSnap.exists()) {
            await updateDoc(sessionRef, sessionUpdatePayload);
          } else {
            await setDoc(sessionRef, {
              ...sessionUpdatePayload,
              createdAt: serverTimestamp(),
            });
          }
          createdSessionsRef.current.add(sessionId);
        }
      } catch {
        // Non-fatal session metadata sync failure should not block chat send
      }

      await persistChatMessage({
        sessionId,
        sender: 'user',
        senderName: safeUserName,
        text: messageText || `Uploaded screenshot: ${pendingAtt?.name}`,
        language: chatLang,
        attachmentName: pendingAtt?.name,
        attachmentDataUrl: pendingAtt?.dataUrl,
      });

      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const rawBase64 = pendingAtt?.dataUrl ? pendingAtt.dataUrl.split(',')[1] || '' : '';

      const res = await fetch('/api/support/ai-chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: messageText,
          language: chatLang,
          domain: context.domain,
          sessionId,
          history: currentChatMessages.slice(-8).map((m) => ({
            sender: m.sender,
            text: m.text,
          })),
          imageBase64: rawBase64 || undefined,
          imageMimeType: pendingAtt?.mimeType || undefined,
          context: {
            currentPage: context.currentPage,
            role: context.role,
            plan: context.plan,
            lastError: context.lastError,
            userPhone: normalizeWhatsappPhone(whatsappPhone),
          },
        }),
      });

      const payload = await parseSupportApiJson<{
        reply?: string;
        detectedLanguage?: string;
        confidence?: number;
        lowConfidence?: boolean;
        suggestedActions?: string[];
        toolEvents?: Array<{ tool: string; summary: string }>;
        humanHandoff?: { escalated: boolean; waitMinutes: number; reason: string } | null;
        error?: string;
      }>(res, 'Support assistant unavailable right now.');

      if (payload.humanHandoff) {
        setHumanHandoffInfo(payload.humanHandoff);
      }

      const toolSummary =
        payload.toolEvents && payload.toolEvents.length > 0
          ? `\n\n✓ ${payload.toolEvents.map((t) => t.summary).join(' · ')}`
          : '';

      await persistChatMessage({
        sessionId,
        sender: 'ai',
        senderName: 'GoConnect Support AI',
        text: `${payload.reply || 'How else can I assist you?'}${toolSummary}`,
        language: payload.detectedLanguage || (chatLang === 'auto' ? 'en' : chatLang),
        confidence: payload.confidence ?? 0.85,
        lowConfidence: Boolean(payload.lowConfidence),
        suggestedActions: payload.suggestedActions || ['raise_ticket', 'schedule_callback'],
      });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to send support message.');
    } finally {
      setChatTyping(false);
    }
  };

  const handleVoteAiMessage = async (msg: SupportChatMessage, vote: 'up' | 'down') => {
    try {
      await updateDoc(doc(db, 'chatMessages', msg.id), { feedbackVote: vote });
      await addDoc(collection(db, 'feedback'), {
        uid: userId,
        domain: context.domain,
        source: 'ai_chat',
        targetId: msg.id,
        vote,
        rating: vote === 'up' ? 5 : 2,
        comment: '',
        language: msg.language || 'en',
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `chatMessages/${msg.id}`);
    }
  };

  const handleTicketFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setTicketAttachmentErr(null);
    if (ticketAttachments.length >= 2) {
      setTicketAttachmentErr('You can attach up to 2 screenshots per ticket.');
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setTicketAttachments((prev) => [...prev, { name: file.name, dataUrl }]);
    } catch (err) {
      setTicketAttachmentErr(err instanceof Error ? err.message : 'Could not attach image.');
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const subject = ticketSubject.trim();
    const description = ticketDescription.trim();
    if (subject.length < 3) {
      setTicketAttachmentErr('Please enter a short subject (at least 3 characters).');
      return;
    }
    if (description.length < 5) {
      setTicketAttachmentErr('Please describe the issue (at least 5 characters).');
      return;
    }

    setSubmittingTicket(true);
    setTicketAttachmentErr(null);
    setTicketNotice(null);

    try {
      const routing = computeTicketRouting({
        category: ticketCategory,
        domain: context.domain,
        isPayingEmployer,
      });
      const ticketCode = `TKT-${Math.floor(1000 + (Date.now() % 9000))}`;
      const normalizedPhone = normalizeWhatsappPhone(whatsappPhone || cbPhone);

      const ticketRef = await addDoc(collection(db, 'supportTickets'), {
        ticketCode,
        domain: context.domain,
        uid: userId,
        raisedByName: safeUserName,
        raisedByEmail: (userEmail || '').slice(0, 160),
        whatsappPhone: normalizedPhone,
        category: ticketCategory,
        routingDesk: routing.routingDesk,
        priority: routing.priority,
        isPayingEmployer,
        slaHours: routing.slaHours,
        slaDueAt: routing.slaDueAt,
        status: 'received',
        subject: subject.slice(0, 160),
        description: description.slice(0, 2500),
        attachmentNames: ticketAttachments.map((a) => a.name.slice(0, 120)),
        attachmentDataUrls: ticketAttachments.map((a) => a.dataUrl),
        contextPage: context.currentPage.slice(0, 80),
        contextRole: context.role,
        contextPlan: context.plan.slice(0, 100),
        contextLastError: context.lastError.slice(0, 400),
        contextLanguage: chatLang,
        assigneeUid: '',
        assigneeName: '',
        escalated: false,
        reopenCount: 0,
        feedbackRating: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await persistChatMessage({
        sessionId: `tkt_${ticketRef.id}`,
        ticketId: ticketRef.id,
        channel: normalizedPhone ? 'whatsapp' : 'in_app',
        sender: 'user',
        senderName: safeUserName,
        text: `[${ticketCode}] ${subject}\n${description}`,
        language: chatLang,
      });

      setTicketSubject('');
      setTicketDescription('');
      setTicketAttachments([]);
      setSelectedTicketId(ticketRef.id);
      setTicketNotice(
        `Ticket ${ticketCode} created and routed to ${DESK_LABELS[routing.routingDesk]} (${routing.slaHours}h SLA).`
      );
      setActiveTab('tickets');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'supportTickets');
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleReopenTicket = async (ticket: UnifiedSupportTicket) => {
    try {
      await updateDoc(doc(db, 'supportTickets', ticket.id), {
        status: 'received',
        reopenCount: (ticket.reopenCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      await persistChatMessage({
        sessionId: `tkt_${ticket.id}`,
        ticketId: ticket.id,
        sender: 'system',
        senderName: 'System',
        text: `Ticket ${ticket.ticketCode} reopened by user.`,
        language: 'en',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `supportTickets/${ticket.id}`);
    }
  };

  const handleRateClosedTicket = async (ticket: UnifiedSupportTicket, rating: number) => {
    try {
      await updateDoc(doc(db, 'supportTickets', ticket.id), {
        feedbackRating: rating,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'feedback'), {
        uid: userId,
        domain: context.domain,
        source: 'ticket_close',
        targetId: ticket.id,
        vote: rating >= 4 ? 'up' : 'down',
        rating,
        comment: `Ticket ${ticket.ticketCode} close rating`,
        language: chatLang,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `supportTickets/${ticket.id}`);
    }
  };

  const handleSendTicketThreadReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !ticketThreadReply.trim() || sendingTicketReply) return;
    setSendingTicketReply(true);
    try {
      await persistChatMessage({
        sessionId: `tkt_${selectedTicket.id}`,
        ticketId: selectedTicket.id,
        channel: selectedTicket.whatsappPhone ? 'whatsapp' : 'in_app',
        sender: 'user',
        senderName: safeUserName,
        text: ticketThreadReply.trim(),
        language: chatLang,
      });
      setTicketThreadReply('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'chatMessages');
    } finally {
      setSendingTicketReply(false);
    }
  };

  const handleBookCallback = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = normalizeWhatsappPhone(cbPhone || whatsappPhone);
    if (cleanPhone.length < 7) {
      setCbNotice('Please enter a valid 10-digit mobile number for the callback.');
      return;
    }
    setSubmittingCb(true);
    setCbNotice(null);
    try {
      await addDoc(collection(db, 'callbacks'), {
        uid: userId,
        domain: context.domain,
        requesterName: safeUserName,
        phone: cleanPhone,
        preferredLanguage: cbLang,
        slotDate: cbDate,
        slotWindow: cbSlot,
        topic: (cbTopic.trim() || 'General GoConnect Support').slice(0, 200),
        ticketId: selectedTicket?.id || '',
        status: 'scheduled',
        notes: `Booked from ${context.currentPage} (${context.plan})`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCbTopic('');
      setCbNotice(`Callback confirmed for ${cbDate} (${cbSlot}) with a language-matched specialist.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'callbacks');
    } finally {
      setSubmittingCb(false);
    }
  };

  const handleRescheduleCallback = async (cb: SupportCallback) => {
    try {
      await updateDoc(doc(db, 'callbacks', cb.id), {
        slotDate: reschedDate,
        slotWindow: reschedSlot,
        status: 'rescheduled',
        updatedAt: serverTimestamp(),
      });
      setReschedulingCbId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `callbacks/${cb.id}`);
    }
  };

  const handleCancelCallback = async (cb: SupportCallback) => {
    try {
      await updateDoc(doc(db, 'callbacks', cb.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `callbacks/${cb.id}`);
    }
  };

  const isInline = mode === 'inline';

  return (
    <div
      className={
        isInline
          ? 'bg-[var(--bg)] border border-[var(--border)] rounded-2xl shadow-sm flex flex-col overflow-hidden min-h-[680px]'
          : 'w-full sm:max-w-xl h-[92vh] sm:h-[86vh] bg-[var(--bg)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden'
      }
    >
      {/* Header */}
      <div className="px-4 py-3.5 bg-[var(--surface)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[var(--blue-tint)] text-[var(--blue-text)] flex items-center justify-center shrink-0">
            <LifeBuoy className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-[var(--text)] truncate">
              {isInline ? 'Help & Tickets Center' : 'GoConnect Support Hub'}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] truncate">
              {context.domain === 'employer' ? 'Employer Desk' : 'Employee Desk'} ·{' '}
              {context.plan || 'Standard'} · Page: {context.currentPage}
            </p>
          </div>
        </div>

        {onCloseDrawer && !isInline && (
          <button
            type="button"
            aria-label="Close Help Drawer"
            onClick={() => {
              handleStopSpeaking();
              onCloseDrawer();
            }}
            className="min-w-[40px] min-h-[40px] rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)] flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Visible WhatsApp, Phone & Email Support Options */}
      {isInline && (
        <div className="px-4 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[var(--text-muted)]">Direct Support Channels:</span>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={buildWhatsappThreadLink({
                domain: context.domain,
                phone: normalizeWhatsappPhone(whatsappPhone),
                subject: `${context.currentPage} support`,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--green-fill)] text-[var(--on-green)] font-bold hover:brightness-110 transition-all"
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              WhatsApp (+91 82945 05617)
            </a>
            <a
              href="tel:+918294505617"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] font-semibold hover:bg-[var(--surface-2)] transition-colors"
            >
              <PhoneCall className="w-3.5 h-3.5 text-[var(--blue-text)]" aria-hidden="true" />
              Phone (+91 82945 05617)
            </a>
            <a
              href="mailto:support@goconnect.in?subject=GoConnect%20Employer%20Support"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] font-semibold hover:bg-[var(--surface-2)] transition-colors"
            >
              <Mail className="w-3.5 h-3.5 text-[var(--blue-text)]" aria-hidden="true" />
              support@goconnect.in
            </a>
          </div>
        </div>
      )}

      {/* 5-Tab Bar */}
      <div
        role="tablist"
        aria-label="Support Sections"
        className="px-3 py-2 bg-[var(--surface-2)] border-b border-[var(--border)] grid grid-cols-2 sm:grid-cols-5 gap-1.5"
      >
        {(
          [
            { id: 'chat', label: 'Ask AI', Icon: Bot },
            { id: 'raise', label: 'Raise a Ticket', Icon: Plus },
            {
              id: 'tickets',
              label: `My Tickets (${myTickets.length})`,
              Icon: Ticket,
            },
            {
              id: 'callbacks',
              label: `Callbacks (${myCallbacks.length})`,
              Icon: PhoneCall,
            },
            { id: 'faqs', label: 'FAQs', Icon: BookOpen },
          ] as Array<{ id: HubTab; label: string; Icon: React.ComponentType<{ className?: string }> }>
        ).map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(id)}
              className={`min-h-[44px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                id === 'faqs' ? 'col-span-2 sm:col-span-1' : ''
              } ${
                active
                  ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] shadow-sm'
                  : 'bg-[var(--bg)] text-[var(--text)] border border-[var(--border)] hover:bg-[var(--surface)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

            {/* =============================================================== */}
            {/* TAB 1: In-App AI Support Chat                                   */}
            {/* =============================================================== */}
            {activeTab === 'chat' && (
              <div className="flex-1 flex flex-col min-h-0">
                {/* Language Switcher + WhatsApp Continuity Bar */}
                <div className="px-4 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5">
                    {CHAT_LANGUAGE_OPTIONS.map((opt) => (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => setChatLang(opt.code)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap transition-colors ${
                          chatLang === opt.code
                            ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                            : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        {opt.nativeLabel}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <input
                      type="tel"
                      value={whatsappPhone}
                      onChange={(e) => setWhatsappPhone(e.target.value)}
                      placeholder="WhatsApp # for continuity"
                      aria-label="WhatsApp phone number for shared thread"
                      className="flex-1 sm:w-44 px-2.5 py-1 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                    <a
                      href={buildWhatsappThreadLink({
                        domain: context.domain,
                        phone: normalizeWhatsappPhone(whatsappPhone),
                        subject: `${context.currentPage} support`,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 min-h-[30px] text-[11px] font-bold bg-[var(--green-fill)] text-[var(--on-green)] rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <MessageSquare className="w-3 h-3" aria-hidden="true" />
                      WhatsApp
                    </a>
                  </div>
                </div>

                {/* Human Handoff Banner (Wait Time) */}
                {humanHandoffInfo?.escalated && (
                  <div className="mx-4 mt-3 p-3 rounded-xl bg-[var(--green-tint)] border border-[var(--green-text)]/35 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <Headphones className="w-4 h-4 text-[var(--green-text)] shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-bold text-[var(--text)]">
                          Human Specialist Assigned · Est. Wait ~{humanHandoffInfo.waitMinutes} mins
                        </p>
                        <p className="text-[var(--text-muted)]">{humanHandoffInfo.reason}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick-Action Chips per Domain */}
                <div className="px-4 pt-3 pb-1 flex flex-wrap gap-1.5">
                  {QUICK_ACTIONS_BY_DOMAIN[context.domain].map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={chatTyping}
                      onClick={() => void handleSendChatMessage(chip.prompt)}
                      className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/25 hover:brightness-95 text-left"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                {/* Messages Feed */}
                <div ref={chatScrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                  {currentChatMessages.length === 0 && (
                    <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[var(--blue-text)]">
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                        <span>Multilingual AI Support Ready</span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                        Ask in English, हिन्दी, मराठी, ગુજરાતી, தமிழ், or ಕನ್ನಡ — by typing, speaking,
                        or uploading a screenshot. I can search guides, check your plan &amp; tickets,
                        file a routed ticket, or book a callback.
                      </p>
                    </div>
                  )}

                  {currentChatMessages.map((msg) => {
                    const isUser = msg.sender === 'user';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs space-y-2 border ${
                            isUser
                              ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                              : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3 text-[10px] opacity-85">
                            <span className="font-bold">{msg.senderName}</span>
                            {msg.channel === 'whatsapp' && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--green-tint)] text-[var(--green-text)] font-bold">
                                WhatsApp Synced
                              </span>
                            )}
                          </div>

                          {msg.attachmentDataUrl && (
                            <img
                              src={msg.attachmentDataUrl}
                              alt={msg.attachmentName || 'Uploaded screenshot'}
                              className="max-h-40 rounded-lg border border-white/20 object-contain"
                            />
                          )}

                          <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>

                          {!isUser && (
                            <div className="pt-1 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label="Helpful answer"
                                  onClick={() => void handleVoteAiMessage(msg, 'up')}
                                  className={`p-1.5 rounded-lg border transition-colors ${
                                    msg.feedbackVote === 'up'
                                      ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/40'
                                      : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-2)]'
                                  }`}
                                >
                                  <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Not helpful"
                                  onClick={() => void handleVoteAiMessage(msg, 'down')}
                                  className={`p-1.5 rounded-lg border transition-colors ${
                                    msg.feedbackVote === 'down'
                                      ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/40'
                                      : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-2)]'
                                  }`}
                                >
                                  <ThumbsDown className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={speakingMessageId === msg.id ? 'Stop reading' : 'Read aloud'}
                                  onClick={() => handleSpeakText(msg.id, msg.text, msg.language)}
                                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                                >
                                  {speakingMessageId === msg.id ? (
                                    <VolumeX className="w-3.5 h-3.5 text-[var(--blue-text)]" aria-hidden="true" />
                                  ) : (
                                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  )}
                                </button>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTicketSubject(msg.text.slice(0, 80));
                                    setActiveTab('raise');
                                  }}
                                  className="px-2 py-1 text-[11px] font-bold rounded-md bg-[var(--surface-2)] text-[var(--blue-text)] border border-[var(--border)] hover:brightness-95"
                                >
                                  Raise a ticket
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setActiveTab('callbacks')}
                                  className="px-2 py-1 text-[11px] font-bold rounded-md bg-[var(--green-tint)] text-[var(--green-text)] border border-[var(--green-text)]/30 hover:brightness-95"
                                >
                                  Call me back
                                </button>
                              </div>
                            </div>
                          )}

                          {!isUser && msg.lowConfidence && (
                            <div className="p-2 rounded-lg bg-[var(--amber-tint)] border border-[var(--amber)]/35 flex items-center justify-between gap-2 text-[11px]">
                              <span className="text-[var(--text)] font-medium">
                                Need a human check in your language?
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTab('callbacks')}
                                className="px-2 py-1 rounded bg-[var(--amber)] text-white font-bold shrink-0"
                              >
                                Language Callback
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {chatTyping && (
                    <div className="flex items-start">
                      <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] inline-flex items-center gap-2 text-xs text-[var(--text-muted)]">
                        <span className="inline-flex gap-1" aria-hidden="true">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--blue-fill)] animate-bounce" />
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--blue-fill)] animate-bounce [animation-delay:120ms]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--blue-fill)] animate-bounce [animation-delay:240ms]" />
                        </span>
                        <span>Checking knowledge base &amp; account...</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Chat Composer */}
                <div className="p-3 bg-[var(--surface)] border-t border-[var(--border)] space-y-2">
                  {chatError && (
                    <div className="px-3 py-2 rounded-lg bg-[var(--danger-tint)] border border-[var(--danger)]/35 text-xs text-[var(--danger)] flex items-center justify-between gap-2">
                      <span>{chatError}</span>
                      <button type="button" onClick={() => setChatError(null)}>
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {chatAttachment && (
                    <div className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[var(--text)]">
                        Screenshot ready: {chatAttachment.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setChatAttachment(null)}
                        className="text-[var(--danger)] font-bold"
                      >
                        Remove
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSendChatMessage();
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <label
                      title="Upload screenshot (PNG/JPEG/WebP, max 2MB)"
                      className="min-w-[42px] min-h-[42px] rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <ImagePlus className="w-4 h-4" aria-hidden="true" />
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleChatScreenshotSelect}
                        className="sr-only"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => void handleToggleVoiceInput('chat')}
                      aria-label={recordingFor === 'chat' ? 'Stop voice recording' : 'Speak support question'}
                      className={`min-w-[42px] min-h-[42px] rounded-xl border flex items-center justify-center shrink-0 ${
                        recordingFor === 'chat'
                          ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]'
                          : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      {recordingFor === 'chat' ? (
                        <MicOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Mic className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>

                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Ask in any language or describe your issue..."
                      className="flex-1 min-h-[42px] px-3 py-2 text-xs sm:text-sm border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                    />

                    <button
                      type="submit"
                      disabled={chatTyping || (!chatInput.trim() && !chatAttachment)}
                      aria-label="Send message"
                      className="min-w-[44px] min-h-[42px] px-3.5 rounded-xl bg-[var(--blue-fill)] text-[var(--on-blue)] hover:brightness-110 disabled:opacity-50 inline-flex items-center justify-center"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* =============================================================== */}
            {/* TAB 2: Raise Ticket Form (Auto-Routed + Context + Attachments)  */}
            {/* =============================================================== */}
            {activeTab === 'raise' && (
              <form onSubmit={handleSubmitTicket} className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--text)]">Smart Desk Routing</span>
                    <span
                      className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                        isPayingEmployer
                          ? 'bg-[var(--green-tint)] text-[var(--green-text)]'
                          : 'bg-[var(--blue-tint)] text-[var(--blue-text)]'
                      }`}
                    >
                      {isPayingEmployer ? 'Priority Paid Employer SLA' : `${routingPreview.priority} SLA`}
                    </span>
                  </div>
                  <p className="text-[var(--text-muted)]">
                    Routed to <strong className="text-[var(--text)]">{DESK_LABELS[routingPreview.routingDesk]}</strong> · Target response within{' '}
                    <strong className="text-[var(--text)] tabular-nums">{routingPreview.slaHours}h</strong>
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Auto-context: {context.role} · Page `{context.currentPage}` · Plan `{context.plan}`
                    {context.lastError ? ` · Error captured` : ''}
                  </p>
                </div>

                {ticketAttachmentErr && (
                  <div className="p-3 rounded-lg bg-[var(--danger-tint)] border border-[var(--danger)]/35 text-xs text-[var(--danger)]">
                    {ticketAttachmentErr}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Category</label>
                    <select
                      value={ticketCategory}
                      onChange={(e) => setTicketCategory(e.target.value as TicketCategory)}
                      className="w-full min-h-[42px] px-3 py-2 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">
                      WhatsApp Phone (Thread Link)
                    </label>
                    <input
                      type="tel"
                      value={whatsappPhone}
                      onChange={(e) => setWhatsappPhone(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full min-h-[42px] px-3 py-2 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>
                </div>

                <div className="text-xs">
                  <label className="block font-semibold text-[var(--text)] mb-1">Subject</label>
                  <input
                    type="text"
                    required
                    value={ticketSubject}
                    onChange={(e) => setTicketSubject(e.target.value)}
                    placeholder="Short summary of what happened"
                    className="w-full min-h-[42px] px-3 py-2 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>

                <div className="text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-[var(--text)]">
                      Description (Type or Voice)
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleToggleVoiceInput('ticket')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                        recordingFor === 'ticket'
                          ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]'
                          : 'bg-[var(--surface)] text-[var(--blue-text)] border-[var(--border)]'
                      }`}
                    >
                      {recordingFor === 'ticket' ? (
                        <>
                          <MicOff className="w-3.5 h-3.5" aria-hidden="true" /> Stop Recording
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5" aria-hidden="true" /> Dictate by Voice
                        </>
                      )}
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    required
                    value={ticketDescription}
                    onChange={(e) => setTicketDescription(e.target.value)}
                    placeholder="Explain steps, transaction/job ID, or speak using the mic button..."
                    className="w-full px-3 py-2 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>

                <div className="text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--text)]">
                      Screenshots (PNG/JPEG/WebP, max 2 MB, up to 2)
                    </span>
                    <label className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold cursor-pointer hover:bg-[var(--surface-2)]">
                      Attach Image
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleTicketFileSelect}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {ticketAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {ticketAttachments.map((att, idx) => (
                        <div
                          key={`${att.name}-${idx}`}
                          className="p-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] flex items-center gap-2"
                        >
                          <img
                            src={att.dataUrl}
                            alt={att.name}
                            className="w-10 h-10 rounded object-cover"
                          />
                          <span className="max-w-[120px] truncate">{att.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setTicketAttachments((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-[var(--danger)] font-bold"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submittingTicket}
                  className="w-full min-h-[46px] rounded-xl bg-[var(--green-fill)] text-[var(--on-green)] text-sm font-bold hover:brightness-110 disabled:opacity-60"
                >
                  {submittingTicket ? 'Submitting Routed Ticket...' : 'Submit Support Ticket'}
                </button>
              </form>
            )}

            {/* =============================================================== */}
            {/* TAB 3: My Tickets (Timeline, WhatsApp Thread, Reopen, Rating)   */}
            {/* =============================================================== */}
            {activeTab === 'tickets' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {ticketNotice && (
                  <div className="p-3 rounded-xl bg-[var(--green-tint)] border border-[var(--green-text)]/35 text-xs text-[var(--text)] flex items-center justify-between gap-2">
                    <span>{ticketNotice}</span>
                    <button type="button" onClick={() => setTicketNotice(null)}>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {myTickets.length === 0 ? (
                  <div className="p-8 text-center bg-[var(--surface)] border border-[var(--border)] rounded-xl space-y-3">
                    <Ticket className="w-8 h-8 text-[var(--text-muted)] mx-auto" aria-hidden="true" />
                    <p className="text-sm font-bold text-[var(--text)]">No support tickets yet</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Need help with verification, credits, or replacement? Raise a routed ticket anytime.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('raise')}
                      className="px-4 py-2 min-h-[40px] rounded-xl bg-[var(--blue-fill)] text-[var(--on-blue)] text-xs font-bold"
                    >
                      Raise a Ticket
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {myTickets.map((t) => {
                        const active = selectedTicket?.id === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSelectedTicketId(t.id)}
                            className={`px-3 py-2 rounded-xl border text-left shrink-0 min-w-[170px] ${
                              active
                                ? 'bg-[var(--blue-tint)] border-[var(--blue-text)]'
                                : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-mono font-bold text-[var(--blue-text)]">
                                {t.ticketCode}
                              </span>
                              <span className="capitalize font-semibold text-[var(--text-muted)]">
                                {t.status.replace('_', ' ')}
                              </span>
                            </div>
                            <p className="text-xs font-bold text-[var(--text)] truncate mt-0.5">
                              {t.subject}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {selectedTicket && (
                      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono font-bold text-[var(--blue-text)]">
                                {selectedTicket.ticketCode}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)] font-semibold text-[var(--text)]">
                                {DESK_LABELS[selectedTicket.routingDesk]}
                              </span>
                              <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                                {formatSlaCountdown(selectedTicket, nowMs).label}
                              </span>
                            </div>
                            <h3 className="font-display text-sm font-bold text-[var(--text)] mt-1">
                              {selectedTicket.subject}
                            </h3>
                          </div>

                          <div className="flex items-center gap-2">
                            {selectedTicket.status === 'resolved' && (
                              <button
                                type="button"
                                onClick={() => void handleReopenTicket(selectedTicket)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/35 text-xs font-bold"
                              >
                                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                Reopen
                              </button>
                            )}
                            <a
                              href={buildWhatsappThreadLink({
                                ticketCode: selectedTicket.ticketCode,
                                domain: selectedTicket.domain,
                                phone: selectedTicket.whatsappPhone,
                                subject: selectedTicket.subject,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--green-fill)] text-[var(--on-green)] text-xs font-bold"
                            >
                              WhatsApp Thread
                            </a>
                          </div>
                        </div>

                        {/* 4-Step Status Timeline */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-1.5 pt-1">
                          {TIMELINE_STEPS.map((step, idx) => {
                            const activeIdx = TIMELINE_STEPS.findIndex(
                              (s) => s.key === selectedTicket.status
                            );
                            const reached = idx <= activeIdx;
                            return (
                              <div key={step.key} className="space-y-1">
                                <div
                                  className={`h-2 rounded-full ${
                                    reached ? 'bg-[var(--green-fill)]' : 'bg-[var(--border)]'
                                  }`}
                                />
                                <p
                                  className={`text-[11px] font-semibold ${
                                    reached ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'
                                  }`}
                                >
                                  {step.label}
                                </p>
                              </div>
                            );
                          })}
                        </div>

                        {/* One-Tap Feedback when Ticket Closes */}
                        {selectedTicket.status === 'resolved' && (
                          <div className="p-3 rounded-xl bg-[var(--green-tint)] border border-[var(--green-text)]/35 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[var(--text)]">
                              {selectedTicket.feedbackRating > 0
                                ? `Thanks! You rated this resolution ${selectedTicket.feedbackRating}/5.`
                                : 'Ticket closed — tap to rate how we helped:'}
                            </span>
                            <div className="flex items-center gap-1">
                              {[1, 2, 3, 4, 5].map((score) => (
                                <button
                                  key={score}
                                  type="button"
                                  aria-label={`Rate ${score} out of 5`}
                                  onClick={() => void handleRateClosedTicket(selectedTicket, score)}
                                  className={`min-w-[32px] min-h-[32px] rounded-lg border flex items-center justify-center font-bold ${
                                    selectedTicket.feedbackRating >= score
                                      ? 'bg-[var(--amber)] text-white border-[var(--amber)]'
                                      : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--border)]'
                                  }`}
                                >
                                  <Star className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <p className="text-xs text-[var(--text-muted)] whitespace-pre-wrap bg-[var(--bg)] p-3 rounded-lg border border-[var(--border)]">
                          {selectedTicket.description}
                        </p>

                        {/* Shared Ticket / WhatsApp Thread */}
                        <div className="space-y-2 max-h-52 overflow-y-auto">
                          {selectedTicketMessages.map((m) => (
                            <div
                              key={m.id}
                              className={`p-2.5 rounded-lg border text-xs ${
                                m.sender === 'agent'
                                  ? 'bg-[var(--blue-tint)] border-[var(--blue-text)]/30'
                                  : 'bg-[var(--bg)] border-[var(--border)]'
                              }`}
                            >
                              <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] mb-0.5">
                                <span className="font-bold text-[var(--text)]">{m.senderName}</span>
                                <span>{m.channel === 'whatsapp' ? 'WhatsApp Linked' : 'In-App'}</span>
                              </div>
                              <p className="text-[var(--text)] whitespace-pre-wrap">{m.text}</p>
                            </div>
                          ))}
                        </div>

                        <form onSubmit={handleSendTicketThreadReply} className="flex gap-2">
                          <input
                            type="text"
                            value={ticketThreadReply}
                            onChange={(e) => setTicketThreadReply(e.target.value)}
                            placeholder="Reply on this ticket or WhatsApp thread..."
                            className="flex-1 min-h-[40px] px-3 py-1.5 text-xs border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                          />
                          <button
                            type="submit"
                            disabled={sendingTicketReply || !ticketThreadReply.trim()}
                            className="px-3.5 min-h-[40px] rounded-xl bg-[var(--blue-fill)] text-[var(--on-blue)] text-xs font-bold disabled:opacity-50"
                          >
                            Reply
                          </button>
                        </form>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* =============================================================== */}
            {/* TAB 4: Callback Slot Picker & My Callbacks                      */}
            {/* =============================================================== */}
            {activeTab === 'callbacks' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                <form
                  onSubmit={handleBookCallback}
                  className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-[var(--green-text)]" aria-hidden="true" />
                    <h3 className="font-display text-sm font-bold text-[var(--text)]">
                      Book a Language-Matched Callback
                    </h3>
                  </div>

                  {cbNotice && (
                    <div className="p-2.5 rounded-lg bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 text-[var(--text)]">
                      {cbNotice}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[var(--text)] mb-1">Date</label>
                      <select
                        value={cbDate}
                        onChange={(e) => setCbDate(e.target.value)}
                        className="w-full min-h-[40px] px-2.5 py-1.5 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                      >
                        {dateOptions.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--text)] mb-1">Time Slot</label>
                      <select
                        value={cbSlot}
                        onChange={(e) => setCbSlot(e.target.value)}
                        className="w-full min-h-[40px] px-2.5 py-1.5 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                      >
                        {CALLBACK_TIME_SLOTS.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--text)] mb-1">
                        Agent Language
                      </label>
                      <select
                        value={cbLang}
                        onChange={(e) => setCbLang(e.target.value)}
                        className="w-full min-h-[40px] px-2.5 py-1.5 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                      >
                        {CHAT_LANGUAGE_OPTIONS.filter((o) => o.code !== 'auto').map((o) => (
                          <option key={o.code} value={o.code}>
                            {o.nativeLabel} ({o.englishLabel})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--text)] mb-1">
                        Mobile Number
                      </label>
                      <input
                        type="tel"
                        required
                        value={cbPhone}
                        onChange={(e) => setCbPhone(e.target.value)}
                        placeholder="+91 98XXXXXXXX"
                        className="w-full min-h-[40px] px-2.5 py-1.5 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Topic</label>
                    <input
                      type="text"
                      value={cbTopic}
                      onChange={(e) => setCbTopic(e.target.value)}
                      placeholder="e.g. KYC approval, GST billing, 30-day replacement"
                      className="w-full min-h-[40px] px-2.5 py-1.5 border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingCb}
                    className="w-full min-h-[44px] rounded-xl bg-[var(--green-fill)] text-[var(--on-green)] font-bold hover:brightness-110 disabled:opacity-60"
                  >
                    {submittingCb ? 'Booking Slot...' : 'Confirm Callback Slot'}
                  </button>
                </form>

                {/* My Callbacks List */}
                <div className="space-y-2.5">
                  <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    My Callbacks ({myCallbacks.length})
                  </h4>
                  {myCallbacks.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 text-center">
                      No callbacks booked yet.
                    </p>
                  ) : (
                    myCallbacks.map((cb) => {
                      const langLabel =
                        CHAT_LANGUAGE_OPTIONS.find((o) => o.code === cb.preferredLanguage)
                          ?.nativeLabel || cb.preferredLanguage;
                      const isCancelled = cb.status === 'cancelled' || cb.status === 'completed';

                      return (
                        <div
                          key={cb.id}
                          className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-bold text-[var(--text)]">{cb.topic}</p>
                              <p className="text-[var(--text-muted)] tabular-nums mt-0.5">
                                {cb.slotDate} · {cb.slotWindow} · {langLabel} · {cb.phone}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded font-bold capitalize text-[11px] ${
                                cb.status === 'cancelled'
                                  ? 'bg-[var(--danger-tint)] text-[var(--danger)]'
                                  : cb.status === 'completed'
                                    ? 'bg-[var(--green-tint)] text-[var(--green-text)]'
                                    : 'bg-[var(--blue-tint)] text-[var(--blue-text)]'
                              }`}
                            >
                              {cb.status}
                            </span>
                          </div>

                          {!isCancelled && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setReschedulingCbId(reschedulingCbId === cb.id ? null : cb.id);
                                  setReschedDate(cb.slotDate);
                                  setReschedSlot(cb.slotWindow);
                                }}
                                className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] font-semibold hover:bg-[var(--surface-2)]"
                              >
                                Reschedule
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCancelCallback(cb)}
                                className="px-3 py-1.5 rounded-lg border border-[var(--danger)]/35 bg-[var(--danger-tint)] text-[var(--danger)] font-semibold"
                              >
                                Cancel
                              </button>
                            </div>
                          )}

                          {reschedulingCbId === cb.id && (
                            <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
                              <select
                                value={reschedDate}
                                onChange={(e) => setReschedDate(e.target.value)}
                                className="px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
                              >
                                {dateOptions.map((d) => (
                                  <option key={d.value} value={d.value}>
                                    {d.label}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={reschedSlot}
                                onChange={(e) => setReschedSlot(e.target.value)}
                                className="px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
                              >
                                {CALLBACK_TIME_SLOTS.map((slot) => (
                                  <option key={slot} value={slot}>
                                    {slot}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleRescheduleCallback(cb)}
                                className="px-3 py-1.5 rounded-lg bg-[var(--blue-fill)] text-[var(--on-blue)] font-bold"
                              >
                                Save Slot
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
            {/* =============================================================== */}
            {/* TAB 5: FAQs & Knowledge Base                                    */}
            {/* =============================================================== */}
            {activeTab === 'faqs' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={faqQuery}
                    onChange={(e) => setFaqQuery(e.target.value)}
                    placeholder="Search FAQs on billing, credits, verification, or replacements..."
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs sm:text-sm border border-[var(--border)] rounded-xl bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>

                {faqItems.length === 0 ? (
                  <div className="p-8 text-center bg-[var(--surface)] border border-[var(--border)] rounded-xl space-y-2">
                    <BookOpen className="w-7 h-7 text-[var(--text-muted)] mx-auto" aria-hidden="true" />
                    <p className="text-sm font-bold text-[var(--text)]">No matching FAQs found</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Try asking our AI assistant or raise a support ticket directly.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {faqItems.map((art) => {
                      const expanded = expandedFaqId === art.id;
                      return (
                        <div
                          key={art.id}
                          className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden"
                        >
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => setExpandedFaqId(expanded ? null : art.id)}
                            className="w-full px-4 py-3 text-left flex items-start justify-between gap-3 hover:bg-[var(--surface-2)]/60 transition-colors cursor-pointer"
                          >
                            <div className="space-y-1 min-w-0">
                              <span className="inline-block px-2 py-0.5 rounded bg-[var(--blue-tint)] text-[var(--blue-text)] text-[10px] font-bold uppercase">
                                {art.category}
                              </span>
                              <h3 className="text-xs sm:text-sm font-bold text-[var(--text)]">
                                {art.title}
                              </h3>
                              {!expanded && (
                                <p className="text-xs text-[var(--text-muted)] line-clamp-1">
                                  {art.summary}
                                </p>
                              )}
                            </div>
                            {expanded ? (
                              <ChevronUp className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-1" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-1" aria-hidden="true" />
                            )}
                          </button>

                          {expanded && (
                            <div className="px-4 pb-3.5 pt-1 border-t border-[var(--border)] space-y-3 text-xs">
                              <p className="text-[var(--text)] leading-relaxed whitespace-pre-wrap">
                                {art.body}
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveTab('chat');
                                    void handleSendChatMessage(art.title);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] font-bold hover:brightness-95"
                                >
                                  Ask AI about this
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTicketSubject(art.title.slice(0, 120));
                                    setActiveTab('raise');
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] font-semibold hover:bg-[var(--surface-2)]"
                                >
                                  Raise a Ticket
                                </button>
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
    </div>
  );
}

export function SupportHub({
  userId,
  userEmail,
  userName,
  isPayingEmployer,
  context,
  externalOpenRequest,
}: SupportHubProps) {
  const [open, setOpen] = useState(false);
  const [unreadBadge, setUnreadBadge] = useState(0);

  useEffect(() => {
    if (externalOpenRequest) {
      setOpen(true);
    }
  }, [externalOpenRequest]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open]);

  return (
    <>
      {/* Floating Help Launcher Button (Candidate portal only) */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open GoConnect Help, Raise Ticket & AI Support"
        aria-expanded={open}
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-6 right-4 sm:right-6 z-40 hidden md:inline-flex items-center gap-2 px-3.5 sm:px-4 py-3 min-h-[46px] rounded-full bg-[var(--blue-fill)] text-[var(--on-blue)] shadow-lg hover:brightness-110 active:scale-95 transition-all duration-200 border border-white/15 cursor-pointer"
      >
        <HelpCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span className="text-sm font-bold whitespace-nowrap">Help &amp; Tickets</span>
        {unreadBadge > 0 && (
          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--green-fill)] text-[var(--on-green)] text-[11px] font-bold inline-flex items-center justify-center tabular-nums">
            {unreadBadge > 99 ? '99+' : unreadBadge}
          </span>
        )}
      </button>

      {/* Support Hub Drawer (always mounted listener via SupportWorkspacePanel when open) */}
      <div
        role="dialog"
        aria-modal={open ? 'true' : undefined}
        aria-label="GoConnect Support & AI Help Center"
        className={
          open
            ? 'fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-end sm:p-4'
            : 'hidden'
        }
        onClick={(e) => {
          if (e.target === e.currentTarget) setOpen(false);
        }}
      >
        <SupportWorkspacePanel
          mode="drawer"
          isOpen={open}
          onCloseDrawer={() => setOpen(false)}
          onUnreadBadgeChange={setUnreadBadge}
          userId={userId}
          userEmail={userEmail}
          userName={userName}
          isPayingEmployer={isPayingEmployer}
          context={context}
          externalOpenRequest={externalOpenRequest}
        />
      </div>
    </>
  );
}
