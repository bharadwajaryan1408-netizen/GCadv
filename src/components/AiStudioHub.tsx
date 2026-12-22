import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  FileSearch,
  FileText,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Scale,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { getAuthHeaders } from '../lib/firebase';
import { getAiHubCopy, SupportedLanguage } from '../lib/i18n';
import { getApplicationDisplayName, getPublicCandidateName } from '../lib/matchScore';
import { ActiveWorkspaceRole, DigitalResume, JobApplication, JobPost, ReplacementClaim } from '../types/hiring';

type AiToolSection = 'chat' | 'decisions' | 'translate' | 'embed' | 'docs';

interface AiStudioHubProps {
  role: ActiveWorkspaceRole;
  userName: string;
  jobs: JobPost[];
  resumes?: DigitalResume[];
  applications?: JobApplication[];
  replacements?: ReplacementClaim[];
  initialSection?: AiToolSection;
  initialPrompt?: string;
  autoSendInitialPrompt?: boolean;
  language?: SupportedLanguage;
  onBack?: () => void;
  backLabel?: string;
  headerTitle?: string;
  headerSubtitle?: string;
}

interface DecisionNoulAnswer {
  type: 'noul';
  noul: number;
  confidence: number;
}

interface DecisionChoiceAnswer {
  type: 'choice';
  choice: string;
  confidence: number;
  probabilities: Record<string, number>;
}

interface DecisionScoreAnswer {
  type: 'score';
  score: number;
  confidence: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
}

type DecisionAnswer = DecisionNoulAnswer | DecisionChoiceAnswer | DecisionScoreAnswer;

