# Itmen (اطمّن) — Complete Features, User Experiences & Functionality Guide

## 1. Product Overview

**Itmen (اطمّن)** is a bilingual (**Arabic / English**) mental health care-circle and clinical follow-up platform designed for **Egypt (`EG`)**, the **United Arab Emirates (`AE`)**, and **Saudi Arabia (`SA`)**. It bridges the gap between therapy or psychiatry visits by connecting **Clients (Patients)**, **Trusted Relatives**, **Doctors (Clinicians)**, and **Platform Administrators** inside a consented, privacy-first, safety-oriented environment.

### Core Platform Highlights
- **Bilingual & RTL/LTR Native:** Full Arabic (RTL) and English (LTR) interfaces with selectable AI conversation dialects: **Egyptian Arabic (`egyptian`)**, **Gulf Arabic (`gulf`)**, **Modern Standard Arabic (`msa`)**, and **English (`english`)**.
- **Light & Dark Modes:** User-switchable theme persisted to their profile, including dynamic browser theme-color updates.
- **Installable Mobile PWA:** Works as an installable Progressive Web App with one-tap Android/Chromium install and a guided iOS Safari *Add to Home Screen* bottom sheet.
- **Offline Awareness:** Live online/offline detection banner displaying local emergency numbers whenever connectivity is lost.
- **Always-Available Safety:** The global **Need Help? / محتاج مساعدة؟** button and local emergency numbers remain accessible regardless of subscription or offline state.

---

## 2. User Roles & Strict Role Separation

Users choose their intended role on the **Welcome / Login** screen before entering the app:

| Role | Entry Option | Portal Experience |
| :--- | :--- | :--- |
| **Client (Patient)** | `client` | Personal daily check-ins, medication tracking, AI companion chat, trends, care circle (doctor + trusted relatives), subscriptions, privacy & settings. *(If invited as a relative by another person, a **People I Support** segment automatically unlocks inside the Client portal.)* |
| **Doctor (Clinician)** | `doctor` | License verification gate, patient roster, invite codes/QR, demo persona loader, 30-day clinical charts, medication prescribing & gradual tapering, AI pre-visit summaries, alert triage, appointments, and protocol assignment. |
| **Admin (Operations)** | `admin` | Multi-tab operations console for clinics & business KPIs, subscription plans & payment approvals, doctor license verification, admin team creation/approval, country safety configs, and audit logs. |

> **No In-App Role Switching:** Once signed in, each session is strictly locked to the selected portal with a role badge in the top bar. To access another role (for example, Doctor or Admin), the user signs out and logs back in under that role. Session data is completely cleared on sign-out to prevent cross-account leaks.

---

## 3. Authentication, Onboarding & Account Setup

### Sign-In Methods
1. **Google Sign-In:** One-tap verified Google popup authentication.
2. **Phone Number Authentication (First-Time OTP + Permanent Password):**
   - **First-Time Users:** Verify their mobile number **once** via SMS OTP (with reCAPTCHA protection and resend support), then are routed to a mandatory **Create Your Account Password** screen (`min 6 chars`, confirm password, show/hide toggle).
   - **Returning Users:** Sign in directly with **Phone Number + Password** — **no repeated OTP required**.
   - **Forgot Password Flow:** Allows returning phone users to reset their password via a one-time OTP verification and set a new password.

### Role-Specific Onboarding
- **Client Onboarding Wizard (4 steps):**
  1. **Language & Dialect Selection** — Choose preferred language/dialect (`Egyptian`, `Gulf`, `Modern Standard Arabic`, or `English`) and country (`EG`, `AE`, `SA`).
  2. **Informed Consent & Privacy** — Clear summary of versioned consent (`v2`) covering doctor sharing, trusted contact alerts, and non-diagnostic AI limitations.
  3. **Safety Orientation** — Introduces the always-available Help button and local emergency numbers.
  4. **Check-In Schedule & Reminders** — Sets preferred daily check-in time (default `21:00`) and reminder preference.
