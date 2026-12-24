# Itmen (اطمّن) — project context

## What this is
AI care-circle app for mental health follow-up between psychiatric visits. Users do a daily check-in (≤5 questions), can chat with a supportive AI, and build a care circle: 1 doctor + up to 3 trusted relatives. Relatives give a short report before each appointment and receive red-level safety alerts. Doctors see trends, alerts and an AI pre-visit summary. Admins manage verification, plans, payments and country config.

- Markets: Egypt, UAE, Saudi Arabia. Arabic (RTL; Egyptian/Gulf/MSA) + English.
- Competition: Dubai Chamber "Create AI Agents", category Best Societal AI Agent. Submission (prototype, pitch deck, demo video) due January 2027.
- Demo uses **synthetic personas only**.
- Team: founder/developer (embedded software engineer) + a practising psychiatrist as clinical consultant.

## Reference documents (`docs/`)
- `docs/01-Business-and-Work-Plan-AR.md` — decisions, business model, timeline (Arabic)
- `docs/02-SRS.md` — numbered requirements (MVP / Later / Safety)
- `docs/03-UI-UX-Requirements.md` — tokens, components C01–C20, screens S01–S34, R01–R04, D0–D4, A1–A2
- `docs/04-Financial-Plan.md` + `docs/Financial Plan - Care Circle App.xlsx`

When building a screen or feature, follow the matching screen card and SRS IDs exactly.

## Stack (built in Google AI Studio)
React 19 + TypeScript + Vite PWA, Tailwind, Recharts; Express `server.ts` with `/api/agent/*` routes; Firebase Auth + Firestore; Gemini via `@google/genai` server-side.
Key files: `firestore.rules`, `server.ts`, `src/shared/riskEngine.ts`, `src/shared/subscription.ts`, `src/shared/medications.ts`.

AI layer: routes in `server.ts` call only the provider-neutral `AIProvider` from `server/ai/` (`createAIProvider()`), never a vendor SDK directly. Env: `AI_PROVIDER`, `AI_MODEL`, `AI_PAID_TIER` (AI calls are blocked in production until `true`). To add a vendor, implement `server/ai/<vendor>.ts` and add a case in `server/ai/index.ts`.

Arabic address form: clients choose `addressForm` (male / female / unspecified) after sign-up or in Settings. Any new Arabic text that speaks to the user must have a feminine variant: add it to `AR_FEMININE` in `src/shared/i18n.ts` (for `t()` keys), use `byForm(masc, fem)` for inline strings, or `promptArF`/`labelArF` in `questionBank.ts`. The default (masculine) text is also used for "unspecified". The AI routes get `addressForm` for grammar only; it must never affect risk.

Check-in questions: `src/shared/questionBank.ts` holds the item bank, `MODULE_CATALOGUE` (doctor picker) and `selectQuestions` (mood, sleep, one doctor-module item round-robin, one rotating lifestyle item or the safety step when `safetyTrigger` fires, medication adherence, open text). Scores store raw item values in `scores.indicators` (never scaled pseudo-totals); `concern` thresholds per item are placeholders for the consultant. Safety is two steps (`safety_passive` → amber, `safety_active` → immediate red). Full PHQ-9/GAD-7 every 14 days live in `src/shared/questionnaires.ts` and `subjects/{uid}/questionnaires` (Arabic text is a draft until a validated version is chosen). Never reuse an item id for reworded text. Proposal: `docs/05-checkin-questions-proposal.html`.

Notifications: one server-written inbox `notifications/{id}` for all roles (recipient may only set `readAt`/`ackAt`), sent by `server/notify/` (Firebase Admin + Web Push + optional Twilio SMS/WhatsApp). Clinical events are submitted through `/api/risk/submit`, which commits any alert with a pending delivery record. The client can request immediate delivery, and the server scheduler recovers pending deliveries and re-sends red alerts until acknowledged. The server checks permissions and consent, and records delivery outcomes. Setup: `docs/CI-CD-SETUP.md`.

