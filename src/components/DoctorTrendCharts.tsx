import React, { useMemo } from 'react';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ClinicalAlert,
  DailyCheckin,
  DailyMedicationLog,
  Locale,
  Medication,
  ProtocolModuleId,
  QuestionnaireResult,
  RelativeReport,
} from '../shared/types';
import { indicatorRowsFor, itemMaxValue, QUESTION_BANK } from '../shared/questionBank';
import { QUESTIONNAIRES } from '../shared/questionnaires';
import { Card } from './ui';

/** Doctor-only charts (DOC-02). Indicator values are raw daily items, not validated totals. */

function dateIdOf(v: unknown): string | null {
  if (typeof v === 'string') return v.slice(0, 10);
  const maybe = v as { toDate?: () => Date } | null;
  if (maybe && typeof maybe.toDate === 'function') {
    const d = maybe.toDate();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return null;
}

function lastNDates(n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return out;
}

export interface TimelineEvent {
  date: string;
  kind: 'med' | 'alert' | 'relative' | 'questionnaire';
  label: string;
}

export function buildTimelineEvents(params: {
  medications: Medication[];
  alerts: ClinicalAlert[];
  relReports: RelativeReport[];
  questionnaires: QuestionnaireResult[];
  locale: Locale;
}): TimelineEvent[] {
  const { medications, alerts, relReports, questionnaires, locale } = params;
  const ev: TimelineEvent[] = [];
  for (const m of medications) {
    ev.push({ date: m.startDate, kind: 'med', label: `${locale === 'ar' ? 'بدء' : 'Start'} ${m.name}` });
    for (const s of m.taperSteps ?? []) ev.push({ date: s.startDate, kind: 'med', label: `${m.name} → ${s.doseAmount}${s.doseUnit}` });
    if (m.stopDate) ev.push({ date: m.stopDate, kind: 'med', label: `${locale === 'ar' ? 'إيقاف' : 'Stop'} ${m.name}` });
  }
  for (const a of alerts) {
    const d = dateIdOf(a.createdAt);
    if (d) ev.push({ date: d, kind: 'alert', label: `${locale === 'ar' ? 'تنبيه' : 'Alert'} L${a.level}` });
  }
  for (const r of relReports) {
    const d = dateIdOf(r.submittedAt);
    if (d) ev.push({ date: d, kind: 'relative', label: locale === 'ar' ? 'تقرير قريب' : 'Relative report' });
  }
  for (const q of questionnaires) ev.push({ date: q.date, kind: 'questionnaire', label: `${QUESTIONNAIRES[q.instrument].name} ${q.total}` });
  return ev;
}

const EVENT_COLOR: Record<TimelineEvent['kind'], string> = {
  med: 'var(--lavender)',
  alert: 'var(--danger)',
  relative: 'var(--sage)',
  questionnaire: 'var(--ink-2)',
};

export function DoctorTimelineChart({
  checkins,
  events,
  days = 30,
  locale,
}: {
  checkins: DailyCheckin[];
  events: TimelineEvent[];
  days?: number;
  locale: Locale;
}) {
  const dates = useMemo(() => lastNDates(days), [days]);
  const byDate = useMemo(() => new Map(checkins.filter((c) => !c.missed).map((c) => [c.date, c])), [checkins]);
  const data = dates.map((d) => {
    const c = byDate.get(d);
    return { date: d.slice(5), mood: c?.scores.mood ?? null, sleep: c?.scores.sleepHours ?? null };
  });
  const inRange = events.filter((e) => e.date >= dates[0] && e.date <= dates[dates.length - 1]);
  const kinds = Array.from(new Set(inRange.map((e) => e.kind)));
  const kindLabel: Record<TimelineEvent['kind'], string> = {
    med: locale === 'ar' ? 'تغيير دواء' : 'Medication change',
    alert: locale === 'ar' ? 'تنبيه' : 'Alert',
    relative: locale === 'ar' ? 'تقرير قريب' : 'Relative report',
    questionnaire: locale === 'ar' ? 'استبيان' : 'Questionnaire',
  };

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-semibold text-lg">
          {locale === 'ar' ? `المزاج والنوم مع الأحداث (آخر ${days} يوم)` : `Mood, sleep and events (${days}d)`}
        </h3>
        <div className="flex flex-wrap gap-3 text-xs text-[var(--ink-2)]">
          <span className="flex items-center gap-1"><i className="w-3 h-[3px] bg-[var(--primary)] inline-block" />{locale === 'ar' ? 'المزاج /١٠' : 'Mood /10'}</span>
          <span className="flex items-center gap-1"><i className="w-3 h-[3px] bg-[var(--warm)] inline-block" />{locale === 'ar' ? 'النوم (س)' : 'Sleep (h)'}</span>
          {kinds.map((k) => (
            <span key={k} className="flex items-center gap-1">
              <i className="w-[2px] h-3 inline-block" style={{ background: EVENT_COLOR[k] }} />
              {kindLabel[k]}
            </span>
          ))}
        </div>
      </div>
      <div className="h-64" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
            <XAxis dataKey="date" tick={{ fontSize: 12, fill: 'var(--mute)' }} minTickGap={16} />
            <YAxis domain={[0, 12]} tick={{ fontSize: 12, fill: 'var(--mute)' }} width={28} />
            <Tooltip />
            {inRange.map((e, i) => (
              <ReferenceLine key={`${e.date}-${i}`} x={e.date.slice(5)} stroke={EVENT_COLOR[e.kind]} strokeDasharray={e.kind === 'alert' ? undefined : '4 3'} label={undefined} />
            ))}
            <Line type="monotone" dataKey="mood" name="Mood" stroke="var(--primary)" strokeWidth={2.5} dot={{ r: 2 }} connectNulls />
            <Line type="monotone" dataKey="sleep" name="Sleep" stroke="var(--warm)" strokeWidth={2} dot={{ r: 2 }} connectNulls />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {inRange.length > 0 && (
        <ul className="text-xs text-[var(--ink-2)] flex flex-wrap gap-x-4 gap-y-1">
          {inRange
            .slice()
            .sort((a, b) => a.date.localeCompare(b.date))
            .map((e, i) => (
              <li key={`${e.date}-${i}`} className="tabular-nums">
                <span style={{ color: EVENT_COLOR[e.kind] }}>●</span> {e.date.slice(5)} {e.label}
              </li>
            ))}
        </ul>
      )}
    </Card>
  );
}

