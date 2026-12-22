import React, { useState } from 'react';
import { ShieldAlert, CheckCircle2, HeartHandshake, Calendar, AlertCircle } from 'lucide-react';
import { BUNDLED_SAFETY_CONFIG } from '../shared/safetyConfig';
import { CONCERN_CHIPS, promptArFor, RELATIVE_PRE_SESSION_QUESTIONS } from '../shared/questionBank';
import { assessRelativeReportRisk, combineRisk } from '../shared/riskEngine';
import { t, byForm } from '../shared/i18n';
import {
  CareLink,
  CountryCode,
  Dialect,
  Locale,
  PlatformConfig,
  RelativeAlertNotice,
  RelativeReportAnswer,
  RiskLevel,
} from '../shared/types';
import {
  acknowledgeRelativeAlertNotice,
  revokeLink,
  submitRelativeReport,
} from '../lib/repository';
import { acknowledgeNotificationsForAlert } from '../lib/notifications';
import { submitRelativeConcernToAgent } from '../lib/agentClient';
import { BackIcon, Button, Card, CheckinProgress } from '../components/ui';

const AVATAR_TONES = [
  { bg: 'var(--sky-soft)', fg: 'var(--sky)' },
  { bg: 'var(--sage-soft)', fg: 'var(--sage)' },
  { bg: 'var(--lavender-soft)', fg: 'var(--lavender)' },
  { bg: 'var(--warm-soft)', fg: 'var(--warm)' },
];

