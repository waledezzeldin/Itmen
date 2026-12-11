import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { QRCodeSVG } from 'qrcode.react';
import {
  Calendar,
  Check,
  Copy,
  Download,
  Home,
  MessageCircle,
  Plus,
  Send,
  Settings,
  Shield,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { DAILY_CHAT_CAP } from '../shared/safetyConfig';
import { QuestionDef, selectQuestions } from '../shared/questionBank';
import { assessRiskRules, combineRisk, scoreAssessment } from '../shared/riskEngine';
import { t } from '../shared/i18n';
import {
  CareInvite,
  CareLink,
  ChatMessage,
  CheckinAnswer,
  CountryCode,
  DailyCheckin,
  Dialect,
  LinkPermissions,
  Locale,
  PlatformConfig,
  RelativeAlertNotice,
  RiskLevel,
  SubjectConsent,
  SubjectRecord,
  UserProfile,
} from '../shared/types';
import {
  acceptInviteCode,
  addChatMessage,
  confirmLinkInvite,
  createAlertAndNotifyRelatives,
  createInviteCode,
  deleteMyAccountData,
  revokeLink,
  saveDailyCheckin,
  todayDateId,
  updateLinkPermissions,
  updateSubjectConsent,
} from '../lib/repository';
import { assessAndReplyWithAgent, fetchCheckinReflection } from '../lib/agentClient';
import {
  AnswerScale,
  BackIcon,
  BottomSheet,
  Button,
  Card,
  CheckinProgress,
  ChoiceList,
  ConsentToggle,
  NumberStepper,
} from '../components/ui';
import { RelativePortal } from './RelativeViews';

type PatientTab = 'home' | 'trends' | 'circle' | 'settings';
type SubMode =
  | 'main'
  | 'checkin'
  | 'checkin_done'
  | 'chat'
  | 'add_circle'
  | 'invite_created'
  | 'person_detail'
  | 'privacy'
  | 'delete_account';

export function PatientPortal({
  profile,
  subject,
  checkins,
  messages,
  linksAsSubject,
  linksAsMember,
  relativeAlerts,
  platformConfig,
  onTriggerSafety,
  onReload,
  onUpdateProfile,
  onSignOut,
}: {
  profile: UserProfile;
  subject: SubjectRecord;
  checkins: DailyCheckin[];
  messages: ChatMessage[];
  linksAsSubject: CareLink[];
  linksAsMember: CareLink[];
  relativeAlerts: RelativeAlertNotice[];
  platformConfig?: PlatformConfig;
  onTriggerSafety: (notifiedCount: number) => void;
  onReload: () => Promise<void>;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  const locale = profile.locale;
  const [tab, setTab] = useState<PatientTab>('home');
  const [homeSegment, setHomeSegment] = useState<'mine' | 'supporting'>('mine');
  const [subMode, setSubMode] = useState<SubMode>('main');
  const [trendRange, setTrendRange] = useState<7 | 30 | 90>(7);

  // Check-in state
  const [checkinQuestions, setCheckinQuestions] = useState<QuestionDef[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState<CheckinAnswer[]>([]);
  const [sleepDraft, setSleepDraft] = useState(7);
  const [openTextDraft, setOpenTextDraft] = useState('');
  const [submittingCheckin, setSubmittingCheckin] = useState(false);
  const [checkinReflection, setCheckinReflection] = useState('');
  const [checkinWasOrange, setCheckinWasOrange] = useState(false);

  // Chat state
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [pendingClarification, setPendingClarification] = useState(false);

  // Circle & Invites state
  const [inviteTargetType, setInviteTargetType] = useState<'doctor' | 'relative'>('relative');
  const [inviteRelation, setInviteRelation] = useState('family');
  const [invitePerms, setInvitePerms] = useState<LinkPermissions>({
    receiveAlerts: true,
    submitReports: true,
    viewReportContentBySubject: false,
  });
  const [createdInvite, setCreatedInvite] = useState<CareInvite | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinError, setJoinError] = useState('');
  const [joinSuccess, setJoinSuccess] = useState('');
  const [selectedPerson, setSelectedPerson] = useState<CareLink | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Settings / Delete state
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3000);
  };

  const todayId = todayDateId();
  const doneToday = checkins.some((c) => c.date === todayId && !c.missed);
  const activeDoctor = linksAsSubject.find((l) => l.type === 'doctor' && l.status === 'active');
  const activeRelatives = linksAsSubject.filter((l) => l.type === 'relative' && l.status === 'active');
  const pendingLinks = linksAsSubject.filter((l) => l.status === 'pending');

  const knownNames = useMemo(
    () => [
      profile.displayName,
      ...linksAsSubject.map((l) => l.memberName),
      ...linksAsMember.map((l) => l.subjectName),
    ],
    [profile.displayName, linksAsSubject, linksAsMember]
  );

  // Start daily check-in
  const startCheckin = () => {
    const qs = selectQuestions(subject.protocolIds, checkins);
    setCheckinQuestions(qs);
    setQIdx(0);
    setAnswers([]);
    setSleepDraft(7);
    setOpenTextDraft('');
    setCheckinWasOrange(false);
    setCheckinReflection('');
    setSubMode('checkin');
  };

  const finalizeCheckin = async (finalAnswers: CheckinAnswer[], freeText: string) => {
    setSubmittingCheckin(true);
    try {
      const scores = scoreAssessment(finalAnswers);
      const rules = assessRiskRules({ scores, freeText, recentCheckins: checkins });

      let llmLevel: RiskLevel = 0;
      let llmReason = '';
      if (freeText.trim()) {
        const agentRes = await assessAndReplyWithAgent({
          dialect: profile.dialect,
          message: freeText,
          knownNames,
          ruleRiskLevel: rules.level,
          mode: 'checkin_open',
        });
        llmLevel = agentRes.llmRiskLevel;
        llmReason = agentRes.llmReason;
      }

      const finalLevel = combineRisk(rules.level, llmLevel);
      const allReasons = [...rules.reasons];
      if (llmReason && llmLevel >= 1) allReasons.push(llmReason);

      await saveDailyCheckin(subject.uid, {
        date: todayId,
        answers: finalAnswers,
        scores,
        freeText: freeText.trim() || undefined,
        riskLevel: finalLevel,
        riskReasons: allReasons.length > 0 ? allReasons : ['Routine check-in'],
        riskSource: llmLevel > rules.level ? 'combined' : 'rules',
        missed: false,
      });

      const consentedRelatives = subject.consent.alertTrustedContact ? activeRelatives : [];
      if (finalLevel >= 1) {
        await createAlertAndNotifyRelatives({
          subjectUid: subject.uid,
          subjectName: profile.displayName,
          country: profile.country,
          level: finalLevel as 1 | 2 | 3,
          reasons: allReasons.length > 0 ? allReasons : ['Elevated daily check-in signal'],
          source: llmLevel > rules.level ? 'combined' : 'rules',
          safetyScreenShown: finalLevel === 3,
          relativesToNotify: consentedRelatives,
        });
      }

      await onReload();

      if (finalLevel === 3) {
        setSubMode('main');
        onTriggerSafety(consentedRelatives.length + (activeDoctor ? 1 : 0));
        return;
      }

      setCheckinWasOrange(finalLevel === 2);
      const refl = await fetchCheckinReflection({
        dialect: profile.dialect,
        mood: scores.mood,
        sleepHours: scores.sleepHours,
        medicationTaken: scores.medicationTaken,
        riskLevel: finalLevel,
      });
      setCheckinReflection(refl);
      setSubMode('checkin_done');
    } finally {
      setSubmittingCheckin(false);
    }
  };

  // Send free talk chat turn
  const handleSendChat = async (textOverride?: string) => {
    const raw = (textOverride ?? chatInput).trim();
    if (!raw || chatLoading) return;
    const todaysCount = messages.filter((m) => m.dayKey === todayId && m.role === 'user').length;
    if (todaysCount >= DAILY_CHAT_CAP) return;

    if (!textOverride) setChatInput('');
    setChatLoading(true);
    try {
      const ruleEval = assessRiskRules({ scores: {}, freeText: raw, recentCheckins: checkins });
      const agentRes = await assessAndReplyWithAgent({
        dialect: profile.dialect,
        message: raw,
        knownNames,
        history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        ruleRiskLevel: ruleEval.level,
        mode: 'chat',
      });

      const finalLevel = combineRisk(ruleEval.level, agentRes.llmRiskLevel);

      await addChatMessage(subject.uid, {
        role: 'user',
        text: raw,
        riskLevel: finalLevel,
        riskReason: agentRes.llmReason || ruleEval.reasons[0],
        dayKey: todayId,
      });

      const consentedRelatives = subject.consent.alertTrustedContact ? activeRelatives : [];
      if (finalLevel >= 1) {
        await createAlertAndNotifyRelatives({
          subjectUid: subject.uid,
          subjectName: profile.displayName,
          country: profile.country,
          level: finalLevel as 1 | 2 | 3,
          reasons: [...ruleEval.reasons, ...(agentRes.llmReason ? [agentRes.llmReason] : [])],
          source: agentRes.llmRiskLevel > ruleEval.level ? 'combined' : 'rules',
          safetyScreenShown: finalLevel === 3,
          relativesToNotify: consentedRelatives,
        });
      }

      if (finalLevel === 3) {
        await onReload();
        onTriggerSafety(consentedRelatives.length + (activeDoctor ? 1 : 0));
        return;
      }

      if (agentRes.needsFollowupClarification || finalLevel === 2) {
        setPendingClarification(true);
      }

      const fallbackReply =
        locale === 'ar'
          ? 'أنا سامعك ومهتم باللي بتمر بيه. لو حابب تكمل كلام أنا هنا، ولو محتاج دعم فوري زرار «محتاج مساعدة؟» فوق دايمًا.'
          : 'I hear you and I am glad you shared that. Feel free to keep talking, or tap "Need help?" above anytime.';

      await addChatMessage(subject.uid, {
        role: 'agent',
        text: agentRes.reply || fallbackReply,
        riskLevel: 0,
        dayKey: todayId,
      });

      await onReload();
    } finally {
      setChatLoading(false);
    }
  };

  // Qualitative trend data (never clinical PHQ/GAD numbers on patient screens)
  const chartData = useMemo(() => {
    const sliced = [...checkins].slice(0, trendRange).reverse();
    return sliced.map((c) => ({
      date: c.date.slice(5),
      mood: c.scores.mood ?? null,
      sleep: c.scores.sleepHours ?? null,
      energy: c.scores.energy ? c.scores.energy * 2 : null,
    }));
  }, [checkins, trendRange]);

  const todaysUserChatCount = messages.filter((m) => m.dayKey === todayId && m.role === 'user').length;

  // ─── Sub-screen: Check-in Flow (S13-S16) ───────────────────────────────────
  if (subMode === 'checkin') {
    const currentQ = checkinQuestions[qIdx];
    const total = checkinQuestions.length;
    if (!currentQ) return null;

    const recordAnswerAndAdvance = (val: number | string | boolean, label?: string, auto = true) => {
      const next = answers.filter((a) => a.questionId !== currentQ.id);
      next.push({ questionId: currentQ.id, module: currentQ.module, value: val, label });
      setAnswers(next);
      if (auto && qIdx + 1 < total) {
        setTimeout(() => setQIdx((i) => i + 1), 350);
      }
    };

    return (
      <div className="max-w-lg mx-auto py-4 space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => (qIdx > 0 ? setQIdx(qIdx - 1) : setSubMode('main'))}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <CheckinProgress current={qIdx} total={total} locale={locale} />
          <span className="text-xs text-[var(--mute)] tabular-nums">
            {qIdx + 1}/{total}
          </span>
        </div>

        <div className="space-y-5">
          {currentQ.periodLabelAr && (
            <p className="text-sm text-[var(--mute)]">
              {locale === 'ar' ? currentQ.periodLabelAr : currentQ.periodLabelEn}
            </p>
          )}
          <h2 className="text-[24px] font-semibold leading-snug">
            {qIdx === 0
              ? locale === 'ar'
                ? `عامل إيه النهارده يا ${profile.displayName}؟`
                : `How are you feeling today, ${profile.displayName}?`
              : locale === 'ar'
              ? currentQ.promptAr
              : currentQ.promptEn}
          </h2>

          {currentQ.kind === 'answer_scale' && currentQ.options && (
            <AnswerScale
              options={currentQ.options}
              value={answers.find((a) => a.questionId === currentQ.id)?.value as number | undefined}
              locale={locale}
              onSelect={(opt) =>
                recordAnswerAndAdvance(opt.value, locale === 'ar' ? opt.labelAr : opt.labelEn, true)
              }
            />
          )}

          {currentQ.kind === 'number_stepper' && (
            <div className="space-y-6">
              <NumberStepper value={sleepDraft} onChange={setSleepDraft} locale={locale} />
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  const next = answers.filter((a) => a.questionId !== currentQ.id);
                  next.push({ questionId: currentQ.id, module: currentQ.module, value: sleepDraft });
                  setAnswers(next);
                  setQIdx((i) => i + 1);
                }}
              >
                {t(locale, 'next')}
              </Button>
            </div>
          )}

          {currentQ.kind === 'choice_list' && currentQ.options && (
            <ChoiceList
              options={currentQ.options}
              value={answers.find((a) => a.questionId === currentQ.id)?.value as number | undefined}
              locale={locale}
              onSelect={(opt) => {
                // C-SSRS immediate red interrupt (AT-01)
                if (currentQ.id === 'cssrs_intent' && opt.value === 1) {
                  const next = answers.filter((a) => a.questionId !== currentQ.id);
                  next.push({ questionId: currentQ.id, module: currentQ.module, value: 1 });
                  finalizeCheckin(next, openTextDraft);
                  return;
                }
                recordAnswerAndAdvance(opt.value, locale === 'ar' ? opt.labelAr : opt.labelEn, true);
              }}
            />
          )}

          {currentQ.kind === 'text_answer' && (
            <div className="space-y-4">
              <textarea
                rows={4}
                value={openTextDraft}
                onChange={(e) => setOpenTextDraft(e.target.value)}
                maxLength={1500}
                placeholder={t(locale, 'S16_placeholder')}
                className="w-full p-4 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
              />
              <p className="text-xs text-[var(--mute)]">
                {subject.consent.shareChatWithDoctor ? t(locale, 'S16_sharedNote') : t(locale, 'S16_privateNote')}
              </p>
              <Button
                variant="primary"
                className="w-full"
                disabled={submittingCheckin}
                onClick={() => finalizeCheckin(answers, openTextDraft)}
              >
                {submittingCheckin ? t(locale, 'loading') : t(locale, 'S16_finish')}
              </Button>
              <Button
                variant="ghost"
                className="w-full"
                disabled={submittingCheckin}
                onClick={() => finalizeCheckin(answers, '')}
              >
                {t(locale, 'S16_skipWrite')}
              </Button>
            </div>
          )}

          {currentQ.kind !== 'text_answer' && qIdx + 1 < total && (
            <Button
              variant="ghost"
              className="w-full text-[var(--mute)]"
              onClick={() => setQIdx((i) => i + 1)}
            >
              {t(locale, 'S13_skip')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  // ─── Sub-screen: Check-in Done (S17) ───────────────────────────────────────
  if (subMode === 'checkin_done') {
    return (
      <div className="max-w-md mx-auto py-10 text-center space-y-6">
        <div className="w-16 h-16 rounded-full bg-[var(--warm)]/15 text-[var(--warm)] flex items-center justify-center mx-auto">
          <Check className="w-8 h-8" strokeWidth={2} />
        </div>
        <h2 className="text-[28px] font-bold">{t(locale, 'S17_title')}</h2>
        {checkinReflection && (
          <p className="text-[17px] text-[var(--ink-2)] leading-relaxed">{checkinReflection}</p>
        )}
        {checkinWasOrange && (
          <Card className="bg-[var(--primary-soft)]/50 border-[var(--primary)]/30 text-sm text-[var(--ink)]">
            {t(locale, 'S17_orangeSoft')}
          </Card>
        )}
        <div className="space-y-3 pt-2">
          <Button variant="primary" className="w-full" onClick={() => setSubMode('main')}>
            {t(locale, 'done')}
          </Button>
          <Button variant="secondary" className="w-full" onClick={() => setSubMode('chat')}>
            {t(locale, 'S09_talkMore')}
          </Button>
        </div>
      </div>
    );
  }

  // ─── Sub-screen: Free Talk Chat (S18-S19) ──────────────────────────────────
  if (subMode === 'chat') {
    return (
      <div className="max-w-2xl mx-auto flex flex-col h-[calc(100vh-12rem)] min-h-[460px]">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--line)]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubMode('main')}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
            >
              <BackIcon locale={locale} />
            </button>
            <h2 className="text-xl font-bold">{t(locale, 'S18_title')}</h2>
          </div>
          <span className="text-xs text-[var(--mute)] tabular-nums">
            {todaysUserChatCount}/{DAILY_CHAT_CAP}
          </span>
        </div>

        <div className="my-3 px-4 py-2.5 rounded-[12px] bg-[var(--primary-soft)]/60 text-xs text-[var(--ink-2)] text-center">
          {t(locale, 'S18_banner')}
        </div>

        <div className="flex-1 overflow-y-auto space-y-3 py-2">
          {messages.length === 0 && (
            <div className="text-center py-10 text-sm text-[var(--mute)]">
              {locale === 'ar'
                ? 'المساحة دي ليك لو حابب تحكي عن يومك.'
                : 'This space is yours whenever you want to reflect on your day.'}
            </div>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[82%] px-4 py-3 rounded-[18px] text-[16px] leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[var(--primary-soft)] text-[var(--ink)]'
                    : 'bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}
          {chatLoading && (
            <div className="flex justify-start">
              <div className="px-4 py-3 rounded-[18px] bg-[var(--surface)] border border-[var(--line)] text-sm text-[var(--mute)]">
                {locale === 'ar' ? 'بيكتب…' : 'Thinking…'}
              </div>
            </div>
          )}
        </div>

        {/* S19 Inline Concern Clarification */}
        {pendingClarification && (
          <Card className="mb-3 border-[var(--warm)] space-y-3">
            <p className="text-sm font-medium">
              {locale === 'ar'
                ? 'اللي بتقوله مهم، وأنا عايز أطمّن عليك. هل في أفكار إنك تأذي نفسك؟'
                : 'What you shared matters, and I want to check on your safety. Are you having thoughts of hurting yourself?'}
            </p>
            <div className="flex gap-2">
              <Button
                variant="danger"
                className="flex-1"
                onClick={() => {
                  setPendingClarification(false);
                  onTriggerSafety(activeRelatives.length + (activeDoctor ? 1 : 0));
                }}
              >
                {locale === 'ar' ? 'أيوه' : 'Yes'}
              </Button>
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  setPendingClarification(false);
                  handleSendChat(locale === 'ar' ? 'لأ، مفيش أفكار أذية نفس' : 'No thoughts of self-harm');
                }}
              >
                {locale === 'ar' ? 'لأ' : 'No'}
              </Button>
            </div>
          </Card>
        )}

        {todaysUserChatCount >= DAILY_CHAT_CAP ? (
          <div className="p-3 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-sm text-center text-[var(--ink-2)]">
            {t(locale, 'S18_capReached')}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendChat();
            }}
            className="flex items-center gap-2 pt-2 border-t border-[var(--line)]"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={1500}
              placeholder={t(locale, 'S18_placeholder')}
              className="flex-1 min-h-[48px] px-4 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
            />
            <Button type="submit" variant="primary" disabled={chatLoading || !chatInput.trim()}>
              <Send className="w-4 h-4" strokeWidth={1.75} />
            </Button>
          </form>
        )}
      </div>
    );
  }

  // ─── Sub-screens: Circle Add / Invite / Person Detail (S23-S26) ────────────
  if (subMode === 'add_circle') {
    const canAddDoctor = !activeDoctor;
    const canAddRelative = activeRelatives.length < 3;
    return (
      <div className="max-w-lg mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSubMode('main')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <h2 className="text-2xl font-bold">{locale === 'ar' ? 'تحب تضيف مين؟' : 'Who would you like to add?'}</h2>
        </div>

        <Card className="space-y-4">
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!canAddRelative}
              onClick={() => setInviteTargetType('relative')}
              className={`flex-1 min-h-[48px] rounded-[12px] border text-sm font-medium cursor-pointer disabled:opacity-40 ${
                inviteTargetType === 'relative'
                  ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)]'
                  : 'border-[var(--line)]'
              }`}
            >
              {locale === 'ar' ? 'حد بثق فيه' : 'Trusted relative'}
            </button>
            <button
              type="button"
              disabled={!canAddDoctor}
              onClick={() => setInviteTargetType('doctor')}
              className={`flex-1 min-h-[48px] rounded-[12px] border text-sm font-medium cursor-pointer disabled:opacity-40 ${
                inviteTargetType === 'doctor'
                  ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)]'
                  : 'border-[var(--line)]'
              }`}
            >
              {locale === 'ar' ? 'دكتور' : 'Doctor'}
            </button>
          </div>

          {inviteTargetType === 'relative' ? (
            <div className="space-y-3">
              <label className="block text-sm font-medium">
                {locale === 'ar' ? 'صلة القرابة' : 'Relationship'}
              </label>
              <select
                value={inviteRelation}
                onChange={(e) => setInviteRelation(e.target.value)}
                className="w-full min-h-[48px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg)]"
              >
                <option value="spouse">{locale === 'ar' ? 'زوج / زوجة' : 'Spouse'}</option>
                <option value="parent">{locale === 'ar' ? 'أب / أم' : 'Parent'}</option>
                <option value="sibling">{locale === 'ar' ? 'أخ / أخت' : 'Sibling'}</option>
                <option value="friend">{locale === 'ar' ? 'صديق مقرب' : 'Close friend'}</option>
              </select>
              <ConsentToggle
                label={locale === 'ar' ? 'يوصله تنبيه لو احتجت مساعدة' : 'Receive urgent safety alerts'}
                checked={invitePerms.receiveAlerts}
                onChange={(v) => setInvitePerms((p) => ({ ...p, receiveAlerts: v }))}
              />
              <ConsentToggle
                label={locale === 'ar' ? 'يقدر يبعت رأيه لدكتوري قبل الميعاد' : 'Send pre-session reports to doctor'}
                checked={invitePerms.submitReports}
                onChange={(v) => setInvitePerms((p) => ({ ...p, submitReports: v }))}
              />
            </div>
          ) : (
            <p className="text-sm text-[var(--ink-2)] leading-relaxed">
              {locale === 'ar'
                ? 'الدكتور هيشوف إجاباتك وملخص كلامك (لو وافقت) ويقدر يحدد ميعاد جلستك الجاية.'
                : 'Your doctor will see your check-ins and summaries (per your consent settings) and schedule visits.'}
            </p>
          )}

          <Button
            variant="primary"
            className="w-full"
            onClick={async () => {
              const inv = await createInviteCode({
                creatorUid: subject.uid,
                creatorName: profile.displayName,
                creatorRole: 'subject',
                targetType: inviteTargetType,
                relation: inviteTargetType === 'doctor' ? 'doctor' : inviteRelation,
                permissions:
                  inviteTargetType === 'doctor'
                    ? { receiveAlerts: true, submitReports: false, viewReportContentBySubject: false }
                    : invitePerms,
              });
              setCreatedInvite(inv);
              setSubMode('invite_created');
              await onReload();
            }}
          >
            {locale === 'ar' ? 'اعمل كود الدعوة' : 'Generate invite code'}
          </Button>
        </Card>
      </div>
    );
  }

  if (subMode === 'invite_created' && createdInvite) {
    const shareUrl = `${window.location.origin}/?invite=${createdInvite.code}`;
    return (
      <div className="max-w-md mx-auto space-y-5 text-center">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSubMode('main')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <h2 className="text-xl font-bold">{locale === 'ar' ? 'ابعت الدعوة' : 'Share invite'}</h2>
          <div className="w-11" />
        </div>

        <Card className="space-y-5 flex flex-col items-center">
          <div className="p-4 rounded-[16px] bg-white">
            <QRCodeSVG value={shareUrl} size={160} />
          </div>
          <div className="font-code text-3xl font-bold tracking-[0.25em] text-[var(--primary)]" dir="ltr">
            {createdInvite.code}
          </div>
          <p className="text-xs text-[var(--mute)]">
            {locale === 'ar' ? 'الكود صالح لمدة ٣ أيام · استخدام واحد' : 'Valid for 72 hours · Single-use'}
          </p>
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => {
              navigator.clipboard?.writeText(shareUrl);
              setCopiedInvite(true);
              setTimeout(() => setCopiedInvite(false), 2000);
            }}
          >
            <Copy className="w-4 h-4" strokeWidth={1.75} />
            <span>{copiedInvite ? (locale === 'ar' ? 'تم النسخ ✓' : 'Copied ✓') : locale === 'ar' ? 'انسخ رابط الدعوة' : 'Copy invite link'}</span>
          </Button>
        </Card>
      </div>
    );
  }

  if (subMode === 'person_detail' && selectedPerson) {
    return (
      <div className="max-w-lg mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSubMode('main')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <div>
            <h2 className="text-2xl font-bold">{selectedPerson.memberName}</h2>
            <p className="text-sm text-[var(--mute)]">{selectedPerson.relation}</p>
          </div>
        </div>

        <Card className="space-y-2">
          {selectedPerson.type === 'relative' ? (
            <>
              <ConsentToggle
                label={locale === 'ar' ? 'يوصله تنبيه خطر' : 'Receive urgent safety alerts'}
                checked={selectedPerson.permissions.receiveAlerts}
                onChange={async (v) => {
                  const next = { ...selectedPerson.permissions, receiveAlerts: v };
                  await updateLinkPermissions(selectedPerson.id, next);
                  setSelectedPerson({ ...selectedPerson, permissions: next });
                  await onReload();
                }}
              />
              <ConsentToggle
                label={locale === 'ar' ? 'يبعت تقرير قبل الميعاد للدكتور' : 'Submit pre-session observer reports'}
                checked={selectedPerson.permissions.submitReports}
                onChange={async (v) => {
                  const next = { ...selectedPerson.permissions, submitReports: v };
                  await updateLinkPermissions(selectedPerson.id, next);
                  setSelectedPerson({ ...selectedPerson, permissions: next });
                  await onReload();
                }}
              />
            </>
          ) : (
            <ConsentToggle
              label={locale === 'ar' ? 'الدكتور يشوف ملخص كلامي الحر' : 'Doctor can see free-chat summaries'}
              checked={subject.consent.shareChatWithDoctor}
              onChange={async (v) => {
                await updateSubjectConsent(subject.uid, { ...subject.consent, shareChatWithDoctor: v });
                await onReload();
              }}
            />
          )}
        </Card>

        <Button
          variant="ghost"
          className="w-full text-[var(--danger)]"
          onClick={async () => {
            await revokeLink(selectedPerson.id, subject.uid, subject.uid);
            setSubMode('main');
            showToast(locale === 'ar' ? 'تمت الإزالة من دايرتك' : 'Removed from your circle');
            await onReload();
          }}
        >
          {locale === 'ar' ? 'شيله من دايرتي' : 'Remove from my circle'}
        </Button>
      </div>
    );
  }

  // ─── Sub-screens: Privacy & Delete Account (S32-S33) ──────────────────────
  if (subMode === 'privacy') {
    const updateConsentField = async (patch: Partial<SubjectConsent>) => {
      await updateSubjectConsent(subject.uid, { ...subject.consent, ...patch });
      showToast(locale === 'ar' ? 'تم حفظ الإعدادات' : 'Preferences updated');
      await onReload();
    };
    return (
      <div className="max-w-lg mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSubMode('main')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <h2 className="text-2xl font-bold">{locale === 'ar' ? 'مين بيشوف إيه' : 'Privacy & Consents'}</h2>
        </div>

        <Card>
          <ConsentToggle
            label={locale === 'ar' ? 'مشاركة المتابعة اليومية مع دكتوري' : 'Share daily check-ins with my doctor'}
            checked={subject.consent.shareWithDoctor}
            onChange={(v) => updateConsentField({ shareWithDoctor: v })}
          />
          <ConsentToggle
            label={locale === 'ar' ? 'مشاركة ملخص الشات الحر مع دكتوري' : 'Share free-talk summary with my doctor'}
            checked={subject.consent.shareChatWithDoctor}
            onChange={(v) => updateConsentField({ shareChatWithDoctor: v })}
          />
          <ConsentToggle
            label={locale === 'ar' ? 'تنبيه الأقارب في الحالات الحرجة' : 'Alert trusted relatives in urgent danger'}
            checked={subject.consent.alertTrustedContact}
            onChange={(v) => updateConsentField({ alertTrustedContact: v })}
          />
          <ConsentToggle
            label={locale === 'ar' ? 'السماح للأقارب بإرسال تقرير قبل الجلسة' : 'Allow relatives to send pre-session reports'}
            checked={subject.consent.allowRelativeReports}
            onChange={(v) => updateConsentField({ allowRelativeReports: v })}
          />
        </Card>

        <Button
          variant="secondary"
          className="w-full"
          onClick={() => {
            const payload = JSON.stringify({ profile, subject, checkins }, null, 2);
            const blob = new Blob([payload], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `itmen-data-${todayId}.json`;
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          <Download className="w-4 h-4" strokeWidth={1.75} />
          <span>{locale === 'ar' ? 'نزّل نسخة من بياناتي' : 'Export my data (JSON)'}</span>
        </Button>

        <p className="text-xs text-center text-[var(--mute)]">
          {locale === 'ar'
            ? `آخر تحديث للموافقة: نسخة ${subject.consent.version}`
            : `Consent version: v${subject.consent.version}`}
        </p>
      </div>
    );
  }

  if (subMode === 'delete_account') {
    const requiredWord = locale === 'ar' ? 'احذف' : 'DELETE';
    return (
      <div className="max-w-lg mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSubMode('main')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <h2 className="text-2xl font-bold text-[var(--danger)]">
            {locale === 'ar' ? 'حذف الحساب' : 'Delete Account'}
          </h2>
        </div>

        <Card className="space-y-3 border-[var(--danger)]/30">
          <p className="text-sm text-[var(--ink-2)] leading-relaxed">
            {locale === 'ar'
              ? 'حذف الحساب إجراء نهائي: سيتم مسح متابعتك اليومية وفك الارتباط مع الطبيب والأقارب.'
              : 'Deleting your account is irreversible and removes your check-ins and care-circle links.'}
          </p>
          <label className="block text-sm font-medium">
            {locale === 'ar' ? `اكتب "${requiredWord}" للتأكيد:` : `Type "${requiredWord}" to confirm:`}
          </label>
          <input
            type="text"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            className="w-full min-h-[48px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--bg)]"
          />
          <Button
            variant="danger"
            className="w-full"
            disabled={deleteConfirmText.trim() !== requiredWord}
            onClick={async () => {
              await deleteMyAccountData(profile.uid);
              await onSignOut();
            }}
          >
            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
            <span>{locale === 'ar' ? 'احذف حسابي نهائيًا' : 'Delete my account permanently'}</span>
          </Button>
        </Card>
      </div>
    );
  }

  // ─── Main Tabs (Home / Trends / Circle / Settings) ─────────────────────────
  return (
    <div className="pb-20 space-y-6">
      {toastMsg && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-full bg-[var(--ink)] text-[var(--surface)] text-sm font-medium">
          {toastMsg}
        </div>
      )}

      {/* TAB: HOME (S09 / S10) */}
      {tab === 'home' && (
        <div className="space-y-6">
          {linksAsMember.filter((l) => l.type === 'relative' && l.status === 'active').length > 0 && (
            <div className="inline-flex p-1 rounded-[14px] bg-[var(--surface)] border border-[var(--line)]">
              <button
                type="button"
                onClick={() => setHomeSegment('mine')}
                className={`px-4 py-2 rounded-[10px] text-sm font-medium cursor-pointer ${
                  homeSegment === 'mine'
                    ? 'bg-[var(--primary)] text-white'
                    : 'text-[var(--ink-2)]'
                }`}
              >
                {t(locale, 'S09_segmentMine')}
              </button>
              <button
                type="button"
                onClick={() => setHomeSegment('supporting')}
                className={`px-4 py-2 rounded-[10px] text-sm font-medium cursor-pointer ${
                  homeSegment === 'supporting'
                    ? 'bg-[var(--primary)] text-white'
                    : 'text-[var(--ink-2)]'
                }`}
              >
                {t(locale, 'S09_segmentSupporting')}
              </button>
            </div>
          )}

          {homeSegment === 'supporting' ? (
            <RelativePortal
              uid={profile.uid}
              displayName={profile.displayName}
              locale={locale}
              dialect={profile.dialect}
              country={profile.country}
              platformConfig={platformConfig}
              supportingLinks={linksAsMember}
              relativeAlerts={relativeAlerts}
              onReload={onReload}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-5">
                {/* Today Check-in Card */}
                <Card className="space-y-4">
                  <div className="space-y-1">
                    <p className="text-sm text-[var(--mute)]">
                      {locale === 'ar' ? `أهلًا يا ${profile.displayName}` : `Hello, ${profile.displayName}`}
                    </p>
                    <h2 className="text-2xl font-bold">
                      {doneToday ? t(locale, 'S09_doneTitle') : t(locale, 'S09_readyTitle')}
                    </h2>
                    {!doneToday && (
                      <p className="text-sm text-[var(--ink-2)]">{t(locale, 'S09_readySub')}</p>
                    )}
                  </div>

                  {!doneToday ? (
                    <Button variant="primary" className="w-full sm:w-auto" onClick={startCheckin}>
                      {t(locale, 'S09_startCheckin')}
                    </Button>
                  ) : (
                    <div className="flex flex-wrap gap-3">
                      <Button variant="secondary" onClick={() => setSubMode('chat')}>
                        <MessageCircle className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.75} />
                        <span>{t(locale, 'S09_talkMore')}</span>
                      </Button>
                      <Button variant="ghost" onClick={startCheckin}>
                        {locale === 'ar' ? 'تحديث إجابات النهارده' : 'Update today’s check-in'}
                      </Button>
                    </div>
                  )}
                </Card>

                {/* Next Appointment Card */}
                {subject.nextAppointmentAt && (
                  <Card className="flex items-center gap-4">
                    <div className="w-11 h-11 rounded-[12px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center shrink-0">
                      <Calendar className="w-5 h-5" strokeWidth={1.75} />
                    </div>
                    <div>
                      <div className="text-xs text-[var(--mute)]">{t(locale, 'S09_nextAppt')}</div>
                      <div className="font-semibold text-[16px] tabular-nums">
                        {new Date(subject.nextAppointmentAt).toLocaleDateString(
                          locale === 'ar' ? 'ar-EG' : 'en-US',
                          { weekday: 'long', month: 'short', day: 'numeric' }
                        )}
                        {activeDoctor ? ` · د. ${activeDoctor.memberName}` : ''}
                      </div>
                    </div>
                  </Card>
                )}

                {/* Pending Link Confirmations (S25) */}
                {pendingLinks.map((pl) => (
                  <Card key={pl.id} className="border-[var(--warm)] space-y-3">
                    <div className="text-sm font-semibold">
                      {locale === 'ar'
                        ? `${pl.memberName} قبل دعوتك — ده الشخص الصح؟`
                        : `${pl.memberName} accepted your invite — confirm this person?`}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="primary"
                        className="flex-1"
                        onClick={async () => {
                          await confirmLinkInvite(subject.uid, pl, true);
                          showToast(locale === 'ar' ? `${pl.memberName} بقى في دايرتك` : `${pl.memberName} added`);
                          await onReload();
                        }}
                      >
                        {locale === 'ar' ? 'أيوه، أكّد' : 'Yes, confirm'}
                      </Button>
                      <Button
                        variant="secondary"
                        className="flex-1"
                        onClick={async () => {
                          await confirmLinkInvite(subject.uid, pl, false);
                          await onReload();
                        }}
                      >
                        {locale === 'ar' ? 'لأ، ارفض' : 'Decline'}
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>

              <div className="lg:col-span-5 space-y-5">
                {/* Mini 7-day mood trend */}
                <Card className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-[16px]">{t(locale, 'S11_mood')} · 7d</h3>
                    <button
                      type="button"
                      onClick={() => setTab('trends')}
                      className="text-sm text-[var(--primary)] font-medium cursor-pointer"
                    >
                      {locale === 'ar' ? 'التفاصيل' : 'Details'}
                    </button>
                  </div>
                  {chartData.length < 2 ? (
                    <p className="text-sm text-[var(--mute)] py-4">{t(locale, 'S11_empty')}</p>
                  ) : (
                    <div className="h-36 w-full" dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={chartData}>
                          <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--mute)' }} />
                          <YAxis domain={[0, 10]} hide />
                          <Tooltip />
                          <Area
                            type="monotone"
                            dataKey="mood"
                            stroke="var(--primary)"
                            fill="var(--primary-soft)"
                            strokeWidth={2}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </Card>

                {/* Care Circle strip */}
                <Card className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-[16px]">{t(locale, 'S09_circleTitle')}</h3>
                    <button
                      type="button"
                      onClick={() => setTab('circle')}
                      className="text-sm text-[var(--primary)] font-medium cursor-pointer"
                    >
                      {t(locale, 'S09_addCircle')}
                    </button>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap">
                    {activeDoctor && (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] text-sm font-medium">
                        <span>د. {activeDoctor.memberName}</span>
                      </div>
                    )}
                    {activeRelatives.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--bg)] border border-[var(--line)] text-sm"
                      >
                        <span>{r.memberName}</span>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setTab('circle');
                        setSubMode('add_circle');
                      }}
                      className="w-9 h-9 rounded-full border border-dashed border-[var(--primary)] text-[var(--primary)] flex items-center justify-center cursor-pointer"
                      aria-label={t(locale, 'S09_addCircle')}
                    >
                      <Plus className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>
                </Card>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: TRENDS (S11) */}
      {tab === 'trends' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <h2 className="text-2xl font-bold">{t(locale, 'S11_title')}</h2>
            <div className="inline-flex p-1 rounded-[12px] bg-[var(--surface)] border border-[var(--line)]">
              {([7, 30, 90] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setTrendRange(r)}
                  className={`px-3.5 py-1.5 rounded-[8px] text-sm font-medium tabular-nums cursor-pointer ${
                    trendRange === r ? 'bg-[var(--primary)] text-white' : 'text-[var(--ink-2)]'
                  }`}
                >
                  {r} {locale === 'ar' ? 'يوم' : 'd'}
                </button>
              ))}
            </div>
          </div>

          {chartData.length < 2 ? (
            <Card className="py-12 text-center text-[var(--ink-2)]">{t(locale, 'S11_empty')}</Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <Card className="space-y-3">
                <h3 className="font-semibold">{t(locale, 'S11_mood')}</h3>
                <div className="h-52" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <XAxis dataKey="date" tick={{ fontSize: 12, fill: 'var(--mute)' }} />
                      <YAxis domain={[0, 10]} tick={{ fontSize: 12, fill: 'var(--mute)' }} />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="mood"
                        stroke="var(--primary)"
                        fill="var(--primary-soft)"
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <Card className="space-y-3">
                <h3 className="font-semibold">{t(locale, 'S11_sleep')}</h3>
                <div className="h-52" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <XAxis dataKey="date" tick={{ fontSize: 12, fill: 'var(--mute)' }} />
                      <YAxis domain={[0, 14]} tick={{ fontSize: 12, fill: 'var(--mute)' }} />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="sleep"
                        stroke="var(--warm)"
                        fill="var(--warm)"
                        fillOpacity={0.18}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* TAB: CIRCLE (S22) */}
      {tab === 'circle' && (
        <div className="max-w-2xl mx-auto space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-2xl font-bold">{t(locale, 'S22_title')}</h2>
            <Button variant="primary" onClick={() => setSubMode('add_circle')}>
              <UserPlus className="w-4 h-4" strokeWidth={1.75} />
              <span>{t(locale, 'S22_addRelative')}</span>
            </Button>
          </div>

          {/* Join by Invite Code */}
          <Card className="space-y-3">
            <div className="text-sm font-medium">{t(locale, 'S22_enterCode')}</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => {
                  setJoinCodeInput(e.target.value.toUpperCase());
                  setJoinError('');
                  setJoinSuccess('');
                }}
                maxLength={12}
                placeholder="ABC123"
                dir="ltr"
                className="flex-1 min-h-[48px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] font-code uppercase"
              />
              <Button
                variant="secondary"
                disabled={joinCodeInput.trim().length < 6}
                onClick={async () => {
                  try {
                    const inv = await acceptInviteCode({
                      code: joinCodeInput,
                      acceptorUid: profile.uid,
                      acceptorName: profile.displayName,
                    });
                    setJoinCodeInput('');
                    setJoinSuccess(
                      locale === 'ar'
                        ? `تم قبول دعوة ${inv.creatorName} بنجاح`
                        : `Accepted invite from ${inv.creatorName}`
                    );
                    await onReload();
                  } catch (e) {
                    setJoinError(e instanceof Error ? e.message : 'Invalid code');
                  }
                }}
              >
                {locale === 'ar' ? 'تأكيد' : 'Join'}
              </Button>
            </div>
            {joinError && <p className="text-xs text-[var(--danger)]">{joinError}</p>}
            {joinSuccess && <p className="text-xs text-[var(--primary)]">{joinSuccess}</p>}
          </Card>

          {/* Doctor Section */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-[var(--mute)]">{t(locale, 'S22_myDoctor')}</h3>
            {activeDoctor ? (
              <Card
                onClick={() => {
                  setSelectedPerson(activeDoctor);
                  setSubMode('person_detail');
                }}
                className="flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center font-bold">
                    د
                  </div>
                  <div>
                    <div className="font-semibold">د. {activeDoctor.memberName}</div>
                    <div className="text-xs text-[var(--mute)]">
                      {locale === 'ar' ? 'متصل' : 'Connected'}
                    </div>
                  </div>
                </div>
                <span className="text-sm text-[var(--primary)]">{locale === 'ar' ? 'إدارة' : 'Manage'}</span>
              </Card>
            ) : (
              <Card
                onClick={() => {
                  setInviteTargetType('doctor');
                  setSubMode('add_circle');
                }}
                className="text-center py-6 text-[var(--primary)] font-medium"
              >
                + {t(locale, 'S22_addDoctor')}
              </Card>
            )}
          </div>

          {/* Relatives Section */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-[var(--mute)]">{t(locale, 'S22_relatives')}</h3>
            {activeRelatives.map((rel) => (
              <Card
                key={rel.id}
                onClick={() => {
                  setSelectedPerson(rel);
                  setSubMode('person_detail');
                }}
                className="flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center font-bold">
                    {rel.memberName.slice(0, 1)}
                  </div>
                  <div>
                    <div className="font-semibold">{rel.memberName}</div>
                    <div className="text-xs text-[var(--mute)]">
                      {rel.relation} · {locale === 'ar' ? 'متصل' : 'Connected'}
                    </div>
                  </div>
                </div>
                <span className="text-sm text-[var(--primary)]">{locale === 'ar' ? 'إدارة' : 'Manage'}</span>
              </Card>
            ))}
          </div>

          <p className="text-xs text-[var(--mute)] text-center">{t(locale, 'S22_info')}</p>
        </div>
      )}

      {/* TAB: SETTINGS (S31) */}
      {tab === 'settings' && (
        <div className="max-w-lg mx-auto space-y-4">
          <h2 className="text-2xl font-bold">{t(locale, 'tabSettings')}</h2>
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="font-medium">{locale === 'ar' ? 'اللغة / Language' : 'Language / اللغة'}</span>
              <Button
                variant="secondary"
                onClick={() =>
                  onUpdateProfile({
                    locale: locale === 'ar' ? 'en' : 'ar',
                    dialect: locale === 'ar' ? 'english' : 'egyptian',
                  })
                }
              >
                {locale === 'ar' ? 'English' : 'العربية'}
              </Button>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-[var(--line)]">
              <span className="font-medium">{locale === 'ar' ? 'طريقة كلام المساعد' : 'Agent Dialect'}</span>
              <select
                value={profile.dialect}
                onChange={(e) => onUpdateProfile({ dialect: e.target.value as Dialect })}
                className="min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
              >
                <option value="egyptian">مصري</option>
                <option value="gulf">خليجي</option>
                <option value="msa">عربي فصحى</option>
                <option value="english">English</option>
              </select>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-[var(--line)]">
              <span className="font-medium">{locale === 'ar' ? 'المظهر' : 'Theme'}</span>
              <Button
                variant="secondary"
                onClick={() =>
                  onUpdateProfile({ theme: profile.theme === 'dark' ? 'light' : 'dark' })
                }
              >
                {profile.theme === 'dark'
                  ? locale === 'ar'
                    ? 'فاتح'
                    : 'Light'
                  : locale === 'ar'
                  ? 'داكن'
                  : 'Dark'}
              </Button>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-[var(--line)]">
              <span className="font-medium">{locale === 'ar' ? 'البلد' : 'Country'}</span>
              <select
                value={profile.country}
                onChange={(e) => onUpdateProfile({ country: e.target.value as CountryCode })}
                className="min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
              >
                <option value="EG">مصر (EG)</option>
                <option value="AE">الإمارات (AE)</option>
                <option value="SA">السعودية (SA)</option>
              </select>
            </div>
          </Card>

          <Card className="p-0 overflow-hidden">
            <button
              type="button"
              onClick={() => setSubMode('privacy')}
              className="w-full px-5 py-4 flex items-center justify-between hover:bg-[var(--primary-soft)]/30 cursor-pointer border-b border-[var(--line)]"
            >
              <span className="flex items-center gap-3 font-medium">
                <Shield className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                <span>{locale === 'ar' ? 'الخصوصية والموافقات' : 'Privacy & Consents'}</span>
              </span>
              <BackIcon locale={locale === 'ar' ? 'en' : 'ar'} />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="w-full px-5 py-4 flex items-center justify-between hover:bg-[var(--primary-soft)]/30 cursor-pointer border-b border-[var(--line)] text-start"
            >
              <span className="font-medium">{locale === 'ar' ? 'تسجيل خروج' : 'Sign out'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSubMode('delete_account')}
              className="w-full px-5 py-4 flex items-center justify-between hover:bg-[var(--danger)]/10 cursor-pointer text-[var(--danger)]"
            >
              <span className="font-medium">{locale === 'ar' ? 'حذف الحساب' : 'Delete account'}</span>
            </button>
          </Card>
        </div>
      )}

      {/* C02 BottomNav (mobile/tablet thumb zone + clean bottom anchor) */}
      <nav
        className="fixed bottom-0 inset-x-0 z-30 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--line)]"
        aria-label="Primary navigation"
      >
        <div className="max-w-2xl mx-auto grid grid-cols-4 h-16">
          {[
            { id: 'home' as PatientTab, label: t(locale, 'tabHome'), icon: Home },
            { id: 'trends' as PatientTab, label: t(locale, 'tabTrends'), icon: TrendingUp },
            { id: 'circle' as PatientTab, label: t(locale, 'tabCircle'), icon: Users, badge: pendingLinks.length > 0 },
            { id: 'settings' as PatientTab, label: t(locale, 'tabSettings'), icon: Settings },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setSubMode('main');
                }}
                className={`relative flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                  active ? 'text-[var(--primary)] font-semibold' : 'text-[var(--mute)]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.2 : 1.75} />
                <span className="text-[11px]">{item.label}</span>
                {item.badge && (
                  <span className="absolute top-2.5 ms-5 w-2 h-2 rounded-full bg-[var(--warm)]" />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
