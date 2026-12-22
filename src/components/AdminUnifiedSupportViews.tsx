import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  ExternalLink,
  GitMerge,
  MessageCircle,
  PhoneCall,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ADMIN_ROLE_LABELS,
  AuditContext,
  computeSlaDueTimestamp,
  formatSlaCountdown,
  isTicketOverdue,
  logAdminAudit,
} from '../lib/adminOps';
import {
  buildWhatsappThreadLink,
  CALLBACK_TIME_SLOTS,
  CHAT_LANGUAGE_OPTIONS,
  computeTicketRouting,
  DEFAULT_KB_ARTICLES,
  DESK_LABELS,
} from '../lib/supportService';
import {
  AuditLogEntry,
  KbArticle,
  RoutingDesk,
  SupportCallback,
  SupportChatMessage,
  SupportChatSession,
  SupportDomain,
  SupportFeedbackRecord,
  SupportTicket,
  TicketMessage,
  TicketPriority,
  TicketStatus,
  UnifiedSupportTicket,
  UnifiedTicketStatus,
} from '../types/hiring';

const UNIFIED_STATUS_LABELS: Record<UnifiedTicketStatus, string> = {
  received: 'Received',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  resolved: 'Resolved',
};

const OPS_STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  waiting_on_user: 'Waiting on User',
  resolved: 'Resolved',
};

const UNIFIED_STATUS_BADGE: Record<UnifiedTicketStatus, string> = {
  received: 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--border)]',
  assigned: 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)]/35',
  in_progress: 'bg-[var(--amber-tint)] text-[var(--amber)] border-[var(--amber)]/35',
  resolved: 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35',
};

const PRIORITY_CLASS: Record<TicketPriority, string> = {
  urgent: 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/35',
  high: 'bg-[var(--amber-tint)] text-[var(--amber)] border-[var(--amber)]/35',
  medium: 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)]/35',
  low: 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]',
};

const AGENT_CANNED_REPLIES = [
  {
    label: 'KYC Verification Under Review',
    body: 'Thanks for reaching out. Our verification desk is reviewing your submitted ID/GST document and will update your status shortly.',
  },
  {
    label: '30-Day Free Replacement Initiated',
    body: 'We have logged your 30-day ₹0 replacement request and assigned a coordinator to shortlist replacement workers.',
  },
  {
    label: 'Billing & GST Invoice Checked',
    body: 'Our Finance desk has reviewed your invoice and credit balance. Please check the Billing & Invoices section or reply here for further help.',
  },
  {
    label: 'Issue Resolved Confirmation',
    body: 'This issue has been resolved on our end. You can reopen the ticket anytime or rate this support interaction.',
  },
];

interface CombinedTicketItem {
  key: string;
  source: 'unified' | 'ops';
  originLabel: string;
  id: string;
  ticketCode: string;
  domain: SupportDomain;
  uid: string;
  raisedByName: string;
  raisedByEmail: string;
  whatsappPhone: string;
  routingDesk: RoutingDesk;
  priority: TicketPriority;
  isPayingEmployer: boolean;
  slaHours: number;
  slaDueAt: Timestamp;
  normalizedStage: UnifiedTicketStatus;
  subject: string;
  description: string;
  assigneeUid: string;
  assigneeName: string;
  escalated: boolean;
  reopenCount: number;
  feedbackRating: number;
  createdAtMs: number;
  rawUnified?: UnifiedSupportTicket;
  rawOps?: SupportTicket;
}

function mapOpsStatusToUnifiedStage(status: TicketStatus): UnifiedTicketStatus {
  if (status === 'open') return 'received';
  if (status === 'waiting_on_user') return 'assigned';
  if (status === 'in_progress') return 'in_progress';
  return 'resolved';
}

interface UnifiedQueueProps {
  tickets: UnifiedSupportTicket[];
  opsTickets?: SupportTicket[];
  chatMessages: SupportChatMessage[];
  ticketMessages?: TicketMessage[];
  assigneeOptions: Array<{ uid: string; label: string }>;
  canEdit: boolean;
  auditCtx: AuditContext;
  userId: string;
  userName: string;
  nowMs: number;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminUnifiedTicketsPanel({
  tickets,
  opsTickets = [],
  chatMessages,
  ticketMessages = [],
  assigneeOptions,
  canEdit,
  auditCtx,
  userId,
  userName,
  nowMs,
  onFeedback,
  onError,
}: UnifiedQueueProps) {
  const [domainFilter, setDomainFilter] = useState<'all' | SupportDomain>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | UnifiedTicketStatus | 'overdue'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'unified' | 'ops'>('all');
  const [deskFilter, setDeskFilter] = useState<'all' | RoutingDesk>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TicketPriority>('all');
  const [search, setSearch] = useState('');
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyChannel, setReplyChannel] = useState<'in_app' | 'whatsapp'>('in_app');
  const [opsReplyInternal, setOpsReplyInternal] = useState(false);
  const [sending, setSending] = useState(false);
  const [showMergeBox, setShowMergeBox] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');