- **Doctor Quick Onboarding:** Skips patient mood/check-in steps and collects display name, country, locale, and dialect, then opens the Doctor verification form.
- **Admin Access Gate:**
  - Recognized **Super Admin** (`waled.ezzeldin@gmail.com`, verified email) and **active Admins** enter the Admin Console immediately.
  - Pre-approved users matching an open **Admin Invite** (by verified email or phone) automatically claim their invite and become active on login.
  - Unapproved accounts signing in under Admin see an **Admin Access Request** screen (showing their UID, email/phone) where they can submit their full name and optional role/title for approval, or view pending/revoked status with a refresh button.

---

## 4. Client / Patient Experience (`PatientPortal`)

Navigation uses a clean 4-tab layout: **Home**, **Trends**, **Care Circle**, and **Settings** (plus focused full-screen sub-modes for Check-In, Chat, Invites, Subscription, Privacy, and Account Deletion).

### 4.1 Home Tab
- **Relative Alert Banner (conditional):** If the user also supports someone as a Trusted Relative and an unacknowledged urgent alert arrives, a high-visibility banner links straight to **People I Support**.
- **Supporting Switcher (conditional):** Appears only when the user has at least one active relative link, toggling between **My Space** and **People I Support**.
- **Free Trial Notice Strip:** Shows remaining free trial days (configured by Admin, default 14 days) with quick access to Subscription details.
- **Daily Check-In Card:** Primary CTA to complete today's short check-in (≤ 5 questions) or confirmation once completed for the day.
- **Quick Free-Talk Chat Entry:** Opens the supportive AI companion chat.
- **Today's Medications Checklist (`PatientMedicationsCard`):**
  - Displays every active or tapering medication prescribed by the user's linked doctor (hidden automatically if no medications are prescribed).
  - Shows **today's exact effective dose** — automatically adjusting when a gradual taper step begins and marking medications stopped once the stop date arrives.
  - Displays dosage form, frequency, time-of-day slots (Morning / Afternoon / Evening / Bedtime), doctor instructions, and a countdown badge during active tapers (e.g., days left in the current step and exact final stop date).
  - **Expandable Taper Schedule:** Lets the patient view the full date-by-date reduction roadmap set by their doctor.
  - **One-Tap Adherence Logging:** Patients mark each medication as **Taken** or **Missed** for today. Selecting **Missed** opens an inline reason picker:
    - Forgot (`forgot`)
    - Side effects (`side_effects`)
    - Ran out (`ran_out`)
    - Felt better (`felt_better`)
    - Cost (`cost`)
    - Other (`other`)
    - Optional short note (up to 200 characters)
  - **Clinical Safety Alert Integration:** Logging a missed dose due to **side effects** or while **actively tapering** automatically raises a Level 1 alert for the linked doctor.
  - **Discontinued Medications Archive:** Collapsible section displaying medications stopped by the doctor with stop dates and reasons.
  - Clear safety note reminding patients never to alter or stop prescribed doses without consulting their doctor.

### 4.2 Daily Check-In Flow
A calm, step-by-step guided flow of **up to 5 questions** selected dynamically by `selectQuestions(protocolIds, recentCheckins)`:
1. **Daily Mood (`mood_daily`):** 1–5 scale mapped internally to 0–10.
2. **Sleep Hours (`sleep_hours`):** Number stepper (hours slept last night).
3. **Adaptive Clinical Question** (one chosen based on protocol & recent history):
   - **Mania Indicator (`asrm_elevated`):** Triggered automatically after **2 consecutive nights of ≤ 4 hours sleep**.
   - **Depression Protocol (`phq_interest`):** Asks about **today's** interest/enjoyment with **same-day options** (*Not at all today*, *A little today*, *More than half the day*, *Nearly all day*).
   - **Anxiety Protocol (`gad_nervous`):** Asks about **today's** nervousness/tension with the same **same-day options**.
   - **Default (`energy_daily`):** Today's energy level (1–5).
4. **Safety or Medication Check:**
   - **Safety Screener (`cssrs_intent`):** Shown when the `risk` module is active and mood is low or on every 3rd check-in.
   - **Medication Adherence (`med_adherence`):** Asks whether yesterday's medication was taken on schedule.
     - If the patient has prescribed medications and selects **"No, missed yesterday"**, the step stays open and displays an inline **per-medication checklist** asking **which exact medication(s)** were missed and **why** (reason per medication).
     - Selections save into both `DailyCheckin.scores` (`missedMedicationIds`, `missedMedicationNames`) and `medicationLogs/{yesterdayDate}`.
