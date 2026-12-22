import { createHash } from 'node:crypto';
import {
  isSyntheticPhoneEmail,
  isValidCountryCode,
  isValidE164Phone,
  isValidEmail,
  normalizeCanonicalE164,
  normalizeEmail,
  phoneToIdentityKey,
  SUPER_ADMIN_EMAIL,
} from '../../src/shared/identity.ts';
import type {
  AdminInvite,
  AdminMember,
  CountryCode,
  DoctorProfile,
  DoctorSignupRequest,
  ResolvedAccountState,
  UserProfile,
} from '../../src/shared/types.ts';

export type IdentityRole = 'client' | 'doctor' | 'admin';

export interface IdentityLockRecord {
  id: string;
  type: 'phone' | 'email';
  role: IdentityRole;
  status: 'pending' | 'approved' | 'active';
  uid?: string;
  requestId?: string;
  inviteId?: string;
}

export interface VerifiedCallerIdentity {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  phoneNumber: string | null;
  displayName?: string | null;
}

export interface UserPiiRecord {
  uid: string;
  email?: string;
  phone?: string;
}

export interface AuthDataStore {
  getIdentityLock(id: string): Promise<IdentityLockRecord | null>;
  setIdentityLock(lock: IdentityLockRecord): Promise<void>;
  deleteIdentityLock(id: string): Promise<void>;

  getUserProfile(uid: string): Promise<UserProfile | null>;
  upsertUserProfile(
    uid: string,
    data: Partial<UserProfile> & { uid: string },
    isNew: boolean
  ): Promise<void>;
  getUserPii(uid: string): Promise<UserPiiRecord | null>;
  upsertUserPii(uid: string, data: { email?: string; phone?: string }): Promise<void>;
  listAllUserPii(): Promise<UserPiiRecord[]>;
  subjectExists(uid: string): Promise<boolean>;

  getAdminMember(uid: string): Promise<AdminMember | null>;
  upsertAdminMember(uid: string, data: Partial<AdminMember> & { uid: string }, isNew: boolean): Promise<void>;
  findAdminMemberByPhoneOrEmail(params: { phone?: string; email?: string }): Promise<AdminMember | null>;
  listActiveAdminUids(): Promise<string[]>;
  findUidByEmailInUsersOrAuth(email: string): Promise<string | null>;

  findOpenAdminInviteByContact(params: { phone?: string; email?: string }): Promise<AdminInvite | null>;
  createAdminInviteRecord(invite: Omit<AdminInvite, 'createdAt' | 'updatedAt'>): Promise<void>;
  claimAdminInviteRecord(inviteId: string, uid: string): Promise<void>;
  getAdminInvite(inviteId: string): Promise<AdminInvite | null>;
  revokeAdminInviteRecord(inviteId: string): Promise<void>;

  getDoctorProfile(uid: string): Promise<DoctorProfile | null>;
  upsertDoctorProfile(
    uid: string,
    data: Partial<DoctorProfile> & { uid: string },
    isNew: boolean
  ): Promise<void>;

  findDoctorRequestsByPhoneOrEmail(params: {
    phone?: string;
    email?: string;
  }): Promise<DoctorSignupRequest[]>;
  getDoctorRequest(requestId: string): Promise<DoctorSignupRequest | null>;
  createDoctorRequestRecord(
    req: Omit<DoctorSignupRequest, 'createdAt' | 'updatedAt'>
  ): Promise<void>;
  updateDoctorRequestRecord(
    requestId: string,
    patch: Partial<DoctorSignupRequest>
  ): Promise<void>;

  checkFirebaseAuthPhoneExists?(phone: string): Promise<string | null>;
  checkFirebaseAuthEmailExists?(email: string): Promise<string | null>;

  writeAuditLog(entry: {
    actorUid: string;
    action: string;
    subjectUid?: string;
    reason?: string;
  }): Promise<void>;
  notifyAdminsDoctorRequest?(req: Omit<DoctorSignupRequest, 'createdAt' | 'updatedAt'>): Promise<void>;
}

export class AuthServiceError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function emailToIdentityKey(email: string): string {
  const hash = createHash('sha256').update(normalizeEmail(email)).digest('hex').slice(0, 40);
  return `em_${hash}`;
}

async function resolveRoleForUid(store: AuthDataStore, uid: string): Promise<IdentityRole> {
  const admin = await store.getAdminMember(uid);
  if (admin?.status === 'active') return 'admin';
  const docProf = await store.getDoctorProfile(uid);
  if (docProf) return 'doctor';
  const profile = await store.getUserProfile(uid);
  if (profile?.isDoctor) return 'doctor';
  return 'client';
}

interface PhoneLookupSummary {
  activeOwnerUid: string | null;
  pendingDoctorRequest: DoctorSignupRequest | null;
  approvedUnclaimedDoctorRequest: DoctorSignupRequest | null;
  rejectedDoctorRequests: DoctorSignupRequest[];
  openAdminInvite: AdminInvite | null;
}

