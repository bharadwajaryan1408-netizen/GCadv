import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  db,
  getWorkspaceAccessToken,
  signInWithGoogleWorkspace,
  subscribeWorkspaceToken,
} from '../lib/firebase';
import {
  appendRowsToSheet,
  createCalendarEvent,
  createSpreadsheetWithRows,
  deleteCalendarEvent,
  deleteDriveFile,
  getGmailMessageDetail,
  getSpreadsheetMetadata,
  listCalendarEvents,
  listCalendars,
  listDriveFiles,
  listGmailMessages,
  listSpreadsheets,
  readSheetValues,
  sendGmailMessage,
  trashGmailMessage,
  uploadTextFileToDrive,
  WorkspaceAuthError,
  WorkspaceCalendarEvent,
  WorkspaceCalendarItem,
  WorkspaceDriveFile,
  WorkspaceGmailSummary,
  WorkspaceSpreadsheetFile,
} from '../lib/workspaceApi';
import {
  ActiveWorkspaceRole,
  DigitalResume,
  EmployerProfile,
  JobApplication,
  JobPost,
} from '../types/hiring';

type WorkspaceSection = 'calendar' | 'sheets' | 'drive' | 'gmail';
type SyncDatasetKey = 'applications' | 'jobs' | 'resumes' | 'employers';