interface ChatMessageItem {
  role: 'user' | 'model';
  text: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

const TARGET_LANGUAGES = [
  { code: 'hi', label: 'Hindi (हिन्दी)' },
  { code: 'en', label: 'English' },
  { code: 'ta', label: 'Tamil (தமிழ்)' },
  { code: 'te', label: 'Telugu (తెలుగు)' },
  { code: 'mr', label: 'Marathi (मराठी)' },
  { code: 'bn', label: 'Bengali (বাংলা)' },
  { code: 'kn', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'gu', label: 'Gujarati (ગુજરાતી)' },
  { code: 'pa', label: 'Punjabi (ਪੰਜਾਬੀ)' },
  { code: 'es', label: 'Spanish (Español)' },
  { code: 'ar', label: 'Arabic (العربية)' },
];

function float32ToPcm16Base64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm24ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(bytes.length / 2);
  const float32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

function downsampleFloat32(
  buffer: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (!sourceRate || sourceRate === targetRate) return buffer;
  const ratio = sourceRate / targetRate;
  const newLength = Math.max(1, Math.round(buffer.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(buffer.length, Math.floor((i + 1) * ratio));
    if (end <= start) {
      result[i] = buffer[Math.min(start, buffer.length - 1)] ?? 0;
    } else {
      let sum = 0;
      for (let j = start; j < end; j++) {
        sum += buffer[j];
      }
      result[i] = sum / (end - start);
    }
  }
  return result;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function inferEmbedMediaMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function inferDocumentMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.docx'))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (lower.endsWith('.xlsx'))
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.ppt')) return 'application/vnd.ms-powerpoint';
  if (lower.endsWith('.pptx'))
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'text/plain';
}

async function parseApiResponse<T = Record<string, any>>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      res.ok ? 'Received an unexpected non-JSON response from the server.' : `Server error (HTTP ${res.status}).`
    );
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function AiStudioHub({
  role,
  userName,
  jobs,
  resumes = [],
  applications = [],
  replacements = [],
  initialSection = 'chat',
  initialPrompt,
  autoSendInitialPrompt = false,
  language = 'en',
  onBack,
  backLabel = 'Back',
  headerTitle = 'GoConnect AI Tools',
  headerSubtitle = 'Assistant chat, calibrated scoring & routing, live speech translation, multimodal search, and document analysis.',
}: AiStudioHubProps) {
  const safeInitialSection: AiToolSection =
    role === 'candidate' && initialSection === 'decisions' ? 'chat' : initialSection;
  const [section, setSection] = useState<AiToolSection>(safeInitialSection);
  const aiCopy = getAiHubCopy(language);

  // 1. Chatbot state
  const [chatModel, setChatModel] = useState<'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'>(
    'gemini-4-hydrogen'
  );
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([
    {
      role: 'model',
      text: `${aiCopy.greetingPrefix} ${userName}! ${aiCopy.greetingSuffix}`,
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef('');
  chatInputRef.current = chatInput;
  const lastDispatchedPromptRef = useRef<string | null>(null);

  // 1b. Chatbot voice command & speech recognition state
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>(
    language === 'hi' ? 'hi-IN' : 'en-IN'
  );
  const [voiceAutoSend, setVoiceAutoSend] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'listening' | 'recording' | 'transcribing'>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);

  const voiceRecognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const voiceMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceCancelledRef = useRef(false);
  const voiceFallbackToRecorderRef = useRef(false);
  const voiceAutoSendRef = useRef(voiceAutoSend);
  voiceAutoSendRef.current = voiceAutoSend;
  const voiceLangRef = useRef(voiceLang);
  voiceLangRef.current = voiceLang;

  // 2. Decisions API state
  const [decisionPreset, setDecisionPreset] = useState<
    'candidate_screening' | 'claim_triage' | 'custom'
  >(role === 'admin' ? 'claim_triage' : 'candidate_screening');
  const [decisionInput, setDecisionInput] = useState('');
  const [customYesNo, setCustomYesNo] = useState('Does this worker qualify for night-shift CNC operation?');
  const [customChoiceQ, setCustomChoiceQ] = useState('Which safety training tier should be assigned?');
  const [customChoiceOptionsInput, setCustomChoiceOptionsInput] = useState(
    'Standard induction, Hands-on safety refresher, Advanced certification, Manual supervisor review'
  );
  const [customScoreQ, setCustomScoreQ] = useState('Rate readiness from 0 (not ready) to 3 (site-ready).');
  const [customScoreLevelsInput, setCustomScoreLevelsInput] = useState(
    '0 - Not ready, 1 - Needs training, 2 - Qualified under supervision, 3 - Fully site-ready'
  );
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionAnswers, setDecisionAnswers] = useState<Record<string, DecisionAnswer> | null>(null);

  // 3. Live Speech Translation state
  const [targetLang, setTargetLang] = useState('hi');
  const [voiceName, setVoiceName] = useState('');
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'active'>('idle');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [inputTranscriptText, setInputTranscriptText] = useState('');
  const [outputTranscriptText, setOutputTranscriptText] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeAudioNodesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const liveReadyRef = useRef<boolean>(false);
  const liveAttemptIdRef = useRef<number>(0);
  const liveStatusRef = useRef<'idle' | 'connecting' | 'active'>('idle');
  liveStatusRef.current = liveStatus;

  // 4. Multimodal Embeddings Search state
  const [embedTarget, setEmbedTarget] = useState<'jobs' | 'resumes'>(
    role === 'candidate' ? 'jobs' : 'resumes'
  );
  const [embedQuery, setEmbedQuery] = useState('');
  const [embedMediaFile, setEmbedMediaFile] = useState<File | null>(null);
  const [embedBusy, setEmbedBusy] = useState(false);
  const [embedError, setEmbedError] = useState<string | null>(null);
  const [embedResults, setEmbedResults] = useState<
    Array<{ id: string; title: string; summary: string; similarity: number; matchPercent: number }>
  >([]);

  // 5. Document Analyzer state
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docQuestion, setDocQuestion] = useState(
    'Summarize this document, extract worker/company credentials, dates, wage figures, and verification checks.'
  );
  const [docBusy, setDocBusy] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docAnalysis, setDocAnalysis] = useState<{
    fileName: string;
    summary: string;
    answer: string;
    keyDetails: Array<{ label: string; value: string }>;
    actionItems: string[];
  } | null>(null);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, chatBusy]);

  const clearQueuedOutputAudio = () => {
    activeAudioNodesRef.current.forEach((node) => {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    });
    activeAudioNodesRef.current.clear();
    if (outputCtxRef.current) {
      nextPlayTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextPlayTimeRef.current = 0;
    }
  };

  // Cleanup live translation on unmount or stop
  const stopLiveTranslation = () => {
    liveAttemptIdRef.current += 1;
    liveReadyRef.current = false;
    clearQueuedOutputAudio();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      ws.onopen = null;
      try {
        ws.close();
      } catch {
        // Ignore
      }
    }
    nextPlayTimeRef.current = 0;
    setLiveStatus('idle');
  };

  const stopChatVoice = (cancelTranscription = true) => {
    if (cancelTranscription) {
      voiceCancelledRef.current = true;
    }
    if (voiceRecognitionRef.current) {
      const rec = voiceRecognitionRef.current;
      voiceRecognitionRef.current = null;
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Ignore abort errors
      }
    }
    if (voiceMediaRecorderRef.current) {
      const recorder = voiceMediaRecorderRef.current;
      voiceMediaRecorderRef.current = null;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore stop errors
        }
      }
    }
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
    }
    setInterimTranscript('');
    setVoiceStatus('idle');
  };

  useEffect(() => {
    if (section !== 'chat') {
      stopChatVoice(true);
    }
  }, [section]);

  useEffect(() => {
    setVoiceLang(language === 'hi' ? 'hi-IN' : 'en-IN');
  }, [language]);

  useEffect(() => {
    const nextSection: AiToolSection =
      role === 'candidate' && initialSection === 'decisions' ? 'chat' : initialSection;
    setSection(nextSection);
  }, [initialSection, role]);

  useEffect(() => {
    return () => {
      stopLiveTranslation();
      stopChatVoice(true);
    };
  }, []);

  // Starter prompts for Chatbot
  const chatStarters = useMemo(() => {
    if (role === 'employer') {
      return [
        'Write a clear shift checklist for hiring a Forklift Operator.',
        'What interview questions verify an Industrial Electrician’s safety knowledge?',
        'Explain how GoConnect’s 30-day free replacement guarantee works.',
      ];
    }
    if (role === 'admin') {
      return [
        'Draft an admin audit checklist for reviewing Trade Certificate documents.',
        'Summarize best practices to reduce early 30-day worker attrition.',
        'How should we triage urgent safety mismatch replacement claims?',
      ];
    }
    return [
      'How can I make my Digital Resume stand out to verified factories?',
      'Prepare 5 trade interview questions for a CNC Machine Operator.',
      'Compare hourly vs monthly wage benefits like PF and ESIC.',
    ];
  }, [role]);

  // --------------------------------------------------------------------------
  // Handlers
  // --------------------------------------------------------------------------
  const handleSendChat = async (textOverride?: string) => {
    const outgoing = (textOverride ?? chatInput).trim();
    if (!outgoing || chatBusy) return;
    if (voiceStatus === 'listening' || voiceStatus === 'recording') {
      stopChatVoice(true);
    }

    const prevHistory = [...chatMessages];
    setChatMessages((prev) => [...prev, { role: 'user', text: outgoing }]);
    if (!textOverride) setChatInput('');
    setChatError(null);
    setVoiceFeedback(null);
    setChatBusy(true);

    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: chatModel,
          portalRole: role,
          history: prevHistory,
          message: outgoing,
        }),
      });
      const data = await parseApiResponse<{ reply?: string; error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Chat request failed.');
      }
      setChatMessages((prev) => [...prev, { role: 'model', text: data.reply || '' }]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to reach Gemini chat.');
    } finally {
      setChatBusy(false);
    }
  };

  useEffect(() => {
    const trimmed = initialPrompt?.trim();
    if (!trimmed || lastDispatchedPromptRef.current === trimmed) return;
    lastDispatchedPromptRef.current = trimmed;
    setSection('chat');
    if (autoSendInitialPrompt) {
      void handleSendChat(trimmed);
    } else {
      setChatInput(trimmed);
    }
  }, [initialPrompt, autoSendInitialPrompt]);

  const applyVoiceTranscript = (rawTranscript: string) => {
    const cleaned = rawTranscript.trim();
    if (!cleaned) return;

    const normalized = cleaned.toLowerCase().replace(/[.!?।]+$/g, '').trim();

    if (
      normalized === 'clear chat' ||
      normalized === 'reset chat' ||
      normalized === 'clear conversation'
    ) {
      setChatMessages([
        {
          role: 'model',
          text: `Conversation cleared. How can I help you in the ${role} portal today?`,
        },
      ]);
      setChatInput('');
      setVoiceFeedback('Chat cleared via voice command.');
      return;
    }

    if (normalized === 'stop listening' || normalized === 'cancel voice' || normalized === 'cancel') {
      setVoiceFeedback('Voice input stopped.');
      return;
    }

    if (
      normalized === 'use fast model' ||
      normalized === 'switch to fast model' ||
      normalized === 'use flash lite' ||
      normalized === 'switch to flash lite'
    ) {
      setChatModel('gemini-3.5-flash-lite');
      setVoiceFeedback('Switched assistant to Gemini 3.5 Flash Lite.');
      return;
    }

    if (
      normalized === 'use balanced model' ||
      normalized === 'switch to balanced model' ||
      normalized === 'use hydrogen' ||
      normalized === 'switch to hydrogen'
    ) {
      setChatModel('gemini-4-hydrogen');
      setVoiceFeedback('Switched assistant to Gemini 4 Hydrogen.');
      return;
    }

    if (normalized === 'switch to hindi' || normalized === 'hindi mode') {
      setVoiceLang('hi-IN');
      setVoiceFeedback('Voice recognition set to Hindi (hi-IN).');
      return;
    }

    if (normalized === 'switch to english' || normalized === 'english mode') {
      setVoiceLang('en-IN');
      setVoiceFeedback('Voice recognition set to English (en-IN).');
      return;
    }

    if (
      normalized === 'send' ||
      normalized === 'send message' ||
      normalized === 'send it' ||
      normalized === 'submit'
    ) {
      const existing = chatInputRef.current.trim();
      if (existing) {
        setChatInput('');
        void handleSendChat(existing);
      } else {
        setVoiceFeedback('Say a message first before saying "send message".');
      }
      return;
    }

    // Support trailing voice command like "... send message"
    const trailingSendMatch = cleaned.match(/^(.*?)\s+(?:send message|send now|submit message)[.!?]*$/i);
    if (trailingSendMatch && trailingSendMatch[1].trim()) {
      const existing = chatInputRef.current.trim();
      const combined = existing
        ? `${existing} ${trailingSendMatch[1].trim()}`
        : trailingSendMatch[1].trim();
      setChatInput('');
      void handleSendChat(combined);
      return;
    }

    const existing = chatInputRef.current.trim();
    const combined = existing ? `${existing} ${cleaned}` : cleaned;

    if (voiceAutoSendRef.current) {
      setChatInput('');
      void handleSendChat(combined);
    } else {
      setChatInput(combined);
      setVoiceFeedback('Voice text added. Review or press Send.');
    }
  };

  const startRecorderVoiceFallback = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Voice recognition is not supported in this browser.');
      setVoiceStatus('idle');
      return;
    }

    voiceCancelledRef.current = false;
    setVoiceError(null);
    setVoiceFeedback(null);
    setInterimTranscript('');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (voiceCancelledRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];

      const preferredMimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime = preferredMimes.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      voiceMediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          voiceChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        if (voiceStreamRef.current) {
          voiceStreamRef.current.getTracks().forEach((t) => t.stop());
          voiceStreamRef.current = null;
        }
        voiceMediaRecorderRef.current = null;

        const chunks = voiceChunksRef.current;
        voiceChunksRef.current = [];

        if (voiceCancelledRef.current || chunks.length === 0) {
          setVoiceStatus('idle');
          return;
        }

        const blobType = recorder.mimeType || chosenMime || 'audio/webm';
        const audioBlob = new Blob(chunks, { type: blobType });
        if (audioBlob.size < 400) {
          setVoiceStatus('idle');
          setVoiceError('Recording was too short. Hold and speak clearly, then tap Stop.');
          return;
        }

        setVoiceStatus('transcribing');
        try {
          const audioBase64 = await blobToBase64(audioBlob);
          const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
          const res = await fetch('/api/ai/transcribe', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              audioBase64,
              mimeType: blobType,
              languageCode: voiceLangRef.current,
            }),
          });
          const data = await parseApiResponse<{ transcript?: string; error?: string }>(res);
          if (!res.ok) {
            throw new Error(data.error || 'Voice transcription failed.');
          }
          if (data.transcript?.trim()) {
            applyVoiceTranscript(data.transcript);
          } else {
            setVoiceError('Could not hear any speech. Please try again.');
          }
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
        } finally {
          setVoiceStatus('idle');
        }
      };

      recorder.start();
      setVoiceStatus('recording');
    } catch (err) {
      const msg =
        err instanceof Error && /permission|denied|notallowed/i.test(err.message)
          ? 'Microphone access was denied. Please allow mic access in your browser.'
          : err instanceof Error
            ? err.message
            : 'Unable to access microphone.';
      setVoiceError(msg);
      setVoiceStatus('idle');
    }
  };

  const handleToggleVoiceInput = () => {
    if (voiceStatus === 'listening') {
      if (voiceRecognitionRef.current) {
        try {
          voiceRecognitionRef.current.stop();
        } catch {
          stopChatVoice(true);
        }
      } else {
        stopChatVoice(true);
      }
      return;
    }

    if (voiceStatus === 'recording') {
      voiceCancelledRef.current = false;
      if (voiceMediaRecorderRef.current && voiceMediaRecorderRef.current.state !== 'inactive') {
        voiceMediaRecorderRef.current.stop();
      } else {
        stopChatVoice(true);
      }
      return;
    }

    if (chatBusy || voiceStatus === 'transcribing') return;

    setVoiceError(null);
    setVoiceFeedback(null);
    setInterimTranscript('');

    const SpeechRecognitionCtor = !voiceFallbackToRecorderRef.current
      ? getSpeechRecognitionCtor()
      : null;

    if (!SpeechRecognitionCtor) {
      void startRecorderVoiceFallback();
      return;
    }

    try {
      voiceCancelledRef.current = false;
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = voiceLang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let finalCaptured = '';
      let fallbackTriggered = false;

      recognition.onstart = () => {
        setVoiceStatus('listening');
      };

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript || '';
          if (result.isFinal) {
            finalCaptured += `${finalCaptured ? ' ' : ''}${text}`;
          } else {
            interim += text;
          }
        }
        setInterimTranscript(interim.trim() || finalCaptured.trim());
      };

      recognition.onerror = (event) => {
        if (voiceCancelledRef.current) return;
        const code = event.error;
        if (code === 'not-allowed' || code === 'audio-capture') {
          setVoiceError('Microphone access was denied or unavailable. Check browser permissions.');
        } else if (code === 'network' || code === 'service-not-allowed') {
          voiceFallbackToRecorderRef.current = true;
          fallbackTriggered = true;
          voiceRecognitionRef.current = null;
          setInterimTranscript('');
          void startRecorderVoiceFallback();
          return;
        } else if (code === 'no-speech') {
          setVoiceError('No speech detected. Tap Voice and speak clearly.');
        } else if (code !== 'aborted') {
          setVoiceError(`Speech recognition error (${code}).`);
        }
      };

      recognition.onend = () => {
        voiceRecognitionRef.current = null;
        setInterimTranscript('');
        if (!fallbackTriggered) {
          setVoiceStatus('idle');
          if (!voiceCancelledRef.current && finalCaptured.trim()) {
            applyVoiceTranscript(finalCaptured);
          }
        }
      };

      voiceRecognitionRef.current = recognition;
      recognition.start();
    } catch {
      voiceFallbackToRecorderRef.current = true;
      void startRecorderVoiceFallback();
    }
  };

  const handleRunDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionInput.trim() || decisionBusy) return;
    setDecisionBusy(true);
    setDecisionError(null);
    setDecisionAnswers(null);

    try {
      const payload: Record<string, any> = {
        preset: decisionPreset,
        inputText: decisionInput,
      };
      if (decisionPreset === 'custom') {
        const parsedChoiceParts = customChoiceOptionsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const choiceOptions: Record<string, string> = {};
        parsedChoiceParts.forEach((label, idx) => {
          const safeKey =
            label
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_+|_+$/g, '')
              .slice(0, 40) || `option_${idx + 1}`;
          choiceOptions[safeKey] = label;
        });

        const parsedScoreLevels = customScoreLevelsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

        payload.customQuestions = {
          yesNoQuestion: customYesNo.trim(),
          choiceQuestion: Object.keys(choiceOptions).length >= 2 ? customChoiceQ.trim() : '',
          choiceOptions: Object.keys(choiceOptions).length >= 2 ? choiceOptions : undefined,
          scoreQuestion: parsedScoreLevels.length >= 2 ? customScoreQ.trim() : '',
          scoreLevels: parsedScoreLevels.length >= 2 ? parsedScoreLevels : undefined,
        };
      }

      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/ai/decision', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await parseApiResponse<{
        answers?: Record<string, DecisionAnswer>;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Decision evaluation failed.');
      }
      setDecisionAnswers(data.answers || null);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Failed to evaluate decision.');
    } finally {
      setDecisionBusy(false);
    }
  };

  const handleStartLiveTranslation = async () => {
    if (liveStatus !== 'idle') {
      stopLiveTranslation();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setLiveError('Microphone capture is not supported in this browser.');
      return;
    }

    const attemptId = liveAttemptIdRef.current + 1;
    liveAttemptIdRef.current = attemptId;
    liveReadyRef.current = false;
    setLiveError(null);
    setLiveStatus('connecting');
    setInputTranscriptText('');
    setOutputTranscriptText('');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (liveAttemptIdRef.current !== attemptId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      if (inputCtx.state === 'suspended') {
        await inputCtx.resume();
      }
      if (outputCtx.state === 'suspended') {
        await outputCtx.resume();
      }
      if (liveAttemptIdRef.current !== attemptId) {
        void inputCtx.close().catch(() => {});
        void outputCtx.close().catch(() => {});
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextPlayTimeRef.current = outputCtx.currentTime;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({ targetLang });
      if (voiceName) qs.set('voiceName', voiceName);
      const authHeaders = await getAuthHeaders();
      const bearer = (authHeaders as Record<string, string>).Authorization || '';
      const idToken = bearer.replace(/^Bearer\s+/i, '').trim();
      if (!idToken) {
        setLiveError('Please sign in to use live translation.');
        stopLiveTranslation();
        return;
      }
      qs.set('token', idToken);

      const ws = new WebSocket(`${proto}//${window.location.host}/ws/live-translate?${qs.toString()}`);
      wsRef.current = ws;

      let receivedServerError = false;

      ws.onmessage = (event) => {
        if (liveAttemptIdRef.current !== attemptId) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.error) {
            receivedServerError = true;
            setLiveError(msg.error);
            stopLiveTranslation();
            return;
          }
          if (msg.ready) {
            liveReadyRef.current = true;
            setLiveStatus('active');
          }
          if (msg.interrupted) {
            clearQueuedOutputAudio();
          }
          if (msg.inputTranscript) {
            setInputTranscriptText((prev) => `${prev}${prev && !prev.endsWith(' ') && !msg.inputTranscript.startsWith(' ') ? ' ' : ''}${msg.inputTranscript}`.slice(-3000));
          }
          if (msg.outputTranscript) {
            setOutputTranscriptText((prev) => `${prev}${prev && !prev.endsWith(' ') && !msg.outputTranscript.startsWith(' ') ? ' ' : ''}${msg.outputTranscript}`.slice(-3000));
          }
          if (msg.audio && outputCtxRef.current) {
            const ctx = outputCtxRef.current;
            const samples = base64Pcm24ToFloat32(msg.audio);
            if (samples.length > 0) {
              const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
              audioBuffer.getChannelData(0).set(samples);
              const sourceNode = ctx.createBufferSource();
              sourceNode.buffer = audioBuffer;
              sourceNode.connect(ctx.destination);
              activeAudioNodesRef.current.add(sourceNode);
              sourceNode.onended = () => {
                activeAudioNodesRef.current.delete(sourceNode);
              };
              const startAt = Math.max(ctx.currentTime, nextPlayTimeRef.current);
              sourceNode.start(startAt);
              nextPlayTimeRef.current = startAt + audioBuffer.duration;
            }
          }
        } catch {
          // Ignore parse errors
        }
      };

      ws.onerror = () => {
        if (liveAttemptIdRef.current !== attemptId) return;
        receivedServerError = true;
        setLiveError('Live translation connection encountered an error.');
        stopLiveTranslation();
      };

      ws.onclose = () => {
        if (liveAttemptIdRef.current !== attemptId) return;
        if (!receivedServerError && liveStatusRef.current === 'connecting') {
          setLiveError('Live translation session closed before connecting. Please try again.');
        }
        stopLiveTranslation();
      };

      ws.onopen = () => {
        if (liveAttemptIdRef.current !== attemptId) {
          ws.close();
          return;
        }
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inputCtx.destination);

        processor.onaudioprocess = (ev) => {
          const activeWs = wsRef.current;
          if (!activeWs || activeWs.readyState !== WebSocket.OPEN || !liveReadyRef.current) return;
          const rawFloat32 = ev.inputBuffer.getChannelData(0);
          const resampled = downsampleFloat32(rawFloat32, inputCtx.sampleRate, 16000);
          const base64 = float32ToPcm16Base64(resampled);
          activeWs.send(JSON.stringify({ audio: base64 }));
        };
      };
    } catch (err) {
      if (liveAttemptIdRef.current !== attemptId) return;
      setLiveError(
        err instanceof Error ? err.message : 'Microphone access is required for live translation.'
      );
      stopLiveTranslation();
    }
  };

  const handleRunEmbedSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!embedQuery.trim() && !embedMediaFile) || embedBusy) return;

    setEmbedBusy(true);
    setEmbedError(null);
    setEmbedResults([]);

    try {
      let mediaBase64 = '';
      let mediaMimeType = '';
      if (embedMediaFile) {
        if (embedMediaFile.size > 6 * 1024 * 1024) {
          throw new Error('Please upload an image or audio file smaller than 6 MB.');
        }
        mediaBase64 = await fileToBase64(embedMediaFile);
        mediaMimeType = inferEmbedMediaMimeType(embedMediaFile);
      }

      const targetItems =
        embedTarget === 'jobs'
          ? jobs.slice(0, 25).map((j) => ({
              id: j.id,
              title: `${j.title} — ${j.companyName}`,
              summary: `${j.tradeCategory} (${j.collarType} collar) in ${j.city}, ${j.state}. Wage: INR ${j.wageAmount}/${j.wagePeriod}. Shift: ${j.shiftType}. Skills: ${j.requiredSkills.join(', ')}. ${j.description}`,
            }))
          : resumes.slice(0, 25).map((r) => ({
              id: r.candidateId,
              title: `${role === 'employer' ? getPublicCandidateName(r) : r.fullName || r.maskedName || r.resumeCode} — ${r.primaryTrade}`,
              summary: `${r.headline}. ${r.experienceYears} yrs exp in ${r.city}, ${r.state}. Expected INR ${r.expectedWage}/${r.wagePeriod}. Shift: ${r.shiftPreference}. Skills: ${r.skills.join(', ')}. ${r.workHistorySummary}`,
            }));

      if (targetItems.length === 0) {
        throw new Error(`No ${embedTarget} records available to match against right now.`);
      }

      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/ai/embed-search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          queryText: embedQuery.trim(),
          mediaBase64: mediaBase64 || undefined,
          mediaMimeType: mediaMimeType || undefined,
          target: embedTarget,
          items: targetItems,
        }),
      });
      const data = await parseApiResponse<{
        matches?: Array<{ id: string; title: string; summary: string; similarity: number; matchPercent: number }>;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Semantic embedding search failed.');
      }
      setEmbedResults(data.matches || []);
    } catch (err) {
      setEmbedError(err instanceof Error ? err.message : 'Unable to run semantic match.');
    } finally {
      setEmbedBusy(false);
    }
  };

  const handleAnalyzeDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile || docBusy) return;
    setDocBusy(true);
    setDocError(null);
    setDocAnalysis(null);

    try {
      if (docFile.size > 9 * 1024 * 1024) {
        throw new Error('Please upload a file smaller than 9 MB.');
      }
      const dataBase64 = await fileToBase64(docFile);
      const mimeType = inferDocumentMimeType(docFile);

      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/ai/analyze-doc', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fileName: docFile.name,
          mimeType,
          dataBase64,
          question: docQuestion.trim(),
        }),
      });
      const data = await parseApiResponse<{
        fileName: string;
        summary: string;
        answer: string;
        keyDetails: Array<{ label: string; value: string }>;
        actionItems: string[];
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Document analysis failed.');
      }
      setDocAnalysis(data);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Unable to analyze document.');
    } finally {
      setDocBusy(false);
    }
  };

  const toolTabs = (
    [
      { id: 'chat', label: aiCopy.chat, Icon: Bot },
      ...(role !== 'candidate'
        ? ([{ id: 'decisions', label: aiCopy.decisions, Icon: Scale }] as const)
        : []),
      { id: 'translate', label: aiCopy.translate, Icon: Languages },
      { id: 'embed', label: aiCopy.embed, Icon: Search },
      { id: 'docs', label: aiCopy.docs, Icon: FileSearch },
    ] as const
  );

  return (
    <div className="space-y-6">
      {/* Sub-navigation Toolbar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 mb-2 text-xs font-bold text-[var(--blue-text)] bg-[var(--blue-tint)] hover:brightness-105 border border-[var(--blue-text)]/35 rounded-lg transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel}</span>
            </button>
          )}
          <h2 className="font-display text-lg font-bold text-[var(--text)] inline-flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[var(--blue-text)]" />
            {headerTitle}
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">{headerSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[var(--surface-2)] rounded-lg">
          {toolTabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                section === id
                  ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ==================================================================== */}
      {/* 1. Gemini Assistant Chatbot                                          */}
      {/* ==================================================================== */}
      {section === 'chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 bg-[var(--surface)] border border-[var(--border)] rounded-xl flex flex-col h-[65dvh] min-h-[380px] sm:h-[540px] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-[var(--blue-text)]" />
                <span className="font-display text-sm font-bold text-[var(--text)]">
                  Workforce Assistant
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={chatModel}
                  onChange={(e) =>
                    setChatModel(e.target.value as 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite')
                  }
                  aria-label="Select AI model"
                  className="px-2.5 py-1.5 text-xs font-semibold border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Balanced)</option>
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (Fast)</option>
                </select>
                <select
                  value={voiceLang}
                  onChange={(e) => setVoiceLang(e.target.value as 'en-IN' | 'hi-IN')}
                  aria-label="Voice recognition language"
                  title="Speech recognition language"
                  className="px-2 py-1.5 text-xs font-semibold border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="en-IN">Voice: EN</option>
                  <option value="hi-IN">Voice: HI</option>
                </select>
                <button
                  type="button"
                  onClick={() => setVoiceAutoSend((prev) => !prev)}
                  title="Automatically send voice input after speaking"
                  className={`px-2.5 py-1.5 text-xs font-semibold border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    voiceAutoSend
                      ? 'bg-[var(--blue-tint)] border-[var(--blue-text)]/40 text-[var(--blue-text)]'
                      : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Auto-send: {voiceAutoSend ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setChatMessages([
                      {
                        role: 'model',
                        text: `Conversation cleared. How can I help you in the ${role} portal today?`,
                      },
                    ])
                  }
                  className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] border border-[var(--border)] rounded-lg"
                  title="Clear chat"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[var(--bg)]">
              {chatMessages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-xl px-4 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[var(--blue-fill)] text-[var(--on-blue)]'
                        : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text)]'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}
              {chatBusy && (
                <div className="flex justify-start">
                  <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-2.5 text-xs text-[var(--text-muted)] inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--blue-text)]" />
                    Thinking...
                  </div>
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            {chatError && (
              <div className="px-4 py-2 bg-[var(--danger-tint)] border-t border-[var(--danger)]/35 text-xs text-[var(--danger)]">
                {chatError}
              </div>
            )}

            {voiceError && (
              <div className="px-4 py-2 bg-[var(--danger-tint)] border-t border-[var(--danger)]/35 text-xs text-[var(--danger)] flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {voiceError}
                </span>
                <button
                  type="button"
                  onClick={() => setVoiceError(null)}
                  className="text-[var(--danger)] hover:opacity-80 p-0.5"
                  aria-label="Dismiss voice error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {voiceStatus !== 'idle' && (
              <div
                className={`px-4 py-2 border-t text-xs flex items-center justify-between gap-2 ${
                  voiceStatus === 'recording'
                    ? 'bg-[var(--danger-tint)] border-[var(--danger)]/35 text-[var(--danger)]'
                    : 'bg-[var(--blue-tint)] border-[var(--blue-text)]/35 text-[var(--text)]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {voiceStatus === 'transcribing' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--blue-text)] shrink-0" />
                  ) : (
                    <Mic
                      className={`w-3.5 h-3.5 shrink-0 ${
                        voiceStatus === 'recording' ? 'text-[var(--danger)]' : 'text-[var(--blue-text)]'
                      }`}
                    />
                  )}
                  <span className="truncate font-medium">
                    {voiceStatus === 'transcribing'
                      ? 'Transcribing voice input...'
                      : voiceStatus === 'recording'
                        ? 'Recording voice... Tap Stop when finished.'
                        : interimTranscript
                          ? `"${interimTranscript}"`
                          : `Listening (${voiceLang === 'hi-IN' ? 'Hindi' : 'English'}) — speak a message or command like "clear chat"`}
                  </span>
                </div>
                {voiceStatus !== 'transcribing' && (
                  <button
                    type="button"
                    onClick={() => stopChatVoice(true)}
                    className="text-xs font-semibold underline shrink-0 hover:opacity-80"
                  >
                    Cancel
                  </button>
                )}
              </div>
            )}

            {voiceStatus === 'idle' && !voiceError && voiceFeedback && (
              <div className="px-4 py-1.5 bg-[var(--surface-2)] border-t border-[var(--border)] text-xs text-[var(--text-muted)] flex items-center justify-between gap-2">
                <span>{voiceFeedback}</span>
                <button
                  type="button"
                  onClick={() => setVoiceFeedback(null)}
                  className="text-[var(--text-muted)] hover:text-[var(--text)] p-0.5"
                  aria-label="Dismiss voice status"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat();
              }}
              className="p-3.5 border-t border-[var(--border)] bg-[var(--surface)] flex items-center gap-2"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask about shifts, resumes, compliance, or use voice..."
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
              />
              <button
                type="button"
                onClick={handleToggleVoiceInput}
                disabled={chatBusy || voiceStatus === 'transcribing'}
                aria-label={
                  voiceStatus === 'listening' || voiceStatus === 'recording'
                    ? 'Stop voice recognition'
                    : 'Start voice command or speech recognition'
                }
                title={
                  voiceStatus === 'listening' || voiceStatus === 'recording'
                    ? 'Stop listening'
                    : `Voice command & speech (${voiceLang === 'hi-IN' ? 'Hindi' : 'English'})`
                }
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold border rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[42px] disabled:opacity-50 ${
                  voiceStatus === 'listening' || voiceStatus === 'recording'
                    ? 'bg-[var(--danger-tint)] border-[var(--danger)]/40 text-[var(--danger)]'
                    : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text)] hover:bg-[var(--blue-tint)] hover:text-[var(--blue-text)] hover:border-[var(--blue-text)]/40'
                }`}
              >
                {voiceStatus === 'transcribing' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="hidden sm:inline">Transcribing</span>
                  </>
                ) : voiceStatus === 'listening' || voiceStatus === 'recording' ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span className="hidden sm:inline">Voice</span>
                  </>
                )}
              </button>
              <button
                type="submit"
                disabled={chatBusy || !chatInput.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[42px]"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            </form>
          </div>

          <div className="lg:col-span-4 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4 h-fit">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">Quick Prompts</h3>
            <div className="space-y-2">
              {chatStarters.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void handleSendChat(prompt)}
                  className="w-full text-left p-3 text-xs text-[var(--text)] bg-[var(--bg)] hover:bg-[var(--blue-tint)] border border-[var(--border)] hover:border-[var(--blue-text)]/40 rounded-lg transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div className="border-t border-[var(--border)] pt-4 space-y-2">
              <h4 className="font-display text-xs font-bold text-[var(--text)]">Voice Commands</h4>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Tap <span className="font-semibold text-[var(--text)]">Voice</span> next to Send to
                dictate in English or Hindi, or say a command:
              </p>
              <div className="text-xs text-[var(--text-muted)] space-y-1">
                <div>“Send message” · “Clear chat”</div>
                <div>“Switch to Hindi” · “Switch to English”</div>
                <div>“Use fast model” · “Use balanced model”</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 2. Sort, Score & Decide (Decisions API: gemini-decision-1)           */}
      {/* ==================================================================== */}
      {section === 'decisions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleRunDecision}
            className="lg:col-span-6 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4"
          >
            <div className="border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                Calibrated Screening & Triage Engine
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Returns calibrated yes/no probabilities, routing classification, and rubric scores.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                Evaluation Mode
              </label>
              <select
                value={decisionPreset}
                onChange={(e) =>
                  setDecisionPreset(
                    e.target.value as 'candidate_screening' | 'claim_triage' | 'custom'
                  )
                }
                className="w-full px-3 py-2 text-xs font-semibold border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="candidate_screening">Candidate-Job Fit & Readiness Screening</option>
                <option value="claim_triage">30-Day Replacement Guarantee Triage</option>
                <option value="custom">Custom Rule & Rubric Check</option>
              </select>
            </div>

            {(applications.length > 0 || replacements.length > 0 || jobs.length > 0) && (
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  Quick-Load from Live GoConnect Records
                </label>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    const [kind, id] = val.split('::');
                    if (kind === 'app') {
                      const a = applications.find((x) => x.id === id);
                      if (a) {
                        const safeCand = role === 'employer' ? getApplicationDisplayName(a) : a.candidateName;
                        setDecisionPreset('candidate_screening');
                        setDecisionInput(
                          `Candidate: ${safeCand}\nTrade: ${a.candidateTrade}\nVerified Badge: ${a.candidateVerified ? 'Yes' : 'No'}\nTarget Job: ${a.jobTitle} at ${a.companyName}\nCurrent Status: ${a.status}\nCover Note: ${a.coverNote || 'None provided'}`
                        );
                      }
                    } else if (kind === 'claim') {
                      const c = replacements.find((x) => x.id === id);
                      if (c) {
                        setDecisionPreset('claim_triage');
                        setDecisionInput(
                          `Employer: ${c.companyName}\nJob Title: ${c.jobTitle}\nOriginal Worker: ${c.originalCandidateName}\nReason: ${c.reason}\nReplacement Fee: INR ${c.replacementFee}\nDetails: ${c.details}`
                        );
                      }
                    } else if (kind === 'job') {
                      const j = jobs.find((x) => x.id === id);
                      if (j) {
                        setDecisionInput(
                          `Job Role: ${j.title} at ${j.companyName}\nTrade: ${j.tradeCategory} (${j.collarType} collar)\nLocation: ${j.city}, ${j.state}\nShift: ${j.shiftType} | Wage: INR ${j.wageAmount}/${j.wagePeriod}\nSkills Required: ${j.requiredSkills.join(', ')}\nDescription: ${j.description}`
                        );
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Select a GoConnect record to pre-fill...</option>
                  {applications.slice(0, 10).map((a) => (
                    <option key={`app-${a.id}`} value={`app::${a.id}`}>
                      Application: {role === 'employer' ? getApplicationDisplayName(a) : a.candidateName} → {a.jobTitle}
                    </option>
                  ))}
                  {replacements.slice(0, 10).map((r) => (
                    <option key={`claim-${r.id}`} value={`claim::${r.id}`}>
                      Claim: {r.companyName} ({r.reason})
                    </option>
                  ))}
                  {jobs.slice(0, 10).map((j) => (
                    <option key={`job-${j.id}`} value={`job::${j.id}`}>
                      Job: {j.title} — {j.city}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {decisionPreset === 'custom' && (
              <div className="space-y-2.5 p-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text)] mb-1">
                    Yes/No Gate Question
                  </label>
                  <input
                    type="text"
                    value={customYesNo}
                    onChange={(e) => setCustomYesNo(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-md bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text)] mb-1">
                    Category Routing Question
                  </label>
                  <input
                    type="text"
                    value={customChoiceQ}
                    onChange={(e) => setCustomChoiceQ(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-md bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text)] mb-1">
                    Routing Options (comma-separated, min 2)
                  </label>
                  <input
                    type="text"
                    value={customChoiceOptionsInput}
                    onChange={(e) => setCustomChoiceOptionsInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-md bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text)] mb-1">
                    Rubric Scoring Question
                  </label>
                  <input
                    type="text"
                    value={customScoreQ}
                    onChange={(e) => setCustomScoreQ(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-md bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text)] mb-1">
                    Rubric Levels (lowest to highest, comma-separated, min 2)
                  </label>
                  <input
                    type="text"
                    value={customScoreLevelsInput}
                    onChange={(e) => setCustomScoreLevelsInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-md bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                Candidate, Job, or Claim Context
              </label>
              <textarea
                rows={6}
                required
                value={decisionInput}
                onChange={(e) => setDecisionInput(e.target.value)}
                placeholder="Paste candidate trade experience, shift preference, job description, or replacement claim notes..."
                className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
              />
            </div>

            <button
              type="submit"
              disabled={
                decisionBusy ||
                decisionInput.trim().length < 10 ||
                (decisionPreset === 'custom' &&
                  !customYesNo.trim() &&
                  (!customChoiceQ.trim() ||
                    customChoiceOptionsInput.split(',').filter((s) => s.trim()).length < 2) &&
                  (!customScoreQ.trim() ||
                    customScoreLevelsInput.split(',').filter((s) => s.trim()).length < 2))
              }
              className="w-full py-2.5 px-4 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-2"
            >
              {decisionBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Evaluating...
                </>
              ) : (
                <>
                  <Scale className="w-4 h-4" />
                  Evaluate Decision & Score
                </>
              )}
            </button>
          </form>

          <div className="lg:col-span-6 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-[var(--text)] border-b border-[var(--border)] pb-3">
              Calibrated Output
            </h3>

            {decisionError && (
              <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-xs text-[var(--danger)]">
                {decisionError}
              </div>
            )}

            {!decisionAnswers && !decisionBusy && !decisionError && (
              <div className="py-16 text-center text-xs text-[var(--text-muted)]">
                Submit a candidate profile, job description, or replacement claim on the left to see
                calibrated probabilities and rubric scores.
              </div>
            )}

            {decisionAnswers && (
              <div className="space-y-4">
                {Object.entries(decisionAnswers).map(([key, ans]) => (
                  <div key={key} className="p-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--text)] uppercase tracking-wide">
                        {key.replace(/_/g, ' ')}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        Confidence: {Math.round(ans.confidence * 100)}%
                      </span>
                    </div>

                    {ans.type === 'noul' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-sm font-bold">
                          <span className={ans.noul >= 0.5 ? 'text-[var(--green-text)]' : 'text-[var(--amber)]'}>
                            {ans.noul >= 0.5 ? 'YES (Pass)' : 'NO (Flag)'}
                          </span>
                          <span className="font-mono text-[var(--text)]">
                            P(yes) = {Math.round(ans.noul * 100)}%
                          </span>
                        </div>
                        <div className="h-2 bg-[var(--border)] rounded-full overflow-hidden">
                          <div
                            className={`h-full ${ans.noul >= 0.5 ? 'bg-[var(--green-fill)]' : 'bg-amber-600'}`}
                            style={{ width: `${Math.round(ans.noul * 100)}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {ans.type === 'choice' && (
                      <div className="space-y-2">
                        <p className="text-sm font-bold text-[var(--blue-text)]">
                          Recommended: {(ans.choice || '').replace(/_/g, ' ')}
                        </p>
                        <div className="space-y-1">
                          {Object.entries(ans.probabilities ?? {})
                            .sort(([, a], [, b]) => b - a)
                            .map(([opt, prob]) => (
                              <div key={opt} className="flex items-center justify-between text-xs">
                                <span className="text-[var(--text)]">{opt.replace(/_/g, ' ')}</span>
                                <span className="font-mono text-[var(--text-muted)]">
                                  {Math.round(prob * 100)}%
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}

                    {ans.type === 'score' && (
                      <div className="space-y-2">
                        <p className="text-sm font-bold text-[var(--blue-text)] font-mono">
                          Expected Score: {Number(ans.score ?? 0).toFixed(2)} /{' '}
                          {Math.max(1, Object.keys(ans.legend ?? {}).length - 1)}
                        </p>
                        <div className="space-y-1">
                          {Object.entries(ans.probabilities ?? {}).map(([idx, prob]) => (
                            <div key={idx} className="flex items-center justify-between gap-3 text-xs">
                              <span className="text-[var(--text)] truncate">
                                [{idx}] {ans.legend?.[idx] || ''}
                              </span>
                              <span className="font-mono text-[var(--text-muted)] shrink-0">
                                {Math.round(prob * 100)}%
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 3. Live Speech-to-Speech Translation (gemini-4-live-translate)       */}
      {/* ==================================================================== */}
      {section === 'translate' && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[var(--blue-text)]" />
                Live Speech-to-Speech Interpreter
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Speak in your language during worker-employer interviews or shift briefings to hear
                real-time translated audio and transcripts.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={targetLang}
                disabled={liveStatus !== 'idle'}
                onChange={(e) => setTargetLang(e.target.value)}
                className="px-3 py-2 text-xs font-semibold border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] disabled:opacity-60"
              >
                {TARGET_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    Translate to: {l.label}
                  </option>
                ))}
              </select>

              <select
                value={voiceName}
                disabled={liveStatus !== 'idle'}
                onChange={(e) => setVoiceName(e.target.value)}
                className="px-3 py-2 text-xs font-semibold border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] disabled:opacity-60"
              >
                <option value="">Voice: Mirror Speaker</option>
                <option value="Kore">Preset: Kore</option>
                <option value="Zephyr">Preset: Zephyr</option>
                <option value="Puck">Preset: Puck</option>
                <option value="Charon">Preset: Charon</option>
              </select>

              <button
                type="button"
                onClick={() => void handleStartLiveTranslation()}
                className={`inline-flex items-center gap-2 px-4 py-2 min-h-[44px] text-xs font-semibold rounded-lg transition-colors ${
                  liveStatus === 'active'
                    ? 'bg-red-700 hover:bg-red-800 text-white'
                    : liveStatus === 'connecting'
                      ? 'bg-amber-600 text-white'
                      : 'bg-[var(--blue-fill)] hover:brightness-110 text-[var(--on-blue)]'
                }`}
              >
                {liveStatus === 'active' ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    Stop Interpreter
                  </>
                ) : liveStatus === 'connecting' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Connecting...
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    Start Live Translation
                  </>
                )}
              </button>
            </div>
          </div>

          {liveError && (
            <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-xs text-[var(--danger)] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{liveError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl min-h-[220px] flex flex-col">
              <p className="text-xs font-bold text-[var(--text)] mb-2">Spoken Input Transcript</p>
              <div className="flex-1 text-sm text-[var(--text)] overflow-y-auto max-h-60 whitespace-pre-wrap leading-relaxed">
                {!inputTranscriptText ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {liveStatus === 'active'
                      ? 'Listening to your microphone...'
                      : 'Press "Start Live Translation" and speak naturally.'}
                  </p>
                ) : (
                  <p>{inputTranscriptText}</p>
                )}
              </div>
            </div>

            <div className="p-4 bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 rounded-xl min-h-[220px] flex flex-col">
              <p className="text-xs font-bold text-[var(--blue-text)] mb-2">Translated Output (Audio + Text)</p>
              <div className="flex-1 text-sm text-[var(--text)] overflow-y-auto max-h-60 whitespace-pre-wrap leading-relaxed">
                {!outputTranscriptText ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    Translated speech audio plays automatically through your speakers alongside text.
                  </p>
                ) : (
                  <p>{outputTranscriptText}</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 4. Smart Search & Match (Multimodal Embeddings: gemini-embedding-2)  */}
      {/* ==================================================================== */}
      {section === 'embed' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleRunEmbedSearch}
            className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4 h-fit"
          >
            <div className="border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                Multimodal Semantic Matching
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Match text descriptions, machine/worksite photos, or voice clips against GoConnect
                jobs and worker profiles using vector similarity.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">Match Against</label>
              <select
                value={embedTarget}
                onChange={(e) => setEmbedTarget(e.target.value as 'jobs' | 'resumes')}
                className="w-full px-3 py-2 text-xs font-semibold border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="jobs">Open Job Postings ({jobs.length})</option>
                {role !== 'candidate' && (
                  <option value="resumes">Candidate Digital Resumes ({resumes.length})</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                Search Description (Optional if uploading media)
              </label>
              <textarea
                rows={3}
                value={embedQuery}
                onChange={(e) => setEmbedQuery(e.target.value)}
                placeholder="e.g. Experienced MIG welder for night shift warehouse fabrication in Pune"
                className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-[var(--text)]">
                  Optional Tool / Worksite Photo or Voice Note
                </label>
                {embedMediaFile && (
                  <button
                    type="button"
                    onClick={() => setEmbedMediaFile(null)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <X className="w-3 h-3" />
                    Clear
                  </button>
                )}
              </div>
              <label className="flex items-center justify-center gap-2 p-3 border border-dashed border-[var(--border)] rounded-lg cursor-pointer hover:bg-[var(--surface-2)] text-xs text-[var(--text-muted)]">
                <Upload className="w-4 h-4 text-[var(--blue-text)]" />
                <span className="truncate">
                  {embedMediaFile ? embedMediaFile.name : 'Choose Image or Audio file (optional)'}
                </span>
                <input
                  type="file"
                  accept="image/*,audio/*"
                  className="hidden"
                  onChange={(e) => setEmbedMediaFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={embedBusy || (!embedQuery.trim() && !embedMediaFile)}
              className="w-full py-2.5 px-4 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-2"
            >
              {embedBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Computing Similarity...
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" />
                  Find Best Semantic Matches
                </>
              )}
            </button>
          </form>

          <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-[var(--text)] border-b border-[var(--border)] pb-3">
              Ranked Similarity Matches ({embedResults.length})
            </h3>

            {embedError && (
              <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-xs text-[var(--danger)]">
                {embedError}
              </div>
            )}

            {embedResults.length === 0 && !embedBusy && !embedError ? (
              <div className="py-14 text-center text-xs text-[var(--text-muted)]">
                Enter a trade query or upload a photo/voice note to compute vector cosine similarity.
              </div>
            ) : (
              <div className="space-y-3 max-h-[460px] overflow-y-auto">
                {embedResults.map((m, idx) => (
                  <div key={m.id} className="p-4 bg-[var(--bg)] border border-[var(--border)] rounded-xl space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[var(--text)]">
                        #{idx + 1} · {m.title}
                      </p>
                      <span className="font-mono text-xs font-bold text-[var(--blue-text)] bg-[var(--blue-tint)] px-2.5 py-0.5 rounded-md">
                        {m.matchPercent}% match
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] line-clamp-2">{m.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 5. Analyze Docs & Files (gemini-4-hydrogen)                          */}
      {/* ==================================================================== */}
      {section === 'docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAnalyzeDoc}
            className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4 h-fit"
          >
            <div className="border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                Document & Certificate Analyzer
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Upload PDFs, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSVs, or scanned ID/GST
                images to extract structured fields and verification checks.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-[var(--text)]">
                  Select Document or File
                </label>
                {docFile && (
                  <button
                    type="button"
                    onClick={() => setDocFile(null)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <X className="w-3 h-3" />
                    Clear
                  </button>
                )}
              </div>
              <label className="flex flex-col items-center justify-center gap-2 p-5 border-2 border-dashed border-[var(--border)] rounded-xl cursor-pointer hover:bg-[var(--surface-2)] text-center">
                <FileText className="w-6 h-6 text-[var(--blue-text)]" />
                <span className="text-xs font-semibold text-[var(--text)] truncate max-w-full">
                  {docFile ? docFile.name : 'Click to upload PDF, DOCX, XLSX, PPTX, or Image'}
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">Maximum 9 MB</span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,image/*"
                  className="hidden"
                  onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                Analysis Prompt / Question
              </label>
              <textarea
                rows={3}
                value={docQuestion}
                onChange={(e) => setDocQuestion(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={docBusy || !docFile}
              className="w-full py-2.5 px-4 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-2"
            >
              {docBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Analyzing Document...
                </>
              ) : (
                <>
                  <FileSearch className="w-4 h-4" />
                  Analyze File
                </>
              )}
            </button>
          </form>

          <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-[var(--text)] border-b border-[var(--border)] pb-3">
              Extracted Document Findings
            </h3>

            {docError && (
              <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-xs text-[var(--danger)]">
                {docError}
              </div>
            )}

            {!docAnalysis && !docBusy && !docError && (
              <div className="py-16 text-center text-xs text-[var(--text-muted)]">
                Upload a trade certificate, company GST PDF, payroll sheet, or safety manual to see
                structured analysis here.
              </div>
            )}

            {docAnalysis && (
              <div className="space-y-4">
                <div className="p-4 bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 rounded-xl space-y-1.5">
                  <p className="text-xs font-bold text-[var(--blue-text)]">Executive Summary</p>
                  <p className="text-sm text-[var(--text)] leading-relaxed">{docAnalysis.summary}</p>
                </div>

                {docAnalysis.answer && (
                  <div className="p-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl space-y-1.5">
                    <p className="text-xs font-bold text-[var(--text)]">Direct Answer</p>
                    <p className="text-sm text-[var(--text)] leading-relaxed">{docAnalysis.answer}</p>
                  </div>
                )}

                {docAnalysis.keyDetails.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-[var(--text)] mb-2">Extracted Key Fields</p>
                    <div className="border border-[var(--border)] rounded-xl overflow-hidden divide-y divide-[var(--border)]">
                      {docAnalysis.keyDetails.map((row, idx) => (
                        <div
                          key={idx}
                          className="px-4 py-2.5 flex items-start justify-between gap-4 text-xs"
                        >
                          <span className="font-semibold text-[var(--text-muted)] shrink-0">{row.label}</span>
                          <span className="text-[var(--text)] text-right">{row.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {docAnalysis.actionItems.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-[var(--text)] mb-2">
                      Recommended Verification Checks
                    </p>
                    <ul className="space-y-1.5">
                      {docAnalysis.actionItems.map((item, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2 text-xs text-[var(--text)] bg-[var(--surface-2)] px-3 py-2 rounded-lg"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--green-text)] shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
