import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCanonicalE164,
  normalizePhoneE164Input,
  phoneToIdentityKey,
  SUPER_ADMIN_EMAIL,
} from '../src/shared/identity.ts';
import type {
  AdminInvite,
  AdminMember,
  DoctorProfile,
  DoctorSignupRequest,
  UserProfile,
} from '../src/shared/types.ts';
import {
  type AuthDataStore,
  AuthServiceError,
  checkPhoneBeforeOtp,
  createUniqueAdminInvite,
  emailToIdentityKey,
  type IdentityLockRecord,
  resolveAuthenticatedUserRole,
  reviewDoctorSignupRequest,
  revokeUniqueAdminInvite,
  submitDoctorSignupRequest,
  type UserPiiRecord,
} from '../server/auth/service.ts';

function createMemoryAuthStore(): {
  store: AuthDataStore;
  locks: Map<string, IdentityLockRecord>;
  users: Map<string, UserProfile>;
  pii: Map<string, UserPiiRecord>;
  subjects: Set<string>;
  admins: Map<string, AdminMember>;
  invites: Map<string, AdminInvite>;
  doctors: Map<string, DoctorProfile>;
  doctorRequests: Map<string, DoctorSignupRequest>;
  audits: Array<{ actorUid: string; action: string; subjectUid?: string; reason?: string }>;
} {
  const locks = new Map<string, IdentityLockRecord>();
  const users = new Map<string, UserProfile>();
  const pii = new Map<string, UserPiiRecord>();
  const subjects = new Set<string>();
  const admins = new Map<string, AdminMember>();
  const invites = new Map<string, AdminInvite>();
  const doctors = new Map<string, DoctorProfile>();
  const doctorRequests = new Map<string, DoctorSignupRequest>();
  const audits: Array<{ actorUid: string; action: string; subjectUid?: string; reason?: string }> = [];

  const store: AuthDataStore = {
    async getIdentityLock(id) {
      return locks.get(id) ?? null;
    },
    async setIdentityLock(lock) {
      locks.set(lock.id, { ...lock });
    },
    async deleteIdentityLock(id) {
      locks.delete(id);
    },
    async getUserProfile(uid) {
      return users.get(uid) ?? null;
    },
    async upsertUserProfile(uid, data) {
      const prev = users.get(uid) ?? ({} as UserProfile);
      users.set(uid, { ...prev, ...data, uid } as UserProfile);
    },
    async getUserPii(uid) {
      return pii.get(uid) ?? null;
    },
    async upsertUserPii(uid, data) {
      const prev = pii.get(uid) ?? { uid };
      pii.set(uid, {
        uid,
        ...(data.email ?? prev.email ? { email: data.email ?? prev.email } : {}),
        ...(data.phone ?? prev.phone ? { phone: data.phone ?? prev.phone } : {}),
      });
    },
    async listAllUserPii() {
      return Array.from(pii.values());
    },
    async subjectExists(uid) {
      return subjects.has(uid);
    },
    async getAdminMember(uid) {
      return admins.get(uid) ?? null;
    },
    async upsertAdminMember(uid, data) {
      const prev = admins.get(uid) ?? ({} as AdminMember);
      admins.set(uid, { ...prev, ...data, uid } as AdminMember);
    },
    async findAdminMemberByPhoneOrEmail({ phone, email }) {
      for (const m of admins.values()) {
        if (phone && m.phone === phone) return m;
        if (email && m.email?.toLowerCase() === email.toLowerCase()) return m;
      }
      return null;
    },
    async listActiveAdminUids() {
      return Array.from(admins.values())
        .filter((a) => a.status === 'active')
        .map((a) => a.uid);
    },
    async findUidByEmailInUsersOrAuth(email) {
      for (const m of admins.values()) {
        if (m.email?.toLowerCase() === email.toLowerCase()) return m.uid;
      }
      for (const rec of pii.values()) {
        if (rec.email?.toLowerCase() === email.toLowerCase()) return rec.uid;
      }
      return null;
    },
    async findOpenAdminInviteByContact({ phone, email }) {
      for (const inv of invites.values()) {
        if (inv.status !== 'open') continue;
        if (email && inv.email?.toLowerCase() === email.toLowerCase()) return inv;
        if (phone && inv.phone === phone) return inv;
      }
      return null;
    },
    async createAdminInviteRecord(invite) {
      invites.set(invite.id, invite as AdminInvite);
    },
    async claimAdminInviteRecord(inviteId, uid) {
      const inv = invites.get(inviteId);
      if (inv) {
        invites.set(inviteId, { ...inv, status: 'claimed', claimedByUid: uid });
      }
    },
    async getAdminInvite(inviteId) {
      return invites.get(inviteId) ?? null;
    },
    async revokeAdminInviteRecord(inviteId) {
      const inv = invites.get(inviteId);
      if (inv) {
        invites.set(inviteId, { ...inv, status: 'revoked' });
      }
    },
    async getDoctorProfile(uid) {
      return doctors.get(uid) ?? null;
    },
    async upsertDoctorProfile(uid, data) {
      const prev = doctors.get(uid) ?? ({} as DoctorProfile);
      doctors.set(uid, { ...prev, ...data, uid } as DoctorProfile);
    },
    async findDoctorRequestsByPhoneOrEmail({ phone, email }) {
      return Array.from(doctorRequests.values()).filter(
        (r) =>
          (phone && r.phone === phone) ||
          (email && r.email.toLowerCase() === email.toLowerCase())
      );
    },
    async getDoctorRequest(requestId) {
      return doctorRequests.get(requestId) ?? null;
    },
    async createDoctorRequestRecord(req) {
      doctorRequests.set(req.id, req as DoctorSignupRequest);
    },
    async updateDoctorRequestRecord(requestId, patch) {
      const prev = doctorRequests.get(requestId);
      if (!prev) return;
      doctorRequests.set(requestId, { ...prev, ...patch } as DoctorSignupRequest);
    },
    async writeAuditLog(entry) {
      audits.push(entry);
    },
  };

  return { store, locks, users, pii, subjects, admins, invites, doctors, doctorRequests, audits };
}