interface ConfirmDialogState {
  title: string;
  description: string;
  details: string[];
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

interface WorkspaceHubProps {
  userId: string;
  userEmail: string | null;
  userName: string;
  role: ActiveWorkspaceRole;
}

function formatDateTimeShort(iso?: string): string {
  if (!iso) return 'All day';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatBytes(sizeStr?: string): string {
  const bytes = Number(sizeStr || 0);
  if (!bytes) return 'Google Doc/Sheet';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function WorkspaceHub({ userId, userEmail, userName, role }: WorkspaceHubProps) {
  const [accessToken, setAccessToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [connecting, setConnecting] = useState(false);
  const [section, setSection] = useState<WorkspaceSection>('calendar');
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Confirm Dialog
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [executingConfirm, setExecutingConfirm] = useState(false);

  // GoConnect Context Data (one-time quota-friendly fetch)
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [resumes, setResumes] = useState<DigitalResume[]>([]);
  const [employers, setEmployers] = useState<EmployerProfile[]>([]);
  const [myResume, setMyResume] = useState<DigitalResume | null>(null);

  // Google Calendar State
  const [calendars, setCalendars] = useState<WorkspaceCalendarItem[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState('primary');
  const [events, setEvents] = useState<WorkspaceCalendarEvent[]>([]);
  const [loadingCalendar, setLoadingCalendar] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventStartTime, setEventStartTime] = useState('10:00');
  const [eventEndTime, setEventEndTime] = useState('10:45');
  const [eventLocation, setEventLocation] = useState('');
  const [eventAttendeeEmail, setEventAttendeeEmail] = useState('');
  const [eventNotes, setEventNotes] = useState('');

  // Google Sheets State
  const [spreadsheets, setSpreadsheets] = useState<WorkspaceSpreadsheetFile[]>([]);
  const [selectedSheetId, setSelectedSheetId] = useState('');
  const [sheetTabs, setSheetTabs] = useState<string[]>([]);
  const [selectedTabTitle, setSelectedTabTitle] = useState('');
  const [sheetPreviewRows, setSheetPreviewRows] = useState<string[][]>([]);
  const [loadingSheets, setLoadingSheets] = useState(false);
  const [datasetToSync, setDatasetToSync] = useState<SyncDatasetKey>(
    role === 'candidate' ? 'applications' : 'jobs'
  );
  const [newSheetTitle, setNewSheetTitle] = useState(
    `GoConnect Workforce Export (${new Date().toISOString().slice(0, 10)})`
  );

  // Google Drive State
  const [driveFiles, setDriveFiles] = useState<WorkspaceDriveFile[]>([]);
  const [driveSearch, setDriveSearch] = useState('');
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [uploadTitle, setUploadTitle] = useState(
    `GoConnect_${role}_Summary_${new Date().toISOString().slice(0, 10)}.txt`
  );

  // Gmail State
  const [gmailMessages, setGmailMessages] = useState<WorkspaceGmailSummary[]>([]);
  const [gmailQuery, setGmailQuery] = useState('');
  const [loadingGmail, setLoadingGmail] = useState(false);
  const [selectedEmail, setSelectedEmail] = useState<WorkspaceGmailSummary | null>(null);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');

  useEffect(() => {
    const unsub = subscribeWorkspaceToken((tok) => {
      setAccessToken(tok);
    });
    return unsub;
  }, []);

  // Load role-appropriate GoConnect context once (minimal reads)
  useEffect(() => {
    let cancelled = false;
    async function loadGoConnectContext() {
      try {
        if (role === 'candidate') {
          const [resSnap, jobSnap, appSnap] = await Promise.all([
            getDoc(doc(db, 'resumes', userId)),
            getDocs(query(collection(db, 'jobs'), where('status', '==', 'open'), limit(35))),
            getDocs(
              query(collection(db, 'applications'), where('candidateId', '==', userId), limit(35))
            ),
          ]);
          if (cancelled) return;
          setMyResume(resSnap.exists() ? (resSnap.data() as DigitalResume) : null);
          setJobs(jobSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobPost));
          setApplications(appSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication));
        } else if (role === 'employer') {
          const [jobSnap, appSnap, resSnap] = await Promise.all([
            getDocs(query(collection(db, 'jobs'), where('employerId', '==', userId), limit(40))),
            getDocs(
              query(collection(db, 'applications'), where('employerId', '==', userId), limit(50))
            ),
            getDocs(
              query(collection(db, 'resumes'), where('collarType', 'in', ['blue', 'grey']), limit(40))
            ),
          ]);
          if (cancelled) return;
          setJobs(jobSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobPost));
          setApplications(appSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication));
          setResumes(resSnap.docs.map((d) => d.data() as DigitalResume));
        } else {
          const [jobSnap, appSnap, resSnap, empSnap] = await Promise.all([
            getDocs(query(collection(db, 'jobs'), limit(50))),
            getDocs(query(collection(db, 'applications'), limit(50))),
            getDocs(query(collection(db, 'resumes'), limit(50))),
            getDocs(query(collection(db, 'employers'), limit(50))),
          ]);
          if (cancelled) return;
          setJobs(jobSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobPost));
          setApplications(appSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication));
          setResumes(resSnap.docs.map((d) => d.data() as DigitalResume));
          setEmployers(empSnap.docs.map((d) => d.data() as EmployerProfile));
        }
      } catch {
        // Non-blocking context preload
      }
    }
    loadGoConnectContext();
    return () => {
      cancelled = true;
    };
  }, [role, userId]);

  const handleApiError = useCallback((err: unknown) => {
    const message = err instanceof Error ? err.message : 'Google Workspace request failed.';
    setBannerError(message);
    if (err instanceof WorkspaceAuthError) {
      setAccessToken(null);
    }
  }, []);

  const handleConnectGoogle = async () => {
    setConnecting(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const { accessToken: tok } = await signInWithGoogleWorkspace(true);
      if (!tok) {
        setBannerError(
          'Google sign-in completed without an access token. Please allow the requested Google permissions and try again.'
        );
      } else {
        setAccessToken(tok);
        setBannerSuccess('Connected to Google Calendar, Sheets, Drive, and Gmail.');
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      setConnecting(false);
    }
  };

  // --------------------------------------------------------------------------
  // Loaders per section
  // --------------------------------------------------------------------------
  const refreshCalendar = useCallback(
    async (tok: string, calId = selectedCalendarId) => {
      setLoadingCalendar(true);
      setBannerError(null);
      try {
        const [calList, evList] = await Promise.all([
          listCalendars(tok),
          listCalendarEvents(tok, calId, 15),
        ]);
        setCalendars(calList);
        setEvents(evList);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingCalendar(false);
      }
    },
    [handleApiError, selectedCalendarId]
  );

  const loadSelectedSheetData = useCallback(
    async (tok: string, sheetId: string, preferredTab?: string) => {
      if (!sheetId) return;
      setLoadingSheets(true);
      try {
        const meta = await getSpreadsheetMetadata(tok, sheetId);
        const tabs = (meta.sheets ?? [])
          .map((s) => s.properties?.title || '')
          .filter((t): t is string => Boolean(t));
        setSheetTabs(tabs);
        const targetTab =
          preferredTab && tabs.includes(preferredTab) ? preferredTab : tabs[0] || '';
        setSelectedTabTitle(targetTab);
        if (targetTab) {
          const rows = await readSheetValues(tok, sheetId, targetTab, 'A1:H25');
          setSheetPreviewRows(rows);
        } else {
          setSheetPreviewRows([]);
        }
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingSheets(false);
      }
    },
    [handleApiError]
  );

  const refreshSheets = useCallback(
    async (tok: string) => {
      setLoadingSheets(true);
      setBannerError(null);
      try {
        const files = await listSpreadsheets(tok);
        setSpreadsheets(files);
        if (files.length > 0) {
          const targetId =
            selectedSheetId && files.some((f) => f.id === selectedSheetId)
              ? selectedSheetId
              : files[0].id;
          setSelectedSheetId(targetId);
          await loadSelectedSheetData(tok, targetId);
        } else {
          setSelectedSheetId('');
          setSheetTabs([]);
          setSelectedTabTitle('');
          setSheetPreviewRows([]);
        }
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingSheets(false);
      }
    },
    [handleApiError, loadSelectedSheetData, selectedSheetId]
  );

  const refreshDrive = useCallback(
    async (tok: string, q = driveSearch) => {
      setLoadingDrive(true);
      setBannerError(null);
      try {
        const files = await listDriveFiles(tok, q);
        setDriveFiles(files);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingDrive(false);
      }
    },
    [driveSearch, handleApiError]
  );

  const refreshGmail = useCallback(
    async (tok: string, q = gmailQuery) => {
      setLoadingGmail(true);
      setBannerError(null);
      try {
        const msgs = await listGmailMessages(tok, q, 10);
        setGmailMessages(msgs);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingGmail(false);
      }
    },
    [gmailQuery, handleApiError]
  );

  useEffect(() => {
    if (!accessToken) return;
    if (section === 'calendar') {
      refreshCalendar(accessToken, selectedCalendarId);
    } else if (section === 'sheets') {
      refreshSheets(accessToken);
    } else if (section === 'drive') {
      refreshDrive(accessToken);
    } else if (section === 'gmail') {
      refreshGmail(accessToken);
    }
  }, [
    accessToken,
    section,
    selectedCalendarId,
    refreshCalendar,
    refreshSheets,
    refreshDrive,
    refreshGmail,
  ]);

  // Build tabular dataset for Sheets export
  const exportPayload = useMemo(() => {
    if (datasetToSync === 'jobs') {
      return {
        label: 'Open Job Postings',
        tabTitle: 'Jobs',
        headers: ['Job Title', 'Company', 'Collar', 'Trade', 'City', 'Wage (INR)', 'Period', 'Shift', 'Status'],
        rows: jobs.map((j) => [
          j.title,
          j.companyName,
          j.collarType,
          j.tradeCategory,
          `${j.city}, ${j.state}`,
          j.wageAmount,
          j.wagePeriod,
          j.shiftType,
          j.status,
        ]),
      };
    }
    if (datasetToSync === 'resumes') {
      return {
        label: 'Candidate Digital Resumes',
        tabTitle: 'Candidates',
        headers: ['Resume Code', 'Full Name', 'Collar', 'Trade', 'Exp (Yrs)', 'City', 'Expected Wage', 'Shift', 'Verified'],
        rows: resumes.map((r) => [
          r.resumeCode,
          r.fullName || r.maskedName || r.resumeCode || 'Worker',
          r.collarType,
          r.primaryTrade,
          r.experienceYears,
          `${r.city}, ${r.state}`,
          `${r.expectedWage}/${r.wagePeriod}`,
          r.shiftPreference,
          r.verifiedBadge,
        ]),
      };
    }
    if (datasetToSync === 'employers') {
      return {
        label: 'Employer Registry',
        tabTitle: 'Employers',
        headers: ['Company Name', 'Industry', 'City', 'Size', 'Verified', '30-Day Replacement', 'Rating'],
        rows: employers.map((e) => [
          e.companyName,
          e.industry,
          `${e.city}, ${e.state}`,
          e.companySize,
          e.verifiedEmployer ? 'Yes' : 'No',
          e.replacementGuaranteeEnrolled ? 'Yes' : 'No',
          e.ratingAvg,
        ]),
      };
    }
    return {
      label: 'Applicant Pipeline',
      tabTitle: 'Applications',
      headers: ['Candidate', 'Trade', 'Company', 'Job Title', 'Verified', 'Status'],
      rows: applications.map((a) => [
        a.candidateName,
        a.candidateTrade,
        a.companyName,
        a.jobTitle,
        a.candidateVerified ? 'Yes' : 'No',
        a.status,
      ]),
    };
  }, [applications, datasetToSync, employers, jobs, resumes]);

  const buildDriveSummaryContent = useCallback(() => {
    const lines = [
      `GoConnect Workforce Report — ${new Date().toLocaleString('en-IN')}`,
      `Account: ${userName} (${userEmail || 'Signed-in Google user'}) | Portal: ${role.toUpperCase()}`,
      '====================================================================',
      '',
    ];

    if (role === 'candidate' && myResume) {
      lines.push(
        `DIGITAL RESUME: ${myResume.resumeCode}`,
        `Name: ${myResume.fullName || userName || myResume.maskedName || 'Worker'}`,
        `Headline: ${myResume.headline}`,
        `Trade: ${myResume.primaryTrade} (${myResume.collarType} collar)`,
        `Experience: ${myResume.experienceYears} years`,
        `Location: ${myResume.city}, ${myResume.state}`,
        `Expected Wage: INR ${myResume.expectedWage} / ${myResume.wagePeriod}`,
        `Shift Preference: ${myResume.shiftPreference} | Availability: ${myResume.availability}`,
        `Verification Status: ${myResume.verifiedBadge}`,
        `Skills: ${myResume.skills.join(', ')}`,
        `Certifications: ${myResume.certifications.join(', ')}`,
        `Summary: ${myResume.workHistorySummary}`,
        '',
        `Active Applications (${applications.length}):`,
        ...applications.map(
          (a) => `- ${a.jobTitle} at ${a.companyName} [${a.status.toUpperCase()}]`
        )
      );
    } else {
      lines.push(
        `Open/Tracked Jobs: ${jobs.length}`,
        ...jobs
          .slice(0, 20)
          .map(
            (j) =>
              `- ${j.title} | ${j.companyName} | ${j.city} | INR ${j.wageAmount}/${j.wagePeriod} | ${j.status}`
          ),
        '',
        `Tracked Applications: ${applications.length}`,
        ...applications
          .slice(0, 25)
          .map(
            (a) =>
              `- ${a.candidateName} (${a.candidateTrade}) -> ${a.jobTitle} at ${a.companyName} [${a.status}]`
          )
      );
    }

    return lines.join('\n');
  }, [applications, jobs, myResume, role, userEmail, userName]);

  // --------------------------------------------------------------------------
  // Action Confirmation Triggers (MANDATORY before mutating Workspace data)
  // --------------------------------------------------------------------------
  const requestScheduleEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !eventTitle.trim()) return;

    const startLocal = new Date(`${eventDate}T${eventStartTime}:00`);
    const endLocal = new Date(`${eventDate}T${eventEndTime}:00`);
    if (Number.isNaN(startLocal.getTime()) || Number.isNaN(endLocal.getTime()) || endLocal <= startLocal) {
      setBannerError('Select a valid date and an end time later than the start time.');
      return;
    }

    const calendarName =
      calendars.find((c) => c.id === selectedCalendarId)?.summary || 'Primary Calendar';

    setConfirmDialog({
      title: 'Schedule Google Calendar Event?',
      description: `This will create an event on "${calendarName}"${
        eventAttendeeEmail.trim() ? ` and invite ${eventAttendeeEmail.trim()}` : ''
      }.`,
      details: [
        `Event: ${eventTitle.trim()}`,
        `Start: ${startLocal.toLocaleString('en-IN')}`,
        `End: ${endLocal.toLocaleString('en-IN')}`,
        ...(eventLocation.trim() ? [`Location: ${eventLocation.trim()}`] : []),
      ],
      confirmLabel: 'Confirm & Create Event',
      onConfirm: async () => {
        await createCalendarEvent(accessToken, selectedCalendarId, {
          summary: eventTitle.trim(),
          description: eventNotes.trim() || 'Scheduled via GoConnect Workforce Hub',
          location: eventLocation.trim(),
          startIso: startLocal.toISOString(),
          endIso: endLocal.toISOString(),
          attendeeEmail: eventAttendeeEmail.trim(),
        });
        setEventTitle('');
        setEventNotes('');
        setEventAttendeeEmail('');
        setBannerSuccess('Interview / shift event added to Google Calendar.');
        await refreshCalendar(accessToken, selectedCalendarId);
      },
    });
  };

  const requestDeleteEvent = (ev: WorkspaceCalendarEvent) => {
    if (!accessToken) return;
    setConfirmDialog({
      title: 'Delete Calendar Event?',
      description: 'This permanently removes the event from your Google Calendar.',
      details: [
        `Event: ${ev.summary || '(Untitled event)'}`,
        `When: ${formatDateTimeShort(ev.start?.dateTime || ev.start?.date)}`,
      ],
      confirmLabel: 'Delete Event',
      destructive: true,
      onConfirm: async () => {
        await deleteCalendarEvent(accessToken, selectedCalendarId, ev.id);
        setBannerSuccess('Event removed from Google Calendar.');
        await refreshCalendar(accessToken, selectedCalendarId);
      },
    });
  };

  const requestCreateSpreadsheet = () => {
    if (!accessToken) return;
    const title = newSheetTitle.trim() || 'GoConnect Workforce Export';
    const { headers, rows, tabTitle, label } = exportPayload;

    setConfirmDialog({
      title: 'Create New Google Spreadsheet?',
      description: `This will create a new spreadsheet in your Google Drive and populate ${rows.length} ${label} row(s).`,
      details: [
        `Spreadsheet Name: ${title}`,
        `Tab Name: ${tabTitle}`,
        `Rows to Write: ${rows.length} (+ header row)`,
      ],
      confirmLabel: 'Confirm & Create Sheet',
      onConfirm: async () => {
        const res = await createSpreadsheetWithRows(accessToken, title, tabTitle, headers, rows);
        setSelectedSheetId(res.spreadsheetId);
        setBannerSuccess(`Created Google Sheet "${title}" with ${res.rowCount} rows.`);
        await refreshSheets(accessToken);
      },
    });
  };

  const requestAppendToSheet = () => {
    if (!accessToken || !selectedSheetId || !selectedTabTitle) return;
    const sheetName =
      spreadsheets.find((s) => s.id === selectedSheetId)?.name || 'Selected Spreadsheet';
    const { headers, rows, label } = exportPayload;
    const payloadRows = sheetPreviewRows.length === 0 ? [headers, ...rows] : rows;

    setConfirmDialog({
      title: 'Append Rows to Existing Spreadsheet?',
      description: `This will modify "${sheetName}" by appending GoConnect ${label} data.`,
      details: [
        `Target Spreadsheet: ${sheetName}`,
        `Target Sheet Tab: ${selectedTabTitle}`,
        `Rows to Append: ${payloadRows.length}`,
      ],
      confirmLabel: 'Confirm & Append Rows',
      onConfirm: async () => {
        const count = await appendRowsToSheet(
          accessToken,
          selectedSheetId,
          selectedTabTitle,
          payloadRows
        );
        setBannerSuccess(`Appended ${count} rows to "${sheetName}" (${selectedTabTitle}).`);
        await loadSelectedSheetData(accessToken, selectedSheetId, selectedTabTitle);
      },
    });
  };

  const requestUploadSummaryToDrive = () => {
    if (!accessToken) return;
    const fileName = uploadTitle.trim() || `GoConnect_Report_${Date.now()}.txt`;
    const content = buildDriveSummaryContent();

    setConfirmDialog({
      title: 'Save GoConnect Report to Google Drive?',
      description: 'This will upload a new text summary file to your Google Drive.',
      details: [
        `File Name: ${fileName}`,
        `Content Size: ${content.length} characters`,
      ],
      confirmLabel: 'Confirm & Upload to Drive',
      onConfirm: async () => {
        await uploadTextFileToDrive(accessToken, fileName, content, 'text/plain');
        setBannerSuccess(`Uploaded "${fileName}" to Google Drive.`);
        await refreshDrive(accessToken);
      },
    });
  };

  const requestDeleteDriveFile = (file: WorkspaceDriveFile) => {
    if (!accessToken) return;
    setConfirmDialog({
      title: 'Delete File from Google Drive?',
      description: 'Are you sure you want to delete this file from Google Drive? This action cannot be undone.',
      details: [`File: ${file.name}`, `Type: ${file.mimeType}`],
      confirmLabel: 'Delete File',
      destructive: true,
      onConfirm: async () => {
        await deleteDriveFile(accessToken, file.id);
        setBannerSuccess(`Deleted "${file.name}" from Google Drive.`);
        await refreshDrive(accessToken);
      },
    });
  };

  const requestSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    const to = composeTo.trim();
    const subject = composeSubject.trim();
    const body = composeBody.trim();
    if (!to.includes('@') || !subject || !body) {
      setBannerError('Enter a valid recipient email address, subject, and message body.');
      return;
    }

    setConfirmDialog({
      title: 'Send Email via Gmail?',
      description: 'Review recipient and message before sending from your connected Gmail account.',
      details: [`To: ${to}`, `Subject: ${subject}`, `Preview: ${body.slice(0, 140)}${body.length > 140 ? '…' : ''}`],
      confirmLabel: 'Confirm & Send Email',
      onConfirm: async () => {
        await sendGmailMessage(accessToken, { to, subject, body });
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        setBannerSuccess(`Email sent to ${to} via Gmail.`);
        await refreshGmail(accessToken);
      },
    });
  };

  const requestTrashEmail = (msg: WorkspaceGmailSummary) => {
    if (!accessToken) return;
    setConfirmDialog({
      title: 'Move Email to Gmail Trash?',
      description: 'This moves the selected email message to your Gmail Trash.',
      details: [`Subject: ${msg.subject}`, `From: ${msg.from}`],
      confirmLabel: 'Move to Trash',
      destructive: true,
      onConfirm: async () => {
        await trashGmailMessage(accessToken, msg.id);
        if (selectedEmail?.id === msg.id) {
          setSelectedEmail(null);
        }
        setBannerSuccess(`Moved "${msg.subject}" to Gmail Trash.`);
        await refreshGmail(accessToken);
      },
    });
  };

  const handleOpenEmail = async (msg: WorkspaceGmailSummary) => {
    if (!accessToken) return;
    try {
      const full = await getGmailMessageDetail(accessToken, msg.id);
      setSelectedEmail(full);
    } catch (err) {
      handleApiError(err);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmDialog || executingConfirm) return;
    setExecutingConfirm(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      await confirmDialog.onConfirm();
      setConfirmDialog(null);
    } catch (err) {
      setConfirmDialog(null);
      handleApiError(err);
    } finally {
      setExecutingConfirm(false);
    }
  };

  // ==========================================================================
  // Unconnected Gate: Official Sign-in with Google button to obtain OAuth Token
  // ==========================================================================
  if (!accessToken) {
    return (
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 sm:p-8 max-w-2xl mx-auto text-center space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 max-w-sm mx-auto">
          {[
            { label: 'Calendar', Icon: Calendar },
            { label: 'Sheets', Icon: FileSpreadsheet },
            { label: 'Drive', Icon: FolderOpen },
            { label: 'Gmail', Icon: Mail },
          ].map(({ label, Icon }) => (
            <div
              key={label}
              className="p-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl flex flex-col items-center gap-1.5"
            >
              <Icon className="w-5 h-5 text-[var(--blue-text)]" />
              <span className="text-[11px] font-semibold text-[var(--text)]">{label}</span>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <h2 className="font-display text-xl font-bold text-[var(--text)]">
            Connect Google Workspace to GoConnect
          </h2>
          <p className="text-sm text-[var(--text-muted)] max-w-lg mx-auto">
            Authorize Google Calendar, Sheets, Drive, and Gmail to schedule shift interviews, sync
            workforce rosters to spreadsheets, save trade documents, and email applicants directly.
          </p>
        </div>

        {bannerError && (
          <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-xs text-[var(--danger)] text-left">
            {bannerError}
          </div>
        )}

        <div className="flex flex-col items-center gap-2.5">
          <button
            type="button"
            onClick={handleConnectGoogle}
            disabled={connecting}
            className="inline-flex items-center justify-center gap-3 px-5 py-2.5 bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg shadow-sm text-sm font-semibold text-[var(--text)] transition-colors disabled:opacity-60"
          >
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="w-5 h-5 block shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{connecting ? 'Connecting Google Account...' : 'Sign in with Google'}</span>
          </button>
          <p className="text-[11px] text-[var(--text-muted)]">
            Session access is kept in memory only and cleared automatically when you sign out or reload.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Workspace Toolbar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[var(--surface-2)] rounded-lg">
          {(
            [
              { id: 'calendar', label: 'Google Calendar', Icon: Calendar },
              { id: 'sheets', label: 'Google Sheets', Icon: FileSpreadsheet },
              { id: 'drive', label: 'Google Drive', Icon: FolderOpen },
              { id: 'gmail', label: 'Gmail', Icon: Mail },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSection(id);
                setBannerError(null);
              }}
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

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (section === 'calendar') refreshCalendar(accessToken, selectedCalendarId);
              if (section === 'sheets') refreshSheets(accessToken);
              if (section === 'drive') refreshDrive(accessToken);
              if (section === 'gmail') refreshGmail(accessToken);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleConnectGoogle}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--blue-text)] border border-[var(--blue-text)]/35 bg-[var(--blue-tint)] hover:brightness-105 rounded-lg"
          >
            Switch Google Account
          </button>
        </div>
      </div>

      {bannerError && (
        <div className="p-3.5 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-xl text-xs text-[var(--danger)] flex items-center justify-between gap-3">
          <span>{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="font-semibold text-[var(--danger)] underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {bannerSuccess && (
        <div className="p-3.5 bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded-xl text-xs text-[var(--green-text)] flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {bannerSuccess}
          </span>
          <button
            type="button"
            onClick={() => setBannerSuccess(null)}
            className="font-semibold text-[var(--green-text)] underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 1. Google Calendar                                                   */}
      {/* ==================================================================== */}
      {section === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={requestScheduleEvent}
            className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-display text-base font-bold text-[var(--text)] inline-flex items-center gap-2">
                <Plus className="w-4 h-4 text-[var(--blue-text)]" />
                Schedule Interview / Shift
              </h3>
            </div>

            {applications.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  Quick-Fill from GoConnect Application
                </label>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const app = applications.find((a) => a.id === e.target.value);
                    if (!app) return;
                    setEventTitle(`Interview: ${app.candidateName} — ${app.jobTitle}`);
                    setEventNotes(
                      `Company: ${app.companyName}\nTrade: ${app.candidateTrade}\nStatus: ${app.status}`
                    );
                  }}
                  className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="">Select application to pre-fill...</option>
                  {applications.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.candidateName} · {a.jobTitle} ({a.companyName})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">Calendar</label>
              <select
                value={selectedCalendarId}
                onChange={(e) => setSelectedCalendarId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                {calendars.length === 0 ? (
                  <option value="primary">Primary Calendar</option>
                ) : (
                  calendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.summary} {c.primary ? '(Primary)' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                Event Title
              </label>
              <input
                type="text"
                required
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="e.g. Trade Test & Interview — CNC Operator"
                className="w-full px-3 py-2 text-sm bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">Start</label>
                <input
                  type="time"
                  required
                  value={eventStartTime}
                  onChange={(e) => setEventStartTime(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">End</label>
                <input
                  type="time"
                  required
                  value={eventEndTime}
                  onChange={(e) => setEventEndTime(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  Location / Site
                </label>
                <input
                  type="text"
                  value={eventLocation}
                  onChange={(e) => setEventLocation(e.target.value)}
                  placeholder="Plant Gate / City"
                  className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  Guest Email (Optional)
                </label>
                <input
                  type="email"
                  value={eventAttendeeEmail}
                  onChange={(e) => setEventAttendeeEmail(e.target.value)}
                  placeholder="candidate@example.com"
                  className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">Notes</label>
              <textarea
                rows={2}
                value={eventNotes}
                onChange={(e) => setEventNotes(e.target.value)}
                placeholder="Bring original trade certificates & safety shoes..."
                className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg transition-colors"
            >
              Create Calendar Event
            </button>
          </form>

          <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                Upcoming Events ({events.length})
              </h3>
              {loadingCalendar && <Loader2 className="w-4 h-4 text-[var(--blue-text)] animate-spin" />}
            </div>

            {loadingCalendar && events.length === 0 ? (
              <div className="p-8 text-center text-sm text-[var(--text-muted)]">Loading calendar events...</div>
            ) : events.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Calendar className="w-8 h-8 text-[var(--text-muted)] mx-auto opacity-60" />
                <p className="text-sm font-medium text-[var(--text)]">No upcoming events found</p>
                <p className="text-xs text-[var(--text-muted)]">
                  Schedule an interview or shift orientation using the form on the left.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] max-h-[540px] overflow-y-auto">
                {events.map((ev) => (
                  <div key={ev.id} className="p-4 flex items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-semibold text-[var(--text)] truncate">
                        {ev.summary || '(Untitled Event)'}
                      </p>
                      <p className="text-xs text-[var(--blue-text)] font-medium">
                        {formatDateTimeShort(ev.start?.dateTime || ev.start?.date)}
                      </p>
                      {ev.location && (
                        <p className="text-xs text-[var(--text-muted)] truncate">Site: {ev.location}</p>
                      )}
                      {ev.description && (
                        <p className="text-xs text-[var(--text-muted)] line-clamp-2">{ev.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {ev.htmlLink && (
                        <a
                          href={ev.htmlLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 text-[var(--text-muted)] hover:text-[var(--blue-text)] border border-[var(--border)] rounded-lg"
                          title="Open in Google Calendar"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => requestDeleteEvent(ev)}
                        className="p-1.5 text-[var(--danger)] hover:bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg"
                        title="Delete Event"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 2. Google Sheets                                                     */}
      {/* ==================================================================== */}
      {section === 'sheets' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Export / Sync Card */}
            <div className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <h3 className="font-display text-base font-bold text-[var(--text)] border-b border-[var(--border)] pb-3">
                Sync GoConnect Data to Google Sheets
              </h3>

              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  GoConnect Dataset
                </label>
                <select
                  value={datasetToSync}
                  onChange={(e) => setDatasetToSync(e.target.value as SyncDatasetKey)}
                  className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                >
                  <option value="applications">
                    Applicant Pipeline ({applications.length} rows)
                  </option>
                  <option value="jobs">Open Job Postings ({jobs.length} rows)</option>
                  {role !== 'candidate' && (
                    <option value="resumes">Candidate Digital Resumes ({resumes.length} rows)</option>
                  )}
                  {role === 'admin' && (
                    <option value="employers">Employer Registry ({employers.length} rows)</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                  New Spreadsheet Title
                </label>
                <input
                  type="text"
                  value={newSheetTitle}
                  onChange={(e) => setNewSheetTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={requestCreateSpreadsheet}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create New Sheet
                </button>
                <button
                  type="button"
                  disabled={!selectedSheetId || !selectedTabTitle}
                  onClick={requestAppendToSheet}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 hover:brightness-105 disabled:opacity-50 rounded-lg"
                >
                  <Table2 className="w-3.5 h-3.5" />
                  Append to Selected
                </button>
              </div>
            </div>

            {/* Existing Spreadsheets Browser & Tab Preview */}
            <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
                <h3 className="font-display text-base font-bold text-[var(--text)]">
                  Spreadsheet Viewer
                </h3>
                {loadingSheets && <Loader2 className="w-4 h-4 text-[var(--blue-text)] animate-spin" />}
              </div>

              {spreadsheets.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)] py-8 text-center">
                  No Google Spreadsheets found in your Drive yet. Create one from the export panel.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                        Select Spreadsheet
                      </label>
                      <select
                        value={selectedSheetId}
                        onChange={(e) => {
                          setSelectedSheetId(e.target.value);
                          loadSelectedSheetData(accessToken, e.target.value);
                        }}
                        className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      >
                        {spreadsheets.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                        Select Sheet Tab
                      </label>
                      <select
                        value={selectedTabTitle}
                        onChange={(e) => {
                          setSelectedTabTitle(e.target.value);
                          loadSelectedSheetData(accessToken, selectedSheetId, e.target.value);
                        }}
                        className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
                      >
                        {sheetTabs.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {spreadsheets.find((s) => s.id === selectedSheetId)?.webViewLink && (
                    <a
                      href={spreadsheets.find((s) => s.id === selectedSheetId)?.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--blue-text)] hover:underline"
                    >
                      Open in Google Sheets <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}

                  <div className="border border-[var(--border)] rounded-lg gc-table-scroll max-h-72">
                    {sheetPreviewRows.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)] p-4 text-center">
                        This tab currently has no rows.
                      </p>
                    ) : (
                      <table className="w-full text-left border-collapse text-xs">
                        <tbody>
                          {sheetPreviewRows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={rIdx === 0 ? 'bg-[var(--surface-2)] font-semibold text-[var(--text)]' : 'border-t border-[var(--border)] text-[var(--text)]'}
                            >
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="px-3 py-2 whitespace-nowrap">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 3. Google Drive                                                      */}
      {/* ==================================================================== */}
      {section === 'drive' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4 h-fit">
            <h3 className="font-display text-base font-bold text-[var(--text)] border-b border-[var(--border)] pb-3 inline-flex items-center gap-2 w-full">
              <Upload className="w-4 h-4 text-[var(--blue-text)]" />
              Save GoConnect Summary to Drive
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Back up your Digital Resume card or current GoConnect hiring pipeline summary directly
              as a text document inside Google Drive.
            </p>
            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">File Name</label>
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={requestUploadSummaryToDrive}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Report to Google Drive
            </button>
          </div>

          <div className="lg:col-span-8 bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
            <div className="p-4 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                Recent Google Drive Files ({driveFiles.length})
              </h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  refreshDrive(accessToken, driveSearch);
                }}
                className="flex items-center gap-2"
              >
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={driveSearch}
                    onChange={(e) => setDriveSearch(e.target.value)}
                    placeholder="Search file name..."
                    className="pl-8 pr-3 py-1.5 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                >
                  Search
                </button>
              </form>
            </div>

            {loadingDrive ? (
              <div className="p-8 text-center text-sm text-[var(--text-muted)]">Loading Drive files...</div>
            ) : driveFiles.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <FolderOpen className="w-8 h-8 text-[var(--text-muted)] mx-auto opacity-60" />
                <p className="text-sm text-[var(--text-muted)]">No Drive files matched your search.</p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] max-h-[520px] overflow-y-auto">
                {driveFiles.map((file) => (
                  <div key={file.id} className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="w-4 h-4 text-[var(--blue-text)] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--text)] truncate">{file.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {formatBytes(file.size)} · Modified{' '}
                          {formatDateTimeShort(file.modifiedTime)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {file.webViewLink && (
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[var(--blue-text)] border border-[var(--blue-text)]/35 rounded-lg hover:bg-[var(--blue-tint)]"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => requestDeleteDriveFile(file)}
                        className="p-1.5 text-[var(--danger)] hover:bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg"
                        title="Delete File"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 4. Gmail                                                             */}
      {/* ==================================================================== */}
      {section === 'gmail' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={requestSendEmail}
            className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4 h-fit"
          >
            <h3 className="font-display text-base font-bold text-[var(--text)] border-b border-[var(--border)] pb-3 inline-flex items-center gap-2 w-full">
              <Send className="w-4 h-4 text-[var(--blue-text)]" />
              Compose Hiring Email via Gmail
            </h3>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">
                Quick Template
              </label>
              <select
                defaultValue=""
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'interview') {
                    setComposeSubject('GoConnect Interview Invitation — Trade Assessment');
                    setComposeBody(
                      'Hello,\n\nWe reviewed your GoConnect Digital Resume and would like to invite you for an on-site trade assessment and shift interview.\n\nPlease bring your ID and trade certificates.\n\nRegards,\n' +
                        userName
                    );
                  } else if (val === 'offer') {
                    setComposeSubject('GoConnect Offer Confirmation & Shift Onboarding');
                    setComposeBody(
                      'Hello,\n\nCongratulations! Your shift placement is confirmed on GoConnect with 30-day replacement protection.\n\nPlease reply with your joining confirmation.\n\nRegards,\n' +
                        userName
                    );
                  } else if (val === 'application') {
                    setComposeSubject('Application Follow-Up — GoConnect Verified Candidate');
                    setComposeBody(
                      'Hello,\n\nI applied via GoConnect and am available for an immediate trade assessment.\n\nRegards,\n' +
                        userName
                    );
                  }
                }}
                className="w-full px-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
              >
                <option value="">Choose a hiring email template...</option>
                <option value="interview">Interview Invitation (Employer)</option>
                <option value="offer">Shift Offer Confirmation (Employer)</option>
                <option value="application">Application Follow-Up (Candidate)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">To</label>
              <input
                type="email"
                required
                value={composeTo}
                onChange={(e) => setComposeTo(e.target.value)}
                placeholder="recipient@example.com"
                className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">Subject</label>
              <input
                type="text"
                required
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder="Interview Call — Electrician Day Shift"
                className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text)] mb-1">Message</label>
              <textarea
                rows={5}
                required
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                placeholder="Write your email message..."
                className="w-full px-3 py-2 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
              />
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
            >
              <Send className="w-3.5 h-3.5" />
              Send Email via Gmail
            </button>
          </form>

          <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden flex flex-col">
            <div className="p-4 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="font-display text-base font-bold text-[var(--text)]">
                Recent Gmail Messages ({gmailMessages.length})
              </h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  refreshGmail(accessToken, gmailQuery);
                }}
                className="flex items-center gap-2"
              >
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={gmailQuery}
                    onChange={(e) => setGmailQuery(e.target.value)}
                    placeholder="Search mailbox..."
                    className="pl-8 pr-3 py-1.5 text-xs bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                >
                  Search
                </button>
              </form>
            </div>

            {selectedEmail && (
              <div className="p-4 bg-[var(--blue-tint)] border-b border-[var(--blue-text)]/35 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-[var(--text)]">{selectedEmail.subject}</p>
                    <p className="text-xs text-[var(--text-muted)]">From: {selectedEmail.from}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedEmail(null)}
                    className="text-xs font-semibold text-[var(--blue-text)] hover:underline"
                  >
                    Close
                  </button>
                </div>
                <pre className="text-xs text-[var(--text)] whitespace-pre-wrap font-sans bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3 max-h-48 overflow-y-auto">
                  {selectedEmail.bodyText || selectedEmail.snippet}
                </pre>
              </div>
            )}

            {loadingGmail ? (
              <div className="p-8 text-center text-sm text-[var(--text-muted)]">Loading Gmail inbox...</div>
            ) : gmailMessages.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Mail className="w-8 h-8 text-[var(--text-muted)] mx-auto opacity-60" />
                <p className="text-sm text-[var(--text-muted)]">No Gmail messages matched your query.</p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] max-h-[500px] overflow-y-auto">
                {gmailMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className="p-4 flex items-start justify-between gap-3 hover:bg-[var(--surface-2)]/60"
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenEmail(msg)}
                      className="text-left min-w-0 flex-1 space-y-1"
                    >
                      <p className="text-sm font-semibold text-[var(--text)] truncate">{msg.subject}</p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">{msg.from}</p>
                      <p className="text-xs text-[var(--text-muted)] line-clamp-1">{msg.snippet}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => requestTrashEmail(msg)}
                      className="p-1.5 text-[var(--danger)] hover:bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg shrink-0"
                      title="Move to Trash"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* Mandatory Explicit User Confirmation Modal                           */}
      {/* ==================================================================== */}
      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl max-w-md w-full p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  confirmDialog.destructive ? 'bg-[var(--danger-tint)] text-[var(--danger)]' : 'bg-[var(--blue-tint)] text-[var(--blue-text)]'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-[var(--text)]">
                  {confirmDialog.title}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">{confirmDialog.description}</p>
              </div>
            </div>

            {confirmDialog.details.length > 0 && (
              <ul className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg p-3 space-y-1 text-xs text-[var(--text)]">
                {confirmDialog.details.map((line, idx) => (
                  <li key={idx} className="break-words">
                    {line}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={executingConfirm}
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executingConfirm}
                onClick={executeConfirmedAction}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg disabled:opacity-60 ${
                  confirmDialog.destructive
                    ? 'bg-red-700 hover:bg-red-800 text-white'
                    : 'bg-[var(--blue-fill)] hover:brightness-110 text-[var(--on-blue)]'
                }`}
              >
                {executingConfirm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
