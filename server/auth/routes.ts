import type { Express, Request, Response } from 'express';
import { adminUnavailableReason, getAdmin } from '../notify/admin.ts';
import { createFirestoreAuthStore } from './firestoreStore.ts';
import {
  AuthServiceError,
  checkPhoneBeforeOtp,
  createUniqueAdminInvite,
  resolveAuthenticatedUserRole,
  reviewDoctorSignupRequest,
  revokeUniqueAdminInvite,
  submitDoctorSignupRequest,
  type VerifiedCallerIdentity,
} from './service.ts';

const ID = /^[A-Za-z0-9_-]{1,128}$/;

interface RateBucket {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateBucket>();

function enforceRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const bucket = rateBuckets.get(key) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
  if (bucket.timestamps.length >= maxRequests) {
    rateBuckets.set(key, bucket);
    return false;
  }
  bucket.timestamps.push(now);
  rateBuckets.set(key, bucket);
  return true;
}

function clientIp(req: Request): string {
  const fwd = req.header('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || req.ip || 'unknown';
}

async function verifyCaller(req: Request): Promise<VerifiedCallerIdentity> {
  const admin = getAdmin();
  if (!admin) {
    throw new AuthServiceError(503, 'ADMIN_UNAVAILABLE', adminUnavailableReason());
  }
  const m = /^Bearer (.+)$/.exec(req.header('authorization') || '');
  if (!m) {
    throw new AuthServiceError(401, 'MISSING_TOKEN', 'Missing sign-in token.');
  }
  try {
    const decoded = await admin.auth.verifyIdToken(m[1]);
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : null,
      emailVerified: Boolean(decoded.email_verified),
      phoneNumber: typeof decoded.phone_number === 'string' ? decoded.phone_number : null,
      displayName: typeof decoded.name === 'string' ? decoded.name : null,
    };
  } catch {
    throw new AuthServiceError(401, 'INVALID_TOKEN', 'Invalid or expired sign-in token.');
  }
}

function handleRouteError(res: Response, err: unknown, tag: string) {
  if (err instanceof AuthServiceError) {
    return res.status(err.status).json({
      ok: false,
      code: err.code,
      error: err.message,
    });
  }
  const msg = err instanceof Error ? err.message : 'Auth route error';
  console.error(`[auth/${tag}]`, msg);
  return res.status(500).json({ ok: false, code: 'INTERNAL_ERROR', error: msg });
}

