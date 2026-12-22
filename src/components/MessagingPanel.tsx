import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { MessageSquare, Send } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { FIELD_LIMITS, sanitizeString } from '../lib/validation';
import { ActiveWorkspaceRole, ChatMessage, MessageThread } from '../types/hiring';

interface MessagingPanelProps {
  currentUserId: string;
  currentUserName: string;
  currentRole: ActiveWorkspaceRole;
  selectedThreadId: string | null;
  onSelectThread: (threadId: string) => void;
}

export function MessagingPanel({
  currentUserId,
  currentUserName,
  currentRole,
  selectedThreadId,
  onSelectThread,
}: MessagingPanelProps) {
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!currentUserId) return;
    const field = currentRole === 'employer' ? 'employerId' : 'candidateId';
    const q =
      currentRole === 'admin'
        ? query(collection(db, 'threads'), limit(40))
        : query(collection(db, 'threads'), where(field, '==', currentUserId), limit(40));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() }) as MessageThread
        );
        list.sort((a, b) => {
          const tA = a.updatedAt?.toMillis?.() ?? 0;
          const tB = b.updatedAt?.toMillis?.() ?? 0;
          return tB - tA;
        });
        setThreads(list);
        if (!selectedThreadId && list.length > 0) {
          onSelectThread(list[0].id);
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'threads')
    );

    return unsubscribe;
  }, [currentUserId, currentRole, selectedThreadId, onSelectThread]);

  useEffect(() => {
    if (!selectedThreadId) {
      setMessages([]);
      return;
    }
    const msgPath = `threads/${selectedThreadId}/messages`;
    const q = query(collection(db, msgPath), orderBy('createdAt', 'asc'), limit(50));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setMessages(
          snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as ChatMessage)
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, msgPath)
    );
    return unsubscribe;
  }, [selectedThreadId]);

  const activeThread = threads.find((t) => t.id === selectedThreadId) ?? null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !draft.trim() || sending) return;
    const cleanText = sanitizeString(draft, FIELD_LIMITS.messageText.max);
    if (!cleanText) return;

    setSending(true);
    try {
      await addDoc(collection(db, 'threads', activeThread.id, 'messages'), {
        senderId: currentUserId,
        senderName: sanitizeString(currentUserName, FIELD_LIMITS.displayName.max),
        senderRole: currentRole,
        text: cleanText,
        createdAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'threads', activeThread.id), {
        lastMessage: cleanText.slice(0, 280),
        lastSenderId: currentUserId,
        updatedAt: serverTimestamp(),
      });
      setDraft('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `threads/${activeThread.id}/messages`);
    } finally {
      setSending(false);
    }
  };

  if (threads.length === 0) {
    return (
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-10 text-center space-y-2">
        <MessageSquare className="w-8 h-8 text-[var(--text-muted)] mx-auto opacity-60" />
        <h3 className="font-display text-base font-semibold text-[var(--text)]">
          No conversations yet
        </h3>
        <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
          {currentRole === 'employer'
            ? 'Open any applicant row or candidate digital resume and click Message to start a shift inquiry.'
            : 'Click Message Employer on any submitted application to coordinate interview times or shift details.'}
        </p>
      </div>
    );
  }

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
      <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[var(--border)] divide-y divide-[var(--border)] max-h-56 lg:max-h-[520px] overflow-y-auto">
        <div className="px-4 py-3 bg-[var(--surface-2)] border-b border-[var(--border)]">
          <h3 className="text-xs font-semibold text-[var(--text-muted)]">
            Active Threads ({threads.length})
          </h3>
        </div>
        {threads.map((thread) => {
          const isActive = thread.id === activeThread?.id;
          const counterpart =
            currentRole === 'employer'
              ? thread.candidateName
              : currentRole === 'candidate'
                ? thread.employerName
                : `${thread.employerName} ↔ ${thread.candidateName}`;

          return (
            <button
              key={thread.id}
              type="button"
              onClick={() => onSelectThread(thread.id)}
              className={`w-full text-left px-4 py-3.5 transition-colors ${
                isActive ? 'bg-[var(--blue-tint)]' : 'hover:bg-[var(--surface-2)]/60'
              }`}
            >
              <p className="text-sm font-semibold text-[var(--text)] truncate">{counterpart}</p>
              <p className="text-xs text-[var(--blue-text)] truncate mt-0.5">{thread.jobTitle}</p>
              <p className="text-xs text-[var(--text-muted)] truncate mt-1">
                {thread.lastMessage || 'Thread opened'}
              </p>
            </button>
          );
        })}
      </div>

      <div className="lg:col-span-8 flex flex-col justify-between bg-[var(--bg)]">
        {activeThread ? (
          <>
            <div className="px-3.5 sm:px-5 py-3.5 bg-[var(--surface)] border-b border-[var(--border)] flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h4 className="font-display text-sm font-bold text-[var(--text)] truncate">
                  {currentRole === 'employer'
                    ? activeThread.candidateName
                    : activeThread.employerName}
                </h4>
                <p className="text-xs text-[var(--text-muted)] truncate">
                  Position: {activeThread.jobTitle}
                </p>
              </div>
            </div>

            <div className="flex-1 p-3.5 sm:p-5 space-y-3 max-h-[380px] overflow-y-auto">
              {messages.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-8">
                  Send a message below to begin coordinating shifts or interviews.
                </p>
              ) : (
                messages.map((msg) => {
                  const mine = msg.senderId === currentUserId;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[78%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                          mine
                            ? 'bg-[var(--blue-fill)] text-[var(--on-blue)]'
                            : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text)]'
                        }`}
                      >
                        <p>{msg.text}</p>
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)] mt-1 px-1">
                        {msg.senderName}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={handleSend}
              className="p-3.5 bg-[var(--surface)] border-t border-[var(--border)] flex items-center gap-2.5"
            >
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Write a message about shift timings, wage, or interview..."
                maxLength={FIELD_LIMITS.messageText.max}
                className="flex-1 px-3.5 py-2 text-sm bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                Send
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-sm text-[var(--text-muted)]">
            Select a thread on the left to view messages.
          </div>
        )}
      </div>
    </div>
  );
}
