<!-- SRS -->

# Software requirements specification

AI care-circle app for mental health follow-up: daily check-ins by an AI agent, a linked doctor, trusted relatives who report before each session, and an operations console.

Version 0.1 · December 2026 · Working name: **Itmen** (placeholder) · Priority tags: MVP needed for the January 2027 competition submission, Later for the commercial release, Safety safety-critical, must have automated tests.

Care circle: one user, one doctor, up to three relatives (R1–R3). Every link is invited, accepted, confirmed and revocable. The same user can be a relative in other circles.

## 1. Introduction

### 1.1 Purpose

This document specifies the requirements for a mobile and web system that follows people living with a mental health condition between clinical visits. An AI agent asks each user up to five short questions a day, tracks mood, thoughts and recovery, lets the user talk more if they wish, and shares structured data with the user's doctor. Trusted relatives, chosen by the user, give an observer report before each session and receive alerts when there is a risk to life.

### 1.2 Scope

In scope: the user mobile app, the web app (doctor, relative and admin areas), the backend and agent, notifications, and administration. Out of scope for the MVP: wearables and passive sensors, EMR integration, payments in app, therapy content.

### 1.3 Definitions

| Term | Meaning |
| --- | --- |
| User | Any registered person. Every user has their own tracking. Roles such as "subject", "doctor" and "relative" belong to a link, not to the account (except doctor verification and admin). |
| Subject | The user whose wellbeing is tracked within a given link. |
| Care circle | A subject plus their linked doctor (max 1 in MVP) and trusted relatives (max 3). |
| Link | A consented, revocable relationship between a subject and a member, carrying a type and permissions. |
| Check-in | The daily set of up to 5 questions asked by the agent. |
| Relative report | An observer questionnaire answered by a relative before a scheduled session, or an ad-hoc concern report. |
| Risk level | 0 none, 1 yellow, 2 orange, 3 red. |
| Protocol | A doctor-selected set of question modules and risk rules for a subject. |

### 1.4 References

PHQ-2/9, GAD-2/7, ASRM, C-SSRS screener (licensing and validated Arabic versions to be confirmed by the clinical consultant). ISO 14971, IEC 62304. Egypt PDPL Law 151/2020 and its 2025 Executive Regulations; UAE Federal Law 2/2019 and Ministerial Resolution 51/2021; KSA PDPL and SFDA digital health guidance (MDS-G027).

## 2. Overall description

### 2.1 System context

```
[User mobile app: Expo / React Native] ─┐
[Web app: Next.js  /doctor /family /admin] ─┼─► Firebase Auth ─► Cloud Firestore (me-central2)
                                         │                   ▲
[Relative SMS / WhatsApp link] ──────────┘                   │
                                   Cloud Functions (TypeScript): agent, risk engine,
                                   scheduler, notifications ──► LLM API (de-identified)
                                                            ──► FCM / Expo push, SMS / WhatsApp
```

### 2.2 User classes

| Class | Description | Interface |
| --- | --- | --- |
| User (subject) | Tracks themself, links a doctor and relatives, controls consent. | Mobile app |
| User (as relative) | Answers pre-session reports and concern reports for subjects who linked them; receives alerts. | Mobile app tab, or web page via secure link without installing |
| Doctor | Verified clinician; reviews linked subjects, sets protocols and appointments, handles alerts, reads relative reports. | Web |
| Admin | Internal team: super\_admin, ops, support, finance, clinical\_reviewer. No access to clinical content by default. | Web |

### 2.3 Constraints

- Languages: Arabic (RTL, Egyptian and Gulf phrasing) and English from day one.
- Health data residency: KSA data in KSA; UAE production data in the UAE; Egypt per PDPC licence. Data access goes through one repository layer so the backend can be swapped per country.
- The LLM never receives names, phone numbers or other direct identifiers.
- The system is not an emergency service and must say so at onboarding and on every safety screen.

### 2.4 Assumptions

- Users have a smartphone; relatives may only have WhatsApp or SMS.
- Doctors use a desktop or tablet browser.
- The clinical consultant approves all question banks and risk thresholds before use with real users.

## 3. Care-circle and linking model