describe('phone normalization & uniqueness identity rules', () => {
  it('canonicalizes local and pasted international numbers into matching E.164', () => {
    assert.equal(normalizePhoneE164Input('+20', '01012345678'), '+201012345678');
    assert.equal(normalizePhoneE164Input('+20', '1012345678'), '+201012345678');
    assert.equal(normalizePhoneE164Input('+20', '+20 010-1234-5678'), '+201012345678');
    assert.equal(normalizeCanonicalE164('+9710501234567'), '+971501234567');
    assert.equal(normalizeCanonicalE164('+9660551234567'), '+966551234567');
  });

  it('blocks OTP before sending when phone already belongs to a registered account', async () => {
    const ctx = createMemoryAuthStore();
    ctx.pii.set('client_1', { uid: 'client_1', phone: '+201011112222', email: 'c1@example.com' });
    ctx.subjects.add('client_1');

    const signupCheck = await checkPhoneBeforeOtp(ctx.store, {
      phone: '+201011112222',
      intent: 'signup',
    });
    assert.equal(signupCheck.exists, true);
    assert.equal(signupCheck.canSendOtp, false);
    assert.equal(signupCheck.blockedReason, 'already_registered');

    // Password reset IS allowed via OTP when number exists
    const resetCheck = await checkPhoneBeforeOtp(ctx.store, {
      phone: '+201011112222',
      intent: 'reset',
    });
    assert.equal(resetCheck.exists, true);
    assert.equal(resetCheck.canSendOtp, true);

    // Unknown phone: signup allowed, reset blocked
    const freshSignup = await checkPhoneBeforeOtp(ctx.store, {
      phone: '+201099998888',
      intent: 'signup',
    });
    assert.equal(freshSignup.exists, false);
    assert.equal(freshSignup.canSendOtp, true);

    const unknownReset = await checkPhoneBeforeOtp(ctx.store, {
      phone: '+201099998888',
      intent: 'reset',
    });
    assert.equal(unknownReset.exists, false);
    assert.equal(unknownReset.canSendOtp, false);
    assert.equal(unknownReset.blockedReason, 'not_registered');
  });

  it('blocks OTP for pending doctor requests, then allows OTP once admin approves so doctor can sign in', async () => {
    const ctx = createMemoryAuthStore();
    ctx.admins.set('admin_1', {
      uid: 'admin_1',
      displayName: 'Admin',
      email: SUPER_ADMIN_EMAIL,
      status: 'active',
    });

    const req = await submitDoctorSignupRequest(ctx.store, {
      displayName: 'Dr. Nadia',
      email: 'nadia@clinic.org',
      phone: '+201200001111',
      country: 'EG',
      licenseNo: 'EG-9988',
      authority: 'EMS',
      clinicName: 'Nadia Clinic',
    });
    assert.equal(req.status, 'pending');

    // Pending doctor request cannot request Client OTP
    const pendingCheck = await checkPhoneBeforeOtp(ctx.store, {
      phone: '+201200001111',
      intent: 'signup',
    });
    assert.equal(pendingCheck.canSendOtp, false);
    assert.equal(pendingCheck.blockedReason, 'pending_doctor_request');

    // Approve by admin
    await reviewDoctorSignupRequest(ctx.store, {
      adminUid: 'admin_1',
      adminEmail: SUPER_ADMIN_EMAIL,
      adminEmailVerified: true,
      requestId: req.id,
      decision: 'approved',
    });

    // Now approved unclaimed doctor can verify first-time OTP to activate & set password
    const approvedCheck = await checkPhoneBeforeOtp(ctx.store, {
      phone: '+201200001111',
      intent: 'signup',
    });
    assert.equal(approvedCheck.canSendOtp, true);

    // First sign-in resolves to Doctor automatically and activates DoctorProfile
    const resolved = await resolveAuthenticatedUserRole(ctx.store, {
      uid: 'doc_nadia_uid',
      email: null,
      emailVerified: false,
      phoneNumber: '+201200001111',
    });
    assert.equal(resolved.role, 'doctor');
    assert.equal(resolved.doctorActivated, true);
    assert.equal(ctx.doctors.get('doc_nadia_uid')?.status, 'verified');
    assert.equal(ctx.users.get('doc_nadia_uid')?.isDoctor, true);

    // Subsequent OTP signup on same phone MUST now route to password login (already_registered)
    const afterClaimCheck = await checkPhoneBeforeOtp(ctx.store, {
      phone: '+201200001111',
      intent: 'signup',
    });
    assert.equal(afterClaimCheck.exists, true);
    assert.equal(afterClaimCheck.canSendOtp, false);
    assert.equal(afterClaimCheck.blockedReason, 'already_registered');
  });

  it('prevents duplicate phone or email across Client, Doctor, and Admin roles', async () => {
    const ctx = createMemoryAuthStore();
    ctx.admins.set('admin_1', {
      uid: 'admin_1',
      displayName: 'Super Admin',
      email: SUPER_ADMIN_EMAIL,
      status: 'active',
    });

    // Client signs in
    const clientRole = await resolveAuthenticatedUserRole(ctx.store, {
      uid: 'client_u1',
      email: 'client1@gmail.com',
      emailVerified: true,
      phoneNumber: '+201022223333',
    });
    assert.equal(clientRole.role, 'client');
    ctx.subjects.add('client_u1');

    // Doctor signup request reusing client's phone or email fails with 409
    await assert.rejects(
      () =>
        submitDoctorSignupRequest(ctx.store, {
          displayName: 'Dup Phone',
          email: 'freshdoc@clinic.com',
          phone: '+201022223333',
          country: 'EG',
          licenseNo: 'L1',
          authority: 'EMS',
          clinicName: 'Clinic',
        }),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'PHONE_ALREADY_IN_USE'
    );

    await assert.rejects(
      () =>
        submitDoctorSignupRequest(ctx.store, {
          displayName: 'Dup Email',
          email: 'client1@gmail.com',
          phone: '+201044445555',
          country: 'EG',
          licenseNo: 'L1',
          authority: 'EMS',
          clinicName: 'Clinic',
        }),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'EMAIL_ALREADY_IN_USE'
    );

    // Admin invite reusing client's phone fails with 409
    await assert.rejects(
      () =>
        createUniqueAdminInvite(ctx.store, {
          adminUid: 'admin_1',
          adminEmail: SUPER_ADMIN_EMAIL,
          adminEmailVerified: true,
          displayName: 'Second Admin',
          contactType: 'phone',
          phone: '+201022223333',
        }),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'PHONE_ALREADY_IN_USE'
    );

    // Different Firebase UID trying to sign in with Client 1's locked phone is rejected
    await assert.rejects(
      () =>
        resolveAuthenticatedUserRole(ctx.store, {
          uid: 'other_uid',
          email: null,
          emailVerified: false,
          phoneNumber: '+201022223333',
        }),
      (err: unknown) =>
        err instanceof AuthServiceError && err.code === 'DUPLICATE_PHONE_DIFFERENT_ACCOUNT'
    );
  });

  it('automatically routes Super Admin and pre-approved Admin invites without a role selector', async () => {
    const ctx = createMemoryAuthStore();

    // Super admin email automatically detected
    const superRes = await resolveAuthenticatedUserRole(ctx.store, {
      uid: 'super_uid',
      email: SUPER_ADMIN_EMAIL,
      emailVerified: true,
      phoneNumber: null,
      displayName: 'Waled',
    });
    assert.equal(superRes.role, 'admin');
    assert.equal(superRes.isAdmin, true);
    assert.equal(superRes.isSuperAdmin, true);

    // Super admin invites another admin by phone
    const inv = await createUniqueAdminInvite(ctx.store, {
      adminUid: 'super_uid',
      adminEmail: SUPER_ADMIN_EMAIL,
      adminEmailVerified: true,
      displayName: 'Ops Admin',
      contactType: 'phone',
      phone: '+971501234567',
      roleLabel: 'Ops Lead',
    });
    assert.ok(ctx.locks.get(phoneToIdentityKey('+971501234567')));

    // When Ops Admin signs in via unified login, role resolves to 'admin'
    const opsRes = await resolveAuthenticatedUserRole(ctx.store, {
      uid: 'ops_uid',
      email: null,
      emailVerified: false,
      phoneNumber: '+971501234567',
    });
    assert.equal(opsRes.role, 'admin');
    assert.equal(ctx.invites.get(inv.id)?.status, 'claimed');
    assert.equal(ctx.admins.get('ops_uid')?.status, 'active');

    // Invite by email and revoke releases the identity lock
    const inv2 = await createUniqueAdminInvite(ctx.store, {
      adminUid: 'super_uid',
      adminEmail: SUPER_ADMIN_EMAIL,
      adminEmailVerified: true,
      displayName: 'Temp Admin',
      contactType: 'email',
      email: 'temp@clinic.org',
    });
    assert.ok(ctx.locks.get(emailToIdentityKey('temp@clinic.org')));

    await revokeUniqueAdminInvite(ctx.store, {
      adminUid: 'super_uid',
      adminEmail: SUPER_ADMIN_EMAIL,
      adminEmailVerified: true,
      inviteId: inv2.id,
    });
    assert.equal(ctx.locks.get(emailToIdentityKey('temp@clinic.org')), undefined);
  });

  it('rejects non-admin reviewers and releases locks when a doctor request is rejected', async () => {
    const ctx = createMemoryAuthStore();
    const req = await submitDoctorSignupRequest(ctx.store, {
      displayName: 'Dr. Sam',
      email: 'sam@clinic.com',
      phone: '+966551112233',
      country: 'SA',
      licenseNo: 'SA-123',
      authority: 'SCFHS',
      clinicName: 'Sam Care',
    });

    // If Dr. Sam signs in before admin reviews, sees pending gate (never falls back to client!)
    const pendingRes = await resolveAuthenticatedUserRole(ctx.store, {
      uid: 'sam_uid',
      email: 'sam@clinic.com',
      emailVerified: true,
      phoneNumber: null,
    });
    assert.equal(pendingRes.role, 'doctor_pending');

    // Non-admin review throws 403
    await assert.rejects(
      () =>
        reviewDoctorSignupRequest(ctx.store, {
          adminUid: 'random_user',
          requestId: req.id,
          decision: 'approved',
        }),
      (err: unknown) => err instanceof AuthServiceError && err.code === 'FORBIDDEN'
    );

    // Super admin rejects -> locks released
    await reviewDoctorSignupRequest(ctx.store, {
      adminUid: 'super_uid',
      adminEmail: SUPER_ADMIN_EMAIL,
      adminEmailVerified: true,
      requestId: req.id,
      decision: 'rejected',
      reason: 'Unclear license scan',
    });
    assert.equal(ctx.locks.get(phoneToIdentityKey('+966551112233')), undefined);
    assert.equal(ctx.locks.get(emailToIdentityKey('sam@clinic.com')), undefined);
  });

  it('flags new Google logins without a phone number and enforces uniqueness before linking via OTP', async () => {
    const ctx = createMemoryAuthStore();
    ctx.pii.set('existing_client', {
      uid: 'existing_client',
      phone: '+201055556666',
      email: 'existing@gmail.com',
    });
    ctx.subjects.add('existing_client');

    // New Google sign-in has no phoneNumber and no UserProfile yet
    const firstGoogleCheck = await resolveAuthenticatedUserRole(ctx.store, {
      uid: 'new_google_uid',
      email: 'newgoogle@gmail.com',
      emailVerified: true,
      phoneNumber: null,
      displayName: 'New User',
    });
    assert.equal(firstGoogleCheck.role, 'client');
    assert.equal(firstGoogleCheck.isNewAccount, true);
    assert.equal(firstGoogleCheck.hasPhone, false);

    // Trying to link an already-registered phone MUST be blocked before sending OTP
    const dupLinkCheck = await checkPhoneBeforeOtp(ctx.store, {
      phone: '+201055556666',
      intent: 'link',
      currentUid: 'new_google_uid',
      currentEmail: 'newgoogle@gmail.com',
    });
    assert.equal(dupLinkCheck.canSendOtp, false);
    assert.equal(dupLinkCheck.blockedReason, 'already_registered');

    // Unique phone is allowed for OTP linking
    const okLinkCheck = await checkPhoneBeforeOtp(ctx.store, {
      phone: '+201077778888',
      intent: 'link',
      currentUid: 'new_google_uid',
      currentEmail: 'newgoogle@gmail.com',
    });
    assert.equal(okLinkCheck.canSendOtp, true);

    // Once linked via OTP, re-resolving binds ph_ lock and hasPhone becomes true
    const afterLink = await resolveAuthenticatedUserRole(ctx.store, {
      uid: 'new_google_uid',
      email: 'newgoogle@gmail.com',
      emailVerified: true,
      phoneNumber: '+201077778888',
      displayName: 'New User',
    });
    assert.equal(afterLink.hasPhone, true);
    assert.equal(ctx.pii.get('new_google_uid')?.phone, '+201077778888');
    assert.equal(ctx.locks.get(phoneToIdentityKey('+201077778888'))?.uid, 'new_google_uid');
  });
});

