import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Copy,
  Download,
  History,
  Lock,
  Megaphone,
  Save,
  Send,
  Users,
  X,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ADMIN_ROLE_LABELS,
  AuditContext,
  canManageCampaigns,
  downloadCsvFile,
  logAdminAudit,
} from '../lib/adminOps';
import {
  AdminRole,
  AudienceSegment,
  AuditLogEntry,
  CampaignChannel,
  CampaignRecord,
  CollarType,
  DigitalResume,
  EmployerProfile,
  UserAccount,
  UserRole,
} from '../types/hiring';

interface AdminCampaignsTabProps {
  campaigns: CampaignRecord[];
  segments: AudienceSegment[];
  users: UserAccount[];
  resumes: DigitalResume[];
  employers: EmployerProfile[];
  auditLogs: AuditLogEntry[];
  adminRole: AdminRole;
  userId: string;
  userEmail: string | null;
  userName: string;
}

interface MatchedRecipient {
  uid: string;
  name: string;
  role: UserRole;
  collarType?: CollarType;
  city: string;
  trade: string;
  verified: boolean;
}

const CHANNEL_LABELS: Record<CampaignChannel, string> = {
  in_app: 'In-App Notice',
  email: 'Email',
  sms: 'SMS',
  whatsapp: 'WhatsApp',
};

const MESSAGE_TEMPLATES: {
  key: string;
  label: string;
  subject: string;
  body: string;
}[] = [
  {
    key: 'kyc_reminder',
    label: 'KYC Verification Reminder',
    subject: 'Complete your GoConnect Verified Trust Badge in {{city}}',
    body: 'Hi {{name}}, employers hiring {{trade}} talent in {{city}} prioritize Verified Trust profiles. Upload your ID or trade credential today to boost interview invites.',
  },
  {
    key: 'urgent_hiring',
    label: 'Urgent Trade Hiring Alert',
    subject: 'New {{trade}} openings available in {{city}}',
    body: 'Hello {{name}}, verified employers in {{city}} have open shifts matching {{trade}}. Open GoConnect to apply directly with your digital profile.',
  },
  {
    key: 'employer_guarantee',
    label: 'Employer 30-Day Replacement Offer',
    subject: 'Hire verified {{trade}} teams in {{city}} with ₹0 replacement fee',
    body: 'Dear {{name}}, activate your GoConnect employer plan to hire verified blue & grey collar staff in {{city}} backed by our 30-day free replacement guarantee.',
  },
  {
    key: 'custom',
    label: 'Custom Campaign',
    subject: 'Update from GoConnect Operations',
    body: 'Hi {{name}}, we have an important update for {{role}} members in {{city}}.',
  },
];

const TEMPLATE_VARIABLES = ['{{name}}', '{{city}}', '{{trade}}', '{{role}}'] as const;

function extractVariables(text: string): string[] {
  const matches = text.match(/\{\{[a-zA-Z0-9_]+\}\}/g) || [];
  return Array.from(new Set(matches)).slice(0, 12);
}

function renderMessageWithRecipient(template: string, recipient?: MatchedRecipient): string {
  const name = recipient?.name || 'Ramesh Kumar';
  const city = recipient?.city || 'Pune';
  const trade = recipient?.trade || 'Industrial Electrician';
  const role = recipient?.role === 'employer' ? 'Employer' : 'Employee';
  return template
    .replace(/\{\{name\}\}/g, name)
    .replace(/\{\{city\}\}/g, city)
    .replace(/\{\{trade\}\}/g, trade)
    .replace(/\{\{role\}\}/g, role);
}