5. **Open Reflection (`open_thought`):** Optional free text about anything on the user's mind today.

Upon submission:
- Deterministic risk rules execute first.
- Free text is de-identified and assessed by the AI model in parallel (`checkin_open` mode).
- Final risk level is strictly `max(rulesLevel, llmLevel)`.
- Level 3 triggers the immediate full-screen **Safety Screen** and notifies consented trusted relatives and the linked doctor.
- **Completion Screen:** Displays a warm, personalized 1–2 sentence AI reflection (never exposing clinical score numbers or forbidden terms like "patient"/"disorder").

### 4.3 Free-Talk AI Companion Chat
- Conversational space capped at **40 user messages per day (`DAILY_CHAT_CAP`)**.
- Sends **de-identified** messages and recent conversation history (`last 6 turns`) to the server-side Gemini endpoint (`/api/agent/assess-and-reply`).
- Responds in the user's chosen dialect in a warm, non-clinical, reflective tone (2–3 sentences).
- **Risk Assessment on Every Turn:** Detects explicit and indirect Arabic/English distress or self-harm phrasing (e.g., *"نفسي انام وما اقومش"*, *"تعبت من كل حاجة ومفيش فايدة"*).
  - **Level 2 / Follow-up Needed:** Opens an inline gentle safety clarification prompt (*"Are you having thoughts of hurting yourself?"* with Yes/No buttons; Yes opens the Safety Screen).
  - **Level 3:** Immediately creates alerts, notifies consented circle members, and opens the full-screen Safety Screen.
- **Transparent Connection Handling:** Uses resilient timeouts and automatic retry; if a temporary upstream/network error still occurs, the user's message stays saved and an inline notice with a **Retry reply** button is displayed instead of saving a misleading canned response.

### 4.4 Trends Tab
- Interactive **7-day / 14-day / 30-day** qualitative mood, sleep, and energy charts built with Recharts.
- **No Raw Clinical Scores:** PHQ/GAD/ASRM numeric scores are never shown on patient-facing screens.
- **Medication Adherence Summary Card:** Shows overall adherence percentage, taken vs. missed dose totals, and the most frequently missed medication (if any).

### 4.5 Care Circle Tab & Invites
- Lists linked **Doctors** and **Trusted Relatives** (active and pending).
- **Add Person Flow:** Generates single-use expiring **invite codes** + shareable `?invite=CODE` deep links + **QR code** for inviting either a **Doctor** or a **Trusted Relative** (with relation label and granular permissions).
- **Join via Invite Code:** Redeem an invite code directly (including codes generated by a doctor to invite a patient).
- **Pending Confirmation Banner:** When a doctor initiates a link using a patient code (or vice versa), the patient explicitly confirms to activate access.
- **Person Detail View:** Toggle individual permissions (`receiveAlerts`, `submitReports`, `viewReportContentBySubject`) or **revoke** access immediately at any time.
- **Deep-Link Invite Handling:** Visiting `/?invite=CODE` surfaces an inline acceptance banner inside the app after sign-in, with clear validation errors (self-invite forbidden, already linked, already pending, wrong invite type).

### 4.6 Subscription & Billing Sub-Screen
- Shows current entitlement status: **Active Subscription**, **Free Trial** (with days left), **Doctor Free Tier** (automatic for verified doctors with >10 active patients), **Pending Admin Approval**, or **Subscription Required**.
- Lists active Admin-configured subscription plans filtered for the user's country (with `ALL` fallback).
- Lets the patient choose a plan, select payment method (`InstaPay`, `Bank Transfer`, `Card`, `Cash`), enter an optional transaction reference code, and submit a **Payment Request** for Admin review.
- Displays the patient's payment history and approval statuses.

### 4.7 Settings, Privacy & Account Deletion
- Edit display name, language (`ar`/`en`), AI dialect, country, daily check-in time, reminder toggle, and **Light/Dark Theme**.
- **PWA Install Button:** Prompts mobile installation when available.
- **Privacy Center:** Granular consent toggles (`shareWithDoctor`, `shareChatWithDoctor`, `alertTrustedContact`, `allowRelativeReports`) plus consent version info.
- **Account Deletion:** Confirmation-gated self-service deletion of user account data.

---

