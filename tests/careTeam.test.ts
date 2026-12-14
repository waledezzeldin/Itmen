import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDoctorCommissions,
  calculateMultiDoctorPricing,
  canLinkPrescribe,
  isPrescribingRole,
  resolveDoctorRole,
  summarizeDoctorBalances,
} from '../src/shared/careTeam.ts';
import type { CareLink, DoctorCommission, DoctorSettlement } from '../src/shared/types.ts';

function makeDoctorLink(
  memberUid: string,
  memberName: string,
  doctorRole?: CareLink['doctorRole'],
  canPrescribe?: boolean,
  status: CareLink['status'] = 'active'
): CareLink {
  return {
    id: `pat1_${memberUid}_doctor`,
    subjectUid: 'pat1',
    memberUid,
    subjectName: 'Patient',
    memberName,
    type: 'doctor',
    relation: doctorRole ?? 'doctor',
    ...(doctorRole !== undefined ? { doctorRole } : {}),
    ...(canPrescribe !== undefined ? { canPrescribe } : {}),
    permissions: { receiveAlerts: true, submitReports: false, viewReportContentBySubject: false },
    status,
    consentVersion: 2,
  };
}

describe('doctor roles & prescribing permissions', () => {
  it('only psychiatrist role can prescribe', () => {
    assert.equal(isPrescribingRole('psychiatrist'), true);
    assert.equal(isPrescribingRole('psychologist'), false);
    assert.equal(isPrescribingRole('cbt_therapist'), false);
    assert.equal(isPrescribingRole('therapist'), false);
  });

  it('enforces single prescribingDoctorUid on subject record', () => {
    const psych = makeDoctorLink('docA', 'Dr A', 'psychiatrist', true);
    const cbt = makeDoctorLink('docB', 'Dr B', 'cbt_therapist', false);
    const legacy = makeDoctorLink('docC', 'Dr C');

    assert.equal(canLinkPrescribe(psych, { prescribingDoctorUid: 'docA' }), true);
    assert.equal(canLinkPrescribe(cbt, { prescribingDoctorUid: 'docA' }), false);
    assert.equal(canLinkPrescribe(psych, { prescribingDoctorUid: 'docZ' }), false);
    // Legacy single doctor without role fields still works when no prescribingDoctorUid conflicts
    assert.equal(canLinkPrescribe(legacy, {}), true);
    assert.equal(canLinkPrescribe(legacy, { prescribingDoctorUid: 'docA' }), false);
    assert.equal(resolveDoctorRole(legacy), 'psychiatrist');
    assert.equal(resolveDoctorRole(cbt), 'cbt_therapist');
  });

  it('blocks inactive links from prescribing', () => {
    const pendingPsych = makeDoctorLink('docA', 'Dr A', 'psychiatrist', true, 'pending');
    assert.equal(canLinkPrescribe(pendingPsych, {}), false);
  });
});

describe('multi-doctor subscription surcharge (+50% per extra doctor)', () => {
  it('charges base price for 0 or 1 doctor', () => {
    assert.deepEqual(calculateMultiDoctorPricing(250, 0), {
      baseAmount: 250,
      doctorCount: 1,
      extraDoctors: 0,
      surchargePct: 0,
      surchargeAmount: 0,
      totalAmount: 250,
    });
    assert.deepEqual(calculateMultiDoctorPricing(250, 1), {
      baseAmount: 250,
      doctorCount: 1,
      extraDoctors: 0,
      surchargePct: 0,
      surchargeAmount: 0,
      totalAmount: 250,
    });
  });

  it('adds +50% for each additional doctor beyond the first', () => {
    assert.deepEqual(calculateMultiDoctorPricing(250, 2), {
      baseAmount: 250,
      doctorCount: 2,
      extraDoctors: 1,
      surchargePct: 50,
      surchargeAmount: 125,
      totalAmount: 375,
    });
    assert.deepEqual(calculateMultiDoctorPricing(250, 3), {
      baseAmount: 250,
      doctorCount: 3,
      extraDoctors: 2,
      surchargePct: 100,
      surchargeAmount: 250,
      totalAmount: 500,
    });
    assert.equal(calculateMultiDoctorPricing(255, 2).totalAmount, 383);
  });
});

