import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { BadgeCheck, Star, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { FIELD_LIMITS, sanitizeString, validateLength } from '../lib/validation';
import { JobApplication, UserRole } from '../types/hiring';

interface RatingReviewModalProps {
  application: JobApplication;
  reviewerId: string;
  reviewerName: string;
  reviewerRole: UserRole;
  onClose: () => void;
  onSubmitted: () => void;
}

function StarPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm font-medium text-[var(--text)]">{label}</span>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((score) => (
          <button
            key={score}
            type="button"
            onClick={() => onChange(score)}
            aria-label={`${label} ${score} out of 5`}
            className="p-1 rounded hover:bg-[var(--surface-2)] transition-colors"
          >
            <Star
              className={`w-5 h-5 ${
                score <= value ? 'text-[var(--amber)] fill-[var(--amber)]' : 'text-[var(--text-muted)] opacity-45'
              }`}
            />
          </button>
        ))}
      </div>
    </div>
  );
}

export function RatingReviewModal({
  application,
  reviewerId,
  reviewerName,
  reviewerRole,
  onClose,
  onSubmitted,
}: RatingReviewModalProps) {
  const [rating, setRating] = useState(5);
  const [punctualityRating, setPunctualityRating] = useState(5);
  const [skillOrWorkplaceRating, setSkillOrWorkplaceRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targetId = reviewerRole === 'employer' ? application.candidateId : application.employerId;
  const targetRole: UserRole = reviewerRole === 'employer' ? 'candidate' : 'employer';
  const targetName =
    reviewerRole === 'employer' ? application.candidateName : application.companyName;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateLength(
      comment,
      'Review feedback',
      FIELD_LIMITS.reviewComment.min,
      FIELD_LIMITS.reviewComment.max
    );
    if (err) {
      setError(err);
      return;
    }

    setError(null);
    setSubmitting(true);
    const reviewId = `${application.id}_${reviewerId}`;

    try {
      await setDoc(doc(db, 'reviews', reviewId), {
        applicationId: application.id,
        reviewerId,
        reviewerName: sanitizeString(reviewerName, FIELD_LIMITS.displayName.max),
        reviewerRole,
        targetId,
        targetRole,
        targetName: sanitizeString(targetName, FIELD_LIMITS.companyName.max),
        rating,
        punctualityRating,
        skillOrWorkplaceRating,
        comment: sanitizeString(comment, FIELD_LIMITS.reviewComment.max),
        verifiedHire: true,
        createdAt: serverTimestamp(),
      });
      onSubmitted();
    } catch (errCause) {
      handleFirestoreError(errCause, OperationType.WRITE, `reviews/${reviewId}`);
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
              Rate & Review {targetName}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 inline-flex items-center gap-1.5">
              <BadgeCheck className="w-3.5 h-3.5 text-[var(--green-text)]" />
              Verified Placement · {application.jobTitle}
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

          <div className="space-y-3 p-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-lg">
            <StarPicker label="Overall Experience" value={rating} onChange={setRating} />
            <StarPicker
              label={reviewerRole === 'employer' ? 'Shift Punctuality' : 'On-Time Wage Payment'}
              value={punctualityRating}
              onChange={setPunctualityRating}
            />
            <StarPicker
              label={
                reviewerRole === 'employer'
                  ? 'Trade Skill & Safety'
                  : 'Workplace Safety & Respect'
              }
              value={skillOrWorkplaceRating}
              onChange={setSkillOrWorkplaceRating}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
              Written Review (visible to build hiring trust)
            </label>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              required
              placeholder={
                reviewerRole === 'employer'
                  ? 'Share shift reliability, equipment handling, and teamwork...'
                  : 'Share working conditions, safety gear availability, and supervisor support...'
              }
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
              {submitting ? 'Submitting...' : 'Submit Verified Review'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
