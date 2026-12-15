import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const BOOTSTRAPPED_ADMIN_EMAIL = 'bharadwajaryan1408@gmail.com';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8')
) as FirebaseAppletConfig;

interface VerifiedCallerIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
  adminRole: 'super_admin' | 'support_agent' | 'finance';
  role: 'candidate' | 'employer' | 'admin';
  claimsRole: string | null;
}

async function verifyCallerIdentity(req: express.Request): Promise<VerifiedCallerIdentity | null> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    return null;
  }

  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!lookupRes.ok) {
    return null;
  }

  const lookupJson = (await lookupRes.json()) as {
    users?: Array<{
      localId?: string;
      email?: string;
      emailVerified?: boolean;
      customAttributes?: string;
    }>;
  };
  const account = lookupJson.users?.[0];
  if (!account?.localId) {
    return null;
  }

  const uid = account.localId;
  const email = account.email || '';
  const emailVerified = account.emailVerified === true;

  let claims: Record<string, unknown> = {};
  if (account.customAttributes) {
    try {
      claims = JSON.parse(account.customAttributes) as Record<string, unknown>;
    } catch {
      claims = {};
    }
  }

  const claimsRole = typeof claims.role === 'string' ? claims.role : null;
  const claimsAdmin = claims.admin === true || claimsRole === 'admin';
  const bootstrappedAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL && emailVerified;

  const firestoreBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;

  let isAdminDoc = false;
  let adminRole: 'super_admin' | 'support_agent' | 'finance' =
    claims.adminRole === 'support_agent' || claims.adminRole === 'finance'
      ? claims.adminRole
      : 'super_admin';

  if (!claimsAdmin && !bootstrappedAdmin) {
    try {
      const adminDocRes = await fetch(`${firestoreBase}/admins/${encodeURIComponent(uid)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (adminDocRes.ok) {
        isAdminDoc = true;
        const adminDoc = (await adminDocRes.json()) as {
          fields?: { adminRole?: { stringValue?: string } };
        };
        const rawAdminRole = adminDoc.fields?.adminRole?.stringValue;
        if (rawAdminRole === 'support_agent' || rawAdminRole === 'finance') {
          adminRole = rawAdminRole;
        }
      }
    } catch {
      // Non-admin caller
    }
  }

  const isAdmin = claimsAdmin || bootstrappedAdmin || isAdminDoc;
  let profileRole: 'candidate' | 'employer' | null = null;

  try {
    const userDocRes = await fetch(`${firestoreBase}/users/${encodeURIComponent(uid)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (userDocRes.ok) {
      const userDoc = (await userDocRes.json()) as {
        fields?: { role?: { stringValue?: string } };
      };
      const rawRole = userDoc.fields?.role?.stringValue;
      if (rawRole === 'employer' || rawRole === 'candidate') {
        profileRole = rawRole;
      }
    }
  } catch {
    // Profile may not exist yet for first-time onboarding
  }

  const resolvedRole: 'candidate' | 'employer' | 'admin' = isAdmin
    ? 'admin'
    : profileRole ?? (claimsRole === 'employer' ? 'employer' : 'candidate');

  return {
    uid,
    email,
    emailVerified,
    isAdmin,
    adminRole,
    role: resolvedRole,
    claimsRole,
  };
}

let cachedAiKey: string | undefined;
let standardAiClient: GoogleGenAI | null = null;
let betaAiClient: GoogleGenAI | null = null;

function getAiClients(): { ai: GoogleGenAI; betaAi: GoogleGenAI } {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Server Gemini API key is not configured. Please add GEMINI_API_KEY in Secrets.');
  }
  if (!standardAiClient || !betaAiClient || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    standardAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    betaAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return { ai: standardAiClient, betaAi: betaAiClient };
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

interface SearchItemPayload {
  id: string;
  summary: string;
}

interface AiSearchRequestBody {
  query?: string;
  mode?: 'jobs' | 'resumes';
  items?: SearchItemPayload[];
}

interface DecisionRequestBody {
  preset?: 'candidate_screening' | 'claim_triage' | 'custom';
  inputText?: string;
  customQuestions?: {
    yesNoQuestion?: string;
    choiceQuestion?: string;
    choiceOptions?: Record<string, string>;
    scoreQuestion?: string;
    scoreLevels?: string[];
  };
}

interface EmbedSearchRequestBody {
  queryText?: string;
  mediaBase64?: string;
  mediaMimeType?: string;
  target?: 'jobs' | 'resumes';
  items?: Array<{ id: string; title?: string; summary: string }>;
}

interface AnalyzeDocRequestBody {
  fileName?: string;
  mimeType?: string;
  dataBase64?: string;
  question?: string;
}

interface ChatMessageTurn {
  role: 'user' | 'model';
  text: string;
}

interface ChatRequestBody {
  model?: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  portalRole?: 'candidate' | 'employer' | 'admin';
  history?: ChatMessageTurn[];
  message?: string;
}

function formatGeminiErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  // Unwrap JSON error payloads returned by @google/genai
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { code?: number; message?: string; status?: string };
        message?: string;
      };
      const code = parsed?.error?.code;
      const status = parsed?.error?.status;
      const msg = parsed?.error?.message || parsed?.message;
      if (code === 503 || status === 'UNAVAILABLE') {
        return 'The AI model is temporarily busy due to high demand. Please try again in a few seconds.';
      }
      if (code === 429 || status === 'RESOURCE_EXHAUSTED') {
        return 'AI request quota reached. Please wait a moment and try again, or check your Gemini API plan.';
      }
      if (code === 403 || code === 401 || status === 'PERMISSION_DENIED') {
        return 'Gemini API key is missing or unauthorized. Please check GEMINI_API_KEY in Settings > Secrets.';
      }
      if (msg) {
        if (/unsupported mime type/i.test(msg)) {
          return `${msg} (If uploading legacy .doc/.xls/.ppt files, please save as PDF or .docx/.xlsx/.pptx first.)`;
        }
        return msg;
      }
    } catch {
      // Fall through to raw string cleanup
    }
  }

  return trimmed;
}