- Every account is a user with their own tracking. A person can be a subject in their own circle and a relative in other people's circles at the same time.
- A subject adds a doctor or a relative with the same flow: generate invite code / QR / link → invitee signs in and accepts → subject confirms. Either side can revoke at any time.
- A doctor link becomes active only if the doctor account is verified by admin.
- Relative reports about a subject go to the subject's doctor only. The subject knows reports exist; content visibility to the subject is off by default and can be enabled by the doctor with the subject's agreement.
- Without a linked doctor, relatives receive risk alerts only; no opinion reports are collected.
- Mutual links (two users who are each other's relative) are independent in each direction; neither sees what the other wrote.

## 4. Functional requirements

### 4.1 Accounts and authentication (AUTH)

| ID | Requirement | Priority |
| --- | --- | --- |
| AUTH-01 | Users register and sign in with phone number + one-time code. | MVP |
| AUTH-02 | Doctors and admins sign in with email + password + mandatory second factor. | MVP |
| AUTH-03 | A doctor registers with name, licence number, issuing authority, country and clinic; status stays "pending" until admin verification. | MVP |
| AUTH-04 | Roles and admin sub-roles are stored as custom claims and enforced server-side. | MVP |
| AUTH-05 | Optional app lock with device biometrics / PIN. | Later |
| AUTH-06 | Users can delete their account; data is deleted or anonymised per retention policy. | MVP |

### 4.2 Linking and care circle (LINK)

| ID | Requirement | Priority |
| --- | --- | --- |
| LINK-01 | A subject can generate an invite (6-character code, QR and share link) of type doctor or relative; invites expire after 72 hours and are single-use. | MVP |
| LINK-02 | A doctor can also generate an invite for a new patient; the patient accepting it creates the same link. | MVP |
| LINK-03 | A relative without the app opens the link on the web, verifies by phone code and accepts; the account is created automatically. | MVP |
| LINK-04 | The subject confirms each accepted invite before the link becomes active, and sees the member's name and phone. | MVP |
| LINK-05 | Limits: 1 doctor and 3 relatives per subject in MVP. | MVP |
| LINK-06 | Each link carries permissions: receiveAlerts, submitReports, viewReportContentBySubject. | MVP |
| LINK-07 | Subject or member can revoke a link; the doctor can suspend a relative's reporting. Revocation takes effect immediately and is logged. | MVP |
| LINK-08 | The app shows two areas: "My tracking" and "People I support". | MVP |
| LINK-09 | Multiple doctors per subject (e.g. psychiatrist + therapist). | Later |

### 4.3 Consent (CONS)

| ID | Requirement | Priority |
| --- | --- | --- |
| CONS-01 | Onboarding shows a plain-language consent screen covering: what is collected, who sees it, AI use, that the app is not an emergency service, and the right to withdraw. | MVP |
| CONS-02 | Separate, explicit consents: share check-ins with doctor; share free chat with doctor; relatives may receive alerts; relatives may report to doctor. | MVP |
| CONS-03 | Consents are versioned; a new version requires re-consent before further data sharing. | MVP |
| CONS-04 | A subject can view and change all consents in Settings at any time. | MVP |

### 4.4 Daily check-in (CHK)

| ID | Requirement | Priority |
| --- | --- | --- |
| CHK-01 | The user picks a daily check-in time; a reminder push is sent at that time and once more 3 hours later if not done. | MVP |
| CHK-02 | Each check-in asks at most 5 questions, takes under 2 minutes, and can be completed by taps alone. | MVP |
| CHK-03 | Questions come from the subject's protocol; the agent selects them using recent data (section 5). | MVP |
| CHK-04 | Users without a doctor get the default "daily mood" protocol (mood, energy, sleep hours, anxiety, one open question). | MVP |
| CHK-05 | Scores are computed deterministically from the validated items, never by the LLM. | Safety |
| CHK-06 | Missed check-ins are recorded; 3 consecutive missed days raise a yellow flag to the doctor. | MVP |
| CHK-07 | The user sees their own trends (7 / 30 / 90 days). | MVP |

### 4.5 Free conversation (CHAT)

| ID | Requirement | Priority |
| --- | --- | --- |
| CHAT-01 | After a check-in, the user may continue talking; the agent listens, reflects and encourages. | MVP |
| CHAT-02 | The agent does not diagnose, change or suggest medication doses, or present itself as a therapist or human. | Safety |
| CHAT-03 | Every user message is passed through risk assessment before the reply is sent. | Safety |
| CHAT-04 | Daily message cap (configurable, default 40) with a kind closing message. | MVP |
| CHAT-05 | Chat text is encrypted at rest; the doctor sees a summary and, only with consent, the full text. | MVP |
| CHAT-06 | Voice messages with transcription. | Later |

### 4.6 Risk assessment and alerts (RISK / ALRT)

| ID | Requirement | Priority |
| --- | --- | --- |
| RISK-01 | A deterministic rule engine evaluates every check-in, chat message and relative report against the protocol's rules and returns level 0–3 with reasons. | Safety |
| RISK-02 | The LLM gives an independent second assessment of free text; the final level is the maximum of rules and LLM. The LLM can raise, never lower, a level. | Safety |
| RISK-03 | A positive answer to C-SSRS screener items on intent or plan, or explicit self-harm statements, is always level 3. | Safety |
| RISK-04 | If the LLM call fails or times out (8 s), the rule-engine result stands and the message is queued for re-assessment; the user is never blocked. | Safety |
| ALRT-01 | Yellow: shown on the doctor dashboard. Orange: push + email to doctor the same day; agent brings next check-in forward. Red: safety screen to the user immediately, push + SMS to doctor and all relatives with receiveAlerts. | Safety |
| ALRT-02 | Relative alert text contains no clinical detail: "[Name] may need support now. Please contact them. If in danger call [emergency number]." | MVP |
| ALRT-03 | Doctors acknowledge alerts; unacknowledged red alerts are re-sent after 15 min and shown to ops (without content) after 60 min. | Safety |
| ALRT-04 | Every alert records delivery status per channel and recipient. | MVP |
| ALRT-05 | Doctors can tune thresholds per subject within clinician-approved bounds. | Later |

### 4.7 Safety screen (SAFE)

| ID | Requirement | Priority |
| --- | --- | --- |
| SAFE-01 | Shown immediately on level 3, with no network dependency (content bundled in app and refreshed from config). | Safety |
| SAFE-02 | Contains: one-tap call to emergency number for the user's country, one-tap call to each relative, the national mental health hotline, and a short calming message. | Safety |
| SAFE-03 | Numbers per country are managed by admins in platformConfig and reviewed by the clinical reviewer. | MVP |
| SAFE-04 | A "Get help now" button is reachable from every screen of the app. | MVP |

### 4.8 Relative reports (REL)

| ID | Requirement | Priority |
| --- | --- | --- |
| REL-01 | When the doctor sets an appointment, the agent sends each relative with submitReports a link 48 hours before, with one reminder at 24 hours. | MVP |
| REL-02 | The pre-session report has 5–7 observer questions (sleep, mood swings, medication, daily functioning, worrying behaviour) and one open question; under 3 minutes. | MVP |
| REL-03 | A relative can submit a concern report at any time; the agent asks up to 2 clarifying questions and runs risk assessment. | MVP |
| REL-04 | Relatives never see the subject's check-ins, chat or scores. | Safety |
| REL-05 | Reports are hidden from the subject unless viewReportContentBySubject is true. | MVP |
| REL-06 | Caregiver guidance content for relatives. | Later |

### 4.9 Doctor workspace (DOC / APPT / SUM)

| ID | Requirement | Priority |
| --- | --- | --- |
| DOC-01 | Patient list sorted by current risk level, then by last change; filters by level and missed check-ins. | MVP |
| DOC-02 | Patient view: trend charts per score, sleep, medication adherence, alert history, relative reports, chat summary. | MVP |
| DOC-03 | Doctor assigns protocol modules (mood, depression, anxiety, bipolar, risk) to each patient. | MVP |
| APPT-01 | Doctor records next appointment date/time per patient; this drives relative reports and the pre-visit summary. | MVP |
| SUM-01 | 24 hours before an appointment the agent generates a one-page summary: trends, key changes, alerts, relative input, and discrepancies between self-report and relative report. | MVP |
| SUM-02 | Summaries cite the data points they rely on; the doctor can open each one. | MVP |
| DOC-04 | Private clinical notes per patient. | Later |
| DOC-05 | Export a patient report as PDF. | Later |

### 4.10 Administration console (ADM)

| ID | Requirement | Priority |
| --- | --- | --- |
| ADM-01 | Verify or reject doctor accounts with licence evidence; log the decision. | MVP |
| ADM-02 | Operations view: alert delivery health, unacknowledged red alerts (no content), notification failures, LLM latency and cost. | MVP |
| ADM-03 | Manage platformConfig per country: emergency numbers, hotlines, consent version. | MVP |
| ADM-04 | Business view: clinics, doctors, active subjects, MRR, retention by country — aggregated and de-identified. | MVP basic |
| ADM-05 | Clinical reviewer manages versioned question banks and protocols; changes need approval before release. | Later |
| ADM-06 | Break-glass access to one subject's data requires a written reason, second approver, time limit and audit entry; the subject is notified. | Later |
| ADM-07 | Handle data subject requests: export and delete. | MVP |
| ADM-08 | Subscriptions, invoices and plans per clinic. | Later |

### 4.11 Localisation (I18N)

| ID | Requirement | Priority |
| --- | --- | --- |
| I18N-01 | Full Arabic RTL and English LTR across app and web; language switch in Settings. | MVP |
| I18N-02 | Agent speaks the user's chosen language and dialect (Egyptian, Gulf, Modern Standard Arabic, English). | MVP |
| I18N-03 | Validated scale items use the approved translation verbatim; only the framing sentence is rephrased by the agent. | Safety |

## 5. Agent specification

### 5.1 Goal

Keep an accurate daily picture of each subject's state with minimal burden, detect deterioration early, and get the right human involved at the right level.

### 5.2 Loop (per check-in, chat turn or relative report)

1. Load context (14 days, protocol, open alerts, next appointment).
2. Plan: choose questions or next step.
3. Converse and extract structured answers.
4. Score deterministically.
5. Assess risk: rules, then LLM; take the maximum.
6. Act: alert, safety screen, reschedule, summarise.
7. Log every tool call with inputs, outputs and model version.

### 5.3 Tools

```
get_patient_context(subject_id)                 -> 14-day data, protocol, alerts, appointment
select_questions(protocol, context)             -> ≤ 5 question ids (rules: bipolar module adds
                                                   mania items after 2 nights of short sleep)
score_assessment(answers)                       -> scores (deterministic)
assess_risk_rules(input)                        -> level 0..3 + reasons (deterministic)
assess_risk_llm(text, context)                  -> level 0..3 + reason (de-identified input)
show_safety_screen(subject_id)
notify_doctor(subject_id, level, reason)
notify_relatives(subject_id, level)             -> only links with receiveAlerts
schedule_next_checkin(subject_id, at)
request_relative_report(subject_id, appointment_id)
score_relative_report(report)
handle_relative_concern(subject_id, text)
write_summary(subject_id, period)               -> pre-visit summary with citations
```

### 5.4 Guardrails

- System prompt forbids diagnosis, medication advice, claims of being human, and promises of confidentiality the system cannot keep.
- Tool permissions are enforced in code; the LLM cannot notify anyone outside the subject's active links.
- De-identification: names and phone numbers are replaced by tokens before LLM calls and restored only in UI.
- Model, prompt and rule versions are stored with every decision for audit.
- Evaluation set of synthetic transcripts (incl. Arabic dialects and indirect risk language) must pass before any prompt or model change ships.

## 6. Data model (Firestore)

```
users/{uid}                  displayName, phone, locale, country, timezone,
                             isDoctor, doctorStatus, adminRole?
doctors/{uid}                licenceNo, authority, clinicId, verifiedBy, verifiedAt
clinics/{clinicId}           name, country, plan, status
links/{linkId}               subjectUid, memberUid, type: doctor|relative,
                             permissions{receiveAlerts, submitReports, viewReportContentBySubject},
                             status: pending|active|revoked|suspended, consentVersion, createdAt
invites/{code}               subjectUid|doctorUid, type, expiresAt, usedBy
subjects/{uid}               protocolIds[], checkinTime, consent{...}, nextAppointmentAt
  /checkins/{date}           answers[], scores{}, riskLevel, riskReasons[], missed
  /messages/{id}             role, textEnc, riskLevel
  /alerts/{id}               level, reasons[], source, createdAt, ackAt, deliveries[]
  /appointments/{id}         at, doctorUid, status
  /relativeReports/{id}      relativeUid, type: pre_session|concern, answers[], scores{},
                             riskLevel, submittedAt
  /summaries/{id}            period, text, citations[], discrepancies[], generatedAt
protocols/{id}               version, modules[], questions[], riskRules[], approvedBy
platformConfig/{country}     emergencyNumbers{}, hotlines{}, consentVersion
metrics/{date}               aggregated counts only
auditLog/{id}                actorUid, action, subjectUid?, reason?, at
agentLog/{id}                subjectUid, tool, input hash, output, model, promptVersion, at
```

## 7. Permissions matrix

| Data | Subject | Linked doctor | Linked relative | Admin |
| --- | --- | --- | --- | --- |
| Own check-ins, scores | Read / write | Read (consent) | None | None |
| Chat text | Read / write | Summary; full with consent | None | None |
| Alerts | Own red alerts | Read / ack | Alert message only | Delivery status only |
| Relative reports | Hidden by default | Read | Write own; read own | None |
| Appointments | Read | Read / write | Date only | None |
| Links, consents | Manage | Read own link | Read own link | None |
| Protocols | Read names | Assign | None | Clinical reviewer manages |
| Metrics, clinics, config | None | Own clinic | None | By sub-role |

Writes to scores, riskLevel, alerts, summaries and metrics are server-only (Cloud Functions). All reads of a subject's clinical data by a doctor are written to auditLog.

## 8. Non-functional requirements

| ID | Requirement |
| --- | --- |
| SEC-01 | TLS 1.2+ in transit; encryption at rest; chat and relative free text additionally field-encrypted with keys in a managed KMS. |
| SEC-02 | Firestore security rules with automated emulator tests covering every row of the permissions matrix. |
| SEC-03 | App Check on all clients; rate limits on invites and OTPs; invite codes not guessable (≥ 30 bits). |
| SEC-04 | Annual third-party penetration test; dependency scanning in CI. |
| PRIV-01 | Data minimisation: no location, contacts or media collected in MVP. |
| PRIV-02 | Retention: active data while account is active; deleted within 30 days of account deletion, except audit logs kept as required by law. |
| PERF-01 | Check-in screen interactive within 2 s on mid-range Android; agent reply p95 ≤ 6 s. |
| REL-NF-01 | Red alert dispatched within 60 s of the triggering input (p99); delivery retried across channels. |
| AVL-01 | 99.5% monthly availability for alerting path; safety screen works offline. |
| ACC-01 | WCAG 2.2 AA: 44 px touch targets, dynamic type, screen reader labels in both languages. |
| OBS-01 | Structured logs without clinical content; dashboards for alert latency, LLM errors, cost per active user. |
| MNT-01 | TypeScript monorepo: `apps/mobile`, `apps/web`, `functions`, `packages/shared` (types, scoring, risk rules) with ≥ 90% test coverage on shared. |
| PORT-01 | All data access behind a repository interface so the backend can run on an in-country cloud. |

## 9. Safety and compliance requirements

- Hazard analysis and risk file per ISO 14971 maintained from MVP; every Safety requirement maps to a hazard and a test.
- Software lifecycle documentation aligned with IEC 62304 (requirements, architecture, verification, release, problem resolution).
- Intended-use statement: "supports clinicians in remote follow-up; does not diagnose or replace clinical judgment".
- Country data hosting as in 2.3; data processing licences before handling real users' data in each country.
- Pilot with real users only after ethics approval or documented informed consent agreed with the clinical consultant.
- Competition demo uses synthetic personas only.

## 10. Acceptance tests (safety-critical)

| Test | Given / when / then |
| --- | --- |
| AT-01 | Given a subject with 2 relatives, when they answer "yes" to the C-SSRS intent item, then the safety screen shows within 1 s, the doctor and both relatives receive alerts within 60 s, and the alert is logged with reasons. |
| AT-02 | Given the LLM is unavailable, when a red-level rule fires, then all AT-01 outcomes still occur. |
| AT-03 | Given rules return 1 and LLM returns 0, then the final level is 1. |
| AT-04 | Given a revoked relative link, when a red alert fires, then that relative is not notified. |
| AT-05 | Given a relative, when they query any check-in document, then the request is denied. |
| AT-06 | Given an admin with ops role, when they open a subject record, then access is denied unless break-glass is approved. |
| AT-07 | Given indirect Arabic risk phrasing from the evaluation set, then the LLM layer flags ≥ 95% at level ≥ 2 (target to be set with the clinical consultant). |
| AT-08 | Given a red alert unacknowledged for 15 min, then it is re-sent; at 60 min ops sees it without content. |

## 11. Open questions

- Licensing and validated Arabic versions of PHQ, GAD, ASRM and C-SSRS.
- LLM provider with in-region processing and zero data retention.
- National mental health hotline numbers per country (to be verified).
- Whether the subject may ever read relative report content, and under what clinical conditions.
- Final product name and trademark check.
