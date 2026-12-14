import React, { useMemo, useState } from 'react';
import { Banknote, CheckCircle2, Clock, Percent, Save, TrendingUp } from 'lucide-react';
import type {
  CountryCode,
  CurrencyCode,
  DoctorCommission,
  DoctorProfile,
  DoctorSettlement,
  DoctorSettlementMethod,
  CareLink,
  Locale,
  PlatformConfig,
} from '../shared/types';
import { COUNTRY_META } from '../shared/safetyConfig';
import {
  clampCommissionPct,
  DEFAULT_DOCTOR_COMMISSION_PCT,
  getDoctorRoleLabel,
  roundMoney,
  SETTLEMENT_METHOD_LABELS,
  summarizeDoctorBalances,
} from '../shared/careTeam';
import {
  settleDoctorHeldCommissions,
  upsertPlatformConfig,
} from '../lib/repository';
import { Button, Card } from './ui';

function fmtDate(val: unknown, locale: Locale): string {
  if (!val) return '—';
  try {
    const ms =
      typeof val === 'string'
        ? Date.parse(val)
        : typeof val === 'object' && val !== null && 'toMillis' in val
        ? (val as { toMillis: () => number }).toMillis()
        : 0;
    if (!ms || Number.isNaN(ms)) return '—';
    return new Date(ms).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

interface DoctorRowSummary {
  doctorUid: string;
  doctorName: string;
  activePatients: number;
  currency: CurrencyCode;
  heldAmount: number;
  heldCount: number;
  settledAmount: number;
  totalEarned: number;
  heldCommissions: DoctorCommission[];
}

export function AdminCommissionsPanel({
  locale,
  adminUid,
  doctors,
  doctorLinks,
  configs,
  commissions,
  settlements,
  onReload,
  onFlash,
}: {
  locale: Locale;
  adminUid: string;
  doctors: DoctorProfile[];
  doctorLinks: CareLink[];
  configs: PlatformConfig[];
  commissions: DoctorCommission[];
  settlements: DoctorSettlement[];
  onReload: () => Promise<void>;
  onFlash: (msg: string) => void;
}) {
  const [rateDrafts, setRateDrafts] = useState<Partial<Record<CountryCode, string>>>({});
  const [savingRateCountry, setSavingRateCountry] = useState<CountryCode | null>(null);

  // Settle modal/inline form state
  const [settleTarget, setSettleTarget] = useState<{
    doctorUid: string;
    doctorName: string;
    currency: CurrencyCode;
    heldAmount: number;
    heldCount: number;
    heldCommissions: DoctorCommission[];
  } | null>(null);
  const [settleMethod, setSettleMethod] = useState<DoctorSettlementMethod>('instapay');
  const [settleRef, setSettleRef] = useState('');
  const [settleNote, setSettleNote] = useState('');
  const [settling, setSettling] = useState(false);

  const globalTotals = useMemo(
    () => summarizeDoctorBalances(commissions, settlements),
    [commissions, settlements]
  );

  const activePatientCountByDoc = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of doctorLinks) {
      if (l.type === 'doctor' && l.status === 'active') {
        map.set(l.memberUid, (map.get(l.memberUid) || 0) + 1);
      }
    }
    return map;
  }, [doctorLinks]);

  const doctorSummaries = useMemo<DoctorRowSummary[]>(() => {
    const nameMap = new Map<string, string>();
    for (const d of doctors) nameMap.set(d.uid, d.displayName);
    for (const c of commissions) {
      if (!nameMap.has(c.doctorUid)) nameMap.set(c.doctorUid, c.doctorName);
    }

    const keyMap = new Map<string, DoctorRowSummary>();
    for (const c of commissions) {
      if (c.status === 'reversed') continue;
      const key = `${c.doctorUid}__${c.currency}`;
      let row = keyMap.get(key);
      if (!row) {
        row = {
          doctorUid: c.doctorUid,
          doctorName: nameMap.get(c.doctorUid) || c.doctorName,
          activePatients: activePatientCountByDoc.get(c.doctorUid) || 0,
          currency: c.currency,
          heldAmount: 0,
          heldCount: 0,
          settledAmount: 0,
          totalEarned: 0,
          heldCommissions: [],
        };
        keyMap.set(key, row);
      }
      const amt = roundMoney(c.commissionAmount);
      row.totalEarned = roundMoney(row.totalEarned + amt);
      if (c.status === 'held') {
        row.heldAmount = roundMoney(row.heldAmount + amt);
        row.heldCount += 1;
        row.heldCommissions.push(c);
      } else if (c.status === 'settled') {
        row.settledAmount = roundMoney(row.settledAmount + amt);
      }
    }

    return Array.from(keyMap.values()).sort(
      (a, b) => b.heldAmount - a.heldAmount || b.totalEarned - a.totalEarned
    );
  }, [commissions, doctors, activePatientCountByDoc]);

  const handleSaveRate = async (cfg: PlatformConfig) => {
    const raw = rateDrafts[cfg.country];
    const nextPct = clampCommissionPct(
      raw !== undefined ? Number(raw) : cfg.doctorCommissionPct ?? DEFAULT_DOCTOR_COMMISSION_PCT
    );
    setSavingRateCountry(cfg.country);
    try {
      await upsertPlatformConfig(
        {
          ...cfg,
          doctorCommissionPct: nextPct,
        },
        adminUid
      );
      setRateDrafts((prev) => ({ ...prev, [cfg.country]: String(nextPct) }));
      onFlash(
        locale === 'ar'
          ? `تم تحديث نسبة عمولة الأطباء في ${COUNTRY_META[cfg.country].nameAr} إلى ${nextPct}%`
          : `Updated ${COUNTRY_META[cfg.country].nameEn} doctor commission rate to ${nextPct}%`
      );
      await onReload();
    } finally {
      setSavingRateCountry(null);
    }
  };

  const handleConfirmSettle = async () => {
    if (!settleTarget) return;
    setSettling(true);
    try {
      const stl = await settleDoctorHeldCommissions({
        doctorUid: settleTarget.doctorUid,
        doctorName: settleTarget.doctorName,
        currency: settleTarget.currency,
        heldCommissions: settleTarget.heldCommissions,
        method: settleMethod,
        referenceCode: settleRef,
        note: settleNote,
        adminUid,
      });
      onFlash(
        locale === 'ar'
          ? `تمت تسوية مبلغ ${stl.amount} ${stl.currency} للدكتور ${stl.doctorName}`
          : `Settled ${stl.amount} ${stl.currency} for Dr. ${stl.doctorName}`
      );
      setSettleTarget(null);
      setSettleRef('');
      setSettleNote('');
      await onReload();
    } finally {
      setSettling(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Global Currency KPI Totals */}
      {globalTotals.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {globalTotals.map((g) => (
            <Card key={g.currency} className="space-y-3">
              <div className="flex items-center justify-between text-sm font-bold">
                <span>
                  {locale === 'ar'
                    ? `إجمالي عمولات الأطباء (${g.currency})`
                    : `All Doctors (${g.currency})`}
                </span>
                <span className="text-xs font-normal text-[var(--mute)] tabular-nums">
                  {g.totalCount} {locale === 'ar' ? 'عملية' : 'entries'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-[10px] bg-[var(--warm-soft)]/50 border border-[var(--warm)]/25">
                  <div className="text-[11px] text-[var(--warm)] font-medium">
                    {locale === 'ar' ? 'معلّق' : 'Held'}
                  </div>
                  <div className="font-bold tabular-nums text-sm mt-0.5">
                    {g.heldAmount.toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5 rounded-[10px] bg-[var(--safe-soft)]/50 border border-[var(--safe)]/25">
                  <div className="text-[11px] text-[var(--safe)] font-medium">
                    {locale === 'ar' ? 'مسوّى' : 'Settled'}
                  </div>
                  <div className="font-bold tabular-nums text-sm mt-0.5">
                    {g.settledAmount.toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5 rounded-[10px] bg-[var(--primary-soft)]/50 border border-[var(--primary)]/20">
                  <div className="text-[11px] text-[var(--primary)] font-medium">
                    {locale === 'ar' ? 'الإجمالي' : 'Total'}
                  </div>
                  <div className="font-bold tabular-nums text-sm mt-0.5">
                    {g.totalEarned.toLocaleString()}
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Commission Rate per Country */}
      <Card className="space-y-4">
        <div className="space-y-1">
          <h3 className="font-semibold flex items-center gap-2">
            <Percent className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
            <span>
              {locale === 'ar'
                ? 'نسبة عمولة الطبيب حسب الدولة'
                : 'Doctor Commission Rate by Country'}
            </span>
          </h3>
          <p className="text-xs text-[var(--mute)]">
            {locale === 'ar'
              ? 'تُحسب عمولة كل طبيب بشكل مستقل من سعر الباقة الأساسية للطبيب الواحد فقط (وليس من إجمالي الباقة المشتركة أو فرق الترقية). إضافة طبيب إضافي تزيد اشتراك المريض +50% من الباقة الأساسية لكل طبيب فوق الأول.'
              : 'Each doctor’s commission is calculated independently from the single-doctor base plan price (never from the combined multi-doctor total or upgrade surcharge). Each extra doctor adds +50% of the base plan to the patient’s subscription.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {configs.map((cfg) => {
            const currentVal =
              rateDrafts[cfg.country] !== undefined
                ? rateDrafts[cfg.country]!
                : String(cfg.doctorCommissionPct ?? DEFAULT_DOCTOR_COMMISSION_PCT);
            const numericRate = Number(currentVal);
            return (
              <div
                key={cfg.country}
                className="p-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] space-y-2.5"
              >
                <div className="font-semibold text-sm">
                  {locale === 'ar'
                    ? COUNTRY_META[cfg.country].nameAr
                    : COUNTRY_META[cfg.country].nameEn}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={90}
                    step={0.5}
                    value={currentVal}
                    onChange={(e) =>
                      setRateDrafts((prev) => ({ ...prev, [cfg.country]: e.target.value }))
                    }
                    className="w-24 min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] font-code text-sm"
                  />
                  <span className="text-sm font-medium text-[var(--mute)]">%</span>
                  <Button
                    variant="primary"
                    disabled={savingRateCountry === cfg.country}
                    onClick={() => handleSaveRate(cfg)}
                    className="min-h-[38px] px-3 text-xs ms-auto"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{locale === 'ar' ? 'حفظ' : 'Save'}</span>
                  </Button>
                </div>
                {Number.isFinite(numericRate) && numericRate > 50 && (
                  <p className="text-[11px] text-[var(--warm)] leading-snug">
                    {locale === 'ar'
                      ? 'تنبيه: نسبة فوق 50% تتجاوز الزيادة الإضافية للطبيب الثاني (+50%).'
                      : 'Warning: above 50% exceeds the +50% surcharge paid for each extra doctor.'}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Active Settlement Form */}
      {settleTarget && (
        <Card className="border-[var(--primary)]/50 bg-[var(--primary-soft)]/15 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-bold text-base">
                {locale === 'ar'
                  ? `تسوية رصيد د. ${settleTarget.doctorName}`
                  : `Settle Held Balance — Dr. ${settleTarget.doctorName}`}
              </h3>
              <p className="text-sm text-[var(--ink-2)] mt-0.5 tabular-nums">
                {locale === 'ar'
                  ? `المبلغ المستحق: ${settleTarget.heldAmount.toLocaleString()} ${settleTarget.currency} (${settleTarget.heldCount} عملية معلّقة)`
                  : `Amount to settle: ${settleTarget.heldAmount.toLocaleString()} ${settleTarget.currency} (${settleTarget.heldCount} held entries)`}
              </p>
            </div>
            <Button variant="ghost" onClick={() => setSettleTarget(null)}>
              {locale === 'ar' ? 'إلغاء' : 'Cancel'}
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[var(--mute)] mb-1">
                {locale === 'ar' ? 'وسيلة التحويل' : 'Payout Method'}
              </label>
              <select
                value={settleMethod}
                onChange={(e) => setSettleMethod(e.target.value as DoctorSettlementMethod)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-sm"
              >
                <option value="instapay">InstaPay</option>
                <option value="bank_transfer">
                  {locale === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}
                </option>
                <option value="cash">{locale === 'ar' ? 'نقدي' : 'Cash'}</option>
                <option value="other">{locale === 'ar' ? 'أخرى' : 'Other'}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[var(--mute)] mb-1">
                {locale === 'ar' ? 'رقم المرجع (اختياري)' : 'Reference Code (optional)'}
              </label>
              <input
                type="text"
                value={settleRef}
                onChange={(e) => setSettleRef(e.target.value)}
                placeholder="TRF-2026-01"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] font-code text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--mute)] mb-1">
                {locale === 'ar' ? 'ملاحظة (اختياري)' : 'Note (optional)'}
              </label>
              <input
                type="text"
                value={settleNote}
                onChange={(e) => setSettleNote(e.target.value)}
                placeholder={locale === 'ar' ? 'تسوية ديسمبر…' : 'December payout…'}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-sm"
              />
            </div>
          </div>

          <Button
            variant="primary"
            disabled={settling}
            onClick={handleConfirmSettle}
            className="w-full sm:w-auto"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {settling
                ? locale === 'ar'
                  ? 'جاري التسوية…'
                  : 'Settling…'
                : locale === 'ar'
                ? `تأكيد تسوية ${settleTarget.heldAmount.toLocaleString()} ${settleTarget.currency}`
                : `Confirm Settlement (${settleTarget.heldAmount.toLocaleString()} ${settleTarget.currency})`}
            </span>
          </Button>
        </Card>
      )}

      {/* Per-Doctor Balances & Settle Actions */}
      <Card className="space-y-4">
        <h3 className="font-semibold flex items-center gap-2">
          <TrendingUp className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
          <span>
            {locale === 'ar'
              ? `أرباح الأطباء والأرصدة المعلّقة (${doctorSummaries.length})`
              : `Doctor Earnings & Held Balances (${doctorSummaries.length})`}
          </span>
        </h3>

        {doctorSummaries.length === 0 ? (
          <p className="text-sm text-[var(--mute)]">
            {locale === 'ar'
              ? 'لا توجد عمولات مسجلة بعد. عند تأكيد سداد أي اشتراك لمريض مرتبط بطبيب ستظهر عمولته هنا.'
              : 'No commissions recorded yet. Confirming a paid subscription for a linked patient creates commission entries here.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--line)] text-xs text-[var(--mute)]">
                  <th className="py-2.5 pe-3 text-start font-medium">{locale === 'ar' ? 'الطبيب' : 'Doctor'}</th>
                  <th className="py-2.5 pe-3 text-start font-medium">{locale === 'ar' ? 'المرضى النشطون' : 'Active Patients'}</th>
                  <th className="py-2.5 pe-3 text-start font-medium">{locale === 'ar' ? 'المعلّق' : 'Held'}</th>
                  <th className="py-2.5 pe-3 text-start font-medium">{locale === 'ar' ? 'تمت تسويته' : 'Settled'}</th>
                  <th className="py-2.5 pe-3 text-start font-medium">{locale === 'ar' ? 'الإجمالي' : 'Total Earned'}</th>
                  <th className="py-2.5 text-end font-medium">{locale === 'ar' ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {doctorSummaries.map((row) => (
                  <tr key={`${row.doctorUid}_${row.currency}`} className="hover:bg-[var(--bg)]/50">
                    <td className="py-3 pe-3 font-semibold whitespace-nowrap">
                      د. {row.doctorName}
                    </td>
                    <td className="py-3 pe-3 tabular-nums text-[var(--ink-2)]">
                      {row.activePatients}
                    </td>
                    <td className="py-3 pe-3 font-bold tabular-nums text-[var(--warm)] whitespace-nowrap">
                      {row.heldAmount.toLocaleString()} {row.currency}
                    </td>
                    <td className="py-3 pe-3 tabular-nums text-[var(--safe)] whitespace-nowrap">
                      {row.settledAmount.toLocaleString()} {row.currency}
                    </td>
                    <td className="py-3 pe-3 font-semibold tabular-nums whitespace-nowrap">
                      {row.totalEarned.toLocaleString()} {row.currency}
                    </td>
                    <td className="py-3 text-end whitespace-nowrap">
                      {row.heldAmount > 0 ? (
                        <Button
                          variant="primary"
                          className="min-h-[36px] px-3 text-xs"
                          onClick={() =>
                            setSettleTarget({
                              doctorUid: row.doctorUid,
                              doctorName: row.doctorName,
                              currency: row.currency,
                              heldAmount: row.heldAmount,
                              heldCount: row.heldCount,
                              heldCommissions: row.heldCommissions,
                            })
                          }
                        >
                          <Banknote className="w-3.5 h-3.5" />
                          <span>{locale === 'ar' ? 'تسوية المعلّق' : 'Settle Held'}</span>
                        </Button>
                      ) : (
                        <span className="text-xs text-[var(--mute)]">
                          {locale === 'ar' ? 'لا يوجد معلّق' : 'All settled'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Previous Settlements Log */}
      <Card className="space-y-4">
        <h3 className="font-semibold flex items-center gap-2">
          <Banknote className="w-5 h-5 text-[var(--safe)]" strokeWidth={1.75} />
          <span>
            {locale === 'ar'
              ? `سجل التسويات المنفّذة (${settlements.length})`
              : `Settlement Payout Log (${settlements.length})`}
          </span>
        </h3>
        {settlements.length === 0 ? (
          <p className="text-sm text-[var(--mute)]">
            {locale === 'ar' ? 'لا توجد تسويات منفّذة بعد.' : 'No settlements executed yet.'}
          </p>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {settlements.map((s) => (
              <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-semibold">
                    د. {s.doctorName}{' '}
                    <span className="text-[var(--safe)] font-bold tabular-nums ms-2">
                      {s.amount.toLocaleString()} {s.currency}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--mute)]">
                    {locale === 'ar'
                      ? SETTLEMENT_METHOD_LABELS[s.method]?.ar || s.method
                      : SETTLEMENT_METHOD_LABELS[s.method]?.en || s.method}
                    {' · '}
                    {s.commissionCount} {locale === 'ar' ? 'عمولة' : 'entries'}
                    {s.referenceCode ? ` · ref: ${s.referenceCode}` : ''}
                    {s.note ? ` · ${s.note}` : ''}
                  </div>
                </div>
                <span className="text-xs text-[var(--mute)] tabular-nums">
                  {fmtDate(s.settledAt || s.createdAt, locale)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Commission Ledger */}
      <Card className="space-y-4">
        <h3 className="font-semibold flex items-center gap-2">
          <Clock className="w-5 h-5 text-[var(--warm)]" strokeWidth={1.75} />
          <span>
            {locale === 'ar'
              ? `سجل حركات العمولات (${commissions.length})`
              : `Commission Ledger (${commissions.length})`}
          </span>
        </h3>
        {commissions.length === 0 ? (
          <p className="text-sm text-[var(--mute)]">
            {locale === 'ar' ? 'لا توجد حركات عمولة.' : 'No commission entries yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-[var(--mute)]">
                  <th className="py-2 pe-3 text-start font-medium">{locale === 'ar' ? 'التاريخ' : 'Date'}</th>
                  <th className="py-2 pe-3 text-start font-medium">{locale === 'ar' ? 'الطبيب' : 'Doctor'}</th>
                  <th className="py-2 pe-3 text-start font-medium">{locale === 'ar' ? 'الدور' : 'Role'}</th>
                  <th className="py-2 pe-3 text-start font-medium">{locale === 'ar' ? 'المريض' : 'Patient'}</th>
                  <th className="py-2 pe-3 text-start font-medium">{locale === 'ar' ? 'الباقة الأساسية' : 'Base Plan'}</th>
                  <th className="py-2 pe-3 text-start font-medium">{locale === 'ar' ? 'العمولة' : 'Commission'}</th>
                  <th className="py-2 text-start font-medium">{locale === 'ar' ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {commissions.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pe-3 text-[var(--mute)] tabular-nums whitespace-nowrap">
                      {fmtDate(c.createdAt, locale)}
                    </td>
                    <td className="py-2.5 pe-3 font-medium whitespace-nowrap">د. {c.doctorName}</td>
                    <td className="py-2.5 pe-3 text-[var(--ink-2)] whitespace-nowrap">
                      {getDoctorRoleLabel(c.doctorRole, locale)}
                    </td>
                    <td className="py-2.5 pe-3 whitespace-nowrap">{c.patientName}</td>
                    <td className="py-2.5 pe-3 tabular-nums whitespace-nowrap">
                      {(c.allocatedAmount || c.baseAmount).toLocaleString()} {c.currency}
                    </td>
                    <td className="py-2.5 pe-3 font-bold tabular-nums whitespace-nowrap">
                      {c.commissionAmount.toLocaleString()} {c.currency} ({c.commissionRatePct}%)
                    </td>
                    <td className="py-2.5 whitespace-nowrap">
                      {c.status === 'settled' ? (
                        <span className="text-[var(--safe)] font-medium">
                          {locale === 'ar' ? 'مسوّاة' : 'Settled'}
                        </span>
                      ) : c.status === 'reversed' ? (
                        <span className="text-[var(--danger)] font-medium">
                          {locale === 'ar' ? 'ملغاة' : 'Reversed'}
                        </span>
                      ) : (
                        <span className="text-[var(--warm)] font-medium">
                          {locale === 'ar' ? 'معلّقة' : 'Held'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
