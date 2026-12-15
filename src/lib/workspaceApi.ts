import { clearWorkspaceAccessToken } from './firebase';

export class WorkspaceAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceAuthError';
  }
}

async function workspaceFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });

  if (res.status === 401) {
    clearWorkspaceAccessToken();
    throw new WorkspaceAuthError(
      'Your Google Workspace session expired. Please reconnect with Google to continue.'
    );
  }

  if (res.status === 204) {
    return {} as T;
  }

  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { message: text };
  }

  if (!res.ok) {
    const errBody = parsed as { error?: { message?: string }; message?: string };
    const message =
      errBody?.error?.message ||
      errBody?.message ||
      `Google Workspace API error (HTTP ${res.status})`;
    if (res.status === 403 && /insufficient|permission|scope/i.test(message)) {
      throw new WorkspaceAuthError(
        `Missing Google permission (${message}). Reconnect and grant all requested Google Workspace permissions.`
      );
    }
    throw new Error(message);
  }

  return parsed as T;
}

// ============================================================================
// Google Calendar API
// ============================================================================
export interface WorkspaceCalendarItem {
  id: string;
  summary: string;
  primary?: boolean;
  timeZone?: string;
}

export interface WorkspaceCalendarEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { email?: string; responseStatus?: string }[];
}

export async function listCalendars(token: string): Promise<WorkspaceCalendarItem[]> {
  const data = await workspaceFetch<{ items?: WorkspaceCalendarItem[] }>(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=20',
    token
  );
  return data.items ?? [];
}

export async function listCalendarEvents(
  token: string,
  calendarId = 'primary',
  maxResults = 15
): Promise<WorkspaceCalendarEvent[]> {
  const timeMin = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
    calendarId
  )}/events?timeMin=${encodeURIComponent(
    timeMin
  )}&singleEvents=true&orderBy=startTime&maxResults=${maxResults}`;
  const data = await workspaceFetch<{ items?: WorkspaceCalendarEvent[] }>(url, token);
  return data.items ?? [];
}

export async function createCalendarEvent(
  token: string,
  calendarId: string,
  event: {
    summary: string;
    description?: string;
    location?: string;
    startIso: string;
    endIso: string;
    attendeeEmail?: string;
  }
): Promise<WorkspaceCalendarEvent> {
  const payload: Record<string, unknown> = {
    summary: event.summary,
    description: event.description || '',
    location: event.location || '',
    start: { dateTime: event.startIso },
    end: { dateTime: event.endIso },
  };
  if (event.attendeeEmail && event.attendeeEmail.includes('@')) {
    payload.attendees = [{ email: event.attendeeEmail.trim() }];
  }

  return workspaceFetch<WorkspaceCalendarEvent>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    token,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteCalendarEvent(
  token: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  await workspaceFetch<Record<string, never>>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events/${encodeURIComponent(eventId)}`,
    token,
    { method: 'DELETE' }
  );
}

// ============================================================================
// Google Sheets API
// ============================================================================
export interface WorkspaceSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface WorkspaceSpreadsheetMeta {
  spreadsheetId: string;
  spreadsheetUrl?: string;
  properties?: { title?: string };
  sheets?: { properties?: { sheetId?: number; title?: string } }[];
}

export async function listSpreadsheets(token: string): Promise<WorkspaceSpreadsheetFile[]> {
  const q = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    q
  )}&pageSize=20&orderBy=modifiedTime desc&fields=${encodeURIComponent(
    'files(id,name,modifiedTime,webViewLink)'
  )}`;
  const data = await workspaceFetch<{ files?: WorkspaceSpreadsheetFile[] }>(url, token);
  return data.files ?? [];
}

export async function getSpreadsheetMetadata(
  token: string,
  spreadsheetId: string
): Promise<WorkspaceSpreadsheetMeta> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=${encodeURIComponent('spreadsheetId,spreadsheetUrl,properties.title,sheets.properties')}`;
  return workspaceFetch<WorkspaceSpreadsheetMeta>(url, token);
}

export async function readSheetValues(
  token: string,
  spreadsheetId: string,
  sheetTitle: string,
  cellRange = 'A1:Z50'
): Promise<string[][]> {
  const safeSheet = `'${sheetTitle.replace(/'/g, "''")}'!${cellRange}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(safeSheet)}`;
  const data = await workspaceFetch<{ values?: string[][] }>(url, token);
  return data.values ?? [];
}

export async function createSpreadsheetWithRows(
  token: string,
  title: string,
  tabTitle: string,
  headers: string[],
  rows: (string | number)[][]
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; rowCount: number }> {
  const created = await workspaceFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    sheets?: { properties?: { title?: string } }[];
  }>('https://sheets.googleapis.com/v4/spreadsheets', token, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: tabTitle } }],
    }),
  });

  const resolvedTab = created.sheets?.[0]?.properties?.title || tabTitle;
  const allRows = [headers, ...rows];
  const targetRange = `'${resolvedTab.replace(/'/g, "''")}'!A1`;

  await workspaceFetch<unknown>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      created.spreadsheetId
    )}/values/${encodeURIComponent(targetRange)}?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: targetRange,
        majorDimension: 'ROWS',
        values: allRows,
      }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    rowCount: rows.length,
  };
}