async function inspectPhoneState(store: AuthDataStore, e164: string): Promise<PhoneLookupSummary> {
  const phKey = phoneToIdentityKey(e164);
  const lock = await store.getIdentityLock(phKey);
  let activeOwnerUid: string | null = lock?.uid || null;

  if (!activeOwnerUid) {
    const adminByPhone = await store.findAdminMemberByPhoneOrEmail({ phone: e164 });
    if (adminByPhone?.uid) {
      activeOwnerUid = adminByPhone.uid;
      await store.setIdentityLock({
        id: phKey,
        type: 'phone',
        role: 'admin',
        status: adminByPhone.status === 'active' ? 'active' : 'pending',
        uid: adminByPhone.uid,
      });
    }
  }

  if (!activeOwnerUid) {
    const allPii = await store.listAllUserPii();
    const matched = allPii.find(
      (p) => p.phone && normalizeCanonicalE164(p.phone) === e164
    );
    if (matched) {
      activeOwnerUid = matched.uid;
      const role = await resolveRoleForUid(store, matched.uid);
      await store.setIdentityLock({
        id: phKey,
        type: 'phone',
        role,
        status: 'active',
        uid: matched.uid,
      });
    }
  }

  if (!activeOwnerUid && store.checkFirebaseAuthPhoneExists) {
    const authUid = await store.checkFirebaseAuthPhoneExists(e164).catch(() => null);
    if (authUid) {
      activeOwnerUid = authUid;
      const role = await resolveRoleForUid(store, authUid);
      await store.setIdentityLock({
        id: phKey,
        type: 'phone',
        role,
        status: 'active',
        uid: authUid,
      });
    }
  }

  const reqs = await store.findDoctorRequestsByPhoneOrEmail({ phone: e164 });
  const pendingDoctorRequest = reqs.find((r) => r.status === 'pending') || null;
  const approvedUnclaimedDoctorRequest =
    reqs.find((r) => r.status === 'approved' && !r.approvedUid) || null;
  const rejectedDoctorRequests = reqs.filter((r) => r.status === 'rejected');

  // If an approved doctor already claimed their UID via email login, mark ownerUid
  if (!activeOwnerUid) {
    const approvedClaimed = reqs.find((r) => r.status === 'approved' && r.approvedUid);
    if (approvedClaimed?.approvedUid) {
      activeOwnerUid = approvedClaimed.approvedUid;
    }
  }

  const openAdminInvite = await store.findOpenAdminInviteByContact({ phone: e164 });

  return {
    activeOwnerUid,
    pendingDoctorRequest,
    approvedUnclaimedDoctorRequest,
    rejectedDoctorRequests,
    openAdminInvite,
  };
}

interface EmailLookupSummary {
  activeOwnerUid: string | null;
  pendingDoctorRequest: DoctorSignupRequest | null;
  approvedUnclaimedDoctorRequest: DoctorSignupRequest | null;
  openAdminInvite: AdminInvite | null;
}

async function inspectEmailState(store: AuthDataStore, rawEmail: string): Promise<EmailLookupSummary> {
  const cleanEmail = normalizeEmail(rawEmail);
  const emKey = emailToIdentityKey(cleanEmail);
  const lock = await store.getIdentityLock(emKey);
  let activeOwnerUid: string | null = lock?.uid || null;

  if (!activeOwnerUid && cleanEmail === SUPER_ADMIN_EMAIL) {
    const superUid = await store.findUidByEmailInUsersOrAuth(cleanEmail);
    if (superUid) activeOwnerUid = superUid;
  }

  if (!activeOwnerUid) {
    const adminByEmail = await store.findAdminMemberByPhoneOrEmail({ email: cleanEmail });
    if (adminByEmail?.uid) {
      activeOwnerUid = adminByEmail.uid;
      await store.setIdentityLock({
        id: emKey,
        type: 'email',
        role: 'admin',
        status: adminByEmail.status === 'active' ? 'active' : 'pending',
        uid: adminByEmail.uid,
      });
    }
  }

  if (!activeOwnerUid) {
    const allPii = await store.listAllUserPii();
    const matched = allPii.find(
      (p) => p.email && normalizeEmail(p.email) === cleanEmail
    );
    if (matched) {
      activeOwnerUid = matched.uid;
      const role = await resolveRoleForUid(store, matched.uid);
      await store.setIdentityLock({
        id: emKey,
        type: 'email',
        role,
        status: 'active',
        uid: matched.uid,
      });
    }
  }

  if (!activeOwnerUid && store.checkFirebaseAuthEmailExists) {
    const authUid = await store.checkFirebaseAuthEmailExists(cleanEmail).catch(() => null);
    if (authUid) {
      activeOwnerUid = authUid;
      const role = await resolveRoleForUid(store, authUid);
      await store.setIdentityLock({
        id: emKey,
        type: 'email',
        role,
        status: 'active',
        uid: authUid,
      });
    }
  }

  const reqs = await store.findDoctorRequestsByPhoneOrEmail({ email: cleanEmail });
  const pendingDoctorRequest = reqs.find((r) => r.status === 'pending') || null;
  const approvedUnclaimedDoctorRequest =
    reqs.find((r) => r.status === 'approved' && !r.approvedUid) || null;
  if (!activeOwnerUid) {
    const approvedClaimed = reqs.find((r) => r.status === 'approved' && r.approvedUid);
    if (approvedClaimed?.approvedUid) {
      activeOwnerUid = approvedClaimed.approvedUid;
    }
  }
  const openAdminInvite = await store.findOpenAdminInviteByContact({ email: cleanEmail });

  return {
    activeOwnerUid,
    pendingDoctorRequest,
    approvedUnclaimedDoctorRequest,
    openAdminInvite,
  };
}

