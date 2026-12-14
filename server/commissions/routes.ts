import type { Express, Request, Response } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminUnavailableReason, getAdmin } from '../notify/admin.ts';
import {
  calculateDoctorCommissions,
  clampCommissionPct,
  DEFAULT_DOCTOR_COMMISSION_PCT,
} from '../../src/shared/careTeam.ts';
import type {
  CareLink,
  CountryCode,
  PatientSubscription,
  PlatformConfig,
  SubjectRecord,
} from '../../src/shared/types.ts';

const ID = /^[A-Za-z0-9_-]{1,128}$/;

async function verifyCaller(req: Request): Promise<string> {
  const admin = getAdmin();
  if (!admin) throw Object.assign(new Error(adminUnavailableReason()), { status: 503 });
  const m = /^Bearer (.+)$/.exec(req.header('authorization') || '');
  if (!m) throw Object.assign(new Error('Missing sign-in token'), { status: 401 });
  try {
    const t = await admin.auth.verifyIdToken(m[1]);
    return t.uid;
  } catch {
    throw Object.assign(new Error('Invalid sign-in token'), { status: 401 });
  }
}

/**
 * Idempotently credits base-plan doctor commissions when a new doctor joins a patient's
 * active subscription cycle using a pre-paid doctor slot (e.g. after upgrading 1 -> 2 doctors
 * and then linking the 2nd doctor). Uses Firebase Admin SDK so patients cannot forge payouts.
 */
export function registerCommissionRoutes(app: Express): void {
  app.post('/api/commissions/sync-slot', async (req: Request, res: Response) => {
    try {
      const callerUid = await verifyCaller(req);
      const subjectUid = String(req.body?.subjectUid ?? '').trim();
      if (!ID.test(subjectUid)) {
        return res.status(400).json({ ok: false, error: 'Invalid subjectUid' });
      }
      const admin = getAdmin()!;
      const db = admin.db;

      // Only the patient themselves or an active linked doctor may trigger sync.
      if (callerUid !== subjectUid) {
        const docLinkSnap = await db.doc(`links/${subjectUid}_${callerUid}_doctor`).get();
        const isLinkedActiveDoctor =
          docLinkSnap.exists && (docLinkSnap.data() as CareLink).status === 'active';
        if (!isLinkedActiveDoctor) {
          return res.status(403).json({ ok: false, error: 'Forbidden' });
        }
      }

      const subRef = db.doc(`patientSubscriptions/${subjectUid}`);
      const subSnap = await subRef.get();
      if (!subSnap.exists) {
        return res.json({ ok: true, created: 0, reason: 'no_subscription' });
      }
      const sub = subSnap.data() as PatientSubscription;
      if (sub.status !== 'active' || Date.parse(sub.expiresAt) <= Date.now()) {
        return res.json({ ok: true, created: 0, reason: 'inactive_subscription' });
      }

      const doctorSlots = Math.max(1, Math.min(10, Math.floor(Number(sub.doctorSlots) || 1)));
      const alreadyCommissioned = Array.isArray(sub.commissionedDoctorUids)
        ? sub.commissionedDoctorUids
        : [];
      const remainingPaidSeats = Math.max(0, doctorSlots - alreadyCommissioned.length);
      if (remainingPaidSeats <= 0) {
        return res.json({ ok: true, created: 0, reason: 'no_uncommissioned_slots' });
      }

      const [linksSnap, subjSnap] = await Promise.all([
        db.collection('links').where('subjectUid', '==', subjectUid).limit(50).get(),
        db.doc(`subjects/${subjectUid}`).get(),
      ]);
      const activeDoctors = linksSnap.docs
        .map((d) => ({ ...(d.data() as Omit<CareLink, 'id'>), id: d.id }))
        .filter((l) => l.type === 'doctor' && l.status === 'active');

      // Resolve single-doctor base price (never the combined multi-doctor total).
      let baseAmount = typeof sub.baseAmount === 'number' && sub.baseAmount > 0 ? sub.baseAmount : 0;
      if (baseAmount <= 0 && sub.planId) {
        const planSnap = await db.doc(`subscriptionPlans/${sub.planId}`).get();
        if (planSnap.exists) {
          const planAmt = Number((planSnap.data() as { amount?: number }).amount);
          if (Number.isFinite(planAmt) && planAmt > 0) baseAmount = planAmt;
        }
      }
      if (baseAmount <= 0) {
        baseAmount = Math.max(0, Number(sub.amountPaid) || 0);
      }

      const country = subjSnap.exists
        ? (((subjSnap.data() as SubjectRecord).country || 'EG') as CountryCode)
        : 'EG';
      const cfgSnap = await db.doc(`platformConfig/${country}`).get();
      const commissionRatePct = cfgSnap.exists
        ? clampCommissionPct((cfgSnap.data() as PlatformConfig).doctorCommissionPct)
        : DEFAULT_DOCTOR_COMMISSION_PCT;

      const cycleId =
        sub.cyclePaymentId && ID.test(sub.cyclePaymentId)
          ? sub.cyclePaymentId
          : `cyc_${sub.startedAt.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}`;

      const computed = calculateDoctorCommissions({
        payment: {
          id: cycleId,
          patientUid: subjectUid,
          patientName: sub.patientName,
          planName: sub.planName,
          durationMonths: sub.durationMonths,
          baseAmount,
          surchargeAmount: Math.max(0, Number(sub.amountPaid) - baseAmount),
          amount: sub.amountPaid,
          currency: sub.currency,
        },
        activeDoctorLinks: activeDoctors,
        commissionRatePct,
        excludeDoctorUids: alreadyCommissioned,
        maxDoctors: remainingPaidSeats,
      });

      if (computed.length === 0) {
        return res.json({ ok: true, created: 0, reason: 'nothing_to_create' });
      }

      const batch = db.batch();
      const addedUids: string[] = [];
      let createdCount = 0;

      for (const row of computed) {
        const commId = `com_${cycleId}_${row.doctorUid}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
        const commRef = db.doc(`doctorCommissions/${commId}`);
        const existingComm = await commRef.get();
        if (existingComm.exists) continue;
        batch.set(commRef, {
          id: commId,
          ...row,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        addedUids.push(row.doctorUid);
        createdCount += 1;
      }

      if (createdCount === 0) {
        return res.json({ ok: true, created: 0, reason: 'already_exists' });
      }

      const nextCommissioned = Array.from(new Set([...alreadyCommissioned, ...addedUids])).slice(0, 10);
      batch.update(subRef, {
        commissionedDoctorUids: nextCommissioned,
        baseAmount,
        updatedAt: FieldValue.serverTimestamp(),
      });
      batch.set(db.doc(`auditLog/aud_slot_${Date.now()}_${addedUids[0].slice(0, 8)}`), {
        actorUid: callerUid,
        action: 'doctor_commission_created',
        subjectUid,
        reason: `${createdCount} doctor slot(s) credited from base plan ${baseAmount} ${sub.currency} (${commissionRatePct}%)`,
        at: FieldValue.serverTimestamp(),
      });

      await batch.commit();
      return res.json({ ok: true, created: createdCount });
    } catch (err) {
      const status = (err as { status?: number })?.status || 500;
      const message = err instanceof Error ? err.message : 'Commission sync failed';
      if (status >= 500) console.error('[commissions/sync-slot]', message);
      return res.status(status).json({ ok: false, error: message });
    }
  });
}
