import React, { useMemo } from 'react';
import { Banknote, CheckCircle2, Clock, TrendingUp, Users } from 'lucide-react';
import type {
  DoctorCommission,
  DoctorSettlement,
  Locale,
} from '../shared/types';
import {
  getDoctorRoleLabel,
  SETTLEMENT_METHOD_LABELS,
  summarizeDoctorBalances,
} from '../shared/careTeam';
import { Card } from './ui';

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

export function DoctorEarningsPanel({
  locale,
  commissions,
  settlements,
  loading,
}: {
  locale: Locale;
  commissions: DoctorCommission[];
  settlements: DoctorSettlement[];
  loading: boolean;
}) {
  const balances = useMemo(
    () => summarizeDoctorBalances(commissions, settlements),
    [commissions, settlements]
  );

  if (loading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--mute)]">
        {locale === 'ar' ? 'جاري تحميل الأرباح والعمولات…' : 'Loading earnings & settlements…'}
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Currency Balance Cards */}
      {balances.length === 0 ? (
        <Card className="py-10 text-center space-y-2">
          <Banknote className="w-8 h-8 text-[var(--mute)] mx-auto opacity-60" strokeWidth={1.75} />
          <div className="font-semibold text-[var(--ink)]">
            {locale === 'ar' ? 'لا توجد عمولات مسجلة بعد' : 'No commissions recorded yet'}
          </div>
          <p className="text-sm text-[var(--mute)] max-w-md mx-auto">
            {locale === 'ar'
              ? 'تُضاف عمولتك تلقائيًا هنا فور تأكيد الإدارة لسداد اشتراك أي مريض مرتبط بحسابك.'
              : 'Your commission entries appear here automatically as soon as an admin confirms a linked patient subscription payment.'}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {balances.map((b) => (
            <Card key={b.currency} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[var(--ink)]">
                  {locale === 'ar' ? `ملخص الأرباح (${b.currency})` : `Earnings (${b.currency})`}
                </span>
                <span className="text-xs font-code text-[var(--mute)]">
                  {b.totalCount} {locale === 'ar' ? 'عملية' : 'entries'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-[10px] bg-[var(--warm-soft)]/50 border border-[var(--warm)]/25">
                  <div className="text-[11px] text-[var(--warm)] font-medium flex items-center justify-center gap-1">
                    <Clock className="w-3 h-3" strokeWidth={1.75} />
                    <span>{locale === 'ar' ? 'معلّق' : 'Held'}</span>
                  </div>
                  <div className="font-bold tabular-nums text-sm mt-1">
                    {b.heldAmount.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-[var(--mute)] tabular-nums">{b.currency}</div>
                </div>

                <div className="p-2.5 rounded-[10px] bg-[var(--safe-soft)]/50 border border-[var(--safe)]/25">
                  <div className="text-[11px] text-[var(--safe)] font-medium flex items-center justify-center gap-1">
                    <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                    <span>{locale === 'ar' ? 'مسوّى' : 'Settled'}</span>
                  </div>
                  <div className="font-bold tabular-nums text-sm mt-1">
                    {b.settledAmount.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-[var(--mute)] tabular-nums">{b.currency}</div>
                </div>

                <div className="p-2.5 rounded-[10px] bg-[var(--primary-soft)]/50 border border-[var(--primary)]/20">
                  <div className="text-[11px] text-[var(--primary)] font-medium flex items-center justify-center gap-1">
                    <TrendingUp className="w-3 h-3" strokeWidth={1.75} />
                    <span>{locale === 'ar' ? 'الإجمالي' : 'Total'}</span>
                  </div>
                  <div className="font-bold tabular-nums text-sm mt-1">
                    {b.totalEarned.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-[var(--mute)] tabular-nums">{b.currency}</div>
                </div>
              </div>

              {b.lastSettledAt && (
                <div className="text-xs text-[var(--mute)]">
                  {locale === 'ar' ? 'آخر تسوية:' : 'Last settled:'}{' '}
                  <span className="tabular-nums">{fmtDate(b.lastSettledAt, locale)}</span>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Commission History */}
      <Card className="space-y-4">
        <h2 className="text-base font-bold flex items-center gap-2">
          <Users className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
          <span>
            {locale === 'ar'
              ? `سجل العمولات من المرضى (${commissions.length})`
              : `Client Commission History (${commissions.length})`}
          </span>
        </h2>

        {commissions.length === 0 ? (
          <p className="text-sm text-[var(--mute)]">
            {locale === 'ar' ? 'لا توجد حركات عمولة حتى الآن.' : 'No commission records yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--line)] text-xs text-[var(--mute)] text-start">
                  <th className="py-2.5 pe-3 font-medium text-start">{locale === 'ar' ? 'التاريخ' : 'Date'}</th>
                  <th className="py-2.5 pe-3 font-medium text-start">{locale === 'ar' ? 'المريض' : 'Patient'}</th>
                  <th className="py-2.5 pe-3 font-medium text-start">{locale === 'ar' ? 'الدور' : 'Role'}</th>
                  <th className="py-2.5 pe-3 font-medium text-start">{locale === 'ar' ? 'الباقة' : 'Plan'}</th>
                  <th className="py-2.5 pe-3 font-medium text-start">{locale === 'ar' ? 'الباقة الأساسية' : 'Base Plan'}</th>
                  <th className="py-2.5 pe-3 font-medium text-start">{locale === 'ar' ? 'النسبة' : 'Rate'}</th>
                  <th className="py-2.5 pe-3 font-medium text-start">{locale === 'ar' ? 'العمولة' : 'Commission'}</th>
                  <th className="py-2.5 font-medium text-start">{locale === 'ar' ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {commissions.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--bg)]/50">
                    <td className="py-3 pe-3 text-xs text-[var(--mute)] tabular-nums whitespace-nowrap">
                      {fmtDate(c.createdAt, locale)}
                    </td>
                    <td className="py-3 pe-3 font-medium whitespace-nowrap">{c.patientName}</td>
                    <td className="py-3 pe-3 text-xs text-[var(--ink-2)] whitespace-nowrap">
                      {getDoctorRoleLabel(c.doctorRole, locale)}
                    </td>
                    <td className="py-3 pe-3 text-xs text-[var(--mute)]">
                      {c.planName}
                    </td>
                    <td className="py-3 pe-3 text-xs tabular-nums whitespace-nowrap">
                      {c.allocatedAmount.toLocaleString()} {c.currency}
                    </td>
                    <td className="py-3 pe-3 text-xs tabular-nums whitespace-nowrap">
                      {c.commissionRatePct}%
                    </td>
                    <td className="py-3 pe-3 font-bold tabular-nums whitespace-nowrap">
                      {c.commissionAmount.toLocaleString()} {c.currency}
                    </td>
                    <td className="py-3 whitespace-nowrap">
                      {c.status === 'settled' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--safe)]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {locale === 'ar' ? 'تمت التسوية' : 'Settled'}
                        </span>
                      ) : c.status === 'reversed' ? (
                        <span className="text-xs font-medium text-[var(--danger)]">
                          {locale === 'ar' ? 'ملغاة' : 'Reversed'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--warm)]">
                          <Clock className="w-3.5 h-3.5" />
                          {locale === 'ar' ? 'معلّق' : 'Held'}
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

      {/* Previous Settlements */}
      <Card className="space-y-4">
        <h2 className="text-base font-bold flex items-center gap-2">
          <Banknote className="w-5 h-5 text-[var(--safe)]" strokeWidth={1.75} />
          <span>
            {locale === 'ar'
              ? `سجل التسويات السابقة (${settlements.length})`
              : `Previous Settlements (${settlements.length})`}
          </span>
        </h2>

        {settlements.length === 0 ? (
          <p className="text-sm text-[var(--mute)]">
            {locale === 'ar'
              ? 'لا توجد تسويات مالية سابقة حتى الآن.'
              : 'No payout settlements have been recorded yet.'}
          </p>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {settlements.map((s) => (
              <div
                key={s.id}
                className="py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="font-bold tabular-nums text-[var(--safe)]">
                    {s.amount.toLocaleString()} {s.currency}
                  </div>
                  <div className="text-xs text-[var(--mute)]">
                    {locale === 'ar'
                      ? SETTLEMENT_METHOD_LABELS[s.method]?.ar || s.method
                      : SETTLEMENT_METHOD_LABELS[s.method]?.en || s.method}
                    {' · '}
                    {s.commissionCount}{' '}
                    {locale === 'ar' ? 'عمولة' : 'entries'}
                    {s.referenceCode ? ` · ref: ${s.referenceCode}` : ''}
                  </div>
                  {s.note && (
                    <div className="text-xs text-[var(--ink-2)]">{s.note}</div>
                  )}
                </div>
                <div className="text-xs text-[var(--mute)] tabular-nums">
                  {fmtDate(s.settledAt || s.createdAt, locale)}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