export function RelativePortal({
  uid,
  displayName,
  locale,
  dialect,
  country,
  platformConfig,
  supportingLinks,
  relativeAlerts,
  onReload,
}: {
  uid: string;
  displayName: string;
  locale: Locale;
  dialect: Dialect;
  country: CountryCode;
  platformConfig?: PlatformConfig;
  supportingLinks: CareLink[];
  relativeAlerts: RelativeAlertNotice[];
  onReload: () => Promise<void>;
}) {
  const [selectedLink, setSelectedLink] = useState<CareLink | null>(null);
  const [mode, setMode] = useState<'list' | 'detail' | 'pre_session' | 'concern' | 'done'>('list');
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState<RelativeReportAnswer[]>([]);
  const [openNote, setOpenNote] = useState('');
  const [concernChips, setConcernChips] = useState<string[]>([]);
  const [concernText, setConcernText] = useState('');
  const [guidanceMsg, setGuidanceMsg] = useState('');
  const [concernWasRed, setConcernWasRed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const cfg = platformConfig || BUNDLED_SAFETY_CONFIG[country];
  const activeLinks = supportingLinks.filter(
    (l) => l.type === 'relative' && l.status === 'active'
  );
  const openNotices = relativeAlerts.filter((n) => n.status === 'sent');

  // S30 Alert Received screen if there is an unacknowledged red alert notice
  if (openNotices.length > 0) {
    const notice = openNotices[0];
    return (
      <div className="max-w-xl mx-auto space-y-6">
        <Card className="border-[var(--danger)]/40 bg-[var(--danger)]/5 space-y-5">
          <div className="flex items-center gap-3 text-[var(--danger)]">
            <ShieldAlert className="w-7 h-7 shrink-0" strokeWidth={1.75} />
            <h2 className="text-2xl font-bold">
              {locale === 'ar'
                ? `${notice.subjectName} محتاج حد جنبه`
                : `${notice.subjectName} may need support now`}
            </h2>
          </div>

          <p className="text-[16px] text-[var(--ink-2)] leading-relaxed">
            {locale === 'ar'
              ? 'دايرة الرعاية بعتتلك التنبيه ده علشان تطمّن عليه وتتواصل معاه فورًا.'
              : 'Please reach out to them right away to check in and stay connected.'}
          </p>

          <ol className="space-y-3 text-[15px] text-[var(--ink)]">
            <li className="flex items-center justify-between p-3.5 rounded-[14px] bg-[var(--surface)] border border-[var(--line)]">
              <span>1. {locale === 'ar' ? 'كلّمه دلوقتي' : 'Call them now'}</span>
              <span className="text-xs text-[var(--primary)] font-medium">
                {locale === 'ar' ? 'اتصال مباشر' : 'Reach out'}
              </span>
            </li>
            <li className="flex items-center justify-between p-3.5 rounded-[14px] bg-[var(--surface)] border border-[var(--line)]">
              <span>
                2.{' '}
                {locale === 'ar'
                  ? byForm('لو مش بيرد أو في خطر، كلّم الطوارئ', 'لو مش بيرد أو في خطر، كلّمي الطوارئ')
                  : 'If unreachable or in danger, call emergency'}
              </span>
              <a
                href={`tel:${notice.emergencyNumber}`}
                className="font-code font-bold text-[var(--danger)]"
                dir="ltr"
              >
                {notice.emergencyNumber}
              </a>
            </li>
            <li className="p-3.5 rounded-[14px] bg-[var(--surface)] border border-[var(--line)]">
              3. {locale === 'ar' ? byForm('خليك معاه لحد ما يهدى أو يوصل لدعم', 'خليكي معاه لحد ما يهدى أو يوصل لدعم') : 'Stay with them until support is reached'}
            </li>
          </ol>

          <Button
            variant="primary"
            className="w-full"
            onClick={async () => {
              await acknowledgeRelativeAlertNotice(notice.id!);
              // Also stops the server's 15-minute re-sends for this alert.
              await acknowledgeNotificationsForAlert(notice.relativeUid, notice.alertId).catch(() => {});
              await onReload();
            }}
          >
            {locale === 'ar' ? 'تواصلت معاه وهو بخير' : 'I contacted them and they are OK'}
          </Button>
        </Card>
      </div>
    );
  }

  // S28 / R03 Pre-Session Report flow
  if (mode === 'pre_session' && selectedLink) {
    const isOpenStep = qIdx >= RELATIVE_PRE_SESSION_QUESTIONS.length;
    const currentQ = RELATIVE_PRE_SESSION_QUESTIONS[qIdx];
    const optTones = [
      { soft: 'var(--sage-soft)', accent: 'var(--sage)' },
      { soft: 'var(--sky-soft)', accent: 'var(--sky)' },
      { soft: 'var(--warm-soft)', accent: 'var(--warm)' },
      { soft: 'var(--lavender-soft)', accent: 'var(--lavender)' },
    ];

    return (
      <div className="max-w-lg mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              if (qIdx > 0) setQIdx(qIdx - 1);
              else setMode('detail');
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <CheckinProgress
            current={qIdx}
            total={RELATIVE_PRE_SESSION_QUESTIONS.length + 1}
            locale={locale}
          />
          <span className="text-xs text-[var(--mute)] tabular-nums">
            {qIdx + 1}/{RELATIVE_PRE_SESSION_QUESTIONS.length + 1}
          </span>
        </div>

        {!isOpenStep && currentQ ? (
          <div className="space-y-5">
            <p className="text-xs text-[var(--mute)]">
              {selectedLink.subjectName} · {locale === 'ar' ? 'تقرير ما قبل الجلسة' : 'Pre-session observer report'}
            </p>
            <h2 className="text-2xl font-semibold leading-snug text-balance">
              {locale === 'ar' ? promptArFor(currentQ) : currentQ.promptEn}
            </h2>
            <div className="space-y-3">
              {currentQ.options.map((opt, idx) => {
                const selected = answers.find((a) => a.questionId === currentQ.id)?.value === opt.value;
                const tone = optTones[idx % optTones.length];
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      const next = answers.filter((a) => a.questionId !== currentQ.id);
                      next.push({
                        questionId: currentQ.id,
                        label: locale === 'ar' ? promptArFor(currentQ) : currentQ.promptEn,
                        value: locale === 'ar' ? opt.labelAr : opt.labelEn,
                        score: opt.score,
                      });
                      setAnswers(next);
                      setTimeout(() => setQIdx((i) => i + 1), 220);
                    }}
                    style={selected ? { backgroundColor: tone.soft, borderColor: tone.accent } : undefined}
                    className={`w-full min-h-[56px] px-4 py-3 rounded-[18px] border text-start transition-all duration-150 active:scale-[0.99] cursor-pointer ${
                      selected
                        ? 'text-[var(--ink)] font-semibold'
                        : 'bg-[var(--surface)] border-[var(--line)] hover:border-[var(--primary)]/50'
                    }`}
                  >
                    {locale === 'ar' ? opt.labelAr : opt.labelEn}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <h2 className="text-2xl font-semibold text-balance">
              {locale === 'ar' ? byForm('في حاجة عايز الدكتور يعرفها؟', 'في حاجة عايزة الدكتور يعرفها؟') : 'Anything else you want the doctor to know?'}
            </h2>
            <p className="text-sm text-[var(--mute)]">
              {locale === 'ar'
                ? `${selectedLink.subjectName} مش هيشوف إجاباتك. رأيك بيروح للدكتور بس.`
                : `${selectedLink.subjectName} will not see your answers. Your report goes only to their doctor.`}
            </p>
            <textarea
              rows={4}
              value={openNote}
              onChange={(e) => setOpenNote(e.target.value)}
              maxLength={1500}
              placeholder={locale === 'ar' ? byForm('اكتب ملاحظاتك باختصار…', 'اكتبي ملاحظاتك باختصار…') : 'Write any brief observations…'}
              className="w-full p-4 rounded-[18px] border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
            />
            <Button
              variant="primary"
              className="w-full"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                try {
                  const evalRes = assessRelativeReportRisk({
                    answers,
                    freeText: openNote.trim(),
                  });
                  await submitRelativeReport(selectedLink.subjectUid, {
                    relativeUid: uid,
                    relativeName: displayName,
                    type: 'pre_session',
                    answers,
                    freeText: openNote.trim() || undefined,
                    riskLevel: evalRes.level,
                    riskReasons: evalRes.reasons.length > 0 ? evalRes.reasons : ['Routine pre-session observer report'],
                    submittedAt: new Date().toISOString(),
                  });
                  const riskLevel = evalRes.level;
                  setGuidanceMsg(
                    locale === 'ar'
                      ? 'شكرًا، رأيك وصل للدكتور بأمان.'
                      : 'Thank you, your observations were sent securely to the doctor.'
                  );
                  setConcernWasRed(riskLevel === 3);
                  setMode('done');
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              {submitting ? t(locale, 'loading') : locale === 'ar' ? byForm('ابعت للدكتور', 'ابعتي للدكتور') : 'Send to doctor'}
            </Button>
          </div>
        )}
      </div>
    );
  }

  // S29 Concern Report
  if (mode === 'concern' && selectedLink) {
    return (
      <div className="max-w-lg mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMode('detail')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <h2 className="text-2xl font-bold">{locale === 'ar' ? 'إيه اللي قلقك؟' : 'What are you worried about?'}</h2>
        </div>

        <div className="flex flex-wrap gap-2">
          {CONCERN_CHIPS.map((chip) => {
            const active = concernChips.includes(chip.id);
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() =>
                  setConcernChips((prev) =>
                    prev.includes(chip.id) ? prev.filter((x) => x !== chip.id) : [...prev, chip.id]
                  )
                }
                className={`min-h-[44px] px-4 rounded-full border text-sm font-medium cursor-pointer active:scale-[0.98] transition-all ${
                  active
                    ? 'bg-[var(--warm-soft)] border-[var(--warm)] text-[var(--ink)] font-semibold'
                    : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--warm)]/50'
                }`}
              >
                {locale === 'ar' ? chip.labelAr : chip.labelEn}
              </button>
            );
          })}
        </div>

        <textarea
          rows={4}
          value={concernText}
          onChange={(e) => setConcernText(e.target.value)}
          maxLength={1500}
          placeholder={locale === 'ar' ? 'احكيلنا باختصار إيه اللي لاحظته…' : 'Briefly describe what you noticed…'}
          className="w-full p-4 rounded-[18px] border border-[var(--line)] bg-[var(--surface)]"
        />

        <div className="flex items-center justify-between p-4 rounded-[16px] bg-[var(--danger)]/10 border border-[var(--danger)]/30 text-sm">
          <span className="text-[var(--ink)]">
            {locale === 'ar' ? byForm('لو في خطر دلوقتي، كلّم الطوارئ', 'لو في خطر دلوقتي، كلّمي الطوارئ') : 'If in immediate danger, call emergency'}
          </span>
          <a href={`tel:${cfg.emergencyAmbulance}`} className="font-code font-bold text-[var(--danger)]" dir="ltr">
            {cfg.emergencyAmbulance}
          </a>
        </div>

        <Button
          variant="warm"
          className="w-full"
          disabled={submitting || (concernChips.length === 0 && !concernText.trim())}
          onClick={async () => {
            setSubmitting(true);
            try {
              const agentRes = await submitRelativeConcernToAgent({
                dialect,
                chips: concernChips,
                text: concernText,
                knownNames: [selectedLink.subjectName, displayName],
              });
              const ruleEval = assessRelativeReportRisk({
                concernChips,
                freeText: concernText,
              });
              const finalRisk = combineRisk(ruleEval.level, agentRes.riskLevel as RiskLevel);
              const reasons = [...ruleEval.reasons, ...(agentRes.reason ? [agentRes.reason] : [])];
              await submitRelativeReport(selectedLink.subjectUid, {
                relativeUid: uid,
                relativeName: displayName,
                type: 'concern',
                answers: [],
                concernChips,
                freeText: concernText.trim() || undefined,
                riskLevel: finalRisk,
                riskReasons: reasons.length > 0 ? reasons : ['Relative concern submitted'],
                submittedAt: new Date().toISOString(),
              });
              setGuidanceMsg(
                agentRes.guidanceToRelative ||
                  (locale === 'ar' ? 'بلاغك وصل للدكتور.' : 'Your concern has been sent to the doctor.')
              );
              setConcernWasRed(finalRisk === 3);
              setMode('done');
            } finally {
              setSubmitting(false);
            }
          }}
        >
          {submitting ? t(locale, 'loading') : locale === 'ar' ? byForm('ابعت البلاغ للدكتور', 'ابعتي البلاغ للدكتور') : 'Send concern to doctor'}
        </Button>
      </div>
    );
  }

  // Done screen (R04)
  if (mode === 'done') {
    return (
      <div className="max-w-md mx-auto space-y-6 text-center py-6">
        <div
          className="rounded-[26px] border border-[var(--line)] p-7 space-y-4"
          style={{
            background:
              'linear-gradient(150deg, var(--sage-soft) 0%, var(--surface) 58%, var(--sky-soft) 100%)',
          }}
        >
          <div className="w-16 h-16 rounded-full bg-[var(--sage-soft)] text-[var(--sage)] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" strokeWidth={1.85} />
          </div>
          <h2 className="text-2xl font-bold">
            {locale === 'ar' ? 'شكرًا، رسالتك وصلت للدكتور' : 'Thank you, sent to the doctor'}
          </h2>
          {guidanceMsg && <p className="text-[16px] text-[var(--ink-2)] leading-relaxed">{guidanceMsg}</p>}
        </div>
        {concernWasRed && (
          <Card className="border-[var(--danger)]/40 space-y-2">
            <p className="text-sm font-medium text-[var(--danger)]">
              {locale === 'ar'
                ? 'لو فيه خطر فوري على حياته، تواصل معاه أو مع الطوارئ حالًا:'
                : 'If there is immediate danger, call them or emergency services right now:'}
            </p>
            <a href={`tel:${cfg.emergencyAmbulance}`} className="inline-block font-code text-xl font-bold text-[var(--danger)]" dir="ltr">
              {cfg.emergencyAmbulance}
            </a>
          </Card>
        )}
        <Button
          variant="primary"
          className="w-full"
          onClick={() => {
            setMode('list');
            setQIdx(0);
            setAnswers([]);
            setOpenNote('');
            setConcernChips([]);
            setConcernText('');
          }}
        >
          {t(locale, 'done')}
        </Button>
      </div>
    );
  }

  // S27 Person I support detail
  if (mode === 'detail' && selectedLink) {
    return (
      <div className="max-w-lg mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMode('list')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <div>
            <h2 className="text-2xl font-bold">{selectedLink.subjectName}</h2>
            <p className="text-sm text-[var(--mute)]">
              {locale === 'ar' ? 'اختارك تكون جنبه' : 'Chose you as a trusted support'}
            </p>
          </div>
        </div>

        <Card
          className="space-y-4"
          style={{
            background:
              'linear-gradient(155deg, var(--sky-soft) 0%, var(--surface) 58%, var(--sage-soft) 100%)',
          }}
        >
          <div className="flex items-center gap-2.5 text-sm text-[var(--ink-2)]">
            <Calendar className="w-4 h-4 text-[var(--sky)]" strokeWidth={1.75} />
            <span>
              {selectedLink.permissions.submitReports
                ? locale === 'ar'
                  ? byForm('تقدر تبعت تقرير ملاحظة قبل الجلسة للدكتور', 'تقدري تبعتي تقرير ملاحظة قبل الجلسة للدكتور')
                  : 'Pre-session observer report enabled'
                : locale === 'ar'
                ? 'التقارير متوقفة حاليًا — بتوصلك تنبيهات الطوارئ بس'
                : 'Reporting paused — emergency alerts only'}
            </span>
          </div>

          {selectedLink.permissions.submitReports && (
            <Button
              variant="primary"
              className="w-full"
              onClick={() => {
                setQIdx(0);
                setAnswers([]);
                setMode('pre_session');
              }}
            >
              {t(locale, 'S10_submitReport')}
            </Button>
          )}

          <Button
            variant="secondary"
            className="w-full bg-[var(--warm-soft)]/50 border-[var(--warm)]/35 hover:border-[var(--warm)]"
            onClick={() => setMode('concern')}
          >
            <AlertCircle className="w-4 h-4 text-[var(--warm)]" strokeWidth={1.75} />
            <span>{t(locale, 'S10_imWorried')}</span>
          </Button>
        </Card>

        <Card className="bg-[var(--lavender-soft)]/40 border-[var(--lavender)]/20 text-sm text-[var(--ink-2)] leading-relaxed">
          {t(locale, 'S10_explainer')}
        </Card>

        <Button
          variant="ghost"
          className="w-full text-[var(--danger)]"
          onClick={async () => {
            await revokeLink(selectedLink.id, uid, selectedLink.subjectUid);
            setMode('list');
            await onReload();
          }}
        >
          {locale === 'ar' ? 'اخرج من الدايرة دي' : 'Leave this care circle'}
        </Button>
      </div>
    );
  }

  // S10 Supporting list
  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div
        className="rounded-[24px] border border-[var(--line)] p-6 space-y-1.5"
        style={{
          background: 'linear-gradient(135deg, var(--sky-soft) 0%, var(--surface) 65%, var(--sage-soft) 100%)',
        }}
      >
        <h2 className="text-2xl font-bold">{t(locale, 'S09_segmentSupporting')}</h2>
        <p className="text-sm text-[var(--ink-2)]">{t(locale, 'S10_explainer')}</p>
      </div>

      {activeLinks.length === 0 ? (
        <Card className="text-center py-10 space-y-3">
          <div className="w-14 h-14 rounded-full bg-[var(--sky-soft)] text-[var(--sky)] flex items-center justify-center mx-auto">
            <HeartHandshake className="w-7 h-7" strokeWidth={1.75} />
          </div>
          <p className="text-[16px] text-[var(--ink-2)] max-w-sm mx-auto">{t(locale, 'S10_empty')}</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {activeLinks.map((link, idx) => {
            const tone = AVATAR_TONES[idx % AVATAR_TONES.length];
            return (
              <Card
                key={link.id}
                onClick={() => {
                  setSelectedLink(link);
                  setMode('detail');
                }}
                className="flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className="w-12 h-12 rounded-[16px] flex items-center justify-center font-bold text-lg shrink-0"
                    style={{ backgroundColor: tone.bg, color: tone.fg }}
                  >
                    {link.subjectName.slice(0, 1)}
                  </div>
                  <div>
                    <div className="font-semibold text-[17px]">{link.subjectName}</div>
                    <div className="text-xs text-[var(--mute)]">
                      {link.relation} ·{' '}
                      {link.permissions.submitReports ? t(locale, 'S10_pendingReport') : t(locale, 'S10_noPending')}
                    </div>
                  </div>
                </div>
                <span className="text-sm font-medium text-[var(--primary)]">
                  {locale === 'ar' ? 'فتح' : 'Open'}
                </span>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