function isRetryableGeminiError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|500|INTERNAL|ECONNRESET|ETIMEDOUT|fetch failed/i.test(
    msg
  );
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries || !isRetryableGeminiError(err)) {
        throw err;
      }
      const delayMs = 500 * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // --------------------------------------------------------------------------
  // 0. Server-side Role Verification (Firebase ID Token + Claims + Firestore)
  // --------------------------------------------------------------------------
  app.post('/api/auth/verify-role', async (req, res) => {
    try {
      const caller = await verifyCallerIdentity(req);
      if (!caller) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      res.json(caller);
    } catch (error) {
      console.error('Role verification error:', error);
      res.status(500).json({ error: 'Unable to verify account role.' });
    }
  });

  // --------------------------------------------------------------------------
  // 1. Existing Smart Catalog Search (gemini-4-hydrogen)
  // --------------------------------------------------------------------------
  app.post('/api/ai-search', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to run AI search.' });
      return;
    }

    const body = req.body as AiSearchRequestBody;
    const rawQuery = typeof body.query === 'string' ? body.query.trim() : '';
    const mode = body.mode === 'resumes' ? 'resumes' : 'jobs';
    const items = Array.isArray(body.items) ? body.items.slice(0, 50) : [];

    if (mode === 'resumes' && caller.role !== 'employer' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Employee accounts cannot search employer candidate resumes.',
      });
      return;
    }

    if (!rawQuery || rawQuery.length < 2) {
      res.status(400).json({ error: 'Please enter a search query of at least 2 characters.' });
      return;
    }

    if (items.length === 0) {
      res.json({
        summary: 'No records are currently available to search.',
        matches: [],
      });
      return;
    }

    try {
      const { ai } = getAiClients();
      const systemInstruction =
        mode === 'jobs'
          ? 'You are an intelligent Indian blue and grey collar job matching assistant for GoConnect. Given a candidate search query (which may be in English, Hindi, Hinglish, or regional terms and mention daily wages, monthly salary, shift, city, or trade) and a list of open job records, return the best matching job IDs ranked by relevance, with a concise 1-sentence reason for each match. Note: 1 hourly rate * 8 equals approximate daily wage. Only include IDs that genuinely match or closely fit the query.'
          : 'You are an intelligent Indian blue and grey collar recruitment assistant for GoConnect. Given an employer hiring query (mentioning trade skills, verification badge, experience, shift, city, availability, or wage) and a list of candidate digital resumes, return the best matching candidate IDs ranked by relevance, with a concise 1-sentence reason for each match. Only include IDs that genuinely match or closely fit the query.';

      const catalogText = items.map((item) => `ID: ${item.id} | ${item.summary}`).join('\n');

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `User Search Query: "${rawQuery.slice(0, 300)}"\n\nAvailable Records:\n${catalogText}`,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: {
                  type: Type.STRING,
                  description: 'A brief 1-sentence summary of the search intent and match count.',
                },
                matches: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {
                        type: Type.STRING,
                        description: 'Exact ID from the Available Records list.',
                      },
                      reason: {
                        type: Type.STRING,
                        description: 'Short 1-line explanation of why this record matches.',
                      },
                      relevanceScore: {
                        type: Type.NUMBER,
                        description: 'Relevance score from 1 to 100.',
                      },
                    },
                    required: ['id', 'reason', 'relevanceScore'],
                  },
                },
              },
              required: ['summary', 'matches'],
            },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText || '{"summary":"Search complete.","matches":[]}');
      res.json({
        summary: typeof parsed.summary === 'string' ? parsed.summary : 'AI search complete.',
        matches: Array.isArray(parsed.matches) ? parsed.matches : [],
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'AI search request failed.');
      console.error('AI search error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 2. Sort, Score & Decide — Decisions API (gemini-decision-1, v1beta)
  // --------------------------------------------------------------------------
  app.post('/api/ai/decision', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to use decision evaluation.' });
      return;
    }
    if (caller.role !== 'employer' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Screening & triage decisions are restricted to employers and admins.',
      });
      return;
    }

    const body = req.body as DecisionRequestBody;
    const preset = body.preset || 'candidate_screening';
    const inputText = typeof body.inputText === 'string' ? body.inputText.trim() : '';

    if (!inputText || inputText.length < 10) {
      res.status(400).json({ error: 'Please provide at least 10 characters of context to evaluate.' });
      return;
    }

    try {
      const { betaAi } = getAiClients();

      let questions: Record<string, any> = {};

      if (preset === 'candidate_screening') {
        questions = {
          eligible_for_role: {
            type: 'noul',
            instructions:
              'Does the applicant meet the core trade, shift, and safety eligibility described in the record?',
            criteria: {
              true_description: 'Trade background, experience, and shift preference align well.',
              false_description: 'Major trade mismatch, safety concern, or incompatible requirements.',
            },
          },
          routing_action: {
            type: 'choice',
            instructions: 'Which hiring pipeline action should the recruiter take next?',
            criteria: {
              fast_track_interview: 'Strong trade match with relevant experience and readiness.',
              request_trade_verification: 'Promising profile that needs trade certificate or KYC check first.',
              shortlist_for_review: 'Moderate fit; keep in shortlist pool for hiring manager comparison.',
              decline_mismatch: 'Does not meet core trade or shift qualifications.',
            },
          },
          readiness_score: {
            type: 'score',
            instructions: 'Rate overall workforce readiness for immediate site deployment.',
            criteria: [
              'Unqualified: lacks required trade or availability.',
              'Developing: partial trade exposure, requires supervision.',
              'Qualified: solid match for standard supervised shift.',
              'Site-Ready Pro: strong verified skills and immediate readiness.',
            ],
          },
        };
      } else if (preset === 'claim_triage') {
        questions = {
          guarantee_valid: {
            type: 'noul',
            instructions:
              'Does this replacement claim fall under standard 30-day free replacement policy coverage?',
            criteria: {
              true_description: 'Within 30 days due to no-show, early attrition, skill mismatch, or safety issue.',
              false_description: 'Outside policy scope, duplicate claim, or vague unjustified dispute.',
            },
          },
          triage_desk: {
            type: 'choice',
            instructions: 'Which admin resolution track should handle this claim?',
            criteria: {
              auto_match_replacement: 'Clear policy coverage; immediately source a replacement worker.',
              request_attendance_proof: 'Need employer muster roll or shift attendance confirmation.',
              safety_compliance_audit: 'Involves workplace safety concern requiring audit.',
              decline_outside_policy: 'Claim falls outside the 30-day replacement guarantee.',
            },
          },
          urgency_level: {
            type: 'score',
            instructions: 'How urgent is the staffing disruption described in this claim?',
            criteria: [
              'Low: minor delay, shift still covered.',
              'Moderate: partial crew shortage affecting throughput.',
              'High: critical trade vacancy halting shift work.',
              'Critical: immediate plant/safety stoppage risk.',
            ],
          },
        };
      } else {
        const cq = body.customQuestions;
        if (cq?.yesNoQuestion?.trim()) {
          questions.yes_no_check = {
            type: 'noul',
            instructions: cq.yesNoQuestion.trim(),
          };
        }
        if (
          cq?.choiceQuestion?.trim() &&
          cq.choiceOptions &&
          Object.keys(cq.choiceOptions).length >= 2
        ) {
          questions.category_choice = {
            type: 'choice',
            instructions: cq.choiceQuestion.trim(),
            criteria: cq.choiceOptions,
          };
        }
        if (cq?.scoreQuestion?.trim() && Array.isArray(cq.scoreLevels) && cq.scoreLevels.length >= 2) {
          questions.rubric_score = {
            type: 'score',
            instructions: cq.scoreQuestion.trim(),
            criteria: cq.scoreLevels,
          };
        }
        if (Object.keys(questions).length === 0) {
          res.status(400).json({ error: 'Provide at least one valid yes/no, choice, or rubric question.' });
          return;
        }
      }

      const result = await withGeminiRetry(() =>
        betaAi.decisions.create({
          model: 'gemini-decision-1',
          input: inputText.slice(0, 12000),
          questions,
        })
      );

      if (!result.answers) {
        res.status(400).json({
          error: 'Decision evaluation returned no answers (content may have been filtered).',
          promptFeedback: result.prompt_feedback ?? null,
        });
        return;
      }

      res.json({
        answers: result.answers,
        usage: result.usage ?? null,
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Decisions API request failed.');
      console.error('Decisions API error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 3. Smart Search & Match — Multimodal Embeddings (gemini-embedding-2)
  // --------------------------------------------------------------------------
  app.post('/api/ai/embed-search', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to run semantic search.' });
      return;
    }

    const body = req.body as EmbedSearchRequestBody;
    const target = body.target === 'resumes' ? 'resumes' : 'jobs';
    if (target === 'resumes' && caller.role !== 'employer' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Candidate resume matching is restricted to employers and admins.',
      });
      return;
    }

    const queryText = typeof body.queryText === 'string' ? body.queryText.trim() : '';
    const mediaBase64 = typeof body.mediaBase64 === 'string' ? body.mediaBase64.trim() : '';
    const mediaMimeType = typeof body.mediaMimeType === 'string' ? body.mediaMimeType.trim() : '';
    const items = Array.isArray(body.items) ? body.items.slice(0, 30) : [];

    if (!queryText && !mediaBase64) {
      res.status(400).json({ error: 'Provide a search description or upload an image/audio file.' });
      return;
    }

    if (items.length === 0) {
      res.json({ matches: [] });
      return;
    }

    try {
      const { ai } = getAiClients();

      const queryParts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
      if (queryText) {
        queryParts.push({ text: queryText.slice(0, 2000) });
      }
      if (mediaBase64 && mediaMimeType) {
        queryParts.push({
          inlineData: {
            data: mediaBase64,
            mimeType: mediaMimeType,
          },
        });
      }

      // Wrap as a single Content object so text + media produce one fused multimodal vector
      const queryEmbedRes = await withGeminiRetry(() =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: { parts: queryParts },
        })
      );

      const queryVec = queryEmbedRes.embeddings?.[0]?.values;
      if (!queryVec || queryVec.length === 0) {
        res.status(502).json({ error: 'Failed to generate query embedding vector.' });
        return;
      }

      // Wrap each catalog item as its own Content object so embedContent returns 1 vector per item
      const itemContents = items.map((item) => {
        const raw = item.title ? `${item.title} — ${item.summary}` : item.summary;
        const cleanText = (raw || item.id).trim().slice(0, 1800) || 'Record';
        return { parts: [{ text: cleanText }] };
      });

      const itemsEmbedRes = await withGeminiRetry(() =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: itemContents,
        })
      );

      const embeddings = itemsEmbedRes.embeddings ?? [];
      const scored = items
        .map((item, idx) => {
          const vec = embeddings[idx]?.values ?? [];
          const sim = cosineSimilarity(queryVec, vec);
          return {
            id: item.id,
            title: item.title || item.id,
            summary: item.summary,
            similarity: Number(sim.toFixed(4)),
            matchPercent: Math.max(0, Math.min(100, Math.round(sim * 100))),
          };
        })
        .sort((a, b) => b.similarity - a.similarity);

      res.json({
        dimensions: queryVec.length,
        matches: scored,
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Multimodal embedding search failed.');
      console.error('Embed search error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 4. Analyze Docs & Files (gemini-4-hydrogen)
  // --------------------------------------------------------------------------
  app.post('/api/ai/analyze-doc', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to analyze documents.' });
      return;
    }

    const body = req.body as AnalyzeDocRequestBody;
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : 'document';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';
    const dataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';
    const question =
      typeof body.question === 'string' && body.question.trim()
        ? body.question.trim()
        : 'Summarize this document, extract key trade credentials, compliance details, and action items.';

    if (!dataBase64 || !mimeType) {
      res.status(400).json({ error: 'Please upload a valid PDF, Office document, or image file.' });
      return;
    }

    try {
      const { ai } = getAiClients();

      const isPlainTextMime =
        mimeType.startsWith('text/') ||
        mimeType === 'application/json' ||
        mimeType === 'application/csv';

      const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
      if (isPlainTextMime) {
        const decodedText = Buffer.from(dataBase64, 'base64').toString('utf8').slice(0, 60000);
        parts.push({
          text: `File Name: ${fileName}\nDocument Content:\n${decodedText}\n\nUser Request: ${question}`,
        });
      } else {
        parts.push({
          inlineData: {
            data: dataBase64,
            mimeType,
          },
        });
        parts.push({
          text: `File Name: ${fileName}\nUser Request: ${question}`,
        });
      }

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            systemInstruction:
              'You are a GoConnect document and compliance analyst. Carefully read the uploaded PDF, Word, Excel, PowerPoint, CSV, text, or image file. Never fabricate missing figures. Return clean structured findings.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: {
                  type: Type.STRING,
                  description: 'Clear 2-4 sentence executive summary of the document.',
                },
                answer: {
                  type: Type.STRING,
                  description: 'Direct answer to the user request/question about the document.',
                },
                keyDetails: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.STRING },
                    },
                    required: ['label', 'value'],
                  },
                  description: 'Key extracted fields (names, dates, GST/IDs, wages, certifications, totals).',
                },
                actionItems: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Practical verification checks or next steps.',
                },
              },
              required: ['summary', 'answer', 'keyDetails', 'actionItems'],
            },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText || '{}');
      res.json({
        fileName,
        summary: parsed.summary || 'Analysis complete.',
        answer: parsed.answer || '',
        keyDetails: Array.isArray(parsed.keyDetails) ? parsed.keyDetails : [],
        actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Document analysis failed.');
      console.error('Analyze doc error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 5. Gemini Assistant Chatbot (gemini-4-hydrogen / gemini-3.5-flash-lite)
  // --------------------------------------------------------------------------
  app.post('/api/ai/chat', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to chat with GoConnect Assistant.' });
      return;
    }

    const body = req.body as ChatRequestBody;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const requestedPortalRole = body.portalRole || caller.role;

    if (requestedPortalRole === 'admin' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Only administrators can use admin assistant mode.',
      });
      return;
    }
    if (requestedPortalRole === 'employer' && caller.role !== 'employer' && !caller.isAdmin) {
      res.status(403).json({
        error: 'Access denied: Workers cannot switch to employer assistant mode.',
      });
      return;
    }

    const portalRole = caller.isAdmin
      ? requestedPortalRole
      : caller.role === 'employer'
        ? 'employer'
        : 'candidate';
    const requestedModel =
      body.model === 'gemini-3.5-flash-lite' ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen';
    const rawHistory = Array.isArray(body.history) ? body.history.slice(-16) : [];

    if (!message) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    try {
      const { ai } = getAiClients();

      const roleContext =
        portalRole === 'employer'
          ? 'The user is an Employer on GoConnect hiring verified blue and grey collar workers (welders, electricians, forklift operators, drivers, CNC technicians, supervisors) with 30-day free replacement protection.'
          : portalRole === 'admin'
            ? 'The user is a Platform Administrator overseeing GoConnect verification queues, 30-day replacement claims, employer compliance, and workforce analytics.'
            : 'The user is an Employee / Candidate on GoConnect building their Digital Resume, verifying trade certificates, and applying to shift-based blue and grey collar jobs.';

      // Normalize history: drop leading model greeting turns and merge consecutive same-role turns
      const normalizedTurns: Array<{ role: 'user' | 'model'; text: string }> = [];
      for (const turn of rawHistory) {
        if (
          (turn.role !== 'user' && turn.role !== 'model') ||
          typeof turn.text !== 'string' ||
          !turn.text.trim()
        ) {
          continue;
        }
        const text = turn.text.trim();
        if (normalizedTurns.length === 0 && turn.role === 'model') {
          continue;
        }
        const prev = normalizedTurns[normalizedTurns.length - 1];
        if (prev && prev.role === turn.role) {
          prev.text = `${prev.text}\n${text}`;
        } else {
          normalizedTurns.push({ role: turn.role, text });
        }
      }
      // Ensure history ends on 'model' so the upcoming chat.sendMessage({ message }) is a 'user' turn
      if (normalizedTurns.length > 0 && normalizedTurns[normalizedTurns.length - 1].role === 'user') {
        normalizedTurns.pop();
      }

      const history = normalizedTurns.map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text }],
      }));

      const replyText = await withGeminiRetry(async () => {
        const chat = ai.chats.create({
          model: requestedModel,
          history,
          config: {
            systemInstruction: `You are GoConnect Assistant — a practical, multilingual workforce hiring helper. ${roleContext} Give concise, actionable advice in plain language (including wage comparisons, interview prep, safety checklists, and job description drafting).`,
          },
        });
        const response = await chat.sendMessage({ message });
        return response.text ?? 'I could not generate a response.';
      });

      res.json({
        reply: replyText,
        model: requestedModel,
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Chat request failed.');
      console.error('Gemini chat error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 5b. Audio Transcription for Chatbot Voice Input (gemini-3.5-transcribe)
  // --------------------------------------------------------------------------
  app.post('/api/ai/transcribe', async (req, res) => {
    const caller = await verifyCallerIdentity(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to use voice transcription.' });
      return;
    }

    const body = req.body as {
      audioBase64?: string;
      mimeType?: string;
      languageCode?: string;
    };
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const mimeType =
      typeof body.mimeType === 'string' && body.mimeType.trim()
        ? body.mimeType.trim().split(';')[0]
        : 'audio/webm';
    const languageCode = typeof body.languageCode === 'string' ? body.languageCode.trim() : 'en-IN';

    if (!audioBase64) {
      res.status(400).json({ error: 'No audio recording received to transcribe.' });
      return;
    }

    try {
      const { betaAi } = getAiClients();
      const langHint = languageCode.startsWith('hi')
        ? 'Hindi or Hinglish (prefer clear Devanagari or natural Hinglish as spoken)'
        : 'English (India) or Hindi/Hinglish if spoken';

      const response = await withGeminiRetry(() =>
        betaAi.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: audioBase64,
                },
              },
              {
                text: `Transcribe the spoken voice command or message accurately (${langHint}). Output only the exact spoken words with clean punctuation and no commentary.`,
              },
            ],
          },
        })
      );

      res.json({
        transcript: (response.text ?? '').trim(),
      });
    } catch (error) {
      const msg = formatGeminiErrorMessage(error, 'Audio transcription failed.');
      console.error('Audio transcribe error:', error);
      res.status(502).json({ error: msg });
    }
  });

  const httpServer = http.createServer(app);

  // --------------------------------------------------------------------------
  // 6. Live Speech-to-Speech Translation WebSocket (gemini-4-live-translate)
  // --------------------------------------------------------------------------
  const liveTranslateWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '';
    if (reqUrl.startsWith('/ws/live-translate')) {
      liveTranslateWss.handleUpgrade(request, socket, head, (ws) => {
        liveTranslateWss.emit('connection', ws, request);
      });
    }
  });

  liveTranslateWss.on('connection', (clientWs: WebSocket, request) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    const reqUrl = new URL(request.url || '/ws/live-translate', 'http://localhost');
    const targetLanguageCode = (reqUrl.searchParams.get('targetLang') || 'hi').slice(0, 12);
    const voiceName = (reqUrl.searchParams.get('voiceName') || '').trim();

    (async () => {
      try {
        const { betaAi } = getAiClients();

        const liveConfig: Record<string, any> = {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode,
            echoTargetLanguage: false,
          },
        };

        if (voiceName) {
          liveConfig.speechConfig = {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          };
        }

        const session = await betaAi.live.connect({
          model: 'gemini-4-live-translate',
          config: liveConfig,
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (closed || clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ interrupted: true }));
              }
              if (content?.inputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ inputTranscript: content.inputTranscription.text })
                );
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ outputTranscript: content.outputTranscription.text })
                );
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                }
              }
            },
            onerror: (err) => {
              if (!closed && clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(
                  JSON.stringify({
                    error: formatGeminiErrorMessage(err, 'Live translation session error.'),
                  })
                );
              }
            },
            onclose: () => {
              if (!closed && clientWs.readyState === WebSocket.OPEN) {
                clientWs.close();
              }
            },
          },
        });

        if (closed) {
          session.close();
          return;
        }
        liveSession = session;
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ ready: true, targetLanguageCode }));
        }
      } catch (err) {
        const msg = formatGeminiErrorMessage(err, 'Failed to connect live translator.');
        console.error('Live translate connect error:', err);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ error: msg }));
          clientWs.close();
        }
      }
    })();

    clientWs.on('message', (data) => {
      if (!liveSession || closed) return;
      try {
        const parsed = JSON.parse(data.toString());
        if (typeof parsed.audio === 'string' && parsed.audio.length > 0) {
          liveSession.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      closed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`GoConnect server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