describe('doctor commissions & settlements', () => {
  it('computes single doctor commission accurately', () => {
    const rows = calculateDoctorCommissions({
      payment: {
        id: 'pay_1',
        patientUid: 'pat1',
        patientName: 'Omar',
        planName: '1 Month',
        durationMonths: 1,
        baseAmount: 250,
        surchargeAmount: 0,
        amount: 250,
        currency: 'EGP',
      },
      activeDoctorLinks: [makeDoctorLink('docA', 'Dr A', 'psychiatrist', true)],
      commissionRatePct: 20,
    });

    assert.equal(rows.length, 1);
    assert.equal(rows[0].commissionAmount, 50);
    assert.equal(rows[0].allocatedAmount, 250);
    assert.equal(rows[0].status, 'held');
  });

  it('splits multi-doctor commission deterministically with psychiatrist receiving rounding cent', () => {
    const rows = calculateDoctorCommissions({
      payment: {
        id: 'pay_2',
        patientUid: 'pat1',
        patientName: 'Sara',
        planName: '1 Month',
        durationMonths: 1,
        baseAmount: 250,
        surchargeAmount: 250,
        amount: 500,
        currency: 'EGP',
      },
      activeDoctorLinks: [
        makeDoctorLink('docB', 'Dr B', 'cbt_therapist', false),
        makeDoctorLink('docA', 'Dr A', 'psychiatrist', true),
        makeDoctorLink('docC', 'Dr C', 'psychologist', false),
      ],
      commissionRatePct: 20,
    });

    assert.equal(rows.length, 3);
    assert.equal(rows[0].doctorUid, 'docA');
    assert.equal(rows[0].doctorRole, 'psychiatrist');
    assert.equal(rows[0].commissionAmount, 33.34);
    assert.equal(rows[1].commissionAmount, 33.33);
    assert.equal(rows[2].commissionAmount, 33.33);
    const total = rows.reduce((s, r) => s + Math.round(r.commissionAmount * 100), 0);
    assert.equal(total, 10000);
  });

  it('ignores non-active links and zero payments', () => {
    assert.equal(
      calculateDoctorCommissions({
        payment: {
          id: 'pay_0',
          patientUid: 'pat1',
          patientName: 'Omar',
          planName: 'Free',
          durationMonths: 1,
          amount: 0,
          currency: 'EGP',
        },
        activeDoctorLinks: [makeDoctorLink('docA', 'Dr A', 'psychiatrist', true)],
        commissionRatePct: 20,
      }).length,
      0
    );
    assert.equal(
      calculateDoctorCommissions({
        payment: {
          id: 'pay_p',
          patientUid: 'pat1',
          patientName: 'Omar',
          planName: '1mo',
          durationMonths: 1,
          amount: 250,
          currency: 'EGP',
        },
        activeDoctorLinks: [makeDoctorLink('docA', 'Dr A', 'psychiatrist', true, 'pending')],
        commissionRatePct: 20,
      }).length,
      0
    );
  });

  it('aggregates held, settled, and total balances per currency', () => {
    const commissions: DoctorCommission[] = [
      {
        id: 'c1',
        doctorUid: 'docA',
        doctorName: 'Dr A',
        doctorRole: 'psychiatrist',
        patientUid: 'p1',
        patientName: 'P1',
        paymentId: 'pay1',
        planName: '1mo',
        durationMonths: 1,
        baseAmount: 250,
        surchargeAmount: 0,
        paymentAmount: 250,
        allocatedAmount: 250,
        commissionRatePct: 20,
        commissionAmount: 50,
        currency: 'EGP',
        status: 'settled',
        settlementId: 'set1',
      },
      {
        id: 'c2',
        doctorUid: 'docA',
        doctorName: 'Dr A',
        doctorRole: 'psychiatrist',
        patientUid: 'p2',
        patientName: 'P2',
        paymentId: 'pay2',
        planName: '1mo',
        durationMonths: 1,
        baseAmount: 250,
        surchargeAmount: 125,
        paymentAmount: 375,
        allocatedAmount: 187.5,
        commissionRatePct: 20,
        commissionAmount: 37.5,
        currency: 'EGP',
        status: 'held',
      },
      {
        id: 'c3',
        doctorUid: 'docA',
        doctorName: 'Dr A',
        doctorRole: 'psychiatrist',
        patientUid: 'p3',
        patientName: 'P3',
        paymentId: 'pay3',
        planName: '1mo',
        durationMonths: 1,
        baseAmount: 100,
        surchargeAmount: 0,
        paymentAmount: 100,
        allocatedAmount: 100,
        commissionRatePct: 20,
        commissionAmount: 20,
        currency: 'SAR',
        status: 'held',
      },
    ];
    const settlements: DoctorSettlement[] = [
      {
        id: 'set1',
        doctorUid: 'docA',
        doctorName: 'Dr A',
        amount: 50,
        currency: 'EGP',
        commissionCount: 1,
        commissionIds: ['c1'],
        method: 'instapay',
        settledBy: 'admin1',
        settledAt: '2026-12-01T10:00:00.000Z',
      },
    ];

    const summary = summarizeDoctorBalances(commissions, settlements);
    assert.equal(summary.length, 2);
    assert.deepEqual(summary[0], {
      currency: 'EGP',
      heldAmount: 37.5,
      heldCount: 1,
      settledAmount: 50,
      settledCount: 1,
      totalEarned: 87.5,
      totalCount: 2,
      lastSettledAt: '2026-12-01T10:00:00.000Z',
    });
    assert.equal(summary[1].currency, 'SAR');
    assert.equal(summary[1].heldAmount, 20);
  });
});
