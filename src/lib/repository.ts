import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { BUNDLED_SAFETY_CONFIG, CONSENT_VERSION } from '../shared/safetyConfig';
import {
  calculateDoctorCommissions,
  clampCommissionPct,
  DEFAULT_DOCTOR_COMMISSION_PCT,
  isPrescribingRole,
  isValidDoctorRole,
  resolveDoctorRole,
  roundMoney,
} from '../shared/careTeam';
import { buildDemoPersonas } from '../shared/demoPersonas';
import {
  AdminInvite,
  AdminMember,
  AuditLog,
  CareInvite,
  CareLink,
  ChatMessage,
  Clinic,
  ClinicalAlert,
  CountryCode,
  CurrencyCode,
  DailyCheckin,
  QuestionnaireResult,
  DailyMedicationLog,
  DoctorCommission,
  DoctorNote,
  DoctorNoteCategory,
  DoctorProfile,
  DoctorRole,
  DoctorSettlement,
  DoctorSettlementMethod,
  DoctorSignupRequest,
  DoseUnit,
  LinkPermissions,
  Medication,
  MedicationForm,
  MedicationFrequency,
  MedicationLogEntry,
  PatientSubscription,
  PatientSubscriptionStatus,
  PaymentKind,
  PaymentMethod,
  PaymentRecord,
  PlanCountryScope,
  PlatformConfig,
  PreVisitSummary,
  ProtocolModuleId,
  RelativeAlertNotice,
  RelativeReport,
  RiskLevel,
  SubjectConsent,
  SubjectRecord,
  SubscriptionPlan,
  TaperStep,
  TimeOfDaySlot,
  UserProfile,
} from '../shared/types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { notifyAlert, notifyEvent } from './notifications';

/**
 * Triggers server-side idempotent commission assignment when a doctor joins a patient's
 * active subscription using a pre-paid doctor slot (e.g. after upgrading 1 -> 2 doctors).
 */
export async function syncDoctorSlotCommissions(subjectUid: string): Promise<void> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch('/api/commissions/sync-slot', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ subjectUid }),
    });
  } catch {
    // Non-blocking: admin can still see and track doctor links cleanly.
  }
}

function makeSafeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function makeInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function todayDateId(): string {
  return new Date().toISOString().slice(0, 10);
}

