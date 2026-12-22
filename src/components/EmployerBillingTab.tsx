import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Coins,
  Download,
  FileText,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  downloadGstInvoiceHtml,
  getDaysUntilExpiry,
  isEntitlementActive,
} from '../lib/billingService';
import { DAILY_UNLOCK_LIMIT } from '../lib/paymentGateway';
import {
  CreditLedgerEntry,
  EmployerEntitlement,
  GstInvoice,
  PaymentRecord,
} from '../types/hiring';

interface EmployerBillingTabProps {
  entitlement: EmployerEntitlement | null;
  payments: PaymentRecord[];
  invoices: GstInvoice[];
  creditLedger: CreditLedgerEntry[];
  onGoToPlans: () => void;
  onRetryPayment: (payment: PaymentRecord) => void;
  onGetHelp?: (errorMsg: string, source: string) => void;
}

function PaymentStatusChip({ status }: { status: PaymentRecord['status'] }) {
  if (status === 'paid') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-[var(--green-tint)] text-[var(--green-text)] border border-[var(--green-text)]/30 rounded">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        PAID
      </span>
    );
  }
  if (status === 'refunded') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-[var(--blue-tint)] text-[var(--blue-text)] border border-[var(--blue-text)]/30 rounded">
        <RotateCcw className="w-3 h-3" aria-hidden="true" />
        REFUNDED
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-[var(--danger-tint)] text-[var(--danger)] border border-[var(--danger)]/35 rounded">
        <AlertCircle className="w-3 h-3" aria-hidden="true" />
        FAILED
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-[var(--amber-tint)] text-[var(--amber)] border border-[var(--amber)]/35 rounded">
      <Clock className="w-3 h-3" aria-hidden="true" />
      PENDING
    </span>
  );
}

