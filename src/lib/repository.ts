import {
  collection,
  deleteDoc,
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
  AuditLog,
  CareInvite,
  CareLink,
  ChatMessage,
  Clinic,
  ClinicalAlert,
  CountryCode,
  DailyCheckin,
  DoctorProfile,
  LinkPermissions,
  PlatformConfig,
  PreVisitSummary,
  ProtocolModuleId,
  RelativeAlertNotice,
  RelativeReport,
  RiskLevel,
  SubjectConsent,
  SubjectRecord,
  UserProfile,
} from '../shared/types';
import { db, handleFirestoreError, OperationType } from './firebase';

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
    const deliveries = params.relativesToNotify.map((r) => `relative:${r.memberName}`);
    await setDoc(doc(db, 'subjects', params.subjectUid, 'alerts', alertId), {
      level: params.level,
      reasons: params.reasons.slice(0, 10),
      source: params.source,
      safetyScreenShown: params.safetyScreenShown,
      deliveries: deliveries.slice(0, 10),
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
  permissions: LinkPermissions;
}): Promise<CareInvite> {
  const code = makeInviteCode();
  const path = `invites/${code}`;
  const expiresAt = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
  try {
    const invite: Omit<CareInvite, 'createdAt' | 'updatedAt'> = {
      code,
      creatorUid: params.creatorUid,
      creatorName: params.creatorName.slice(0, 80),
      creatorRole: params.creatorRole,
      targetType: params.targetType,
      relation: params.relation.slice(0, 40),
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
}): Promise<CareInvite> {
  const cleanCode = params.code.trim().toUpperCase();
  const path = `invites/${cleanCode}`;
  try {
    const invite = await getInviteByCode(cleanCode);
    if (!invite) throw new Error('Invite not found');
    if (invite.status !== 'open') throw new Error('Invite is no longer open');
    if (new Date(invite.expiresAt).getTime() < Date.now()) throw new Error('Invite expired');

    await updateDoc(doc(db, 'invites', cleanCode), {
      status: 'accepted',
      acceptedByUid: params.acceptorUid,
      acceptedByName: params.acceptorName.slice(0, 80),
      updatedAt: serverTimestamp(),
    });

    if (invite.creatorRole === 'subject') {
      // Invitee accepting subject's invite creates pending link requiring subject confirm (LINK-04)
      const linkType = invite.targetType === 'doctor' ? 'doctor' : 'relative';
      const linkId = `${invite.creatorUid}_${params.acceptorUid}_${linkType}`;
      await setDoc(doc(db, 'links', linkId), {
        id: linkId,
        subjectUid: invite.creatorUid,
        memberUid: params.acceptorUid,
        subjectName: invite.creatorName.slice(0, 80),
        memberName: params.acceptorName.slice(0, 80),
        type: linkType,
        relation: invite.relation || linkType,
        permissions: invite.permissions,
        status: 'pending',
        consentVersion: CONSENT_VERSION,
        inviteCode: cleanCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      // Patient accepting doctor's invite creates active doctor link directly
      const linkId = `${params.acceptorUid}_${invite.creatorUid}_doctor`;
      await setDoc(doc(db, 'links', linkId), {
        id: linkId,
        subjectUid: params.acceptorUid,
        memberUid: invite.creatorUid,
        subjectName: params.acceptorName.slice(0, 80),
        memberName: invite.creatorName.slice(0, 80),
        type: 'doctor',
        relation: 'doctor',
        permissions: { receiveAlerts: true, submitReports: false, viewReportContentBySubject: false },
        status: 'active',
        consentVersion: CONSENT_VERSION,
        inviteCode: cleanCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return { ...invite, status: 'accepted', acceptedByUid: params.acceptorUid, acceptedByName: params.acceptorName };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function confirmLinkInvite(
  subjectUid: string,
  link: CareLink,
  confirm: boolean
): Promise<void> {
  const path = `links/${link.id}`;
  try {
    await updateDoc(doc(db, 'links', link.id), {
      status: confirm ? 'active' : 'revoked',
      updatedAt: serverTimestamp(),
    });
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
    await updateDoc(doc(db, 'links', linkId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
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
        deliveries: ['doctor'],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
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
    const payload = {
      country: config.country,
      emergencyAmbulance: config.emergencyAmbulance.slice(0, 20),
      emergencyPolice: config.emergencyPolice.slice(0, 20),
      mentalHealthHotline: config.mentalHealthHotline.slice(0, 30),
      consentVersion: config.consentVersion,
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
      action: 'config_updated',
      reason: `Updated ${config.country} safety numbers`,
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
export async function seedCompetitionDemoPersonas(
  doctorUid: string,
  doctorName: string
): Promise<void> {
  const prefix = doctorUid.slice(0, 8);
  const personas = [
    {
      uid: `demo_karim_${prefix}`,
      displayName: 'كريم (حالة افتراضية - ثنائي القطب)',
      country: 'EG' as CountryCode,
      dialect: 'egyptian' as const,
      protocolIds: ['mood', 'bipolar', 'risk'] as ProtocolModuleId[],
      currentRiskLevel: 2 as RiskLevel,
      nextAppointmentAt: new Date(Date.now() + 2 * 86400000).toISOString(),
      checkins: [
        { dOffset: 4, mood: 6, sleep: 7, energy: 3, phq2: 1, asrm: 1, risk: 0 as RiskLevel, text: 'الأسبوع بدأ هادي والشغل ماشي كويس.' },
        { dOffset: 3, mood: 6, sleep: 6.5, energy: 3, phq2: 1, asrm: 2, risk: 0 as RiskLevel, text: 'سهران شوية بخلص مشروع.' },
        { dOffset: 2, mood: 8, sleep: 4, energy: 5, phq2: 0, asrm: 5, risk: 0 as RiskLevel, text: 'حاسس بطاقة كبيرة جدًا وببدأ مشاريع جديدة.' },
        { dOffset: 1, mood: 8, sleep: 3.5, energy: 5, phq2: 0, asrm: 6, risk: 2 as RiskLevel, text: 'مش محتاج أنام كتير، دماغي شغالة بسرعة ومشروع جديد جاي.' },
      ],
      alert: {
        id: 'alert_karim_1',
        level: 2 as const,
        reasons: ['Sleep <= 4h for 2 consecutive nights', 'Elevated ASRM mania indicator'],
        source: 'rules' as const,
      },
      relReport: {
        id: 'relrep_karim_1',
        relativeName: 'منى (أخت كريم - حالة افتراضية)',
        type: 'pre_session' as const,
        answers: [
          { questionId: 'rel_sleep', label: 'النوم', value: 'أقل من العادي بكتير (صاحي لحد الفجر)', score: 2 },
          { questionId: 'rel_mood_swings', label: 'تقلبات المزاج', value: 'نشيط زيادة وكلام سريع جدًا', score: 2 },
          { questionId: 'rel_medication', label: 'الالتزام بالدواء', value: 'فوّت أيام قليلة', score: 1 },
        ],
        freeText: 'هو بيقول إنه نايم كويس، بس بيفضل صاحي لحد ٥ الفجر وبيشتري حاجات كتير أونلاين.',
        riskLevel: 2 as RiskLevel,
        riskReasons: ['Observed marked sleep reduction and overspending'],
      },
    },
    {
      uid: `demo_sara_${prefix}`,
      displayName: 'سارة (حالة افتراضية - اكتئاب)',
      country: 'AE' as CountryCode,
      dialect: 'gulf' as const,
      protocolIds: ['mood', 'depression', 'risk'] as ProtocolModuleId[],
      currentRiskLevel: 1 as RiskLevel,
      nextAppointmentAt: new Date(Date.now() + 4 * 86400000).toISOString(),
      checkins: [
        { dOffset: 4, mood: 4, sleep: 8, energy: 2, phq2: 3, asrm: 0, risk: 0 as RiskLevel, text: 'تعبانة شوية وماليش نفس أخرج.' },
        { dOffset: 3, mood: 4, sleep: 9, energy: 2, phq2: 4, asrm: 0, risk: 0 as RiskLevel, text: 'أيام تقيلة بس بحاول.' },
        { dOffset: 2, mood: 3, sleep: 9.5, energy: 1, phq2: 4, asrm: 0, risk: 1 as RiskLevel, text: 'ما خدتش الدوا امبارح نسيت.' },
        { dOffset: 1, mood: 4, sleep: 8.5, energy: 2, phq2: 3, asrm: 0, risk: 1 as RiskLevel, text: 'أهدى شوية النهارده.' },
      ],
      alert: {
        id: 'alert_sara_1',
        level: 1 as const,
        reasons: ['Low mood for 3 consecutive days', 'Missed scheduled medication'],
        source: 'rules' as const,
      },
      relReport: null,
    },
    {
      uid: `demo_nour_${prefix}`,
      displayName: 'نور (حالة افتراضية - قلق)',
      country: 'SA' as CountryCode,
      dialect: 'msa' as const,
      protocolIds: ['mood', 'anxiety'] as ProtocolModuleId[],
      currentRiskLevel: 0 as RiskLevel,
      nextAppointmentAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      checkins: [
        { dOffset: 4, mood: 6, sleep: 7, energy: 3, phq2: 1, asrm: 0, risk: 0 as RiskLevel, text: 'توتر خفيف قبل الشغل.' },
        { dOffset: 3, mood: 7, sleep: 7.5, energy: 4, phq2: 0, asrm: 0, risk: 0 as RiskLevel, text: 'أحسن كتير بعد التمشية.' },
        { dOffset: 2, mood: 7, sleep: 7.5, energy: 4, phq2: 0, asrm: 0, risk: 0 as RiskLevel, text: 'يوم مستقر.' },
        { dOffset: 1, mood: 8, sleep: 8, energy: 4, phq2: 0, asrm: 0, risk: 0 as RiskLevel, text: 'نوم مريح وهدوء.' },
      ],
      alert: null,
      relReport: null,
    },
  ];

  for (const p of personas) {
    const latest = p.checkins[p.checkins.length - 1];
    const latestDate = new Date(Date.now() - latest.dOffset * 86400000).toISOString().slice(0, 10);

    await setDoc(doc(db, 'subjects', p.uid), {
      uid: p.uid,
      displayName: p.displayName,
      country: p.country,
      dialect: p.dialect,
      protocolIds: p.protocolIds,
      consent: {
        shareWithDoctor: true,
        shareChatWithDoctor: true,
        alertTrustedContact: true,
        allowRelativeReports: true,
        version: CONSENT_VERSION,
        signedAt: new Date().toISOString(),
      },
      currentRiskLevel: p.currentRiskLevel,
      nextAppointmentAt: p.nextAppointmentAt,
      lastCheckinDate: latestDate,
      lastMood: latest.mood,
      lastSleep: latest.sleep,
      missedStreak: 0,
      isSyntheticDemo: true,
      demoOwnerUid: doctorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const linkId = `${p.uid}_${doctorUid}_doctor`;
    await setDoc(doc(db, 'links', linkId), {
      id: linkId,
      subjectUid: p.uid,
      memberUid: doctorUid,
      subjectName: p.displayName,
      memberName: doctorName,
      type: 'doctor',
      relation: 'doctor',
      permissions: { receiveAlerts: true, submitReports: false, viewReportContentBySubject: false },
      status: 'active',
      consentVersion: CONSENT_VERSION,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const batch = writeBatch(db);
    for (const c of p.checkins) {
      const dateStr = new Date(Date.now() - c.dOffset * 86400000).toISOString().slice(0, 10);
      batch.set(doc(db, 'subjects', p.uid, 'checkins', dateStr), {
        date: dateStr,
        answers: [{ questionId: 'mood_daily', module: 'mood', value: Math.round(c.mood / 2) }],
        scores: {
          mood: c.mood,
          sleepHours: c.sleep,
          energy: c.energy,
          phq2: c.phq2,
          asrm: c.asrm,
          medicationTaken: true,
        },
        freeText: c.text,
        riskLevel: c.risk,
        riskReasons: c.risk >= 2 ? ['Sleep <= 4h for 2 consecutive nights'] : [],
        riskSource: 'rules',
        missed: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (p.alert) {
      batch.set(doc(db, 'subjects', p.uid, 'alerts', p.alert.id), {
        level: p.alert.level,
        reasons: p.alert.reasons,
        source: p.alert.source,
        safetyScreenShown: false,
        deliveries: ['doctor_dashboard'],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (p.relReport) {
      batch.set(doc(db, 'subjects', p.uid, 'relativeReports', p.relReport.id), {
        relativeUid: `rel_demo_${prefix}`,
        relativeName: p.relReport.relativeName,
        type: p.relReport.type,
        answers: p.relReport.answers,
        freeText: p.relReport.freeText,
        riskLevel: p.relReport.riskLevel,
        riskReasons: p.relReport.riskReasons,
        submittedAt: new Date().toISOString(),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
}
