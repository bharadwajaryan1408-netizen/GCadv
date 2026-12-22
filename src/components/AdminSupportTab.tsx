import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  GitMerge,
  History,
  LifeBuoy,
  Lock,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  UserCheck,
  X,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ADMIN_ROLE_LABELS,
  AuditContext,
  canManageSupport,
  computeSlaDueTimestamp,
  downloadCsvFile,
  formatSlaCountdown,
  isTicketOverdue,
  logAdminAudit,
  SLA_HOURS_BY_PRIORITY,
} from '../lib/adminOps';
import {
  AdminRecord,
  AdminRole,
  AuditLogEntry,
  DigitalResume,
  EmployerProfile,
  KbArticle,
  SupportCallback,
  SupportChatMessage,
  SupportChatSession,
  SupportFeedbackRecord,
  SupportTicket,
  TicketCategory,
  TicketMessage,
  TicketPriority,
  TicketStatus,
  UnifiedSupportTicket,
  UserAccount,
  UserRole,
} from '../types/hiring';
import {
  AdminAiFeedbackPanel,
  AdminCallbacksPanel,
  AdminKnowledgeBasePanel,
  AdminUnifiedTicketsPanel,
} from './AdminUnifiedSupportViews';

interface AdminSupportTabProps {
  tickets: SupportTicket[];
  ticketMessages: TicketMessage[];
  unifiedTickets?: UnifiedSupportTicket[];
  chatSessions?: SupportChatSession[];
  chatMessages?: SupportChatMessage[];
  callbacks?: SupportCallback[];
  supportFeedbacks?: SupportFeedbackRecord[];
  kbArticles?: KbArticle[];
  admins: AdminRecord[];
  users: UserAccount[];
  resumes: DigitalResume[];
  employers: EmployerProfile[];
  auditLogs: AuditLogEntry[];
  adminRole: AdminRole;
  userId: string;
  userEmail: string | null;
  userName: string;
}

type SupportSubView = 'unified' | 'callbacks' | 'ai_feedback' | 'kb' | 'legacy';

type SupportStatusTab = 'all' | TicketStatus | 'overdue';

const CATEGORY_LABELS: Record<TicketCategory, string> = {
  account_kyc: 'Account & KYC',
  job_post: 'Job Post',
  replacement: 'Replacement',
  billing: 'Billing',
  technical: 'Technical',
  safety: 'Safety',
};

const PRIORITY_LABELS: Record<TicketPriority, string> = {
  urgent: 'Urgent (1h)',
  high: 'High (4h)',
  medium: 'Medium (24h)',
  low: 'Low (48h)',
};

const PRIORITY_BADGE_CLASS: Record<TicketPriority, string> = {
  urgent: 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/35',
  high: 'bg-[var(--amber-tint)] text-[var(--amber)] border-[var(--amber)]/35',
  medium: 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)]/35',
  low: 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]',
};

const STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  waiting_on_user: 'Waiting on User',
  resolved: 'Resolved',
};

const CANNED_REPLIES: { label: string; body: string }[] = [
  {
    label: 'KYC Verification Under Review',
    body: 'Thanks for reaching out. Our trust team is reviewing your submitted ID/GST document reference and will update your verification status within this SLA window.',
  },
  {
    label: '30-Day Free Replacement Initiated',
    body: 'We have logged your 30-day free-of-cost (₹0) replacement priority request and assigned a coordinator to shortlist replacement candidates.',
  },
  {
    label: 'Billing & Invoice Clarification',
    body: 'Our billing desk has verified your invoice status. You can download your GST-ready receipt from the Payments & Invoices section, or reply here if you need a correction.',
  },
  {
    label: 'Resolution Confirmation',
    body: 'This issue has been resolved on our end. Please verify and let us know if you need any further help—otherwise we will keep this ticket marked resolved.',
  },
];

