# Security Specification — GoConnect Workforce Platform

## 1. Data Invariants
1. **No Self-Assigned Admin or Verification Badges**: Users may register as `'candidate'` or `'employer'` in `/users/{userId}`, never `'admin'`. Candidate `verifiedBadge` must start as `'unverified'` or `'pending'` (never `'verified'`), and employer `verifiedEmployer` must start as `false`. Only verified administrators (`isAdmin()`) may approve verification badges.
2. **PII Isolation, Masked Public Previews & Paid CV Unlock Gate**: Full legal name (`fullName`), email, phone, WhatsApp, exact street address, and resume PDF URL are isolated inside `/users/{userId}/private/{docId}` and are strictly readable only by `isOwner(userId)`, `isAdmin()`, or an employer who holds a valid unlock record at `/unlocks/${request.auth.uid}_${userId}`. Public `/resumes/{candidateId}` and `/applications/{applicationId}` previews expose only server-generated `maskedName` (e.g. `Ra••• K••••`) and neighborhood/city.
11. **Admin-Only Match Breakdown**: Factor-by-factor match calculations live in `/matchDebug/{applicationId}`, readable only by `isAdmin()`, while `/applications/{applicationId}` stores only the single overall `matchScore` percentage.
3. **Paid Access Gating for Job Publishing**: Unpaid employers may save job posts with `status == 'draft'`. Creating or publishing a job with `status in ['open', 'paused']` requires `isAdmin()` or an active `/entitlements/{employerId}` record (`status == 'active' && jobPostsRemaining > 0 && expiresAt > request.time`).
4. **Daily Unlock Rate Limit & Immutable Credit Ledger**: Candidate unlocks (`/unlocks/${employerId}_${candidateId}`) enforce deterministic doc IDs, `employerId == request.auth.uid`, and daily unlock caps (`unlocksTodayCount <= 25` on `/entitlements/{employerId}`). Credit ledger entries in `/creditLedger` are append-only (`allow update, delete: if false`) and non-admins cannot write `'admin_credit'` or `'admin_debit'` entries.
5. **Referential Integrity on Applications & Replacements**: An application in `/applications/{applicationId}` cannot be created unless the referenced `jobId` exists in `/jobs` and `employerId` matches the job's owner. A replacement claim in `/replacements/{claimId}` cannot be created unless the referenced `applicationId` exists, belongs to `request.auth.uid`, has status `'hired'`, and sets `replacementFee == 0`.
6. **Master Gate on Messaging Subcollection**: Messages in `/threads/{threadId}/messages/{messageId}` validate parent thread membership via `get(/databases/$(database)/documents/threads/$(threadId))` ensuring `senderId == request.auth.uid` and caller is either `employerId` or `candidateId` (or `isAdmin()`).
7. **Terminal State Locking**: Applications with terminal statuses (`'rejected'`, `'replaced'`) and replacement claims with terminal statuses (`'fulfilled'`, `'declined'`) cannot be mutated by non-admin clients.
8. **Strict Server Timestamps**: All `createdAt` and `updatedAt` fields must equal `request.time`.
9. **Admin Role-Based Access Control (RBAC)**: Admins carry an `adminRole` (`'super_admin'`, `'support_agent'`, or `'finance'`). Support operations (`tickets`, `ticketMessages`) require `isSupportAdmin()`, financial operations (`plans`, `coupons`, admin `refunds`, admin `creditLedger` adjustments, custom plans, hiring brief quotes) require `isFinanceAdmin()`, and campaign/segment publishing or admin role assignment requires `isSuperAdmin()`. All admin mutations must be logged to append-only `/auditLog/{logId}` (`allow update, delete: if false`).
10. **Starter Tier vs Blaze Cloud Functions Note**: On Firebase Starter (Spark) tier, authenticated checkout settlement uses owner-scoped validated Firestore writes (`orders`, `payments`, `entitlements`, `invoices`) plus hardened rules. When upgraded to Blaze, restrict `orders`, `payments`, `entitlements`, and `creditLedger` writes exclusively to Cloud Functions.

## 2. The "Dirty Dozen+" Attack Payloads
1. **Self-Admin Escalation**: Creating `/users/attackerUid` with `{ role: "admin" }` -> `PERMISSION_DENIED`.
2. **Self-Verified Badge Spoofing**: Creating `/resumes/attackerUid` with `{ verifiedBadge: "verified" }` -> `PERMISSION_DENIED`.
3. **Employer Verification Spoofing**: Updating `/employers/emp1` to set `{ verifiedEmployer: true }` as non-admin -> `PERMISSION_DENIED`.
4. **PII Blanket Read Without Unlock**: Reading `/users/victimUid/private/info` as an employer without `/unlocks/${employerUid}_${victimUid}` -> `PERMISSION_DENIED`.
5. **Unpaid Open Job Publish**: Creating `/jobs/job1` with `{ status: "open" }` without an active entitlement (`jobPostsRemaining > 0`) -> `PERMISSION_DENIED`.
6. **Shadow / Ghost Field Injection**: Updating `/jobs/job1` with an extra undeclared field `{ priorityBoost: true }` -> `PERMISSION_DENIED`.
7. **Email Spoofing Attack**: Accessing admin actions with `request.auth.token.email == "bharadwajaryan1408@gmail.com"` when `email_verified == false` -> `PERMISSION_DENIED`.
8. **Orphaned Application Injection**: Creating `/applications/app1` pointing to a non-existent `jobId: "fake_job_999"` -> `PERMISSION_DENIED`.
9. **Employer Impersonation on Job Post**: Creating `/jobs/jobX` with `employerId: "otherEmployer"` -> `PERMISSION_DENIED`.
10. **Paid Replacement Fee Tampering**: Creating `/replacements/rep1` with `replacementFee: 500` instead of `0` -> `PERMISSION_DENIED`.
11. **Thread Intrusion**: Posting a message to `/threads/emp1_cand1/messages/m1` by `intruderUid` who is neither `emp1` nor `cand1` -> `PERMISSION_DENIED`.
12. **Terminal State Bypass**: Updating an application whose existing `status == "replaced"` back to `"hired"` as employer -> `PERMISSION_DENIED`.
13. **Cross-Role Admin Privilege Tampering**: A `support_agent` refunding `/payments/pay1` or a `finance` agent mutating `/tickets/tkt1` or `/campaigns/cmp1` -> `PERMISSION_DENIED`.
14. **Audit Log / Credit Ledger Tampering**: Updating or deleting `/auditLog/log1` or `/creditLedger/led1` as any user -> `PERMISSION_DENIED`.
15. **Self-Granting Admin Credit**: Employer creating `/creditLedger/ledX` with `{ entryType: "admin_credit" }` -> `PERMISSION_DENIED`.
16. **Unlock ID Spoofing**: Creating `/unlocks/otherEmp_cand1` as `emp1` -> `PERMISSION_DENIED`.
