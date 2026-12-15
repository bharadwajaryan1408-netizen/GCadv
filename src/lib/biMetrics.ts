import { VerificationRequest, WagePeriod } from '../types/hiring';

export const MIN_VALID_MONTHLY_WAGE = 5000;
export const MAX_VALID_MONTHLY_WAGE = 150000;

export function toMonthlyEquivalent(amount: number, period: WagePeriod): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return period === 'hourly' ? Math.round(amount * 8 * 26) : Math.round(amount);
}

export function toDailyEquivalent(amount: number, period: WagePeriod): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return period === 'hourly' ? Math.round(amount * 8) : Math.round(amount / 26);
}

export function isValidMonthlyWage(monthlyAmount: number): boolean {
  return (
    Number.isFinite(monthlyAmount) &&
    monthlyAmount >= MIN_VALID_MONTHLY_WAGE &&
    monthlyAmount <= MAX_VALID_MONTHLY_WAGE
  );
}

export function computeMedian(values: number[]): number | null {
  const clean = values
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  if (clean.length % 2 === 1) {
    return Math.round(clean[mid]);
  }
  return Math.round((clean[mid - 1] + clean[mid]) / 2);
}

/**
 * Shared predicate for actionable pending KYC verifications across KPI cards,
 * Verification Queue, and Admin sidebar badge.
 */
export function isPendingVerification(req: VerificationRequest): boolean {
  return (
    req.status === 'pending' &&
    typeof req.documentReference === 'string' &&
    req.documentReference.trim().length > 0 &&
    typeof req.issuingAuthority === 'string' &&
    req.issuingAuthority.trim().length > 0
  );
}

export function pluralize(count: number, singular: string, plural?: string): string {
  const label = count === 1 ? singular : plural ?? `${singular}s`;
  return `${count} ${label}`;
}
