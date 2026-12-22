import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ArrowRight, Bell, Check, CheckCheck, Megaphone } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { AppNotification } from '../types/hiring';

export function useUserNotifications(userId: string) {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  useEffect(() => {
    if (!userId) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('recipientId', '==', userId),
        limit(30)
      ),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() }) as AppNotification
        );
        list.sort(
          (a, b) =>
            (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
        );
        setNotifications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );
    return () => unsub();
  }, [userId]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  return { notifications, unreadCount };
}

export function CampaignUnreadBanner({
  notifications,
  onOpenMessages,
}: {
  notifications: AppNotification[];
  onOpenMessages: () => void;
}) {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0) return null;

  const latest = unread[0];
  return (
    <div className="bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <Bell className="w-4 h-4 text-[var(--blue-text)] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-xs font-bold text-[var(--text)]">
            {unread.length} unread platform notice{unread.length === 1 ? '' : 's'}
          </p>
          <p className="text-xs text-[var(--text-muted)] truncate">{latest.subject}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpenMessages}
        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg shrink-0"
      >
        Read Notice{unread.length === 1 ? '' : 's'}
        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

interface CampaignInboxSectionProps {
  notifications: AppNotification[];
  onNavigateTab?: (tab: string) => void;
}

export function CampaignInboxSection({
  notifications,
  onNavigateTab,
}: CampaignInboxSectionProps) {
  const [markingAll, setMarkingAll] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleMarkRead = async (notif: AppNotification) => {
    if (notif.read) return;
    try {
      await updateDoc(doc(db, 'notifications', notif.id), {
        read: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notif.id}`);
    }
  };

  const handleClickCta = async (notif: AppNotification) => {
    try {
      const wasClicked = notif.clicked;
      await updateDoc(doc(db, 'notifications', notif.id), {
        read: true,
        clicked: true,
        updatedAt: serverTimestamp(),
      });

      if (!wasClicked && notif.campaignId && !notif.campaignId.startsWith('test_')) {
        try {
          await updateDoc(doc(db, 'campaigns', notif.campaignId), {
            clickedCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Ignore if campaign document was deleted
        }
      }

      if (onNavigateTab && notif.ctaTab) {
        onNavigateTab(notif.ctaTab);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notif.id}`);
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    setMarkingAll(true);
    try {
      await Promise.all(
        unread.map((n) =>
          updateDoc(doc(db, 'notifications', n.id), {
            read: true,
            updatedAt: serverTimestamp(),
          })
        )
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'notifications');
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
          <h3 className="font-display text-sm font-bold text-[var(--text)]">
            Platform Notices &amp; Offers
          </h3>
          {unreadCount > 0 && (
            <span className="px-2 py-0.5 text-[11px] font-bold bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/30 rounded-md tabular-nums">
              {unreadCount} new
            </span>
          )}
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            disabled={markingAll}
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-[var(--text)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
          >
            <CheckCheck className="w-3.5 h-3.5 text-[var(--green-text)]" aria-hidden="true" />
            {markingAll ? 'Marking...' : 'Mark All Read'}
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="p-6 text-center text-xs text-[var(--text-muted)]">
          No platform notices or announcements yet.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)] max-h-80 overflow-y-auto">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                n.channel === 'email'
                  ? 'always-light'
                  : n.read
                    ? 'bg-[var(--surface)]'
                    : 'bg-[var(--blue-tint)]'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {!n.read && (
                    <span className="w-2 h-2 rounded-full bg-[var(--blue-text)] shrink-0" aria-hidden="true" />
                  )}
                  <span className="text-xs font-bold text-[var(--text)]">{n.subject}</span>
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold uppercase bg-[var(--surface-2)] text-[var(--text-muted)] rounded">
                    {n.channel.replace('_', '-')}
                  </span>
                </div>
                <p className="text-xs text-[var(--text)] leading-relaxed whitespace-pre-line">
                  {n.body}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                  {n.campaignName} ·{' '}
                  {n.createdAt?.toDate
                    ? n.createdAt.toDate().toLocaleString('en-IN')
                    : 'Just now'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => handleMarkRead(n)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-[var(--text)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Mark Read
                  </button>
                )}
                {n.ctaLabel && (
                  <button
                    type="button"
                    onClick={() => handleClickCta(n)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                  >
                    {n.ctaLabel}
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