export function AdminSupportTab({
  tickets,
  ticketMessages,
  unifiedTickets = [],
  chatSessions = [],
  chatMessages = [],
  callbacks = [],
  supportFeedbacks = [],
  kbArticles = [],
  admins,
  users,
  resumes,
  employers,
  auditLogs,
  adminRole,
  userId,
  userEmail,
  userName,
}: AdminSupportTabProps) {
  const canEdit = canManageSupport(adminRole);
  const auditCtx: AuditContext = {
    actorUid: userId,
    actorEmail: userEmail || BOOTSTRAPPED_ADMIN_EMAIL,
    actorName: userName,
    actorRole: adminRole,
  };

  // Live SLA clock ticker (updates every 30 seconds)
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Filters & navigation state
  const [subView, setSubView] = useState<SupportSubView>('unified');
  const [statusTab, setStatusTab] = useState<SupportStatusTab>('all');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TicketPriority>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TicketCategory>('all');
  const [userTypeFilter, setUserTypeFilter] = useState<'all' | UserRole>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAssignee, setBulkAssignee] = useState<string>('');
  const [bulkStatus, setBulkStatus] = useState<TicketStatus>('in_progress');
  const [bulkPriority, setBulkPriority] = useState<TicketPriority>('high');
  const [bulkBusy, setBulkBusy] = useState(false);

  // Drawer & thread state
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [replyMode, setReplyMode] = useState<'reply' | 'internal'>('reply');
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [showMergeBox, setShowMergeBox] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [drawerBusy, setDrawerBusy] = useState(false);

  // New Ticket Modal & Audit Log Drawer
  const [showNewModal, setShowNewModal] = useState(false);
  const [showAuditPanel, setShowAuditPanel] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newUserId, setNewUserId] = useState('');
  const [newRaisedName, setNewRaisedName] = useState('');
  const [newRaisedEmail, setNewRaisedEmail] = useState('');
  const [newUserType, setNewUserType] = useState<UserRole>('employer');
  const [newCategory, setNewCategory] = useState<TicketCategory>('account_kyc');
  const [newPriority, setNewPriority] = useState<TicketPriority>('high');
  const [creatingTicket, setCreatingTicket] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Assignee options combining primary admin + admins registry
  const assigneeOptions = useMemo(() => {
    const map = new Map<string, { uid: string; label: string }>();
    if (userId) {
      map.set(userId, { uid: userId, label: `${userName} (You)` });
    }
    admins.forEach((a) => {
      if (!map.has(a.uid)) {
        map.set(a.uid, {
          uid: a.uid,
          label: `${a.email.split('@')[0]} (${ADMIN_ROLE_LABELS[a.adminRole ?? 'super_admin']})`,
        });
      }
    });
    return Array.from(map.values());
  }, [admins, userId, userName]);

  const statusCounts = useMemo(() => {
    return {
      all: tickets.length,
      open: tickets.filter((t) => t.status === 'open').length,
      in_progress: tickets.filter((t) => t.status === 'in_progress').length,
      waiting_on_user: tickets.filter((t) => t.status === 'waiting_on_user').length,
      resolved: tickets.filter((t) => t.status === 'resolved').length,
      overdue: tickets.filter((t) => isTicketOverdue(t, nowMs)).length,
    };
  }, [tickets, nowMs]);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusTab === 'overdue') {
        if (!isTicketOverdue(t, nowMs)) return false;
      } else if (statusTab !== 'all' && t.status !== statusTab) {
        return false;
      }
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (userTypeFilter !== 'all' && t.userType !== userTypeFilter) return false;
      if (assigneeFilter === 'unassigned' && t.assigneeUid !== '') return false;
      if (assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' && t.assigneeUid !== assigneeFilter) {
        return false;
      }
      if (dateFilter !== 'all') {
        const createdMs = t.createdAt?.toMillis?.() ?? 0;
        if (!createdMs) return false;
        const startOfToday = new Date(nowMs);
        startOfToday.setHours(0, 0, 0, 0);
        if (dateFilter === 'today' && createdMs < startOfToday.getTime()) return false;
        if (dateFilter === '7d' && createdMs < nowMs - 7 * 86400_000) return false;
        if (dateFilter === '30d' && createdMs < nowMs - 30 * 86400_000) return false;
      }
      if (!q) return true;
      return (
        t.ticketCode.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.raisedByName.toLowerCase().includes(q) ||
        t.raisedByEmail.toLowerCase().includes(q)
      );
    });
  }, [
    tickets,
    statusTab,
    search,
    priorityFilter,
    categoryFilter,
    userTypeFilter,
    assigneeFilter,
    dateFilter,
    nowMs,
  ]);

  const activeTicket = useMemo(
    () => tickets.find((t) => t.id === activeTicketId) ?? null,
    [tickets, activeTicketId]
  );

  const activeThreadMessages = useMemo(() => {
    if (!activeTicket) return [];
    return ticketMessages
      .filter((m) => m.ticketId === activeTicket.id)
      .sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
  }, [ticketMessages, activeTicket]);

  const activeUserContext = useMemo(() => {
    if (!activeTicket) return null;
    const resume = resumes.find((r) => r.candidateId === activeTicket.userId);
    const employer = employers.find((e) => e.employerId === activeTicket.userId);
    const account = users.find((u) => u.uid === activeTicket.userId);
    return { resume, employer, account };
  }, [activeTicket, resumes, employers, users]);

  const supportAuditLogs = useMemo(
    () => auditLogs.filter((l) => l.module === 'support').slice(0, 25),
    [auditLogs]
  );

  const allVisibleSelected =
    filteredTickets.length > 0 && filteredTickets.every((t) => selectedIds.includes(t.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredTickets.map((t) => t.id));
    }
  };

  const toggleRowSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectExistingUser = (uid: string) => {
    setNewUserId(uid);
    if (!uid) return;
    const u = users.find((x) => x.uid === uid);
    const res = resumes.find((r) => r.candidateId === uid);
    const emp = employers.find((e) => e.employerId === uid);
    if (emp) {
      setNewRaisedName(emp.companyName);
      setNewUserType('employer');
    } else if (res) {
      setNewRaisedName(res.fullName || res.maskedName || res.resumeCode || 'Worker');
      setNewUserType('candidate');
    } else if (u) {
      setNewRaisedName(u.displayName);
      setNewUserType(u.role);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg(null);
    setFeedback(null);

    const subject = newSubject.trim();
    const description = newDescription.trim();
    const raisedName = newRaisedName.trim();
    if (subject.length < 3) {
      setErrorMsg('Ticket subject must be at least 3 characters.');
      return;
    }
    if (description.length < 5) {
      setErrorMsg('Ticket description must be at least 5 characters.');
      return;
    }
    if (raisedName.length < 2) {
      setErrorMsg('Raised by name must be at least 2 characters.');
      return;
    }

    const codeNum = Math.floor(1000 + (Date.now() % 9000));
    const ticketCode = `TKT-${codeNum}`;
    const slaHours = SLA_HOURS_BY_PRIORITY[newPriority];
    const slaDueAt = computeSlaDueTimestamp(newPriority);
    const linkedUid =
      newUserId.trim() && /^[a-zA-Z0-9_-]{1,128}$/.test(newUserId.trim())
        ? newUserId.trim()
        : `ext_${Date.now()}`;

    setCreatingTicket(true);
    try {
      const ref = await addDoc(collection(db, 'tickets'), {
        ticketCode,
        subject: subject.slice(0, 160),
        description: description.slice(0, 2000),
        userId: linkedUid,
        raisedByName: raisedName.slice(0, 120),
        raisedByEmail: newRaisedEmail.trim().slice(0, 160),
        userType: newUserType,
        category: newCategory,
        priority: newPriority,
        status: 'open',
        assigneeUid: userId,
        assigneeName: userName.slice(0, 120),
        slaHours,
        slaDueAt,
        escalated: newPriority === 'urgent',
        mergedIntoTicketId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logAdminAudit(auditCtx, {
        module: 'support',
        action: 'ticket_created',
        targetCollection: 'tickets',
        targetId: ref.id,
        summary: `Created ticket ${ticketCode} (${newPriority}, ${CATEGORY_LABELS[newCategory]}) for ${raisedName}`,
      });

      setShowNewModal(false);
      setNewSubject('');
      setNewDescription('');
      setNewUserId('');
      setNewRaisedName('');
      setNewRaisedEmail('');
      setFeedback(`Support ticket ${ticketCode} created with ${slaHours}h SLA.`);
      setActiveTicketId(ref.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'tickets');
    } finally {
      setCreatingTicket(false);
    }
  };

  const handleStatusChange = async (ticket: SupportTicket, nextStatus: TicketStatus) => {
    if (!canEdit || ticket.status === nextStatus) return;
    setErrorMsg(null);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (nextStatus === 'resolved') {
        payload.resolvedAt = serverTimestamp();
      }
      await updateDoc(doc(db, 'tickets', ticket.id), payload);
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: nextStatus === 'resolved' ? 'ticket_resolved' : 'ticket_status_updated',
        targetCollection: 'tickets',
        targetId: ticket.id,
        summary: `Updated ${ticket.ticketCode} status from ${ticket.status} to ${nextStatus}`,
      });
      setFeedback(`Updated ${ticket.ticketCode} status to ${STATUS_LABELS[nextStatus]}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tickets/${ticket.id}`);
    }
  };

  const handleAssigneeChange = async (ticket: SupportTicket, nextUid: string) => {
    if (!canEdit || ticket.assigneeUid === nextUid) return;
    const found = assigneeOptions.find((a) => a.uid === nextUid);
    const nextName = nextUid ? found?.label.split(' (')[0] || nextUid : 'Unassigned';
    setErrorMsg(null);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'tickets', ticket.id), {
        assigneeUid: nextUid,
        assigneeName: nextName.slice(0, 120),
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: 'ticket_assigned',
        targetCollection: 'tickets',
        targetId: ticket.id,
        summary: `Assigned ${ticket.ticketCode} to ${nextName}`,
      });
      setFeedback(`Assigned ${ticket.ticketCode} to ${nextName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tickets/${ticket.id}`);
    }
  };

  const handleBulkAction = async (
    actionType: 'assign' | 'status' | 'priority' | 'close'
  ) => {
    if (!canEdit || selectedIds.length === 0) return;
    setBulkBusy(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const selectedTickets = tickets.filter((t) => selectedIds.includes(t.id));
      for (const ticket of selectedTickets) {
        const ref = doc(db, 'tickets', ticket.id);
        if (actionType === 'assign') {
          const found = assigneeOptions.find((a) => a.uid === bulkAssignee);
          const nextName = bulkAssignee ? found?.label.split(' (')[0] || bulkAssignee : 'Unassigned';
          await updateDoc(ref, {
            assigneeUid: bulkAssignee,
            assigneeName: nextName.slice(0, 120),
            updatedAt: serverTimestamp(),
          });
        } else if (actionType === 'status') {
          const payload: Record<string, unknown> = {
            status: bulkStatus,
            updatedAt: serverTimestamp(),
          };
          if (bulkStatus === 'resolved') payload.resolvedAt = serverTimestamp();
          await updateDoc(ref, payload);
        } else if (actionType === 'priority') {
          const baseMs = ticket.createdAt?.toMillis?.() ?? Date.now();
          await updateDoc(ref, {
            priority: bulkPriority,
            slaHours: SLA_HOURS_BY_PRIORITY[bulkPriority],
            slaDueAt: computeSlaDueTimestamp(bulkPriority, baseMs),
            updatedAt: serverTimestamp(),
          });
        } else if (actionType === 'close') {
          await updateDoc(ref, {
            status: 'resolved',
            resolvedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await logAdminAudit(auditCtx, {
        module: 'support',
        action: `bulk_${actionType}`,
        targetCollection: 'tickets',
        targetId: selectedIds.slice(0, 3).join(','),
        summary: `Applied bulk ${actionType} across ${selectedTickets.length} ticket(s)`,
      });

      setFeedback(`Bulk ${actionType} applied to ${selectedTickets.length} ticket(s).`);
      setSelectedIds([]);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'tickets');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !activeTicket) return;
    const body = replyBody.trim();
    if (!body) return;

    setSendingReply(true);
    setErrorMsg(null);
    try {
      await addDoc(collection(db, 'ticketMessages'), {
        ticketId: activeTicket.id,
        senderId: userId,
        senderName: userName.slice(0, 120),
        senderRole: 'admin',
        isInternal: replyMode === 'internal',
        body: body.slice(0, 3000),
        createdAt: serverTimestamp(),
      });

      const ticketUpdate: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (replyMode === 'reply') {
        if (!activeTicket.firstRespondedAt) {
          ticketUpdate.firstRespondedAt = serverTimestamp();
        }
        if (activeTicket.status === 'open') {
          ticketUpdate.status = 'waiting_on_user';
        }
      }
      await updateDoc(doc(db, 'tickets', activeTicket.id), ticketUpdate);

      await logAdminAudit(auditCtx, {
        module: 'support',
        action: replyMode === 'internal' ? 'ticket_internal_note' : 'ticket_reply_sent',
        targetCollection: 'ticketMessages',
        targetId: activeTicket.id,
        summary: `${replyMode === 'internal' ? 'Added internal note' : 'Sent reply'} on ${activeTicket.ticketCode}`,
      });

      setReplyBody('');
      setFeedback(
        replyMode === 'internal'
          ? `Internal note saved on ${activeTicket.ticketCode}.`
          : `Reply sent on ${activeTicket.ticketCode}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'ticketMessages');
    } finally {
      setSendingReply(false);
    }
  };

  const handleEscalateTicket = async () => {
    if (!canEdit || !activeTicket) return;
    setDrawerBusy(true);
    try {
      const slaDueAt = computeSlaDueTimestamp('urgent', Date.now());
      await updateDoc(doc(db, 'tickets', activeTicket.id), {
        priority: 'urgent',
        slaHours: 1,
        slaDueAt,
        escalated: true,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'ticketMessages'), {
        ticketId: activeTicket.id,
        senderId: userId,
        senderName: userName.slice(0, 120),
        senderRole: 'admin',
        isInternal: true,
        body: `Ticket escalated to Urgent (1h SLA) by ${userName}.`,
        createdAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: 'ticket_escalated',
        targetCollection: 'tickets',
        targetId: activeTicket.id,
        summary: `Escalated ${activeTicket.ticketCode} to Urgent (1h SLA)`,
      });
      setFeedback(`Escalated ${activeTicket.ticketCode} to Urgent (1h SLA).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tickets/${activeTicket.id}`);
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleMergeTicket = async () => {
    if (!canEdit || !activeTicket || !mergeTargetId || mergeTargetId === activeTicket.id) return;
    const target = tickets.find((t) => t.id === mergeTargetId);
    if (!target) return;

    setDrawerBusy(true);
    try {
      await updateDoc(doc(db, 'tickets', activeTicket.id), {
        status: 'resolved',
        mergedIntoTicketId: target.id,
        resolvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'ticketMessages'), {
        ticketId: activeTicket.id,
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
        body: `Merged ${activeTicket.ticketCode} (${activeTicket.subject}) into this ticket.`,
        createdAt: serverTimestamp(),
      });
      await logAdminAudit(auditCtx, {
        module: 'support',
        action: 'ticket_merged',
        targetCollection: 'tickets',
        targetId: activeTicket.id,
        summary: `Merged ${activeTicket.ticketCode} into ${target.ticketCode}`,
      });
      setShowMergeBox(false);
      setMergeTargetId('');
      setFeedback(`Merged ${activeTicket.ticketCode} into ${target.ticketCode}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tickets/${activeTicket.id}`);
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleExportTicketsCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const unifiedRows = unifiedTickets.map((t) => [
      t.ticketCode,
      `User/AI (${t.routingDesk})`,
      t.subject,
      t.raisedByName,
      t.domain === 'employer' ? 'Employer' : 'Employee',
      CATEGORY_LABELS[t.category] || t.category,
      t.priority,
      t.status,
      t.assigneeName || 'Unassigned',
      t.slaHours,
      formatSlaCountdown(t, nowMs).label,
    ]);
    const opsRows = filteredTickets.map((t) => [
      t.ticketCode,
      'Ops Desk',
      t.subject,
      t.raisedByName,
      t.userType === 'employer' ? 'Employer' : 'Employee',
      CATEGORY_LABELS[t.category],
      t.priority,
      STATUS_LABELS[t.status],
      t.assigneeName || 'Unassigned',
      t.slaHours,
      formatSlaCountdown(t, nowMs).label,
    ]);
    downloadCsvFile(
      `goconnect-support-tickets-${dateStamp}.csv`,
      [
        'Ticket ID',
        'Source',
        'Subject',
        'Raised By',
        'User Type',
        'Category',
        'Priority',
        'Status',
        'Assignee',
        'SLA Hours',
        'SLA Status',
      ],
      [...unifiedRows, ...opsRows]
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Action Header */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--text)] inline-flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-[var(--blue-text)]" />
            Support Operations &amp; SLA Desk
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Track user issues across Urgent (1h), High (4h), Medium (24h), and Low (48h) SLAs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowAuditPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg whitespace-nowrap"
          >
            <History className="w-3.5 h-3.5" />
            Audit Log ({supportAuditLogs.length})
          </button>
          <button
            type="button"
            onClick={handleExportTicketsCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Ticket
          </button>
        </div>
      </div>

      {!canEdit && (
        <div className="bg-[var(--amber-tint)] border border-[var(--amber)]/40 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-[var(--text)]">
          <Lock className="w-4 h-4 shrink-0 text-[var(--amber)]" />
          <span>
            Support mutations require <strong>Support Agent</strong> or <strong>Super Admin</strong>{' '}
            role. Your current role ({ADMIN_ROLE_LABELS[adminRole]}) has read-only access and CSV
            export.
          </span>
        </div>
      )}

      {feedback && (
        <div className="bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded-xl px-4 py-2.5 text-xs text-[var(--text)] flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-[var(--green-text)]">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-xl px-4 py-2.5 text-xs text-[var(--danger)] flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-[var(--danger)]">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sub-View Switcher (All Tickets + Callbacks + AI & KB + Ops Bulk Actions) */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            {
              id: 'unified',
              label: `All Support Tickets (${unifiedTickets.length + tickets.length})`,
            },
            {
              id: 'callbacks',
              label: `Callbacks (${callbacks.filter((c) => c.status === 'scheduled' || c.status === 'rescheduled').length}/${callbacks.length})`,
            },
            {
              id: 'ai_feedback',
              label: `AI Sessions & Feedback (${supportFeedbacks.length})`,
            },
            {
              id: 'kb',
              label: `Knowledge Base (${kbArticles.length})`,
            },
            {
              id: 'legacy',
              label: `Bulk Ops Actions (${tickets.length})`,
            },
          ] as Array<{ id: SupportSubView; label: string }>
        ).map((sv) => (
          <button
            key={sv.id}
            type="button"
            onClick={() => setSubView(sv.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-all cursor-pointer active:scale-[0.98] ${
              subView === sv.id
                ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
            }`}
          >
            {sv.label}
          </button>
        ))}
      </div>

      {subView === 'unified' && (
        <AdminUnifiedTicketsPanel
          tickets={unifiedTickets}
          opsTickets={tickets}
          chatMessages={chatMessages}
          ticketMessages={ticketMessages}
          assigneeOptions={assigneeOptions}
          canEdit={canEdit}
          auditCtx={auditCtx}
          userId={userId}
          userName={userName}
          nowMs={nowMs}
          onFeedback={(msg) => setFeedback(msg || null)}
          onError={(msg) => setErrorMsg(msg || null)}
        />
      )}

      {subView === 'callbacks' && (
        <AdminCallbacksPanel
          callbacks={callbacks}
          canEdit={canEdit}
          auditCtx={auditCtx}
          onFeedback={(msg) => setFeedback(msg || null)}
        />
      )}

      {subView === 'ai_feedback' && (
        <AdminAiFeedbackPanel
          chatSessions={chatSessions}
          feedbacks={supportFeedbacks}
          auditLogs={auditLogs}
        />
      )}

      {subView === 'kb' && (
        <AdminKnowledgeBasePanel
          articles={kbArticles}
          canEdit={canEdit}
          auditCtx={auditCtx}
          onFeedback={(msg) => setFeedback(msg || null)}
        />
      )}

      {/* Status Tabs with Counts (Ops Tickets Log) */}
      {subView === 'legacy' && (
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All', count: statusCounts.all },
              { id: 'open', label: 'Open', count: statusCounts.open },
              { id: 'in_progress', label: 'In Progress', count: statusCounts.in_progress },
              { id: 'waiting_on_user', label: 'Waiting on User', count: statusCounts.waiting_on_user },
              { id: 'resolved', label: 'Resolved', count: statusCounts.resolved },
              { id: 'overdue', label: 'Overdue', count: statusCounts.overdue },
            ] as { id: SupportStatusTab; label: string; count: number }[]
          ).map((tab) => {
            const active = statusTab === tab.id;
            const isOverdueTab = tab.id === 'overdue' && tab.count > 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusTab(tab.id);
                  setSelectedIds([]);
                }}
                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  active
                    ? isOverdueTab
                      ? 'bg-red-700 text-white border-red-700'
                      : 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                    : isOverdueTab
                      ? 'bg-[var(--danger-tint)] text-[var(--danger)] border-[var(--danger)]/35 hover:brightness-95'
                      : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono tabular-nums text-[11px]">{tab.count}</span>
              </button>
            );
          })}
        </div>

        {/* Search & 5 Filters Bar */}
        <div className="p-4 border-b border-[var(--border)] bg-[var(--surface-2)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-1">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, subject, user..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
            />
          </div>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | TicketPriority)}
            className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
          >
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent (1h)</option>
            <option value="high">High (4h)</option>
            <option value="medium">Medium (24h)</option>
            <option value="low">Low (48h)</option>
          </select>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | TicketCategory)}
            className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
          >
            <option value="all">All Categories</option>
            {(Object.keys(CATEGORY_LABELS) as TicketCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by user type"
            value={userTypeFilter}
            onChange={(e) => setUserTypeFilter(e.target.value as 'all' | UserRole)}
            className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
          >
            <option value="all">All User Types</option>
            <option value="candidate">Employee</option>
            <option value="employer">Employer</option>
          </select>

          <select
            aria-label="Filter by assignee"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
          >
            <option value="all">All Assignees</option>
            <option value="unassigned">Unassigned</option>
            {assigneeOptions.map((a) => (
              <option key={a.uid} value={a.uid}>
                {a.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as 'all' | 'today' | '7d' | '30d')}
            className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
          >
            <option value="all">All Dates</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>
        </div>

        {/* Bulk Actions Bar */}
        {selectedIds.length > 0 && (
          <div className="px-4 py-2.5 bg-[var(--blue-tint)] border-b border-[var(--blue-text)]/30 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[var(--text)] tabular-nums">
              {selectedIds.length} ticket(s) selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1">
                <select
                  value={bulkAssignee}
                  disabled={!canEdit || bulkBusy}
                  onChange={(e) => setBulkAssignee(e.target.value)}
                  className="px-2 py-1 text-xs border border-[var(--border)] rounded bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Unassigned</option>
                  {assigneeOptions.map((a) => (
                    <option key={a.uid} value={a.uid}>
                      {a.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!canEdit || bulkBusy}
                  onClick={() => handleBulkAction('assign')}
                  className="px-2.5 py-1 text-xs font-semibold bg-[var(--bg)] border border-[var(--border)] text-[var(--blue-text)] hover:bg-[var(--surface)] rounded disabled:opacity-50"
                >
                  Assign
                </button>
              </div>

              <div className="inline-flex items-center gap-1">
                <select
                  value={bulkStatus}
                  disabled={!canEdit || bulkBusy}
                  onChange={(e) => setBulkStatus(e.target.value as TicketStatus)}
                  className="px-2 py-1 text-xs border border-[var(--border)] rounded bg-[var(--bg)] text-[var(--text)]"
                >
                  {(Object.keys(STATUS_LABELS) as TicketStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!canEdit || bulkBusy}
                  onClick={() => handleBulkAction('status')}
                  className="px-2.5 py-1 text-xs font-semibold bg-[var(--bg)] border border-[var(--border)] text-[var(--blue-text)] hover:bg-[var(--surface)] rounded disabled:opacity-50"
                >
                  Set Status
                </button>
              </div>

              <div className="inline-flex items-center gap-1">
                <select
                  value={bulkPriority}
                  disabled={!canEdit || bulkBusy}
                  onChange={(e) => setBulkPriority(e.target.value as TicketPriority)}
                  className="px-2 py-1 text-xs border border-[var(--border)] rounded bg-[var(--bg)] text-[var(--text)]"
                >
                  {(Object.keys(PRIORITY_LABELS) as TicketPriority[]).map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!canEdit || bulkBusy}
                  onClick={() => handleBulkAction('priority')}
                  className="px-2.5 py-1 text-xs font-semibold bg-[var(--bg)] border border-[var(--border)] text-[var(--blue-text)] hover:bg-[var(--surface)] rounded disabled:opacity-50"
                >
                  Set Priority
                </button>
              </div>

              <button
                type="button"
                disabled={!canEdit || bulkBusy}
                onClick={() => handleBulkAction('close')}
                className="px-2.5 py-1 text-xs font-semibold text-[var(--on-green)] bg-[var(--green-fill)] hover:brightness-110 rounded disabled:opacity-50"
              >
                Close Selected
              </button>
            </div>
          </div>
        )}

        {/* Tickets Table or Empty State */}
        {filteredTickets.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-[var(--surface-2)] text-[var(--text-muted)] flex items-center justify-center mx-auto">
              <LifeBuoy className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[var(--text)]">
                {tickets.length === 0 ? 'No support tickets logged yet' : 'No tickets match your filters'}
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                {tickets.length === 0
                  ? 'Support tickets raised by employees, employers, or operations coordinators will appear here with SLA timers.'
                  : 'Try clearing search keywords or switching back to the All status tab.'}
              </p>
            </div>
            {tickets.length === 0 && canEdit && (
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Log First Ticket
              </button>
            )}
          </div>
        ) : (
          <div className="gc-table-scroll">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-3 py-3 w-9">
                    <input
                      type="checkbox"
                      aria-label="Select all visible tickets"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      className="rounded border-[var(--border)] accent-[var(--blue-fill)]"
                    />
                  </th>
                  <th className="px-3 py-3 font-semibold">Ticket ID</th>
                  <th className="px-3 py-3 font-semibold">Subject</th>
                  <th className="px-3 py-3 font-semibold">Raised by</th>
                  <th className="px-3 py-3 font-semibold">Category</th>
                  <th className="px-3 py-3 font-semibold">Priority</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-3 py-3 font-semibold">Assignee</th>
                  <th className="px-3 py-3 font-semibold text-right">SLA Countdown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredTickets.map((t) => {
                  const sla = formatSlaCountdown(t, nowMs);
                  const selected = selectedIds.includes(t.id);
                  return (
                    <tr
                      key={t.id}
                      className={`hover:bg-[var(--surface-2)] ${
                        activeTicketId === t.id ? 'bg-[var(--blue-tint)]' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          aria-label={`Select ${t.ticketCode}`}
                          checked={selected}
                          onChange={() => toggleRowSelect(t.id)}
                          className="rounded border-[var(--border)] accent-[var(--blue-fill)]"
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[var(--blue-text)] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setActiveTicketId(t.id)}
                          className="hover:underline"
                        >
                          {t.ticketCode}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 max-w-[240px]">
                        <button
                          type="button"
                          onClick={() => setActiveTicketId(t.id)}
                          className="text-left font-semibold text-[var(--text)] hover:text-[var(--blue-text)] truncate block w-full"
                        >
                          {t.subject}
                        </button>
                        {t.escalated && (
                          <span className="inline-block mt-0.5 text-[10px] font-semibold text-[var(--danger)]">
                            Escalated
                          </span>
                        )}
                        {t.mergedIntoTicketId && (
                          <span className="inline-block mt-0.5 ml-1.5 text-[10px] font-medium text-[var(--text-muted)]">
                            Merged
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-medium text-[var(--text)]">{t.raisedByName}</div>
                        <div className="text-[11px] text-[var(--text-muted)] capitalize">
                          {t.userType === 'candidate' ? 'Employee' : 'Employer'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="inline-flex px-2 py-0.5 text-[11px] font-medium rounded-md border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]">
                          {CATEGORY_LABELS[t.category]}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded-md border capitalize ${PRIORITY_BADGE_CLASS[t.priority]}`}
                        >
                          {t.priority}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <select
                          aria-label={`Status for ${t.ticketCode}`}
                          disabled={!canEdit}
                          value={t.status}
                          onChange={(e) => handleStatusChange(t, e.target.value as TicketStatus)}
                          className="px-2 py-1 text-xs border border-[var(--border)] rounded-md bg-[var(--bg)] text-[var(--text)] disabled:opacity-60"
                        >
                          {(Object.keys(STATUS_LABELS) as TicketStatus[]).map((s) => (
                            <option key={s} value={s}>
                              {STATUS_LABELS[s]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <select
                          aria-label={`Assignee for ${t.ticketCode}`}
                          disabled={!canEdit}
                          value={t.assigneeUid}
                          onChange={(e) => handleAssigneeChange(t, e.target.value)}
                          className="px-2 py-1 text-xs border border-[var(--border)] rounded-md bg-[var(--bg)] text-[var(--text)] max-w-[150px] disabled:opacity-60"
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
      )}

      {/* Collapsible Support Audit Log */}
      {showAuditPanel && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">
              Support Audit Trail
            </h3>
            <button
              type="button"
              onClick={() => setShowAuditPanel(false)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Close
            </button>
          </div>
          {supportAuditLogs.length === 0 ? (
            <p className="p-6 text-xs text-[var(--text-muted)] text-center">
              No support audit entries recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)] max-h-60 overflow-y-auto">
              {supportAuditLogs.map((log) => (
                <div key={log.id} className="px-5 py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-[var(--text)]">{log.actorName}</span>{' '}
                    <span className="text-[var(--text-muted)]">({ADMIN_ROLE_LABELS[log.actorRole]})</span>:{' '}
                    <span className="text-[var(--text)]">{log.summary}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
                    {log.createdAt?.toDate ? log.createdAt.toDate().toLocaleString() : 'Just now'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Right-Side Ticket Detail Drawer */}
      {activeTicket && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/55">
          <div className="w-full max-w-2xl bg-[var(--surface)] h-[100dvh] border-l border-[var(--border)] shadow-xl flex flex-col pb-[env(safe-area-inset-bottom)]">
            {/* Drawer Header */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[var(--border)] flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[var(--blue-text)]">
                    {activeTicket.ticketCode}
                  </span>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border capitalize ${PRIORITY_BADGE_CLASS[activeTicket.priority]}`}
                  >
                    {PRIORITY_LABELS[activeTicket.priority]}
                  </span>
                  <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]">
                    {STATUS_LABELS[activeTicket.status]}
                  </span>
                </div>
                <h3 className="font-display text-base font-bold text-[var(--text)]">
                  {activeTicket.subject}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveTicketId(null);
                  setShowMergeBox(false);
                }}
                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded-lg border border-[var(--border)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Action Buttons Bar: Escalate, Merge, Resolve, Reopen */}
            <div className="px-6 py-3 bg-[var(--surface-2)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!canEdit || drawerBusy || activeTicket.priority === 'urgent'}
                  onClick={handleEscalateTicket}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[var(--danger)] bg-[var(--bg)] border border-[var(--danger)]/35 hover:bg-[var(--danger-tint)] disabled:opacity-50 rounded-lg"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Escalate
                </button>
                <button
                  type="button"
                  disabled={!canEdit || drawerBusy || tickets.length < 2}
                  onClick={() => setShowMergeBox((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface)] disabled:opacity-50 rounded-lg"
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  Merge
                </button>
                {activeTicket.status !== 'resolved' ? (
                  <button
                    type="button"
                    disabled={!canEdit || drawerBusy}
                    onClick={() => handleStatusChange(activeTicket, 'resolved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[var(--on-green)] bg-[var(--green-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Resolve
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canEdit || drawerBusy}
                    onClick={() => handleStatusChange(activeTicket, 'open')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 hover:brightness-95 disabled:opacity-50 rounded-lg"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reopen
                  </button>
                )}
              </div>

              {(() => {
                const sla = formatSlaCountdown(activeTicket, nowMs);
                return (
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      sla.overdue ? 'text-[var(--danger)]' : sla.met ? 'text-[var(--green-text)]' : 'text-[var(--text)]'
                    }`}
                  >
                    {sla.label}
                  </span>
                );
              })()}
            </div>

            {/* Inline Merge Box */}
            {showMergeBox && (
              <div className="px-6 py-3 bg-[var(--amber-tint)] border-b border-[var(--amber)]/35 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text)]">Merge into target:</span>
                <select
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                  className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] px-2.5 py-1.5 text-xs border border-[var(--amber)]/40 rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Choose target ticket...</option>
                  {tickets
                    .filter((t) => t.id !== activeTicket.id && t.status !== 'resolved')
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.ticketCode} — {t.subject}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!mergeTargetId || drawerBusy}
                  onClick={handleMergeTicket}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-lg"
                >
                  Confirm Merge
                </button>
              </div>
            )}

            {/* Drawer Body: User Info Card + Message Thread */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* User Info Card */}
              <div className="border border-[var(--border)] rounded-xl p-4 bg-[var(--surface-2)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                    <UserCheck className="w-4 h-4 text-[var(--blue-text)]" />
                    <span>{activeTicket.raisedByName}</span>
                    <span className="px-2 py-0.5 text-[10px] rounded bg-[var(--bg)] border border-[var(--border)] capitalize text-[var(--text-muted)]">
                      {activeTicket.userType === 'candidate' ? 'Employee' : 'Employer'}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {activeTicket.userId}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-[var(--text-muted)]">
                  <div>Email: {activeTicket.raisedByEmail || 'Not recorded'}</div>
                  <div>
                    Category: <span className="font-medium text-[var(--text)]">{CATEGORY_LABELS[activeTicket.category]}</span>
                  </div>
                  {activeUserContext?.resume && (
                    <>
                      <div>
                        Trade: {activeUserContext.resume.primaryTrade} ({activeUserContext.resume.city})
                      </div>
                      <div>
                        KYC Badge:{' '}
                        <span className="capitalize font-semibold text-[var(--text)]">
                          {activeUserContext.resume.verifiedBadge}
                        </span>
                      </div>
                    </>
                  )}
                  {activeUserContext?.employer && (
                    <>
                      <div>
                        Industry: {activeUserContext.employer.industry} ({activeUserContext.employer.city})
                      </div>
                      <div>
                        Employer Trust:{' '}
                        <span className="font-semibold text-[var(--text)]">
                          {activeUserContext.employer.verifiedEmployer ? 'Verified' : 'Pending'}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Message Thread */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                  Conversation Thread ({activeThreadMessages.length + 1})
                </h4>

                {/* Opening Description */}
                <div className="border border-[var(--border)] rounded-xl p-3.5 bg-[var(--bg)] space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text)]">
                      {activeTicket.raisedByName} (Initial Request)
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                      {activeTicket.createdAt?.toDate
                        ? activeTicket.createdAt.toDate().toLocaleString()
                        : ''}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text)] whitespace-pre-wrap leading-relaxed">
                    {activeTicket.description}
                  </p>
                </div>

                {activeThreadMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`border rounded-xl p-3.5 space-y-1 ${
                      msg.isInternal
                        ? 'bg-[var(--amber-tint)] border-[var(--amber)]/35'
                        : 'bg-[var(--blue-tint)] border-[var(--blue-text)]/35'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--text)] inline-flex items-center gap-2">
                        <span>{msg.senderName}</span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-semibold rounded ${
                            msg.isInternal
                              ? 'bg-[var(--bg)] text-[var(--amber)] border border-[var(--amber)]/30'
                              : 'bg-[var(--bg)] text-[var(--blue-text)] border border-[var(--blue-text)]/30'
                          }`}
                        >
                          {msg.isInternal ? 'Internal Note' : 'Public Reply'}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                        {msg.createdAt?.toDate ? msg.createdAt.toDate().toLocaleString() : 'Just now'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text)] whitespace-pre-wrap leading-relaxed">
                      {msg.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Reply / Internal Note Composer */}
            <form onSubmit={handleSendMessage} className="p-4 border-t border-[var(--border)] bg-[var(--surface-2)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex p-0.5 bg-[var(--surface)] border border-[var(--border)] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setReplyMode('reply')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                      replyMode === 'reply'
                        ? 'bg-[var(--bg)] text-[var(--blue-text)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    Reply (Public)
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplyMode('internal')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                      replyMode === 'internal'
                        ? 'bg-amber-700 text-white shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    Internal Note
                  </button>
                </div>

                <select
                  aria-label="Insert canned reply"
                  disabled={!canEdit}
                  value=""
                  onChange={(e) => {
                    const selected = CANNED_REPLIES.find((c) => c.label === e.target.value);
                    if (selected) {
                      setReplyBody((prev) => (prev ? `${prev}\n\n${selected.body}` : selected.body));
                    }
                  }}
                  className="px-2.5 py-1 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] disabled:opacity-50"
                >
                  <option value="">Insert Canned Reply...</option>
                  {CANNED_REPLIES.map((c) => (
                    <option key={c.label} value={c.label}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={3}
                disabled={!canEdit}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder={
                  replyMode === 'internal'
                    ? 'Add an internal note visible only to GoConnect admins...'
                    : 'Write a reply to the user...'
                }
                className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--text-muted)]">
                  {replyMode === 'internal'
                    ? 'Internal notes do not notify the end user.'
                    : 'Public replies update First Response & Waiting on User status.'}
                </span>
                <button
                  type="submit"
                  disabled={!canEdit || sendingReply || !replyBody.trim()}
                  className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white rounded-lg disabled:opacity-50 ${
                    replyMode === 'internal'
                      ? 'bg-amber-700 hover:bg-amber-800'
                      : 'bg-[var(--blue-fill)] text-[var(--on-blue)] hover:brightness-110'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingReply
                    ? 'Saving...'
                    : replyMode === 'internal'
                      ? 'Save Internal Note'
                      : 'Send Reply'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Ticket Modal */}
      {showNewModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateTicket}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-lg w-full max-h-[92dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-sm font-bold text-[var(--text)] inline-flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[var(--blue-text)]" />
                Log New Support Ticket
              </h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Link Existing Account (Optional)
                </label>
                <select
                  value={newUserId}
                  onChange={(e) => handleSelectExistingUser(e.target.value)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Manual entry / External user</option>
                  {users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} ({u.role === 'candidate' ? 'Employee' : 'Employer'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Raised By Name</label>
                <input
                  type="text"
                  required
                  value={newRaisedName}
                  onChange={(e) => setNewRaisedName(e.target.value)}
                  placeholder="e.g. Apex Steel Works"
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">User Email</label>
                <input
                  type="email"
                  value={newRaisedEmail}
                  onChange={(e) => setNewRaisedEmail(e.target.value)}
                  placeholder="contact@company.com"
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">User Type</label>
                <select
                  value={newUserType}
                  onChange={(e) => setNewUserType(e.target.value as UserRole)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="employer">Employer</option>
                  <option value="candidate">Employee</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as TicketCategory)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  {(Object.keys(CATEGORY_LABELS) as TicketCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Priority &amp; SLA Target
                </label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as TicketPriority)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  {(Object.keys(PRIORITY_LABELS) as TicketPriority[]).map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">Subject</label>
                <input
                  type="text"
                  required
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  placeholder="Short summary of the issue"
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--text)] mb-1">Description</label>
                <textarea
                  rows={3}
                  required
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Detailed context, reference IDs, or steps reported..."
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingTicket}
                className="px-4 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg"
              >
                {creatingTicket ? 'Creating...' : 'Create Ticket'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
