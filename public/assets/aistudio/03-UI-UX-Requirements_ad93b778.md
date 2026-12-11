# UI/UX requirements — Itmen (اطمّن) care-circle app

Version 0.1 · December 2026 · Companion to the SRS (IDs like CHK-02 refer to it). Working name «اطمّن» pending trademark check.

Each screen is a numbered requirement with its elements in order, exact Arabic copy, actions, states and rules, so any AI tool or developer builds the same screen.

## 1. How to use

- Order: tokens and components (sections 2–3) → user app U1–U8 → relative web R → doctor web D → admin web A.
- Give your AI tool one screen card (or one group) at a time, plus sections 2–3. A ready prompt is in section 7.
- Arabic (Egyptian) copy is final; Gulf, MSA and English are translations of the same keys.
- Changes happen here first, then in code. Keep screen IDs stable.

## 2. Foundations

### 2.1 Colour tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | `#F3F6F7` | `#0F1A1F` | App background |
| `surface` | `#FFFFFF` | `#17262D` | Cards, sheets, inputs |
| `ink` | `#12232B` | `#E6EEF1` | Primary text |
| `ink-2` | `#3D4F58` | `#B5C4CB` | Secondary text |
| `mute` | `#55666F` | `#93A5AE` | Hints, meta (min 4.5:1 on surface) |
| `line` | `#D7E1E5` | `#2A3B43` | Borders, dividers |
| `primary` | `#1E5B74` | `#6FB3CF` | Primary buttons, links, selected states |
| `primary-soft` | `#E3EEF2` | `#1D3640` | Selected answer background, chips |
| `warm` | `#E0895F` | `#F0A47F` | Encouragement accents only (small: icons, progress) |
| `danger` | `#B9442F` | `#F08A73` | ONLY safety screen, red alerts, destructive actions |
| `risk-yellow` | `#B7860B` | `#E6BE5A` | Doctor/admin views only: level 1 |
| `risk-orange` | `#C8641E` | `#F0A060` | Doctor/admin views only: level 2 |

### 2.2 Typography

Font: **Readex Pro** (Arabic + Latin), weights 400/500/600/700. Respect OS text size up to 200% without clipping.

| Style | Size / line | Weight | Use |
|---|---|---|---|
| Display | 32/40 | 700 | Screen hero (S01, S17, S20) |
| Title | 24/32 | 600 | Screen titles, question text |
| Heading | 19/28 | 600 | Card titles |
| Body | 17/28 | 400 | Default text, answers |
| Small | 15/24 | 400 | Help text, meta |
| Caption | 13/20 | 500 | Labels, timestamps (never smaller) |

### 2.3 Spacing, shape, motion

- Spacing scale 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40. Screen side padding 20 (mobile), 32 (tablet).
- Radius: buttons 14, cards 20, sheets 24, chips 999.
- Touch targets ≥ 48×48 (answer rows ≥ 56 high).
- Motion: 200 ms ease-out; 400 ms delay before auto-advance; all motion off when the OS asks for reduced motion.
- Icons: one line-icon set (e.g. Lucide), 24 px, 1.75 stroke. No emoji in UI.
- Illustrations: simple line drawings, no faces showing distress.

### 2.4 Layout direction

- Arabic = RTL; English = LTR; components mirrored. Use logical properties (start/end).
- Back arrow points to the start side. Phone numbers, codes and URLs always LTR inside RTL text.
- Arabic-Indic digits optional per user setting; default Western digits.

### 2.5 Voice and copy rules

- Warm, short, second person, in the user's dialect. Max 2 lines of body per block.
- Never: «مريض»، «مرض»، «اضطراب»، scores، «فشلت»، «فوّتّ». Use «متابعتي»، «دايرتي»، «اللي بتابعهم».
- Gender: neutral forms or the user's chosen form (S31).
- Strings live in `packages/i18n/ar.json` with keys per screen ID (e.g. `S13.title`).

### 2.6 Accessibility

- WCAG 2.2 AA; contrast ≥ 4.5:1 in both themes; never colour-only meaning.
- Every icon button has Arabic and English labels; focus order follows reading direction.
- Screen reader announces progress («سؤال ٢ من ٥») and errors.

## 3. Components

Build in `packages/ui` before any screen.

