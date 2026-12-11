export type CountryCode = 'EG' | 'AE' | 'SA';
export type Locale = 'ar' | 'en';
export type Dialect = 'egyptian' | 'gulf' | 'msa' | 'english';
export type RiskLevel = 0 | 1 | 2 | 3;
export type ProtocolModuleId = 'mood' | 'depression' | 'anxiety' | 'bipolar' | 'risk';

export interface UserProfile {
  uid: string;
  displayName: string;
  locale: Locale;
  dialect: Dialect;
  country: CountryCode;
  checkinTime: string; // e.g., "21:00"
  reminderEnabled: boolean;
  consentVersion: number;
  consentSignedAt?: string;
  isDoctor: boolean;
  doctorStatus: 'none' | 'pending' | 'verified' | 'rejected';
  theme: 'light' | 'dark';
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LinkPermissions {
  receiveAlerts: boolean;
  submitReports: boolean;
  viewReportContentBySubject: boolean;
}

export interface CareLink {
  id: string; // `${subjectUid}_${memberUid}_${type}`
  subjectUid: string;
  memberUid: string;
  subjectName: string;
  memberName: string;
  type: 'doctor' | 'relative';
  relation: string;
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
  phq2?: number;
  gad2?: number;
  asrm?: number;
  cssrsFlag?: boolean;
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