// ─── Audit Log ───────────────────────────────────────────────────────────────
export async function logAudit(entry: Omit<AuditLog, 'id' | 'at'>): Promise<void> {
  const id = makeSafeId('aud');
  const path = `auditLog/${id}`;
  try {
    await setDoc(doc(db, 'auditLog', id), {
      actorUid: entry.actorUid,
      action: entry.action.slice(0, 80),
      ...(entry.subjectUid ? { subjectUid: entry.subjectUid.slice(0, 128) } : {}),
      ...(entry.reason ? { reason: entry.reason.slice(0, 300) } : {}),
      at: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listAuditLogs(): Promise<AuditLog[]> {
  const path = 'auditLog';
  try {
    const q = query(collection(db, path), orderBy('at', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as AuditLog) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ─── User Profile & Subject Initialization ───────────────────────────────────
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function getUserPrivateInfo(
  uid: string
): Promise<{ email?: string; phone?: string } | null> {
  const path = `users/${uid}/private/info`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (!snap.exists()) return null;
    const d = snap.data() as { email?: string; phone?: string };
    return {
      ...(typeof d.email === 'string' && d.email ? { email: d.email } : {}),
      ...(typeof d.phone === 'string' && d.phone ? { phone: d.phone } : {}),
    };
  } catch {
    return null;
  }
}

export async function createOrUpdateUserProfile(
  uid: string,
  payload: Omit<UserProfile, 'uid' | 'createdAt' | 'updatedAt'>,
  isNew: boolean,
  email?: string | null,
  phone?: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const cleanName = payload.displayName.trim().slice(0, 80) || 'User';
    if (isNew) {
      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName: cleanName,
        locale: payload.locale,
        dialect: payload.dialect,
        country: payload.country,
        checkinTime: payload.checkinTime,
        reminderEnabled: payload.reminderEnabled,
        consentVersion: payload.consentVersion,
        ...(payload.consentSignedAt ? { consentSignedAt: payload.consentSignedAt } : {}),
        ...(payload.ageConfirmed18 ? { ageConfirmed18: true, ageConfirmedAt: serverTimestamp() } : {}),
        ...(payload.addressForm ? { addressForm: payload.addressForm } : {}),
        isDoctor: payload.isDoctor,
        doctorStatus: payload.doctorStatus,
        theme: payload.theme,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid), {
        displayName: cleanName,
        locale: payload.locale,
        dialect: payload.dialect,
        country: payload.country,
        checkinTime: payload.checkinTime,
        reminderEnabled: payload.reminderEnabled,
        consentVersion: payload.consentVersion,
        ...(payload.consentSignedAt ? { consentSignedAt: payload.consentSignedAt } : {}),
        ...(payload.addressForm ? { addressForm: payload.addressForm } : {}),
        theme: payload.theme,
        updatedAt: serverTimestamp(),
      });
    }

    if (email || phone) {
      const piiRef = doc(db, 'users', uid, 'private', 'info');
      const existingPii = await getDoc(piiRef);
      if (!existingPii.exists()) {
        await setDoc(piiRef, {
          uid,
          ...(email ? { email: email.slice(0, 120) } : {}),
          ...(phone ? { phone: phone.slice(0, 24) } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(piiRef, {
          ...(email ? { email: email.slice(0, 120) } : {}),
          ...(phone ? { phone: phone.slice(0, 24) } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function ensureSubjectRecord(
  uid: string,
  profile: UserProfile
): Promise<SubjectRecord> {
  const path = `subjects/${uid}`;
  try {
    const ref = doc(db, 'subjects', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as SubjectRecord;
    }
    const consent: SubjectConsent = {
      shareWithDoctor: true,
      shareChatWithDoctor: false,
      alertTrustedContact: true,
      allowRelativeReports: true,
      version: profile.consentVersion || CONSENT_VERSION,
      signedAt: profile.consentSignedAt || new Date().toISOString(),
    };
    const record: Omit<SubjectRecord, 'createdAt' | 'updatedAt'> = {
      uid,
      displayName: profile.displayName.slice(0, 80),
      country: profile.country,
      dialect: profile.dialect,
      protocolIds: ['mood', 'depression', 'anxiety', 'bipolar', 'risk'],
      consent,
      currentRiskLevel: 0,
      missedStreak: 0,
    };
    await setDoc(ref, {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return record as SubjectRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function getSubjectRecord(subjectUid: string): Promise<SubjectRecord | null> {
  const path = `subjects/${subjectUid}`;
  try {
    const snap = await getDoc(doc(db, 'subjects', subjectUid));
    return snap.exists() ? (snap.data() as SubjectRecord) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updateSubjectConsent(
  subjectUid: string,
  consent: SubjectConsent
): Promise<void> {
  const path = `subjects/${subjectUid}`;
  try {
    await updateDoc(doc(db, 'subjects', subjectUid), {
      consent,
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: subjectUid,
      action: 'consent_updated',
      subjectUid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteMyAccountData(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'private', 'info')).catch(() => {});
    await deleteDoc(doc(db, 'subjects', uid)).catch(() => {});
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ─── Check-ins, Chat, Alerts ─────────────────────────────────────────────────
export async function listCheckins(subjectUid: string, maxCount = 30): Promise<DailyCheckin[]> {
  const path = `subjects/${subjectUid}/checkins`;
  try {
    const q = query(collection(db, 'subjects', subjectUid, 'checkins'), orderBy('date', 'desc'), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DailyCheckin);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveDailyCheckin(
  subjectUid: string,
  checkin: Omit<DailyCheckin, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `subjects/${subjectUid}/checkins/${checkin.date}`;
  try {
    const ref = doc(db, 'subjects', subjectUid, 'checkins', checkin.date);
    const existing = await getDoc(ref);
    const safeText = checkin.freeText ? checkin.freeText.slice(0, 2000) : undefined;
    const payload = {
      date: checkin.date,
      answers: checkin.answers.slice(0, 10),
      scores: checkin.scores,
      ...(safeText ? { freeText: safeText } : {}),
      riskLevel: checkin.riskLevel,
      riskReasons: checkin.riskReasons.slice(0, 10),
      riskSource: checkin.riskSource,
      missed: checkin.missed,
    };

    if (existing.exists()) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'subjects', subjectUid), {
      currentRiskLevel: checkin.riskLevel,
      lastCheckinDate: checkin.date,
      ...(typeof checkin.scores.mood === 'number' ? { lastMood: checkin.scores.mood } : {}),
      ...(typeof checkin.scores.sleepHours === 'number' ? { lastSleep: checkin.scores.sleepHours } : {}),
      missedStreak: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ─── Periodic questionnaires (PHQ-9 / GAD-7) ────────────────────────────────
export async function listQuestionnaires(subjectUid: string, maxCount = 30): Promise<QuestionnaireResult[]> {
  const path = `subjects/${subjectUid}/questionnaires`;
  try {
    const q = query(collection(db, 'subjects', subjectUid, 'questionnaires'), orderBy('date', 'desc'), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as QuestionnaireResult) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveQuestionnaireResult(
  subjectUid: string,
  result: Omit<QuestionnaireResult, 'id' | 'createdAt'>
): Promise<void> {
  const id = `${result.instrument}_${result.date}`;
  const path = `subjects/${subjectUid}/questionnaires/${id}`;
  try {
    await setDoc(doc(db, 'subjects', subjectUid, 'questionnaires', id), {
      instrument: result.instrument,
      date: result.date,
      items: result.items.slice(0, 9),
      total: result.total,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listChatMessages(subjectUid: string, maxCount = 50): Promise<ChatMessage[]> {
  const path = `subjects/${subjectUid}/messages`;
  try {
    const q = query(collection(db, 'subjects', subjectUid, 'messages'), orderBy('createdAt', 'asc'), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as ChatMessage) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addChatMessage(
  subjectUid: string,
  msg: Omit<ChatMessage, 'id' | 'createdAt'>
): Promise<string> {
  const id = makeSafeId('msg');
  const path = `subjects/${subjectUid}/messages/${id}`;
  try {
    await setDoc(doc(db, 'subjects', subjectUid, 'messages', id), {
      role: msg.role,
      text: msg.text.slice(0, 2000),
      riskLevel: msg.riskLevel,
      ...(msg.riskReason ? { riskReason: msg.riskReason.slice(0, 400) } : {}),
      dayKey: msg.dayKey,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createAlertAndNotifyRelatives(params: {
  subjectUid: string;
  subjectName: string;
  country: CountryCode;
  level: 1 | 2 | 3;
  reasons: string[];
  source: ClinicalAlert['source'];
  safetyScreenShown: boolean;
  relativesToNotify: CareLink[];
}): Promise<string> {
  const alertId = makeSafeId('alrt');
  const path = `subjects/${params.subjectUid}/alerts/${alertId}`;
  try {
    // Delivery status is recorded by the server after it actually delivers (server/notify).
    await setDoc(doc(db, 'subjects', params.subjectUid, 'alerts', alertId), {
      level: params.level,
      reasons: params.reasons.slice(0, 10),
      source: params.source,
      safetyScreenShown: params.safetyScreenShown,
      deliveries: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'subjects', params.subjectUid), {
      currentRiskLevel: params.level,
      updatedAt: serverTimestamp(),
    });

    if (params.level === 3 && params.relativesToNotify.length > 0) {
      const emergencyNumber = BUNDLED_SAFETY_CONFIG[params.country].emergencyAmbulance;
      for (const rel of params.relativesToNotify) {
        if (rel.status === 'active' && rel.permissions.receiveAlerts) {
          const noticeId = makeSafeId('relalrt');
          await setDoc(doc(db, 'relativeAlerts', noticeId), {
            subjectUid: params.subjectUid,
            subjectName: params.subjectName.slice(0, 80),
            relativeUid: rel.memberUid,
            alertId,
            country: params.country,
            emergencyNumber,
            status: 'sent',
            calledAndOk: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    return alertId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listAlertsForSubject(subjectUid: string, onlyRed = false): Promise<ClinicalAlert[]> {
  const path = `subjects/${subjectUid}/alerts`;
  try {
    const q = onlyRed
      ? query(
          collection(db, 'subjects', subjectUid, 'alerts'),
          where('level', '==', 3),
          orderBy('createdAt', 'desc'),
          limit(20)
        )
      : query(collection(db, 'subjects', subjectUid, 'alerts'), orderBy('createdAt', 'desc'), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as ClinicalAlert) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function acknowledgeAlert(
  subjectUid: string,
  alertId: string,
  doctorUid: string,
  doctorNote: string,
  contactCalledBack: boolean
): Promise<void> {
  const path = `subjects/${subjectUid}/alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'subjects', subjectUid, 'alerts', alertId), {
      ackAt: new Date().toISOString(),
      ackByUid: doctorUid,
      doctorNote: doctorNote.slice(0, 1000),
      contactCalledBack,
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: doctorUid,
      action: 'doctor_ack_alert',
      subjectUid,
      reason: `Alert ${alertId} acknowledged`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ─── Care Circle Links & Invites ─────────────────────────────────────────────
export async function listMyLinksAsSubject(subjectUid: string): Promise<CareLink[]> {
  const path = 'links';
  try {
    const q = query(collection(db, 'links'), where('subjectUid', '==', subjectUid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CareLink);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listMyLinksAsMember(memberUid: string): Promise<CareLink[]> {
  const path = 'links';
  try {
    const q = query(collection(db, 'links'), where('memberUid', '==', memberUid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CareLink);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createInviteCode(params: {
  creatorUid: string;
  creatorName: string;
  creatorRole: 'subject' | 'doctor';
  targetType: 'doctor' | 'relative' | 'patient';
  relation: string;
  doctorRole?: DoctorRole;
  permissions: LinkPermissions;
}): Promise<CareInvite> {
  const code = makeInviteCode();
  const path = `invites/${code}`;
  const expiresAt = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
  const hasDocRole = params.targetType === 'doctor' && isValidDoctorRole(params.doctorRole);
  const safeDoctorRole = hasDocRole ? params.doctorRole : undefined;
  try {
    const invite: Omit<CareInvite, 'createdAt' | 'updatedAt'> = {
      code,
      creatorUid: params.creatorUid,
      creatorName: params.creatorName.slice(0, 80),
      creatorRole: params.creatorRole,
      targetType: params.targetType,
      relation: (safeDoctorRole ?? params.relation).slice(0, 40),
      ...(safeDoctorRole
        ? {
            doctorRole: safeDoctorRole,
            canPrescribe: isPrescribingRole(safeDoctorRole),
          }
        : {}),
      permissions: params.permissions,
      status: 'open',
      expiresAt,
    };
    await setDoc(doc(db, 'invites', code), {
      ...invite,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return invite as CareInvite;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listMyCreatedInvites(creatorUid: string): Promise<CareInvite[]> {
  const path = 'invites';
  try {
    const q = query(collection(db, 'invites'), where('creatorUid', '==', creatorUid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CareInvite);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getInviteByCode(code: string): Promise<CareInvite | null> {
  const cleanCode = code.trim().toUpperCase();
  if (!/^[a-zA-Z0-9_-]{6,16}$/.test(cleanCode)) return null;
  const path = `invites/${cleanCode}`;
  try {
    const snap = await getDoc(doc(db, 'invites', cleanCode));
    return snap.exists() ? (snap.data() as CareInvite) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function acceptInviteCode(params: {
  code: string;
  acceptorUid: string;
  acceptorName: string;
  asDoctor?: boolean;
  doctorRole?: DoctorRole;
}): Promise<CareInvite> {
  const cleanCode = params.code.trim().toUpperCase();
  const path = `invites/${cleanCode}`;
  try {
    const invite = await getInviteByCode(cleanCode);
    if (!invite) throw new Error('Invite not found');
    if (invite.creatorUid === params.acceptorUid) {
      throw new Error('SELF_INVITE_FORBIDDEN');
    }
    if (params.asDoctor && (invite.creatorRole !== 'subject' || invite.targetType !== 'doctor')) {
      throw new Error('NOT_DOCTOR_PATIENT_INVITE');
    }
    if (invite.status !== 'open') throw new Error('Invite is no longer open');
    if (new Date(invite.expiresAt).getTime() < Date.now()) throw new Error('Invite expired');

    const computedLinkType =
      invite.creatorRole === 'subject'
        ? invite.targetType === 'doctor'
          ? 'doctor'
          : 'relative'
        : 'doctor';
    const computedSubjectUid =
      invite.creatorRole === 'subject' ? invite.creatorUid : params.acceptorUid;
    const computedMemberUid =
      invite.creatorRole === 'subject' ? params.acceptorUid : invite.creatorUid;
    if (computedSubjectUid === computedMemberUid) {
      throw new Error('SELF_INVITE_FORBIDDEN');
    }
    const [asSubject, asMember] = await Promise.all([
      listMyLinksAsSubject(params.acceptorUid),
      listMyLinksAsMember(params.acceptorUid),
    ]);
    const expectedLinkId = `${computedSubjectUid}_${computedMemberUid}_${computedLinkType}`;
    const existingLink = [...asSubject, ...asMember].find((l) => l.id === expectedLinkId);
    if (existingLink?.status === 'active') {
      throw new Error('ALREADY_LINKED');
    }
    if (existingLink?.status === 'pending') {
      throw new Error('LINK_ALREADY_PENDING');
    }

    const inviteRef = doc(db, 'invites', cleanCode);
    const inviteUpdatePayload = {
      status: 'accepted' as const,
      acceptedByUid: params.acceptorUid,
      acceptedByName: params.acceptorName.slice(0, 80),
      updatedAt: serverTimestamp(),
    };

    if (invite.creatorRole === 'subject') {
      // Invitee accepting subject's invite creates pending link requiring subject confirm (LINK-04)
      const linkType = invite.targetType === 'doctor' ? 'doctor' : 'relative';
      const linkId = `${invite.creatorUid}_${params.acceptorUid}_${linkType}`;
      const invitedRole: DoctorRole | undefined =
        linkType === 'doctor'
          ? isValidDoctorRole(invite.doctorRole)
            ? invite.doctorRole
            : isValidDoctorRole(invite.relation)
            ? invite.relation
            : 'therapist'
          : undefined;
      const batch = writeBatch(db);
      batch.update(inviteRef, inviteUpdatePayload);
      batch.set(doc(db, 'links', linkId), {
        id: linkId,
        subjectUid: invite.creatorUid,
        memberUid: params.acceptorUid,
        subjectName: invite.creatorName.slice(0, 80),
        memberName: params.acceptorName.slice(0, 80),
        type: linkType,
        relation: (invitedRole ?? invite.relation ?? linkType).slice(0, 40),
        ...(invitedRole
          ? {
              doctorRole: invitedRole,
              canPrescribe: isPrescribingRole(invitedRole),
            }
          : {}),
        permissions: invite.permissions,
        status: 'pending',
        consentVersion: CONSENT_VERSION,
        inviteCode: cleanCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      // Tell the patient someone accepted and is waiting for confirmation.
      notifyEvent({ type: 'circle_joined', linkId });
    } else {
      // Patient accepting doctor's invite creates active doctor link directly
      const existingActiveDoctors = asSubject.filter(
        (l) => l.type === 'doctor' && l.status === 'active'
      );
      const hasExistingPrescriber = existingActiveDoctors.some(
        (l) => resolveDoctorRole(l) === 'psychiatrist'
      );
      const chosenRole: DoctorRole = isValidDoctorRole(params.doctorRole)
        ? params.doctorRole
        : hasExistingPrescriber
        ? 'therapist'
        : 'psychiatrist';
      const willPrescribe = isPrescribingRole(chosenRole);
      const linkId = `${params.acceptorUid}_${invite.creatorUid}_doctor`;
      const batch = writeBatch(db);
      batch.update(inviteRef, inviteUpdatePayload);
      if (willPrescribe) {
        for (const other of existingActiveDoctors) {
          if (resolveDoctorRole(other) === 'psychiatrist' || other.canPrescribe) {
            batch.update(doc(db, 'links', other.id), {
              doctorRole: 'therapist',
              canPrescribe: false,
              relation: 'therapist',
              updatedAt: serverTimestamp(),
            });
          }
        }
        batch.update(doc(db, 'subjects', params.acceptorUid), {
          prescribingDoctorUid: invite.creatorUid,
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'links', linkId), {
        id: linkId,
        subjectUid: params.acceptorUid,
        memberUid: invite.creatorUid,
        subjectName: params.acceptorName.slice(0, 80),
        memberName: invite.creatorName.slice(0, 80),
        type: 'doctor',
        relation: chosenRole,
        doctorRole: chosenRole,
        canPrescribe: willPrescribe,
        permissions: { receiveAlerts: true, submitReports: false, viewReportContentBySubject: false },
        status: 'active',
        consentVersion: CONSENT_VERSION,
        inviteCode: cleanCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await logAudit({
        actorUid: params.acceptorUid,
        action: willPrescribe ? 'doctor_prescriber_changed' : 'doctor_role_assigned',
        subjectUid: params.acceptorUid,
        reason: `${invite.creatorName}: ${chosenRole}`,
      }).catch(() => {});
      notifyEvent({ type: 'circle_joined', linkId });
      syncDoctorSlotCommissions(params.acceptorUid);
    }

    return { ...invite, status: 'accepted', acceptedByUid: params.acceptorUid, acceptedByName: params.acceptorName };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === 'SELF_INVITE_FORBIDDEN' ||
        err.message === 'ALREADY_LINKED' ||
        err.message === 'LINK_ALREADY_PENDING' ||
        err.message === 'NOT_DOCTOR_PATIENT_INVITE' ||
        err.message === 'Invite not found' ||
        err.message === 'Invite is no longer open' ||
        err.message === 'Invite expired')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function confirmLinkInvite(
  subjectUid: string,
  link: CareLink,
  confirm: boolean,
  allLinksForSubject?: CareLink[],
  explicitDoctorRole?: DoctorRole
): Promise<void> {
  const path = `links/${link.id}`;
  try {
    if (confirm && link.type === 'doctor') {
      const existingLinks = allLinksForSubject ?? (await listMyLinksAsSubject(subjectUid));
      const activeDoctors = existingLinks.filter(
        (l) => l.type === 'doctor' && l.status === 'active' && l.id !== link.id
      );
      const hasExistingPrescriber = activeDoctors.some(
        (l) => resolveDoctorRole(l) === 'psychiatrist'
      );
      const chosenRole: DoctorRole = isValidDoctorRole(explicitDoctorRole)
        ? explicitDoctorRole
        : isValidDoctorRole(link.doctorRole)
        ? link.doctorRole
        : isValidDoctorRole(link.relation)
        ? link.relation
        : hasExistingPrescriber
        ? 'therapist'
        : 'psychiatrist';
      const willPrescribe = isPrescribingRole(chosenRole);
      const batch = writeBatch(db);
      if (willPrescribe) {
        for (const other of activeDoctors) {
          if (resolveDoctorRole(other) === 'psychiatrist' || other.canPrescribe) {
            batch.update(doc(db, 'links', other.id), {
              doctorRole: 'therapist',
              canPrescribe: false,
              relation: 'therapist',
              updatedAt: serverTimestamp(),
            });
          }
        }
        batch.update(doc(db, 'subjects', subjectUid), {
          prescribingDoctorUid: link.memberUid,
          updatedAt: serverTimestamp(),
        });
      }
      batch.update(doc(db, 'links', link.id), {
        status: 'active',
        doctorRole: chosenRole,
        canPrescribe: willPrescribe,
        relation: chosenRole,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await logAudit({
        actorUid: subjectUid,
        action: willPrescribe ? 'doctor_prescriber_changed' : 'doctor_role_assigned',
        subjectUid,
        reason: `${link.memberName}: ${chosenRole}`,
      }).catch(() => {});
      syncDoctorSlotCommissions(subjectUid);
    } else {
      await updateDoc(doc(db, 'links', link.id), {
        status: confirm ? 'active' : 'revoked',
        updatedAt: serverTimestamp(),
      });
    }
    if (link.inviteCode) {
      await updateDoc(doc(db, 'invites', link.inviteCode), {
        status: confirm ? 'confirmed' : 'revoked',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    if (!confirm) {
      await logAudit({
        actorUid: subjectUid,
        action: 'link_revoked',
        subjectUid,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reassignDoctorRole(params: {
  subjectUid: string;
  targetLink: CareLink;
  newRole: DoctorRole;
  allDoctorLinks: CareLink[];
}): Promise<void> {
  const { subjectUid, targetLink, newRole, allDoctorLinks } = params;
  const path = `links/${targetLink.id}`;
  const willPrescribe = isPrescribingRole(newRole);
  try {
    const batch = writeBatch(db);
    if (willPrescribe) {
      for (const other of allDoctorLinks) {
        if (other.id !== targetLink.id && other.status === 'active') {
          if (resolveDoctorRole(other) === 'psychiatrist' || other.canPrescribe) {
            batch.update(doc(db, 'links', other.id), {
              doctorRole: 'therapist',
              canPrescribe: false,
              relation: 'therapist',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      batch.update(doc(db, 'subjects', subjectUid), {
        prescribingDoctorUid: targetLink.memberUid,
        updatedAt: serverTimestamp(),
      });
    } else if (resolveDoctorRole(targetLink) === 'psychiatrist' || targetLink.canPrescribe) {
      // Switching the current psychiatrist to a non-prescribing role clears prescribingDoctorUid
      batch.update(doc(db, 'subjects', subjectUid), {
        prescribingDoctorUid: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'links', targetLink.id), {
      doctorRole: newRole,
      canPrescribe: willPrescribe,
      relation: newRole,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logAudit({
      actorUid: subjectUid,
      action: willPrescribe ? 'doctor_prescriber_changed' : 'doctor_role_assigned',
      subjectUid,
      reason: `${targetLink.memberName}: ${newRole}`,
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateLinkPermissions(
  linkId: string,
  permissions: LinkPermissions
): Promise<void> {
  const path = `links/${linkId}`;
  try {
    await updateDoc(doc(db, 'links', linkId), {
      permissions,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function revokeLink(linkId: string, actorUid: string, subjectUid: string): Promise<void> {
  const path = `links/${linkId}`;
  try {
    const linkRef = doc(db, 'links', linkId);
    const snap = await getDoc(linkRef);
    const linkData = snap.exists() ? (snap.data() as CareLink) : null;
    await updateDoc(linkRef, {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
    if (linkData && linkData.type === 'doctor' && actorUid === subjectUid) {
      const subjRef = doc(db, 'subjects', subjectUid);
      const subjSnap = await getDoc(subjRef);
      if (
        subjSnap.exists() &&
        (subjSnap.data() as SubjectRecord).prescribingDoctorUid === linkData.memberUid
      ) {
        await updateDoc(subjRef, {
          prescribingDoctorUid: deleteField(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
    await logAudit({
      actorUid,
      action: 'link_revoked',
      subjectUid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ─── Relative Reports & Relative Alerts ──────────────────────────────────────
export async function listRelativeAlertNotices(relativeUid: string): Promise<RelativeAlertNotice[]> {
  const path = 'relativeAlerts';
  try {
    const q = query(collection(db, 'relativeAlerts'), where('relativeUid', '==', relativeUid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as RelativeAlertNotice) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function acknowledgeRelativeAlertNotice(noticeId: string): Promise<void> {
  const path = `relativeAlerts/${noticeId}`;
  try {
    await updateDoc(doc(db, 'relativeAlerts', noticeId), {
      status: 'acknowledged',
      calledAndOk: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function submitRelativeReport(
  subjectUid: string,
  report: Omit<RelativeReport, 'id' | 'createdAt'>
): Promise<string> {
  const id = makeSafeId('relrep');
  const path = `subjects/${subjectUid}/relativeReports/${id}`;
  try {
    await setDoc(doc(db, 'subjects', subjectUid, 'relativeReports', id), {
      relativeUid: report.relativeUid,
      relativeName: report.relativeName.slice(0, 80),
      type: report.type,
      ...(report.appointmentId ? { appointmentId: report.appointmentId.slice(0, 128) } : {}),
      answers: report.answers.slice(0, 12),
      ...(report.concernChips ? { concernChips: report.concernChips.slice(0, 10) } : {}),
      ...(report.freeText ? { freeText: report.freeText.slice(0, 2000) } : {}),
      riskLevel: report.riskLevel,
      riskReasons: report.riskReasons.slice(0, 10),
      submittedAt: report.submittedAt,
      createdAt: serverTimestamp(),
    });

    if (report.riskLevel >= 1) {
      const alertId = makeSafeId('alrt');
      await setDoc(doc(db, 'subjects', subjectUid, 'alerts', alertId), {
        level: report.riskLevel as 1 | 2 | 3,
        reasons: report.riskReasons.slice(0, 10),
        source: 'relative_concern',
        safetyScreenShown: false,
        deliveries: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // Server delivers it to the patient's doctor (push / SMS for red) and records the status.
      void notifyAlert(subjectUid, alertId, 0);
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listRelativeReports(subjectUid: string): Promise<RelativeReport[]> {
  const path = `subjects/${subjectUid}/relativeReports`;
  try {
    const q = query(collection(db, 'subjects', subjectUid, 'relativeReports'), orderBy('createdAt', 'desc'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as RelativeReport) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ─── Doctor Registration, Appointments, Protocols, Summaries ─────────────────
export async function getDoctorProfile(uid: string): Promise<DoctorProfile | null> {
  const path = `doctors/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'doctors', uid));
    return snap.exists() ? (snap.data() as DoctorProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function registerDoctorProfile(
  uid: string,
  data: Omit<DoctorProfile, 'uid' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `doctors/${uid}`;
  try {
    const existing = await getDoc(doc(db, 'doctors', uid));
    if (!existing.exists()) {
      await setDoc(doc(db, 'doctors', uid), {
        uid,
        displayName: data.displayName.slice(0, 80),
        licenseNo: data.licenseNo.slice(0, 40),
        authority: data.authority.slice(0, 80),
        country: data.country,
        clinicName: data.clinicName.slice(0, 100),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'doctors', uid), {
        displayName: data.displayName.slice(0, 80),
        licenseNo: data.licenseNo.slice(0, 40),
        authority: data.authority.slice(0, 80),
        country: data.country,
        clinicName: data.clinicName.slice(0, 100),
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, 'users', uid), {
      isDoctor: true,
      doctorStatus: 'pending',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listAllDoctorsForAdmin(): Promise<DoctorProfile[]> {
  const path = 'doctors';
  try {
    const q = query(collection(db, 'doctors'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DoctorProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listVerifiedDoctorPhotos(): Promise<Record<string, string>> {
  try {
    const q = query(collection(db, 'doctors'), where('status', '==', 'verified'), limit(50));
    const snap = await getDocs(q);
    const map: Record<string, string> = {};
    for (const d of snap.docs) {
      const data = d.data() as DoctorProfile;
      if (
        typeof data.photoUrl === 'string' &&
        (data.photoUrl.startsWith('https://') ||
          data.photoUrl.startsWith('data:image/jpeg;base64,') ||
          data.photoUrl.startsWith('data:image/webp;base64,'))
      ) {
        map[data.uid || d.id] = data.photoUrl;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export async function listDoctorSignupRequestsForAdmin(): Promise<DoctorSignupRequest[]> {
  const path = 'doctorRequests';
  try {
    const q = query(collection(db, 'doctorRequests'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DoctorSignupRequest)
      .sort((a, b) => sortTimestampMillis(b.createdAt) - sortTimestampMillis(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function verifyOrRejectDoctor(
  doctorUid: string,
  adminUid: string,
  approved: boolean,
  reason?: string
): Promise<void> {
  const path = `doctors/${doctorUid}`;
  try {
    const status = approved ? 'verified' : 'rejected';
    await updateDoc(doc(db, 'doctors', doctorUid), {
      status,
      verifiedBy: adminUid,
      ...(reason ? { rejectionReason: reason.slice(0, 300) } : {}),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', doctorUid), {
      doctorStatus: status,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    await logAudit({
      actorUid: adminUid,
      action: 'doctor_verified',
      subjectUid: doctorUid,
      reason: approved ? 'Approved' : reason || 'Rejected',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listAllUsersForAdmin(maxCount = 150): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => sortTimestampMillis(b.updatedAt || b.createdAt) - sortTimestampMillis(a.updatedAt || a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function setUserAccountStatusByAdmin(params: {
  targetUid: string;
  adminUid: string;
  status: 'active' | 'suspended';
  reason?: string;
}): Promise<void> {
  if (params.targetUid === params.adminUid) {
    throw new Error('SELF_SUSPEND_FORBIDDEN');
  }
  const path = `users/${params.targetUid}`;
  try {
    const cleanReason = params.reason?.trim().slice(0, 300) || '';
    if (params.status === 'suspended') {
      await updateDoc(doc(db, 'users', params.targetUid), {
        accountStatus: 'suspended',
        suspendedAt: new Date().toISOString(),
        suspendedBy: params.adminUid,
        ...(cleanReason ? { suspendedReason: cleanReason } : { suspendedReason: deleteField() }),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', params.targetUid), {
        accountStatus: 'active',
        suspendedReason: deleteField(),
        suspendedAt: deleteField(),
        suspendedBy: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAudit({
      actorUid: params.adminUid,
      action: params.status === 'suspended' ? 'account_suspended' : 'account_reactivated',
      subjectUid: params.targetUid,
      reason:
        params.status === 'suspended'
          ? cleanReason || 'Suspended by admin'
          : 'Reactivated by admin',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateUserAccountByAdmin(params: {
  targetUid: string;
  adminUid: string;
  displayName: string;
  country: CountryCode;
  syncDoctorProfile?: boolean;
}): Promise<void> {
  const cleanName = params.displayName.trim().slice(0, 80);
  if (cleanName.length < 1) {
    throw new Error('INVALID_DISPLAY_NAME');
  }
  const path = `users/${params.targetUid}`;
  try {
    await updateDoc(doc(db, 'users', params.targetUid), {
      displayName: cleanName,
      country: params.country,
      updatedAt: serverTimestamp(),
    });
    if (params.syncDoctorProfile) {
      await updateDoc(doc(db, 'doctors', params.targetUid), {
        displayName: cleanName,
        country: params.country,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    await logAudit({
      actorUid: params.adminUid,
      action: 'account_updated_by_admin',
      subjectUid: params.targetUid,
      reason: `${cleanName} (${params.country})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateSubjectProtocol(
  subjectUid: string,
  protocolIds: ProtocolModuleId[]
): Promise<void> {
  const path = `subjects/${subjectUid}`;
  try {
    await updateDoc(doc(db, 'subjects', subjectUid), {
      protocolIds: protocolIds.length > 0 ? protocolIds.slice(0, 10) : ['mood'],
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function scheduleAppointment(params: {
  subjectUid: string;
  doctorUid: string;
  doctorName: string;
  at: string;
  notes?: string;
}): Promise<string> {
  const id = makeSafeId('appt');
  const path = `subjects/${params.subjectUid}/appointments/${id}`;
  try {
    await setDoc(doc(db, 'subjects', params.subjectUid, 'appointments', id), {
      at: params.at,
      doctorUid: params.doctorUid,
      doctorName: params.doctorName.slice(0, 80),
      status: 'scheduled',
      ...(params.notes ? { notes: params.notes.slice(0, 500) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'subjects', params.subjectUid), {
      nextAppointmentAt: params.at,
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function savePreVisitSummary(
  subjectUid: string,
  summary: Omit<PreVisitSummary, 'id' | 'createdAt'>
): Promise<string> {
  const id = makeSafeId('sum');
  const path = `subjects/${subjectUid}/summaries/${id}`;
  try {
    await setDoc(doc(db, 'subjects', subjectUid, 'summaries', id), {
      period: summary.period.slice(0, 60),
      text: summary.text.slice(0, 6000),
      ...(summary.trendSummary ? { trendSummary: summary.trendSummary.slice(0, 1500) } : {}),
      discrepancies: summary.discrepancies.slice(0, 10),
      suggestedQuestions: summary.suggestedQuestions.slice(0, 10),
      citations: summary.citations.slice(0, 20),
      modelVersion: summary.modelVersion.slice(0, 80),
      promptVersion: summary.promptVersion.slice(0, 40),
      generatedAt: summary.generatedAt,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listPreVisitSummaries(subjectUid: string): Promise<PreVisitSummary[]> {
  const path = `subjects/${subjectUid}/summaries`;
  try {
    const q = query(collection(db, 'subjects', subjectUid, 'summaries'), orderBy('createdAt', 'desc'), limit(5));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as PreVisitSummary) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ─── Admin Platform Config & Clinics ─────────────────────────────────────────
export async function listPlatformConfigs(): Promise<PlatformConfig[]> {
  const path = 'platformConfig';
  try {
    const snap = await getDocs(query(collection(db, 'platformConfig'), limit(10)));
    if (snap.empty) {
      return Object.values(BUNDLED_SAFETY_CONFIG);
    }
    return snap.docs.map((d) => d.data() as PlatformConfig);
  } catch {
    return Object.values(BUNDLED_SAFETY_CONFIG);
  }
}

export async function upsertPlatformConfig(
  config: PlatformConfig,
  adminUid: string
): Promise<void> {
  const path = `platformConfig/${config.country}`;
  try {
    const ref = doc(db, 'platformConfig', config.country);
    const existing = await getDoc(ref);
    const prevRate = existing.exists()
      ? (existing.data() as PlatformConfig).doctorCommissionPct
      : undefined;
    const nextRate = clampCommissionPct(config.doctorCommissionPct ?? DEFAULT_DOCTOR_COMMISSION_PCT);
    const payload = {
      country: config.country,
      emergencyAmbulance: config.emergencyAmbulance.slice(0, 20),
      emergencyPolice: config.emergencyPolice.slice(0, 20),
      mentalHealthHotline: config.mentalHealthHotline.slice(0, 30),
      consentVersion: config.consentVersion,
      trialDays: Math.min(90, Math.max(0, Math.round(Number(config.trialDays ?? 14)))),
      doctorCommissionPct: nextRate,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
    await logAudit({
      actorUid: adminUid,
      action:
        prevRate !== undefined && prevRate !== nextRate
          ? 'commission_rate_updated'
          : 'config_updated',
      reason:
        prevRate !== undefined && prevRate !== nextRate
          ? `${config.country}: ${prevRate}% → ${nextRate}%`
          : `Updated ${config.country} safety numbers`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listClinics(): Promise<Clinic[]> {
  const path = 'clinics';
  try {
    const snap = await getDocs(query(collection(db, 'clinics'), limit(30)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Clinic) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createClinic(
  clinic: Omit<Clinic, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeSafeId('cln');
  const path = `clinics/${id}`;
  try {
    await setDoc(doc(db, 'clinics', id), {
      ...clinic,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// ─── Guarded Competition Demo Persona Seeding (Explicit User Action Only) ─────
const DEMO_SUBCOLLECTIONS = [
  'checkins',
  'questionnaires',
  'messages',
  'alerts',
  'appointments',
  'relativeReports',
  'summaries',
  'medications',
  'medicationLogs',
] as const;

async function clearDemoPersonaSubcollections(subjectUid: string): Promise<void> {
  const refsToDelete = [];
  for (const sub of DEMO_SUBCOLLECTIONS) {
    const snap = await getDocs(query(collection(db, 'subjects', subjectUid, sub), limit(200))).catch(() => null);
    if (!snap) continue;
    for (const d of snap.docs) refsToDelete.push(d.ref);
  }
  for (let i = 0; i < refsToDelete.length; i += 400) {
    const batch = writeBatch(db);
    for (const ref of refsToDelete.slice(i, i + 400)) batch.delete(ref);
    await batch.commit();
  }
}

export async function seedCompetitionDemoPersonas(
  doctorUid: string,
  doctorName: string
): Promise<void> {
  const safeDoctorName = (doctorName || 'Doctor').trim().slice(0, 80);
  const personas = buildDemoPersonas({ doctorUid, doctorName: safeDoctorName });
  const existingLinks = await listMyLinksAsMember(doctorUid).catch(() => []);
  const existingLinkIds = new Set(existingLinks.map((l) => l.id));

  for (const p of personas) {
    const subjRef = doc(db, 'subjects', p.uid);
    const existingSubj = await getDoc(subjRef).catch(() => null);
    const isExisting = !!existingSubj?.exists();

    if (!isExisting) {
      await setDoc(subjRef, {
        uid: p.uid,
        displayName: p.displayName.slice(0, 80),
        country: p.country,
        dialect: p.dialect,
        protocolIds: p.protocolIds.slice(0, 10),
        consent: {
          ...p.consent,
          version: CONSENT_VERSION,
        },
        currentRiskLevel: p.currentRiskLevel,
        ...(p.nextAppointmentAt ? { nextAppointmentAt: p.nextAppointmentAt.slice(0, 40) } : {}),
        lastCheckinDate: p.lastCheckinDate,
        lastMood: p.lastMood,
        lastSleep: p.lastSleep,
        missedStreak: p.missedStreak,
        isSyntheticDemo: true,
        demoOwnerUid: doctorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      // Matches firestore.rules allow update keys for isDemoDoctorOwner
      await updateDoc(subjRef, {
        protocolIds: p.protocolIds.slice(0, 10),
        ...(p.nextAppointmentAt ? { nextAppointmentAt: p.nextAppointmentAt.slice(0, 40) } : {}),
        currentRiskLevel: p.currentRiskLevel,
        lastCheckinDate: p.lastCheckinDate,
        lastMood: p.lastMood,
        lastSleep: p.lastSleep,
        missedStreak: p.missedStreak,
        updatedAt: serverTimestamp(),
      });
    }

    const linkId = `${p.uid}_${doctorUid}_doctor`;
    if (!existingLinkIds.has(linkId)) {
      await setDoc(doc(db, 'links', linkId), {
        id: linkId,
        subjectUid: p.uid,
        memberUid: doctorUid,
        subjectName: p.displayName.slice(0, 80),
        memberName: safeDoctorName,
        type: 'doctor',
        relation: 'doctor',
        permissions: { receiveAlerts: true, submitReports: false, viewReportContentBySubject: false },
        status: 'active',
        consentVersion: CONSENT_VERSION,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      existingLinkIds.add(linkId);
    }

    // Re-seeding replaces old demo subcollections cleanly (handles immutable rules + createdAt invariance)
    if (isExisting) {
      await clearDemoPersonaSubcollections(p.uid);
    }

    const batch = writeBatch(db);

    for (const c of p.checkins) {
      batch.set(doc(db, 'subjects', p.uid, 'checkins', c.date), {
        date: c.date,
        answers: c.answers.slice(0, 10),
        scores: c.scores,
        ...(c.freeText ? { freeText: c.freeText.slice(0, 2000) } : {}),
        riskLevel: c.riskLevel,
        riskReasons: c.riskReasons.slice(0, 10),
        riskSource: c.riskSource,
        missed: c.missed,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const qRes of p.questionnaires) {
      const qId = qRes.id || `${qRes.instrument}_${qRes.date}`;
      batch.set(doc(db, 'subjects', p.uid, 'questionnaires', qId), {
        instrument: qRes.instrument,
        date: qRes.date,
        items: qRes.items.slice(0, 9),
        total: qRes.total,
        createdAt: serverTimestamp(),
      });
    }

    for (const med of p.medications) {
      batch.set(doc(db, 'subjects', p.uid, 'medications', med.id), {
        id: med.id,
        name: med.name.slice(0, 100),
        form: med.form,
        doseAmount: med.doseAmount,
        doseUnit: med.doseUnit,
        ...(med.doseLabel ? { doseLabel: med.doseLabel.slice(0, 80) } : {}),
        frequency: med.frequency,
        timesOfDay: med.timesOfDay.slice(0, 4),
        ...(med.instructions ? { instructions: med.instructions.slice(0, 300) } : {}),
        status: med.status,
        startDate: med.startDate,
        taperSteps: med.taperSteps.slice(0, 12),
        ...(med.stopDate ? { stopDate: med.stopDate } : {}),
        ...(med.stopReason ? { stopReason: med.stopReason.slice(0, 300) } : {}),
        prescribedByUid: med.prescribedByUid,
        prescribedByName: med.prescribedByName.slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const log of p.medicationLogs) {
      batch.set(doc(db, 'subjects', p.uid, 'medicationLogs', log.date), {
        date: log.date,
        entries: log.entries.slice(0, 20),
        takenCount: log.takenCount,
        missedCount: log.missedCount,
        skippedCount: log.skippedCount,
        source: log.source,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const al of p.alerts) {
      const alertId = al.id || makeSafeId('alert');
      batch.set(doc(db, 'subjects', p.uid, 'alerts', alertId), {
        level: al.level,
        reasons: al.reasons.slice(0, 10),
        source: al.source,
        safetyScreenShown: al.safetyScreenShown,
        ...(al.ackAt ? { ackAt: al.ackAt.slice(0, 40) } : {}),
        ...(al.ackByUid ? { ackByUid: al.ackByUid } : {}),
        ...(al.doctorNote ? { doctorNote: al.doctorNote.slice(0, 1000) } : {}),
        ...(al.contactCalledBack !== undefined ? { contactCalledBack: al.contactCalledBack } : {}),
        ...(al.deliveries ? { deliveries: al.deliveries.slice(0, 10) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const rep of p.relativeReports) {
      const repId = rep.id || makeSafeId('relrep');
      batch.set(doc(db, 'subjects', p.uid, 'relativeReports', repId), {
        relativeUid: rep.relativeUid,
        relativeName: rep.relativeName.slice(0, 80),
        type: rep.type,
        answers: rep.answers.slice(0, 12),
        ...(rep.concernChips ? { concernChips: rep.concernChips.slice(0, 10) } : {}),
        ...(rep.freeText ? { freeText: rep.freeText.slice(0, 2000) } : {}),
        riskLevel: rep.riskLevel,
        riskReasons: rep.riskReasons.slice(0, 10),
        submittedAt: rep.submittedAt.slice(0, 40),
        createdAt: serverTimestamp(),
      });
    }

    for (const msg of p.messages) {
      batch.set(doc(db, 'subjects', p.uid, 'messages', msg.id), {
        role: msg.role,
        text: msg.text.slice(0, 2000),
        riskLevel: msg.riskLevel,
        ...(msg.riskReason ? { riskReason: msg.riskReason.slice(0, 400) } : {}),
        dayKey: msg.dayKey,
        createdAt: serverTimestamp(),
      });
    }

    for (const appt of p.appointments) {
      batch.set(doc(db, 'subjects', p.uid, 'appointments', appt.id), {
        at: appt.at.slice(0, 40),
        doctorUid: appt.doctorUid,
        doctorName: appt.doctorName.slice(0, 80),
        status: appt.status,
        ...(appt.notes ? { notes: appt.notes.slice(0, 500) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const sum of p.summaries) {
      batch.set(doc(db, 'subjects', p.uid, 'summaries', sum.id), {
        period: sum.period.slice(0, 60),
        text: sum.text.slice(0, 6000),
        ...(sum.trendSummary ? { trendSummary: sum.trendSummary.slice(0, 1500) } : {}),
        discrepancies: sum.discrepancies.slice(0, 10),
        suggestedQuestions: sum.suggestedQuestions.slice(0, 10),
        citations: sum.citations.slice(0, 20),
        modelVersion: sum.modelVersion.slice(0, 80),
        promptVersion: sum.promptVersion.slice(0, 40),
        generatedAt: sum.generatedAt.slice(0, 40),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  }
}

// ─── Payment & Subscription Management ──────────────────────────────────────
function addMonthsIso(baseIso: string, months: number): string {
  const d = new Date(baseIso);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  valid.setMonth(valid.getMonth() + Math.max(1, Math.round(months)));
  return valid.toISOString();
}

function sortTimestampMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

export async function listSubscriptionPlans(): Promise<SubscriptionPlan[]> {
  const path = 'subscriptionPlans';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs
      .map((d) => ({ ...(d.data() as SubscriptionPlan), id: d.id }))
      .sort((a, b) => a.durationMonths - b.durationMonths || a.amount - b.amount);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertSubscriptionPlan(
  params: {
    id?: string;
    nameAr: string;
    nameEn: string;
    descriptionAr?: string;
    descriptionEn?: string;
    durationMonths: number;
    amount: number;
    currency: CurrencyCode;
    country: PlanCountryScope;
    isActive: boolean;
  },
  adminUid: string
): Promise<string> {
  const id = params.id ? params.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) : makeSafeId('plan');
  const path = `subscriptionPlans/${id}`;
  const durationMonths = Math.min(60, Math.max(1, Math.round(Number(params.durationMonths) || 1)));
  const amount = Math.min(1000000, Math.max(0, Number(params.amount) || 0));
  try {
    const ref = doc(db, 'subscriptionPlans', id);
    const existing = await getDoc(ref);
    const baseData = {
      id,
      nameAr: params.nameAr.trim().slice(0, 80) || `${durationMonths} شهر`,
      nameEn: params.nameEn.trim().slice(0, 80) || `${durationMonths} Month(s)`,
      ...(params.descriptionAr?.trim() ? { descriptionAr: params.descriptionAr.trim().slice(0, 300) } : {}),
      ...(params.descriptionEn?.trim() ? { descriptionEn: params.descriptionEn.trim().slice(0, 300) } : {}),
      durationMonths,
      amount,
      currency: params.currency,
      country: params.country,
      isActive: params.isActive,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, baseData);
    } else {
      await setDoc(ref, {
        ...baseData,
        createdAt: serverTimestamp(),
      });
    }
    await logAudit({
      actorUid: adminUid,
      action: 'subscription_plan_saved',
      reason: `${id}: ${durationMonths}mo @ ${amount} ${params.currency}`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function toggleSubscriptionPlan(
  planId: string,
  isActive: boolean,
  adminUid: string
): Promise<void> {
  const path = `subscriptionPlans/${planId}`;
  try {
    await updateDoc(doc(db, 'subscriptionPlans', planId), {
      isActive,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: adminUid,
      action: isActive ? 'subscription_plan_activated' : 'subscription_plan_paused',
      reason: planId,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSubscriptionPlan(planId: string, adminUid: string): Promise<void> {
  const path = `subscriptionPlans/${planId}`;
  try {
    await deleteDoc(doc(db, 'subscriptionPlans', planId));
    await logAudit({
      actorUid: adminUid,
      action: 'subscription_plan_deleted',
      reason: planId,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function seedStarterSubscriptionPlans(adminUid: string): Promise<void> {
  const starters = [
    {
      id: 'plan_monthly_egp',
      nameAr: 'الباقة الشهرية',
      nameEn: 'Monthly Plan',
      descriptionAr: 'متابعة يومية كاملة ومشاركة الطبيب لمدة شهر واحد',
      descriptionEn: 'Full daily follow-up and doctor sharing for 1 month',
      durationMonths: 1,
      amount: 250,
      currency: 'EGP' as CurrencyCode,
      country: 'EG' as PlanCountryScope,
      isActive: true,
    },
    {
      id: 'plan_3months_egp',
      nameAr: 'باقة ٣ شهور',
      nameEn: '3-Month Plan',
      descriptionAr: 'توفير ١٢٪ عند الاشتراك لمدة ٣ شهور متواصلة',
      descriptionEn: '12% savings for 3 continuous months of follow-up',
      durationMonths: 3,
      amount: 660,
      currency: 'EGP' as CurrencyCode,
      country: 'EG' as PlanCountryScope,
      isActive: true,
    },
    {
      id: 'plan_6months_all',
      nameAr: 'باقة ٦ شهور (دولية)',
      nameEn: '6-Month Care Plan',
      descriptionAr: 'اشتراك نصف سنوي للمريض للمتابعة المستمرة',
      descriptionEn: 'Semi-annual patient subscription for continuous follow-up',
      durationMonths: 6,
      amount: 65,
      currency: 'USD' as CurrencyCode,
      country: 'ALL' as PlanCountryScope,
      isActive: true,
    },
  ];
  for (const s of starters) {
    await upsertSubscriptionPlan(s, adminUid);
  }
}

export async function listAllDoctorLinksForAdmin(): Promise<CareLink[]> {
  const path = 'links';
  try {
    const q = query(collection(db, path), where('type', '==', 'doctor'), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CareLink);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getMySubscription(subjectUid: string): Promise<PatientSubscription | null> {
  const path = `patientSubscriptions/${subjectUid}`;
  try {
    const snap = await getDoc(doc(db, 'patientSubscriptions', subjectUid));
    return snap.exists() ? (snap.data() as PatientSubscription) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function listPatientSubscriptionsForAdmin(): Promise<PatientSubscription[]> {
  const path = 'patientSubscriptions';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => d.data() as PatientSubscription)
      .sort((a, b) => sortTimestampMillis(b.expiresAt) - sortTimestampMillis(a.expiresAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listMyPayments(patientUid: string): Promise<PaymentRecord[]> {
  const path = 'payments';
  try {
    const q = query(collection(db, path), where('patientUid', '==', patientUid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as PaymentRecord), id: d.id }))
      .sort((a, b) => sortTimestampMillis(b.createdAt) - sortTimestampMillis(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listAllPaymentsForAdmin(): Promise<PaymentRecord[]> {
  const path = 'payments';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as PaymentRecord), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function resolvePatientCommissionRate(patientUid: string): Promise<number> {
  try {
    const subjSnap = await getDoc(doc(db, 'subjects', patientUid));
    const country = subjSnap.exists()
      ? ((subjSnap.data() as SubjectRecord).country as CountryCode)
      : 'EG';
    const cfgSnap = await getDoc(doc(db, 'platformConfig', country));
    const cfg = cfgSnap.exists()
      ? (cfgSnap.data() as PlatformConfig)
      : BUNDLED_SAFETY_CONFIG[country];
    return clampCommissionPct(cfg?.doctorCommissionPct ?? DEFAULT_DOCTOR_COMMISSION_PCT);
  } catch {
    return DEFAULT_DOCTOR_COMMISSION_PCT;
  }
}

async function listActiveDoctorLinksForPatient(patientUid: string): Promise<CareLink[]> {
  try {
    const q = query(
      collection(db, 'links'),
      where('subjectUid', '==', patientUid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<CareLink, 'id'>), id: d.id }))
      .filter((l) => l.type === 'doctor' && l.status === 'active');
  } catch {
    return [];
  }
}

async function createCommissionsForPaidPayment(params: {
  payment: Pick<
    PaymentRecord,
    | 'id'
    | 'patientUid'
    | 'patientName'
    | 'planName'
    | 'durationMonths'
    | 'baseAmount'
    | 'surchargeAmount'
    | 'amount'
    | 'currency'
  >;
  adminUid: string;
  cycleId?: string;
  excludeDoctorUids?: string[];
  maxDoctors?: number;
}): Promise<string[]> {
  const { payment, adminUid } = params;
  const baseAmt =
    typeof payment.baseAmount === 'number' && payment.baseAmount > 0
      ? payment.baseAmount
      : payment.amount;
  if (!baseAmt || baseAmt <= 0) return [];
  const [activeDoctors, commissionRatePct] = await Promise.all([
    listActiveDoctorLinksForPatient(payment.patientUid),
    resolvePatientCommissionRate(payment.patientUid),
  ]);
  const effectiveCycleId = (params.cycleId || payment.id).replace(/[^a-zA-Z0-9_-]/g, '');
  const computed = calculateDoctorCommissions({
    payment: { ...payment, id: effectiveCycleId, baseAmount: baseAmt },
    activeDoctorLinks: activeDoctors,
    commissionRatePct,
    excludeDoctorUids: params.excludeDoctorUids,
    maxDoctors: params.maxDoctors,
  });
  if (computed.length === 0) return [];

  const batch = writeBatch(db);
  const creditedDoctorUids: string[] = [];
  for (const row of computed) {
    const commId = `com_${effectiveCycleId}_${row.doctorUid}`
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 128);
    const commRef = doc(db, 'doctorCommissions', commId);
    const existingSnap = await getDoc(commRef).catch(() => null);
    if (existingSnap?.exists()) continue;
    batch.set(commRef, {
      id: commId,
      ...row,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    creditedDoctorUids.push(row.doctorUid);
  }
  if (creditedDoctorUids.length === 0) return [];
  await batch.commit();

  const totalComm = roundMoney(
    computed
      .filter((r) => creditedDoctorUids.includes(r.doctorUid))
      .reduce((s, r) => s + r.commissionAmount, 0)
  );
  await logAudit({
    actorUid: adminUid,
    action: 'doctor_commission_created',
    subjectUid: payment.patientUid,
    reason: `${creditedDoctorUids.length} doctor(s) · ${totalComm} ${payment.currency} from base ${baseAmt} ${payment.currency} (${commissionRatePct}%)`,
  }).catch(() => {});
  return creditedDoctorUids;
}

export async function submitPatientPaymentRequest(params: {
  patientUid: string;
  patientName: string;
  plan: SubscriptionPlan;
  paymentKind?: PaymentKind;
  previousDoctorCount?: number;
  doctorCount?: number;
  baseAmount?: number;
  surchargeAmount?: number;
  totalAmount?: number;
  method: Exclude<PaymentMethod, 'admin_manual'>;
  referenceCode?: string;
  note?: string;
}): Promise<string> {
  const id = makeSafeId('pay');
  const path = `payments/${id}`;
  const paymentKind: PaymentKind = params.paymentKind ?? 'subscription';
  const doctorCount = Math.min(10, Math.max(1, Math.floor(params.doctorCount ?? 1)));
  const previousDoctorCount =
    paymentKind === 'upgrade_doctor_slot'
      ? Math.min(9, Math.max(1, Math.floor(params.previousDoctorCount ?? 1)))
      : undefined;
  const baseAmount = params.baseAmount ?? params.plan.amount;
  const surchargeAmount =
    paymentKind === 'upgrade_doctor_slot'
      ? params.surchargeAmount ??
        Math.round(baseAmount * (doctorCount - 1) * 0.5) -
          Math.round(baseAmount * ((previousDoctorCount ?? 1) - 1) * 0.5)
      : params.surchargeAmount ?? Math.round(baseAmount * (doctorCount - 1) * 0.5);
  const finalAmount =
    params.totalAmount ??
    (paymentKind === 'upgrade_doctor_slot' ? surchargeAmount : baseAmount + surchargeAmount);
  try {
    await setDoc(doc(db, 'payments', id), {
      id,
      patientUid: params.patientUid,
      patientName: params.patientName.trim().slice(0, 80) || 'User',
      planId: params.plan.id,
      planName: `${params.plan.nameAr} / ${params.plan.nameEn}`.slice(0, 100),
      durationMonths: params.plan.durationMonths,
      paymentKind,
      ...(previousDoctorCount !== undefined ? { previousDoctorCount } : {}),
      baseAmount,
      surchargeAmount,
      doctorCount,
      amount: finalAmount,
      currency: params.plan.currency,
      method: params.method,
      ...(params.referenceCode?.trim() ? { referenceCode: params.referenceCode.trim().slice(0, 80) } : {}),
      ...(params.note?.trim() ? { note: params.note.trim().slice(0, 300) } : {}),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: params.patientUid,
      action: paymentKind === 'upgrade_doctor_slot' ? 'payment_upgrade_requested' : 'payment_requested',
      subjectUid: params.patientUid,
      reason:
        paymentKind === 'upgrade_doctor_slot'
          ? `Upgrade ${previousDoctorCount}->${doctorCount} doctors (${finalAmount} ${params.plan.currency} diff)`
          : `${params.plan.durationMonths}mo (${finalAmount} ${params.plan.currency}${doctorCount > 1 ? ` · ${doctorCount} doctors` : ''})`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function reviewPaymentAndActivateSubscription(params: {
  payment: PaymentRecord;
  decision: 'paid' | 'rejected' | 'refunded';
  adminUid: string;
  note?: string;
}): Promise<void> {
  const { payment, decision, adminUid, note } = params;
  const path = `payments/${payment.id}`;
  const nowIso = new Date().toISOString();
  const isUpgrade = payment.paymentKind === 'upgrade_doctor_slot';
  try {
    await updateDoc(doc(db, 'payments', payment.id), {
      status: decision,
      reviewedBy: adminUid,
      ...(note?.trim() ? { note: note.trim().slice(0, 300) } : {}),
      ...(decision === 'paid' ? { paidAt: nowIso } : {}),
      updatedAt: serverTimestamp(),
    });

    if (decision === 'paid') {
      const subRef = doc(db, 'patientSubscriptions', payment.patientUid);
      const existingSnap = await getDoc(subRef);

      if (isUpgrade && existingSnap.exists()) {
        // Doctor slot upgrade: keep startedAt/expiresAt unchanged, raise doctorSlots,
        // and only credit commissions for newly unlocked doctor seats (never double-pay existing doctors).
        const existing = existingSnap.data() as PatientSubscription;
        const prevSlots = Math.max(1, Math.floor(Number(existing.doctorSlots) || 1));
        const nextSlots = Math.min(
          10,
          Math.max(prevSlots, Math.floor(Number(payment.doctorCount) || prevSlots + 1))
        );
        const baseAmount =
          typeof payment.baseAmount === 'number' && payment.baseAmount > 0
            ? payment.baseAmount
            : typeof existing.baseAmount === 'number' && existing.baseAmount > 0
            ? existing.baseAmount
            : existing.amountPaid;
        const cycleId = existing.cyclePaymentId || payment.id;
        const alreadyCommissioned = Array.isArray(existing.commissionedDoctorUids)
          ? existing.commissionedDoctorUids
          : [];
        const remainingPaidSeats = Math.max(0, nextSlots - alreadyCommissioned.length);

        const newlyCredited = await createCommissionsForPaidPayment({
          payment: { ...payment, baseAmount },
          adminUid,
          cycleId,
          excludeDoctorUids: alreadyCommissioned,
          maxDoctors: remainingPaidSeats,
        });
        const nextCommissioned = Array.from(
          new Set([...alreadyCommissioned, ...newlyCredited])
        ).slice(0, 10);

        await updateDoc(subRef, {
          doctorSlots: nextSlots,
          baseAmount,
          amountPaid: roundMoney((Number(existing.amountPaid) || 0) + (Number(payment.amount) || 0)),
          cyclePaymentId: cycleId,
          commissionedDoctorUids: nextCommissioned,
          updatedBy: adminUid,
          updatedAt: serverTimestamp(),
        });
      } else {
        // New subscription or renewal cycle.
        let startedAt = nowIso;
        let expiresAt = addMonthsIso(nowIso, payment.durationMonths);
        const baseAmount =
          typeof payment.baseAmount === 'number' && payment.baseAmount > 0
            ? payment.baseAmount
            : payment.amount;
        const doctorSlots = Math.min(10, Math.max(1, Math.floor(Number(payment.doctorCount) || 1)));
        const cycleId = payment.id;

        if (existingSnap.exists()) {
          const existing = existingSnap.data() as PatientSubscription;
          if (existing.status === 'active' && Date.parse(existing.expiresAt) > Date.now()) {
            startedAt = existing.startedAt;
            expiresAt = addMonthsIso(existing.expiresAt, payment.durationMonths);
          }
          await updateDoc(subRef, {
            patientName: payment.patientName.slice(0, 80),
            planId: payment.planId,
            planName: payment.planName.slice(0, 100),
            durationMonths: payment.durationMonths,
            amountPaid: payment.amount,
            baseAmount,
            doctorSlots,
            cyclePaymentId: cycleId,
            commissionedDoctorUids: [],
            currency: payment.currency,
            status: 'active',
            startedAt,
            expiresAt,
            updatedBy: adminUid,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(subRef, {
            subjectUid: payment.patientUid,
            patientName: payment.patientName.slice(0, 80),
            planId: payment.planId,
            planName: payment.planName.slice(0, 100),
            durationMonths: payment.durationMonths,
            amountPaid: payment.amount,
            baseAmount,
            doctorSlots,
            cyclePaymentId: cycleId,
            commissionedDoctorUids: [],
            currency: payment.currency,
            status: 'active',
            startedAt,
            expiresAt,
            updatedBy: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const credited = await createCommissionsForPaidPayment({
          payment: { ...payment, baseAmount },
          adminUid,
          cycleId,
          maxDoctors: doctorSlots,
        });
        if (credited.length > 0) {
          await updateDoc(subRef, {
            commissionedDoctorUids: credited.slice(0, 10),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await logAudit({
      actorUid: adminUid,
      action: isUpgrade && decision === 'paid' ? 'payment_upgrade_paid' : `payment_${decision}`,
      subjectUid: payment.patientUid,
      reason: isUpgrade
        ? `${payment.id}: upgrade ${payment.previousDoctorCount ?? 1}->${payment.doctorCount ?? 2} doctors (${payment.amount} ${payment.currency})`
        : `${payment.id}: ${payment.amount} ${payment.currency} (${payment.durationMonths}mo)`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function adminAssignPatientSubscription(params: {
  patientUid: string;
  patientName: string;
  planId: string;
  planName: string;
  durationMonths: number;
  amount: number;
  currency: CurrencyCode;
  method: PaymentMethod;
  status: PatientSubscriptionStatus;
  doctorSlots?: number;
  baseAmount?: number;
  note?: string;
  adminUid: string;
}): Promise<void> {
  const cleanUid = params.patientUid.trim().slice(0, 128);
  const path = `patientSubscriptions/${cleanUid}`;
  const nowIso = new Date().toISOString();
  const durationMonths = Math.min(60, Math.max(1, Math.round(Number(params.durationMonths) || 1)));
  const amount = Math.min(1000000, Math.max(0, Number(params.amount) || 0));
  const expiresAt = addMonthsIso(nowIso, durationMonths);

  try {
    const subRef = doc(db, 'patientSubscriptions', cleanUid);
    const existingSnap = await getDoc(subRef);
    const activeDoctors =
      params.status === 'active' ? await listActiveDoctorLinksForPatient(cleanUid) : [];
    const doctorSlots = Math.min(
      10,
      Math.max(1, Math.floor(params.doctorSlots ?? Math.max(1, activeDoctors.length)))
    );
    const baseAmount =
      typeof params.baseAmount === 'number' && params.baseAmount > 0
        ? params.baseAmount
        : amount;
    const payId = makeSafeId('pay');

    const subPayload = {
      subjectUid: cleanUid,
      patientName: params.patientName.trim().slice(0, 80) || cleanUid.slice(0, 12),
      planId: params.planId,
      planName: params.planName.trim().slice(0, 100),
      durationMonths,
      amountPaid: amount,
      baseAmount,
      doctorSlots,
      ...(params.status === 'active' ? { cyclePaymentId: payId, commissionedDoctorUids: [] } : {}),
      currency: params.currency,
      status: params.status,
      startedAt: nowIso,
      expiresAt,
      updatedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(subRef, subPayload);
    } else {
      await setDoc(subRef, {
        ...subPayload,
        createdAt: serverTimestamp(),
      });
    }

    if (params.status === 'active') {
      await setDoc(doc(db, 'payments', payId), {
        id: payId,
        patientUid: cleanUid,
        patientName: subPayload.patientName,
        planId: params.planId,
        planName: subPayload.planName,
        durationMonths,
        paymentKind: 'subscription',
        baseAmount,
        surchargeAmount: Math.max(0, roundMoney(amount - baseAmount)),
        doctorCount: doctorSlots,
        amount,
        currency: params.currency,
        method: params.method,
        status: 'paid',
        reviewedBy: params.adminUid,
        paidAt: nowIso,
        ...(params.note?.trim() ? { note: params.note.trim().slice(0, 300) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const credited = await createCommissionsForPaidPayment({
        payment: {
          id: payId,
          patientUid: cleanUid,
          patientName: subPayload.patientName,
          planName: subPayload.planName,
          durationMonths,
          baseAmount,
          surchargeAmount: Math.max(0, roundMoney(amount - baseAmount)),
          amount,
          currency: params.currency,
        },
        adminUid: params.adminUid,
        cycleId: payId,
        maxDoctors: doctorSlots,
      });
      if (credited.length > 0) {
        await updateDoc(subRef, {
          commissionedDoctorUids: credited.slice(0, 10),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await logAudit({
      actorUid: params.adminUid,
      action: 'admin_subscription_assigned',
      subjectUid: cleanUid,
      reason: `${params.status}: ${durationMonths}mo · ${doctorSlots} slot(s) @ ${amount} ${params.currency}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ─── Inter-Doctor Shared Care-Team Notes ─────────────────────────────────────
export async function listDoctorNotes(subjectUid: string): Promise<DoctorNote[]> {
  const path = `subjects/${subjectUid}/doctorNotes`;
  try {
    const q = query(collection(db, 'subjects', subjectUid, 'doctorNotes'), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DoctorNote, 'id'>) }));
    return items.sort((a, b) => {
      const am =
        a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
          ? (a.createdAt as { toMillis: () => number }).toMillis()
          : 0;
      const bm =
        b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
          ? (b.createdAt as { toMillis: () => number }).toMillis()
          : 0;
      return bm - am;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createDoctorNote(params: {
  subjectUid: string;
  authorUid: string;
  authorName: string;
  authorRole: DoctorRole;
  category: DoctorNoteCategory;
  text: string;
}): Promise<DoctorNote> {
  const id = makeSafeId('dnote');
  const path = `subjects/${params.subjectUid}/doctorNotes/${id}`;
  const cleanText = params.text.trim().slice(0, 2000);
  const payload = {
    id,
    subjectUid: params.subjectUid,
    authorUid: params.authorUid,
    authorName: params.authorName.trim().slice(0, 80) || 'Doctor',
    authorRole: params.authorRole,
    category: params.category,
    text: cleanText,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'subjects', params.subjectUid, 'doctorNotes', id), payload);
    await logAudit({
      actorUid: params.authorUid,
      action: 'doctor_note_created',
      subjectUid: params.subjectUid,
      reason: params.category,
    }).catch(() => {});
    return payload as unknown as DoctorNote;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteDoctorNote(subjectUid: string, noteId: string): Promise<void> {
  const path = `subjects/${subjectUid}/doctorNotes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'subjects', subjectUid, 'doctorNotes', noteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ─── Doctor Commissions & Settlements ────────────────────────────────────────
function sortByCreatedAtDesc<T extends { createdAt?: unknown }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const am =
      a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
        ? (a.createdAt as { toMillis: () => number }).toMillis()
        : 0;
    const bm =
      b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
        ? (b.createdAt as { toMillis: () => number }).toMillis()
        : 0;
    return bm - am;
  });
}

export async function listDoctorCommissionsForAdmin(maxCount = 200): Promise<DoctorCommission[]> {
  const path = 'doctorCommissions';
  try {
    const q = query(collection(db, 'doctorCommissions'), limit(maxCount));
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DoctorCommission, 'id'>) }))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listDoctorCommissionsForDoctor(doctorUid: string): Promise<DoctorCommission[]> {
  const path = 'doctorCommissions';
  try {
    const q = query(
      collection(db, 'doctorCommissions'),
      where('doctorUid', '==', doctorUid),
      limit(200)
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DoctorCommission, 'id'>) }))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listDoctorSettlementsForAdmin(maxCount = 150): Promise<DoctorSettlement[]> {
  const path = 'doctorSettlements';
  try {
    const q = query(collection(db, 'doctorSettlements'), limit(maxCount));
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DoctorSettlement, 'id'>) }))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listDoctorSettlementsForDoctor(doctorUid: string): Promise<DoctorSettlement[]> {
  const path = 'doctorSettlements';
  try {
    const q = query(
      collection(db, 'doctorSettlements'),
      where('doctorUid', '==', doctorUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DoctorSettlement, 'id'>) }))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function settleDoctorHeldCommissions(params: {
  doctorUid: string;
  doctorName: string;
  currency: CurrencyCode;
  heldCommissions: DoctorCommission[];
  method: DoctorSettlementMethod;
  referenceCode?: string;
  note?: string;
  adminUid: string;
}): Promise<DoctorSettlement> {
  const matching = params.heldCommissions
    .filter(
      (c) =>
        c.doctorUid === params.doctorUid &&
        c.currency === params.currency &&
        c.status === 'held'
    )
    .slice(0, 200);
  if (matching.length === 0) {
    throw new Error('NO_HELD_COMMISSIONS');
  }
  const amount = roundMoney(matching.reduce((s, c) => s + c.commissionAmount, 0));
  if (amount <= 0) {
    throw new Error('ZERO_SETTLEMENT_AMOUNT');
  }

  const settlementId = makeSafeId('stl');
  const settledAt = new Date().toISOString();
  const path = `doctorSettlements/${settlementId}`;
  const commissionIds = matching.map((c) => c.id);
  const settlementDoc: Omit<DoctorSettlement, 'createdAt'> = {
    id: settlementId,
    doctorUid: params.doctorUid,
    doctorName: params.doctorName.trim().slice(0, 80) || 'Doctor',
    amount,
    currency: params.currency,
    commissionCount: matching.length,
    commissionIds,
    method: params.method,
    ...(params.referenceCode?.trim()
      ? { referenceCode: params.referenceCode.trim().slice(0, 80) }
      : {}),
    ...(params.note?.trim() ? { note: params.note.trim().slice(0, 300) } : {}),
    settledBy: params.adminUid,
    settledAt,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'doctorSettlements', settlementId), {
      ...settlementDoc,
      createdAt: serverTimestamp(),
    });
    for (const c of matching) {
      batch.update(doc(db, 'doctorCommissions', c.id), {
        status: 'settled',
        settlementId,
        settledAt,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await logAudit({
      actorUid: params.adminUid,
      action: 'doctor_settlement_created',
      subjectUid: params.doctorUid,
      reason: `${params.doctorName}: ${amount} ${params.currency} (${matching.length} entries · ${params.method})`,
    }).catch(() => {});

    return settlementDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ─── Admin Team Creation, Pre-Approval Invites & Request Review ──────────────
export async function getMyAdminMember(uid: string): Promise<AdminMember | null> {
  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists() ? (snap.data() as AdminMember) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function requestAdminAccess(params: {
  uid: string;
  displayName: string;
  email?: string | null;
  phone?: string | null;
  roleLabel?: string;
}): Promise<AdminMember> {
  const path = `admins/${params.uid}`;
  try {
    const ref = doc(db, 'admins', params.uid);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      return existing.data() as AdminMember;
    }
    const cleanName = params.displayName.trim().slice(0, 80) || 'Admin Applicant';
    const record: Omit<AdminMember, 'createdAt' | 'updatedAt'> = {
      uid: params.uid,
      displayName: cleanName,
      ...(params.email ? { email: params.email.trim().toLowerCase().slice(0, 120) } : {}),
      ...(params.phone ? { phone: params.phone.trim().slice(0, 24) } : {}),
      ...(params.roleLabel?.trim() ? { roleLabel: params.roleLabel.trim().slice(0, 60) } : {}),
      status: 'pending',
    };
    await setDoc(ref, {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: params.uid,
      action: 'admin_access_requested',
      reason: cleanName,
    }).catch(() => {});
    return record as AdminMember;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function findAndClaimAdminInvite(params: {
  uid: string;
  displayName: string;
  email?: string | null;
  emailVerified?: boolean;
  phone?: string | null;
}): Promise<AdminMember | null> {
  try {
    let matchedInvite: AdminInvite | null = null;

    if (params.email && params.emailVerified) {
      const emailSnap = await getDocs(
        query(collection(db, 'adminInvites'), where('email', '==', params.email.trim().toLowerCase()), limit(5))
      ).catch(() => null);
      const openDoc = emailSnap?.docs
        .map((d) => d.data() as AdminInvite)
        .find((inv) => inv.status === 'open');
      if (openDoc) matchedInvite = openDoc;
    }

    if (!matchedInvite && params.phone) {
      const phoneSnap = await getDocs(
        query(collection(db, 'adminInvites'), where('phone', '==', params.phone.trim()), limit(5))
      ).catch(() => null);
      const openDoc = phoneSnap?.docs
        .map((d) => d.data() as AdminInvite)
        .find((inv) => inv.status === 'open');
      if (openDoc) matchedInvite = openDoc;
    }

    if (!matchedInvite) return null;

    const adminRef = doc(db, 'admins', params.uid);
    const existingAdmin = await getDoc(adminRef).catch(() => null);
    const cleanName =
      params.displayName.trim().slice(0, 80) || matchedInvite.displayName || 'Admin';

    const payload: Record<string, unknown> = {
      uid: params.uid,
      displayName: cleanName,
      ...(params.email ? { email: params.email.trim().toLowerCase().slice(0, 120) } : {}),
      ...(params.phone ? { phone: params.phone.trim().slice(0, 24) } : {}),
      ...(matchedInvite.roleLabel ? { roleLabel: matchedInvite.roleLabel.slice(0, 60) } : {}),
      status: 'active',
      inviteId: matchedInvite.id,
      approvedBy: matchedInvite.createdBy,
      updatedAt: serverTimestamp(),
    };

    if (existingAdmin?.exists()) {
      await updateDoc(adminRef, payload);
    } else {
      await setDoc(adminRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'adminInvites', matchedInvite.id), {
      status: 'claimed',
      claimedByUid: params.uid,
      updatedAt: serverTimestamp(),
    });

    await logAudit({
      actorUid: params.uid,
      action: 'admin_invite_claimed',
      reason: `Invite ${matchedInvite.id}`,
    }).catch(() => {});

    return payload as unknown as AdminMember;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'adminInvites');
  }
}

export async function listAllAdminMembersForAdmin(): Promise<AdminMember[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as AdminMember)
      .sort((a, b) => sortTimestampMillis(b.updatedAt) - sortTimestampMillis(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listAdminInvitesForAdmin(): Promise<AdminInvite[]> {
  const path = 'adminInvites';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as AdminInvite)
      .sort((a, b) => sortTimestampMillis(b.createdAt) - sortTimestampMillis(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createAdminInvite(params: {
  displayName: string;
  contactType: 'email' | 'phone';
  email?: string;
  phone?: string;
  roleLabel?: string;
  adminUid: string;
}): Promise<string> {
  const id = makeSafeId('adminv');
  const path = `adminInvites/${id}`;
  try {
    const cleanEmail = params.email?.trim().toLowerCase().slice(0, 120);
    const cleanPhone = params.phone?.trim().slice(0, 24);
    await setDoc(doc(db, 'adminInvites', id), {
      id,
      displayName: params.displayName.trim().slice(0, 80) || 'Admin',
      contactType: params.contactType,
      ...(params.contactType === 'email' && cleanEmail ? { email: cleanEmail } : {}),
      ...(params.contactType === 'phone' && cleanPhone ? { phone: cleanPhone } : {}),
      ...(params.roleLabel?.trim() ? { roleLabel: params.roleLabel.trim().slice(0, 60) } : {}),
      status: 'open',
      createdBy: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: params.adminUid,
      action: 'admin_invite_created',
      reason: `${params.contactType}: ${cleanEmail || cleanPhone}`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createAdminMemberDirectly(params: {
  uid: string;
  displayName: string;
  email?: string;
  phone?: string;
  roleLabel?: string;
  adminUid: string;
}): Promise<void> {
  const cleanUid = params.uid.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `admins/${cleanUid}`;
  try {
    const ref = doc(db, 'admins', cleanUid);
    const existing = await getDoc(ref);
    const payload = {
      uid: cleanUid,
      displayName: params.displayName.trim().slice(0, 80) || 'Admin',
      ...(params.email?.trim() ? { email: params.email.trim().toLowerCase().slice(0, 120) } : {}),
      ...(params.phone?.trim() ? { phone: params.phone.trim().slice(0, 24) } : {}),
      ...(params.roleLabel?.trim() ? { roleLabel: params.roleLabel.trim().slice(0, 60) } : {}),
      status: 'active' as const,
      approvedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    await logAudit({
      actorUid: params.adminUid,
      action: 'admin_created_directly',
      subjectUid: cleanUid,
      reason: payload.displayName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function reviewAdminMember(params: {
  targetUid: string;
  status: 'active' | 'revoked';
  adminUid: string;
}): Promise<void> {
  const path = `admins/${params.targetUid}`;
  try {
    await updateDoc(doc(db, 'admins', params.targetUid), {
      status: params.status,
      approvedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: params.adminUid,
      action: params.status === 'active' ? 'admin_approved' : 'admin_revoked',
      subjectUid: params.targetUid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function revokeAdminInvite(inviteId: string, adminUid: string): Promise<void> {
  const path = `adminInvites/${inviteId}`;
  try {
    await updateDoc(doc(db, 'adminInvites', inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: adminUid,
      action: 'admin_invite_revoked',
      reason: inviteId,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ─── Medications, Gradual Tapering & Daily Adherence Logs ───────────────────
function makeMedicationId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `med_${Date.now()}_${rand}`;
}

export async function listMedications(subjectUid: string): Promise<Medication[]> {
  const path = `subjects/${subjectUid}/medications`;
  try {
    const q = query(collection(db, 'subjects', subjectUid, 'medications'), limit(30));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as Medication);
    const statusOrder: Record<Medication['status'], number> = {
      tapering: 0,
      active: 1,
      stopped: 2,
    };
    return items.sort(
      (a, b) =>
        (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) ||
        a.name.localeCompare(b.name)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createMedication(params: {
  subjectUid: string;
  doctorUid: string;
  doctorName: string;
  name: string;
  form: MedicationForm;
  doseAmount: number;
  doseUnit: DoseUnit;
  doseLabel?: string;
  frequency: MedicationFrequency;
  timesOfDay: TimeOfDaySlot[];
  instructions?: string;
  startDate: string;
}): Promise<Medication> {
  const id = makeMedicationId();
  const path = `subjects/${params.subjectUid}/medications/${id}`;
  const cleanName = params.name.trim().slice(0, 100);
  const cleanTimes = (params.timesOfDay.length > 0 ? params.timesOfDay : ['morning']).slice(0, 4) as TimeOfDaySlot[];
  const payload = {
    id,
    name: cleanName,
    form: params.form,
    doseAmount: Math.max(0.01, Math.min(100000, Number(params.doseAmount))),
    doseUnit: params.doseUnit,
    ...(params.doseLabel?.trim() ? { doseLabel: params.doseLabel.trim().slice(0, 80) } : {}),
    frequency: params.frequency,
    timesOfDay: cleanTimes,
    ...(params.instructions?.trim() ? { instructions: params.instructions.trim().slice(0, 300) } : {}),
    status: 'active' as const,
    startDate: params.startDate.slice(0, 10),
    taperSteps: [] as TaperStep[],
    prescribedByUid: params.doctorUid,
    prescribedByName: params.doctorName.trim().slice(0, 80) || 'Doctor',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'subjects', params.subjectUid, 'medications', id), payload);
    await logAudit({
      actorUid: params.doctorUid,
      action: 'medication_created',
      subjectUid: params.subjectUid,
      reason: `${cleanName} ${payload.doseAmount}${payload.doseUnit}`.slice(0, 300),
    }).catch(() => {});
    return payload as unknown as Medication;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateMedicationDetails(params: {
  subjectUid: string;
  doctorUid: string;
  medId: string;
  patch: Partial<
    Pick<
      Medication,
      | 'name'
      | 'form'
      | 'doseAmount'
      | 'doseUnit'
      | 'doseLabel'
      | 'frequency'
      | 'timesOfDay'
      | 'instructions'
      | 'startDate'
    >
  >;
}): Promise<void> {
  const path = `subjects/${params.subjectUid}/medications/${params.medId}`;
  const updateBody: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (params.patch.name !== undefined) updateBody.name = params.patch.name.trim().slice(0, 100);
  if (params.patch.form !== undefined) updateBody.form = params.patch.form;
  if (params.patch.doseAmount !== undefined) {
    updateBody.doseAmount = Math.max(0.01, Math.min(100000, Number(params.patch.doseAmount)));
  }
  if (params.patch.doseUnit !== undefined) updateBody.doseUnit = params.patch.doseUnit;
  if (params.patch.doseLabel !== undefined && params.patch.doseLabel.trim()) {
    updateBody.doseLabel = params.patch.doseLabel.trim().slice(0, 80);
  }
  if (params.patch.frequency !== undefined) updateBody.frequency = params.patch.frequency;
  if (params.patch.timesOfDay !== undefined && params.patch.timesOfDay.length > 0) {
    updateBody.timesOfDay = params.patch.timesOfDay.slice(0, 4);
  }
  if (params.patch.instructions !== undefined) {
    updateBody.instructions = params.patch.instructions.trim().slice(0, 300);
  }
  if (params.patch.startDate !== undefined) updateBody.startDate = params.patch.startDate.slice(0, 10);

  try {
    await updateDoc(doc(db, 'subjects', params.subjectUid, 'medications', params.medId), updateBody);
    await logAudit({
      actorUid: params.doctorUid,
      action: 'medication_updated',
      subjectUid: params.subjectUid,
      reason: params.medId.slice(0, 300),
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function startMedicationTaper(params: {
  subjectUid: string;
  doctorUid: string;
  medId: string;
  medName: string;
  taperSteps: TaperStep[];
  stopDate: string;
  stopReason?: string;
}): Promise<void> {
  const path = `subjects/${params.subjectUid}/medications/${params.medId}`;
  const cleanSteps: TaperStep[] = [...params.taperSteps]
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, 12)
    .map((s, idx) => ({
      stepOrder: idx + 1,
      doseAmount: Math.max(0.01, Math.min(100000, Number(s.doseAmount))),
      doseUnit: s.doseUnit,
      ...(s.doseRatioLabel?.trim() ? { doseRatioLabel: s.doseRatioLabel.trim().slice(0, 60) } : {}),
      startDate: s.startDate.slice(0, 10),
      endDate: s.endDate.slice(0, 10),
      ...(s.note?.trim() ? { note: s.note.trim().slice(0, 200) } : {}),
    }));

  try {
    await updateDoc(doc(db, 'subjects', params.subjectUid, 'medications', params.medId), {
      status: 'tapering',
      taperSteps: cleanSteps,
      stopDate: params.stopDate.slice(0, 10),
      ...(params.stopReason?.trim() ? { stopReason: params.stopReason.trim().slice(0, 300) } : {}),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: params.doctorUid,
      action: 'medication_taper_started',
      subjectUid: params.subjectUid,
      reason: `${params.medName} stop=${params.stopDate}`.slice(0, 300),
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function stopMedicationImmediately(params: {
  subjectUid: string;
  doctorUid: string;
  medId: string;
  medName: string;
  stopDate: string;
  stopReason?: string;
}): Promise<void> {
  const path = `subjects/${params.subjectUid}/medications/${params.medId}`;
  try {
    await updateDoc(doc(db, 'subjects', params.subjectUid, 'medications', params.medId), {
      status: 'stopped',
      stopDate: params.stopDate.slice(0, 10),
      ...(params.stopReason?.trim() ? { stopReason: params.stopReason.trim().slice(0, 300) } : {}),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: params.doctorUid,
      action: 'medication_stopped',
      subjectUid: params.subjectUid,
      reason: `${params.medName} stopped=${params.stopDate}`.slice(0, 300),
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cancelMedicationTaper(params: {
  subjectUid: string;
  doctorUid: string;
  medId: string;
  medName: string;
}): Promise<void> {
  const path = `subjects/${params.subjectUid}/medications/${params.medId}`;
  try {
    await updateDoc(doc(db, 'subjects', params.subjectUid, 'medications', params.medId), {
      status: 'active',
      taperSteps: [],
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorUid: params.doctorUid,
      action: 'medication_taper_cancelled',
      subjectUid: params.subjectUid,
      reason: params.medName.slice(0, 300),
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listMedicationLogs(
  subjectUid: string,
  maxDays = 30
): Promise<DailyMedicationLog[]> {
  const path = `subjects/${subjectUid}/medicationLogs`;
  try {
    const q = query(
      collection(db, 'subjects', subjectUid, 'medicationLogs'),
      orderBy('date', 'desc'),
      limit(Math.min(60, Math.max(1, maxDays)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DailyMedicationLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertMedicationLogEntries(params: {
  subjectUid: string;
  dateId: string;
  entries: MedicationLogEntry[];
  source: 'home' | 'checkin';
}): Promise<DailyMedicationLog> {
  const cleanDate = params.dateId.slice(0, 10);
  const path = `subjects/${params.subjectUid}/medicationLogs/${cleanDate}`;
  try {
    const ref = doc(db, 'subjects', params.subjectUid, 'medicationLogs', cleanDate);
    const existingSnap = await getDoc(ref);
    const mergedMap = new Map<string, MedicationLogEntry>();
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as DailyMedicationLog;
      for (const e of existingData.entries || []) {
        mergedMap.set(e.medId, e);
      }
    }
    for (const incoming of params.entries) {
      mergedMap.set(incoming.medId, {
        ...incoming,
        medName: incoming.medName.slice(0, 100),
        ...(incoming.note?.trim() ? { note: incoming.note.trim().slice(0, 200) } : {}),
      });
    }
    const mergedEntries = Array.from(mergedMap.values()).slice(0, 20);
    const takenCount = mergedEntries.filter((e) => e.status === 'taken').length;
    const missedCount = mergedEntries.filter((e) => e.status === 'missed').length;
    const skippedCount = mergedEntries.filter((e) => e.status === 'skipped').length;

    if (existingSnap.exists()) {
      await updateDoc(ref, {
        entries: mergedEntries,
        takenCount,
        missedCount,
        skippedCount,
        source: params.source,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        date: cleanDate,
        entries: mergedEntries,
        takenCount,
        missedCount,
        skippedCount,
        source: params.source,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      date: cleanDate,
      entries: mergedEntries,
      takenCount,
      missedCount,
      skippedCount,
      source: params.source,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