export function EmployerBillingTab({
  entitlement,
  payments,
  invoices,
  creditLedger,
  onGoToPlans,
  onRetryPayment,
  onGetHelp,
}: EmployerBillingTabProps) {
  const active = isEntitlementActive(entitlement);
  const daysLeft = getDaysUntilExpiry(entitlement);
  const isExpiringSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 5;
  const isLowCredits =
    entitlement !== null &&
    ((entitlement.creditsBalance > 0 && entitlement.creditsBalance < 100) ||
      (active && entitlement.cvUnlocksRemaining <= 2));

  const todayStr = new Date().toISOString().slice(0, 10);
  const unlocksToday =
    entitlement?.dailyUnlockDate === todayStr ? entitlement.unlocksTodayCount : 0;

  return (
    <div className="space-y-6">
      {/* Reminders */}
      {isExpiringSoon && (
        <div className="p-4 bg-[var(--amber-tint)] border border-[var(--amber)]/35 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-[var(--text)]">
            <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong>Plan expires in {daysLeft} day{daysLeft === 1 ? '' : 's'}:</strong> Renew
              early to keep your open job posts live without interruption.
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToPlans}
            className="px-4 py-2 min-h-[44px] text-xs font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg shrink-0"
          >
            Renew Plan
          </button>
        </div>
      )}

      {isLowCredits && (
        <div className="p-4 bg-[var(--blue-tint)] border border-[var(--blue-text)]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-[var(--text)]">
            <Coins className="w-4 h-4 text-[var(--blue-text)] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong>Low CV Credits Alert:</strong> You have ₹
              {entitlement?.creditsBalance ?? 0} wallet credits and{' '}
              {entitlement?.cvUnlocksRemaining ?? 0} bundle unlocks remaining.
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToPlans}
            className="px-4 py-2 min-h-[44px] text-xs font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg shrink-0"
          >
            Add Credits
          </button>
        </div>
      )}

      {/* Current Plan & Credits Summary */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div>
            <p className="text-xs text-[var(--text-muted)]">Current Plan &amp; Access</p>
            <h2 className="font-display text-lg font-bold text-[var(--text)]">
              {entitlement?.activePlanName || 'Free Preview (Unpaid)'}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {active && entitlement?.expiresAt?.toDate
                ? `Valid until ${entitlement.expiresAt.toDate().toLocaleDateString('en-IN')}`
                : 'No active time-bound bundle'}
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToPlans}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[44px] text-sm font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-xl"
          >
            Renew or Upgrade
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-3.5 bg-[var(--surface-2)] rounded-xl border border-[var(--border)]">
            <p className="text-xs text-[var(--text-muted)]">Job Posts Left</p>
            <p className="font-mono text-xl font-bold text-[var(--text)] tabular-nums mt-1">
              {active ? entitlement?.jobPostsRemaining ?? 0 : 0}
            </p>
          </div>
          <div className="p-3.5 bg-[var(--surface-2)] rounded-xl border border-[var(--border)]">
            <p className="text-xs text-[var(--text-muted)]">Bundle CV Unlocks</p>
            <p className="font-mono text-xl font-bold text-[var(--text)] tabular-nums mt-1">
              {active ? entitlement?.cvUnlocksRemaining ?? 0 : 0}
            </p>
          </div>
          <div className="p-3.5 bg-[var(--surface-2)] rounded-xl border border-[var(--border)]">
            <p className="text-xs text-[var(--text-muted)]">Wallet Credits</p>
            <p className="font-mono text-xl font-bold text-[var(--green-text)] tabular-nums mt-1">
              ₹{(entitlement?.creditsBalance ?? 0).toLocaleString('en-IN')}
            </p>
          </div>
          <div className="p-3.5 bg-[var(--surface-2)] rounded-xl border border-[var(--border)]">
            <p className="text-xs text-[var(--text-muted)]">GoConnect Assurance</p>
            <div className="mt-1.5 flex items-center gap-1.5 text-xs font-bold">
              {entitlement?.assuranceActive ? (
                <span className="text-[var(--green-text)] inline-flex items-center gap-1">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  30-Day Active
                </span>
              ) : (
                <span className="text-[var(--text-muted)]">Not Enrolled</span>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-1 font-mono tabular-nums">
              Daily unlocks: {unlocksToday}/{DAILY_UNLOCK_LIMIT}
            </p>
          </div>
        </div>
      </div>

      {/* GST Invoices */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-[var(--text)] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[var(--blue-text)]" aria-hidden="true" />
            GST Tax Invoices ({invoices.length})
          </h3>
        </div>
        {invoices.length === 0 ? (
          <p className="p-6 text-xs text-[var(--text-muted)] text-center">
            No GST invoices issued yet. Invoices appear automatically after any successful payment.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {invoices.map((inv) => (
              <div
                key={inv.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="font-mono font-bold text-[var(--text)]">{inv.invoiceNumber}</div>
                  <div className="text-[var(--text-muted)]">
                    {inv.itemName} · Base ₹{inv.subtotalInr.toLocaleString('en-IN')} + GST ₹
                    {inv.gstTotalInr.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono font-bold text-[var(--text)] tabular-nums">
                    ₹{inv.grandTotalInr.toLocaleString('en-IN')}
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadGstInvoiceHtml(inv)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-[var(--blue-text)] bg-[var(--blue-tint)] hover:brightness-95 border border-[var(--blue-text)]/30 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Download Invoice
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Transaction History & Credit Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border)]">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">
              Transaction History ({payments.length})
            </h3>
          </div>
          {payments.length === 0 ? (
            <p className="p-6 text-xs text-[var(--text-muted)] text-center">No payments recorded yet.</p>
          ) : (
            <div className="divide-y divide-[var(--border)] max-h-80 overflow-y-auto">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-semibold text-[var(--text)] truncate">{p.planName}</div>
                    <div className="flex flex-wrap items-center gap-2 text-[var(--text-muted)] font-mono">
                      <span>{p.invoiceNumber} · {p.method.toUpperCase()}</span>
                      <PaymentStatusChip status={p.status} />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-bold text-[var(--text)] tabular-nums">
                      ₹{p.amountInr.toLocaleString('en-IN')}
                    </span>
                    {(p.status === 'failed' || p.status === 'pending') && (
                      <button
                        type="button"
                        onClick={() => onRetryPayment(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-bold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:brightness-110 rounded-lg"
                      >
                        <RefreshCw className="w-3 h-3" aria-hidden="true" />
                        Retry
                      </button>
                    )}
                    {p.status === 'failed' && onGetHelp && (
                      <button
                        type="button"
                        onClick={() =>
                          onGetHelp(
                            `Payment failed for ${p.planName} (${p.invoiceNumber}, ₹${p.amountInr})`,
                            'Billing & Plans'
                          )
                        }
                        className="text-xs font-bold underline text-[var(--text-muted)] hover:text-[var(--blue-text)] cursor-pointer"
                      >
                        Get help
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border)]">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">
              Credit Wallet Ledger ({creditLedger.length})
            </h3>
          </div>
          {creditLedger.length === 0 ? (
            <p className="p-6 text-xs text-[var(--text-muted)] text-center">
              No credit additions or CV unlock debits yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)] max-h-80 overflow-y-auto">
              {creditLedger.map((entry) => (
                <div
                  key={entry.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text)] truncate">{entry.reason}</div>
                    <div className="text-[11px] text-[var(--text-muted)] capitalize">
                      {entry.entryType.replace(/_/g, ' ')} · Balance after: ₹
                      {entry.balanceAfterInr.toLocaleString('en-IN')}
                    </div>
                  </div>
                  <span
                    className={`font-mono font-bold tabular-nums shrink-0 ${
                      entry.creditsDelta >= 0 ? 'text-[var(--green-text)]' : 'text-[var(--text)]'
                    }`}
                  >
                    {entry.creditsDelta >= 0 ? `+₹${entry.creditsDelta}` : `-₹${Math.abs(entry.creditsDelta)}`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