/**
 * Checks phone registration state BEFORE triggering Firebase Phone OTP.
 * Returns zero PII — only routing signals so existing users go straight to Password Login.
 */
export async function checkPhoneBeforeOtp(
  store: AuthDataStore,
  params: {
    phone: string;
    intent?: 'signup' | 'reset' | 'link';
    currentUid?: string | null;
    currentEmail?: string | null;
  }
): Promise<{
  ok: true;
  exists: boolean;
  canSendOtp: boolean;
  blockedReason?: 'already_registered' | 'pending_doctor_request' | 'not_registered';
}> {
  const e164 = normalizeCanonicalE164(params.phone);
  if (!isValidE164Phone(e164)) {
    throw new AuthServiceError(400, 'INVALID_PHONE', 'Invalid phone number format.');
  }

  const state = await inspectPhoneState(store, e164);
  const intent =
    params.intent === 'reset' ? 'reset' : params.intent === 'link' ? 'link' : 'signup';

  if (intent === 'reset') {
    if (state.activeOwnerUid) {
      return { ok: true, exists: true, canSendOtp: true };
    }
    return {
      ok: true,
      exists: false,
      canSendOtp: false,
      blockedReason: 'not_registered',
    };
  }

  if (intent === 'link') {
    if (state.activeOwnerUid && state.activeOwnerUid !== params.currentUid) {
      return {
        ok: true,
        exists: true,
        canSendOtp: false,
        blockedReason: 'already_registered',
      };
    }
    if (state.pendingDoctorRequest) {
      return {
        ok: true,
        exists: false,
        canSendOtp: false,
        blockedReason: 'pending_doctor_request',
      };
    }
    const callerEmail = normalizeEmail(params.currentEmail);
    if (
      state.approvedUnclaimedDoctorRequest &&
      (!callerEmail ||
        normalizeEmail(state.approvedUnclaimedDoctorRequest.email) !== callerEmail)
    ) {
      return {
        ok: true,
        exists: true,
        canSendOtp: false,
        blockedReason: 'already_registered',
      };
    }
    if (
      state.openAdminInvite &&
      (!callerEmail ||
        !state.openAdminInvite.email ||
        normalizeEmail(state.openAdminInvite.email) !== callerEmail)
    ) {
      return {
        ok: true,
        exists: true,
        canSendOtp: false,
        blockedReason: 'already_registered',
      };
    }
    return {
      ok: true,
      exists: Boolean(state.activeOwnerUid && state.activeOwnerUid === params.currentUid),
      canSendOtp: true,
    };
  }

  // Signup intent: MUST block OTP if phone already exists on any user!
  if (state.activeOwnerUid) {
    return {
      ok: true,
      exists: true,
      canSendOtp: false,
      blockedReason: 'already_registered',
    };
  }

  if (state.pendingDoctorRequest) {
    return {
      ok: true,
      exists: false,
      canSendOtp: false,
      blockedReason: 'pending_doctor_request',
    };
  }

  // Unclaimed approved doctor request or unclaimed open admin invite OR brand new user:
  // Allowed to verify OTP once and establish password.
  return {
    ok: true,
    exists: false,
    canSendOtp: true,
  };
}

/**
 * Pre-authentication Doctor Signup Request.
 * Validates strict email & phone uniqueness across all user types before saving as pending.
 */
