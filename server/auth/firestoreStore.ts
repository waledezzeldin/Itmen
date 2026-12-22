import type { Auth } from 'firebase-admin/auth';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { normalizeCanonicalE164, normalizeEmail, SUPER_ADMIN_EMAIL } from '../../src/shared/identity.ts';
import type {
  AdminInvite,
  AdminMember,
  DoctorProfile,
  DoctorSignupRequest,
  UserProfile,
} from '../../src/shared/types.ts';
import type { AuthDataStore, IdentityLockRecord, UserPiiRecord } from './service.ts';

export function createFirestoreAuthStore(db: Firestore, auth: Auth): AuthDataStore {
  return {
    async getIdentityLock(id: string): Promise<IdentityLockRecord | null> {
      const snap = await db.doc(`identityLocks/${id}`).get();
      if (!snap.exists) return null;
      return snap.data() as IdentityLockRecord;
    },

    async setIdentityLock(lock: IdentityLockRecord): Promise<void> {
      const ref = db.doc(`identityLocks/${lock.id}`);
      const existing = await ref.get();
      const payload: Record<string, unknown> = {
        id: lock.id,
        type: lock.type,
        role: lock.role,
        status: lock.status,
        ...(lock.uid ? { uid: lock.uid } : {}),
        ...(lock.requestId ? { requestId: lock.requestId } : {}),
        ...(lock.inviteId ? { inviteId: lock.inviteId } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (!existing.exists) {
        payload.createdAt = FieldValue.serverTimestamp();
        await ref.set(payload);
      } else {
        await ref.update(payload);
      }
    },

    async deleteIdentityLock(id: string): Promise<void> {
      await db.doc(`identityLocks/${id}`).delete();
    },

    async getUserProfile(uid: string): Promise<UserProfile | null> {
      const snap = await db.doc(`users/${uid}`).get();
      return snap.exists ? (snap.data() as UserProfile) : null;
    },

    async upsertUserProfile(uid, data, isNew): Promise<void> {
      const ref = db.doc(`users/${uid}`);
      if (isNew) {
        await ref.set({
          ...data,
          uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        await ref.set(
          {
            ...data,
            uid,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    },

    async getUserPii(uid: string): Promise<UserPiiRecord | null> {
      const snap = await db.doc(`users/${uid}/private/info`).get();
      if (!snap.exists) return null;
      const d = snap.data() as { uid?: string; email?: string; phone?: string };
      return {
        uid: d.uid || uid,
        ...(d.email ? { email: normalizeEmail(d.email) } : {}),
        ...(d.phone ? { phone: normalizeCanonicalE164(d.phone) } : {}),
      };
    },

    async upsertUserPii(uid: string, data: { email?: string; phone?: string }): Promise<void> {
      const ref = db.doc(`users/${uid}/private/info`);
      const existing = await ref.get();
      const patch: Record<string, unknown> = {
        uid,
        ...(data.email ? { email: normalizeEmail(data.email).slice(0, 120) } : {}),
        ...(data.phone ? { phone: normalizeCanonicalE164(data.phone).slice(0, 24) } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (!existing.exists) {
        await ref.set({ ...patch, createdAt: FieldValue.serverTimestamp() });
      } else {
        await ref.set(patch, { merge: true });
      }
    },

    async listAllUserPii(): Promise<UserPiiRecord[]> {
      const userRefs = await db.collection('users').listDocuments();
      if (userRefs.length === 0) return [];
      const piiRefs = userRefs.map((ref) => ref.collection('private').doc('info'));
      const out: UserPiiRecord[] = [];
      for (let i = 0; i < piiRefs.length; i += 100) {
        const chunk = piiRefs.slice(i, i + 100);
        const snaps = await db.getAll(...chunk);
        for (const s of snaps) {
          if (!s.exists) continue;
          const d = s.data() as { uid?: string; email?: string; phone?: string };
          const uid = d.uid || s.ref.parent.parent?.id || '';
          if (!uid) continue;
          out.push({
            uid,
            ...(d.email ? { email: normalizeEmail(d.email) } : {}),
            ...(d.phone ? { phone: normalizeCanonicalE164(d.phone) } : {}),
          });
        }
      }
      return out;
    },

    async subjectExists(uid: string): Promise<boolean> {
      const snap = await db.doc(`subjects/${uid}`).get();
      return snap.exists;
    },

    async getAdminMember(uid: string): Promise<AdminMember | null> {
      const snap = await db.doc(`admins/${uid}`).get();
      return snap.exists ? (snap.data() as AdminMember) : null;
    },

    async upsertAdminMember(uid, data, isNew): Promise<void> {
      const ref = db.doc(`admins/${uid}`);
      if (isNew) {
        await ref.set({
          ...data,
          uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        await ref.set(
          {
            ...data,
            uid,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    },

    async findAdminMemberByPhoneOrEmail(params): Promise<AdminMember | null> {
      if (params.phone) {
        const phone = normalizeCanonicalE164(params.phone);
        const snap = await db.collection('admins').where('phone', '==', phone).limit(1).get();
        if (!snap.empty) return snap.docs[0].data() as AdminMember;
      }
      if (params.email) {
        const email = normalizeEmail(params.email);
        const snap = await db.collection('admins').where('email', '==', email).limit(1).get();
        if (!snap.empty) return snap.docs[0].data() as AdminMember;
      }
      return null;
    },

    async listActiveAdminUids(): Promise<string[]> {
      const snap = await db.collection('admins').where('status', '==', 'active').limit(50).get();
      return snap.docs.map((d) => d.id);
    },

    async findUidByEmailInUsersOrAuth(email: string): Promise<string | null> {
      const clean = normalizeEmail(email);
      const adminSnap = await db.collection('admins').where('email', '==', clean).limit(1).get();
      if (!adminSnap.empty) return adminSnap.docs[0].id;
      const pii = await this.listAllUserPii();
      const match = pii.find((p) => p.email === clean);
      if (match) return match.uid;
      try {
        const u = await auth.getUserByEmail(clean);
        return u.uid;
      } catch {
        return null;
      }
    },

    async findOpenAdminInviteByContact(params): Promise<AdminInvite | null> {
      if (params.email) {
        const snap = await db
          .collection('adminInvites')
          .where('email', '==', normalizeEmail(params.email))
          .limit(5)
          .get();
        const found = snap.docs
          .map((d) => d.data() as AdminInvite)
          .find((inv) => inv.status === 'open');
        if (found) return found;
      }
      if (params.phone) {
        const snap = await db
          .collection('adminInvites')
          .where('phone', '==', normalizeCanonicalE164(params.phone))
          .limit(5)
          .get();
        const found = snap.docs
          .map((d) => d.data() as AdminInvite)
          .find((inv) => inv.status === 'open');
        if (found) return found;
      }
      return null;
    },

    async createAdminInviteRecord(invite): Promise<void> {
      await db.doc(`adminInvites/${invite.id}`).set({
        ...invite,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    },

    async claimAdminInviteRecord(inviteId: string, uid: string): Promise<void> {
      await db.doc(`adminInvites/${inviteId}`).update({
        status: 'claimed',
        claimedByUid: uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
    },

    async getAdminInvite(inviteId: string): Promise<AdminInvite | null> {
      const snap = await db.doc(`adminInvites/${inviteId}`).get();
      return snap.exists ? (snap.data() as AdminInvite) : null;
    },

    async revokeAdminInviteRecord(inviteId: string): Promise<void> {
      await db.doc(`adminInvites/${inviteId}`).update({
        status: 'revoked',
        updatedAt: FieldValue.serverTimestamp(),
      });
    },

    async getDoctorProfile(uid: string): Promise<DoctorProfile | null> {
      const snap = await db.doc(`doctors/${uid}`).get();
      return snap.exists ? (snap.data() as DoctorProfile) : null;
    },

    async upsertDoctorProfile(uid, data, isNew): Promise<void> {
      const ref = db.doc(`doctors/${uid}`);
      if (isNew) {
        await ref.set({
          ...data,
          uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        await ref.set(
          {
            ...data,
            uid,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    },

    async findDoctorRequestsByPhoneOrEmail(params): Promise<DoctorSignupRequest[]> {
      const byId = new Map<string, DoctorSignupRequest>();
      if (params.phone) {
        const snap = await db
          .collection('doctorRequests')
          .where('phone', '==', normalizeCanonicalE164(params.phone))
          .limit(10)
          .get();
        for (const d of snap.docs) {
          byId.set(d.id, d.data() as DoctorSignupRequest);
        }
      }
      if (params.email) {
        const snap = await db
          .collection('doctorRequests')
          .where('email', '==', normalizeEmail(params.email))
          .limit(10)
          .get();
        for (const d of snap.docs) {
          byId.set(d.id, d.data() as DoctorSignupRequest);
        }
      }
      return Array.from(byId.values());
    },

    async getDoctorRequest(requestId: string): Promise<DoctorSignupRequest | null> {
      const snap = await db.doc(`doctorRequests/${requestId}`).get();
      return snap.exists ? (snap.data() as DoctorSignupRequest) : null;
    },

    async createDoctorRequestRecord(req): Promise<void> {
      await db.doc(`doctorRequests/${req.id}`).set({
        ...req,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    },

    async updateDoctorRequestRecord(requestId, patch): Promise<void> {
      const cleanPatch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) {
          cleanPatch[k] = FieldValue.delete();
        } else {
          cleanPatch[k] = v;
        }
      }
      await db.doc(`doctorRequests/${requestId}`).update(cleanPatch);
    },

    async checkFirebaseAuthPhoneExists(phone: string): Promise<string | null> {
      try {
        const u = await auth.getUserByPhoneNumber(phone);
        return u.uid;
      } catch {
        // Fallback: try alias email p<digits>@phone.itmen.app if Auth IAM allows
        try {
          const digits = phone.replace(/[^\d]/g, '');
          const u = await auth.getUserByEmail(`p${digits}@phone.itmen.app`);
          return u.uid;
        } catch {
          return null;
        }
      }
    },

    async checkFirebaseAuthEmailExists(email: string): Promise<string | null> {
      try {
        const u = await auth.getUserByEmail(normalizeEmail(email));
        return u.uid;
      } catch {
        return null;
      }
    },

    async writeAuditLog(entry): Promise<void> {
      const id = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      await db.doc(`auditLog/${id}`).set({
        actorUid: entry.actorUid.slice(0, 128),
        action: entry.action.slice(0, 80),
        ...(entry.subjectUid ? { subjectUid: entry.subjectUid.slice(0, 128) } : {}),
        ...(entry.reason ? { reason: entry.reason.slice(0, 300) } : {}),
        at: FieldValue.serverTimestamp(),
      });
    },

    async notifyAdminsDoctorRequest(req): Promise<void> {
      const adminSnap = await db.collection('admins').where('status', '==', 'active').limit(25).get();
      const recipientUids = new Set<string>(adminSnap.docs.map((d) => d.id));
      const superUid = await this.findUidByEmailInUsersOrAuth(SUPER_ADMIN_EMAIL).catch(() => null);
      if (superUid) recipientUids.add(superUid);
      if (recipientUids.size === 0) return;

      const batch = db.batch();
      for (const uid of recipientUids) {
        const nid = `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        batch.set(db.doc(`notifications/${nid}`), {
          recipientUid: uid,
          kind: 'doctor_application',
          titleAr: 'طلب تسجيل طبيب جديد',
          titleEn: 'New Doctor Signup Request',
          bodyAr: `${req.displayName} (${req.clinicName}) — بانتظار المراجعة والاعتماد.`,
          bodyEn: `${req.displayName} (${req.clinicName}) — awaiting Admin approval.`,
          requiresAck: false,
          attempts: 0,
          nextAttemptAt: null,
          deliveries: [],
          createdAt: FieldValue.serverTimestamp(),
        });
      }
      await batch.commit();
    },
  };
}