/** One row per indicator item, one cell per day; empty = not asked that day. */
export function IndicatorHeatStrip({
  checkins,
  protocolIds,
  hasMedicationPlan,
  days = 30,
  locale,
}: {
  checkins: DailyCheckin[];
  protocolIds: ProtocolModuleId[];
  hasMedicationPlan: boolean;
  days?: number;
  locale: Locale;
}) {
  const dates = lastNDates(days);
  const byDate = new Map(checkins.filter((c) => !c.missed).map((c) => [c.date, c]));
  const askedIds = new Set(checkins.flatMap((c) => c.answers?.map((a) => a.questionId) ?? []));
  const rows = indicatorRowsFor(protocolIds, hasMedicationPlan).filter((id) => QUESTION_BANK[id]);
  // Also show items answered in the past that are no longer in the protocol.
  for (const id of askedIds) if (QUESTION_BANK[id]?.options && !rows.includes(id) && !['mood_daily', 'med_adherence', 'safety_passive', 'safety_active', 'cssrs_intent'].includes(id)) rows.push(id);

  const short = (id: string) => {
    const q = QUESTION_BANK[id];
    const text = locale === 'ar' ? q.promptAr : q.promptEn;
    return text.length > 38 ? `${text.slice(0, 36)}…` : text;
  };

  return (
    <Card className="space-y-3">
      <div>
        <h3 className="font-semibold text-lg">{locale === 'ar' ? 'المؤشرات اليومية' : 'Daily indicators'}</h3>
        <p className="text-xs text-[var(--mute)]">
          {locale === 'ar'
            ? 'كل صف سؤال، كل خانة يوم. اللون الأغمق = إجابة أشد. الخانة الفاضية = السؤال ماتسألش اليوم ده. الإطار الأحمر = تخطّى حد القلق المبدئي. مؤشرات يومية، مش درجات مقاييس معتمدة.'
            : 'One row per question, one cell per day. Darker = more severe answer. Empty = not asked that day. Red outline = above the draft concern threshold. Daily indicators, not validated scale totals.'}
        </p>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[560px] space-y-1" dir="ltr">
          {rows.map((id) => {
            const max = itemMaxValue(id);
            const concern = QUESTION_BANK[id].concern;
            const isLifestyle = QUESTION_BANK[id].module === 'lifestyle';
            return (
              <div key={id} className="flex items-center gap-2">
                <span className="w-56 shrink-0 text-[11px] text-[var(--ink-2)] truncate" dir="auto" title={locale === 'ar' ? QUESTION_BANK[id].promptAr : QUESTION_BANK[id].promptEn}>
                  {short(id)}
                </span>
                <div className="flex-1 grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))` }}>
                  {dates.map((d) => {
                    const v = byDate.get(d)?.answers?.find((a) => a.questionId === id)?.value;
                    const has = typeof v === 'number';
                    const intensity = has ? Math.min(1, Math.abs(v as number) / max) : 0;
                    const flagged = has && concern && (v as number) >= concern.at;
                    return (
                      <span
                        key={d}
                        title={has ? `${d}: ${v}` : d}
                        className="h-4 rounded-[3px]"
                        style={{
                          background: has
                            ? `color-mix(in srgb, ${isLifestyle ? 'var(--sage)' : 'var(--primary)'} ${Math.round(15 + intensity * 85)}%, transparent)`
                            : 'transparent',
                          border: flagged ? '1.5px solid var(--danger)' : has ? 'none' : '1px dashed var(--line)',
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-[11px] text-[var(--mute)]">
        {locale === 'ar'
          ? 'نمط الحياة (أخضر): الأكل يتلوّن حسب البعد عن العادي في الاتجاهين، والنشاط والتواصل والنوم المريح الأغمق = أكتر.'
          : 'Lifestyle (green): eating is coloured by distance from usual in either direction; for activity, social contact and restful sleep, darker = more.'}
      </p>
    </Card>
  );
}

export function QuestionnaireTrendChart({
  results,
  locale,
}: {
  results: QuestionnaireResult[];
  locale: Locale;
}) {
  const instruments = (['phq9', 'gad7'] as const).filter((id) => results.some((r) => r.instrument === id));
  if (instruments.length === 0) {
    return (
      <Card className="space-y-2">
        <h3 className="font-semibold text-lg">PHQ-9 / GAD-7</h3>
        <p className="text-sm text-[var(--mute)]">
          {locale === 'ar'
            ? 'لسه مفيش استبيانات. بتظهر للمريض كل أسبوعين لما موديول الاكتئاب أو القلق أو الهلع يكون مفعّل.'
            : 'No questionnaires yet. The patient is offered them every two weeks when the depression, anxiety or panic module is on.'}
        </p>
      </Card>
    );
  }
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
      {instruments.map((id) => {
        const def = QUESTIONNAIRES[id];
        const data = results
          .filter((r) => r.instrument === id)
          .slice()
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((r) => ({ date: r.date.slice(5), total: r.total, item9: id === 'phq9' ? r.items[8] : undefined }));
        const top = def.bands[def.bands.length - 1].max;
        let lo = 0;
        const bandColors = ['var(--sage)', 'var(--sage)', 'var(--warm)', 'var(--danger)', 'var(--danger)'];
        const latest = data[data.length - 1];
        return (
          <Card key={id} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-lg">{def.name}</h3>
              <span className="text-sm tabular-nums font-semibold">
                {latest.total}/{top}
                <span className="text-[var(--mute)] font-normal ms-1">
                  {(() => {
                    const b = def.bands.find((x) => latest.total <= x.max)!;
                    return locale === 'ar' ? b.labelAr : b.labelEn;
                  })()}
                </span>
              </span>
            </div>
            <div className="h-48" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data}>
                  {def.bands.map((b, i) => {
                    const area = (
                      <ReferenceArea key={b.max} y1={lo} y2={b.max} fill={bandColors[i]} fillOpacity={0.06 + i * 0.03} />
                    );
                    lo = b.max;
                    return area;
                  })}
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: 'var(--mute)' }} />
                  <YAxis domain={[0, top]} tick={{ fontSize: 12, fill: 'var(--mute)' }} width={28} />
                  <Tooltip />
                  <Line type="monotone" dataKey="total" stroke="var(--ink)" strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            {id === 'phq9' && (latest.item9 ?? 0) > 0 && (
              <p className="text-xs font-semibold text-[var(--danger)]">
                {locale === 'ar' ? 'آخر PHQ-9: البند ٩ (أفكار الموت أو إيذاء النفس) أكبر من صفر.' : 'Latest PHQ-9: item 9 (thoughts of death or self-harm) above zero.'}
              </p>
            )}
            <p className="text-[11px] text-[var(--mute)]">
              {locale === 'ar'
                ? 'حدود الشدة القياسية للمقياس — يراجعها الاستشاري. النص العربي مسودة لحين اعتماد نسخة عربية موثّقة.'
                : 'Standard severity bands — to be confirmed by the consultant. Arabic text is a draft until a validated Arabic version is adopted.'}
            </p>
          </Card>
        );
      })}
    </div>
  );
}

/** Medicine taken by day, plus check-in completion rate. */
export function AdherenceCompletionStrip({
  checkins,
  medicationLogs,
  days = 30,
  locale,
}: {
  checkins: DailyCheckin[];
  medicationLogs: DailyMedicationLog[];
  days?: number;
  locale: Locale;
}) {
  const dates = lastNDates(days);
  const done = new Set(checkins.filter((c) => !c.missed).map((c) => c.date));
  const logs = new Map(medicationLogs.map((l) => [l.date, l]));
  const completion = Math.round((dates.filter((d) => done.has(d)).length / days) * 100);
  const hasMeds = medicationLogs.length > 0;
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-semibold text-lg">{locale === 'ar' ? 'الالتزام والانتظام' : 'Adherence and completion'}</h3>
        <span className="text-sm text-[var(--ink-2)]">
          {locale === 'ar' ? 'نسبة التسجيل:' : 'Check-in completion:'} <b className="tabular-nums">{completion}%</b>
        </span>
      </div>
      <div className="space-y-1" dir="ltr">
        <Row label={locale === 'ar' ? 'سجّل' : 'Checked in'} cells={dates.map((d) => (done.has(d) ? 'var(--primary)' : 'var(--line)'))} days={days} />
        {hasMeds && (
          <Row
            label={locale === 'ar' ? 'الدوا' : 'Medicine'}
            cells={dates.map((d) => {
              const l = logs.get(d);
              if (!l || l.takenCount + l.missedCount === 0) return 'transparent';
              if (l.missedCount === 0) return 'var(--sage)';
              return l.takenCount > 0 ? 'var(--warm)' : 'var(--danger)';
            })}
            days={days}
          />
        )}
      </div>
      {hasMeds && (
        <p className="text-[11px] text-[var(--mute)]">
          {locale === 'ar' ? 'أخضر = كل الجرعات، برتقالي = جزء، أحمر = ولا جرعة، فاضي = مفيش تسجيل.' : 'Green = all doses, orange = some, red = none, empty = not logged.'}
        </p>
      )}
    </Card>
  );
}

function Row({ label, cells, days }: { label: string; cells: string[]; days: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-20 shrink-0 text-[11px] text-[var(--ink-2)] text-end" dir="auto">{label}</span>
      <div className="flex-1 grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))` }}>
        {cells.map((c, i) => (
          <span key={i} className="h-4 rounded-[3px]" style={{ background: c, border: c === 'transparent' ? '1px dashed var(--line)' : 'none' }} />
        ))}
      </div>
    </div>
  );
}

/** Average of mood and sleep for 14 days before vs after the latest medication change. */
export function BeforeAfterCard({
  checkins,
  events,
  locale,
}: {
  checkins: DailyCheckin[];
  events: TimelineEvent[];
  locale: Locale;
}) {
  const today = lastNDates(1)[0];
  const change = events
    .filter((e) => e.kind === 'med' && e.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!change) return null;
  const shift = (id: string, n: number) => {
    const d = new Date(`${id}T00:00:00`);
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const from = shift(change.date, -14);
  const to = shift(change.date, 14);
  const before = checkins.filter((c) => !c.missed && c.date >= from && c.date < change.date);
  const after = checkins.filter((c) => !c.missed && c.date >= change.date && c.date <= to);
  const mean = (xs: (number | undefined)[]) => {
    const v = xs.filter((x): x is number => typeof x === 'number');
    return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : '—';
  };
  const rows = [
    { label: locale === 'ar' ? 'المزاج /١٠' : 'Mood /10', b: mean(before.map((c) => c.scores.mood)), a: mean(after.map((c) => c.scores.mood)) },
    { label: locale === 'ar' ? 'النوم (س)' : 'Sleep (h)', b: mean(before.map((c) => c.scores.sleepHours)), a: mean(after.map((c) => c.scores.sleepHours)) },
  ];
  return (
    <Card className="space-y-3">
      <div>
        <h3 className="font-semibold text-lg">{locale === 'ar' ? 'قبل وبعد آخر تغيير دواء' : 'Before and after the latest medication change'}</h3>
        <p className="text-xs text-[var(--mute)] tabular-nums">
          {change.label} · {change.date} · {locale === 'ar' ? '١٤ يوم قبل / ١٤ يوم بعد' : '14 days before / 14 days after'} ({before.length} / {after.length}{' '}
          {locale === 'ar' ? 'تسجيل' : 'check-ins'})
        </p>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[var(--mute)] text-xs">
            <th className="text-start font-medium py-1" />
            <th className="text-end font-medium py-1">{locale === 'ar' ? 'قبل' : 'Before'}</th>
            <th className="text-end font-medium py-1">{locale === 'ar' ? 'بعد' : 'After'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-[var(--line)]">
              <td className="py-1.5">{r.label}</td>
              <td className="py-1.5 text-end tabular-nums">{r.b}</td>
              <td className="py-1.5 text-end tabular-nums font-semibold">{r.a}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