| Component | Requirements |
|---|---|
| **C01 AppBar** | Title (Title style) at start, optional back arrow (RTL: points right), optional action at end. Height 56. No logo on inner screens. |
| **C02 BottomNav** | 4 tabs: متابعتي (home) · تطوري (trends) · دايرتي (circle) · الإعدادات (settings). Icon + label always visible. Badge dot only for a pending action, never counts of missed days. |
| **C03 HelpButton** | «محتاج مساعدة؟» pill, primary-soft background, primary text, life-ring icon. Fixed in AppBar end slot on every user screen except S20. Opens S12 sheet in ≤1 s. |
| **C04 Button** | Primary (filled primary, white text), Secondary (outline), Ghost (text), Danger (filled danger; only S20, destructive confirms). Height 52, radius 14, full width on mobile, label verb-first («ابدأ»، «كمّل»). |
| **C05 AnswerScale** | 5 large rows (or a row of 5 on tablets) each with a simple line-icon face + word: «وحش جدًا · وحش · نص نص · كويس · كويس جدًا». Single tap selects and auto-advances after 400 ms. Colors: all neutral; selected = primary-soft + primary border. Never red/green. |
| **C06 NumberStepper** | For hours of sleep: large value centre, − / + buttons 56×56, plus quick chips (٤، ٦، ٨، ١٠). Range 0–16, step 0.5. |
| **C07 ChoiceList** | Validated scale items (PHQ/GAD/ASRM options) as 4 full-width radio rows with exact approved wording. Auto-advance on tap. |
| **C08 TextAnswer** | Multiline field, 4 lines min, placeholder in muted, mic button reserved (Later). Skip link «مش عايز أكتب دلوقتي» always visible. |
| **C09 Progress** | Dots (max 5) at top of check-in; current dot primary, done dots primary at 40%. Label «سؤال ٢ من ٥» for screen readers. |
| **C10 Card** | Surface, radius 20, border line, padding 20. Tappable cards have chevron at end. |
| **C11 PersonRow** | Avatar initials circle (primary-soft), name, relation, status chip (مستني الموافقة / متصل / موقوف). Tap → detail. |
| **C12 TrendChart** | Line chart, primary line, soft area fill, no red. Ranges 7/30/90 as segmented control. Each point tappable to show the day. Words, not clinical scores, for users. |
| **C13 BottomSheet** | Radius 24 top, drag handle, dismiss by swipe or ‹إغلاق›. Used for S12, confirmations. |
| **C14 OTPInput** | 6 boxes, numeric keyboard, auto-fill from SMS, paste supported, LTR digits even in RTL. |
| **C15 ConsentToggle** | Row: plain sentence of what is shared + who sees it + toggle. Below: «اعرف أكتر» expands one paragraph. |
| **C16 EmptyState** | Line illustration (simple, no faces), one sentence, one action. |
| **C17 Toast** | Bottom, 3 s, surface-inverse. For confirmations only, never for risk. |
| **C18 SafetyBlock** | Danger-tinted full screen, 3 big call buttons, calm sentence. Bundled offline. See S20. |
| **C19 RiskBadge** | Doctor/admin only. Pill with dot + word: «أصفر/Yellow», «برتقالي/Orange», «أحمر/Red». Colour plus word plus shape (dot size) so it is not colour-only. |
| **C20 DataTable** | Doctor/admin web. Sticky header, sortable columns, row hover, row click opens detail. Wide tables scroll inside a box on small screens. |

## 4. Navigation map

```
User app (Expo):
  Auth stack: S01 → S02 → S03 → S04 → S05 → S06 → S07 → S08
  Main tabs:
    متابعتي   S09  (+ S13–S17 check-in modal stack, S18 chat, S21)
    تطوري     S11
    دايرتي    S22 → S23 → S24 ; S25 (incoming) ; S26 (person) ; S10/S27 (people I support) → S28, S29
    الإعدادات S31 → S32, S33, S34
  Global: S12 Help sheet (from C03), S20 Safety (from risk, any screen), S30 alert (from push)
Deep links: itmen://invite/{code} → S25 or R02 ; itmen://report/{token} → S28 ; itmen://checkin → S13
Relative web: /r/{token} → R02 → R03… → R04
Doctor web: /doctor (D1) → /doctor/p/{id} (D2) → /doctor/p/{id}/summary (D3) ; /doctor/alerts/{id} (D4)
Admin web: /admin (A1) ; /admin/ops (A2)
```

**Global rules:** every screen has default, loading (skeleton), empty, error with retry and offline states; C03 Help button on every user-app screen except S20; analytics events `screen_view.{ID}` / `action.{ID}.{name}` never contain answers or free text.

## 5. Screens


### U1 · Welcome and sign-in

#### S01 · Welcome  
`/welcome`

**Purpose:** First impression: calm, trustworthy, what the app does in one line.

**Layout (top to bottom):**
- Logo mark + «اطمّن» (Display)
- Line: «كل يوم سؤالين، علشان تطمّن وتطمّن اللي بيحبوك.»
- Three short benefit lines with line icons: متابعة يومية في دقيقتين · دكتورك يشوف الصورة كاملة · الناس اللي بتثق فيهم جنبك
- Primary «ابدأ» ; Ghost «عندي حساب»
- Footer small: «اطمّن مش خدمة طوارئ.»

**Actions:**
- ابدأ → S02 (sign-up)
- عندي حساب → S02 (sign-in)
- Language chip (ع / EN) at top end toggles immediately

**States:** Default only.

**Rules:** No images of sad people. No clinical words. Language chip changes layout direction live.

**SRS:** AUTH-01, I18N-01

---

#### S02 · Phone number  
`/auth/phone`

**Purpose:** Enter phone for OTP.

**Layout (top to bottom):**
- AppBar back
- Title «رقم موبايلك»
- Country picker (default from SIM/locale: EG +20, AE +971, SA +966) + number field (LTR digits)
- Small: «هنبعتلك كود تأكيد. مش هنشارك رقمك مع حد من غير إذنك.»
- Primary «ابعت الكود» (disabled until valid)

**Actions:**
- ابعت الكود → S03

**States:** Loading on button; error inline under field «الرقم ده مش صحيح» ; rate-limit «جرب كمان دقيقة».

**Rules:** Validate per country length. Rate limit 3 OTPs / 10 min.

**SRS:** AUTH-01, SEC-03

---

#### S03 · OTP code  
`/auth/otp`

**Purpose:** Verify phone.

**Layout (top to bottom):**
- Title «اكتب الكود»
- Sub «بعتنا كود من 6 أرقام على +20 10•• ••• 123»
- C14 OTPInput
- Resend link with countdown «ابعت تاني بعد 0:45»
- Link «غيّر الرقم»

