export type CountryCode = 'EG' | 'AE' | 'SA';
export type Locale = 'ar' | 'en';
export type Dialect = 'egyptian' | 'gulf' | 'msa' | 'english';
export type RiskLevel = 0 | 1 | 2 | 3;
/**
 * Check-in modules. 'mood' is the always-on core; 'risk' turns on the scheduled safety screen;
 * 'lifestyle' tags the rotating eating/activity/social/sleep-quality items; 'side_effects' is
 * switched on automatically when the doctor has recorded a medication plan.
 */
export type ProtocolModuleId =
  | 'mood'
  | 'depression'
  | 'anxiety'
  | 'panic'
  | 'bipolar'
  | 'psychosis'
  | 'ocd'
  | 'ptsd'
  | 'substance'
  | 'eating'
  | 'side_effects'
  | 'lifestyle'
  | 'risk';
export type LoginRole = 'client' | 'doctor' | 'admin';

/**
 * How the app and the AI address the user grammatically (Arabic is gendered).
 * 'unspecified' = user preferred not to say; default (masculine) Arabic forms are used
 * in fixed text and the AI avoids gendered forms where it can.
 */
export type AddressForm = 'male' | 'female' | 'unspecified';

export interface AdminMember {
  uid: string;
  displayName: string;
  email?: string;
  phone?: string;
  roleLabel?: string;
  status: 'pending' | 'active' | 'revoked';
  inviteId?: string;
  approvedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminInvite {
  id: string;
  displayName: string;
  contactType: 'email' | 'phone';
  email?: string;
  phone?: string;
  roleLabel?: string;
  status: 'open' | 'claimed' | 'revoked';
  createdBy: string;
  claimedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  locale: Locale;
  dialect: Dialect;
  country: CountryCode;
  checkinTime: string; // e.g., "21:00"
  /** Daily check-in reminder opt-in. Synced with notificationPrefs.checkin_reminder. */
  reminderEnabled: boolean;
  /** Per-type notification enable/disable overrides (missing keys default to enabled). */
  notificationPrefs?: NotificationPreferences;
  consentVersion: number;
  consentSignedAt?: string;
  /** User confirmed they are 18+ at sign-up. Required for non-doctor accounts. */
  ageConfirmed18?: boolean;
  ageConfirmedAt?: unknown;
  /** Chosen after first sign-up; missing on older accounts until they answer. */
  addressForm?: AddressForm;
  isDoctor: boolean;
  doctorStatus: 'none' | 'pending' | 'verified' | 'rejected';
  /** Admin-controlled account state. Missing defaults to 'active'. */
  accountStatus?: 'active' | 'suspended';
  suspendedReason?: string;
  suspendedAt?: string;
  suspendedBy?: string;
  theme: 'light' | 'dark';
  photoUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DoctorProfile {
  uid: string;
  displayName: string;
  licenseNo: string;
  authority: string;
  country: CountryCode;
  clinicName: string;
  status: 'pending' | 'verified' | 'rejected';
  verifiedBy?: string;
  rejectionReason?: string;
  photoUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DoctorSignupRequestStatus = 'pending' | 'approved' | 'rejected';

export interface DoctorSignupRequest {
  id: string;
  displayName: string;
  email: string;
  phone: string;
  country: CountryCode;
  licenseNo: string;
  authority: string;
  clinicName: string;
  status: DoctorSignupRequestStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  approvedUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ResolvedAccountState =
  | 'admin'
  | 'doctor'
  | 'client'
  | 'doctor_pending'
  | 'doctor_rejected';


export interface LinkPermissions {
  receiveAlerts: boolean;
  submitReports: boolean;
  viewReportContentBySubject: boolean;
}

export type DoctorRole = 'psychiatrist' | 'psychologist' | 'cbt_therapist' | 'therapist';

export interface CareLink {
  id: string; // `${subjectUid}_${memberUid}_${type}`
  subjectUid: string;
  memberUid: string;
  subjectName: string;
  memberName: string;
  type: 'doctor' | 'relative';
  relation: string;
  doctorRole?: DoctorRole;
  canPrescribe?: boolean;
  permissions: LinkPermissions;
  status: 'pending' | 'active' | 'revoked' | 'suspended';
  consentVersion: number;
  inviteCode?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CareInvite {
  code: string;
  creatorUid: string;
  creatorName: string;
  creatorRole: 'subject' | 'doctor';
  targetType: 'doctor' | 'relative' | 'patient';
  relation: string;
  doctorRole?: DoctorRole;
  canPrescribe?: boolean;
  permissions: LinkPermissions;
  status: 'open' | 'accepted' | 'confirmed' | 'revoked';
  acceptedByUid?: string;
  acceptedByName?: string;
  expiresAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubjectConsent {
  shareWithDoctor: boolean;
  shareChatWithDoctor: boolean;
  alertTrustedContact: boolean;
  allowRelativeReports: boolean;
  version: number;
  signedAt?: string;
}

export interface SubjectRecord {
  uid: string;
  displayName: string;
  country: CountryCode;
  dialect: Dialect;
  protocolIds: ProtocolModuleId[];
  consent: SubjectConsent;
  currentRiskLevel: RiskLevel;
  nextAppointmentAt?: string;
  lastCheckinDate?: string;
  lastMood?: number;
  lastSleep?: number;
  missedStreak?: number;
  isSyntheticDemo?: boolean;
  demoOwnerUid?: string;
  /** UID of the single active doctor allowed to prescribe/update medications (psychiatrist). */
  prescribingDoctorUid?: string;
  photoUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CheckinAnswer {
  questionId: string;
  module: ProtocolModuleId;
  value: number | string | boolean;
  label?: string;
}

export interface DeterministicScores {
  mood?: number; // 1-5 scale mapped to 0-10
  energy?: number; // 1-5
  sleepHours?: number; // 0-16
  anxiety?: number; // 0-3
  medicationTaken?: boolean;
  missedMedicationIds?: string[];
  missedMedicationNames?: string[];
  /**
   * Raw daily item values keyed by question id (e.g. dep_interest: 0..3). These are
   * "daily indicators", NOT validated scale totals; thresholds are set by the clinical consultant.
   */
  indicators?: Record<string, number>;
  /** Highest safety step answered above zero today: 1 = passive wish, 2 = active thoughts. */
  safetyStep?: number;
  /** Graded passive safety answer (0=none, 1=fleeting, 2=several times, 3=persistent). */
  safetyPassiveLevel?: number;
  /** Graded active safety answer (0=none, 1=mild/full control, 2=moderate/no plan, 3=strong/hard to control, 4=severe/cannot control/plan/intent). */
  safetyActiveLevel?: number;
  /**
   * Unified safety severity tier:
   * 0 = none, 1 = mild passive wish, 2 = moderate/persistent passive OR mild active in full control,
   * 3 = moderate active (no plan) OR strong/hard to control, 4 = severe (cannot control / plan / intent).
   */
  safetySeverity?: 0 | 1 | 2 | 3 | 4;
  /** Client stability index (0–100, higher = more stable). Calculated deterministically. */
  stabilityScore?: number;
  /** Human-readable stability band derived from stabilityScore and acute risk signals. */
  stabilityBand?: 'stable' | 'watch' | 'elevated' | 'critical';
  /** Cumulative risk burden score (0–100, higher = greater risk). */
  riskScore?: number;
  /** @deprecated legacy scaled single items (interest x2). Read only, for old check-ins. */
  phq2?: number;
  /** @deprecated legacy scaled single item (nervous x2). */
  gad2?: number;
  /** @deprecated legacy scaled single item (elevated x3). */
  asrm?: number;
  /** True when active suicidal thoughts were reported (safety step 2 level >= 2, or legacy C-SSRS yes). */
  cssrsFlag?: boolean;
}

export type QuestionnaireId = 'phq9' | 'gad7';

/** A full validated questionnaire taken periodically (outside the daily check-in). */
export interface QuestionnaireResult {
  id?: string;
  instrument: QuestionnaireId;
  date: string; // YYYY-MM-DD
  items: number[];
  total: number;
  createdAt?: unknown;
}

export interface DailyCheckin {
  date: string; // YYYY-MM-DD
  answers: CheckinAnswer[];
  scores: DeterministicScores;
  freeText?: string;
  riskLevel: RiskLevel;
  riskReasons: string[];
  riskSource: 'rules' | 'llm' | 'combined';
  missed: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id?: string;
  role: 'user' | 'agent';
  text: string;
  riskLevel: RiskLevel;
  riskReason?: string;
  dayKey: string;
  createdAt?: unknown;
}

export interface ClinicalAlert {
  id?: string;
  level: 1 | 2 | 3;
  reasons: string[];
  source: 'rules' | 'llm' | 'combined' | 'relative_concern';
  safetyScreenShown: boolean;
  ackAt?: string;
  ackByUid?: string;
  doctorNote?: string;
  contactCalledBack?: boolean;
  deliveries?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RelativeAlertNotice {
  id?: string;
  subjectUid: string;
  subjectName: string;
  relativeUid: string;
  alertId: string;
  country: CountryCode;
  emergencyNumber: string;
  status: 'sent' | 'acknowledged';
  calledAndOk?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type NotificationKind =
  | 'safety_alert_relative'
  | 'clinical_alert_doctor'
  | 'relative_concern_doctor'
  | 'appointment_scheduled'
  | 'medication_plan_updated'
  | 'report_request_relative'
  | 'checkin_reminder'
  | 'doctor_application'
  | 'doctor_verification_result'
  | 'circle_joined';

export type NotificationPreferences = Partial<Record<NotificationKind, boolean>>;

export interface NotificationDelivery {
  channel: 'push' | 'sms' | 'whatsapp';
  status: 'sent' | 'failed' | 'skipped';
  attempt: number;
  at: string; // ISO time
  detail?: string;
}

/**
 * In-app inbox item for any role (notifications/{id}). Written by the server only;
 * the recipient may only mark it read or acknowledged. Relative notifications never carry
 * clinical data (no level, scores or reasons) — only who needs a call and the emergency number.
 */
export interface AppNotification {
  id?: string;
  recipientUid: string;
  kind: NotificationKind;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  /** In-app route hint, e.g. "patient:<uid>" for doctors or "supporting" for relatives. */
  target?: string;
  subjectUid?: string;
  alertId?: string;
  /** Doctor/clinical notifications only. */
  level?: 1 | 2 | 3;
  requiresAck: boolean;
  ackAt?: unknown;
  readAt?: unknown;
  attempts: number;
  nextAttemptAt?: string | null;
  deliveries: NotificationDelivery[];
  createdAt?: unknown;
}

/** What the server actually delivered for one alert (shown honestly on the safety screen). */
export interface AlertDispatchResult {
  ok: boolean;
  /** People who got at least one push, SMS or WhatsApp. */
  deliveredCount: number;
  /** People who only got an in-app notice (they see it when they open the app). */
  inAppOnlyCount: number;
  recipientCount: number;
  reason?: string;
}

export interface Appointment {
  id?: string;
  at: string;
  doctorUid: string;
  doctorName: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RelativeReportAnswer {
  questionId: string;
  label: string;
  value: string;
  score: number;
}

export interface RelativeReport {
  id?: string;
  relativeUid: string;
  relativeName: string;
  type: 'pre_session' | 'concern';
  appointmentId?: string;
  answers: RelativeReportAnswer[];
  concernChips?: string[];
  freeText?: string;
  riskLevel: RiskLevel;
  riskReasons: string[];
  submittedAt: string;
  createdAt?: unknown;
}

export interface DiscrepancyItem {
  topic: string;
  subjectStatement: string;
  relativeStatement: string;
  dateRef: string;
}

export interface PreVisitSummary {
  id?: string;
  period: string;
  text: string;
  trendSummary?: string;
  discrepancies: DiscrepancyItem[];
  suggestedQuestions: string[];
  citations: string[];
  modelVersion: string;
  promptVersion: string;
  generatedAt: string;
  createdAt?: unknown;
}

export interface PlatformConfig {
  country: CountryCode;
  emergencyAmbulance: string;
  emergencyPolice: string;
  mentalHealthHotline: string;
  consentVersion: number;
  trialDays?: number; // Admin-configured free trial period in days (0..90, default 14)
  doctorCommissionPct?: number; // Admin-configured doctor commission % (0..90, default 20)
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface Clinic {
  id?: string;
  name: string;
  country: CountryCode;
  plan: 'starter' | 'clinic' | 'hospital';
  status: 'active' | 'suspended';
  doctorsCount: number;
  activeUsersCount: number;
  mrrUsd: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id?: string;
  actorUid: string;
  action: string;
  subjectUid?: string;
  reason?: string;
  at?: unknown;
}

export type CurrencyCode = 'EGP' | 'AED' | 'SAR' | 'USD';
export type PlanCountryScope = CountryCode | 'ALL';
export type PaymentMethod = 'bank_transfer' | 'instapay' | 'card' | 'cash' | 'admin_manual';
export type PaymentStatus = 'pending' | 'paid' | 'rejected' | 'refunded';
export type PatientSubscriptionStatus = 'pending' | 'active' | 'expired' | 'cancelled';

export interface SubscriptionPlan {
  id: string;
  nameAr: string;
  nameEn: string;
  descriptionAr?: string;
  descriptionEn?: string;
  durationMonths: number; // 1 = monthly, or custom multi-month (e.g. 3, 6, 12)
  amount: number; // Exact Admin-specified price for the plan period
  currency: CurrencyCode;
  country: PlanCountryScope;
  isActive: boolean;
  updatedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PatientSubscription {
  subjectUid: string;
  patientName: string;
  planId: string;
  planName: string;
  durationMonths: number;
  amountPaid: number;
  /** Single-doctor base plan price for this active cycle. */
  baseAmount?: number;
  /** Number of paid doctor slots included in this subscription (1..10, legacy defaults to 1). */
  doctorSlots?: number;
  /** Latest full subscription payment ID for idempotent commission creation across the cycle. */
  cyclePaymentId?: string;
  /** Doctor UIDs already credited commission for the current subscription cycle. */
  commissionedDoctorUids?: string[];
  currency: CurrencyCode;
  status: PatientSubscriptionStatus;
  startedAt: string;
  expiresAt: string;
  updatedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PaymentKind = 'subscription' | 'upgrade_doctor_slot';

export interface PaymentRecord {
  id: string;
  patientUid: string;
  patientName: string;
  planId: string;
  planName: string;
  durationMonths: number;
  paymentKind?: PaymentKind;
  previousDoctorCount?: number;
  baseAmount?: number;
  surchargeAmount?: number;
  doctorCount?: number;
  amount: number;
  currency: CurrencyCode;
  method: PaymentMethod;
  referenceCode?: string;
  status: PaymentStatus;
  reviewedBy?: string;
  note?: string;
  paidAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DoctorNoteCategory = 'general' | 'medication' | 'therapy' | 'risk' | 'followup';

export interface DoctorNote {
  id: string;
  subjectUid: string;
  authorUid: string;
  authorName: string;
  authorRole: DoctorRole;
  category: DoctorNoteCategory;
  text: string;
  createdAt?: unknown;
}

export type DoctorCommissionStatus = 'held' | 'settled' | 'reversed';
export type DoctorSettlementMethod = 'bank_transfer' | 'instapay' | 'cash' | 'other';

export interface DoctorCommission {
  id: string;
  doctorUid: string;
  doctorName: string;
  doctorRole: DoctorRole;
  patientUid: string;
  patientName: string;
  paymentId: string;
  planName: string;
  durationMonths: number;
  baseAmount: number;
  surchargeAmount: number;
  paymentAmount: number;
  allocatedAmount: number;
  commissionRatePct: number;
  commissionAmount: number;
  currency: CurrencyCode;
  status: DoctorCommissionStatus;
  settlementId?: string;
  settledAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DoctorSettlement {
  id: string;
  doctorUid: string;
  doctorName: string;
  amount: number;
  currency: CurrencyCode;
  commissionCount: number;
  commissionIds: string[];
  method: DoctorSettlementMethod;
  referenceCode?: string;
  note?: string;
  settledBy: string;
  settledAt: string;
  createdAt?: unknown;
}

export type MedicationForm = 'tablet' | 'capsule' | 'liquid' | 'drops' | 'injection' | 'other';
export type DoseUnit = 'mg' | 'ml' | 'mcg' | 'g' | 'tab' | 'drop';
export type MedicationFrequency =
  | 'once_daily'
  | 'twice_daily'
  | 'three_times_daily'
  | 'as_needed'
  | 'weekly';
export type TimeOfDaySlot = 'morning' | 'afternoon' | 'evening' | 'bedtime';
export type MedicationStatus = 'active' | 'tapering' | 'stopped';
export type MedicationMissedReason =
  | 'forgot'
  | 'side_effects'
  | 'ran_out'
  | 'felt_better'
  | 'cost'
  | 'other';

export interface TaperStep {
  stepOrder: number;
  doseAmount: number;
  doseUnit: DoseUnit;
  doseRatioLabel?: string;
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD inclusive
  note?: string;
}

export interface Medication {
  id: string;
  name: string;
  form: MedicationForm;
  doseAmount: number;
  doseUnit: DoseUnit;
  doseLabel?: string;
  frequency: MedicationFrequency;
  timesOfDay: TimeOfDaySlot[];
  instructions?: string;
  status: MedicationStatus;
  startDate: string; // YYYY-MM-DD
  taperSteps: TaperStep[];
  stopDate?: string; // YYYY-MM-DD (complete discontinuation date)
  stopReason?: string;
  prescribedByUid: string;
  prescribedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MedicationLogEntry {
  medId: string;
  medName: string;
  prescribedDoseAmount: number;
  prescribedDoseUnit: DoseUnit;
  isTapering: boolean;
  status: 'taken' | 'missed' | 'skipped';
  missedReason?: MedicationMissedReason;
  note?: string;
  loggedAt: string;
}

export interface DailyMedicationLog {
  date: string; // YYYY-MM-DD (doc id)
  entries: MedicationLogEntry[];
  takenCount: number;
  missedCount: number;
  skippedCount: number;
  source: 'home' | 'checkin';
  createdAt?: unknown;
  updatedAt?: unknown;
}