export async function submitDoctorSignupRequest(
  store: AuthDataStore,
  input: {
    displayName: string;
    email: string;
    phone: string;
    country: CountryCode;
    licenseNo: string;
    authority: string;
    clinicName: string;
  }
): Promise<Omit<DoctorSignupRequest, 'createdAt' | 'updatedAt'>> {
  const displayName = String(input.displayName ?? '').trim().slice(0, 80);
  const email = normalizeEmail(input.email);
  const phone = normalizeCanonicalE164(input.phone);
  const country = input.country;
  const licenseNo = String(input.licenseNo ?? '').trim().slice(0, 40);
  const authority = String(input.authority ?? '').trim().slice(0, 80);
  const clinicName = String(input.clinicName ?? '').trim().slice(0, 100);

  if (displayName.length < 2) {
    throw new AuthServiceError(400, 'INVALID_NAME', 'Doctor full name is required (min 2 chars).');
  }
  if (!isValidEmail(email) || isSyntheticPhoneEmail(email)) {
    throw new AuthServiceError(400, 'INVALID_EMAIL', 'A valid email address is required.');
  }
  if (email === SUPER_ADMIN_EMAIL) {
    throw new AuthServiceError(409, 'EMAIL_ALREADY_IN_USE', 'This email is already reserved by an Administrator.');
  }
  if (!isValidE164Phone(phone)) {
    throw new AuthServiceError(400, 'INVALID_PHONE', 'A valid mobile phone number in international format is required.');
  }
  if (!isValidCountryCode(country)) {
    throw new AuthServiceError(400, 'INVALID_COUNTRY', 'Valid country code (EG, AE, SA) is required.');
  }
  if (licenseNo.length < 2) {
    throw new AuthServiceError(400, 'INVALID_LICENSE', 'Medical license number is required.');
  }
  if (authority.length < 2) {
    throw new AuthServiceError(400, 'INVALID_AUTHORITY', 'Issuing authority is required.');
  }
  if (clinicName.length < 2) {
    throw new AuthServiceError(400, 'INVALID_CLINIC', 'Clinic or hospital name is required.');
  }

  const [phoneState, emailState] = await Promise.all([
    inspectPhoneState(store, phone),
    inspectEmailState(store, email),
  ]);

  if (phoneState.pendingDoctorRequest || emailState.pendingDoctorRequest) {
    throw new AuthServiceError(
      409,
      'REQUEST_ALREADY_PENDING',
      'A Doctor Signup Request with this phone number or email is already pending Admin review.'
    );
  }

  if (phoneState.approvedUnclaimedDoctorRequest || emailState.approvedUnclaimedDoctorRequest) {
    throw new AuthServiceError(
      409,
      'DOCTOR_ALREADY_APPROVED',
      'A Doctor account with this phone number or email is already approved. Please proceed to Sign In.'
    );
  }

  if (phoneState.activeOwnerUid || phoneState.openAdminInvite) {
    throw new AuthServiceError(
      409,
      'PHONE_ALREADY_IN_USE',
      'This phone number is already registered to an existing account or admin invite.'
    );
  }

  if (emailState.activeOwnerUid || emailState.openAdminInvite) {
    throw new AuthServiceError(
      409,
      'EMAIL_ALREADY_IN_USE',
      'This email address is already registered to an existing account or admin invite.'
    );
  }

  const requestId = `dreq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const record: Omit<DoctorSignupRequest, 'createdAt' | 'updatedAt'> = {
    id: requestId,
    displayName,
    email,
    phone,
    country,
    licenseNo,
    authority,
    clinicName,
    status: 'pending',
  };

  await store.createDoctorRequestRecord(record);
  await store.setIdentityLock({
    id: phoneToIdentityKey(phone),
    type: 'phone',
    role: 'doctor',
    status: 'pending',
    requestId,
  });
  await store.setIdentityLock({
    id: emailToIdentityKey(email),
    type: 'email',
    role: 'doctor',
    status: 'pending',
    requestId,
  });

  await store
    .writeAuditLog({
      actorUid: requestId,
      action: 'doctor_signup_requested',
      reason: `${displayName} (${clinicName})`,
    })
    .catch(() => {});
  if (store.notifyAdminsDoctorRequest) {
    await store.notifyAdminsDoctorRequest(record).catch(() => {});
  }

  return record;
}

/**
 * Resolves the authoritative role for an authenticated Firebase user.
 * Automatically identifies Admins, Approved Doctors, Pending Doctors, and Clients from email/phone
 * without any role selector UI, while preventing cross-account phone/email duplication.
 */
export async function resolveAuthenticatedUserRole(
  store: AuthDataStore,
  caller: VerifiedCallerIdentity
): Promise<{
  ok: true;
  role: ResolvedAccountState;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isNewAccount: boolean;
  hasPhone: boolean;
  doctorActivated?: boolean;
  pendingRequest?: Pick<
    DoctorSignupRequest,
    'id' | 'displayName' | 'clinicName' | 'licenseNo' | 'authority' | 'country'
  >;
  rejectedRequest?: Pick<DoctorSignupRequest, 'id' | 'displayName' | 'rejectionReason'>;
}> {
  const uid = caller.uid;
  const rawEmail = normalizeEmail(caller.email);
  const verifiedEmail =
    caller.emailVerified && rawEmail && !isSyntheticPhoneEmail(rawEmail) ? rawEmail : '';
  const verifiedPhone = caller.phoneNumber ? normalizeCanonicalE164(caller.phoneNumber) : '';

  const phKey = verifiedPhone ? phoneToIdentityKey(verifiedPhone) : null;
  const emKey = verifiedEmail ? emailToIdentityKey(verifiedEmail) : null;

  const [phLock, emLock] = await Promise.all([
    phKey ? store.getIdentityLock(phKey) : Promise.resolve(null),
    emKey ? store.getIdentityLock(emKey) : Promise.resolve(null),
  ]);

  // Ensure phone/email cannot be claimed by a different Firebase UID
  if (phLock?.uid && phLock.uid !== uid) {
    throw new AuthServiceError(
      409,
      'DUPLICATE_PHONE_DIFFERENT_ACCOUNT',
      'This phone number is already bound to another account.'
    );
  }
  if (emLock?.uid && emLock.uid !== uid) {
    throw new AuthServiceError(
      409,
      'DUPLICATE_EMAIL_DIFFERENT_ACCOUNT',
      'This email is already bound to another account.'
    );
  }

  // Legacy PII fallback check against other UIDs
  const allPii = await store.listAllUserPii();
  const callerPii = allPii.find((p) => p.uid === uid) || (await store.getUserPii(uid));
  const storedPhone = callerPii?.phone ? normalizeCanonicalE164(callerPii.phone) : '';
  const hasPhone = Boolean(verifiedPhone || storedPhone);

  const [preAdminDoc, preDocProf, preUserProf, preHasSubject] = await Promise.all([
    store.getAdminMember(uid),
    store.getDoctorProfile(uid),
    store.getUserProfile(uid),
    store.subjectExists(uid),
  ]);
  const isNewAccount =
    !preUserProf &&
    !preHasSubject &&
    !preDocProf &&
    preAdminDoc?.status !== 'active';

  if (verifiedPhone) {
    const otherPhoneOwner = allPii.find(
      (p) => p.uid !== uid && p.phone && normalizeCanonicalE164(p.phone) === verifiedPhone
    );
    if (otherPhoneOwner) {
      throw new AuthServiceError(
        409,
        'DUPLICATE_PHONE_DIFFERENT_ACCOUNT',
        'This phone number is already bound to another account.'
      );
    }
  }
  if (verifiedEmail) {
    const otherEmailOwner = allPii.find(
      (p) => p.uid !== uid && p.email && normalizeEmail(p.email) === verifiedEmail
    );
    if (otherEmailOwner) {
      throw new AuthServiceError(
        409,
        'DUPLICATE_EMAIL_DIFFERENT_ACCOUNT',
        'This email is already bound to another account.'
      );
    }
  }

  const syncLocksForUid = async (role: IdentityRole) => {
    if (phKey) {
      await store.setIdentityLock({ id: phKey, type: 'phone', role, status: 'active', uid });
    }
    if (emKey) {
      await store.setIdentityLock({ id: emKey, type: 'email', role, status: 'active', uid });
    }
  };

  // 1. SUPER ADMIN CHECK (recognized automatically by verified email)
  if (verifiedEmail && verifiedEmail === SUPER_ADMIN_EMAIL) {
    await syncLocksForUid('admin');
    const existingAdmin = preAdminDoc;
    if (!existingAdmin) {
      await store.upsertAdminMember(
        uid,
        {
          uid,
          displayName: caller.displayName?.trim() || 'Super Admin',
          email: verifiedEmail,
          ...(verifiedPhone ? { phone: verifiedPhone } : {}),
          roleLabel: 'Super Admin',
          status: 'active',
        },
        true
      );
    }
    return {
      ok: true,
      role: 'admin',
      isAdmin: true,
      isSuperAdmin: true,
      isNewAccount,
      hasPhone,
    };
  }

  // 2. ACTIVE ADMIN OR OPEN ADMIN INVITE CHECK
  const existingAdminDoc = preAdminDoc;
  if (existingAdminDoc?.status === 'active') {
    await syncLocksForUid('admin');
    return {
      ok: true,
      role: 'admin',
      isAdmin: true,
      isSuperAdmin: false,
      isNewAccount: false,
      hasPhone: Boolean(hasPhone || existingAdminDoc.phone),
    };
  }

  const openInvite = await store.findOpenAdminInviteByContact({
    ...(verifiedEmail ? { email: verifiedEmail } : {}),
    ...(verifiedPhone ? { phone: verifiedPhone } : {}),
  });
  if (openInvite) {
    const existingProf = await store.getUserProfile(uid);
    const hasSubject = await store.subjectExists(uid);
    const existingDocProf = await store.getDoctorProfile(uid);
    if (hasSubject || existingDocProf || (existingProf && existingProf.isDoctor)) {
      throw new AuthServiceError(
        409,
        'ROLE_CONFLICT',
        'This account is already registered under a non-admin role. Admins must use a dedicated phone/email.'
      );
    }
    const adminName = existingProf?.displayName || caller.displayName?.trim() || openInvite.displayName || 'Admin';
    await store.upsertAdminMember(
      uid,
      {
        uid,
        displayName: adminName,
        ...(verifiedEmail ? { email: verifiedEmail } : {}),
        ...(verifiedPhone ? { phone: verifiedPhone } : {}),
        ...(openInvite.roleLabel ? { roleLabel: openInvite.roleLabel } : {}),
        status: 'active',
        inviteId: openInvite.id,
        approvedBy: openInvite.createdBy,
      },
      !existingAdminDoc
    );
    await store.claimAdminInviteRecord(openInvite.id, uid);
    await syncLocksForUid('admin');
    if (verifiedEmail || verifiedPhone) {
      await store.upsertUserPii(uid, {
        ...(verifiedEmail ? { email: verifiedEmail } : {}),
        ...(verifiedPhone ? { phone: verifiedPhone } : {}),
      });
    }
    await store
      .writeAuditLog({
        actorUid: uid,
        action: 'admin_invite_claimed',
        reason: `Invite ${openInvite.id}`,
      })
      .catch(() => {});
    return {
      ok: true,
      role: 'admin',
      isAdmin: true,
      isSuperAdmin: false,
      isNewAccount,
      hasPhone: Boolean(hasPhone || openInvite.phone),
    };
  }

  if (existingAdminDoc?.status === 'revoked') {
    throw new AuthServiceError(
      403,
      'ADMIN_REVOKED',
      'Administrator access for this account has been revoked.'
    );
  }

  // 3. DOCTOR DETECTION (Approved pre-auth request, existing doctor, pending request, or rejected request)
  const matchingReqs = await store.findDoctorRequestsByPhoneOrEmail({
    ...(verifiedEmail ? { email: verifiedEmail } : {}),
    ...(verifiedPhone ? { phone: verifiedPhone } : {}),
  });

  const approvedReq = matchingReqs.find((r) => r.status === 'approved');
  if (approvedReq) {
    if (approvedReq.approvedUid && approvedReq.approvedUid !== uid) {
      throw new AuthServiceError(
        409,
        'DOCTOR_REQUEST_CLAIMED_BY_OTHER',
        'This approved Doctor account has already been activated by another login.'
      );
    }

    const [existingProf, hasSubject, existingDocProf] = await Promise.all([
      store.getUserProfile(uid),
      store.subjectExists(uid),
      store.getDoctorProfile(uid),
    ]);

    if (hasSubject || (existingProf && !existingProf.isDoctor)) {
      throw new AuthServiceError(
        409,
        'ROLE_CONFLICT_ALREADY_CLIENT',
        'This account is already registered as a Client. Doctors must use a dedicated phone and email.'
      );
    }

    let doctorActivated = false;
    if (!existingDocProf || existingDocProf.status !== 'verified') {
      await store.upsertDoctorProfile(
        uid,
        {
          uid,
          displayName: approvedReq.displayName,
          licenseNo: approvedReq.licenseNo,
          authority: approvedReq.authority,
          country: approvedReq.country,
          clinicName: approvedReq.clinicName,
          status: 'verified',
          verifiedBy: approvedReq.reviewedBy || 'admin',
        },
        !existingDocProf
      );
      doctorActivated = true;
    }

    if (!existingProf) {
      const dialect =
        approvedReq.country === 'EG'
          ? 'egyptian'
          : approvedReq.country === 'AE' || approvedReq.country === 'SA'
          ? 'gulf'
          : 'egyptian';
      await store.upsertUserProfile(
        uid,
        {
          uid,
          displayName: approvedReq.displayName,
          locale: 'ar',
          dialect,
          country: approvedReq.country,
          checkinTime: '21:00',
          reminderEnabled: false,
          consentVersion: 2,
          consentSignedAt: new Date().toISOString(),
          isDoctor: true,
          doctorStatus: 'verified',
          theme: 'light',
        },
        true
      );
    } else if (!existingProf.isDoctor || existingProf.doctorStatus !== 'verified') {
      await store.upsertUserProfile(
        uid,
        {
          uid,
          isDoctor: true,
          doctorStatus: 'verified',
        },
        false
      );
    }

    await store.upsertUserPii(uid, {
      email: verifiedEmail || approvedReq.email,
      phone: verifiedPhone || approvedReq.phone,
    });

    if (approvedReq.approvedUid !== uid) {
      await store.updateDoctorRequestRecord(approvedReq.id, { approvedUid: uid });
    }

    // Lock BOTH phone and email from the approved request AND token to this UID + role 'doctor'
    await Promise.all([
      store.setIdentityLock({
        id: phoneToIdentityKey(approvedReq.phone),
        type: 'phone',
        role: 'doctor',
        status: 'active',
        uid,
        requestId: approvedReq.id,
      }),
      store.setIdentityLock({
        id: emailToIdentityKey(approvedReq.email),
        type: 'email',
        role: 'doctor',
        status: 'active',
        uid,
        requestId: approvedReq.id,
      }),
      syncLocksForUid('doctor'),
    ]);

    return {
      ok: true,
      role: 'doctor',
      isAdmin: false,
      isSuperAdmin: false,
      isNewAccount,
      hasPhone: Boolean(hasPhone || approvedReq.phone),
      doctorActivated,
    };
  }

  const [existingDocProf, existingUserProf] = await Promise.all([
    store.getDoctorProfile(uid),
    store.getUserProfile(uid),
  ]);

  if (existingDocProf || existingUserProf?.isDoctor) {
    if (
      (phLock && phLock.role !== 'doctor' && phLock.uid && phLock.uid !== uid) ||
      (emLock && emLock.role !== 'doctor' && emLock.uid && emLock.uid !== uid)
    ) {
      throw new AuthServiceError(409, 'ROLE_CONFLICT', 'Phone or email belongs to a non-doctor account.');
    }
    await syncLocksForUid('doctor');
    return {
      ok: true,
      role: 'doctor',
      isAdmin: false,
      isSuperAdmin: false,
      isNewAccount: false,
      hasPhone,
    };
  }

  const pendingReq = matchingReqs.find((r) => r.status === 'pending');
  if (pendingReq) {
    return {
      ok: true,
      role: 'doctor_pending',
      isAdmin: false,
      isSuperAdmin: false,
      isNewAccount,
      hasPhone: Boolean(hasPhone || pendingReq.phone),
      pendingRequest: {
        id: pendingReq.id,
        displayName: pendingReq.displayName,
        clinicName: pendingReq.clinicName,
        licenseNo: pendingReq.licenseNo,
        authority: pendingReq.authority,
        country: pendingReq.country,
      },
    };
  }

  const rejectedReq = matchingReqs.find((r) => r.status === 'rejected');
  if (rejectedReq && !existingUserProf) {
    return {
      ok: true,
      role: 'doctor_rejected',
      isAdmin: false,
      isSuperAdmin: false,
      isNewAccount,
      hasPhone: Boolean(hasPhone || rejectedReq.phone),
      rejectedRequest: {
        id: rejectedReq.id,
        displayName: rejectedReq.displayName,
        rejectionReason: rejectedReq.rejectionReason,
      },
    };
  }

  // 4. CLIENT ROLE (Default) — enforce no cross-role reservation conflict
  if (phLock && phLock.role !== 'client') {
    throw new AuthServiceError(
      409,
      'ROLE_CONFLICT',
      `This phone number is reserved for a ${phLock.role} account.`
    );
  }
  if (emLock && emLock.role !== 'client') {
    throw new AuthServiceError(
      409,
      'ROLE_CONFLICT',
      `This email address is reserved for a ${emLock.role} account.`
    );
  }

  await syncLocksForUid('client');
  if (verifiedEmail || verifiedPhone) {
    await store.upsertUserPii(uid, {
      ...(verifiedEmail ? { email: verifiedEmail } : {}),
      ...(verifiedPhone ? { phone: verifiedPhone } : {}),
    });
  }

  return {
    ok: true,
    role: 'client',
    isAdmin: false,
    isSuperAdmin: false,
    isNewAccount,
    hasPhone,
  };
}

/**
 * Admin reviews (approves or rejects) a pre-auth Doctor Signup Request.
 */
export async function reviewDoctorSignupRequest(
  store: AuthDataStore,
  params: {
    adminUid: string;
    adminEmail?: string | null;
    adminEmailVerified?: boolean;
    requestId: string;
    decision: 'approved' | 'rejected';
    reason?: string;
  }
): Promise<{ ok: true; status: 'approved' | 'rejected' }> {
  const isSuper =
    Boolean(params.adminEmailVerified) &&
    normalizeEmail(params.adminEmail) === SUPER_ADMIN_EMAIL;
  const adminDoc = isSuper ? null : await store.getAdminMember(params.adminUid);
  if (!isSuper && adminDoc?.status !== 'active') {
    throw new AuthServiceError(403, 'FORBIDDEN', 'Only active administrators can review doctor requests.');
  }

  const req = await store.getDoctorRequest(params.requestId);
  if (!req) {
    throw new AuthServiceError(404, 'NOT_FOUND', 'Doctor signup request not found.');
  }

  const nowIso = new Date().toISOString();

  if (params.decision === 'approved') {
    const [phoneState, emailState] = await Promise.all([
      inspectPhoneState(store, req.phone),
      inspectEmailState(store, req.email),
    ]);
    if (
      (phoneState.activeOwnerUid && phoneState.activeOwnerUid !== req.approvedUid) ||
      phoneState.openAdminInvite
    ) {
      throw new AuthServiceError(
        409,
        'PHONE_ALREADY_IN_USE',
        'Cannot approve: phone number was registered by another account or admin invite.'
      );
    }
    if (
      (emailState.activeOwnerUid && emailState.activeOwnerUid !== req.approvedUid) ||
      emailState.openAdminInvite
    ) {
      throw new AuthServiceError(
        409,
        'EMAIL_ALREADY_IN_USE',
        'Cannot approve: email address was registered by another account or admin invite.'
      );
    }

    await store.updateDoctorRequestRecord(req.id, {
      status: 'approved',
      reviewedBy: params.adminUid,
      reviewedAt: nowIso,
      rejectionReason: undefined,
    });
    await Promise.all([
      store.setIdentityLock({
        id: phoneToIdentityKey(req.phone),
        type: 'phone',
        role: 'doctor',
        status: 'approved',
        ...(req.approvedUid ? { uid: req.approvedUid } : {}),
        requestId: req.id,
      }),
      store.setIdentityLock({
        id: emailToIdentityKey(req.email),
        type: 'email',
        role: 'doctor',
        status: 'approved',
        ...(req.approvedUid ? { uid: req.approvedUid } : {}),
        requestId: req.id,
      }),
    ]);
    await store
      .writeAuditLog({
        actorUid: params.adminUid,
        action: 'doctor_request_approved',
        reason: `${req.displayName} (${req.licenseNo})`,
      })
      .catch(() => {});
    return { ok: true, status: 'approved' };
  }

  // Rejected
  const reason = params.reason?.trim().slice(0, 300) || 'Rejected by admin';
  await store.updateDoctorRequestRecord(req.id, {
    status: 'rejected',
    reviewedBy: params.adminUid,
    reviewedAt: nowIso,
    rejectionReason: reason,
  });

  // Release unowned locks reserved for this request so user could fix/reapply
  const phKey = phoneToIdentityKey(req.phone);
  const emKey = emailToIdentityKey(req.email);
  const [phLock, emLock] = await Promise.all([
    store.getIdentityLock(phKey),
    store.getIdentityLock(emKey),
  ]);
  if (phLock && !phLock.uid && phLock.requestId === req.id) {
    await store.deleteIdentityLock(phKey);
  }
  if (emLock && !emLock.uid && emLock.requestId === req.id) {
    await store.deleteIdentityLock(emKey);
  }

  await store
    .writeAuditLog({
      actorUid: params.adminUid,
      action: 'doctor_request_rejected',
      reason: `${req.displayName}: ${reason}`,
    })
    .catch(() => {});

  return { ok: true, status: 'rejected' };
}

/**
 * Admin creates a pre-approved Admin Invite with strict uniqueness validation
 * so an existing Client/Doctor phone or email cannot also be invited as an Admin.
 */
export async function createUniqueAdminInvite(
  store: AuthDataStore,
  params: {
    adminUid: string;
    adminEmail?: string | null;
    adminEmailVerified?: boolean;
    displayName: string;
    contactType: 'email' | 'phone';
    email?: string;
    phone?: string;
    roleLabel?: string;
  }
): Promise<{ id: string }> {
  const isSuper =
    Boolean(params.adminEmailVerified) &&
    normalizeEmail(params.adminEmail) === SUPER_ADMIN_EMAIL;
  const adminDoc = isSuper ? null : await store.getAdminMember(params.adminUid);
  if (!isSuper && adminDoc?.status !== 'active') {
    throw new AuthServiceError(403, 'FORBIDDEN', 'Only active administrators can create admin invites.');
  }

  const displayName = params.displayName.trim().slice(0, 80);
  if (displayName.length < 2) {
    throw new AuthServiceError(400, 'INVALID_NAME', 'Admin name is required.');
  }

  let cleanEmail = '';
  let cleanPhone = '';

  if (params.contactType === 'email') {
    cleanEmail = normalizeEmail(params.email);
    if (!isValidEmail(cleanEmail) || isSyntheticPhoneEmail(cleanEmail)) {
      throw new AuthServiceError(400, 'INVALID_EMAIL', 'A valid Google email address is required.');
    }
    const state = await inspectEmailState(store, cleanEmail);
    if (
      state.activeOwnerUid ||
      state.pendingDoctorRequest ||
      state.approvedUnclaimedDoctorRequest ||
      state.openAdminInvite
    ) {
      throw new AuthServiceError(
        409,
        'EMAIL_ALREADY_IN_USE',
        'This email is already registered to another user, doctor, or open admin invite.'
      );
    }
  } else {
    cleanPhone = normalizeCanonicalE164(params.phone);
    if (!isValidE164Phone(cleanPhone)) {
      throw new AuthServiceError(400, 'INVALID_PHONE', 'Phone must be in E.164 format, e.g. +201012345678.');
    }
    const state = await inspectPhoneState(store, cleanPhone);
    if (
      state.activeOwnerUid ||
      state.pendingDoctorRequest ||
      state.approvedUnclaimedDoctorRequest ||
      state.openAdminInvite
    ) {
      throw new AuthServiceError(
        409,
        'PHONE_ALREADY_IN_USE',
        'This phone number is already registered to another user, doctor, or open admin invite.'
      );
    }
  }

  const id = `adminv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  await store.createAdminInviteRecord({
    id,
    displayName,
    contactType: params.contactType,
    ...(cleanEmail ? { email: cleanEmail } : {}),
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    ...(params.roleLabel?.trim() ? { roleLabel: params.roleLabel.trim().slice(0, 60) } : {}),
    status: 'open',
    createdBy: params.adminUid,
  });

  if (cleanPhone) {
    await store.setIdentityLock({
      id: phoneToIdentityKey(cleanPhone),
      type: 'phone',
      role: 'admin',
      status: 'pending',
      inviteId: id,
    });
  } else if (cleanEmail) {
    await store.setIdentityLock({
      id: emailToIdentityKey(cleanEmail),
      type: 'email',
      role: 'admin',
      status: 'pending',
      inviteId: id,
    });
  }

  await store
    .writeAuditLog({
      actorUid: params.adminUid,
      action: 'admin_invite_created',
      reason: `${params.contactType}: ${cleanEmail || cleanPhone}`,
    })
    .catch(() => {});

  return { id };
}