**Actions:**
- Auto-submit on 6th digit → new user S04, existing user S09 (or pending consent S05)

**States:** Wrong code: shake + «الكود مش صح، جرب تاني». Expired: «الكود خلص، اطلب واحد جديد».

**Rules:** Max 5 attempts then 10 min lock.

**SRS:** AUTH-01

---

#### S04 · Language and way of talking  
`/onboarding/language`

**Purpose:** User picks UI language and the agent's dialect.

**Layout (top to bottom):**
- Title «تحب نتكلم إزاي؟»
- Radio cards: مصري · خليجي · عربي فصحى · English — each with a sample sentence in that style
- Field «اسمك اللي تحب نناديك بيه» (optional, first name only)
- Primary «كمّل»

**Actions:**
- كمّل → S05

**States:** Default.

**Rules:** UI language = Arabic for the 3 Arabic options. Can change later in S31. Name is display-only, never sent to the LLM.

**SRS:** I18N-01, I18N-02

---


### U2 · Consent and setup

#### S05 · Consent (layered)  
`/onboarding/consent`

**Purpose:** Explain clearly what is collected and who sees it; get explicit consents.

**Layout (top to bottom):**
- Title «قبل ما نبدأ»
- Short summary card: «إجاباتك محفوظة ومتشفرة. إنت اللي بتقرر مين يشوف إيه. تقدر تغيّر رأيك في أي وقت.»
- Section «الذكاء الاصطناعي»: one sentence that an AI asks the questions and that names/phone are never sent to it
- Required checkbox: «موافق على الشروط وسياسة الخصوصية» (links)
- Note: sharing consents for doctor/relatives are asked later, at the moment of linking (S24/S25)
- Primary «موافق وكمّل»

**Actions:**
- موافق → S06
- Links open in-app reader

**States:** Default.

**Rules:** Consent version stored with timestamp. Back is allowed; app cannot be used without this consent.

**SRS:** CONS-01, CONS-03

---

#### S06 · Not an emergency service  
`/onboarding/safety`

**Purpose:** Make sure the user knows where to go in danger, before anything else.

**Layout (top to bottom):**
- Calm icon (life-ring), Title «لو في خطر»
- Body: «اطمّن مش خدمة طوارئ. لو حاسس إنك ممكن تأذي نفسك أو حد تاني، كلّم الطوارئ فورًا.»
- Card with country number as a big call button (EG 123 · AE 998 · SA 997) — from platformConfig
- Small: «زرار ‹محتاج مساعدة؟› هتلاقيه فوق في كل صفحة.» with a mini illustration of C03
- Primary «فهمت»

**Actions:**
- فهمت → S07

**States:** Offline: numbers from bundled config.

**Rules:** Must be shown once at onboarding and is reachable from S12 later.

**SRS:** SAFE-02, SAFE-04

---

#### S07 · Daily time  
`/onboarding/time`

**Purpose:** User picks when to be asked each day.

**Layout (top to bottom):**
- Title «إمتى يناسبك نسأل عليك؟»
- Quick chips: الصبح ٩ · الضهر ٢ · بالليل ٩
- Time picker (12h with ص/م)
- Switch «فكّرني لو نسيت» (default on, one reminder 3 h later)
- Primary «تمام»

**Actions:**
- تمام → OS notification permission prompt (pre-prompt explains why) → S08

**States:** If permission denied: inline note on S09 with «فعّل الإشعارات».

**Rules:** Time stored in user's timezone.

**SRS:** CHK-01

---

#### S08 · First home (empty)  
`/home (first run)`

**Purpose:** Start the first check-in right away; introduce the circle gently.

**Layout (top to bottom):**
- AppBar: «أهلًا يا {name}» + C03
- Hero card: «أول check-in ليك. دقيقتين بس.» Primary «يلا نبدأ»
- Card «دايرتك»: «تقدر تضيف دكتورك وناس بتثق فيهم، دلوقتي أو بعدين.» Secondary «ضيف حد»
- C02 BottomNav

**Actions:**
- يلا نبدأ → S13
- ضيف حد → S23

**States:** Default only (transitions to S09 after first check-in).

**Rules:** No charts until 3 check-ins.

**SRS:** CHK-02, LINK-08

---


### U3 · Home and tracking

#### S09 · My tracking (home)  
`/home`

**Purpose:** Daily hub: today's check-in, short trend, circle status.

**Layout (top to bottom):**
- AppBar greeting by time of day («صباح الخير يا {name}») + C03
- Today card: before check-in «جاهز لأسئلة النهارده؟» + Primary «ابدأ» ; after: «خلصت النهارده ✓ — شكرًا إنك طمّنتنا» + Ghost «عايز تتكلم أكتر؟» (→ S18)
- Mini trend card (C12, 7 days, mood only) → S11
- Next appointment card (if doctor set one): «ميعادك مع د. {doctor} يوم الخميس ٧ م»
- Circle strip: avatars of doctor + relatives, «+» to add (→ S22)
- Segment at top «متابعتي | اللي بتابعهم» (second → S10) shown only if user supports someone
- C02

**Actions:**
- ابدأ → S13
- Trend → S11
- Avatar → S26
- Segment → S10

**States:** Loading skeleton; offline banner «مفيش إنترنت — إجاباتك هتتبعت أول ما يرجع»; returning after ≥3 days: today card says «أهلًا بيك تاني، وحشتنا» (no counts).

**Rules:** Never show scores, risk levels or relative reports here.

**SRS:** CHK-07, LINK-08, APPT-01

---

#### S10 · People I support  
`/home/supporting`

