import React, { useMemo } from 'react';
import {
  Area,
  Bar,
  BarChart,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DailyCheckin, DailyMedicationLog, Locale } from '../shared/types';
import { byForm } from '../shared/i18n';
import { Card } from './ui';

/**
 * Patient trend charts (S11, CHK-07). Encouraging views only: no risk levels,
 * no indicator or questionnaire scores are shown to the patient.
 */

function value(c: DailyCheckin, id: string): number | undefined {
  const v = c.answers?.find((a) => a.questionId === id)?.value;
  return typeof v === 'number' ? v : undefined;
}

function avg(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** Oldest → newest, limited to the last `days` check-ins (missed ones dropped). */
function series(checkins: DailyCheckin[], days: number) {
  return checkins.filter((c) => !c.missed).slice(0, days).reverse();
}

export function MoodTrendChart({ checkins, days, locale }: { checkins: DailyCheckin[]; days: number; locale: Locale }) {
  const data = useMemo(() => {
    const s = series(checkins, days + 6);
    return s
      .map((c, i) => {
        const window = s.slice(Math.max(0, i - 6), i + 1).map((x) => x.scores.mood).filter((m): m is number => typeof m === 'number');
        const a = avg(window);
        return { date: c.date.slice(5), mood: c.scores.mood ?? null, avg7: a === null ? null : +a.toFixed(1) };
      })
      .slice(-days);
  }, [checkins, days]);

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-semibold text-[var(--primary)]">{locale === 'ar' ? 'المزاج' : 'Mood'}</h3>
        <span className="text-xs text-[var(--mute)]">
          {locale === 'ar' ? 'الخط الغامق = متوسط ٧ أيام' : 'Dark line = 7-day average'}
        </span>
      </div>
      <div className="h-52" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data}>
            <defs>
              <linearGradient id="moodDaily" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.25} />
                <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <XAxis dataKey="date" tick={{ fontSize: 12, fill: 'var(--mute)' }} minTickGap={16} />
            <YAxis domain={[0, 10]} tick={{ fontSize: 12, fill: 'var(--mute)' }} width={28} />
            <Tooltip />
            <Area type="monotone" dataKey="mood" stroke="var(--primary)" strokeOpacity={0.45} fill="url(#moodDaily)" strokeWidth={1.5} connectNulls />
            <Line type="monotone" dataKey="avg7" stroke="var(--primary)" strokeWidth={3} dot={false} connectNulls />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export function SleepBarsChart({
  checkins,
  days,
  locale,
  targetHours = 7,
}: {
  checkins: DailyCheckin[];
  days: number;
  locale: Locale;
  targetHours?: number;
}) {
  const data = useMemo(
    () => series(checkins, days).map((c) => ({ date: c.date.slice(5), sleep: c.scores.sleepHours ?? null })),
    [checkins, days]
  );
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-semibold text-[var(--warm)]">{locale === 'ar' ? 'النوم (ساعات)' : 'Sleep (hours)'}</h3>
        <span className="text-xs text-[var(--mute)]">
          {locale === 'ar' ? `الخط المتقطع = هدف ${targetHours} ساعات` : `Dashed line = ${targetHours} h target`}
        </span>
      </div>
      <div className="h-52" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}>
            <XAxis dataKey="date" tick={{ fontSize: 12, fill: 'var(--mute)' }} minTickGap={16} />
            <YAxis domain={[0, 14]} tick={{ fontSize: 12, fill: 'var(--mute)' }} width={28} />
            <Tooltip />
            <ReferenceLine y={targetHours} stroke="var(--warm)" strokeDasharray="4 4" />
            <Bar dataKey="sleep" fill="var(--warm)" fillOpacity={0.75} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

function dateIdDaysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Habits calendar: checked in, active day (walked 20+ min), medicine taken. */
export function HabitsCalendar({
  checkins,
  medicationLogs,
  days,
  locale,
}: {
  checkins: DailyCheckin[];
  medicationLogs: DailyMedicationLog[];
  days: number;
  locale: Locale;
}) {
  const n = Math.min(days, 30);
  const byDate = new Map(checkins.filter((c) => !c.missed).map((c) => [c.date, c]));
  const medByDate = new Map(medicationLogs.map((l) => [l.date, l]));
  const hasMeds = medicationLogs.length > 0;
  const cells = Array.from({ length: n }, (_, i) => {
    const id = dateIdDaysAgo(n - 1 - i);
    const c = byDate.get(id);
    const log = medByDate.get(id);
    const due = log ? log.takenCount + log.missedCount : 0;
    return {
      id,
      checked: !!c,
      active: c ? (value(c, 'life_activity') ?? -1) >= 3 : false,
      meds: due > 0 ? log!.missedCount === 0 : null,
    };
  });
  const rows: { key: string; label: string; on: (x: (typeof cells)[number]) => boolean | null; color: string }[] = [
    { key: 'checked', label: locale === 'ar' ? 'سجّلت' : 'Checked in', on: (x) => x.checked, color: 'var(--primary)' },
    { key: 'active', label: locale === 'ar' ? 'يوم نشيط' : 'Active day', on: (x) => x.active, color: 'var(--sage)' },
    ...(hasMeds ? [{ key: 'meds', label: locale === 'ar' ? 'الدوا' : 'Medicine', on: (x: (typeof cells)[number]) => x.meds, color: 'var(--warm)' }] : []),
  ];
  return (
    <Card className="space-y-3">
      <h3 className="font-semibold">{locale === 'ar' ? 'عاداتك' : 'Your habits'}</h3>
      <div className="space-y-2" dir="ltr">
        {rows.map((r) => (
          <div key={r.key} className="flex items-center gap-2">
            <span className="w-20 shrink-0 text-xs text-[var(--ink-2)] text-end" dir="auto">{r.label}</span>
            <div className="flex-1 grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
              {cells.map((c) => {
                const on = r.on(c);
                return (
                  <span
                    key={c.id}
                    title={c.id}
                    className="h-5 rounded-[4px]"
                    style={{ background: on ? r.color : 'var(--line)', opacity: on === null ? 0.35 : 1 }}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-[var(--mute)]">
        {locale === 'ar' ? `آخر ${n} يوم — الأقدم على الشمال` : `Last ${n} days — oldest on the left`}
      </p>
    </Card>
  );
}

/** "What helps you": plain sentences from the patient's own data, only with enough days. */
export function WhatHelpsCard({ checkins, locale }: { checkins: DailyCheckin[]; locale: Locale }) {
  const insights = useMemo(() => {
    const s = checkins.filter((c) => !c.missed && typeof c.scores.mood === 'number').slice(0, 90);
    const out: string[] = [];
    const compare = (
      test: (c: DailyCheckin) => boolean | undefined,
      ar: (a: string, b: string) => string,
      en: (a: string, b: string) => string
    ) => {
      const yes: number[] = [];
      const no: number[] = [];
      for (const c of s) {
        const r = test(c);
        if (r === undefined) continue;
        (r ? yes : no).push(c.scores.mood!);
      }
      const a = avg(yes);
      const b = avg(no);
      if (yes.length >= 3 && no.length >= 3 && a !== null && b !== null && a - b >= 0.8) {
        out.push(locale === 'ar' ? ar(a.toFixed(1), b.toFixed(1)) : en(a.toFixed(1), b.toFixed(1)));
      }
    };
    compare(
      (c) => (typeof c.scores.sleepHours === 'number' ? c.scores.sleepHours >= 7 : undefined),
      (a, b) => byForm(`في الأيام اللي نمت فيها ٧ ساعات أو أكتر، مزاجك كان ${a} من ١٠ في المتوسط، مقابل ${b} في الباقي.`, `في الأيام اللي نمتي فيها ٧ ساعات أو أكتر، مزاجك كان ${a} من ١٠ في المتوسط، مقابل ${b} في الباقي.`),
      (a, b) => `On days after 7+ hours of sleep, your mood averaged ${a}/10, against ${b} on other days.`
    );
    compare(
      (c) => {
        const v = value(c, 'life_activity');
        return v === undefined ? undefined : v >= 3;
      },
      (a, b) => byForm(`في الأيام اللي مشيت أو اتحركت فيها ٢٠ دقيقة أو أكتر، مزاجك كان ${a} مقابل ${b}.`, `في الأيام اللي مشيتي أو اتحركتي فيها ٢٠ دقيقة أو أكتر، مزاجك كان ${a} مقابل ${b}.`),
      (a, b) => `On days you walked or moved 20+ minutes, your mood averaged ${a}, against ${b}.`
    );
    compare(
      (c) => {
        const v = value(c, 'life_social');
        return v === undefined ? undefined : v === 2;
      },
      (a, b) => byForm(`في الأيام اللي كلمت أو قابلت فيها حد قريب منك، مزاجك كان ${a} مقابل ${b}.`, `في الأيام اللي كلمتي أو قابلتي فيها حد قريب منك، مزاجك كان ${a} مقابل ${b}.`),
      (a, b) => `On days you called or met someone close, your mood averaged ${a}, against ${b}.`
    );
    return out;
  }, [checkins, locale]);

  return (
    <Card className="space-y-2">
      <h3 className="font-semibold">{locale === 'ar' ? 'إيه اللي بيساعدك' : 'What helps you'}</h3>
      {insights.length === 0 ? (
        <p className="text-sm text-[var(--mute)]">
          {locale === 'ar'
            ? 'لما يبقى عندنا أيام أكتر، هنوريك إيه اللي بيفرق في مزاجك.'
            : 'With a few more days of check-ins, we’ll show what makes a difference to your mood.'}
        </p>
      ) : (
        <ul className="space-y-2 text-[15px] text-[var(--ink-2)] list-disc ps-5">
          {insights.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
