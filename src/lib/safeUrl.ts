/**
 * Allows only explicit http: and https: URLs so untrusted values cannot inject
 * javascript:, data:, or vbscript: URIs into links or frames.
 */
export function sanitizeSafeHttpUrl(rawUrl: string | null | undefined): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}