export async function appendRowsToSheet(
  token: string,
  spreadsheetId: string,
  sheetTitle: string,
  rows: (string | number)[][]
): Promise<number> {
  const safeRange = `'${sheetTitle.replace(/'/g, "''")}'!A1`;
  await workspaceFetch<unknown>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(safeRange)}:append?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        majorDimension: 'ROWS',
        values: rows,
      }),
    }
  );
  return rows.length;
}

// ============================================================================
// Google Drive API
// ============================================================================
export interface WorkspaceDriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

export async function listDriveFiles(
  token: string,
  searchQuery = ''
): Promise<WorkspaceDriveFile[]> {
  const cleanSearch = searchQuery.replace(/'/g, "\\'").trim();
  const q = cleanSearch
    ? `trashed=false and name contains '${cleanSearch}'`
    : 'trashed=false';
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    q
  )}&pageSize=20&orderBy=modifiedTime desc&fields=${encodeURIComponent(
    'files(id,name,mimeType,modifiedTime,size,webViewLink)'
  )}`;
  const data = await workspaceFetch<{ files?: WorkspaceDriveFile[] }>(url, token);
  return data.files ?? [];
}

export async function uploadTextFileToDrive(
  token: string,
  fileName: string,
  content: string,
  mimeType = 'text/plain'
): Promise<WorkspaceDriveFile> {
  const boundary = `goconnect_${Date.now()}`;
  const metadata = JSON.stringify({ name: fileName, mimeType });
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  return workspaceFetch<WorkspaceDriveFile>(
    `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${encodeURIComponent(
      'id,name,mimeType,modifiedTime,size,webViewLink'
    )}`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
}

export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  await workspaceFetch<Record<string, never>>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    token,
    { method: 'DELETE' }
  );
}

// ============================================================================
// Gmail API
// ============================================================================
export interface WorkspaceGmailSummary {
  id: string;
  threadId: string;
  snippet: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  bodyText?: string;
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64UrlUtf8(base64Url: string): string {
  try {
    const normalized = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  headers?: { name?: string; value?: string }[];
  parts?: GmailPayloadPart[];
}

function extractPlainTextFromPayload(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data);
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      const found = extractPlainTextFromPayload(part);
      if (found) return found;
    }
  }
  if (payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data);
  }
  return '';
}

function headerValue(
  headers: { name?: string; value?: string }[] | undefined,
  targetName: string
): string {
  if (!headers) return '';
  const match = headers.find((h) => h.name?.toLowerCase() === targetName.toLowerCase());
  return match?.value || '';
}

export async function listGmailMessages(
  token: string,
  searchQuery = '',
  maxResults = 10
): Promise<WorkspaceGmailSummary[]> {
  const qParam = searchQuery.trim() ? `&q=${encodeURIComponent(searchQuery.trim())}` : '';
  const listRes = await workspaceFetch<{ messages?: { id: string; threadId: string }[] }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}${qParam}`,
    token
  );
  const refs = listRes.messages ?? [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.map((ref) =>
      workspaceFetch<{
        id: string;
        threadId: string;
        snippet?: string;
        payload?: GmailPayloadPart;
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
          ref.id
        )}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`,
        token
      )
    )
  );

  return details.map((msg) => ({
    id: msg.id,
    threadId: msg.threadId,
    snippet: msg.snippet || '',
    subject: headerValue(msg.payload?.headers, 'Subject') || '(No Subject)',
    from: headerValue(msg.payload?.headers, 'From') || 'Unknown sender',
    to: headerValue(msg.payload?.headers, 'To') || '',
    date: headerValue(msg.payload?.headers, 'Date') || '',
  }));
}

export async function getGmailMessageDetail(
  token: string,
  messageId: string
): Promise<WorkspaceGmailSummary> {
  const msg = await workspaceFetch<{
    id: string;
    threadId: string;
    snippet?: string;
    payload?: GmailPayloadPart;
  }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
      messageId
    )}?format=full`,
    token
  );

  return {
    id: msg.id,
    threadId: msg.threadId,
    snippet: msg.snippet || '',
    subject: headerValue(msg.payload?.headers, 'Subject') || '(No Subject)',
    from: headerValue(msg.payload?.headers, 'From') || 'Unknown sender',
    to: headerValue(msg.payload?.headers, 'To') || '',
    date: headerValue(msg.payload?.headers, 'Date') || '',
    bodyText: extractPlainTextFromPayload(msg.payload) || msg.snippet || '',
  };
}

function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function sendGmailMessage(
  token: string,
  params: { to: string; subject: string; body: string }
): Promise<{ id: string }> {
  const safeTo = params.to.replace(/[\r\n]/g, '').trim();
  const safeSubject = params.subject.replace(/[\r\n]/g, ' ').trim();
  const rfcMessage = [
    `To: ${safeTo}`,
    `Subject: =?UTF-8?B?${encodeBase64Utf8(safeSubject)}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.body,
  ].join('\r\n');

  const raw = encodeBase64UrlUtf8(rfcMessage);
  return workspaceFetch<{ id: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    token,
    {
      method: 'POST',
      body: JSON.stringify({ raw }),
    }
  );
}

export async function trashGmailMessage(token: string, messageId: string): Promise<void> {
  await workspaceFetch<unknown>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
      messageId
    )}/trash`,
    token,
    { method: 'POST' }
  );
}