  const combinedTickets: CombinedTicketItem[] = useMemo(() => {
    const unifiedItems: CombinedTicketItem[] = tickets.map((t) => ({
      key: `unified_${t.id}`,
      source: 'unified',
      originLabel: t.whatsappPhone
        ? 'Help Hub · WhatsApp'
        : t.contextPage?.toLowerCase().includes('ai')
          ? 'AI Support'
          : 'Help Hub',
      id: t.id,
      ticketCode: t.ticketCode,
      domain: t.domain,
      uid: t.uid,
      raisedByName: t.raisedByName,
      raisedByEmail: t.raisedByEmail,
      whatsappPhone: t.whatsappPhone,
      routingDesk: t.routingDesk,
      priority: t.priority,
      isPayingEmployer: t.isPayingEmployer,
      slaHours: t.slaHours,
      slaDueAt: t.slaDueAt,
      normalizedStage: t.status,
      subject: t.subject,
      description: t.description,
      assigneeUid: t.assigneeUid,
      assigneeName: t.assigneeName,
      escalated: t.escalated,
      reopenCount: t.reopenCount,
      feedbackRating: t.feedbackRating,
      createdAtMs: t.createdAt?.toMillis?.() ?? 0,
      rawUnified: t,
    }));

    const opsItems: CombinedTicketItem[] = opsTickets.map((t) => {
      const routing = computeTicketRouting({
        category: t.category,
        domain: t.userType,
        isPayingEmployer: false,
      });
      return {
        key: `ops_${t.id}`,
        source: 'ops',
        originLabel: 'Ops Ticket',
        id: t.id,
        ticketCode: t.ticketCode,
        domain: t.userType,
        uid: t.userId,
        raisedByName: t.raisedByName,
        raisedByEmail: t.raisedByEmail,
        whatsappPhone: '',
        routingDesk: routing.routingDesk,
        priority: t.priority,
        isPayingEmployer: false,
        slaHours: t.slaHours,
        slaDueAt: t.slaDueAt,
        normalizedStage: mapOpsStatusToUnifiedStage(t.status),
        subject: t.subject,
        description: t.description,
        assigneeUid: t.assigneeUid,
        assigneeName: t.assigneeName,
        escalated: t.escalated,
        reopenCount: 0,
        feedbackRating: 0,
        createdAtMs: t.createdAt?.toMillis?.() ?? 0,
        rawOps: t,
      };
    });

    return [...unifiedItems, ...opsItems].sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [tickets, opsTickets]);

  const domainCounts = useMemo(
    () => ({
      all: combinedTickets.length,
      candidate: combinedTickets.filter((t) => t.domain === 'candidate').length,
      employer: combinedTickets.filter((t) => t.domain === 'employer').length,
    }),
    [combinedTickets]
  );

  const domainScopedTickets = useMemo(() => {
    if (domainFilter === 'all') return combinedTickets;
    return combinedTickets.filter((t) => t.domain === domainFilter);
  }, [combinedTickets, domainFilter]);

  const checkItemOverdue = (item: CombinedTicketItem) => {
    if (item.rawUnified) return isTicketOverdue(item.rawUnified, nowMs);
    if (item.rawOps) return isTicketOverdue(item.rawOps, nowMs);
    return false;
  };

  const getItemSlaCountdown = (item: CombinedTicketItem) => {
    if (item.rawUnified) return formatSlaCountdown(item.rawUnified, nowMs);
    return formatSlaCountdown(item.rawOps!, nowMs);
  };

  const statusCounts = useMemo(
    () => ({
      all: domainScopedTickets.length,
      received: domainScopedTickets.filter((t) => t.normalizedStage === 'received').length,
      assigned: domainScopedTickets.filter((t) => t.normalizedStage === 'assigned').length,
      in_progress: domainScopedTickets.filter((t) => t.normalizedStage === 'in_progress').length,
      resolved: domainScopedTickets.filter((t) => t.normalizedStage === 'resolved').length,
      overdue: domainScopedTickets.filter((t) => checkItemOverdue(t)).length,
    }),
    [domainScopedTickets, nowMs]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return domainScopedTickets.filter((t) => {
      if (sourceFilter !== 'all' && t.source !== sourceFilter) return false;
      if (statusFilter === 'overdue') {
        if (!checkItemOverdue(t)) return false;
      } else if (statusFilter !== 'all' && t.normalizedStage !== statusFilter) {
        return false;
      }
      if (deskFilter !== 'all' && t.routingDesk !== deskFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        t.ticketCode.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.raisedByName.toLowerCase().includes(q) ||
        t.whatsappPhone.toLowerCase().includes(q) ||
        t.routingDesk.toLowerCase().includes(q) ||
        t.originLabel.toLowerCase().includes(q)
      );
    });
  }, [domainScopedTickets, sourceFilter, statusFilter, deskFilter, priorityFilter, search, nowMs]);

  const activeItem = useMemo(
    () => combinedTickets.find((t) => t.key === activeKey) ?? null,
    [combinedTickets, activeKey]
  );

  const activeUnifiedThread = useMemo(() => {
    if (!activeItem?.rawUnified) return [];
    const t = activeItem.rawUnified;
    return chatMessages.filter(
      (m) =>
        m.ticketId === t.id ||
        (t.whatsappPhone && m.whatsappPhone && m.whatsappPhone === t.whatsappPhone && m.uid === t.uid)
    );
  }, [chatMessages, activeItem]);

  const activeOpsThread = useMemo(() => {
    if (!activeItem?.rawOps) return [];
    return ticketMessages
      .filter((m) => m.ticketId === activeItem.id)
      .sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
  }, [ticketMessages, activeItem]);