Commands: `bun install`, `bun run dev`, `bun run lint` (tsc), `bun run lint:rules`. `firestore.rules` and `DRAFT_firestore.rules` are kept identical.

## Business model
**Updated 2026-12-16:** the client pays directly (B2C) is the main model. Egypt price starts at 350 EGP per month (founder decision; replaces the earlier 200–250 EGP cap). Referring doctors share in subscription revenue (internal terms; not in external documents). Competition business and financial plan: `docs/competition/`. Plans are admin-managed in Firestore (`subscriptionPlans`); the starter seed is in `seedStarterSubscriptionPlans()` in `src/lib/repository.ts`. Clinic-paid access may still exist but is no longer the base. `docs/01` and `docs/04` still describe the older B2B2C model (doctor/clinic pays, patient Premium 79–99 EGP) and need updating.

Always free (decided 2026-12-16): help button, safety screen, emergency numbers and danger (red) alerts; relatives never pay. Paid (subscription): daily check-in and weekly questionnaires, doctor follow-up and pre-visit reports, trends, AI chat, AI reflection, personal reports. Because the price is low, AI cost per user must stay well under the monthly price, so keep per-user AI caps. Future: recommend verified doctors to users without one.

## Non-negotiable safety rules
- Final risk = max(rulesLevel, llmLevel). The LLM may raise, never lower.
- Scores, riskLevel, alerts and summaries are written by the server only; Firestore rules must deny client writes.
- Safety screen shows within 1 s of a red trigger and works offline.
- Relatives never see check-ins, chat, scores, medications or risk levels.
- The agent never diagnoses or advises on medication.
- No names/phones sent to the LLM; de-identify on the server too, not only in the browser.

## Open issues (fix in this order)
1. Gemini API terms forbid use in clinical practice / medical advice / regulated-device use; unpaid-tier content is used by Google; apps likely used by under-18s are not allowed. Demo: paid key, synthetic data only, 18+ age confirmation at sign-up. Before real users: pick an AI provider whose terms allow health use (legal review); keep all AI behind `server.ts` so it can be swapped.
2. ~~Red alerts in-app only~~ Done in code (push + SMS/WhatsApp, re-send, delivery status, reminders, 48 h report request). Still needed: VAPID/Twilio/CRON_SECRET in production, Cloud Scheduler job, deployed rules, real-device test, WhatsApp templates.
3. Risk levels and alert creation are server-only in code and Firestore rules. Deploy the updated app/server before enforcing the new rules, then verify delivery on staging.
4. Server-side redaction now runs before chat, check-in text, relative concerns, and pre-visit summaries reach the AI provider. The server resolves known names from records and masks names, phone-like sequences, and email addresses. Pre-visit summaries require a verified doctor with access and use an allowlisted server-side record. Unrecognised names or indirect identifiers in free text may still remain.
5. Remove hard-coded super-admin email; use a server-set custom claim.
6. Medications: rename "prescribing" to "doctor's medication plan"; taper presets need clinical consultant approval or removal.
7. PHQ/GAD items reworded to "today" are not validated scales: call them "daily indicators"; consultant sets thresholds.
8. ~~Keep the daily check-in free~~ Founder decided (2026-12-16) the daily/weekly check-in is paid; only help and danger alerts are free. Make sure non-subscribers still reach the help button and safety screen, and red alerts still fire for anything they trigger.
9. Password min 8 + attempt limits; mandatory MFA for doctors and admins.
10. Missing vs SRS: relative web link without account (R01–R04), scheduler (check-in reminders, relative report 48 h before appointment), audit of doctor opening a record, user data export.
11. Confirm the Gemini model ID is the exact, non-preview name.

## Verified helpline numbers (always show hours)
- Egypt: ambulance 123; mental health hotline 16328 (24 h, Ministry of Health).
- UAE: ambulance 998, police 999; 800-HOPE 8004673 (8 am–8 pm daily, call or WhatsApp) — add a night alternative (e.g. Abu Dhabi Sakina, 24/7).
- KSA: ambulance 997; mental health consultations 920033360 (National Center for Mental Health Promotion / MOH).