**Purpose:** List of people who chose the user as a trusted relative.

**Layout (top to bottom):**
- Segment «متابعتي | اللي بتابعهم» (second selected)
- Explainer line: «الناس دي اختارتك تكون جنبهم. إنت مش بتشوف إجاباتهم.»
- Person cards: name, relation, pending task chip «مطلوب تقرير قبل ميعاد الخميس» or «مفيش حاجة مطلوبة»
- C02

**Actions:**
- Card → S27
- Pending chip → S28

**States:** Empty: C16 «لسه ما حدش ضافك. لما حد يضيفك هيظهر هنا.»

**Rules:** Shows NO clinical data, no mood, no check-in status.

**SRS:** LINK-08, REL-04

---

#### S11 · My trends  
`/trends`

**Purpose:** User sees their own progress in plain words.

**Layout (top to bottom):**
- AppBar «تطوري»
- Segmented 7 / 30 / 90 يوم
- C12 charts: المزاج · النوم (ساعات) · الطاقة · القلق (each its own card)
- Insight lines in plain words, max 2: «نومك الأسبوع ده أحسن من اللي فات» (never diagnoses)
- Calendar strip with done days dotted (missed days blank, not marked)

**Actions:**
- Tap point → day detail sheet with that day's answers (own data only)

**States:** Fewer than 3 days: C16 «محتاجين كام يوم كمان علشان نرسم الصورة».

**Rules:** No PHQ/GAD numbers. No red. Insights generated from rules, reviewed wording list.

**SRS:** CHK-07

---

#### S12 · Help sheet  
`sheet`

**Purpose:** Fast, non-alarming help from any screen.

**Layout (top to bottom):**
- C13 sheet title «محتاج مساعدة؟»
- Option 1 (primary): «أنا في خطر دلوقتي» → S20
- Option 2: «عايز أكلم حد من دايرتي» → list of relatives with call buttons
- Option 3: «عايز أتكلم شوية» → S18
- Option 4: «خط الدعم النفسي» → call hotline
- Footer: emergency number as text

**Actions:**
- Each option as listed

**States:** Works offline (calls are native).

**Rules:** Opens in ≤1 s; logged (no content) for ops metrics.

**SRS:** SAFE-04

---


### U4 · Daily check-in

#### S13 · Question: mood  
`/checkin/1`

**Purpose:** Daily mood, one tap.

**Layout (top to bottom):**
- Top: close (✕) + C09 progress + C03
- Title (agent framing, dialect): «عامل إيه النهارده يا {name}؟»
- C05 AnswerScale
- Ghost «أفضّل ما أجاوبش»

**Actions:**
- Tap answer → next question (S14…) ; ✕ → confirm sheet «تحب تكمّل بعدين؟» (answers so far are saved)

**States:** Offline: answers queued locally.

**Rules:** Framing sentence may vary by agent; options and order never change.

**SRS:** CHK-02, CHK-03, I18N-03

---

#### S14 · Question: sleep  
`/checkin/2`

**Purpose:** Hours slept last night (key for bipolar).

**Layout (top to bottom):**
- Title «نمت كام ساعة امبارح؟»
- C06 NumberStepper
- Small: «تقريبًا كفاية.»
- Primary «التالي»

**Actions:**
- التالي → next

**States:** Default.

**Rules:** Value 0–16. If ≤4 for two nights the agent may add a mania item tomorrow (no visible change in UI).

**SRS:** CHK-03, RISK-01

---

#### S15 · Question: validated item  
`/checkin/3`

**Purpose:** Scale items (PHQ / GAD / ASRM / C-SSRS screener) chosen by protocol.

**Layout (top to bottom):**
- Small label of period: «خلال الأسبوعين اللي فاتوا…» when required by the scale
- Title: exact approved item text
- C07 ChoiceList with exact approved options
- Ghost «أفضّل ما أجاوبش»

**Actions:**
- Tap → next

**States:** Default.

**Rules:** Item wording verbatim from approved translation; agent can only add a short warm lead-in above it. C-SSRS items always single screen each.

**SRS:** CHK-05, I18N-03, RISK-03

---

#### S16 · Open question  
`/checkin/5`

**Purpose:** Free thought of the day.

**Layout (top to bottom):**
- Title «في حاجة شاغلة بالك النهارده؟»
- C08 TextAnswer, placeholder «اكتب اللي في بالك، ولو كلمة…»
- Small: «دكتورك هيشوف ملخص من اللي بتكتبه» (shown only if chat-sharing consent is on; else «ده لك إنت بس»)
- Primary «خلصت» ; Ghost «مش عايز أكتب دلوقتي»

**Actions:**
- خلصت → risk check → S17 (or S20 if red)

**States:** Sending: button spinner; server slow: proceed to S17 while risk runs (red still interrupts).

**Rules:** Text passes risk engine before S17 shows content.

**SRS:** CHK-02, RISK-01, CHAT-03

---

#### S17 · Check-in done  
`/checkin/done`

**Purpose:** Close warmly; offer more talk.

**Layout (top to bottom):**
- Calm check illustration (warm accent)
- Title «شكرًا إنك طمّنتنا»
- One supportive line from agent based on answers (no scores, no advice on meds)
- Primary «تمام» (→ S09) ; Secondary «عايز أتكلم أكتر» (→ S18)

**Actions:**
- As listed

**States:** Default.

**Rules:** No streaks, no counters. If orange triggered, show soft line: «هنطمّن عليك تاني بكرة بدري شوية» (no alarm words).