  const handleUnifiedStatusChange = async (
    ticket: UnifiedSupportTicket,
    next: UnifiedTicketStatus
  ) => {
    if (!canEdit || ticket.status === next) return;
    onError('');
    try {
      const payload: Record<string, unknown> = {
        status: next,
        updatedAt: serverTimestamp(),
      };
      if (next === 'assigned' && !ticket.assignedAt) {
        payload.assignedAt = serverTimestamp();
        if (!ticket.assigneeUid) {
          payload.assigneeUid = userId;
          payload.assigneeName = userName.slice(0, 120);
        }
      }
      if (next === 'in_progress' && !ticket.inProgressAt) {
        payload.inProgressAt = serverTimestamp();
      }
      if (next === 'resolved') {
        payload.resolvedAt = serverTimestamp();
      }
      await updateDoc(doc(db, 'supportTickets', ticket.id), payload);
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: `unified_ticket_${next}`,
        targetCollection: 'supportTickets',
        targetId: ticket.id,
        summary: `Moved ${ticket.ticketCode} (${ticket.domain}) to ${UNIFIED_STATUS_LABELS[next]}`,
      });
      onFeedback(`Updated ${ticket.ticketCode} to ${UNIFIED_STATUS_LABELS[next]}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `supportTickets/${ticket.id}`);
      onError('Unable to update ticket status.');
    }
  };

  const handleOpsStatusChange = async (ticket: SupportTicket, next: TicketStatus) => {
    if (!canEdit || ticket.status === next) return;
    onError('');
    try {
      const payload: Record<string, unknown> = {
        status: next,
        updatedAt: serverTimestamp(),
      };
      if (next === 'resolved') {
        payload.resolvedAt = serverTimestamp();
      }
      await updateDoc(doc(db, 'tickets', ticket.id), payload);
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: next === 'resolved' ? 'ticket_resolved' : 'ticket_status_updated',
        targetCollection: 'tickets',
        targetId: ticket.id,
        summary: `Updated ${ticket.ticketCode} status from ${ticket.status} to ${next}`,
      });
      onFeedback(`Updated ${ticket.ticketCode} status to ${OPS_STATUS_LABELS[next]}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tickets/${ticket.id}`);
      onError('Unable to update ops ticket status.');
    }
  };

  const handleAssigneeChange = async (item: CombinedTicketItem, nextUid: string) => {
    if (!canEdit || item.assigneeUid === nextUid) return;
    const found = assigneeOptions.find((a) => a.uid === nextUid);
    const nextName = nextUid ? found?.label.split(' (')[0] || nextUid : '';
    const collName = item.source === 'unified' ? 'supportTickets' : 'tickets';

    try {
      const payload: Record<string, unknown> = {
        assigneeUid: nextUid,
        assigneeName: (nextName || (item.source === 'ops' ? 'Unassigned' : '')).slice(0, 120),
        updatedAt: serverTimestamp(),
      };
      if (item.source === 'unified' && nextUid && item.rawUnified?.status === 'received') {
        payload.status = 'assigned';
        payload.assignedAt = serverTimestamp();
      }
      await updateDoc(doc(db, collName, item.id), payload);
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: `${item.source}_ticket_assigned`,
        targetCollection: collName,
        targetId: item.id,
        summary: `Assigned ${item.ticketCode} to ${nextName || 'Unassigned'}`,
      });
      onFeedback(`Assigned ${item.ticketCode} to ${nextName || 'Unassigned'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${collName}/${item.id}`);
    }
  };

  const handleEscalate = async (item: CombinedTicketItem) => {
    if (!canEdit) return;
    try {
      if (item.source === 'unified' && item.rawUnified) {
        const routing = computeTicketRouting({
          category: item.rawUnified.category,
          domain: item.domain,
          isPayingEmployer: true,
        });
        await updateDoc(doc(db, 'supportTickets', item.id), {
          priority: 'urgent',
          slaHours: 1,
          slaDueAt: routing.slaDueAt,
          escalated: true,
          updatedAt: serverTimestamp(),
        });
      } else if (item.rawOps) {
        const slaDueAt = computeSlaDueTimestamp('urgent', Date.now());
        await updateDoc(doc(db, 'tickets', item.id), {
          priority: 'urgent',
          slaHours: 1,
          slaDueAt,
          escalated: true,
          updatedAt: serverTimestamp(),
        });
        await addDoc(collection(db, 'ticketMessages'), {
          ticketId: item.id,
          senderId: userId,
          senderName: userName.slice(0, 120),
          senderRole: 'admin',
          isInternal: true,
          body: `Ticket escalated to Urgent (1h SLA) by ${userName}.`,
          createdAt: serverTimestamp(),
        });
      }
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: 'ticket_escalated',
        targetCollection: item.source === 'unified' ? 'supportTickets' : 'tickets',
        targetId: item.id,
        summary: `Escalated ${item.ticketCode} to Urgent (1h SLA)`,
      });
      onFeedback(`Escalated ${item.ticketCode} to Urgent (1h SLA).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${item.source}/${item.id}`);
    }
  };

  const handleMergeOpsTicket = async () => {
    if (!canEdit || !activeItem?.rawOps || !mergeTargetId || mergeTargetId === activeItem.id) {
      return;
    }
    const target = opsTickets.find((t) => t.id === mergeTargetId);
    if (!target) return;
    try {
      await updateDoc(doc(db, 'tickets', activeItem.id), {
        status: 'resolved',
        mergedIntoTicketId: target.id,
        resolvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'ticketMessages'), {
        ticketId: activeItem.id,
        senderId: userId,
        senderName: userName.slice(0, 120),
        senderRole: 'admin',
        isInternal: true,
        body: `Merged into ${target.ticketCode} (${target.subject}).`,
        createdAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'ticketMessages'), {
        ticketId: target.id,
        senderId: userId,
        senderName: userName.slice(0, 120),
        senderRole: 'admin',
        isInternal: true,
        body: `Merged ${activeItem.ticketCode} (${activeItem.subject}) into this ticket.`,
        createdAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: 'ticket_merged',
        targetCollection: 'tickets',
        targetId: activeItem.id,
        summary: `Merged ${activeItem.ticketCode} into ${target.ticketCode}`,
      });
      setShowMergeBox(false);
      setMergeTargetId('');
      onFeedback(`Merged ${activeItem.ticketCode} into ${target.ticketCode}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tickets/${activeItem.id}`);
    }
  };

  const handleSendAgentReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !activeItem) return;
    const text = replyText.trim();
    if (!text) return;
    setSending(true);
    try {
      if (activeItem.source === 'unified' && activeItem.rawUnified) {
        const t = activeItem.rawUnified;
        await addDoc(collection(db, 'chatMessages'), {
          sessionId: `ticket_${t.id}`,
          ticketId: t.id,
          uid: t.uid,
          domain: t.domain,
          channel: replyChannel,
          sender: 'agent',
          senderName: userName.slice(0, 120),
          text: text.slice(0, 3800),
          language: t.contextLanguage || 'en',
          confidence: 1,
          lowConfidence: false,
          attachmentName: '',
          attachmentDataUrl: '',
          suggestedActions: [],
          feedbackVote: 'none',
          whatsappPhone: t.whatsappPhone || '',
          createdAt: serverTimestamp(),
        });

        if (t.status === 'received' || t.status === 'assigned') {
          await updateDoc(doc(db, 'supportTickets', t.id), {
            status: 'in_progress',
            inProgressAt: t.inProgressAt ?? serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(doc(db, 'supportTickets', t.id), {
            updatedAt: serverTimestamp(),
          });
        }

        await logAdminAudit(auditCtx, {
          module: 'support',
          action: 'unified_ticket_reply',
          targetCollection: 'chatMessages',
          targetId: t.id,
          summary: `Sent ${replyChannel} reply on ${t.ticketCode}`,
        });
      } else if (activeItem.rawOps) {
        const t = activeItem.rawOps;
        await addDoc(collection(db, 'ticketMessages'), {
          ticketId: t.id,
          senderId: userId,
          senderName: userName.slice(0, 120),
          senderRole: 'admin',
          isInternal: opsReplyInternal,
          body: text.slice(0, 3000),
          createdAt: serverTimestamp(),
        });
        const ticketUpdate: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (!opsReplyInternal) {
          if (!t.firstRespondedAt) ticketUpdate.firstRespondedAt = serverTimestamp();
          if (t.status === 'open') ticketUpdate.status = 'waiting_on_user';
        }
        await updateDoc(doc(db, 'tickets', t.id), ticketUpdate);
        await logAdminAudit(auditCtx, {
          module: 'support',
          action: opsReplyInternal ? 'ticket_internal_note' : 'ticket_reply_sent',
          targetCollection: 'ticketMessages',
          targetId: t.id,
          summary: `${opsReplyInternal ? 'Added internal note' : 'Sent reply'} on ${t.ticketCode}`,
        });
      }

      setReplyText('');
      onFeedback(`Reply logged on ${activeItem.ticketCode}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'supportReply');
      onError('Could not save agent reply.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Domain Filter Chips with Separate Live Counts */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter tickets by domain">
            {(
              [
                { id: 'all', label: 'All Tickets', count: domainCounts.all },
                { id: 'candidate', label: 'Employee', count: domainCounts.candidate },
                { id: 'employer', label: 'Employer', count: domainCounts.employer },
              ] as Array<{ id: 'all' | SupportDomain; label: string; count: number }>
            ).map((chip) => {
              const active = domainFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setDomainFilter(chip.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-all min-h-[38px] cursor-pointer active:scale-[0.98] ${
                    active
                      ? chip.id === 'employer'
                        ? 'bg-[var(--green-fill)] text-[var(--on-green)] border-[var(--green-fill)]'
                        : 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                      : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-black/10">
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </div>

          <span className="text-[11px] text-[var(--text-muted)]">
            Includes user-raised, AI Chat, WhatsApp-linked &amp; Ops Desk tickets with live SLAs.
          </span>
        </div>

        {/* Status Chips */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]">
          {(
            [
              { id: 'all', label: 'All', count: statusCounts.all },
              { id: 'received', label: 'Received / Open', count: statusCounts.received },
              { id: 'assigned', label: 'Assigned / Waiting', count: statusCounts.assigned },
              { id: 'in_progress', label: 'In Progress', count: statusCounts.in_progress },
              { id: 'resolved', label: 'Resolved', count: statusCounts.resolved },
              { id: 'overdue', label: 'SLA Overdue', count: statusCounts.overdue },
            ] as Array<{ id: 'all' | UnifiedTicketStatus | 'overdue'; label: string; count: number }>
          ).map((st) => {
            const active = statusFilter === st.id;
            const danger = st.id === 'overdue' && st.count > 0;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer active:scale-[0.98] ${
                  active
                    ? danger
                      ? 'bg-[var(--danger)] text-white border-[var(--danger)]'
                      : 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)]/40'
                    : danger
                      ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/30'
                      : 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
                }`}
              >
                <span>{st.label}</span>
                <span className="font-mono tabular-nums text-[11px]">{st.count}</span>
              </button>
            );
          })}
        </div>

        {/* Search + Source + Desk + Priority */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, phone, name, subject..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
            />
          </div>

          <select
            aria-label="Filter by ticket source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | 'unified' | 'ops')}
            className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
          >
            <option value="all">All Ticket Channels</option>
            <option value="unified">User / AI / WhatsApp</option>
            <option value="ops">Ops Desk Tickets</option>
          </select>

          <select
            aria-label="Filter by routing desk"
            value={deskFilter}
            onChange={(e) => setDeskFilter(e.target.value as 'all' | RoutingDesk)}
            className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
          >
            <option value="all">All Routing Desks</option>
            {(Object.keys(DESK_LABELS) as RoutingDesk[]).map((desk) => (
              <option key={desk} value={desk}>
                {DESK_LABELS[desk]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | TicketPriority)}
            className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
          >
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </div>

      {/* Unified Queue Table */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-[var(--text)]">
              {combinedTickets.length === 0
                ? 'No support tickets raised yet'
                : 'No tickets match your selected filters'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Every ticket raised by Employees, Employers, AI Support, WhatsApp, or Operations appears here interactively.
            </p>
          </div>
        ) : (
          <div className="gc-table-scroll">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-3 py-3 font-semibold">Code</th>
                  <th className="px-3 py-3 font-semibold">Issue &amp; Origin</th>
                  <th className="px-3 py-3 font-semibold">Domain &amp; User</th>
                  <th className="px-3 py-3 font-semibold">Desk</th>
                  <th className="px-3 py-3 font-semibold">Priority</th>
                  <th className="px-3 py-3 font-semibold">Status / Stage</th>
                  <th className="px-3 py-3 font-semibold">Assignee</th>
                  <th className="px-3 py-3 font-semibold text-right">SLA Timer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filtered.map((item) => {
                  const sla = getItemSlaCountdown(item);
                  return (
                    <tr
                      key={item.key}
                      className={`hover:bg-[var(--surface-2)] ${
                        activeKey === item.key ? 'bg-[var(--blue-tint)]' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5 font-mono font-semibold text-[var(--blue-text)] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveKey(item.key);
                            setShowMergeBox(false);
                          }}
                          className="hover:underline cursor-pointer"
                        >
                          {item.ticketCode}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveKey(item.key);
                            setShowMergeBox(false);
                          }}
                          className="text-left font-semibold text-[var(--text)] hover:text-[var(--blue-text)] truncate block w-full cursor-pointer"
                        >
                          {item.subject}
                        </button>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]">
                          <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-muted)] font-semibold">
                            {item.originLabel}
                          </span>
                          {item.isPayingEmployer && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--green-tint)] text-[var(--green-text)] font-semibold">
                              Paid Priority
                            </span>
                          )}
                          {item.escalated && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--danger-tint)] text-[var(--danger)] font-semibold">
                              Escalated
                            </span>
                          )}
                          {item.reopenCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--amber-tint)] text-[var(--amber)] font-semibold">
                              Reopened x{item.reopenCount}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-medium text-[var(--text)]">{item.raisedByName}</div>
                        <span
                          className={`inline-flex px-1.5 py-0.5 mt-0.5 text-[10px] font-semibold rounded border ${
                            item.domain === 'employer'
                              ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/30'
                              : 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)]/30'
                          }`}
                        >
                          {item.domain === 'employer' ? 'Employer' : 'Employee'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]">
                          {item.routingDesk}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border capitalize ${PRIORITY_CLASS[item.priority]}`}
                        >
                          {item.priority}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {item.source === 'unified' && item.rawUnified ? (
                          <select
                            aria-label={`Stage for ${item.ticketCode}`}
                            disabled={!canEdit}
                            value={item.rawUnified.status}
                            onChange={(e) =>
                              handleUnifiedStatusChange(
                                item.rawUnified!,
                                e.target.value as UnifiedTicketStatus
                              )
                            }
                            className={`px-2 py-1 text-xs font-semibold border rounded-md cursor-pointer ${UNIFIED_STATUS_BADGE[item.rawUnified.status]}`}
                          >
                            {(Object.keys(UNIFIED_STATUS_LABELS) as UnifiedTicketStatus[]).map((s) => (
                              <option key={s} value={s} className="bg-[var(--bg)] text-[var(--text)]">
                                {UNIFIED_STATUS_LABELS[s]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          item.rawOps && (
                            <select
                              aria-label={`Status for ${item.ticketCode}`}
                              disabled={!canEdit}
                              value={item.rawOps.status}
                              onChange={(e) =>
                                handleOpsStatusChange(item.rawOps!, e.target.value as TicketStatus)
                              }
                              className={`px-2 py-1 text-xs font-semibold border rounded-md cursor-pointer ${UNIFIED_STATUS_BADGE[item.normalizedStage]}`}
                            >
                              {(Object.keys(OPS_STATUS_LABELS) as TicketStatus[]).map((s) => (
                                <option key={s} value={s} className="bg-[var(--bg)] text-[var(--text)]">
                                  {OPS_STATUS_LABELS[s]}
                                </option>
                              ))}
                            </select>
                          )
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <select
                          aria-label={`Assignee for ${item.ticketCode}`}
                          disabled={!canEdit}
                          value={item.assigneeUid}
                          onChange={(e) => handleAssigneeChange(item, e.target.value)}
                          className="px-2 py-1 text-xs border border-[var(--border)] rounded-md bg-[var(--bg)] text-[var(--text)] max-w-[140px] cursor-pointer"
                        >
                          <option value="">Unassigned</option>
                          {assigneeOptions.map((a) => (
                            <option key={a.uid} value={a.uid}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums rounded-md border ${
                            sla.overdue
                              ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/35'
                              : sla.met
                                ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35'
                                : 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--border)]'
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          {sla.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Unified Interactive Ticket Detail Drawer (supports BOTH supportTickets & ops tickets) */}
      {activeItem && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/55">
          <div className="w-full max-w-2xl bg-[var(--surface)] h-[100dvh] border-l border-[var(--border)] shadow-xl flex flex-col pb-[env(safe-area-inset-bottom)]">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[var(--border)] flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[var(--blue-text)]">
                    {activeItem.ticketCode}
                  </span>
                  <span className="px-2 py-0.5 text-[10px] font-semibold rounded border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]">
                    {activeItem.originLabel}
                  </span>
                  <span className="px-2 py-0.5 text-[10px] font-semibold rounded border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]">
                    {activeItem.routingDesk}
                  </span>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-semibold rounded border capitalize ${PRIORITY_CLASS[activeItem.priority]}`}
                  >
                    {activeItem.priority}
                  </span>
                  {activeItem.isPayingEmployer && (
                    <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-[var(--green-tint)] text-[var(--green-text)]">
                      Paying Employer Priority
                    </span>
                  )}
                </div>
                <h3 className="font-display text-base font-bold text-[var(--text)]">
                  {activeItem.subject}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close ticket detail"
                onClick={() => {
                  setActiveKey(null);
                  setShowMergeBox(false);
                }}
                className="p-2 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer active:scale-95 transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-2.5 bg-[var(--surface-2)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {activeItem.priority !== 'urgent' && (
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => handleEscalate(activeItem)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--danger)]/35 bg-[var(--bg)] text-[var(--danger)] hover:bg-[var(--danger-tint)] disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    Escalate (1h)
                  </button>
                )}

                {activeItem.source === 'ops' && opsTickets.length > 1 && (
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setShowMergeBox((v) => !v)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                    Merge
                  </button>
                )}

                {activeItem.normalizedStage !== 'resolved' ? (
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() =>
                      activeItem.rawUnified
                        ? handleUnifiedStatusChange(activeItem.rawUnified, 'resolved')
                        : activeItem.rawOps && handleOpsStatusChange(activeItem.rawOps, 'resolved')
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--green-fill)] text-[var(--on-green)] hover:brightness-110 disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Mark Resolved
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() =>
                      activeItem.rawUnified
                        ? handleUnifiedStatusChange(activeItem.rawUnified, 'received')
                        : activeItem.rawOps && handleOpsStatusChange(activeItem.rawOps, 'open')
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 text-[var(--blue-text)] hover:brightness-95 disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reopen
                  </button>
                )}

                {activeItem.whatsappPhone && (
                  <a
                    href={buildWhatsappThreadLink({
                      ticketCode: activeItem.ticketCode,
                      domain: activeItem.domain,
                      phone: activeItem.whatsappPhone,
                      subject: activeItem.subject,
                    })}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--green-text)]/40 bg-[var(--green-tint)] text-[var(--green-text)] hover:brightness-95"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp Thread
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text)]">
                {getItemSlaCountdown(activeItem).label}
              </span>
            </div>

            {showMergeBox && activeItem.source === 'ops' && (
              <div className="px-5 py-3 bg-[var(--amber-tint)] border-b border-[var(--amber)]/35 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text)]">Merge into target:</span>
                <select
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                  className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] px-2.5 py-1.5 text-xs border border-[var(--amber)]/40 rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Choose target ticket...</option>
                  {opsTickets
                    .filter((t) => t.id !== activeItem.id && t.status !== 'resolved')
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.ticketCode} — {t.subject}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!mergeTargetId}
                  onClick={handleMergeOpsTicket}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  Confirm Merge
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Auto-Captured Context */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                <div className="min-w-0">
                  <span className="text-[10px] uppercase text-[var(--text-muted)] block">Domain</span>
                  <span className="font-semibold text-[var(--text)] break-words">
                    {activeItem.domain === 'employer' ? 'Employer' : 'Employee'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase text-[var(--text-muted)] block">Page / Desk</span>
                  <span className="font-semibold text-[var(--text)] break-words">
                    {activeItem.rawUnified?.contextPage || activeItem.routingDesk}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase text-[var(--text-muted)] block">Plan</span>
                  <span className="font-semibold text-[var(--text)] break-words">
                    {activeItem.rawUnified?.contextPlan || 'Standard / Ops'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase text-[var(--text-muted)] block">Email / User</span>
                  <span className="font-semibold text-[var(--text)] truncate block">
                    {activeItem.raisedByEmail || activeItem.raisedByName}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-[var(--text-muted)] block">WhatsApp</span>
                  <span className="font-mono text-[var(--text)]">
                    {activeItem.whatsappPhone || 'Not linked'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-[var(--text-muted)] block">Feedback</span>
                  <span className="font-semibold text-[var(--text)]">
                    {activeItem.feedbackRating > 0 ? `${activeItem.feedbackRating} / 5` : 'Pending'}
                  </span>
                </div>
                {activeItem.rawUnified?.contextLastError && (
                  <div className="col-span-2 sm:col-span-3 pt-1 border-t border-[var(--border)]">
                    <span className="text-[10px] uppercase text-[var(--danger)] block">
                      Captured Error Context
                    </span>
                    <code className="text-[11px] font-mono text-[var(--danger)] break-all">
                      {activeItem.rawUnified.contextLastError}
                    </code>
                  </div>
                )}
              </div>

              {/* Description & Attachments */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-2">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {activeItem.raisedByName} — Initial Description
                </div>
                <p className="text-xs text-[var(--text)] whitespace-pre-wrap">
                  {activeItem.description}
                </p>
                {activeItem.rawUnified && activeItem.rawUnified.attachmentDataUrls.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    {activeItem.rawUnified.attachmentDataUrls.map((url, idx) => (
                      <img
                        key={idx}
                        src={url}
                        alt={activeItem.rawUnified?.attachmentNames[idx] || 'Attachment'}
                        className="max-h-36 rounded-lg border border-[var(--border)] object-contain"
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Interactive Thread Messages */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Conversation Thread (
                  {activeItem.source === 'unified'
                    ? activeUnifiedThread.length
                    : activeOpsThread.length}
                  )
                </h4>

                {activeItem.source === 'unified' ? (
                  activeUnifiedThread.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] italic">
                      No follow-up messages yet. Send an in-app or WhatsApp-linked reply below.
                    </p>
                  ) : (
                    activeUnifiedThread.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-xl border p-3 text-xs space-y-1 ${
                          m.sender === 'agent'
                            ? 'bg-[var(--blue-tint)] border-[var(--blue-text)]/35'
                            : m.sender === 'ai'
                              ? 'bg-[var(--green-tint)] border-[var(--green-text)]/35'
                              : 'bg-[var(--bg)] border-[var(--border)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text)]">
                            {m.senderName}{' '}
                            <span className="text-[10px] font-mono text-[var(--text-muted)]">
                              ({m.channel})
                            </span>
                          </span>
                          <span className="text-[10px] font-mono text-[var(--text-muted)]">
                            {m.createdAt?.toDate ? m.createdAt.toDate().toLocaleString() : 'Just now'}
                          </span>
                        </div>
                        <p className="text-[var(--text)] whitespace-pre-wrap">{m.text}</p>
                      </div>
                    ))
                  )
                ) : activeOpsThread.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] italic">
                    No follow-up replies or internal notes yet.
                  </p>
                ) : (
                  activeOpsThread.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl border p-3 text-xs space-y-1 ${
                        m.isInternal
                          ? 'bg-[var(--amber-tint)] border-[var(--amber)]/35'
                          : 'bg-[var(--blue-tint)] border-[var(--blue-text)]/35'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text)]">
                          {m.senderName}{' '}
                          <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                            ({m.isInternal ? 'Internal Note' : 'Public Reply'})
                          </span>
                        </span>
                        <span className="text-[10px] font-mono text-[var(--text-muted)]">
                          {m.createdAt?.toDate ? m.createdAt.toDate().toLocaleString() : 'Just now'}
                        </span>
                      </div>
                      <p className="text-[var(--text)] whitespace-pre-wrap">{m.body}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <form
              onSubmit={handleSendAgentReply}
              className="p-4 border-t border-[var(--border)] bg-[var(--surface-2)] space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                {activeItem.source === 'unified' ? (
                  <div className="flex items-center gap-2">
                    <label className="text-[var(--text-muted)] font-medium">Channel:</label>
                    <select
                      value={replyChannel}
                      onChange={(e) => setReplyChannel(e.target.value as 'in_app' | 'whatsapp')}
                      className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
                    >
                      <option value="in_app">In-App Thread</option>
                      <option value="whatsapp">WhatsApp Continuity</option>
                    </select>
                  </div>
                ) : (
                  <div className="inline-flex p-0.5 bg-[var(--surface)] border border-[var(--border)] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setOpsReplyInternal(false)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                        !opsReplyInternal
                          ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-xs'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      Public Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpsReplyInternal(true)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                        opsReplyInternal
                          ? 'bg-amber-700 text-white shadow-xs'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      Internal Note
                    </button>
                  </div>
                )}

                <select
                  aria-label="Insert canned reply"
                  disabled={!canEdit}
                  value=""
                  onChange={(e) => {
                    const found = AGENT_CANNED_REPLIES.find((c) => c.label === e.target.value);
                    if (found) {
                      setReplyText((prev) => (prev ? `${prev}\n${found.body}` : found.body));
                    }
                  }}
                  className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Insert Canned Reply...</option>
                  {AGENT_CANNED_REPLIES.map((c) => (
                    <option key={c.label} value={c.label}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  disabled={!canEdit || sending}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write update for the user..."
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
                />
                <button
                  type="submit"
                  disabled={!canEdit || sending || !replyText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[var(--blue-fill)] text-[var(--on-blue)] hover:brightness-110 disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sending ? 'Sending...' : 'Send'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface CallbacksQueueProps {
  callbacks: SupportCallback[];
  canEdit: boolean;
  auditCtx: AuditContext;
  onFeedback: (msg: string) => void;
}

export function AdminCallbacksPanel({
  callbacks,
  canEdit,
  auditCtx,
  onFeedback,
}: CallbacksQueueProps) {
  const [domainFilter, setDomainFilter] = useState<'all' | SupportDomain>('all');
  const [editingCbId, setEditingCbId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editSlot, setEditSlot] = useState<string>(CALLBACK_TIME_SLOTS[0]);

  const counts = useMemo(
    () => ({
      all: callbacks.length,
      candidate: callbacks.filter((c) => c.domain === 'candidate').length,
      employer: callbacks.filter((c) => c.domain === 'employer').length,
    }),
    [callbacks]
  );

  const visible = useMemo(
    () =>
      domainFilter === 'all'
        ? callbacks
        : callbacks.filter((c) => c.domain === domainFilter),
    [callbacks, domainFilter]
  );

  const handleStatusUpdate = async (
    cb: SupportCallback,
    status: SupportCallback['status']
  ) => {
    if (!canEdit || cb.status === status) return;
    try {
      await updateDoc(doc(db, 'callbacks', cb.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: `callback_${status}`,
        targetCollection: 'callbacks',
        targetId: cb.id,
        summary: `Marked callback for ${cb.requesterName} (${cb.preferredLanguage}) as ${status}`,
      });
      onFeedback(`Callback for ${cb.requesterName} updated to ${status}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `callbacks/${cb.id}`);
    }
  };

  const handleSaveReschedule = async (cb: SupportCallback) => {
    if (!canEdit || !editDate) return;
    try {
      await updateDoc(doc(db, 'callbacks', cb.id), {
        slotDate: editDate,
        slotWindow: editSlot,
        status: 'rescheduled',
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: 'callback_rescheduled',
        targetCollection: 'callbacks',
        targetId: cb.id,
        summary: `Rescheduled callback for ${cb.requesterName} to ${editDate} (${editSlot})`,
      });
      setEditingCbId(null);
      onFeedback(`Rescheduled callback for ${cb.requesterName} to ${editDate} (${editSlot}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `callbacks/${cb.id}`);
    }
  };

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
      <div className="p-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All', count: counts.all },
              { id: 'candidate', label: 'Employee', count: counts.candidate },
              { id: 'employer', label: 'Employer', count: counts.employer },
            ] as Array<{ id: 'all' | SupportDomain; label: string; count: number }>
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setDomainFilter(chip.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer active:scale-95 transition-all ${
                domainFilter === chip.id
                  ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                  : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
              }`}
            >
              <span>{chip.label}</span>
              <span className="font-mono tabular-nums text-[11px]">{chip.count}</span>
            </button>
          ))}
        </div>
        <span className="text-xs text-[var(--text-muted)]">
          Language-matched agent callback requests
        </span>
      </div>

      {visible.length === 0 ? (
        <div className="p-10 text-center text-xs text-[var(--text-muted)]">
          No scheduled callbacks found.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {visible.map((cb) => {
            const langLabel =
              CHAT_LANGUAGE_OPTIONS.find((l) => l.code === cb.preferredLanguage)?.nativeLabel ||
              cb.preferredLanguage;
            const isEditing = editingCbId === cb.id;
            return (
              <div key={cb.id} className="p-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <PhoneCall className="w-3.5 h-3.5 text-[var(--blue-text)]" />
                      <span className="font-semibold text-xs text-[var(--text)]">
                        {cb.requesterName}
                      </span>
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)]">
                        {cb.domain === 'employer' ? 'Employer' : 'Employee'}
                      </span>
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-[var(--blue-tint)] text-[var(--blue-text)]">
                        Language: {langLabel}
                      </span>
                      <span className="font-mono text-xs text-[var(--text)]">{cb.phone}</span>
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Slot: <strong className="text-[var(--text)]">{cb.slotDate}</strong> ·{' '}
                      <strong className="text-[var(--text)]">{cb.slotWindow}</strong> — {cb.topic}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="px-2 py-1 text-[11px] font-semibold rounded border border-[var(--border)] bg-[var(--surface-2)] capitalize text-[var(--text)]">
                      {cb.status}
                    </span>
                    {cb.status !== 'completed' && cb.status !== 'cancelled' && (
                      <>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            setEditingCbId(isEditing ? null : cb.id);
                            setEditDate(cb.slotDate);
                            setEditSlot(cb.slotWindow);
                          }}
                          className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)] disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => handleStatusUpdate(cb, 'completed')}
                          className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-[var(--green-fill)] text-[var(--on-green)] hover:brightness-110 disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
                        >
                          Complete
                        </button>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => handleStatusUpdate(cb, 'cancelled')}
                          className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-[var(--danger)]/35 text-[var(--danger)] bg-[var(--bg)] hover:bg-[var(--danger-tint)] disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
                        >
                          Cancel
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
                    />
                    <select
                      value={editSlot}
                      onChange={(e) => setEditSlot(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
                    >
                      {CALLBACK_TIME_SLOTS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleSaveReschedule(cb)}
                      className="px-3 py-1.5 rounded-lg bg-[var(--blue-fill)] text-[var(--on-blue)] font-semibold cursor-pointer"
                    >
                      Save New Slot
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface AiAndFeedbackProps {
  chatSessions: SupportChatSession[];
  feedbacks: SupportFeedbackRecord[];
  auditLogs: AuditLogEntry[];
}

export function AdminAiFeedbackPanel({
  chatSessions,
  feedbacks,
  auditLogs,
}: AiAndFeedbackProps) {
  const aiAuditLogs = useMemo(
    () => auditLogs.filter((l) => l.module === 'ai_support').slice(0, 40),
    [auditLogs]
  );

  const upCount = feedbacks.filter((f) => f.vote === 'up').length;
  const downCount = feedbacks.filter((f) => f.vote === 'down').length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* AI Sessions & Escalations */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-2">
            <Bot className="w-4 h-4 text-[var(--blue-text)]" />
            AI Support Sessions ({chatSessions.length})
          </h3>
          <span className="text-[11px] font-semibold text-[var(--amber)]">
            Escalated: {chatSessions.filter((s) => s.status === 'escalated').length}
          </span>
        </div>
        <div className="divide-y divide-[var(--border)] max-h-80 overflow-y-auto">
          {chatSessions.length === 0 ? (
            <p className="p-6 text-xs text-[var(--text-muted)] text-center">
              No AI support sessions yet.
            </p>
          ) : (
            chatSessions.map((s) => (
              <div key={s.id} className="p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text)]">
                    {s.domain === 'employer' ? 'Employer' : 'Employee'} · {s.contextPage || 'Portal'}
                  </span>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-semibold rounded border capitalize ${
                      s.status === 'escalated'
                        ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/35'
                        : 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]'
                    }`}
                  >
                    {s.status}
                    {s.status === 'escalated' ? ` (~${s.estimatedWaitMins}m wait)` : ''}
                  </span>
                </div>
                <p className="text-[var(--text-muted)] truncate">
                  {s.escalatedReason || s.lastMessagePreview || 'Active session'}
                </p>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Answer Ratings & Feedback */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-2">
            <Star className="w-4 h-4 text-[var(--amber)]" />
            User Ratings &amp; Answer Feedback ({feedbacks.length})
          </h3>
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
            <span className="text-[var(--green-text)] inline-flex items-center gap-1">
              <ThumbsUp className="w-3 h-3" /> {upCount}
            </span>
            <span className="text-[var(--danger)] inline-flex items-center gap-1">
              <ThumbsDown className="w-3 h-3" /> {downCount}
            </span>
          </div>
        </div>
        <div className="divide-y divide-[var(--border)] max-h-80 overflow-y-auto">
          {feedbacks.length === 0 ? (
            <p className="p-6 text-xs text-[var(--text-muted)] text-center">
              No feedback submitted yet.
            </p>
          ) : (
            feedbacks.map((f) => (
              <div key={f.id} className="p-3.5 text-xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text)]">
                    {f.source === 'ai_chat' ? 'AI Chat Answer' : 'Ticket Close Rating'} ·{' '}
                    {f.domain === 'employer' ? 'Employer' : 'Employee'}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">
                    {f.comment || `Target: ${f.targetId}`} ({f.language})
                  </div>
                </div>
                <span className="font-mono font-bold text-[var(--text)] shrink-0 tabular-nums">
                  {f.rating}/5 {f.vote === 'up' ? '👍' : '👎'}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Immutable AI Tool Audit Trail */}
      <div className="lg:col-span-2 bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[var(--blue-text)]" />
            AI Support Tool Audit Log ({aiAuditLogs.length})
          </h3>
          <span className="text-[11px] text-[var(--text-muted)]">
            Immutable tool-call &amp; guardrail trail
          </span>
        </div>
        <div className="divide-y divide-[var(--border)] max-h-64 overflow-y-auto">
          {aiAuditLogs.length === 0 ? (
            <p className="p-6 text-xs text-[var(--text-muted)] text-center">
              No AI support tool actions recorded yet.
            </p>
          ) : (
            aiAuditLogs.map((log) => (
              <div key={log.id} className="px-4 py-2.5 text-xs flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-semibold text-[var(--text)]">{log.actorName}</span>{' '}
                  <span className="text-[var(--text-muted)]">
                    ({ADMIN_ROLE_LABELS[log.actorRole]})
                  </span>
                  : <span className="text-[var(--text)]">{log.summary}</span>
                </div>
                <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                  {log.createdAt?.toDate ? log.createdAt.toDate().toLocaleString() : 'Just now'}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

interface KbManagerProps {
  articles: KbArticle[];
  canEdit: boolean;
  auditCtx: AuditContext;
  onFeedback: (msg: string) => void;
}

export function AdminKnowledgeBasePanel({
  articles,
  canEdit,
  auditCtx,
  onFeedback,
}: KbManagerProps) {
  const [audienceFilter, setAudienceFilter] = useState<'all' | 'worker' | 'employer' | 'both'>('all');
  const [seeding, setSeeding] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [title, setTitle] = useState('');
  const [audience, setAudience] = useState<'worker' | 'employer' | 'both'>('both');
  const [category, setCategory] = useState('technical');
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  const visible = useMemo(
    () =>
      audienceFilter === 'all'
        ? articles
        : articles.filter((a) => a.audience === audienceFilter),
    [articles, audienceFilter]
  );

  const handleSeedDefaults = async () => {
    if (!canEdit) return;
    setSeeding(true);
    try {
      for (const art of DEFAULT_KB_ARTICLES) {
        await setDoc(doc(db, 'kbArticles', art.id), {
          slug: art.slug,
          audience: art.audience,
          category: art.category,
          title: art.title,
          summary: art.summary,
          body: art.body,
          tags: art.tags,
          published: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: 'kb_seed_defaults',
        targetCollection: 'kbArticles',
        targetId: 'default_pack',
        summary: `Published ${DEFAULT_KB_ARTICLES.length} default KB articles`,
      });
      onFeedback(`Published ${DEFAULT_KB_ARTICLES.length} Knowledge Base articles.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'kbArticles');
    } finally {
      setSeeding(false);
    }
  };

  const handleTogglePublished = async (art: KbArticle) => {
    if (!canEdit) return;
    try {
      await updateDoc(doc(db, 'kbArticles', art.id), {
        published: !art.published,
        updatedAt: serverTimestamp(),
      });
      onFeedback(`${art.title} ${!art.published ? 'published' : 'unpublished'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `kbArticles/${art.id}`);
    }
  };

  const handleCreateArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || title.trim().length < 3 || summary.trim().length < 5 || body.trim().length < 10) {
      return;
    }
    setSaving(true);
    try {
      const slug = title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 64);
      const ref = await addDoc(collection(db, 'kbArticles'), {
        slug: slug || `article-${Date.now()}`,
        audience,
        category,
        title: title.trim().slice(0, 150),
        summary: summary.trim().slice(0, 380),
        body: body.trim().slice(0, 3900),
        tags: [category, audience].slice(0, 10),
        published: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: 'kb_article_created',
        targetCollection: 'kbArticles',
        targetId: ref.id,
        summary: `Published KB article: ${title.trim()} (${audience})`,
      });
      setTitle('');
      setSummary('');
      setBody('');
      setShowNew(false);
      onFeedback('Knowledge Base article published.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'kbArticles');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'worker', 'employer', 'both'] as const).map((aud) => (
            <button
              key={aud}
              type="button"
              onClick={() => setAudienceFilter(aud)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border capitalize ${
                audienceFilter === aud
                  ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                  : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
              }`}
            >
              {aud}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canEdit || seeding}
            onClick={handleSeedDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-2)] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--blue-text)]" />
            {seeding ? 'Publishing...' : 'Sync Default KB Articles'}
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setShowNew((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--green-fill)] text-[var(--on-green)] disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add KB Article
          </button>
        </div>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreateArticle}
          className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Article Title"
              className="sm:col-span-2 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
            />
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value as 'worker' | 'employer' | 'both')}
              className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
            >
              <option value="both">Audience: Both</option>
              <option value="worker">Audience: Worker</option>
              <option value="employer">Audience: Employer</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
            >
              <option value="account_kyc">Account &amp; KYC</option>
              <option value="billing">Billing &amp; Credits</option>
              <option value="replacement">Replacement</option>
              <option value="job_post">Job Post</option>
              <option value="safety">Safety</option>
              <option value="technical">Technical</option>
            </select>
            <input
              type="text"
              required
              minLength={5}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="1-line summary..."
              className="sm:col-span-2 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
            />
          </div>
          <textarea
            rows={3}
            required
            minLength={10}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Step-by-step instructions used by AI Support & Help search..."
            className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-[var(--text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-lg font-semibold bg-[var(--blue-fill)] text-[var(--on-blue)]"
            >
              {saving ? 'Saving...' : 'Publish Article'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {visible.length === 0 ? (
          <div className="md:col-span-2 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8 text-center text-xs text-[var(--text-muted)]">
            No Knowledge Base articles published in Firestore yet. Click &ldquo;Sync Default KB Articles&rdquo; above to populate starter guides.
          </div>
        ) : (
          visible.map((art) => (
            <div
              key={art.id}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <BookOpen className="w-3.5 h-3.5 text-[var(--blue-text)]" />
                    <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)] capitalize font-semibold text-[var(--text)]">
                      {art.audience}
                    </span>
                    <span className="text-[var(--text-muted)]">{art.category}</span>
                  </div>
                  <h4 className="font-display text-xs font-bold text-[var(--text)]">
                    {art.title}
                  </h4>
                </div>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => handleTogglePublished(art)}
                  className={`px-2 py-0.5 text-[10px] font-semibold rounded border shrink-0 ${
                    art.published
                      ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/35'
                      : 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]'
                  }`}
                >
                  {art.published ? 'Published' : 'Draft'}
                </button>
              </div>
              <p className="text-xs text-[var(--text-muted)]">{art.summary}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
