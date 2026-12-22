import { addDoc, collection, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import { AdminRole, AuditModule, TicketPriority } from '../types/hiring';

export const SLA_HOURS_BY_PRIORITY: Record<TicketPriority, number> = {
  urgent: 1,
  high: 4,
  medium: 24,
  low: 48,
};

export const ADMIN_ROLE_LABELS: Record<AdminRole | 'candidate' | 'employer' | 'ai_agent', string> = {
  super_admin: 'Super Admin',
  support_agent: 'Support Agent',
  finance: 'Finance',
  candidate: 'Employee',
  employer: 'Employer',
  ai_agent: 'AI Support Assistant',
};

export const ADMIN_ROLE_PERMISSIONS: Record<AdminRole, string> = {
  super_admin: 'Full access to Support, Payments, Campaigns, and Admin Role management.',
  support_agent: 'Full Support ticket operations; read-only view on Payments and Campaigns.',
  finance: 'Full Payments, Plans, Refunds & Coupons operations; read-only view on Support and Campaigns.',
};

export function canManageSupport(role: AdminRole): boolean {
  return role === 'super_admin' || role === 'support_agent';
}

export function canManagePayments(role: AdminRole): boolean {
  return role === 'super_admin' || role === 'finance';
}

export function canManageCampaigns(role: AdminRole): boolean {
  return role === 'super_admin';
}

export function canManageAdmins(role: AdminRole): boolean {
  return role === 'super_admin';
}

export interface SlaTicketLike {
  status: string;
  slaHours: number;
  slaDueAt?: Timestamp;
  resolvedAt?: Timestamp;
  updatedAt?: Timestamp;
}

export function isTicketOverdue(ticket: SlaTicketLike, nowMs: number): boolean {
  if (ticket.status === 'resolved') return false;
  const dueMs = ticket.slaDueAt?.toMillis?.() ?? 0;
  return dueMs > 0 && nowMs > dueMs;
}

export function formatSlaCountdown(
  ticket: SlaTicketLike,
  nowMs: number
): { label: string; overdue: boolean; met: boolean } {
  const dueMs = ticket.slaDueAt?.toMillis?.() ?? 0;
  if (!dueMs) {
    return { label: `${ticket.slaHours}h SLA`, overdue: false, met: false };
  }

  if (ticket.status === 'resolved') {
    const resolvedMs = ticket.resolvedAt?.toMillis?.() ?? ticket.updatedAt?.toMillis?.() ?? nowMs;
    const met = resolvedMs <= dueMs;
    return {
      label: met ? 'SLA met' : 'Closed late',
      overdue: false,
      met,
    };
  }

  const diffMs = dueMs - nowMs;
  const absMins = Math.floor(Math.abs(diffMs) / 60000);
  const hours = Math.floor(absMins / 60);
  const mins = absMins % 60;
  const formatted = `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;

  if (diffMs < 0) {
    return {
      label: `Overdue ${formatted}`,
      overdue: true,
      met: false,
    };
  }

  return {
    label: `${formatted} left`,
    overdue: false,
    met: false,
  };
}

export function computeSlaDueTimestamp(priority: TicketPriority, baseMs = Date.now()): Timestamp {
  const hours = SLA_HOURS_BY_PRIORITY[priority];
  return Timestamp.fromMillis(baseMs + hours * 3600 * 1000);
}

export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface AuditContext {
  actorUid: string;
  actorEmail: string;
  actorName: string;
  actorRole: AdminRole;
}

export async function logAdminAudit(
  ctx: AuditContext,
  entry: {
    module: AuditModule;
    action: string;
    targetCollection: string;
    targetId: string;
    summary: string;
  }
): Promise<void> {
  if (!ctx.actorUid) return;
  try {
    await addDoc(collection(db, 'auditLog'), {
      actorUid: ctx.actorUid.slice(0, 128),
      actorEmail: (ctx.actorEmail || 'admin@goconnect.local').slice(0, 160),
      actorName: (ctx.actorName || 'Platform Admin').trim().slice(0, 120) || 'Platform Admin',
      actorRole: ctx.actorRole,
      module: entry.module,
      action: entry.action.trim().slice(0, 80) || 'admin_action',
      targetCollection: entry.targetCollection.trim().slice(0, 60) || 'system',
      targetId: entry.targetId.trim().slice(0, 128) || 'unknown',
      summary: entry.summary.trim().slice(0, 500) || 'Admin action recorded',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Unable to append auditLog entry:', err);
  }
}
