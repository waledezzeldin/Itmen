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

## 3. Emulator Test Runner (`firestore.rules.test.ts` Specification)

All 12 adversarial payloads above must be verified against the ruleset so that every unauthorized read, shadow field, type mismatch, size overflow, unverified email claim, and revoked-link access returns `PERMISSION_DENIED`.
