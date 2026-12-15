import { getAuthHeaders } from './firebase';

export interface AiSearchMatch {
  id: string;
  reason: string;
  relevanceScore: number;
}

export interface AiSearchResponse {
  summary: string;
  matches: AiSearchMatch[];
}

export async function runAiSearch(params: {
  query: string;
  mode: 'jobs' | 'resumes';
  items: { id: string; summary: string }[];
}): Promise<AiSearchResponse> {
  const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
  const response = await fetch('/api/ai-search', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error || 'AI search failed. Please try again.');
  }

  return payload as AiSearchResponse;
}