**SRS:** ALRT-01, CHAT-01

---


### U5 · Free talk and safety

#### S18 · Free talk (chat)  
`/chat`

**Purpose:** User talks more; agent listens.

**Layout (top to bottom):**
- AppBar «نتكلم شوية» + C03
- Banner once per day: «أنا مساعد ذكاء اصطناعي، مش دكتور ولا إنسان.»
- Messages: agent bubbles start side (RTL right) surface; user bubbles primary-soft
- Composer: text field + send; quick replies sometimes («كمّل»، «خلاص كده»)

**Actions:**
- Send → risk check → reply
- Daily cap reached → closing message + «نكمّل بكرة»

**States:** Typing indicator; send failure «ما اتبعتش، اضغط علشان تبعت تاني»; offline disables send with note.

**Rules:** Agent never diagnoses or advises medication. Every message risk-checked before reply.

**SRS:** CHAT-01..05

---

#### S19 · Concern response in chat  
`/chat`

**Purpose:** When rules/LLM detect orange-level concern inside the chat.

**Layout (top to bottom):**
- Agent message (careful wording): «اللي بتقوله مهم، وأنا عايز أطمّن عليك. هل في أفكار إنك تأذي نفسك؟»
- Two clear quick replies: «أيوه» · «لأ»
- Persistent help chip above composer: «محتاج مساعدة دلوقتي؟»

**Actions:**
- أيوه → S20 ; لأ → continue with check question; doctor notified per orange rules

**States:** Default.

**Rules:** Wording approved by clinical consultant; follows C-SSRS screener logic.

**SRS:** RISK-01..03

---

#### S20 · Safety screen  
`/safety (modal, full screen)`

**Purpose:** Immediate help when risk is red.

**Layout (top to bottom):**
- Background danger at 8% tint, no other UI chrome (no tabs, no help button)
- Title (Display): «إنت مش لوحدك»
- Line: «خلّينا نوصّلك بحد دلوقتي.»
- Danger button 64px: «اتصل بالطوارئ {123}»
- Primary button: «اتصل بـ {relative name}» (one per relative; first one shown, others under ‹أشخاص تانيين›)
- Secondary: «خط الدعم النفسي»
- Small: «بلّغنا دكتورك والناس اللي اخترتهم.» (only if true)
- Ghost bottom: «أنا بخير دلوقتي» → S21

**Actions:**
- Native calls
- أنا بخير → confirm sheet → S21

**States:** Fully offline (bundled numbers). Shows within 1 s of trigger.

**Rules:** Cannot be dismissed by back gesture for 10 s. Events logged. Never shows scores or reasons.

**SRS:** SAFE-01..03, ALRT-01, AT-01

---

#### S21 · After safety  
`/safety/after`

**Purpose:** Gentle follow-up after the user says they are OK.

**Layout (top to bottom):**
- Title «مبسوطين إنك هنا»
- Line: «هنطمّن عليك تاني بعد شوية.»
- Options: «عايز أتكلم» (S18) · «رجّعني للرئيسية» (S09)
- Card: emergency number stays visible

**Actions:**
- As listed

**States:** Default.

**Rules:** Agent schedules an extra check within 2–3 h (configurable). Alert stays open for doctor.

**SRS:** ALRT-01

---


### U6 · My circle

#### S22 · My circle  
`/circle`

**Purpose:** See and manage doctor and trusted relatives.

**Layout (top to bottom):**
- AppBar «دايرتي»
- Section «دكتوري»: PersonRow or empty card «ضيف دكتورك» (→ S23 type doctor)
- Section «ناس بثق فيهم (٣ بحد أقصى)»: PersonRows + «ضيف حد» if <3
- Section «إنت جنب»: count + link to S10
- Info line: «رأي الناس دي بيروح لدكتورك بس.»

**Actions:**
- Row → S26
- ضيف → S23

**States:** Pending invites shown with chip «مستني الموافقة» and «إلغاء الدعوة».

**Rules:** Limits: 1 doctor, 3 relatives. Doctor rows show verified badge only when verified.

**SRS:** LINK-05, LINK-08

---

#### S23 · Add someone  
`/circle/add`

**Purpose:** Choose type and explain what they will see.

**Layout (top to bottom):**
- Title «تحب تضيف مين؟»
- Two big cards: «دكتور» — «هيشوف إجاباتك وملخص كلامك (لو وافقت) ويقدر يحدد معادك» ; «حد بثق فيه» — «هيوصله تنبيه لو احتجت مساعدة، ويقدر يقول رأيه لدكتورك قبل الميعاد»
- For relative: relation picker (زوج/زوجة، أب، أم، أخ/أخت، صديق، غير ذلك) + name

**Actions:**
- Card → S24 with type

**States:** Max reached: card disabled with note «عندك ٣ بالفعل».

**Rules:** Plain wording of permissions before sharing.

**SRS:** LINK-01, LINK-06

---

#### S24 · Invite code  
`/circle/invite`

**Purpose:** Share the invite.

**Layout (top to bottom):**
- Title «ابعت الدعوة»
- Big code (LTR, monospace, 6 chars) + QR
- Buttons: «ابعت على واتساب» · «انسخ اللينك» · «شارك»
- Expiry: «الكود صالح لمدة ٣ أيام»
- For relative: toggles (C15): «يوصله تنبيه لو احتجت مساعدة» (default on) · «يقدر يبعت رأيه لدكتوري قبل الميعاد» (default on, disabled with note if no doctor yet)

**Actions:**
- Share sheets; Done → S22 (pending)