export async function revokeUniqueAdminInvite(
  store: AuthDataStore,
  params: {
    adminUid: string;
    adminEmail?: string | null;
    adminEmailVerified?: boolean;
    inviteId: string;
  }
): Promise<void> {
  const isSuper =
    Boolean(params.adminEmailVerified) &&
    normalizeEmail(params.adminEmail) === SUPER_ADMIN_EMAIL;
  const adminDoc = isSuper ? null : await store.getAdminMember(params.adminUid);
  if (!isSuper && adminDoc?.status !== 'active') {
    throw new AuthServiceError(403, 'FORBIDDEN', 'Forbidden');
  }
  const invite = await store.getAdminInvite(params.inviteId);
  if (!invite) {
    throw new AuthServiceError(404, 'NOT_FOUND', 'Admin invite not found.');
  }
  await store.revokeAdminInviteRecord(params.inviteId);
  if (invite.phone) {
    const phKey = phoneToIdentityKey(invite.phone);
    const lock = await store.getIdentityLock(phKey);
    if (lock && !lock.uid && lock.inviteId === invite.id) {
      await store.deleteIdentityLock(phKey);
    }
  }
  if (invite.email) {
    const emKey = emailToIdentityKey(invite.email);
    const lock = await store.getIdentityLock(emKey);
    if (lock && !lock.uid && lock.inviteId === invite.id) {
      await store.deleteIdentityLock(emKey);
    }
  }
  await store
    .writeAuditLog({
      actorUid: params.adminUid,
      action: 'admin_invite_revoked',
      reason: invite.email || invite.phone || invite.id,
    })
    .catch(() => {});
}