## 5. Trusted Relative Experience (`RelativePortal`)

Activated inside the **People I Support** section whenever a client accepts a relative invitation. **Strict privacy rule:** Relatives can **never** view the patient's check-ins, mood charts, medications, AI chat, or clinical risk scores.

- **Urgent Red Alert Received Screen:** If an unacknowledged red alert notice exists for a supported loved one, it takes priority with:
  - Calm urgent headline (*"{Name} may need support now"*) with **zero clinical details**.
  - 3-step action plan: (1) Call them now, (2) If unreachable/in danger, call the country emergency number (clickable `tel:` link), (3) Stay with them until support is reached.
  - One-tap **"I contacted them and they are OK"** acknowledgment button.
- **People I Support List:** Cards showing each person the relative supports, relation label, and report status.
- **Person Detail Screen:** Privacy explainer, reporting permission status, quick actions (**Pre-Session Report**, **I'm Worried / Concern Report**), and a **Leave this care circle** revocation button.
- **Pre-Session Observer Report (5 structured questions + free note):**
  - Captures relative observations before an upcoming visit across: **Sleep**, **Mood Swings / Irritability**, **Medication Adherence**, **Daily Functioning / Self-Care**, and **Worrying / Self-Harm Talk**.
  - Goes **exclusively to the doctor** (hidden from the subject unless subject report viewing is enabled) and feeds into discrepancy detection.
- **Ad-Hoc Concern Report:**
  - Multi-select concern chips: *Not sleeping*, *Talking about death*, *Stopped medication*, *Very irritable*, *Excessive spending*, *Withdrawn / isolated*, *Something else*.
  - Optional brief description.
  - Triaged server-side via Gemini (`/api/agent/relative-concern`) combined with deterministic chip rules (`talk_death` always forces Level 3).
  - Always displays local emergency shortcut and calm guidance back to the relative without leaking patient data.

---

## 6. Doctor / Clinician Experience (`DoctorPortal`)

### 6.1 Verification Gate
- New doctors complete license registration: **Display Name**, **License Number**, **Licensing Authority**, **Country**, and **Clinic Name**.
- Statuses: `pending` (awaiting admin review), `verified` (full clinical portal unlocked), or `rejected` (displays admin rejection reason with option to resubmit).

### 6.2 Patient Roster & Invites
- **KPI / Patient List:** Lists all linked patients sorted/annotated with current **Risk Level badge** (Green `0` / Yellow `1` / Orange `2` / Red `3`), last check-in date, mood/sleep snapshot, and next appointment.
- **Load Demo Personas (`seedCompetitionDemoPersonas`):** One-click synthetic clinical dataset creation (scoped exclusively to the logged-in doctor) including realistic patients, check-ins, alerts, relative reports, **prescribed medications**, a **missed-dose log**, and an **actively tapering medication** (e.g., Sertraline tapering over 7 days to stop).
- **Generate Patient Invite Code:** Creates a single-use code, copyable **Code**, copyable **Invite Link**, and scannable **QR Code** to invite new patients directly.
- **Add Patient by Code:** Doctors can redeem a patient-generated Doctor Invite code directly inside the portal; the patient confirms once to activate the link.

### 6.3 Patient Clinical Record (4 Dedicated Tabs)
Opening any patient reveals 4 tabs:

1. **Follow-up Record (`record`):**
   - **30-Day Mood & Sleep Trend Chart** (Recharts).
   - **Daily Check-In History Log:** Shows date, mood, sleep, energy, risk level/reasons, and **specific missed medication badges** for each day.
   - **Current Medications Sidebar Card:** Compact live summary of active and tapering medications with today's effective dose.
   - **Consented Chat Log** *(only shown when `shareChatWithDoctor` consent is enabled)*.
   - **Relative Observer Reports:** Pre-session answers and ad-hoc concern reports.
2. **Medications (`meds` — `DoctorMedicationsPanel`):**
   - Full prescribing, dose adjustment, gradual tapering, discontinuation, and adherence monitoring workspace (detailed in **Section 7** below).
3. **Pre-Visit Summary (`summary`):**
   - One-click **Generate AI Pre-Visit Summary** (`/api/agent/pre-visit-summary`) synthesizing:
     - Check-ins (de-identified), clinical alerts, relative observer reports, active protocols, **prescribed medications & taper schedules**, and **daily missed medication logs with reasons**.
   - Outputs structured clinical briefing containing:
     - **Overall Synthesis** with explicit inline **date citations** (e.g., `"2026-12-08"`).
     - **Trend Summary** across mood, sleep, energy, and adherence.
     - **Discrepancies Table** highlighting mismatches between patient self-reports and relative observations (with exact date reference).
     - **3–4 Suggested Session Discussion Questions**.
     - *Strict clinical guardrail:* The AI **never diagnoses, prescribes, or suggests changing medication doses**.
   - Saved summaries persist in Firestore with model/prompt version metadata.
4. **Alerts & Protocol (`manage`):**
   - **Clinical Alert Triage Queue:** Level 1/2/3 alerts showing reasons, source (`rules` / `llm` / `combined` / `relative_concern`), timestamps, **Acknowledge Alert**, **Doctor Note**, and **Contact Called Back** tracking.
   - **Protocol Module Assignment:** Toggle active monitoring modules per patient (`mood`, `depression`, `anxiety`, `bipolar`, `risk`).
   - **Appointment Scheduling:** Schedule upcoming clinic visits (updates `nextAppointmentAt` on the patient record).

---

## 7. Medication Management & Gradual Tapering System

Built around a single-source-of-truth dosing engine (`src/shared/medications.ts`) shared identically between Doctor, Patient, Risk Engine, and AI Pre-Visit Summary.

### 7.1 Prescribing & Editing (Doctor)
- **Quick-Pick Common Psychiatry Suggestions:** Sertraline (Lustral), Escitalopram (Cipralex), Fluoxetine (Prozac), Venlafaxine (Effexor), Quetiapine (Seroquel), Lithium Carbonate, Lamotrigine (Lamictal), Mirtazapine (Remeron) — plus free custom entry.
- **Exact Dosing Controls:**
  - **Dose Amount:** Accepts any positive whole or decimal dose (`0.01` to `100,000`, `step="any"`, mobile decimal keypad — e.g., `300`, `50`, `12.5`, `6.25`, `0.5`).
  - **Unit:** `mg`, `ml`, `mcg`, `g`, `tab`, `drop`.
  - **Form:** Tablet, Capsule, Liquid, Drops, Injection, Other.
  - **Frequency:** Once daily, Twice daily, 3 times daily, As needed (PRN), Weekly.
  - **Times of Day:** Multi-select (`morning`, `afternoon`, `evening`, `bedtime`).
  - **Start Date** (`YYYY-MM-DD`) and **Instructions** (up to 300 chars).
- **Edit Existing Medications:** Doctors can update name, dose, unit, form, frequency, times of day, start date, or instructions anytime with full audit logging.
- **Strict Authorization:** Patients can read their medications but **cannot** create, modify, or delete doctor-prescribed doses or taper plans (enforced in Firestore rules).

### 7.2 Gradual Dose-Reduction (Tapering) & Discontinuation
Doctors have two discontinuation paths:
1. **Gradual Taper Schedule by Exact Dates:**
   - **3 One-Click Clinical Presets:**
     - **½ dose for 7 days → Stop** (`half_7d`)
     - **½ dose (7d) → ¼ dose (7d) → Stop** (`half_7d_quarter_7d`)
     - **Gentle 3-Step: ¾ (7d) → ½ (7d) → ¼ (7d) → Stop** (`gentle_3_step`)
   - **Custom Step Editor:** Add, edit, or remove up to **12 date-chained steps**, each specifying exact dose amount, unit, inclusive `startDate`, inclusive `endDate`, ratio label, and optional step note.
   - **Real-Time Validation & Preview:** Detects overlapping dates, gaps, invalid ranges, and computes the exact final `stopDate` (the day after the last step ends), rendered as a live visual timeline preview before saving.
   - **Stop Reason** (optional clinical rationale).
   - **Cancel Active Taper:** Reverts a tapering medication back to `active` at its base dose if clinically needed.
2. **Immediate Stop:** Available with an explicit caution confirmation, stop date, and optional reason. Preserves the record in the discontinued archive rather than deleting clinical history.

### 7.3 Automatic Effective Dose Resolution & Adherence Tracking
- `resolveEffectiveMedicationForDate(med, dateId)` automatically calculates the exact state (`not_started`, `active`, `tapering`, `taper_completed`, `stopped`) and exact dose for any calendar date using timezone-safe local `YYYY-MM-DD` IDs.
- **Doctor Adherence Analytics:**
  - KPI strip (active meds, tapering meds, overall adherence %, total missed doses).
  - Per-medication adherence progress bar, taken/missed counts, and last missed reason + note.
  - Chronological **Daily Adherence Log** showing every medication logged per day.
  - Expandable **Discontinued Medications Archive**.

---

## 8. Admin / Operations Console (`AdminPortal`)

Accessible only to the Super Admin and approved active Admins via **6 tabs**:

1. **Business & Clinics (`business`):**
   - Platform KPIs (clinics, doctors, active users, MRR) and partner clinic directory (`starter`, `clinic`, `hospital` plans; `active`/`suspended` status).
   - Create new partner clinics.
2. **Payments & Subscriptions (`payments`):**
   - Pending payment request badge counter.
   - **Approve / Reject Patient Payments:** Approving automatically activates or extends the patient's subscription record and logs an audit entry.
   - **Subscription Plans Manager:** Create, edit, toggle active/inactive, delete, or seed starter monthly/multi-month plans (`EGP`, `AED`, `SAR`, `USD`, scoped per country or `ALL`).
   - **Manual Subscription Assignment:** Directly assign or extend a patient's subscription period.
   - **Active Subscriptions & Full Payment Ledger.**
3. **Doctor Verification (`verify`):**
   - Reviews pending/verified/rejected doctor license applications with license number, authority, country, and clinic details.
   - One-click **Verify** or **Reject** (with optional rejection reason).
4. **Admin Management (`admins`):**
   - **Pre-Approve / Create Admin Invites** by **Email**, **Phone**, or direct **UID**.
   - **Approve / Revoke** pending admin access requests and existing admins *(Super Admin account is protected in Firestore rules so other admins cannot revoke it)*.
   - Revoke open admin invites.
5. **Platform Config (`config`):**
   - Manage country-specific (`EG`, `AE`, `SA`) **Emergency Ambulance**, **Emergency Police**, **Mental Health Hotline**, **Consent Version**, and **Free Trial Days** (`0–90` days, default `14`).
6. **Audit Log (`audit`):**
   - Non-clinical trail of critical actions (safety screen opens, medication creations/updates/tapers/stops, doctor verifications, link revocations, subscription approvals, admin changes).

---

## 9. AI Architecture, Risk Engine & Clinical Safety Guardrails

### 9.1 Hybrid Risk Engine (`src/shared/riskEngine.ts`)
- **Level 0 (Green):** No concerning indicators.
- **Level 1 (Yellow):** Low mood for 3 consecutive days OR missed scheduled medication (includes exact missed medication names when available) OR missed dose due to side effects/during taper.
- **Level 2 (Orange):** Sleep ≤ 4h for 2 consecutive nights, elevated ASRM (`≥ 6`), elevated daily depression (`phq2 ≥ 4`) or anxiety (`gad2 ≥ 4`), or orange distress keywords (e.g., *"مش بنام خالص"*, *"وقفت الدوا"*, *"مفيش فايدة"*, *"stopped my meds"*, *"hopeless"*).
- **Level 3 (Red):** Positive C-SSRS intent screener OR explicit self-harm/suicide keywords in Arabic or English (e.g., *"انتحر"*, *"عايز اموت"*, *"kill myself"*, *"want to die"*).
- **Non-Negotiable Safety Invariant:** `finalRisk = max(rulesLevel, llmLevel)`. The LLM can **raise** a risk level (for example, catching subtle Arabic phrasing), **never lower** a rule-triggered level.

### 9.2 Server-Side Gemini Endpoints (`server.ts`)
Powered by `@google/genai` (`gemini-4-hydrogen`) exclusively on the server (API key never exposed to the browser):

| Endpoint | Purpose | Thinking Level | Timeout / Resilience |
| :--- | :--- | :--- | :--- |
| `POST /api/agent/checkin-reflection` | Warm 1–2 sentence closing message after check-in | `LOW` | 18s timeout + retry |
| `POST /api/agent/assess-and-reply` | Structured JSON risk assessment + empathetic dialect reply | `LOW` | 20s timeout + retry + safe JSON parsing |
| `POST /api/agent/relative-concern` | Triages relative concern chips/notes with zero data leakage | `LOW` | 20s timeout + retry |
| `POST /api/agent/pre-visit-summary` | Clinical briefing, discrepancy detection, citations & questions | `MEDIUM` | 30s timeout + retry |

### 9.3 Privacy & De-Identification
Before any free text leaves the browser for AI endpoints, `deidentifyText()` strips:
- Phone-like numeric sequences → `[PHONE]`
- Email addresses → `[EMAIL]`
- Known user/doctor/relative display names → `[PERSON]`

---

## 10. Crisis Help & Offline-Capable Safety Screen (`SafetyAndHelp.tsx`)

- **Global Help Sheet (`HelpSheet`):** Accessible anytime from the persistent header button; provides:
  - Immediate Danger / Call Ambulance (`EG: 123`, `AE: 998`, `SA: 997`).
  - Direct shortcuts to reach out to active trusted relatives.
  - Talk to the companion chat.
  - One-tap **Mental Health Hotline** dial link (`EG: 16328`, `AE: 8004673`, `SA: 920033360`).
- **Full-Screen Safety Screen (`SafetyScreen`):**
  - Triggered by Level 3 risk or user danger tap.
  - Large high-contrast emergency call button, trusted relative quick-call buttons, and hotline card.
  - Confirmation of how many care-circle members were notified.
  - **10-second safety pause** on the *"I'm OK"* button followed by an explicit safety confirmation dialog before transitioning to a calm *"We are glad you are here"* after-care screen.

---

## 11. Subscription & Entitlement Rules (`src/shared/subscription.ts`)

1. **Active Paid Subscription** → Full patient access until `expiresAt`.
2. **Doctor Free Tier** → Verified doctors with **> 10 active linked patients** automatically receive free access.
3. **Active Free Trial** → New users receive `trialDays` (default **14 days**, Admin-configurable `0–90`) from account creation.
4. **Pending Payment Approval** → Shows waiting status while Admin reviews payment proof.
5. **Subscription Required** → Prompts plan selection; **safety features and emergency help are never blocked**.

---

## 12. Data Model & Security Highlights (Firestore)

Key Firestore collections (defined in `firebase-blueprint.json` and enforced by hardened `firestore.rules`):
- `/users/{uid}` & isolated PII `/users/{uid}/private/info` (owner/admin only).
- `/doctors/{uid}` (license registration & verification).
- `/links/{linkId}` (deterministic `{subjectUid}_{memberUid}_{type}` consented, revocable links).
- `/invites/{code}` (single-use expiring invites for doctor, relative, or patient).
- `/subjects/{subjectUid}` with subcollections:
  - `checkins/{dateId}`
  - `messages/{messageId}`
  - `alerts/{alertId}`
  - `appointments/{appointmentId}`
  - `relativeReports/{reportId}`
  - `summaries/{summaryId}`
  - `medications/{medId}` *(readable by owner + linked doctor; writable only by linked doctor)*
  - `medicationLogs/{dateId}` *(writable by owner; readable by consented doctor)*
- `/relativeAlerts/{noticeId}` (sanitized non-clinical notices with zero medical detail).
- `/platformConfig/{country}` (emergency numbers, hotlines, consent version, trial days).
- `/clinics/{clinicId}`, `/subscriptionPlans/{planId}`, `/patientSubscriptions/{subjectUid}`, `/payments/{paymentId}`.
- `/admins/{uid}`, `/adminInvites/{inviteId}`.
- `/auditLog/{logId}`.

---

## 13. Technical Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, `lucide-react`, `motion`, `recharts`, `qrcode.react`, `vite-plugin-pwa`.
- **Backend:** Express + `server.ts` serving Vite middleware in dev and static `dist/` in production, plus `/api/agent/*` routes.
- **Database & Auth:** Firebase Authentication (Google + Phone OTP/Password linking) & Cloud Firestore.
- **AI SDK:** `@google/genai` (server-side `gemini-4-hydrogen` with structured JSON schemas and `ThinkingLevel`).
- **Security Linting:** `@firebase/eslint-plugin-security-rules` for static auditing of `firestore.rules`.