**States:** Generating: skeleton. Error: retry.

**Rules:** Invite single-use, 72 h. Toggles = link permissions.

**SRS:** LINK-01, LINK-06, CONS-02

---

#### S25 · Confirm request  
`/circle/confirm/{id}`

**Purpose:** Subject confirms that the person who accepted is the right one.

**Layout (top to bottom):**
- Push/notification opens this
- Card: avatar, name, phone (masked) «{name} قبل دعوتك»
- Question «ده الشخص الصح؟»
- Primary «أيوه، أكّد» ; Secondary «لأ، ارفض»

**Actions:**
- Confirm → link active, toast «{name} بقى في دايرتك» ; Reject → link revoked

**States:** Expired: «الطلب ده خلص».

**Rules:** Link becomes active only after confirm. Doctor link active only if doctor verified; else chip «مستني التحقق من الدكتور».

**SRS:** LINK-04

---

#### S26 · Person detail  
`/circle/person/{id}`

**Purpose:** Manage one link.

**Layout (top to bottom):**
- Header: avatar, name, relation / «دكتور»
- Permissions (C15) as in S24 for relatives; for doctor: «يشوف ملخص الكلام الحر» toggle
- Info: «بقى في دايرتك من ١٠ نوفمبر»
- Danger ghost «شيله من دايرتي»

**Actions:**
- Remove → confirm sheet «متأكد؟ مش هيوصله أي حاجة تاني.» → revoked

**States:** Default.

**Rules:** Changes effective immediately; logged. Removing doctor stops relative reports.

**SRS:** LINK-06, LINK-07, CONS-04

---


### U7 · When I am someone's trusted person

#### S27 · Person I support  
`/supporting/{id}`

**Purpose:** What a relative can do for this person — no clinical data.

**Layout (top to bottom):**
- Header: name, «اختارك تكون جنبه»
- Card: next appointment date only (if report requested)
- Primary «ابعت رأيك قبل الميعاد» (when pending)
- Secondary «أنا قلقان عليه/عليها» (→ S29)
- Info box: «إنت مش بتشوف إجاباته، وهو مش بيشوف كلامك. رأيك بيروح للدكتور بس.»
- Ghost «اخرج من الدايرة دي»

**Actions:**
- As listed

**States:** No pending: button hidden, line «مفيش حاجة مطلوبة دلوقتي».

**Rules:** Never shows mood, check-ins, alerts history.

**SRS:** REL-04, REL-05

---

#### S28 · Pre-session report  
`/report/{token}`

**Purpose:** 5–7 observer questions, one per screen, plus open question.

**Layout (top to bottom):**
- Progress dots
- Title example: «في الأسبوعين اللي فاتوا، نومه كان عامل إزاي؟»
- Options: «أقل من العادي بكتير · أقل شوية · زي العادي · أكتر شوية · أكتر بكتير»
- Other items: mood swings, medication, daily activities, worrying behaviour (with examples), open: «في حاجة عايز الدكتور يعرفها؟»
- Final: «ابعت»

**Actions:**
- Each tap auto-advances; ابعت → thanks screen

**States:** Draft saved locally; link expired: «الطلب ده خلص».

**Rules:** Same content as R03. ≤3 minutes.

**SRS:** REL-01, REL-02

---

#### S29 · Concern report  
`/supporting/{id}/concern`

**Purpose:** Relative raises a worry any time.

**Layout (top to bottom):**
- Title «إيه اللي قلقك؟»
- Quick chips: مش بينام · بيتكلم عن الموت · ساب الدوا · عصبي جدًا · بيصرف كتير · منعزل · حاجة تانية
- Text field
- Agent may ask 1–2 clarifying questions inline
- Always-visible line: «لو في خطر دلوقتي، كلّم {emergency}» with call button

**Actions:**
- Send → risk assessment → confirmation «وصل للدكتور» or red-level guidance screen with call buttons

**States:** Default.

**Rules:** Never tells the relative the subject's risk level; only what to do now.

**SRS:** REL-03, RISK-01

---

#### S30 · Alert received (relative)  
`push → /alert/{id}`

**Purpose:** Clear guidance when someone they support may be in danger.

**Layout (top to bottom):**
- Push text: «{name} ممكن يكون محتاج دعم دلوقتي. افتح علشان تعرف تعمل إيه.»
- Screen: Title «{name} محتاج حد جنبه»
- Steps: ١ كلّمه دلوقتي (call button) ٢ لو مش بيرد أو في خطر، كلّم الطوارئ {number} ٣ خليك معاه
- Button «اتصلت وهو بخير» (feedback to doctor)

**Actions:**
- Call buttons; feedback button

**States:** Offline: numbers still visible.

**Rules:** No clinical details, no reasons, no scores.

**SRS:** ALRT-01, ALRT-02

---


### U8 · Settings, privacy, notifications

#### S31 · Settings  
`/settings`

**Purpose:** All preferences.

**Layout (top to bottom):**
- Rows: الاسم · اللغة وطريقة الكلام (S04) · معاد السؤال (S07) · الإشعارات · قفل التطبيق (Later) · الخصوصية والموافقات (S32) · عن اطمّن · تسجيل خروج · حذف الحساب (S33)

**Actions:**
- Rows open respective screens

**States:** Default.

**Rules:** —

**SRS:** AUTH-05, CONS-04

---

#### S32 · Privacy and consents  
`/settings/privacy`

**Purpose:** Show and change every sharing consent.

