import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { ShieldCheck, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { FIELD_LIMITS, sanitizeString, validateLength } from '../lib/validation';
import { JobApplication, ReplacementReason } from '../types/hiring';

interface ReplacementClaimModalProps {
  application: JobApplication;
  onClose: () => void;
  onSubmitted: () => void;
}

export function ReplacementClaimModal({
  application,
  onClose,
  onSubmitted,
}: ReplacementClaimModalProps) {
  const [reason, setReason] = useState<ReplacementReason>('early_attrition');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateLength(
      details,
      'Replacement details',
      FIELD_LIMITS.replacementDetails.min,
      FIELD_LIMITS.replacementDetails.max
    );
    if (err) {
      setError(err);
      return;
    }

    setError(null);
    setSubmitting(true);
    const claimId = `rep_${application.id}`;

    try {
      await setDoc(doc(db, 'replacements', claimId), {
        applicationId: application.id,
        jobId: application.jobId,
        jobTitle: application.jobTitle,
        employerId: application.employerId,
        companyName: application.companyName,
        originalCandidateId: application.candidateId,
        originalCandidateName: application.candidateName,
        reason,
        details: sanitizeString(details, FIELD_LIMITS.replacementDetails.max),
        replacementFee: 0,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'applications', application.id), {
        status: 'replacement_requested',
        updatedAt: serverTimestamp(),
      });

      onSubmitted();
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `replacements/${claimId}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-xl max-w-lg w-full max-h-[92dvh] overflow-y-auto pb-[env(safe-area-inset-bottom)] shadow-xl">
        <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--text)]">
              Request Free-of-Cost Replacement
            </h2>
            <p className="text-xs text-[var(--blue-text)] mt-0.5 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--blue-text)]" />
              30-Day Guarantee · Replacement Fee: ₹0
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded-lg hover:bg-[var(--surface-2)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="p-3 bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg text-sm text-[var(--danger)]">
              {error}
            </div>
          )}

          <div className="p-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg text-xs space-y-1">
            <p className="font-semibold text-[var(--text)]">
              Placement: {application.candidateName} ({application.candidateTrade})
            </p>
            <p className="text-[var(--text-muted)]">Role: {application.jobTitle}</p>
            <p className="font-mono font-semibold text-[var(--green-text)] pt-1">
              Replacement Cost: ₹0 (Covered under 30-Day Policy)
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
              Reason for Replacement Claim
            </label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as ReplacementReason)}
              className="w-full px-3.5 py-2.5 text-sm border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)] focus:outline-none focus:border-[var(--blue-text)]"
            >
              <option value="no_show">No-Show on Joining Date</option>
              <option value="early_attrition">Left Within First 30 Days</option>
              <option value="skill_mismatch">Trade Skill Mismatch on Floor</option>
              <option value="safety_compliance">Safety / Compliance Violation</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
              Shift & Replacement Requirement Notes
            </label>
            <textarea
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              required
              placeholder="Explain what happened and specify shift start date needed for the replacement worker..."
              className="w-full px-3.5 py-2.5 text-sm bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] rounded-lg hover:bg-[var(--surface-2)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 disabled:opacity-60 rounded-lg"
            >
              {submitting ? 'Filing Claim...' : 'Submit ₹0 Replacement Claim'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