export function AdminCampaignsTab({
  campaigns,
  segments,
  users,
  resumes,
  employers,
  auditLogs,
  adminRole,
  userId,
  userEmail,
  userName,
}: AdminCampaignsTabProps) {
  const canEdit = canManageCampaigns(adminRole);
  const auditCtx: AuditContext = {
    actorUid: userId,
    actorEmail: userEmail || BOOTSTRAPPED_ADMIN_EMAIL,
    actorName: userName,
    actorRole: adminRole,
  };

  // 3-step builder state
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Audience filters & Segment
  const [selectedSegmentId, setSelectedSegmentId] = useState<string>('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [collarFilter, setCollarFilter] = useState<'all' | CollarType>('all');
  const [cityFilter, setCityFilter] = useState('');
  const [tradeFilter, setTradeFilter] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  // Save segment form
  const [showSaveSegment, setShowSaveSegment] = useState(false);
  const [segmentNameInput, setSegmentNameInput] = useState('');
  const [segmentDescInput, setSegmentDescInput] = useState('');
  const [savingSegment, setSavingSegment] = useState(false);

  // Step 2: Message config & Test Send
  const [campaignName, setCampaignName] = useState('');
  const [channel, setChannel] = useState<CampaignChannel>('in_app');
  const [templateKey, setTemplateKey] = useState<string>('kyc_reminder');
  const [subject, setSubject] = useState(MESSAGE_TEMPLATES[0].subject);
  const [messageBody, setMessageBody] = useState(MESSAGE_TEMPLATES[0].body);
  const [testRecipient, setTestRecipient] = useState(userEmail || '');
  const [testSending, setTestSending] = useState(false);
  const [testPreviewOutput, setTestPreviewOutput] = useState<string | null>(null);

  // Step 3: Schedule & Frequency Cap
  const [scheduleMode, setScheduleMode] = useState<'immediate' | 'scheduled'>('immediate');
  const [scheduledDateTime, setScheduledDateTime] = useState(() => {
    const d = new Date(Date.now() + 3600_000);
    return d.toISOString().slice(0, 16);
  });
  const [frequencyCapPerWeek, setFrequencyCapPerWeek] = useState<number>(2);

  // Confirm Dialog & Audit Drawer
  const [showLaunchConfirm, setShowLaunchConfirm] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [showAuditPanel, setShowAuditPanel] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Build unified directory from Firestore resumes + employers + users without duplication
  const directory = useMemo<MatchedRecipient[]>(() => {
    const map = new Map<string, MatchedRecipient>();

    resumes.forEach((r) => {
      map.set(r.candidateId, {
        uid: r.candidateId,
        name: r.fullName || r.maskedName || r.resumeCode || 'Worker',
        role: 'candidate',
        collarType: r.collarType,
        city: r.city,
        trade: r.primaryTrade,
        verified: r.verifiedBadge === 'verified',
      });
    });

    employers.forEach((e) => {
      map.set(e.employerId, {
        uid: e.employerId,
        name: e.companyName,
        role: 'employer',
        city: e.city,
        trade: e.industry,
        verified: e.verifiedEmployer,
      });
    });

    users.forEach((u) => {
      if ((u.role as string) === 'admin') return;
      if (!map.has(u.uid)) {
        map.set(u.uid, {
          uid: u.uid,
          name: u.displayName,
          role: u.role,
          city: '',
          trade: u.role === 'employer' ? 'Employer' : 'Worker',
          verified: false,
        });
      }
    });

    return Array.from(map.values());
  }, [resumes, employers, users]);

  // Live Audience Match
  const matchedAudience = useMemo(() => {
    const cityQ = cityFilter.trim().toLowerCase();
    const tradeQ = tradeFilter.trim().toLowerCase();

    return directory.filter((person) => {
      if (userRoleFilter !== 'all' && person.role !== userRoleFilter) return false;
      if (collarFilter !== 'all') {
        if (person.role !== 'candidate' || person.collarType !== collarFilter) return false;
      }
      if (verifiedOnly && !person.verified) return false;
      if (cityQ && !person.city.toLowerCase().includes(cityQ)) return false;
      if (tradeQ && !person.trade.toLowerCase().includes(tradeQ)) return false;
      return true;
    });
  }, [directory, userRoleFilter, collarFilter, verifiedOnly, cityFilter, tradeFilter]);

  // Frequency cap estimation: count overlapping recent campaigns within 7 days
  const frequencyCapStats = useMemo(() => {
    const weekAgoMs = Date.now() - 7 * 86400_000;
    const overlappingRecent = campaigns.filter((c) => {
      const createdMs = c.createdAt?.toMillis?.() ?? 0;
      if (createdMs < weekAgoMs) return false;
      if (c.status !== 'sent' && c.status !== 'completed') return false;
      const roleOverlap =
        c.userRole === 'all' || userRoleFilter === 'all' || c.userRole === userRoleFilter;
      const cityOverlap =
        !c.city || !cityFilter.trim() || c.city.toLowerCase() === cityFilter.trim().toLowerCase();
      return roleOverlap && cityOverlap;
    }).length;

    const capped = overlappingRecent >= frequencyCapPerWeek;
    return {
      overlappingRecent,
      capped,
      eligibleCount: capped ? 0 : matchedAudience.length,
      suppressedCount: capped ? matchedAudience.length : 0,
    };
  }, [campaigns, userRoleFilter, cityFilter, frequencyCapPerWeek, matchedAudience.length]);

  const campaignAuditLogs = useMemo(
    () => auditLogs.filter((l) => l.module === 'campaigns').slice(0, 25),
    [auditLogs]
  );

  const handleApplySegment = (segId: string) => {
    setSelectedSegmentId(segId);
    const seg = segments.find((s) => s.id === segId);
    if (!seg) return;
    setUserRoleFilter(seg.userRole);
    setCollarFilter(seg.collarType);
    setCityFilter(seg.city);
    setTradeFilter(seg.primaryTrade);
    setVerifiedOnly(seg.verifiedOnly);
  };

  const handleSaveSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg(null);
    const name = segmentNameInput.trim();
    if (name.length < 2) {
      setErrorMsg('Segment name must be at least 2 characters.');
      return;
    }

    setSavingSegment(true);
    try {
      const ref = await addDoc(collection(db, 'segments'), {
        name: name.slice(0, 100),
        description: segmentDescInput.trim().slice(0, 300),
        userRole: userRoleFilter,
        collarType: collarFilter,
        city: cityFilter.trim().slice(0, 80),
        primaryTrade: tradeFilter.trim().slice(0, 60),
        verifiedOnly,
        estimatedCount: matchedAudience.length,
        createdByUid: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logAdminAudit(auditCtx, {
        module: 'campaigns',
        action: 'segment_created',
        targetCollection: 'segments',
        targetId: ref.id,
        summary: `Saved segment "${name}" matching ${matchedAudience.length} record(s)`,
      });

      setSelectedSegmentId(ref.id);
      setSegmentNameInput('');
      setSegmentDescInput('');
      setShowSaveSegment(false);
      setFeedback(`Saved audience segment "${name}" (${matchedAudience.length} live matches).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'segments');
    } finally {
      setSavingSegment(false);
    }
  };

  const handleSelectTemplate = (key: string) => {
    setTemplateKey(key);
    const tpl = MESSAGE_TEMPLATES.find((t) => t.key === key);
    if (tpl) {
      setSubject(tpl.subject);
      setMessageBody(tpl.body);
    }
  };

  const handleInsertVariable = (variable: string) => {
    setMessageBody((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${variable}`);
  };

  const handleTestSend = async () => {
    if (!canEdit) return;
    setErrorMsg(null);
    const target = testRecipient.trim();
    if (target.length < 3) {
      setErrorMsg('Enter a test recipient email, phone number, or User UID.');
      return;
    }
    if (messageBody.trim().length < 5) {
      setErrorMsg('Message body must be at least 5 characters before sending a test.');
      return;
    }

    setTestSending(true);
    try {
      const targetLower = target.toLowerCase();
      const matchedUser = users.find(
        (u) =>
          (u.role === 'employer' || u.role === 'candidate') &&
          (u.uid === target || u.displayName.toLowerCase() === targetLower)
      );
      const directoryMatch = matchedUser
        ? directory.find((d) => d.uid === matchedUser.uid)
        : matchedAudience[0];

      const renderedBody = renderMessageWithRecipient(messageBody.trim(), directoryMatch);
      const renderedSubject = renderMessageWithRecipient(
        subject.trim() || campaignName.trim() || 'GoConnect Test Notice',
        directoryMatch
      );

      if (matchedUser && (matchedUser.role === 'employer' || matchedUser.role === 'candidate')) {
        await addDoc(collection(db, 'notifications'), {
          recipientId: matchedUser.uid,
          recipientRole: matchedUser.role,
          campaignId: `test_${Date.now()}`,
          campaignName: `[TEST] ${(campaignName.trim() || 'Campaign Preview').slice(0, 105)}`,
          channel,
          subject: renderedSubject.slice(0, 160),
          body: renderedBody.slice(0, 2000),
          read: false,
          clicked: false,
          ctaLabel: matchedUser.role === 'employer' ? 'View Plans' : 'Open Jobs',
          ctaTab: matchedUser.role === 'employer' ? 'plans' : 'jobs',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await logAdminAudit(auditCtx, {
        module: 'campaigns',
        action: 'campaign_test_sent',
        targetCollection: 'campaigns',
        targetId: campaignName.trim() || 'draft_campaign',
        summary: `Sent ${CHANNEL_LABELS[channel]} test to ${target}${matchedUser ? ' (delivered to in-app inbox)' : ''}`,
      });
      setTestPreviewOutput(
        matchedUser
          ? `Delivered live in-app test notice to ${matchedUser.displayName}: "${renderedBody}"`
          : `Test logged for ${target} via ${CHANNEL_LABELS[channel]}: "${renderedBody}" (Enter a registered UID or exact name to push to in-app inbox)`
      );
      setFeedback(
        matchedUser
          ? `Test notification delivered to ${matchedUser.displayName}'s Messages inbox.`
          : `Test send recorded for ${target}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'notifications');
    } finally {
      setTestSending(false);
    }
  };

  const handleLaunchCampaign = async () => {
    if (!canEdit) return;
    setErrorMsg(null);

    const name = campaignName.trim() || `${CHANNEL_LABELS[channel]} Campaign`;
    if (name.length < 2 || messageBody.trim().length < 5) {
      setErrorMsg('Campaign name (min 2 chars) and message body (min 5 chars) are required.');
      setShowLaunchConfirm(false);
      return;
    }

    const activeSegment = segments.find((s) => s.id === selectedSegmentId);
    const segmentName =
      activeSegment?.name ||
      `${userRoleFilter === 'all' ? 'All Users' : userRoleFilter === 'candidate' ? 'Employees' : 'Employers'}${
        cityFilter.trim() ? ` · ${cityFilter.trim()}` : ''
      }`;

    const schedMs =
      scheduleMode === 'scheduled'
        ? new Date(scheduledDateTime).getTime() || Date.now()
        : Date.now();
    const variablesUsed = extractVariables(`${subject} ${messageBody}`);
    const eligibleRecipients =
      scheduleMode === 'immediate' && !frequencyCapStats.capped
        ? matchedAudience.filter((p) => p.role === 'employer' || p.role === 'candidate')
        : [];
    const sentCount = eligibleRecipients.length;
    const failedCount =
      scheduleMode === 'immediate' ? frequencyCapStats.suppressedCount : 0;
    const deliveredCount = sentCount;

    setLaunching(true);
    try {
      const ref = await addDoc(collection(db, 'campaigns'), {
        name: name.slice(0, 120),
        segmentId: selectedSegmentId.slice(0, 128),
        segmentName: segmentName.slice(0, 100),
        userRole: userRoleFilter,
        collarType: collarFilter,
        city: cityFilter.trim().slice(0, 80),
        primaryTrade: tradeFilter.trim().slice(0, 60),
        verifiedOnly,
        audienceCount: matchedAudience.length,
        channel,
        templateKey,
        subject: (subject.trim() || name).slice(0, 160),
        messageBody: messageBody.trim().slice(0, 2000),
        variablesUsed,
        testRecipient: testRecipient.trim().slice(0, 160),
        scheduleMode,
        scheduledFor: Timestamp.fromMillis(schedMs),
        frequencyCapPerWeek,
        status: scheduleMode === 'scheduled' ? 'scheduled' : 'sent',
        sentCount,
        deliveredCount,
        clickedCount: 0,
        failedCount,
        createdByUid: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Deliver per-recipient /notifications documents in batches when launched immediately
      if (scheduleMode === 'immediate' && eligibleRecipients.length > 0) {
        const CHUNK_SIZE = 400;
        for (let i = 0; i < eligibleRecipients.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          const slice = eligibleRecipients.slice(i, i + CHUNK_SIZE);
          slice.forEach((person) => {
            const notifRef = doc(collection(db, 'notifications'));
            const renderedSubject = renderMessageWithRecipient(
              subject.trim() || name,
              person
            ).slice(0, 160);
            const renderedBody = renderMessageWithRecipient(
              messageBody.trim(),
              person
            ).slice(0, 2000);
            const ctaLabel =
              person.role === 'employer'
                ? templateKey === 'employer_guarantee'
                  ? 'View Plans & Assurance'
                  : 'Open Employer Portal'
                : templateKey === 'kyc_reminder'
                  ? 'Complete KYC'
                  : 'Browse Jobs';
            const ctaTab =
              person.role === 'employer'
                ? templateKey === 'employer_guarantee'
                  ? 'plans'
                  : 'jobs'
                : templateKey === 'kyc_reminder'
                  ? 'verify'
                  : 'jobs';

            batch.set(notifRef, {
              recipientId: person.uid,
              recipientRole: person.role,
              campaignId: ref.id,
              campaignName: name.slice(0, 120),
              channel,
              subject: renderedSubject.length >= 2 ? renderedSubject : name.slice(0, 160),
              body: renderedBody.length >= 2 ? renderedBody : 'Open GoConnect for details.',
              read: false,
              clicked: false,
              ctaLabel,
              ctaTab,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
          await batch.commit();
        }
      }

      await logAdminAudit(auditCtx, {
        module: 'campaigns',
        action: scheduleMode === 'scheduled' ? 'campaign_scheduled' : 'campaign_launched',
        targetCollection: 'campaigns',
        targetId: ref.id,
        summary: `${scheduleMode === 'scheduled' ? 'Scheduled' : 'Launched'} "${name}" via ${CHANNEL_LABELS[channel]} to ${matchedAudience.length} matched (${sentCount} delivered to inbox, ${failedCount} capped)`,
      });

      setShowLaunchConfirm(false);
      setCampaignName('');
      setStep(1);
      setFeedback(
        scheduleMode === 'scheduled'
          ? `Scheduled campaign "${name}" for ${matchedAudience.length} recipient(s).`
          : `Launched campaign "${name}": delivered to ${sentCount} recipient inbox(es)${failedCount ? `, ${failedCount} suppressed by frequency cap` : ''}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'campaigns');
    } finally {
      setLaunching(false);
    }
  };

  const handleDuplicateCampaign = (camp: CampaignRecord) => {
    setCampaignName(`Copy of ${camp.name}`.slice(0, 120));
    setSelectedSegmentId(camp.segmentId);
    setUserRoleFilter(camp.userRole);
    setCollarFilter(camp.collarType);
    setCityFilter(camp.city);
    setTradeFilter(camp.primaryTrade);
    setVerifiedOnly(camp.verifiedOnly);
    setChannel(camp.channel);
    setTemplateKey(camp.templateKey);
    setSubject(camp.subject);
    setMessageBody(camp.messageBody);
    setTestRecipient(camp.testRecipient || userEmail || '');
    setScheduleMode(camp.scheduleMode);
    setFrequencyCapPerWeek(camp.frequencyCapPerWeek || 2);
    setStep(1);
    setFeedback(`Loaded "${camp.name}" into the campaign builder as a duplicate.`);
  };

  const handleExportCampaignsCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(
      `goconnect-campaigns-${dateStamp}.csv`,
      [
        'Campaign Name',
        'Segment',
        'Channel',
        'Status',
        'Audience Matched',
        'Sent',
        'Delivered',
        'Clicked',
        'Failed',
        'Frequency Cap/Wk',
      ],
      campaigns.map((c) => [
        c.name,
        c.segmentName,
        CHANNEL_LABELS[c.channel],
        c.status,
        c.audienceCount,
        c.sentCount,
        c.deliveredCount,
        c.clickedCount,
        c.failedCount,
        c.frequencyCapPerWeek,
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--text)] inline-flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-[var(--blue-text)]" />
            Campaign Builder &amp; Outreach Results
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Segment workers or employers, compose variable-templated messages, test send, and enforce frequency caps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowAuditPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg whitespace-nowrap"
          >
            <History className="w-3.5 h-3.5" />
            Audit Log ({campaignAuditLogs.length})
          </button>
          <button
            type="button"
            onClick={handleExportCampaignsCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {!canEdit && (
        <div className="bg-[var(--amber-tint)] border border-[var(--amber)]/40 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-[var(--text)]">
          <Lock className="w-4 h-4 shrink-0 text-[var(--amber)]" />
          <span>
            Creating segments, test sends, and launching campaigns require{' '}
            <strong>Super Admin</strong> role. Your role ({ADMIN_ROLE_LABELS[adminRole]}) has
            read-only access and CSV export.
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

      {/* 3-Step Campaign Builder */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
        {/* Stepper Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border)] bg-[var(--surface-2)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { num: 1, title: '1. Audience & Segments' },
                { num: 2, title: '2. Message & Test Send' },
                { num: 3, title: '3. Schedule & Frequency Cap' },
              ] as { num: 1 | 2 | 3; title: string }[]
            ).map((item) => (
              <button
                key={item.num}
                type="button"
                onClick={() => setStep(item.num)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  step === item.num
                    ? 'bg-[var(--blue-fill)] text-[var(--on-blue)] border-[var(--blue-fill)]'
                    : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface)]'
                }`}
              >
                {item.title}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1 bg-[var(--bg)] border border-[var(--border)] rounded-lg text-xs">
            <Users className="w-3.5 h-3.5 text-[var(--blue-text)]" />
            <span className="text-[var(--text-muted)]">Live Audience Match:</span>
            <span className="font-mono font-bold text-[var(--text)] tabular-nums">
              {matchedAudience.length}
            </span>
          </div>
        </div>

        {/* Step 1: Audience Filters & Live Match Count */}
        {step === 1 && (
          <div className="p-5 space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px]">
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  Load Saved Segment ({segments.length})
                </label>
                <select
                  value={selectedSegmentId}
                  onChange={(e) => handleApplySegment(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Custom Audience Filters</option>
                  {segments.map((seg) => (
                    <option key={seg.id} value={seg.id}>
                      {seg.name} (est. {seg.estimatedCount})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setShowSaveSegment((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 hover:brightness-95 disabled:opacity-50 rounded-lg"
              >
                <Save className="w-3.5 h-3.5" />
                Save Current Segment
              </button>
            </div>

            {showSaveSegment && (
              <form
                onSubmit={handleSaveSegment}
                className="p-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl grid grid-cols-1 sm:grid-cols-3 gap-3 items-end text-xs"
              >
                <div>
                  <label className="block font-semibold text-[var(--text)] mb-1">Segment Name</label>
                  <input
                    type="text"
                    required
                    value={segmentNameInput}
                    onChange={(e) => setSegmentNameInput(e.target.value)}
                    placeholder="e.g. Verified Pune Electricians"
                    className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text)] mb-1">
                    Description (Optional)
                  </label>
                  <input
                    type="text"
                    value={segmentDescInput}
                    onChange={(e) => setSegmentDescInput(e.target.value)}
                    placeholder="High-priority KYC outreach list"
                    className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={savingSegment}
                    className="px-4 py-2 font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                  >
                    {savingSegment ? 'Saving...' : 'Save Segment'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSaveSegment(false)}
                    className="px-3 py-2 font-medium text-[var(--text)] border border-[var(--border)] rounded-lg bg-[var(--bg)] hover:bg-[var(--surface)]"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">User Role</label>
                <select
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value as 'all' | UserRole)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="all">All Users</option>
                  <option value="candidate">Employees</option>
                  <option value="employer">Employers</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Collar Tier</label>
                <select
                  value={collarFilter}
                  onChange={(e) => setCollarFilter(e.target.value as 'all' | CollarType)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="all">All Collars</option>
                  <option value="blue">Blue Collar</option>
                  <option value="grey">Grey Collar</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">City</label>
                <input
                  type="text"
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  placeholder="e.g. Pune, Bengaluru"
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Trade / Industry
                </label>
                <input
                  type="text"
                  value={tradeFilter}
                  onChange={(e) => setTradeFilter(e.target.value)}
                  placeholder="e.g. Welder, Logistics"
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={verifiedOnly}
                    onChange={(e) => setVerifiedOnly(e.target.checked)}
                    className="rounded border-[var(--border)] accent-[var(--blue-fill)]"
                  />
                  Verified Trust Badge Only
                </label>
              </div>
            </div>

            {/* Live Match Preview */}
            <div className="border border-[var(--border)] rounded-xl p-4 bg-[var(--surface-2)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text)]">
                  Matched Recipients Preview ({matchedAudience.length} total)
                </span>
                <span className="text-[var(--text-muted)]">Live from Firestore directory</span>
              </div>
              {matchedAudience.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  No users match these filters. Relax city, trade, or verification constraints.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {matchedAudience.slice(0, 8).map((person) => (
                    <span
                      key={person.uid}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] bg-[var(--bg)] border border-[var(--border)] rounded-md text-[var(--text-muted)]"
                    >
                      <span className="font-semibold text-[var(--text)]">{person.name}</span>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span className="capitalize">
                        {person.role === 'candidate' ? 'Employee' : 'Employer'}
                      </span>
                      {person.city && <span className="text-[var(--text-muted)]">({person.city})</span>}
                    </span>
                  ))}
                  {matchedAudience.length > 8 && (
                    <span className="inline-flex items-center px-2.5 py-1 text-[11px] font-mono text-[var(--text-muted)]">
                      +{matchedAudience.length - 8} more
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
              >
                Continue to Message
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Message, Channel, Template, Variables, and Test Send */}
        {step === 2 && (
          <div className="p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Campaign Name</label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="e.g. December KYC Drive"
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Delivery Channel</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as CampaignChannel)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="in_app">In-App Notice</option>
                  <option value="email">Email</option>
                  <option value="sms">SMS</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Template</label>
                <select
                  value={templateKey}
                  onChange={(e) => handleSelectTemplate(e.target.value)}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  {MESSAGE_TEMPLATES.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-3">
                <div>
                  <label className="block font-semibold text-[var(--text)] mb-1">
                    Subject / Header
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <label className="font-semibold text-[var(--text)]">Message Body</label>
                    <div className="flex flex-wrap items-center gap-1">
                      {TEMPLATE_VARIABLES.map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => handleInsertVariable(v)}
                          className="px-2 py-0.5 font-mono text-[11px] bg-[var(--surface-2)] hover:brightness-95 text-[var(--text)] rounded border border-[var(--border)]"
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={5}
                    value={messageBody}
                    onChange={(e) => setMessageBody(e.target.value)}
                    className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="border border-[var(--border)] rounded-xl p-4 bg-[var(--surface-2)] space-y-2">
                  <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Live Variable Preview ({CHANNEL_LABELS[channel]})
                  </div>
                  <div className="font-semibold text-[var(--text)]">
                    {renderMessageWithRecipient(subject, matchedAudience[0])}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] whitespace-pre-wrap leading-relaxed">
                    {renderMessageWithRecipient(messageBody, matchedAudience[0])}
                  </p>
                </div>

                {/* Test Send */}
                <div className="border border-[var(--border)] rounded-xl p-4 bg-[var(--bg)] space-y-2.5">
                  <div className="font-semibold text-[var(--text)]">Test Send</div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={testRecipient}
                      onChange={(e) => setTestRecipient(e.target.value)}
                      placeholder="Test email, phone, or UID"
                      className="flex-1 px-3 py-1.5 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                    />
                    <button
                      type="button"
                      disabled={!canEdit || testSending}
                      onClick={handleTestSend}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 hover:brightness-95 disabled:opacity-50 rounded-lg"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {testSending ? 'Sending...' : 'Send Test'}
                    </button>
                  </div>
                  {testPreviewOutput && (
                    <p className="text-[11px] text-[var(--green-text)] bg-[var(--green-tint)] border border-[var(--green-text)]/30 rounded-lg p-2">
                      {testPreviewOutput}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
              >
                Back to Audience
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
              >
                Continue to Schedule
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Schedule & Frequency Cap */}
        {step === 3 && (
          <div className="p-5 space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">Dispatch Timing</label>
                <select
                  value={scheduleMode}
                  onChange={(e) => setScheduleMode(e.target.value as 'immediate' | 'scheduled')}
                  className="w-full px-3 py-2 border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="immediate">Send Immediately</option>
                  <option value="scheduled">Schedule for Date &amp; Time</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Scheduled Date &amp; Time
                </label>
                <input
                  type="datetime-local"
                  disabled={scheduleMode === 'immediate'}
                  value={scheduledDateTime}
                  onChange={(e) => setScheduledDateTime(e.target.value)}
                  className="w-full px-3 py-2 font-mono border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Frequency Cap (Max / Recipient / 7 Days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={frequencyCapPerWeek}
                  onChange={(e) =>
                    setFrequencyCapPerWeek(Math.max(1, Math.min(30, Number(e.target.value) || 1)))
                  }
                  className="w-full px-3 py-2 font-mono border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                />
              </div>
            </div>

            <div className="border border-[var(--border)] rounded-xl p-4 bg-[var(--surface-2)] grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <div className="text-[var(--text-muted)]">Audience Size</div>
                <div className="font-mono text-base font-bold text-[var(--text)] tabular-nums mt-0.5">
                  {matchedAudience.length}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Recent 7d Overlapping</div>
                <div className="font-mono text-base font-bold text-[var(--text)] tabular-nums mt-0.5">
                  {frequencyCapStats.overlappingRecent}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Eligible After Cap</div>
                <div className="font-mono text-base font-bold text-[var(--green-text)] tabular-nums mt-0.5">
                  {frequencyCapStats.eligibleCount}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Suppressed by Cap</div>
                <div
                  className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
                    frequencyCapStats.suppressedCount > 0 ? 'text-[var(--amber)]' : 'text-[var(--text)]'
                  }`}
                >
                  {frequencyCapStats.suppressedCount}
                </div>
              </div>
            </div>

            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-4 py-2 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
              >
                Back to Message
              </button>
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setShowLaunchConfirm(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {scheduleMode === 'scheduled' ? 'Review & Schedule' : 'Review & Send Campaign'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Results Table */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-bold text-[var(--text)]">
              Campaign Results &amp; Delivery Log ({campaigns.length})
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Track sent, delivered, clicked, and failed counts or duplicate a past campaign.
            </p>
          </div>
        </div>

        {campaigns.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <div className="w-10 h-10 rounded-full bg-[var(--surface-2)] text-[var(--text-muted)] flex items-center justify-center mx-auto">
              <Megaphone className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-[var(--text)]">No campaigns launched yet</p>
            <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
              Use the 3-step builder above to segment your directory, test a template, and launch a campaign.
            </p>
          </div>
        ) : (
          <div className="gc-table-scroll">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Campaign</th>
                  <th className="px-4 py-3 font-semibold">Channel</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Sent</th>
                  <th className="px-4 py-3 font-semibold text-right">Delivered</th>
                  <th className="px-4 py-3 font-semibold text-right">Clicked</th>
                  <th className="px-4 py-3 font-semibold text-right">Failed</th>
                  <th className="px-4 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--surface-2)]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[var(--text)]">{c.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {c.segmentName} · Cap {c.frequencyCapPerWeek}/wk
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--text)] whitespace-nowrap">
                      {CHANNEL_LABELS[c.channel]}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded-md border capitalize ${
                          c.status === 'sent' || c.status === 'completed'
                            ? 'bg-[var(--green-tint)] text-[var(--green-text)] border-[var(--green-text)]/30'
                            : c.status === 'scheduled'
                              ? 'bg-[var(--blue-tint)] text-[var(--blue-text)] border-[var(--blue-text)]/30'
                              : 'bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[var(--text)]">
                      {c.sentCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--green-text)] font-semibold">
                      {c.deliveredCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--blue-text)] font-semibold">
                      {c.clickedCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--danger)] font-semibold">
                      {c.failedCount}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleDuplicateCampaign(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-md"
                      >
                        <Copy className="w-3 h-3" />
                        Duplicate
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Collapsible Campaigns Audit Log */}
      {showAuditPanel && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">
              Campaigns &amp; Segments Audit Trail
            </h3>
            <button
              type="button"
              onClick={() => setShowAuditPanel(false)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Close
            </button>
          </div>
          {campaignAuditLogs.length === 0 ? (
            <p className="p-6 text-xs text-[var(--text-muted)] text-center">
              No campaign audit entries recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)] max-h-60 overflow-y-auto">
              {campaignAuditLogs.map((log) => (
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

      {/* Pre-Send Confirmation Dialog with Audience Size */}
      {showLaunchConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="campaign-confirm-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl shadow-lg max-w-md w-full p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="campaign-confirm-title"
                  className="font-display text-sm font-bold text-[var(--text)]"
                >
                  Confirm Campaign Dispatch
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  You are about to {scheduleMode === 'scheduled' ? 'schedule' : 'send'}{' '}
                  <strong className="text-[var(--text)]">
                    {campaignName.trim() || `${CHANNEL_LABELS[channel]} Campaign`}
                  </strong>{' '}
                  via <strong className="text-[var(--text)]">{CHANNEL_LABELS[channel]}</strong> to an audience of{' '}
                  <strong className="font-mono tabular-nums text-[var(--blue-text)]">
                    {matchedAudience.length}
                  </strong>{' '}
                  matched recipient(s) ({frequencyCapStats.eligibleCount} eligible after the{' '}
                  {frequencyCapPerWeek}/week frequency cap).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLaunchConfirm(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                disabled={launching}
                onClick={() => setShowLaunchConfirm(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={launching}
                onClick={handleLaunchCampaign}
                className="px-4 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg"
              >
                {launching
                  ? 'Dispatching...'
                  : scheduleMode === 'scheduled'
                    ? `Schedule (${matchedAudience.length})`
                    : `Send to ${matchedAudience.length} Recipients`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