export function registerAuthRoutes(app: Express): void {
  // 1. Pre-OTP phone registration check (MUST run before Firebase sends OTP)
  app.post('/api/auth/check-phone', async (req: Request, res: Response) => {
    try {
      if (!enforceRateLimit(`chk:${clientIp(req)}`, 30, 60_000)) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many phone checks. Please wait a minute.',
        });
      }
      const admin = getAdmin();
      if (!admin) {
        return res.status(503).json({ ok: false, code: 'ADMIN_UNAVAILABLE', error: adminUnavailableReason() });
      }
      const store = createFirestoreAuthStore(admin.db, admin.auth);
      const phone = String(req.body?.phone ?? '').trim();
      const rawIntent = req.body?.intent;
      const intent: 'signup' | 'reset' | 'link' =
        rawIntent === 'reset' ? 'reset' : rawIntent === 'link' ? 'link' : 'signup';
      let currentUid: string | null = null;
      let currentEmail: string | null = null;
      if (intent === 'link') {
        const caller = await verifyCaller(req);
        currentUid = caller.uid;
        currentEmail = caller.emailVerified ? caller.email : null;
      }
      const result = await checkPhoneBeforeOtp(store, {
        phone,
        intent,
        currentUid,
        currentEmail,
      });
      return res.json(result);
    } catch (err) {
      return handleRouteError(res, err, 'check-phone');
    }
  });

  // 2. Public Pre-Auth Doctor Signup Request (requires Admin approval)
  app.post('/api/auth/doctor-signup-request', async (req: Request, res: Response) => {
    try {
      if (!enforceRateLimit(`dreq:${clientIp(req)}`, 10, 10 * 60_000)) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Too many requests. Please wait a few minutes before submitting again.',
        });
      }
      const admin = getAdmin();
      if (!admin) {
        return res.status(503).json({ ok: false, code: 'ADMIN_UNAVAILABLE', error: adminUnavailableReason() });
      }
      const store = createFirestoreAuthStore(admin.db, admin.auth);
      const b = req.body ?? {};
      const record = await submitDoctorSignupRequest(store, {
        displayName: b.displayName,
        email: b.email,
        phone: b.phone,
        country: b.country,
        licenseNo: b.licenseNo,
        authority: b.authority,
        clinicName: b.clinicName,
      });
      return res.status(201).json({ ok: true, request: record });
    } catch (err) {
      return handleRouteError(res, err, 'doctor-signup-request');
    }
  });

  // 3. Authenticated Automatic Role Detection & Cross-Role Identity Lock
  app.post('/api/auth/resolve-role', async (req: Request, res: Response) => {
    try {
      const caller = await verifyCaller(req);
      const admin = getAdmin()!;
      const store = createFirestoreAuthStore(admin.db, admin.auth);
      const result = await resolveAuthenticatedUserRole(store, caller);
      return res.json(result);
    } catch (err) {
      return handleRouteError(res, err, 'resolve-role');
    }
  });

  // 4. Admin Reviews (Approves / Rejects) Doctor Signup Request
  app.post('/api/auth/admin/review-doctor-request', async (req: Request, res: Response) => {
    try {
      const caller = await verifyCaller(req);
      const admin = getAdmin()!;
      const store = createFirestoreAuthStore(admin.db, admin.auth);
      const requestId = String(req.body?.requestId ?? '').trim();
      const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
      if (!ID.test(requestId) || !decision) {
        return res.status(400).json({ ok: false, code: 'BAD_REQUEST', error: 'Valid requestId and decision required.' });
      }
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
      const result = await reviewDoctorSignupRequest(store, {
        adminUid: caller.uid,
        adminEmail: caller.email,
        adminEmailVerified: caller.emailVerified,
        requestId,
        decision,
        reason,
      });
      return res.json(result);
    } catch (err) {
      return handleRouteError(res, err, 'review-doctor-request');
    }
  });

  // 5. Admin Creates Unique Admin Invite (blocked if phone/email used by client or doctor)
  app.post('/api/auth/admin/create-invite', async (req: Request, res: Response) => {
    try {
      const caller = await verifyCaller(req);
      const admin = getAdmin()!;
      const store = createFirestoreAuthStore(admin.db, admin.auth);
      const b = req.body ?? {};
      const contactType = b.contactType === 'email' ? 'email' : b.contactType === 'phone' ? 'phone' : null;
      if (!contactType) {
        return res.status(400).json({ ok: false, code: 'BAD_REQUEST', error: 'Valid contactType required.' });
      }
      const result = await createUniqueAdminInvite(store, {
        adminUid: caller.uid,
        adminEmail: caller.email,
        adminEmailVerified: caller.emailVerified,
        displayName: String(b.displayName ?? ''),
        contactType,
        email: typeof b.email === 'string' ? b.email : undefined,
        phone: typeof b.phone === 'string' ? b.phone : undefined,
        roleLabel: typeof b.roleLabel === 'string' ? b.roleLabel : undefined,
      });
      return res.status(201).json({ ok: true, id: result.id });
    } catch (err) {
      return handleRouteError(res, err, 'create-invite');
    }
  });

  // 6. Admin Revokes Admin Invite & Releases Reservation Lock
  app.post('/api/auth/admin/revoke-invite', async (req: Request, res: Response) => {
    try {
      const caller = await verifyCaller(req);
      const admin = getAdmin()!;
      const store = createFirestoreAuthStore(admin.db, admin.auth);
      const inviteId = String(req.body?.inviteId ?? '').trim();
      if (!ID.test(inviteId)) {
        return res.status(400).json({ ok: false, code: 'BAD_REQUEST', error: 'Invalid inviteId.' });
      }
      await revokeUniqueAdminInvite(store, {
        adminUid: caller.uid,
        adminEmail: caller.email,
        adminEmailVerified: caller.emailVerified,
        inviteId,
      });
      return res.json({ ok: true });
    } catch (err) {
      return handleRouteError(res, err, 'revoke-invite');
    }
  });
}