**Layout (top to bottom):**
- Title «مين بيشوف إيه»
- Per person: C15 toggles with current state
- Section «بياناتي»: «نزّل نسخة من بياناتي» · «سياسة الخصوصية»
- Line: «آخر تحديث للموافقة: نسخة ٢ — ١٠ ديسمبر»

**Actions:**
- Toggle → confirm toast; Export → request created, email/SMS when ready

**States:** Default.

**Rules:** Re-consent banner when a new consent version exists.

**SRS:** CONS-03, CONS-04, ADM-07

---

#### S33 · Delete account  
`/settings/delete`

**Purpose:** Irreversible action with clear consequences.

**Layout (top to bottom):**
- Title «حذف الحساب»
- List of consequences (data deleted within 30 days, circle links removed, doctor loses access)
- Field: type «احذف» to confirm
- Danger «احذف حسابي»

**Actions:**
- Delete → OTP re-verify → done screen

**States:** Error: retry.

**Rules:** Two-step confirmation.

**SRS:** AUTH-06

---

#### S34 · Notification copy  
`OS`

**Purpose:** Neutral, private notification texts.

**Layout (top to bottom):**
- Daily: «وقت سؤال النهارده»
- Reminder: «لسه عندك دقيقتين؟»
- Relative report: «{name} طالب رأيك قبل ميعاد الخميس»
- Confirm link: «{name} قبل دعوتك — أكّد»
- Lock-screen privacy: never include «نفسي»، «اكتئاب»، «خطر» on daily/reminder pushes

**Actions:**
- Tap → deep link

**States:** —

**Rules:** Red alert pushes to relatives are the only exception that may say «محتاج دعم دلوقتي».

**SRS:** CHK-01, ALRT-02

---


### R · Trusted relative on the web (no install)

#### R01 · WhatsApp / SMS message  
`external`

**Purpose:** Invite the relative to report before the session.

**Layout (top to bottom):**
- Text: «أهلًا {relative}. {subject} اختارك تكون جنبه في اطمّن. ميعاده مع الدكتور يوم الخميس، وهيفيد لو قلت رأيك في ٣ دقايق: {link}»

**Actions:**
- Link → R02

**States:** —

**Rules:** No clinical words. Link token single-use until submitted, expires after appointment.

**SRS:** REL-01

---

#### R02 · Web sign-in  
`/r/{token}`

**Purpose:** Verify the relative.

**Layout (top to bottom):**
- Mobile-first page, logo, Title «أهلًا {relative}»
- Line: «هنبعت كود على رقمك علشان نتأكد إنه إنت.» + button
- C14 OTP
- Privacy line: «{subject} مش هيشوف إجاباتك. رأيك بيروح للدكتور بس.»

**Actions:**
- Verified → R03

**States:** Expired token: «الرابط ده خلص» + contact line.

**Rules:** Same OTP rules as S03.

**SRS:** LINK-03

---

#### R03 · Report questions  
`/r/{token}/q/{n}`

**Purpose:** Same items as S28.

**Layout (top to bottom):**
- As S28, web layout max-width 480px centred

**Actions:**
- Next/back; final submit

**States:** Autosave to session; network error keeps answers.

**Rules:** —

**SRS:** REL-02

---

#### R04 · Thanks + concern  
`/r/{token}/done`

**Purpose:** Close and offer next steps.

**Layout (top to bottom):**
- Title «شكرًا، رأيك وصل للدكتور»
- Card: «عايز تتابع من التطبيق؟» + store buttons (optional)
- Secondary «عندي قلق تاني» → concern form (as S29)
- Emergency line with number

**Actions:**
- As listed

**States:** —

**Rules:** —

**SRS:** REL-03

---


### D · Doctor web (desktop first, works on tablet)

#### D0 · Sign-in + MFA  
`/doctor/login`

**Purpose:** Secure sign-in; verification state.

**Layout (top to bottom):**
- Email, password, then 6-digit authenticator/SMS code
- Pending verification state page: «حسابك تحت المراجعة. هنبلّغك خلال ٢٤ ساعة.» with uploaded licence status

**Actions:**
- Success → D1

**States:** Errors inline; lock after 5 attempts.

**Rules:** MFA mandatory.

**SRS:** AUTH-02, AUTH-03

---

#### D1 · Triage list  
`/doctor`

**Purpose:** See in 30 seconds who needs attention.

**Layout (top to bottom):**
- Top bar: logo, search, «ادعُ مستخدم جديد» (→ D4 invite), profile
- Summary chips: أحمر مفتوح (n) · برتقالي (n) · أصفر (n) · مواعيد الأسبوع (n)
- C20 table columns: الاسم · المستوى (C19) · آخر تغيير · المزاج ٧ أيام (sparkline) · النوم ٧ أيام · آخر check-in · الميعاد الجاي · تقرير القريب (✓/مستني/—)
- Filters: المستوى، فوّت check-ins، عنده ميعاد الأسبوع ده

**Actions:**
- Row → D2 ; red chip → first open red alert D4

**States:** Empty: «لسه ما عندكش مستخدمين. ادعُ أول واحد.» Loading skeleton rows.

**Rules:** Sort default: open red → orange → yellow → most recent change. Reading a row is audited when D2 opens.

**SRS:** DOC-01, ALRT-03

---

#### D2 · Follow-up record  
`/doctor/p/{id}`

**Purpose:** Full picture of one person.

