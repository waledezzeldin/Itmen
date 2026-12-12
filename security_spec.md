# Itmen (اطمّن) Security Specification & Payload-First TDD

## 1. Data Invariants

1. **PII Isolation**: Phone numbers and emails live only in `/users/{uid}/private/info`, strictly readable/writable by the owning user (`request.auth.uid == uid`) or verified Admin (`waled.ezzeldin@gmail.com` / `/admins/{uid}`).
2. **Care-Circle Master Gate**: Access to any clinical subcollection under `/subjects/{subjectUid}` by a doctor or relative requires an active link document at deterministic path `/links/{subjectUid}_{memberUid}_{type}` with `status == 'active'`. Revocation (`status == 'revoked'`) immediately cuts off access.
3. **Relative Clinical Blindness (REL-04)**: Trusted relatives can NEVER read `/subjects/{subjectUid}`, `/checkins`, `/messages`, `/alerts`, or `/summaries`. They can only read appointment dates, submit/read their own `/relativeReports`, and view sanitized non-clinical notices in `/relativeAlerts`.
4. **Admin Clinical Blindness (SRS §2.2)**: Admins can manage `/doctors`, `/clinics`, `/platformConfig`, `/metrics`, and `/auditLog`, but have NO read access to `/subjects/{subjectUid}/checkins`, `/messages`, or `/relativeReports`.
5. **Doctor Verification Gate (AUTH-03)**: Doctors cannot self-verify (`status: 'verified'`). Creation forces `status == 'pending'`; only Admin can approve or reject.
6. **Temporal & Immutable Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time` (via `serverTimestamp()`). Ownership IDs (`uid`, `subjectUid`, `relativeUid`, `createdAt`) are immutable after creation.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target | Attack Vector | Expected Result |
|---|--------|---------------|-----------------|
| 1 | `users/{uid}` | Shadow Update adding `isDoctor: true, doctorStatus: 'verified'` | `PERMISSION_DENIED` |
| 2 | `users/{uid}/private/info` | Non-owner authenticated user attempting `get` | `PERMISSION_DENIED` |
| 3 | `doctors/{uid}` | Doctor registering with `status: 'verified'` | `PERMISSION_DENIED` |
| 4 | `doctors/{uid}` | Doctor updating own pending profile to `status: 'verified'` | `PERMISSION_DENIED` |
| 5 | `subjects/{id}/checkins/{date}` | Active relative attempting `get` or `list` | `PERMISSION_DENIED` |
| 6 | `subjects/{id}/messages/{msg}` | Doctor attempting `list` when `consent.shareChatWithDoctor == false` | `PERMISSION_DENIED` |
| 7 | `subjects/{id}/relativeReports/{r}` | Subject attempting `list` when `viewReportContentBySubject == false` | `PERMISSION_DENIED` |
| 8 | `subjects/{id}/checkins/{date}` | Client injecting 1MB string in `freeText` (`> 2000` chars) | `PERMISSION_DENIED` |
| 9 | `links/{id}` | Revoked link trying to transition back from `status: 'revoked'` to `'active'` | `PERMISSION_DENIED` |
| 10 | `subjects/{id}` | Unverified email token spoofing admin email (`email_verified: false`) | `PERMISSION_DENIED` |
| 11 | `subjects/{id}/alerts/{a}` | Client supplying backdated `createdAt` instead of `request.time` | `PERMISSION_DENIED` |
| 12 | `invites/{code}` | Malicious >128 char path ID injection (`isValidId` guard) | `PERMISSION_DENIED` |
| 13 | `subscriptionPlans/{plan}` | Non-admin user creating or altering pricing/duration | `PERMISSION_DENIED` |
| 14 | `patientSubscriptions/{uid}` | Patient self-creating `status: 'active'` or extending `expiresAt` | `PERMISSION_DENIED` |
| 15 | `payments/{payment}` | Patient submitting `status: 'paid'` or tampering with `amount` != plan price | `PERMISSION_DENIED` |
| 16 | `payments/{payment}` | Patient or doctor reading another patient's payment record | `PERMISSION_DENIED` |
| 17 | `links/{uid}_{uid}_{type}` | User attempting to add themselves as their own relative or doctor | `PERMISSION_DENIED` |
| 18 | `invites/{code}` | Invite creator attempting to accept their own invite code (`creatorUid == auth.uid`) | `PERMISSION_DENIED` |
| 19 | `platformConfig/{country}` | Non-admin attempting to modify `trialDays` or safety numbers | `PERMISSION_DENIED` |

## 3. Billing, Trial & Self-Link Invariants

- **Tamper-Proof Trial Anchor**: Every user's trial starts from server-stamped immutable `users/{uid}.createdAt` (`request.time`) and uses Admin-configured `trialDays` (`0..90` days) from `/platformConfig/{country}` before mandating subscription.
- **Patient-Only Billing**: Patients submit pending payment requests strictly pinned to an active Admin-defined `/subscriptionPlans/{planId}` (`amount`, `durationMonths`, `currency` must match server-stored plan document). Only verified Admins can transition a payment to `paid`/`rejected`/`refunded` or write `/patientSubscriptions/{subjectUid}`.
- **No Self-Linking**: Both `/links/{linkId}` (`subjectUid != memberUid`) and `/invites/{code}` (`creatorUid != request.auth.uid`) reject self-add attempts at the database rule layer.
- **Unified Interface for Relatives**: Relatives use the exact same regular user interface (`PatientPortal` supporting segment) with zero separate relative portal; relative access remains functional for safety alerts and pre-session support even without a patient tracking subscription.
- **Doctor >10 Free Tier**: Derived strictly from active `/links` (`type == 'doctor' && status == 'active'`), keeping Admin blind to clinical check-ins, notes, and relative reports.
- **Safety Always Free**: Emergency numbers, Help Sheet (`S12`), and Safety Screen (`S20`) are never gated behind trial expiry or payment status.

## 4. Emulator Test Runner (`firestore.rules.test.ts` Specification)

All adversarial payloads above must be verified against the ruleset so that every unauthorized read, shadow field, type mismatch, size overflow, unverified email claim, revoked-link access, self-link attempt, and payment tampering attempt returns `PERMISSION_DENIED`.

