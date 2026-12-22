import { auth } from './firebase';
import type {
  CountryCode,
  DoctorSignupRequest,
  Locale,
  ResolvedAccountState,
} from '../shared/types';

export interface CheckPhoneResult {
  ok: true;
  exists: boolean;
  canSendOtp: boolean;
  blockedReason?: 'already_registered' | 'pending_doctor_request' | 'not_registered';
}

export interface ResolveRoleResult {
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
}

export class AuthApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function formatAuthApiError(err: unknown, locale: Locale): string {
  const code = err instanceof AuthApiError ? err.code : '';
  switch (code) {
    case 'PHONE_ALREADY_IN_USE':
      return locale === 'ar'
        ? 'رقم الموبايل مسجل بالفعل لحساب آخر ولا يمكن استخدام نفس الرقم لأكثر من نوع حساب.'
        : 'This mobile number is already registered to another account. Each role requires a unique phone number.';
    case 'EMAIL_ALREADY_IN_USE':
      return locale === 'ar'
        ? 'البريد الإلكتروني مسجل بالفعل لحساب آخر ولا يمكن تكراره.'
        : 'This email address is already registered to another account.';
    case 'REQUEST_ALREADY_PENDING':
      return locale === 'ar'
        ? 'يوجد طلب تسجيل طبيب معلّق بالفعل لهذا الرقم أو البريد، بانتظار موافقة الإدارة.'
        : 'A Doctor Signup Request for this phone or email is already awaiting Admin approval.';
    case 'DOCTOR_ALREADY_APPROVED':
      return locale === 'ar'
        ? 'تم اعتماد طلب الطبيب لهذا الرقم/البريد مسبقًا! يمكنك العودة وتسجيل الدخول مباشرة.'
        : 'A Doctor account for this phone/email is already approved! Return to Sign In to access your account.';
    case 'DUPLICATE_PHONE_DIFFERENT_ACCOUNT':
    case 'DUPLICATE_EMAIL_DIFFERENT_ACCOUNT':
    case 'ROLE_CONFLICT':
    case 'ROLE_CONFLICT_ALREADY_CLIENT':
      return locale === 'ar'
        ? 'هذا الرقم أو البريد مرتبط بالفعل بحساب أو نوع مستخدم مختلف. استخدم بيانات مستقلة لكل حساب.'
        : 'This phone number or email is already bound to a different user or role. Please use unique credentials.';
    case 'ADMIN_REVOKED':
      return locale === 'ar'
        ? 'تم إيقاف صلاحية الإدارة لهذا الحساب.'
        : 'Administrator access for this account has been revoked.';
    case 'RATE_LIMITED':
      return locale === 'ar'
        ? 'محاولات كثيرة متتالية. انتظر قليلًا ثم أعد المحاولة.'
        : 'Too many requests. Please wait a moment and try again.';
    default:
      return err instanceof Error ? err.message : locale === 'ar' ? 'حدث خطأ غير متوقع.' : 'Unexpected error.';
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    code?: string;
    error?: string;
  };
  if (!res.ok || data.ok === false) {
    throw new AuthApiError(
      res.status,
      data.code || 'REQUEST_FAILED',
      data.error || `Request failed (${res.status})`
    );
  }
  return data as T;
}

export async function checkPhoneBeforeOtpApi(
  phone: string,
  intent: 'signup' | 'reset' | 'link' = 'signup'
): Promise<CheckPhoneResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (intent === 'link') {
    const token = await auth.currentUser?.getIdToken();
    if (!token) {
      throw new AuthApiError(401, 'MISSING_TOKEN', 'Not signed in.');
    }
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch('/api/auth/check-phone', {
    method: 'POST',
    headers,
    body: JSON.stringify({ phone, intent }),
  });
  return parseJsonResponse<CheckPhoneResult>(res);
}

export async function submitDoctorSignupRequestApi(payload: {
  displayName: string;
  email: string;
  phone: string;
  country: CountryCode;
  licenseNo: string;
  authority: string;
  clinicName: string;
}): Promise<{ ok: true; request: DoctorSignupRequest }> {
  const res = await fetch('/api/auth/doctor-signup-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ ok: true; request: DoctorSignupRequest }>(res);
}

export async function resolveAuthenticatedRoleApi(tokenOverride?: string): Promise<ResolveRoleResult> {
  const token = tokenOverride || (await auth.currentUser?.getIdToken());
  if (!token) {
    throw new AuthApiError(401, 'MISSING_TOKEN', 'Not signed in.');
  }
  const res = await fetch('/api/auth/resolve-role', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({}),
  });
  return parseJsonResponse<ResolveRoleResult>(res);
}

export async function reviewDoctorSignupRequestApi(params: {
  requestId: string;
  decision: 'approved' | 'rejected';
  reason?: string;
}): Promise<{ ok: true; status: 'approved' | 'rejected' }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new AuthApiError(401, 'MISSING_TOKEN', 'Not signed in.');
  const res = await fetch('/api/auth/admin/review-doctor-request', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<{ ok: true; status: 'approved' | 'rejected' }>(res);
}

export async function createAdminInviteApi(params: {
  displayName: string;
  contactType: 'email' | 'phone';
  email?: string;
  phone?: string;
  roleLabel?: string;
}): Promise<{ ok: true; id: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new AuthApiError(401, 'MISSING_TOKEN', 'Not signed in.');
  const res = await fetch('/api/auth/admin/create-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<{ ok: true; id: string }>(res);
}

export async function revokeAdminInviteApi(inviteId: string): Promise<{ ok: true }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new AuthApiError(401, 'MISSING_TOKEN', 'Not signed in.');
  const res = await fetch('/api/auth/admin/revoke-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ inviteId }),
  });
  return parseJsonResponse<{ ok: true }>(res);
}