**Layout (top to bottom):**
- Header: name, age, protocol modules chips, consent indicators, next appointment, actions (تحديد ميعاد، تعديل البروتوكول، ملخص الزيارة)
- Charts grid: mood, sleep, PHQ-9 weekly, GAD-7 weekly, ASRM, medication adherence — 30/90 days, alerts as markers
- Alerts timeline with source (rules/LLM) and ack state
- Relative reports list (date, who, key flags)
- Chat summary (weekly) + «افتح المحادثة كاملة» only if consented

**Actions:**
- Actions open D4 panels; report row opens detail drawer

**States:** No data yet; consent revoked → banner «المستخدم وقف المشاركة في {date}».

**Rules:** Every open logged in auditLog.

**SRS:** DOC-02, CHAT-05, REL-05

---

#### D3 · Pre-visit summary  
`/doctor/p/{id}/summary`

**Purpose:** One page to read before the session.

**Layout (top to bottom):**
- Header: period, generated time, model/prompt version (small)
- Sections: الاتجاه العام · أهم التغيرات · التنبيهات · رأي القريب · اختلافات بين كلام المستخدم والقريب (highlighted rows with both statements side by side) · أسئلة مقترحة للجلسة
- Each statement has a citation chip linking to the data point
- Print / PDF (Later)

**Actions:**
- Citation → D2 at that date

**States:** Not generated yet: «هيتعمل قبل الميعاد بـ ٢٤ ساعة» + «اعمله دلوقتي».

**Rules:** Summary never shows unverified claims without citation.

**SRS:** SUM-01, SUM-02

---

#### D4 · Alert, protocol, appointment, invite  
`/doctor/alerts/{id}`

**Purpose:** Act on an alert and manage settings.

**Layout (top to bottom):**
- Alert panel: level, time, reasons (rules + LLM text), what the user saw (S20 yes/no), relatives notified + delivery status, buttons «استلمت» and «اتصلت بالمستخدم» with note field
- Protocol panel: module checkboxes (مزاج يومي، اكتئاب، قلق، ثنائي القطب، تقييم الخطر), frequency
- Appointment panel: date/time picker; shows «هيتبعت طلب رأي للقريب قبلها بيومين»
- Invite panel: generate code/QR for a new user

**Actions:**
- Acknowledge stops re-sends; saves notes

**States:** Unacked red > 15 min: banner re-sent; > 60 min ops sees it.

**Rules:** —

**SRS:** ALRT-01..04, DOC-03, APPT-01, LINK-02

---


### A · Admin web

#### A1 · Business overview  
`/admin`

**Purpose:** Business health without clinical content.

**Layout (top to bottom):**
- KPI tiles: active users, active doctors, clinics, MRR, 30-day retention, check-in completion rate
- Breakdown by country (EG/AE/SA) table
- Trend charts 90 days
- Clinics table: name, country, plan, doctors, active users, status

**Actions:**
- Clinic row → clinic detail (plan, billing — Later)

**States:** Loading skeleton; empty country rows show «—».

**Rules:** Aggregated, de-identified only.

**SRS:** ADM-04

---

#### A2 · Operations  
`/admin/ops`

**Purpose:** Verification, alert health, config.

**Layout (top to bottom):**
- Tab «تحقق الأطباء»: queue table (name, licence no, authority, country, uploaded file, submitted) + Approve / Reject with reason
- Tab «صحة التنبيهات»: unacknowledged reds by age (no names/content — IDs only), delivery failures by channel, p99 dispatch time
- Tab «إعدادات البلاد»: emergency numbers, hotlines, consent version per country — edit requires clinical_reviewer approval
- Tab «طلبات البيانات»: export/delete requests with status
- Tab «التكلفة»: LLM cost per active user, latency

**Actions:**
- Approve → doctor notified; config change → pending approval

**States:** Each tab has empty/error states.

**Rules:** Role-based tabs (ops, support, finance, clinical_reviewer, super_admin). All actions audited.

**SRS:** ADM-01..07

---

## 6. UI acceptance checklist (every screen)

| Check | Pass when |
|---|---|
| Layout order | Elements appear in the listed order, RTL and LTR. |
| Copy | Strings come from i18n keys; Arabic matches the card. |
| States | Loading, empty, error, offline exist. |
| Help | C03 present (except S20), opens S12 in ≤ 1 s. |
| Safety | S20 appears ≤ 1 s after a red trigger, works offline, calls work. |
| Privacy | No clinical data on relative screens (S10, S27–S30, R); no names/content on admin ops; neutral notifications. |
| Accessibility | Screen reader in Arabic and English; 200% text without clipping; contrast passes. |
| Touch | Targets ≥ 48×48; answer rows ≥ 56 high. |
| Tone | No forbidden words; no streaks, missed-day counters or red for low mood. |

## 7. Prompt to hand a screen to an AI coding tool

```
You are building the Itmen app (Expo React Native + TypeScript, monorepo).
Follow these documents exactly:
- UI/UX requirements: sections 2 (foundations) and 3 (components), and screen card {ID}.
- SRS requirements listed on that card.

Build screen {ID} only:
1. Use components from packages/ui (create any missing one exactly as specified in section 3).
2. Keep the element order and Arabic copy from the card; put strings in packages/i18n/ar.json under keys "{ID}.*" and add English in en.json.
3. Implement every state listed (default, loading, empty, error, offline).
4. RTL first; verify LTR mirror.
5. Do not add features, text or colours that are not in the card or tokens.
6. Add a screen test that checks the element order and the states.
Show me the files you changed and a short list of any assumption you made.
```

> Clinical wording (scale items, risk questions, safety copy) must be approved by the clinical consultant before use with real users.
