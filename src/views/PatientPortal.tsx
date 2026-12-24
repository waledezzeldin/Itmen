import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { HabitsCalendar, MoodTrendChart, SleepBarsChart, WhatHelpsCard } from '../components/PatientTrendCharts';
import { QuestionnaireFlow } from '../components/QuestionnaireFlow';
import { UserAvatar } from '../components/UserAvatar';
import { ProfilePhotoUploader } from '../components/ProfilePhotoUploader';
import { raiseAlert } from '../lib/alerts';
import { notifyEvent } from '../lib/notifications';
import { dueQuestionnaires, hasSelfHarmItem, QUESTIONNAIRES } from '../shared/questionnaires';
import { QRCodeSVG } from 'qrcode.react';
import {
  Calendar,
  Check,
  Clock,
  Copy,
  CreditCard,
  Download,
  HeartHandshake,
  Home,
  Moon,
  Palette,
  Sparkles,
  Sun,
  MessageCircle,
  Plus,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { BUNDLED_SAFETY_CONFIG, DAILY_CHAT_CAP } from '../shared/safetyConfig';
import { labelArFor, nextSafetyStep, promptArFor, QuestionDef, SAFETY_ACTIVE_OPTIONS, selectQuestions } from '../shared/questionBank';
import { assessRiskRules, combineRisk, scoreAssessment } from '../shared/riskEngine';
import { evaluatePatientEntitlement } from '../shared/subscription';
import { byForm, t } from '../shared/i18n';
import {
  CareInvite,
  CareLink,
  ChatMessage,
  CheckinAnswer,
  CountryCode,
  DailyCheckin,
  DailyMedicationLog,
  Dialect,
  DoctorRole,
  LinkPermissions,
  Locale,
  Medication,
  MedicationMissedReason,
  PatientSubscription,
  PaymentMethod,
  AddressForm,
  PaymentRecord,
  AlertDispatchResult,
  PlatformConfig,
  QuestionnaireId,
  QuestionnaireResult,
  RelativeAlertNotice,
  RiskLevel,
  SubjectConsent,
  SubjectRecord,
  SubscriptionPlan,
  UserProfile,
} from '../shared/types';
import {
  addDaysToDateId,
  buildLogEntry,
  formatDose,
  localDateId,
  MISSED_REASON_LABELS,
  resolveEffectiveMedicationForDate,
  summarizeAllMedicationsAdherence,
} from '../shared/medications';
import {
  calculateDoctorUpgradePricing,
  calculateMultiDoctorPricing,
  DOCTOR_ROLE_LABELS,
  DOCTOR_ROLES,
  evaluateDoctorSlotAccess,
  getDoctorRoleLabel,
  resolveDoctorRole,
} from '../shared/careTeam';
import {
  acceptInviteCode,
  addChatMessage,
  confirmLinkInvite,
  createAlertAndNotifyRelatives,
  createInviteCode,
  deleteMyAccountData,
  getInviteByCode,
  getMySubscription,
  listMedicationLogs,
  listMedications,
  listQuestionnaires,
  listMyPayments,
  listSubscriptionPlans,
  listVerifiedDoctorPhotos,
  reassignDoctorRole,
  revokeLink,
  saveDailyCheckin,
  saveQuestionnaireResult,
  submitPatientPaymentRequest,
  todayDateId,
  updateLinkPermissions,
  updateSubjectConsent,
  upsertMedicationLogEntries,
} from '../lib/repository';
import { PatientMedicationsCard } from '../components/PatientMedicationsCard';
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
import { PWAInstallButton } from '../components/PWAInstallButton';
import { RelativePortal } from './RelativeViews';

type PatientTab = 'home' | 'trends' | 'circle' | 'settings';
type SubMode =
  | 'main'
  | 'checkin'
  | 'checkin_done'
  | 'questionnaire'
  | 'chat'
  | 'add_circle'
  | 'invite_created'
  | 'person_detail'
  | 'subscription'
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
  isAdmin = false,
  doctorActivePatientsCount = 0,
  supportingSignal = 0,
  onTriggerSafety,
  onReload,
  onUpdateProfile,
  onPhotoChanged,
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
  isAdmin?: boolean;
  doctorActivePatientsCount?: number;
  supportingSignal?: number;
  onTriggerSafety: (dispatch?: Promise<AlertDispatchResult>) => void;
  onReload: () => Promise<void>;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onPhotoChanged?: (nextUrl: string | null) => void;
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
  const [missedMedIdsDraft, setMissedMedIdsDraft] = useState<string[]>([]);
  const [missedMedReasonsDraft, setMissedMedReasonsDraft] = useState<
    Record<string, MedicationMissedReason>
  >({});

  // Medications & Adherence Logs state
  const [medications, setMedications] = useState<Medication[]>([]);
  const [medicationLogs, setMedicationLogs] = useState<DailyMedicationLog[]>([]);

  const loadMedicationsData = useCallback(async () => {
    try {
      const [meds, logs] = await Promise.all([
        listMedications(subject.uid).catch(() => []),
        listMedicationLogs(subject.uid, 30).catch(() => []),
      ]);
      setMedications(meds);
      setMedicationLogs(logs);
    } catch {
      // Ignore quietly when offline
    }
  }, [subject.uid]);

  useEffect(() => {
    loadMedicationsData();
  }, [loadMedicationsData]);

  // Periodic questionnaires (PHQ-9 / GAD-7) — results are for the doctor, never shown here.
  const [questionnaires, setQuestionnaires] = useState<QuestionnaireResult[]>([]);
  const [activeQuestionnaire, setActiveQuestionnaire] = useState<QuestionnaireId | null>(null);
  const [submittingQuestionnaire, setSubmittingQuestionnaire] = useState(false);
  const loadQuestionnaires = useCallback(async () => {
    const rows = await listQuestionnaires(subject.uid, 30).catch(() => [] as QuestionnaireResult[]);
    setQuestionnaires(rows ?? []);
  }, [subject.uid]);
  useEffect(() => {
    loadQuestionnaires();
  }, [loadQuestionnaires]);

  // Verified doctors' uploaded photos (publicly readable by verified users per Firestore rules)
  const [doctorPhotoMap, setDoctorPhotoMap] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    listVerifiedDoctorPhotos().then((map) => {
      if (!cancelled) setDoctorPhotoMap(map);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Chat state
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const [pendingClarification, setPendingClarification] = useState(false);

  // Circle & Invites state
  const [inviteTargetType, setInviteTargetType] = useState<'doctor' | 'relative'>('relative');
  const [inviteRelation, setInviteRelation] = useState('family');
  const [inviteDoctorRole, setInviteDoctorRole] = useState<DoctorRole>('psychiatrist');
  const [updatingDoctorRole, setUpdatingDoctorRole] = useState(false);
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

  // Settings / Delete / Billing state
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [billingPlans, setBillingPlans] = useState<SubscriptionPlan[]>([]);
  const [mySubscription, setMySubscription] = useState<PatientSubscription | null>(null);
  const [myPayments, setMyPayments] = useState<PaymentRecord[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [payMethod, setPayMethod] = useState<Exclude<PaymentMethod, 'admin_manual'>>('instapay');
  const [payReference, setPayReference] = useState('');
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [upgradeDoctorTarget, setUpgradeDoctorTarget] = useState<number>(2);
  const [upgradeModeActive, setUpgradeModeActive] = useState<boolean>(false);
  const [pendingUpgradeInviteCode, setPendingUpgradeInviteCode] = useState<string>('');
  const [planDoctorCount, setPlanDoctorCount] = useState<number>(1);

  const loadBilling = useCallback(async () => {
    try {
      const [allPlans, sub, pays] = await Promise.all([
        listSubscriptionPlans(),
        getMySubscription(profile.uid),
        listMyPayments(profile.uid),
      ]);
      const activePlans = allPlans.filter((p) => p.isActive);
      const countryMatched = activePlans.filter(
        (p) => p.country === 'ALL' || p.country === profile.country
      );
      const visiblePlans = countryMatched.length > 0 ? countryMatched : activePlans;
      setBillingPlans(visiblePlans);
      setMySubscription(sub);
      setMyPayments(pays);
      if (!selectedPlanId && visiblePlans.length > 0) {
        setSelectedPlanId(visiblePlans[0].id);
      }
    } catch {
      // Non-blocking: safety and follow-up always work
    }
  }, [profile.uid, profile.country, selectedPlanId]);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  useEffect(() => {
    if (supportingSignal > 0) {
      setTab('home');
      setSubMode('main');
      setHomeSegment('supporting');
    }
  }, [supportingSignal]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3000);
  };

  const todayId = todayDateId();
  const doneToday = checkins.some((c) => c.date === todayId && !c.missed);
  const activeDoctors = linksAsSubject.filter((l) => l.type === 'doctor' && l.status === 'active');
  const activeDoctor = activeDoctors.find((l) => resolveDoctorRole(l) === 'psychiatrist') || activeDoctors[0];
  const hasActivePrescriber = activeDoctors.some((l) => resolveDoctorRole(l) === 'psychiatrist');
  const activeRelatives = linksAsSubject.filter((l) => l.type === 'relative' && l.status === 'active');
  const pendingLinks = linksAsSubject.filter((l) => l.status === 'pending');
  const openRelativeNotices = relativeAlerts.filter((n) => n.status === 'sent');

  const isSubscriptionActiveNow =
    mySubscription?.status === 'active' && Date.parse(mySubscription.expiresAt) > Date.now();

  const doctorSlotAccess = useMemo(
    () =>
      evaluateDoctorSlotAccess({
        activeDoctorCount: activeDoctors.length,
        hasActiveSubscription: isSubscriptionActiveNow,
        subscriptionDoctorSlots: mySubscription?.doctorSlots,
      }),
    [activeDoctors.length, isSubscriptionActiveNow, mySubscription?.doctorSlots]
  );

  const routeToDoctorUpgrade = (reasonInviteCode?: string) => {
    if (doctorSlotAccess.atHardLimit) {
      showToast(
        locale === 'ar'
          ? 'وصلت للحد الأقصى (10 أطباء/معالجين)'
          : 'Maximum of 10 doctors/therapists reached'
      );
      return;
    }
    if (reasonInviteCode) setPendingUpgradeInviteCode(reasonInviteCode);
    const suggested = doctorSlotAccess.suggestedTargetSlots;
    setUpgradeDoctorTarget(suggested);
    setPlanDoctorCount(suggested);
    if (isSubscriptionActiveNow && mySubscription) {
      setSelectedPlanId(mySubscription.planId);
      setUpgradeModeActive(true);
    } else {
      setUpgradeModeActive(false);
    }
    showToast(
      isSubscriptionActiveNow
        ? locale === 'ar'
          ? `باقتك الحالية تشمل ${doctorSlotAccess.allowedSlots} طبيب فقط — قم بالترقية ودفع الفرق لإضافة الطبيب رقم ${suggested}`
          : `Your active plan includes ${doctorSlotAccess.allowedSlots} doctor slot(s) — pay the difference to add doctor #${suggested}`
        : locale === 'ar'
        ? `لإضافة أكثر من طبيب، اختر باقة لـ ${suggested} أطباء`
        : `To add more than one doctor, choose a plan for ${suggested} doctors`
    );
    setSubMode('subscription');
  };

  const entitlement = useMemo(
    () =>
      evaluatePatientEntitlement({
        profile,
        platformConfig,
        subscription: mySubscription,
        payments: myPayments,
        doctorActivePatientsCount,
        isAdmin,
      }),
    [profile, platformConfig, mySubscription, myPayments, doctorActivePatientsCount, isAdmin]
  );

  // Relatives use the same client UI, but relative tools (invite code, pre-visit
  // report, safety alerts) never need a subscription. A user who only supports
  // someone and has no tracking of their own is treated as "supporter only":
  // no trial countdown, no subscription gate, and Home opens on their relatives.
  const isSupporter = linksAsMember.some((l) => l.type === 'relative' && l.status === 'active');
  const hasOwnTracking = checkins.some((c) => !c.missed);
  const supporterOnly = isSupporter && !hasOwnTracking;

  useEffect(() => {
    if (isSupporter && (supporterOnly || entitlement.requiresSubscription)) {
      setHomeSegment('supporting');
    }
    // Runs only when supporter status first appears; afterwards the user's own toggle wins.
  }, [isSupporter]);

  const openGatedFeature = (target: () => void) => {
    if (entitlement.requiresSubscription) {
      showToast(
        locale === 'ar'
          ? byForm('انتهت الفترة التجريبية — اختر باقة للمتابعة', 'انتهت الفترة التجريبية — اختاري باقة للمتابعة')
          : 'Free trial ended — please subscribe to continue'
      );
      setSubMode('subscription');
      return;
    }
    target();
  };

  const knownNames = useMemo(
    () => [
      profile.displayName,
      ...linksAsSubject.map((l) => l.memberName),
      ...linksAsMember.map((l) => l.subjectName),
    ],
    [profile.displayName, linksAsSubject, linksAsMember]
  );

  const hasMedicationPlan = useMemo(() => {
    const today = localDateId();
    return medications.some((m) => {
      const st = resolveEffectiveMedicationForDate(m, today).state;
      return st === 'active' || st === 'tapering';
    });
  }, [medications]);

  const dueQs = useMemo(
    () => dueQuestionnaires(subject.protocolIds, questionnaires, localDateId()),
    [subject.protocolIds, questionnaires]
  );

  // Start daily check-in
  const startCheckin = () => {
    openGatedFeature(() => {
      // PHQ-9 item 9 above zero since the last safety question → ask the safety step today.
      const lastSafetyDate = checkins.find((c) =>
        c.answers?.some((a) => a.questionId === 'safety_passive' || a.questionId === 'cssrs_intent')
      )?.date;
      const forceSafety = questionnaires.some(
        (r) => hasSelfHarmItem(r) && (!lastSafetyDate || r.date > lastSafetyDate)
      );
      const qs = selectQuestions(subject.protocolIds, checkins, { hasMedicationPlan, forceSafety });
      setCheckinQuestions(qs);
      setQIdx(0);
      setAnswers([]);
      setMissedMedIdsDraft([]);
      setMissedMedReasonsDraft({});
      setSleepDraft(7);
      setOpenTextDraft('');
      setCheckinWasOrange(false);
      setCheckinReflection('');
      setSubMode('checkin');
    });
  };

  const finalizeCheckin = async (finalAnswers: CheckinAnswer[], freeText: string) => {
    setSubmittingCheckin(true);
    try {
      const scores = scoreAssessment(finalAnswers);
      const yesterdayId = addDaysToDateId(localDateId(), -1);
      const dueYesterday = medications.filter((m) => {
        const eff = resolveEffectiveMedicationForDate(m, yesterdayId);
        return eff.state === 'active' || eff.state === 'tapering';
      });
      if (scores.medicationTaken === false && dueYesterday.length > 0 && missedMedIdsDraft.length > 0) {
        const missedMeds = dueYesterday.filter((m) => missedMedIdsDraft.includes(m.id));
        scores.missedMedicationIds = missedMeds.map((m) => m.id).slice(0, 20);
        scores.missedMedicationNames = missedMeds.map((m) => {
          const eff = resolveEffectiveMedicationForDate(m, yesterdayId);
          return `${m.name} ${eff.effectiveDoseAmount}${eff.effectiveDoseUnit}`;
        }).slice(0, 20);
      }

      const rules = assessRiskRules({ scores, freeText, recentCheckins: checkins });
      scores.stabilityScore = rules.stabilityScore;
      scores.stabilityBand = rules.stabilityBand;
      scores.riskScore = rules.riskScore;
      scores.safetySeverity = rules.safetySeverity;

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

      // Persist per-medication adherence log for yesterday AND sync today's unlogged meds
      // so the home-screen medication card immediately reflects check-in logging and dims until tomorrow.
      if (scores.medicationTaken !== undefined) {
        if (dueYesterday.length > 0) {
          const entries = dueYesterday.map((m) => {
            const isMissed =
              scores.medicationTaken === false && missedMedIdsDraft.includes(m.id);
            return buildLogEntry({
              med: m,
              dateId: yesterdayId,
              status: isMissed ? 'missed' : 'taken',
              missedReason: isMissed ? missedMedReasonsDraft[m.id] || 'forgot' : undefined,
            });
          });
          await upsertMedicationLogEntries({
            subjectUid: subject.uid,
            dateId: yesterdayId,
            entries,
            source: 'checkin',
          }).catch(() => {});
        }
        const dueToday = medications.filter((m) => {
          const eff = resolveEffectiveMedicationForDate(m, todayId);
          return eff.state === 'active' || eff.state === 'tapering';
        });
        if (dueToday.length > 0) {
          const todayEntries = dueToday.map((m) => {
            const isMissed =
              scores.medicationTaken === false && missedMedIdsDraft.includes(m.id);
            return buildLogEntry({
              med: m,
              dateId: todayId,
              status: isMissed ? 'missed' : 'taken',
              missedReason: isMissed ? missedMedReasonsDraft[m.id] || 'forgot' : undefined,
            });
          });
          await upsertMedicationLogEntries({
            subjectUid: subject.uid,
            dateId: todayId,
            entries: todayEntries,
            source: 'checkin',
          }).catch(() => {});
        }
        await loadMedicationsData();
      }

      if (finalLevel >= 1) {
        const dispatch = raiseAlert({
          subject,
          subjectName: profile.displayName,
          country: profile.country,
          level: finalLevel as 1 | 2 | 3,
          reasons: allReasons.length > 0 ? allReasons : ['Elevated daily check-in signal'],
          source: llmLevel > rules.level ? 'combined' : 'rules',
          safetyScreenShown: finalLevel === 3,
          links: linksAsSubject,
        });
        if (finalLevel === 3) {
          // Show the safety screen now; delivery status fills in when the server answers.
          setSubMode('main');
          onTriggerSafety(dispatch);
          dispatch.finally(() => onReload());
          return;
        }
        await dispatch;
      }

      await onReload();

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
  const handleSendChat = async (textOverride?: string, skipSaveUser = false) => {
    const raw = (textOverride ?? chatInput).trim();
    if (!raw || chatLoading) return;
    if (!skipSaveUser) {
      const todaysCount = messages.filter((m) => m.dayKey === todayId && m.role === 'user').length;
      if (todaysCount >= DAILY_CHAT_CAP) return;
    }

    if (!textOverride) setChatInput('');
    setChatError('');
    setLastFailedPrompt('');
    setChatLoading(true);
    try {
      const ruleEval = assessRiskRules({ scores: {}, freeText: raw, recentCheckins: checkins });
      const agentRes = await assessAndReplyWithAgent({
        dialect: profile.dialect,
        message: raw,
        knownNames,
        history: messages
          .slice(-6)
          .map((m) => ({ role: m.role, text: m.text })),
        ruleRiskLevel: ruleEval.level,
        mode: 'chat',
      });

      const finalLevel = combineRisk(ruleEval.level, agentRes.llmRiskLevel);

      if (!skipSaveUser) {
        await addChatMessage(subject.uid, {
          role: 'user',
          text: raw,
          riskLevel: finalLevel,
          riskReason: agentRes.llmReason || ruleEval.reasons[0],
          dayKey: todayId,
        });
      }

      if (finalLevel >= 1) {
        const dispatch = raiseAlert({
          subject,
          subjectName: profile.displayName,
          country: profile.country,
          level: finalLevel as 1 | 2 | 3,
          reasons: [...ruleEval.reasons, ...(agentRes.llmReason ? [agentRes.llmReason] : [])],
          source: agentRes.llmRiskLevel > ruleEval.level ? 'combined' : 'rules',
          safetyScreenShown: finalLevel === 3,
          links: linksAsSubject,
        });
        if (finalLevel === 3) {
          onTriggerSafety(dispatch);
          dispatch.finally(() => onReload());
          return;
        }
        await dispatch;
      }

      if (agentRes.needsFollowupClarification || finalLevel === 2) {
        setPendingClarification(true);
      }

      if (agentRes.reply && !agentRes.fallback) {
        await addChatMessage(subject.uid, {
          role: 'agent',
          text: agentRes.reply,
          riskLevel: 0,
          dayKey: todayId,
        });
      } else {
        setChatError(
          locale === 'ar'
            ? byForm(
                'تعذّر وصول رد المساعد الذكي حاليًا بسبب بطء الاتصال أو خطأ مؤقت. رسالتك محفوظة ويمكنك إعادة المحاولة، ولو محتاج دعم فوري زرار «محتاج مساعدة؟» فوق دايمًا.',
                'تعذّر وصول رد المساعد الذكي حاليًا بسبب بطء الاتصال أو خطأ مؤقت. رسالتك محفوظة ويمكنك إعادة المحاولة، ولو محتاجة دعم فوري زرار «محتاجة مساعدة؟» فوق دايمًا.'
              )
            : 'The assistant reply could not be loaded right now due to a temporary connection issue. Your message is saved — you can retry, or tap "Need help?" above anytime.'
        );
        setLastFailedPrompt(raw);
      }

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

  // 7-day gentle check-in rhythm (non-judgmental consistency visual)
  const rhythmDays = useMemo(() => {
    const checkedSet = new Set(checkins.filter((c) => !c.missed).map((c) => c.date));
    const days: { dateStr: string; label: string; done: boolean; isToday: boolean }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', {
        weekday: 'narrow',
      });
      days.push({
        dateStr,
        label,
        done: checkedSet.has(dateStr),
        isToday: i === 0,
      });
    }
    return days;
  }, [checkins, locale]);

  const trendStats = useMemo(() => {
    const validMoods = chartData.map((d) => d.mood).filter((v): v is number => v !== null);
    const validSleeps = chartData.map((d) => d.sleep).filter((v): v is number => v !== null);
    const avgMood = validMoods.length
      ? (validMoods.reduce((a, b) => a + b, 0) / validMoods.length).toFixed(1)
      : '—';
    const avgSleep = validSleeps.length
      ? (validSleeps.reduce((a, b) => a + b, 0) / validSleeps.length).toFixed(1)
      : '—';
    return { avgMood, avgSleep };
  }, [chartData]);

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
                ? `${byForm('عامل', 'عاملة')} إيه النهارده يا ${profile.displayName}؟`
                : `How are you feeling today, ${profile.displayName}?`
              : locale === 'ar'
              ? promptArFor(currentQ)
              : currentQ.promptEn}
          </h2>

          {currentQ.kind === 'answer_scale' && currentQ.options && (
            <AnswerScale
              options={currentQ.options}
              value={answers.find((a) => a.questionId === currentQ.id)?.value as number | undefined}
              locale={locale}
              onSelect={(opt) =>
                recordAnswerAndAdvance(opt.value, locale === 'ar' ? labelArFor(opt) : opt.labelEn, true)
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

          {currentQ.id === 'med_missed_picker' && (() => {
            const targetDateId = addDaysToDateId(localDateId(), -1);
            const activeMeds = medications.filter((m) => {
              const eff = resolveEffectiveMedicationForDate(m, localDateId());
              const effY = resolveEffectiveMedicationForDate(m, targetDateId);
              return (
                eff.state === 'active' ||
                eff.state === 'tapering' ||
                effY.state === 'active' ||
                effY.state === 'tapering'
              );
            });
            return (
              <div className="space-y-4">
                <p className="text-sm text-[var(--mute)]">
                  {locale === 'ar'
                    ? 'اختار الدواء اللي فوتّه وسبب عدم أخذه — ده بيساعد طبيبك يتابع خطتك بدقة.'
                    : 'Choose each medication you missed and the reason — this helps your doctor track your plan accurately.'}
                </p>
                <div className="space-y-2.5">
                  {activeMeds.map((m) => {
                    const eff = resolveEffectiveMedicationForDate(m, localDateId());
                    const checked = missedMedIdsDraft.includes(m.id);
                    return (
                      <div
                        key={m.id}
                        className={`p-3.5 rounded-[16px] border space-y-2.5 transition-colors ${
                          checked
                            ? 'border-[var(--danger)]/50 bg-[var(--danger)]/5'
                            : 'border-[var(--line)] bg-[var(--surface)]'
                        }`}
                      >
                        <label className="flex items-center justify-between gap-2 cursor-pointer">
                          <div className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setMissedMedIdsDraft((prev) =>
                                  prev.includes(m.id)
                                    ? prev.filter((id) => id !== m.id)
                                    : [...prev, m.id]
                                )
                              }
                            />
                            <div>
                              <div className="text-sm font-semibold">{m.name}</div>
                              <div className="text-[11px] font-code text-[var(--mute)]">
                                {formatDose(
                                  eff.effectiveDoseAmount,
                                  eff.effectiveDoseUnit,
                                  locale
                                )}
                                {eff.state === 'tapering'
                                  ? locale === 'ar'
                                    ? ' · تخفيف تدريجي'
                                    : ' · tapering'
                                  : ''}
                              </div>
                            </div>
                          </div>
                        </label>
                        {checked && (
                          <div className="space-y-1.5 pt-1">
                            <div className="text-[11px] font-medium text-[var(--ink-2)]">
                              {locale === 'ar' ? 'سبب التفويت:' : 'Reason missed:'}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(
                                [
                                  'forgot',
                                  'side_effects',
                                  'ran_out',
                                  'felt_better',
                                  'cost',
                                  'other',
                                ] as MedicationMissedReason[]
                              ).map((r) => (
                                <button
                                  key={r}
                                  type="button"
                                  onClick={() =>
                                    setMissedMedReasonsDraft((prev) => ({
                                      ...prev,
                                      [m.id]: r,
                                    }))
                                  }
                                  className={`text-[11px] px-2.5 py-1.5 rounded-[8px] border cursor-pointer transition-colors ${
                                    (missedMedReasonsDraft[m.id] || 'forgot') === r
                                      ? 'bg-[var(--danger)] text-white border-[var(--danger)]'
                                      : 'bg-[var(--bg)] border-[var(--line)] text-[var(--ink-2)]'
                                  }`}
                                >
                                  {MISSED_REASON_LABELS[r][locale]}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={missedMedIdsDraft.length === 0}
                  onClick={() => setQIdx((i) => Math.min(total - 1, i + 1))}
                >
                  {t(locale, 'next')}
                </Button>
              </div>
            );
          })()}

          {currentQ.kind === 'choice_list' && currentQ.id !== 'med_missed_picker' && currentQ.options && (() => {
            const yesterdayId = addDaysToDateId(localDateId(), -1);
            const activeMedsForPicker =
              currentQ.id === 'med_adherence'
                ? medications.filter((m) => {
                    const effT = resolveEffectiveMedicationForDate(m, localDateId());
                    const effY = resolveEffectiveMedicationForDate(m, yesterdayId);
                    return (
                      effT.state === 'active' ||
                      effT.state === 'tapering' ||
                      effY.state === 'active' ||
                      effY.state === 'tapering'
                    );
                  })
                : [];
            const selectedVal = answers.find((a) => a.questionId === currentQ.id)?.value as
              | number
              | undefined;

            return (
              <div className="space-y-4">
                <ChoiceList
                  options={currentQ.options}
                  value={selectedVal}
                  locale={locale}
                  onSelect={(opt) => {
                    // Safety step 2 (active thoughts, 5-level C-SSRS + Self-Control scale):
                    // Only level 4 (severe / cannot control / plan / intent) or legacy cssrs_intent >= 1 triggers immediate Red + relative alert.
                    // Levels 1-3 finish cleanly with proportional Yellow/Orange doctor notifications (never false relative panic).
                    if (
                      (currentQ.id === 'safety_active' && opt.value >= 4) ||
                      (currentQ.id === 'cssrs_intent' && opt.value >= 1)
                    ) {
                      const next = answers.filter((a) => a.questionId !== currentQ.id);
                      next.push({
                        questionId: currentQ.id,
                        module: currentQ.module,
                        value: opt.value,
                        label: locale === 'ar' ? labelArFor(opt) : opt.labelEn,
                      });
                      finalizeCheckin(next, openTextDraft);
                      return;
                    }
                    // Safety step 1 (any passive level >= 1) → ask graded step 2 next; 0 → remove any step 2 added earlier.
                    if (currentQ.id === 'safety_passive') {
                      const follow = nextSafetyStep(currentQ.id, opt.value);
                      setCheckinQuestions((prev) => {
                        const without = prev.filter((q) => q.id !== 'safety_active');
                        if (!follow) return without;
                        const at = without.findIndex((q) => q.id === currentQ.id);
                        return [...without.slice(0, at + 1), follow, ...without.slice(at + 1)];
                      });
                      if (!follow) {
                        setAnswers((prev) => prev.filter((a) => a.questionId !== 'safety_active'));
                      }
                      const next = answers.filter((a) => a.questionId !== currentQ.id && a.questionId !== 'safety_active');
                      next.push({ questionId: currentQ.id, module: currentQ.module, value: opt.value, label: locale === 'ar' ? labelArFor(opt) : opt.labelEn });
                      setAnswers(next);
                      setTimeout(() => setQIdx((i) => i + 1), 350);
                      return;
                    }
                    // If patient says they missed medication and has prescribed meds,
                    // insert a dedicated next screen to choose which medication(s) and the reason!
                    if (currentQ.id === 'med_adherence' && opt.value === 0 && activeMedsForPicker.length > 0) {
                      const pickerStep: QuestionDef = {
                        id: 'med_missed_picker',
                        module: 'mood',
                        kind: 'choice_list',
                        promptAr: 'أي دواء بالتحديد فوتّه وما السبب؟',
                        promptArF: 'أي دواء بالتحديد فوتّيه وما السبب؟',
                        promptEn: 'Which medication(s) did you miss, and why?',
                      };
                      setCheckinQuestions((prev) => {
                        const without = prev.filter((q) => q.id !== 'med_missed_picker');
                        const at = without.findIndex((q) => q.id === currentQ.id);
                        return [...without.slice(0, at + 1), pickerStep, ...without.slice(at + 1)];
                      });
                      const next = answers.filter((a) => a.questionId !== currentQ.id);
                      next.push({
                        questionId: currentQ.id,
                        module: currentQ.module,
                        value: opt.value,
                        label: locale === 'ar' ? labelArFor(opt) : opt.labelEn,
                      });
                      setAnswers(next);
                      setTimeout(() => setQIdx((i) => i + 1), 250);
                      return;
                    }
                    if (currentQ.id === 'med_adherence' && opt.value !== 0) {
                      setMissedMedIdsDraft([]);
                      setMissedMedReasonsDraft({});
                      setCheckinQuestions((prev) => prev.filter((q) => q.id !== 'med_missed_picker'));
                    }
                    recordAnswerAndAdvance(
                      opt.value,
                      locale === 'ar' ? labelArFor(opt) : opt.labelEn,
                      true
                    );
                  }}
                />
              </div>
            );
          })()}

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

  // ─── Sub-screen: Periodic questionnaire ─────────────────────────────────────
  if (subMode === 'questionnaire' && activeQuestionnaire) {
    return (
      <QuestionnaireFlow
        instrument={activeQuestionnaire}
        locale={locale}
        submitting={submittingQuestionnaire}
        onCancel={() => {
          setActiveQuestionnaire(null);
          setSubMode('main');
        }}
        onSubmit={async (items) => {
          setSubmittingQuestionnaire(true);
          try {
            const total = items.reduce((a, b) => a + b, 0);
            const result = { instrument: activeQuestionnaire, date: localDateId(), items, total };
            await saveQuestionnaireResult(subject.uid, result);
            if (hasSelfHarmItem(result)) {
              // Amber alert to the doctor; tomorrow's (or today's next) check-in asks the safety step.
              await raiseAlert({
                subject,
                subjectName: profile.displayName,
                country: profile.country,
                level: 2,
                reasons: ['PHQ-9 item 9 (thoughts of death or self-harm) above zero'],
                source: 'rules',
                safetyScreenShown: false,
                links: linksAsSubject,
              }).catch(() => {});
            }
            await loadQuestionnaires();
            setActiveQuestionnaire(null);
            setSubMode('main');
            showToast(
              hasSelfHarmItem(result)
                ? locale === 'ar'
                  ? byForm('شكرًا. لو محتاج تتكلم مع حد دلوقتي، زرار «محتاج مساعدة؟» فوق دايمًا موجود.', 'شكرًا. لو محتاجة تتكلمي مع حد دلوقتي، زرار «محتاجة مساعدة؟» فوق دايمًا موجود.')
                  : 'Thank you. If you need to talk to someone now, the “Need help?” button is always at the top.'
                : locale === 'ar'
                ? 'شكرًا، إجاباتك اتبعتت لطبيبك.'
                : 'Thank you — your answers were saved for your doctor.'
            );
          } finally {
            setSubmittingQuestionnaire(false);
          }
        }}
      />
    );
  }

  // ─── Sub-screen: Check-in Done (S17) ───────────────────────────────────────
  if (subMode === 'checkin_done') {
    return (
      <div className="max-w-md mx-auto py-8 text-center space-y-6">
        <div
          className="rounded-[28px] border border-[var(--line)] p-8 space-y-5"
          style={{
            background:
              'linear-gradient(150deg, var(--sage-soft) 0%, var(--surface) 55%, var(--warm-soft) 100%)',
          }}
        >
          <div className="w-16 h-16 rounded-full bg-[var(--sage-soft)] text-[var(--sage)] border border-[var(--sage)]/25 flex items-center justify-center mx-auto">
            <Check className="w-8 h-8" strokeWidth={2.2} />
          </div>
          <h2 className="text-[28px] font-bold text-balance">{t(locale, 'S17_title')}</h2>
          {checkinReflection && (
            <p className="text-[17px] text-[var(--ink-2)] leading-relaxed">{checkinReflection}</p>
          )}
        </div>
        {checkinWasOrange && (() => {
          const hotline = platformConfig?.mentalHealthHotline || BUNDLED_SAFETY_CONFIG[profile.country].mentalHealthHotline;
          return (
            <Card className="bg-[var(--sky-soft)]/55 border-[var(--sky)]/30 text-sm text-[var(--ink)] space-y-2">
              <p>{t(locale, 'S17_orangeSoft')}</p>
              <p className="text-xs text-[var(--ink-2)]">
                {locale === 'ar'
                  ? 'لو محتاج تتكلم مع حد فورًا، خط الدعم النفسي متاح 24/7:'
                  : 'If you need to talk to someone right away, the support hotline is available 24/7:'}{' '}
                <a
                  href={`tel:${hotline}`}
                  className="font-code font-bold text-[var(--primary)] underline"
                  dir="ltr"
                >
                  {hotline}
                </a>
              </p>
            </Card>
          );
        })()}
        <div className="space-y-3 pt-1">
          <Button variant="primary" className="w-full" onClick={() => setSubMode('main')}>
            {t(locale, 'done')}
          </Button>
          <Button
            variant="secondary"
            className="w-full bg-[var(--lavender-soft)]/50 border-[var(--lavender)]/30 hover:border-[var(--lavender)]"
            onClick={() => setSubMode('chat')}
          >
            <MessageCircle className="w-4 h-4 text-[var(--lavender)]" strokeWidth={1.75} />
            <span>{t(locale, 'S09_talkMore')}</span>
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
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--lavender-soft)]/60 cursor-pointer"
            >
              <BackIcon locale={locale} />
            </button>
            <h2 className="text-xl font-bold">{t(locale, 'S18_title')}</h2>
          </div>
          <span className="text-xs text-[var(--mute)] tabular-nums">
            {todaysUserChatCount}/{DAILY_CHAT_CAP}
          </span>
        </div>

        <div className="my-3 px-4 py-2.5 rounded-[14px] bg-[var(--lavender-soft)]/70 border border-[var(--lavender)]/20 text-xs text-[var(--ink-2)] text-center">
          {t(locale, 'S18_banner')}
        </div>

        <div className="flex-1 overflow-y-auto space-y-3 py-2">
          {messages.length === 0 && (
            <div className="text-center py-10 space-y-2">
              <div className="w-12 h-12 rounded-full bg-[var(--lavender-soft)] text-[var(--lavender)] flex items-center justify-center mx-auto">
                <MessageCircle className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <p className="text-sm text-[var(--mute)]">
                {locale === 'ar'
                  ? byForm('المساحة دي ليك لو حابب تحكي عن يومك.', 'المساحة دي ليكي لو حابة تحكي عن يومك.')
                  : 'This space is yours whenever you want to reflect on your day.'}
              </p>
            </div>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[82%] px-4 py-3 rounded-[20px] text-[16px] leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[var(--primary-soft)] border border-[var(--primary)]/20 text-[var(--ink)]'
                    : 'bg-[var(--lavender-soft)]/55 border border-[var(--lavender)]/25 text-[var(--ink)]'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}
          {chatLoading && (
            <div className="flex justify-start">
              <div className="px-4 py-3 rounded-[20px] bg-[var(--lavender-soft)]/55 border border-[var(--lavender)]/20 text-sm text-[var(--lavender)]">
                {locale === 'ar' ? 'بيكتب…' : 'Thinking…'}
              </div>
            </div>
          )}
          {chatError && !chatLoading && (
            <div className="p-3 rounded-[16px] bg-[var(--warm-soft)]/45 border border-[var(--warm)]/40 text-sm text-[var(--ink-2)] space-y-2">
              <p>{chatError}</p>
              {lastFailedPrompt && (
                <Button
                  variant="secondary"
                  className="text-sm py-2 px-3 min-h-[38px]"
                  onClick={() => handleSendChat(lastFailedPrompt, true)}
                >
                  {locale === 'ar' ? 'إعادة المحاولة' : 'Retry reply'}
                </Button>
              )}
            </div>
          )}
        </div>

        {/* S19 Graded Inline Concern Clarification */}
        {pendingClarification && (
          <Card className="mb-3 border-[var(--warm)] space-y-3">
            <p className="text-sm font-medium">
              {locale === 'ar'
                ? byForm(
                    'اللي بتقوله مهم، وأنا عايز أطمّن عليك. أي وصف أقرب لأي أفكار عن أذية النفس دلوقتي؟',
                    'اللي بتقوليه مهم، وأنا عايز أطمّن عليكي. أي وصف أقرب لأي أفكار عن أذية النفس دلوقتي؟'
                  )
                : 'What you shared matters, and I want to check on your safety. Which option best describes any thoughts of hurting yourself right now?'}
            </p>
            <div className="grid grid-cols-1 gap-2">
              {SAFETY_ACTIVE_OPTIONS.map((opt) => {
                const isRed = opt.value >= 4;
                const isOrange = opt.value === 2 || opt.value === 3;
                const isYellow = opt.value === 1;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={async () => {
                      setPendingClarification(false);
                      if (opt.value === 0) {
                        handleSendChat(locale === 'ar' ? 'لأ، مفيش أفكار أذية نفس' : 'No active thoughts of self-harm');
                        return;
                      }
                      if (isYellow) {
                        await raiseAlert({
                          subject,
                          subjectName: profile.displayName,
                          country: profile.country,
                          level: 1,
                          reasons: ['Chat safety check (Mild 1/4): brief thoughts, no action, in full control'],
                          source: 'rules',
                          safetyScreenShown: false,
                          links: linksAsSubject,
                        }).catch(() => {});
                        handleSendChat(
                          locale === 'ar'
                            ? 'أفكار بسيطة عابرة من غير أي فعل أو نية وأنا مسيطر عليها تمامًا'
                            : 'I had brief thoughts with no urge or action, and I feel fully in control'
                        );
                        showToast(
                          locale === 'ar'
                            ? 'شكرًا لصراحتك. اتسجّلت بهدوء لطبيبك للمتابعة بدون إزعاج للأهل.'
                            : 'Thank you for being honest. Noted quietly for your doctor — no alert sent to family.'
                        );
                        return;
                      }
                      if (isOrange) {
                        await raiseAlert({
                          subject,
                          subjectName: profile.displayName,
                          country: profile.country,
                          level: 2,
                          reasons: [
                            opt.value === 3
                              ? 'Chat safety check (Strong 3/4): hard to control or thinking about how — urgent doctor review'
                              : 'Chat safety check (Moderate 2/4): no plan or action, able to stay safe',
                          ],
                          source: 'rules',
                          safetyScreenShown: false,
                          links: linksAsSubject,
                        }).catch(() => {});
                        handleSendChat(
                          opt.value === 3
                            ? locale === 'ar'
                              ? 'أفكار قوية وصعب أسيطر عليها، بس محتاج دعم دلوقتي'
                              : 'I am having strong thoughts that feel hard to control, and I need support'
                            : locale === 'ar'
                            ? 'أفكار متوسطة بدون خطة أو فعل وقادر أحمي نفسي'
                            : 'I have moderate thoughts without any plan or action, and I can stay safe'
                        );
                        showToast(
                          locale === 'ar'
                            ? 'شكرًا إنك شاركت. بلغنا دكتورك للمتابعة، وخط الدعم وزرار المساعدة فوق دايمًا متاحين.'
                            : 'Thank you for sharing. Your doctor has been notified — no family alert was sent, and support is always above.'
                        );
                        return;
                      }
                      onTriggerSafety(
                        raiseAlert({
                          subject,
                          subjectName: profile.displayName,
                          country: profile.country,
                          level: 3,
                          reasons: ['Chat safety check (Severe 4/4): cannot control thoughts, intent, plan, or imminent risk'],
                          source: 'rules',
                          safetyScreenShown: true,
                          links: linksAsSubject,
                        })
                      );
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-[12px] border text-start text-sm font-medium transition-colors cursor-pointer ${
                      isRed
                        ? 'border-[var(--danger)]/40 bg-[var(--danger)]/10 text-[var(--danger)] hover:bg-[var(--danger)]/15'
                        : isOrange
                        ? 'border-[var(--risk-orange)]/40 bg-[var(--risk-orange)]/10 text-[var(--ink)] hover:bg-[var(--risk-orange)]/15'
                        : isYellow
                        ? 'border-[var(--risk-yellow)]/40 bg-[var(--risk-yellow)]/10 text-[var(--ink)] hover:bg-[var(--risk-yellow)]/15'
                        : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--primary)]/50'
                    }`}
                  >
                    {locale === 'ar' ? labelArFor(opt) : opt.labelEn}
                  </button>
                );
              })}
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
    const canAddDoctor = activeDoctors.length < 10;
    const canAddRelative = activeRelatives.length < 3;
    const willBeExtraDoctor = activeDoctors.length >= 1;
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
          <h2 className="text-2xl font-bold">{locale === 'ar' ? byForm('تحب تضيف مين؟', 'تحبي تضيفي مين؟') : 'Who would you like to add?'}</h2>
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
              onClick={() => {
                if (doctorSlotAccess.needsUpgrade) {
                  routeToDoctorUpgrade();
                  return;
                }
                setInviteTargetType('doctor');
                setInviteDoctorRole(hasActivePrescriber ? 'psychologist' : 'psychiatrist');
              }}
              className={`flex-1 min-h-[48px] rounded-[12px] border text-sm font-medium cursor-pointer disabled:opacity-40 ${
                inviteTargetType === 'doctor'
                  ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)]'
                  : 'border-[var(--line)]'
              }`}
            >
              {locale === 'ar' ? 'طبيب / معالج' : 'Doctor / Therapist'}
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
            <div className="space-y-3">
              <div className="text-sm font-semibold">
                {locale === 'ar' ? 'اختر دور الطبيب / المعالج' : 'Choose doctor / therapist role'}
              </div>
              <div className="space-y-2">
                {DOCTOR_ROLES.map((roleKey) => {
                  const meta = DOCTOR_ROLE_LABELS[roleKey];
                  const selected = inviteDoctorRole === roleKey;
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      onClick={() => setInviteDoctorRole(roleKey)}
                      className={`w-full text-start p-3 rounded-[12px] border cursor-pointer transition-colors ${
                        selected
                          ? 'border-[var(--primary)] bg-[var(--primary-soft)]/50'
                          : 'border-[var(--line)] bg-[var(--bg)] hover:border-[var(--primary)]/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm">
                          {locale === 'ar' ? meta.ar : meta.en}
                        </span>
                        {meta.canPrescribe && (
                          <span className="text-[11px] font-medium text-[var(--primary)]">
                            {locale === 'ar' ? 'يصف الأدوية' : 'Prescribes meds'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--mute)] mt-0.5">
                        {locale === 'ar' ? meta.descAr : meta.descEn}
                      </p>
                    </button>
                  );
                })}
              </div>

              {inviteDoctorRole === 'psychiatrist' && hasActivePrescriber && (
                <div className="p-3 rounded-[12px] bg-[var(--warm-soft)]/50 border border-[var(--warm)]/30 text-xs text-[var(--ink-2)] leading-relaxed">
                  {locale === 'ar'
                    ? 'تنبيه: يمكن لطبيب نفسي واحد فقط تعديل وإضافة الأدوية. عند تأكيد هذا الطبيب كطبيب نفسي، سيتم نقل صلاحية الأدوية إليه تلقائياً.'
                    : 'Note: Only one psychiatrist can manage medications. Confirming this invite as Psychiatrist will transfer prescribing permission to them.'}
                </div>
              )}

              {willBeExtraDoctor && (
                <div className="p-3 rounded-[12px] bg-[var(--sky-soft)]/50 border border-[var(--sky)]/30 text-xs text-[var(--ink-2)] leading-relaxed">
                  {locale === 'ar'
                    ? `لديك حالياً ${activeDoctors.length} طبيب/معالج. إضافة طبيب أو معالج إضافي يزيد قيمة الاشتراك بنسبة +50% لكل طبيب إضافي فوق الأول.`
                    : `You currently have ${activeDoctors.length} active doctor(s). Each additional doctor adds +50% to your subscription plan price.`}
                </div>
              )}
            </div>
          )}

          <Button
            variant="primary"
            className="w-full"
            onClick={async () => {
              if (inviteTargetType === 'doctor' && doctorSlotAccess.needsUpgrade) {
                routeToDoctorUpgrade();
                return;
              }
              const inv = await createInviteCode({
                creatorUid: subject.uid,
                creatorName: profile.displayName,
                creatorRole: 'subject',
                targetType: inviteTargetType,
                relation: inviteTargetType === 'doctor' ? inviteDoctorRole : inviteRelation,
                doctorRole: inviteTargetType === 'doctor' ? inviteDoctorRole : undefined,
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
            {locale === 'ar' ? byForm('اعمل كود الدعوة', 'اعملي كود الدعوة') : 'Generate invite code'}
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
          <h2 className="text-xl font-bold">{locale === 'ar' ? byForm('ابعت الدعوة', 'ابعتي الدعوة') : 'Share invite'}</h2>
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
    const selectedDocRole =
      selectedPerson.type === 'doctor' ? resolveDoctorRole(selectedPerson) : undefined;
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
          <UserAvatar
            uid={selectedPerson.memberUid}
            name={selectedPerson.memberName}
            photoUrl={selectedPerson.type === 'doctor' ? doctorPhotoMap[selectedPerson.memberUid] : undefined}
            size="lg"
            ring={selectedPerson.type === 'doctor' ? 'primary' : 'subtle'}
          />
          <div>
            <h2 className="text-2xl font-bold">
              {selectedPerson.type === 'doctor' ? `د. ${selectedPerson.memberName}` : selectedPerson.memberName}
            </h2>
            <p className="text-sm text-[var(--mute)]">
              {selectedPerson.type === 'doctor'
                ? getDoctorRoleLabel(selectedDocRole, locale)
                : selectedPerson.relation}
            </p>
          </div>
        </div>

        <Card className="space-y-4">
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
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="text-sm font-semibold">
                  {locale === 'ar' ? 'دور الطبيب في فريق الرعاية' : 'Role in your care team'}
                </div>
                <div className="space-y-2">
                  {DOCTOR_ROLES.map((roleKey) => {
                    const meta = DOCTOR_ROLE_LABELS[roleKey];
                    const isCurrent = selectedDocRole === roleKey;
                    return (
                      <button
                        key={roleKey}
                        type="button"
                        disabled={updatingDoctorRole || isCurrent}
                        onClick={async () => {
                          setUpdatingDoctorRole(true);
                          try {
                            await reassignDoctorRole({
                              subjectUid: subject.uid,
                              targetLink: selectedPerson,
                              newRole: roleKey,
                              allDoctorLinks: activeDoctors,
                            });
                            setSelectedPerson({
                              ...selectedPerson,
                              doctorRole: roleKey,
                              canPrescribe: meta.canPrescribe,
                              relation: roleKey,
                            });
                            showToast(
                              locale === 'ar'
                                ? `تم تحديث الدور إلى ${meta.ar}`
                                : `Role updated to ${meta.en}`
                            );
                            await onReload();
                          } finally {
                            setUpdatingDoctorRole(false);
                          }
                        }}
                        className={`w-full text-start p-3 rounded-[12px] border cursor-pointer transition-colors disabled:opacity-80 ${
                          isCurrent
                            ? 'border-[var(--primary)] bg-[var(--primary-soft)]/50'
                            : 'border-[var(--line)] bg-[var(--bg)] hover:border-[var(--primary)]/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm">
                            {locale === 'ar' ? meta.ar : meta.en}
                          </span>
                          {isCurrent ? (
                            <span className="text-xs font-medium text-[var(--primary)]">
                              {locale === 'ar' ? 'الدور الحالي' : 'Current'}
                            </span>
                          ) : meta.canPrescribe ? (
                            <span className="text-[11px] text-[var(--primary)]">
                              {locale === 'ar' ? 'يصف الأدوية' : 'Prescribes meds'}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-[var(--mute)] mt-0.5">
                          {locale === 'ar' ? meta.descAr : meta.descEn}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--line)]">
                <ConsentToggle
                  label={locale === 'ar' ? 'الدكتور يشوف ملخص كلامي الحر' : 'Doctor can see free-chat summaries'}
                  checked={subject.consent.shareChatWithDoctor}
                  onChange={async (v) => {
                    await updateSubjectConsent(subject.uid, { ...subject.consent, shareChatWithDoctor: v });
                    await onReload();
                  }}
                />
              </div>
            </div>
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

  // ─── Sub-screens: Subscription & Billing ──────────────────────────────────
  if (subMode === 'subscription') {
    const selectedPlan = billingPlans.find((p) => p.id === selectedPlanId) || billingPlans[0];
    const hasPendingRequest = myPayments.some(
      (p) => p.status === 'pending' && p.paymentKind !== 'upgrade_doctor_slot'
    );
    const pendingUpgradePayment = myPayments.find(
      (p) => p.status === 'pending' && p.paymentKind === 'upgrade_doctor_slot'
    );
    const isSubActive = isSubscriptionActiveNow;
    const currentSlots = isSubActive
      ? Math.max(1, Math.min(10, Math.floor(mySubscription?.doctorSlots ?? 1)))
      : 1;
    const effectiveNewDoctorCount = Math.min(
      10,
      Math.max(1, activeDoctors.length, planDoctorCount)
    );
    const upgradePlan = isSubActive && mySubscription
      ? billingPlans.find((p) => p.id === mySubscription.planId) || billingPlans[0]
      : undefined;
    const safeUpgradeTarget = Math.min(
      10,
      Math.max(currentSlots + 1, upgradeDoctorTarget)
    );
    const upgradePricing =
      upgradePlan && currentSlots < 10
        ? calculateDoctorUpgradePricing(upgradePlan.amount, currentSlots, safeUpgradeTarget)
        : null;

    return (
      <div className="max-w-lg mx-auto space-y-5 pb-12">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setUpgradeModeActive(false);
              setSubMode('main');
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <BackIcon locale={locale} />
          </button>
          <h2 className="text-2xl font-bold">
            {upgradeModeActive && isSubActive
              ? locale === 'ar'
                ? 'ترقية عدد الأطباء'
                : 'Upgrade Doctor Slots'
              : t(locale, 'S31_subscription')}
          </h2>
        </div>

        <Card
          className={
            isSubActive || entitlement.isDoctorFreeTier
              ? 'border-[var(--safe)]/40 bg-[var(--safe-soft)]/30 space-y-2'
              : entitlement.status === 'active_trial'
              ? 'border-[var(--sky)]/40 bg-[var(--sky-soft)]/30 space-y-2'
              : 'border-[var(--warm)]/40 bg-[var(--warm-soft)]/30 space-y-2'
          }
        >
          <div className="text-xs text-[var(--mute)]">
            {locale === 'ar' ? 'حالة اشتراكك الحالية' : 'Current Subscription & Trial Status'}
          </div>
          {isSubActive && mySubscription ? (
            <>
              <div className="text-lg font-bold text-[var(--safe)]">
                {locale === 'ar' ? 'اشتراك نشط' : 'Active Subscription'} · {mySubscription.planName}
              </div>
              <div className="text-xs text-[var(--ink-2)] font-code tabular-nums">
                {mySubscription.durationMonths}{' '}
                {locale === 'ar' ? 'شهر' : 'mo'} · {mySubscription.amountPaid} {mySubscription.currency} ·{' '}
                {locale === 'ar' ? 'ينتهي في' : 'expires'}{' '}
                {new Date(mySubscription.expiresAt).toLocaleDateString()}
              </div>
              <div className="text-xs font-medium text-[var(--ink)] pt-1">
                {locale === 'ar'
                  ? `الأطباء المستخدمون: ${activeDoctors.length} من ${currentSlots} مقعد مدفوع`
                  : `Doctor slots used: ${activeDoctors.length} of ${currentSlots} paid slot${currentSlots > 1 ? 's' : ''}`}
                {doctorSlotAccess.remainingSlots > 0
                  ? locale === 'ar'
                    ? ` · لديك ${doctorSlotAccess.remainingSlots} مقعد متاح لإضافة طبيب بدون رسوم إضافية`
                    : ` · ${doctorSlotAccess.remainingSlots} paid slot ready to add a doctor`
                  : ''}
              </div>
            </>
          ) : entitlement.isDoctorFreeTier ? (
            <div className="text-sm font-semibold text-[var(--safe)]">
              {locale === 'ar'
                ? 'استخدام مجاني بالكامل (طبيب مرتبط بأكثر من ١٠ مرضى)'
                : 'Free Platform Access Active (Doctor with >10 Linked Patients)'}
            </div>
          ) : entitlement.status === 'active_trial' ? (
            <>
              <div className="text-base font-bold text-[var(--ink)]">
                {locale === 'ar'
                  ? `فترة تجريبية مجانية — متبقي ${entitlement.trialDaysRemaining} من ${entitlement.trialDaysTotal} يوم`
                  : `Free Trial Active — ${entitlement.trialDaysRemaining} of ${entitlement.trialDaysTotal} days remaining`}
              </div>
              <div className="text-xs text-[var(--ink-2)] font-code tabular-nums">
                {locale === 'ar' ? 'تنتهي التجربة في' : 'Trial ends'}{' '}
                {new Date(entitlement.trialEndsAtMs).toLocaleDateString()}
              </div>
            </>
          ) : (
            <div className="text-sm font-medium text-[var(--ink)]">
              {hasPendingRequest
                ? locale === 'ar'
                  ? 'انتهت الفترة التجريبية — طلب اشتراكك قيد المراجعة من الإدارة لتفعيل الخدمة.'
                  : 'Trial ended — your payment request is awaiting admin approval to resume tracking.'
                : locale === 'ar'
                ? `انتهت الفترة التجريبية المجانية (${entitlement.trialDaysTotal} يوم) — يلزم اختيار وتفعيل باقة اشتراك للاستمرار في متابعتك اليومية.`
                : `Your ${entitlement.trialDaysTotal}-day free trial has ended — subscribe to a plan below to continue tracking.`}
            </div>
          )}
          <p className="text-xs text-[var(--mute)] pt-1">
            {locale === 'ar'
              ? 'زر «محتاج مساعدة؟» وأرقام الطوارئ ودعم أقاربك متاحة مجانًا دائمًا بدون أي اشتراك.'
              : 'Emergency numbers, "Need help?", and supporting loved ones as a relative are always 100% free.'}
          </p>
        </Card>

        {/* Active Subscription: Upgrade Doctor Slots by Paying the Difference Only */}
        {isSubActive && mySubscription && upgradePlan && upgradePricing && (
          <Card
            className={`space-y-4 ${
              upgradeModeActive
                ? 'border-[var(--primary)] bg-[var(--primary-soft)]/20'
                : 'border-[var(--sky)]/40'
            }`}
          >
            <div className="space-y-1">
              <h3 className="font-bold text-lg text-[var(--ink)]">
                {locale === 'ar'
                  ? 'ترقية الباقة لإضافة طبيب أو معالج (ادفع الفرق فقط)'
                  : 'Upgrade to Add Another Doctor (Pay Difference Only)'}
              </h3>
              <p className="text-xs text-[var(--mute)] leading-relaxed">
                {locale === 'ar'
                  ? `باقتك الحالية (${upgradePlan.nameAr}) تشمل ${currentSlots} طبيب. يمكنك رفع الحد الآن ودفع فرق السعر فقط (+50% من سعر الباقة الأساسية لكل طبيب إضافي) مع الاحتفاظ بنفس تاريخ الانتهاء.`
                  : `Your current plan (${upgradePlan.nameEn}) covers ${currentSlots} doctor(s). Upgrade now by paying only the difference (+50% of the single-doctor base plan per extra doctor) while keeping your current expiry date.`}
              </p>
            </div>

            {pendingUpgradeInviteCode && (
              <div className="p-3 rounded-[12px] bg-[var(--warm-soft)]/45 border border-[var(--warm)]/30 text-xs text-[var(--ink-2)]">
                {locale === 'ar'
                  ? `كود الدعوة (${pendingUpgradeInviteCode}) محفوظ لك — بعد تفعيل الترقية ادخل الكود من تبويب «دايرتي» لإضافة الطبيب مباشرة.`
                  : `Invite code (${pendingUpgradeInviteCode}) was not consumed — once your upgrade is approved, enter it in Circle to finish linking.`}
              </div>
            )}

            {pendingUpgradePayment ? (
              <div className="p-3.5 rounded-[12px] bg-[var(--warm-soft)]/50 border border-[var(--warm)]/35 text-sm space-y-1">
                <div className="font-semibold text-[var(--ink)]">
                  {locale === 'ar'
                    ? `طلب ترقية قيد المراجعة (${pendingUpgradePayment.previousDoctorCount ?? currentSlots} ← ${pendingUpgradePayment.doctorCount ?? safeUpgradeTarget} أطباء)`
                    : `Upgrade request pending review (${pendingUpgradePayment.previousDoctorCount ?? currentSlots} → ${pendingUpgradePayment.doctorCount ?? safeUpgradeTarget} doctors)`}
                </div>
                <div className="text-xs text-[var(--ink-2)] font-code tabular-nums">
                  {pendingUpgradePayment.amount} {pendingUpgradePayment.currency} · {pendingUpgradePayment.method}
                  {pendingUpgradePayment.referenceCode ? ` · ${pendingUpgradePayment.referenceCode}` : ''}
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-[var(--mute)]">
                    {locale === 'ar' ? 'إجمالي الأطباء المطلوب' : 'Total doctor slots needed'}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {Array.from(
                      { length: Math.min(4, 10 - currentSlots) },
                      (_, i) => currentSlots + 1 + i
                    ).map((countOption) => {
                      const activeOpt = safeUpgradeTarget === countOption;
                      const optPricing = calculateDoctorUpgradePricing(
                        upgradePlan.amount,
                        currentSlots,
                        countOption
                      );
                      return (
                        <button
                          key={countOption}
                          type="button"
                          onClick={() => setUpgradeDoctorTarget(countOption)}
                          className={`flex-1 min-w-[96px] p-2.5 rounded-[12px] border text-center cursor-pointer transition-colors ${
                            activeOpt
                              ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)] font-bold'
                              : 'border-[var(--line)] bg-[var(--bg)] text-[var(--ink-2)]'
                          }`}
                        >
                          <div className="text-sm tabular-nums">
                            {countOption} {locale === 'ar' ? 'أطباء' : 'doctors'}
                          </div>
                          <div className="text-[11px] font-code tabular-nums mt-0.5">
                            +{optPricing.differenceAmount} {upgradePlan.currency}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3.5 rounded-[12px] bg-[var(--bg)] border border-[var(--line)] text-xs space-y-1.5">
                  <div className="flex justify-between text-[var(--ink-2)] tabular-nums">
                    <span>
                      {locale === 'ar'
                        ? `قيمة الباقة الحالية (${upgradePricing.currentDoctorCount} طبيب):`
                        : `Current plan value (${upgradePricing.currentDoctorCount} doctor${upgradePricing.currentDoctorCount > 1 ? 's' : ''}):`}
                    </span>
                    <span>{upgradePricing.currentPlanTotal} {upgradePlan.currency}</span>
                  </div>
                  <div className="flex justify-between text-[var(--ink-2)] tabular-nums">
                    <span>
                      {locale === 'ar'
                        ? `قيمة الباقة بعد الترقية (${upgradePricing.targetDoctorCount} أطباء):`
                        : `Upgraded plan value (${upgradePricing.targetDoctorCount} doctors):`}
                    </span>
                    <span>{upgradePricing.targetPlanTotal} {upgradePlan.currency}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm text-[var(--primary)] border-t border-[var(--line)] pt-2 tabular-nums">
                    <span>
                      {locale === 'ar'
                        ? `الفرق المطلوب دفعه الآن (+${upgradePricing.addedDoctors} طبيب):`
                        : `Difference due now (+${upgradePricing.addedDoctors} slot${upgradePricing.addedDoctors > 1 ? 's' : ''}):`}
                    </span>
                    <span>{upgradePricing.differenceAmount} {upgradePlan.currency}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-[var(--mute)] mb-1">
                      {locale === 'ar' ? 'وسيلة الدفع' : 'Payment Method'}
                    </label>
                    <select
                      value={payMethod}
                      onChange={(e) =>
                        setPayMethod(e.target.value as Exclude<PaymentMethod, 'admin_manual'>)
                      }
                      className="w-full min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    >
                      <option value="instapay">InstaPay</option>
                      <option value="bank_transfer">
                        {locale === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}
                      </option>
                      <option value="card">{locale === 'ar' ? 'بطاقة بنكية' : 'Card'}</option>
                      <option value="cash">{locale === 'ar' ? 'نقدي بالعيادة' : 'Clinic Cash'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--mute)] mb-1">
                      {locale === 'ar' ? 'رقم المرجع (اختياري)' : 'Reference (optional)'}
                    </label>
                    <input
                      type="text"
                      value={payReference}
                      onChange={(e) => setPayReference(e.target.value)}
                      placeholder="TXN-1234"
                      className="w-full min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                    />
                  </div>
                </div>

                <Button
                  variant="primary"
                  className="w-full"
                  disabled={submittingPayment}
                  onClick={async () => {
                    setSubmittingPayment(true);
                    try {
                      await submitPatientPaymentRequest({
                        patientUid: profile.uid,
                        patientName: profile.displayName,
                        plan: upgradePlan,
                        paymentKind: 'upgrade_doctor_slot',
                        previousDoctorCount: upgradePricing.currentDoctorCount,
                        doctorCount: upgradePricing.targetDoctorCount,
                        baseAmount: upgradePricing.baseAmount,
                        surchargeAmount: upgradePricing.differenceAmount,
                        totalAmount: upgradePricing.differenceAmount,
                        method: payMethod,
                        referenceCode: payReference,
                      });
                      setPayReference('');
                      showToast(
                        locale === 'ar'
                          ? 'تم إرسال طلب ترقية عدد الأطباء للمراجعة'
                          : 'Doctor slot upgrade request submitted'
                      );
                      await loadBilling();
                    } finally {
                      setSubmittingPayment(false);
                    }
                  }}
                >
                  <CreditCard className="w-4 h-4" strokeWidth={1.75} />
                  <span>
                    {submittingPayment
                      ? t(locale, 'loading')
                      : locale === 'ar'
                      ? `طلب الترقية ودفع الفرق (${upgradePricing.differenceAmount} ${upgradePlan.currency})`
                      : `Request Upgrade (${upgradePricing.differenceAmount} ${upgradePlan.currency} diff)`}
                  </span>
                </Button>
              </>
            )}
          </Card>
        )}

        {/* Admin-Defined Plans */}
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-lg">
              {isSubActive
                ? locale === 'ar'
                  ? 'تجديد أو تغيير الباقة'
                  : 'Renew or Change Plan'
                : locale === 'ar'
                ? 'الباقات المتاحة'
                : 'Available Subscription Plans'}
            </h3>
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="plan-doctor-count" className="text-[var(--mute)]">
                {locale === 'ar' ? 'عدد الأطباء:' : 'Doctors:'}
              </label>
              <select
                id="plan-doctor-count"
                value={effectiveNewDoctorCount}
                onChange={(e) => setPlanDoctorCount(Number(e.target.value))}
                className="min-h-[34px] px-2.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg)] font-semibold tabular-nums"
              >
                {Array.from(
                  { length: 10 - Math.max(1, activeDoctors.length) + 1 },
                  (_, i) => Math.max(1, activeDoctors.length) + i
                ).map((cnt) => (
                  <option key={cnt} value={cnt}>
                    {cnt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {billingPlans.length === 0 ? (
            <p className="text-sm text-[var(--mute)]">
              {locale === 'ar'
                ? 'لم تُنشر باقات لهذه الدولة بعد. تواصل مع الدعم أو الأدمن.'
                : 'No active plans published for your region yet.'}
            </p>
          ) : (
            <>
              <div className="space-y-2.5">
                {billingPlans.map((plan) => {
                  const selected = selectedPlan?.id === plan.id;
                  const pricing = calculateMultiDoctorPricing(plan.amount, effectiveNewDoctorCount);
                  const perMonth = (pricing.totalAmount / Math.max(1, plan.durationMonths)).toFixed(1);
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={`w-full text-start p-4 rounded-[16px] border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[var(--primary)] bg-[var(--primary-soft)]/50'
                          : 'border-[var(--line)] bg-[var(--bg)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-base">
                            {locale === 'ar' ? plan.nameAr : plan.nameEn}
                          </div>
                          <div className="text-xs text-[var(--mute)]">
                            {plan.durationMonths}{' '}
                            {locale === 'ar' ? (plan.durationMonths === 1 ? 'شهر' : 'شهور') : 'months'}
                            {(locale === 'ar' ? plan.descriptionAr : plan.descriptionEn)
                              ? ` · ${locale === 'ar' ? plan.descriptionAr : plan.descriptionEn}`
                              : ''}
                          </div>
                          {pricing.extraDoctors > 0 && (
                            <div className="text-[11px] font-medium text-[var(--primary)] mt-1">
                              {locale === 'ar'
                                ? `الباقة ${pricing.baseAmount} + ${pricing.surchargeAmount} (+${pricing.surchargePct}% لـ ${pricing.extraDoctors} طبيب إضافي)`
                                : `Base ${pricing.baseAmount} + ${pricing.surchargeAmount} (+${pricing.surchargePct}% for ${pricing.extraDoctors} extra doctor${pricing.extraDoctors > 1 ? 's' : ''})`}
                            </div>
                          )}
                        </div>
                        <div className="text-end shrink-0">
                          <div className="font-bold font-code text-base tabular-nums text-[var(--primary)]">
                            {pricing.totalAmount} {plan.currency}
                          </div>
                          <div className="text-[11px] font-code text-[var(--mute)] tabular-nums">
                            {perMonth} {plan.currency}/mo
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedPlan && (() => {
                const activePricing = calculateMultiDoctorPricing(selectedPlan.amount, effectiveNewDoctorCount);
                return (
                <div className="space-y-3 pt-3 border-t border-[var(--line)]">
                  {activePricing.extraDoctors > 0 && (
                    <div className="p-3 rounded-[12px] bg-[var(--sky-soft)]/45 border border-[var(--sky)]/30 text-xs space-y-1">
                      <div className="font-semibold text-[var(--ink)]">
                        {locale === 'ar'
                          ? `تفاصيل اشتراك فريق رعاية (${activePricing.doctorCount} أطباء/معالجين)`
                          : `Multi-doctor care team pricing (${activePricing.doctorCount} doctors)`}
                      </div>
                      <div className="flex justify-between text-[var(--ink-2)] tabular-nums">
                        <span>{locale === 'ar' ? 'سعر الباقة الأساسي:' : 'Base plan price:'}</span>
                        <span>{activePricing.baseAmount} {selectedPlan.currency}</span>
                      </div>
                      <div className="flex justify-between text-[var(--ink-2)] tabular-nums">
                        <span>
                          {locale === 'ar'
                            ? `إضافة ${activePricing.extraDoctors} طبيب (+${activePricing.surchargePct}%):`
                            : `${activePricing.extraDoctors} extra doctor (+${activePricing.surchargePct}%):`}
                        </span>
                        <span>+{activePricing.surchargeAmount} {selectedPlan.currency}</span>
                      </div>
                      <div className="flex justify-between font-bold text-[var(--primary)] border-t border-[var(--line)] pt-1 tabular-nums">
                        <span>{locale === 'ar' ? 'الإجمالي المطلوب:' : 'Total due:'}</span>
                        <span>{activePricing.totalAmount} {selectedPlan.currency}</span>
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs text-[var(--mute)] mb-1">
                        {locale === 'ar' ? 'وسيلة الدفع' : 'Payment Method'}
                      </label>
                      <select
                        value={payMethod}
                        onChange={(e) =>
                          setPayMethod(e.target.value as Exclude<PaymentMethod, 'admin_manual'>)
                        }
                        className="w-full min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                      >
                        <option value="instapay">InstaPay</option>
                        <option value="bank_transfer">
                          {locale === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}
                        </option>
                        <option value="card">{locale === 'ar' ? 'بطاقة بنكية' : 'Card'}</option>
                        <option value="cash">{locale === 'ar' ? 'نقدي بالعيادة' : 'Clinic Cash'}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--mute)] mb-1">
                        {locale === 'ar' ? 'رقم المرجع (اختياري)' : 'Reference (optional)'}
                      </label>
                      <input
                        type="text"
                        value={payReference}
                        onChange={(e) => setPayReference(e.target.value)}
                        placeholder="TXN-1234"
                        className="w-full min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                      />
                    </div>
                  </div>

                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={submittingPayment}
                    onClick={async () => {
                      setSubmittingPayment(true);
                      try {
                        await submitPatientPaymentRequest({
                          patientUid: profile.uid,
                          patientName: profile.displayName,
                          plan: selectedPlan,
                          paymentKind: 'subscription',
                          doctorCount: activePricing.doctorCount,
                          baseAmount: activePricing.baseAmount,
                          surchargeAmount: activePricing.surchargeAmount,
                          totalAmount: activePricing.totalAmount,
                          method: payMethod,
                          referenceCode: payReference,
                        });
                        setPayReference('');
                        showToast(
                          locale === 'ar'
                            ? 'تم إرسال طلب الاشتراك للمراجعة'
                            : 'Subscription payment request submitted'
                        );
                        await loadBilling();
                      } finally {
                        setSubmittingPayment(false);
                      }
                    }}
                  >
                    <CreditCard className="w-4 h-4" strokeWidth={1.75} />
                    <span>
                      {submittingPayment
                        ? t(locale, 'loading')
                        : locale === 'ar'
                        ? `طلب تفعيل (${activePricing.totalAmount} ${selectedPlan.currency})`
                        : `Submit Request (${activePricing.totalAmount} ${selectedPlan.currency})`}
                    </span>
                  </Button>
                </div>
                );
              })()}
            </>
          )}
        </Card>

        {myPayments.length > 0 && (
          <Card className="space-y-3">
            <h3 className="font-semibold">{locale === 'ar' ? 'سجل مدفوعاتي' : 'My Payment History'}</h3>
            <div className="divide-y divide-[var(--line)] text-sm">
              {myPayments.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">
                      {p.paymentKind === 'upgrade_doctor_slot'
                        ? locale === 'ar'
                          ? `ترقية عدد الأطباء (${p.previousDoctorCount ?? 1} ← ${p.doctorCount ?? 2})`
                          : `Doctor Slot Upgrade (${p.previousDoctorCount ?? 1} → ${p.doctorCount ?? 2})`
                        : p.planName}
                    </div>
                    <div className="text-xs text-[var(--mute)] font-code tabular-nums">
                      {p.amount} {p.currency} · {p.method}
                      {p.referenceCode ? ` · ${p.referenceCode}` : ''}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-code font-semibold ${
                      p.status === 'paid'
                        ? 'text-[var(--safe)]'
                        : p.status === 'pending'
                        ? 'text-[var(--warm)]'
                        : 'text-[var(--danger)]'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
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
            {locale === 'ar'
              ? byForm(`اكتب "${requiredWord}" للتأكيد:`, `اكتبي "${requiredWord}" للتأكيد:`)
              : `Type "${requiredWord}" to confirm:`}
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
          {!profile.addressForm && (
            <Card className="space-y-3 border-[var(--lavender)]/40 bg-[var(--lavender-soft)]/30">
              <div className="space-y-1">
                <h2 className="text-lg font-bold">{t(locale, 'S04b_title', 'unspecified')}</h2>
                <p className="text-sm text-[var(--ink-2)] leading-relaxed">{t(locale, 'S04b_sub')}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(['female', 'male', 'unspecified'] as const).map((f) => (
                  <Button
                    key={f}
                    variant="secondary"
                    onClick={() => onUpdateProfile({ addressForm: f })}
                  >
                    {t(
                      locale,
                      f === 'female' ? 'S04b_female' : f === 'male' ? 'S04b_male' : 'S04b_unspecified',
                      'unspecified'
                    )}
                  </Button>
                ))}
              </div>
            </Card>
          )}
          {linksAsMember.filter((l) => l.type === 'relative' && l.status === 'active').length > 0 && (
            <div className="inline-flex p-1 rounded-[14px] bg-[var(--surface)] border border-[var(--line)]">
              <button
                type="button"
                onClick={() => setHomeSegment('mine')}
                className={`px-4 py-2 rounded-[10px] text-sm font-medium cursor-pointer ${
                  homeSegment === 'mine'
                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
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
                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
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
            <div className="space-y-5">
              {/* Surface urgent unacknowledged relative safety alert notices right in main user UI */}
              {openRelativeNotices.length > 0 && (
                <Card className="border-[var(--danger)]/45 bg-[var(--danger)]/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <ShieldAlert className="w-6 h-6 text-[var(--danger)] shrink-0" strokeWidth={1.85} />
                    <div>
                      <div className="font-bold text-sm text-[var(--danger)]">
                        {locale === 'ar'
                          ? `${openRelativeNotices[0].subjectName} قد يحتاج دعمك الآن`
                          : `${openRelativeNotices[0].subjectName} may need your support now`}
                      </div>
                      <div className="text-xs text-[var(--ink-2)]">
                        {locale === 'ar'
                          ? 'افتح تبويب «اللي بتابعهم» للتواصل والاطمئنان عليه.'
                          : 'Open "People I support" to check in and confirm.'}
                      </div>
                    </div>
                  </div>
                  <Button variant="danger" onClick={() => setHomeSegment('supporting')}>
                    {t(locale, 'S09_segmentSupporting')}
                  </Button>
                </Card>
              )}

              {/* Active Free Trial Notice Strip (not shown to supporter-only relatives) */}
              {entitlement.status === 'active_trial' && !supporterOnly && (
                <Card className="py-3 px-4 border-[var(--sky)]/35 bg-[var(--sky-soft)]/35 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-sm">
                    <Clock className="w-4 h-4 text-[var(--sky)] shrink-0" strokeWidth={1.85} />
                    <span>
                      {locale === 'ar'
                        ? `فترة تجريبية مجانية: متبقي ${entitlement.trialDaysRemaining} من ${entitlement.trialDaysTotal} يوم`
                        : `Free trial: ${entitlement.trialDaysRemaining} of ${entitlement.trialDaysTotal} days left`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubMode('subscription')}
                    className="text-xs font-semibold text-[var(--primary)] underline cursor-pointer"
                  >
                    {locale === 'ar' ? 'عرض الباقات' : 'View plans'}
                  </button>
                </Card>
              )}

              {/* Supporter-only relative whose trial ended: no paywall, just an optional offer */}
              {supporterOnly && entitlement.requiresSubscription ? (
                <Card className="space-y-4 border-[var(--sage)]/45 bg-[var(--sage-soft)]/30">
                  <div className="space-y-1">
                    <h2 className="text-xl font-bold">{t(locale, 'S09_supporterFreeTitle')}</h2>
                    <p className="text-sm text-[var(--ink-2)] leading-relaxed">
                      {t(locale, 'S09_supporterFreeBody')}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Button variant="primary" onClick={() => setHomeSegment('supporting')}>
                      {t(locale, 'S09_supporterOpen')}
                    </Button>
                    <Button variant="secondary" onClick={() => setSubMode('subscription')}>
                      {t(locale, 'S09_trackMyself')}
                    </Button>
                  </div>
                </Card>
              ) : /* Trial Expired -> Mandated Subscription Gate */
              entitlement.requiresSubscription ? (
                <Card className="space-y-4 border-[var(--warm)]/45 bg-[var(--warm-soft)]/25">
                  <div className="flex items-start gap-3.5">
                    <div className="w-12 h-12 rounded-[16px] bg-[var(--warm-soft)] text-[var(--warm)] flex items-center justify-center shrink-0">
                      <CreditCard className="w-6 h-6" strokeWidth={1.85} />
                    </div>
                    <div className="space-y-1">
                      <h2 className="text-xl font-bold">
                        {entitlement.hasPendingPayment
                          ? locale === 'ar'
                            ? 'طلب الاشتراك قيد المراجعة'
                            : 'Subscription Approval Pending'
                          : locale === 'ar'
                          ? 'انتهت الفترة التجريبية — الاشتراك مطلوب للمتابعة'
                          : 'Free Trial Ended — Subscription Required'}
                      </h2>
                      <p className="text-sm text-[var(--ink-2)] leading-relaxed">
                        {entitlement.hasPendingPayment
                          ? locale === 'ar'
                            ? 'وصلنا طلب الدفع الخاص بك. فور تأكيده من الإدارة ستعود متابعتك اليومية والمحادثة للعمل تلقائيًا.'
                            : 'Your payment request is under admin review. Daily check-ins and AI chat resume as soon as it is confirmed.'
                          : locale === 'ar'
                          ? byForm(
                              `انتهت فترة التجربة المجانية (${entitlement.trialDaysTotal} يوم). اشترك في باقة شهرية أو لعدة شهور للاستمرار في المتابعة اليومية والشات الذكي.`,
                              `انتهت فترة التجربة المجانية (${entitlement.trialDaysTotal} يوم). اشتركي في باقة شهرية أو لعدة شهور للاستمرار في المتابعة اليومية والشات الذكي.`
                            )
                          : `Your ${entitlement.trialDaysTotal}-day free trial has ended. Choose an Admin-managed monthly or multi-month plan to continue check-ins and AI support.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Button variant="primary" onClick={() => setSubMode('subscription')}>
                      <CreditCard className="w-4 h-4" strokeWidth={1.75} />
                      <span>
                        {entitlement.hasPendingPayment
                          ? locale === 'ar'
                            ? 'متابعة حالة الطلب / الباقات'
                            : 'View Request & Plans'
                          : locale === 'ar'
                          ? byForm('اختر باقة الاشتراك الآن', 'اختاري باقة الاشتراك الآن')
                          : 'Choose Subscription Plan'}
                      </span>
                    </Button>
                    {linksAsMember.some((l) => l.type === 'relative' && l.status === 'active') && (
                      <Button variant="secondary" onClick={() => setHomeSegment('supporting')}>
                        {t(locale, 'S09_segmentSupporting')}
                      </Button>
                    )}
                  </div>
                </Card>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-7 space-y-5">
                    {/* Today Check-in Hero Card with gentle botanical dawn wash */}
                    <Card
                      className="space-y-5"
                      style={{
                        background: doneToday
                          ? 'linear-gradient(145deg, var(--sage-soft) 0%, var(--surface) 58%, var(--sky-soft) 100%)'
                          : 'linear-gradient(145deg, var(--primary-soft) 0%, var(--surface) 55%, var(--warm-soft) 100%)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3.5">
                          <UserAvatar
                            uid={profile.uid}
                            name={profile.displayName}
                            photoUrl={subject.photoUrl || profile.photoUrl}
                            size="lg"
                            ring={doneToday ? 'sage' : 'coral'}
                          />
                          <div className="space-y-1.5">
                            <p className="text-sm font-medium text-[var(--ink-2)]">
                              {locale === 'ar' ? `أهلًا يا ${profile.displayName}` : `Hello, ${profile.displayName}`}
                            </p>
                            <h2 className="text-2xl sm:text-[26px] font-bold text-balance">
                              {doneToday ? t(locale, 'S09_doneTitle') : t(locale, 'S09_readyTitle')}
                            </h2>
                          {!doneToday && (
                            <p className="text-sm text-[var(--ink-2)] leading-relaxed">{t(locale, 'S09_readySub')}</p>
                          )}
                          </div>
                        </div>

                        <div
                          className="w-12 h-12 rounded-[16px] flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: doneToday ? 'var(--sage-soft)' : 'var(--warm-soft)',
                            color: doneToday ? 'var(--sage)' : 'var(--warm)',
                          }}
                        >
                          {doneToday ? (
                            <Check className="w-6 h-6" strokeWidth={2.2} />
                          ) : (
                            <Sun className="w-6 h-6" strokeWidth={1.85} />
                          )}
                        </div>
                      </div>

                      {/* 7-day calm check-in rhythm */}
                      <div className="grid grid-cols-7 gap-1.5 pt-1">
                        {rhythmDays.map((d) => (
                          <div key={d.dateStr} className="flex flex-col items-center gap-1.5">
                            <span className="text-[11px] font-medium text-[var(--mute)]">{d.label}</span>
                            <div
                              className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors ${
                                d.done
                                  ? 'bg-[var(--sage)] border-[var(--sage)] text-white'
                                  : d.isToday
                                  ? 'bg-[var(--warm-soft)] border-[var(--warm)] text-[var(--warm)]'
                                  : 'bg-[var(--surface)]/80 border-[var(--line)] text-transparent'
                              }`}
                            >
                              {d.done ? (
                                <Check className="w-4 h-4" strokeWidth={2.4} />
                              ) : d.isToday ? (
                                <span className="w-2 h-2 rounded-full bg-[var(--warm)]" />
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>

                      {!doneToday ? (
                        <Button variant="primary" className="w-full sm:w-auto" onClick={startCheckin}>
                          <Sparkles className="w-4 h-4" strokeWidth={1.85} />
                          <span>{t(locale, 'S09_startCheckin')}</span>
                        </Button>
                      ) : (
                        <div className="flex flex-wrap gap-3">
                          <Button variant="lavender" onClick={() => openGatedFeature(() => setSubMode('chat'))}>
                            <MessageCircle className="w-4 h-4" strokeWidth={1.85} />
                            <span>{t(locale, 'S09_talkMore')}</span>
                          </Button>
                          <Button variant="secondary" onClick={startCheckin}>
                            {locale === 'ar' ? 'تحديث إجابات النهارده' : 'Update today’s check-in'}
                          </Button>
                        </div>
                      )}
                    </Card>

                    {dueQs.length > 0 && (
                      <Card className="space-y-3 border-[var(--primary)]/30">
                        <div>
                          <h3 className="font-semibold text-[16px]">
                            {locale === 'ar' ? 'أسئلة كل أسبوعين' : 'Two-week questions'}
                          </h3>
                          <p className="text-sm text-[var(--ink-2)]">
                            {locale === 'ar'
                              ? `${dueQs.length > 1 ? 'حوالي ٥ دقايق' : 'حوالي ٣ دقايق'} — بتساعد طبيبك يشوف الصورة كاملة.`
                              : `About ${dueQs.length > 1 ? 5 : 3} minutes — helps your doctor see the full picture.`}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {dueQs.map((id) => (
                            <Button
                              key={id}
                              variant="secondary"
                              onClick={() => {
                                setActiveQuestionnaire(id);
                                setSubMode('questionnaire');
                              }}
                            >
                              {QUESTIONNAIRES[id].name}
                            </Button>
                          ))}
                        </div>
                      </Card>
                    )}

                    {/* Mobile-friendly colorful quick actions */}
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => openGatedFeature(() => setSubMode('chat'))}
                        className="p-4 rounded-[20px] border border-[var(--lavender)]/25 bg-[var(--lavender-soft)]/70 hover:border-[var(--lavender)]/60 text-start active:scale-[0.98] transition-all cursor-pointer space-y-2.5"
                      >
                        <div className="w-10 h-10 rounded-[14px] bg-[var(--surface)] text-[var(--lavender)] flex items-center justify-center">
                          <MessageCircle className="w-5 h-5" strokeWidth={1.85} />
                        </div>
                        <div>
                          <div className="font-semibold text-[15px] text-[var(--ink)]">
                            {locale === 'ar' ? 'فضفض شوية' : 'Talk freely'}
                          </div>
                          <div className="text-xs text-[var(--ink-2)]">
                            {locale === 'ar' ? byForm('مساحة هادية ليك', 'مساحة هادية ليكي') : 'A quiet space'}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setTab('circle')}
                        className="p-4 rounded-[20px] border border-[var(--sky)]/25 bg-[var(--sky-soft)]/70 hover:border-[var(--sky)]/60 text-start active:scale-[0.98] transition-all cursor-pointer space-y-2.5"
                      >
                        <div className="w-10 h-10 rounded-[14px] bg-[var(--surface)] text-[var(--sky)] flex items-center justify-center">
                          <HeartHandshake className="w-5 h-5" strokeWidth={1.85} />
                        </div>
                        <div>
                          <div className="font-semibold text-[15px] text-[var(--ink)]">
                            {t(locale, 'S09_circleTitle')}
                          </div>
                          <div className="text-xs text-[var(--ink-2)] tabular-nums">
                            {activeDoctors.length}{' '}
                            {locale === 'ar'
                              ? activeDoctors.length === 1
                                ? 'طبيب'
                                : 'أطباء'
                              : activeDoctors.length === 1
                              ? 'doctor'
                              : 'doctors'}{' '}
                            · {activeRelatives.length} {locale === 'ar' ? 'أقارب' : 'family'}
                          </div>
                        </div>
                      </button>
                    </div>

                {/* Daily checklist from the doctor's medication plan & taper status */}
                <PatientMedicationsCard
                  locale={locale}
                  medications={medications}
                  medicationLogs={medicationLogs}
                  onSaveEntries={async (entries) => {
                    await upsertMedicationLogEntries({
                      subjectUid: subject.uid,
                      dateId: localDateId(),
                      entries,
                      source: 'home',
                    });
                    showToast(
                      locale === 'ar'
                        ? 'تم تسجيل جميع أدوية اليوم كمأخوذة ✓'
                        : 'All medications logged as taken for today ✓'
                    );
                    await loadMedicationsData();
                  }}
                  onSaveEntry={async (entry) => {
                    await upsertMedicationLogEntries({
                      subjectUid: subject.uid,
                      dateId: localDateId(),
                      entries: [entry],
                      source: 'home',
                    });
                    if (
                      entry.status === 'missed' &&
                      (entry.missedReason === 'side_effects' || entry.isTapering)
                    ) {
                      await raiseAlert({
                        subject,
                        subjectName: profile.displayName,
                        country: profile.country,
                        level: 1,
                        reasons: [
                          entry.missedReason === 'side_effects'
                            ? `Missed ${entry.medName} (${entry.prescribedDoseAmount}${entry.prescribedDoseUnit}) due to side effects`
                            : `Missed tapering dose: ${entry.medName} (${entry.prescribedDoseAmount}${entry.prescribedDoseUnit})`,
                        ],
                        source: 'rules',
                        safetyScreenShown: false,
                        links: linksAsSubject,
                      }).catch(() => {});
                      showToast(
                        locale === 'ar'
                          ? 'اتسجّلت الجرعة، وطبيبك هيشوف ده في ملفك.'
                          : 'Saved — your doctor will see this in your record.'
                      );
                    } else {
                      showToast(
                        entry.status === 'taken'
                          ? locale === 'ar'
                            ? `تم تسجيل أخذ ${entry.medName}`
                            : `Logged ${entry.medName} as taken`
                          : locale === 'ar'
                          ? `تم تسجيل تفويت ${entry.medName}`
                          : `Logged ${entry.medName} as missed`
                      );
                    }
                    await loadMedicationsData();
                  }}
                />

                {/* Next Appointment Card */}
                {subject.nextAppointmentAt && (
                  <Card className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-[14px] bg-[var(--sky-soft)] text-[var(--sky)] flex items-center justify-center shrink-0">
                      <Calendar className="w-5 h-5" strokeWidth={1.85} />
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
                  <Card key={pl.id} className="border-[var(--warm)] bg-[var(--warm-soft)]/35 space-y-3">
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
                          if (pl.type === 'doctor' && doctorSlotAccess.needsUpgrade) {
                            routeToDoctorUpgrade();
                            return;
                          }
                          await confirmLinkInvite(subject.uid, pl, true, linksAsSubject);
                          notifyEvent({ type: 'circle_joined', linkId: pl.id });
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
                          <defs>
                            <linearGradient id="moodMiniFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--mute)' }} />
                          <YAxis domain={[0, 10]} hide />
                          <Tooltip />
                          <Area
                            type="monotone"
                            dataKey="mood"
                            stroke="var(--primary)"
                            fill="url(#moodMiniFill)"
                            strokeWidth={2.5}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </Card>

                {/* Care Circle strip (interactive member buttons, zero static pill clutter) */}
                <Card className="space-y-3.5">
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
                    {activeDoctors.map((docLink) => (
                      <button
                        key={docLink.id}
                        type="button"
                        onClick={() => {
                          setSelectedPerson(docLink);
                          setSubMode('person_detail');
                        }}
                        className="flex items-center gap-2.5 pe-3.5 ps-1.5 py-1.5 rounded-full bg-[var(--sky-soft)]/70 border border-[var(--sky)]/25 text-sm font-medium text-[var(--ink)] hover:border-[var(--sky)] cursor-pointer transition-colors"
                      >
                        <UserAvatar
                          uid={docLink.memberUid}
                          name={docLink.memberName}
                          photoUrl={doctorPhotoMap[docLink.memberUid]}
                          size="xs"
                          ring="primary"
                        />
                        <span>{docLink.memberName}</span>
                      </button>
                    ))}
                    {activeRelatives.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setSelectedPerson(r);
                          setSubMode('person_detail');
                        }}
                        className="flex items-center gap-2.5 pe-3.5 ps-1.5 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--line)] text-sm font-medium text-[var(--ink)] hover:border-[var(--primary)]/50 cursor-pointer transition-colors"
                      >
                        <UserAvatar
                          uid={r.memberUid}
                          name={r.memberName}
                          size="xs"
                          ring="subtle"
                        />
                        <span>{r.memberName}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        openGatedFeature(() => {
                          setTab('circle');
                          setSubMode('add_circle');
                        })
                      }
                      className="w-10 h-10 rounded-[14px] border border-dashed border-[var(--primary)] text-[var(--primary)] hover:bg-[var(--primary-soft)]/50 flex items-center justify-center cursor-pointer transition-colors"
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
        </div>
      )}

      {/* TAB: TRENDS (S11) */}
      {tab === 'trends' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <h2 className="text-2xl font-bold">{t(locale, 'S11_title')}</h2>
            <div className="inline-flex p-1 rounded-[14px] bg-[var(--surface)] border border-[var(--line)]">
              {([7, 30, 90] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setTrendRange(r)}
                  className={`px-3.5 py-1.5 rounded-[10px] text-sm font-medium tabular-nums cursor-pointer transition-colors ${
                    trendRange === r ? 'bg-[var(--primary)] text-[var(--on-primary)]' : 'text-[var(--ink-2)]'
                  }`}
                >
                  {r} {locale === 'ar' ? 'يوم' : 'd'}
                </button>
              ))}
            </div>
          </div>

          {entitlement.requiresSubscription ? (
            <Card className="py-10 text-center space-y-4">
              <p className="text-[var(--ink-2)]">
                {locale === 'ar'
                  ? 'انتهت الفترة التجريبية — اشترك لعرض تحليلات التطور والمزاج الكاملة.'
                  : 'Your free trial has ended — subscribe to unlock full mood and sleep trends.'}
              </p>
              <Button variant="primary" onClick={() => setSubMode('subscription')}>
                {locale === 'ar' ? 'عرض باقات الاشتراك' : 'View Subscription Plans'}
              </Button>
            </Card>
          ) : chartData.length < 2 ? (
            <Card className="py-12 text-center text-[var(--ink-2)]">{t(locale, 'S11_empty')}</Card>
          ) : (
            <div className="space-y-5">
              {/* Calm colorful summary tiles */}
              <div className="grid grid-cols-2 gap-3.5">
                <Card
                  className="flex items-center gap-3.5"
                  style={{
                    background: 'linear-gradient(135deg, var(--primary-soft) 0%, var(--surface) 75%)',
                  }}
                >
                  <div className="w-11 h-11 rounded-[14px] bg-[var(--surface)] text-[var(--primary)] flex items-center justify-center shrink-0">
                    <Sun className="w-5 h-5" strokeWidth={1.85} />
                  </div>
                  <div>
                    <div className="text-xs text-[var(--ink-2)]">
                      {locale === 'ar' ? 'متوسط المزاج' : 'Avg mood'}
                    </div>
                    <div className="text-2xl font-bold tabular-nums text-[var(--ink)]">
                      {trendStats.avgMood}
                    </div>
                  </div>
                </Card>

                <Card
                  className="flex items-center gap-3.5"
                  style={{
                    background: 'linear-gradient(135deg, var(--warm-soft) 0%, var(--surface) 75%)',
                  }}
                >
                  <div className="w-11 h-11 rounded-[14px] bg-[var(--surface)] text-[var(--warm)] flex items-center justify-center shrink-0">
                    <Moon className="w-5 h-5" strokeWidth={1.85} />
                  </div>
                  <div>
                    <div className="text-xs text-[var(--ink-2)]">
                      {locale === 'ar' ? 'متوسط النوم' : 'Avg sleep'}
                    </div>
                    <div className="text-2xl font-bold tabular-nums text-[var(--ink)]">
                      {trendStats.avgSleep}
                      <span className="text-sm font-normal text-[var(--mute)] ms-1">
                        {locale === 'ar' ? 'س' : 'h'}
                      </span>
                    </div>
                  </div>
                </Card>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <MoodTrendChart checkins={checkins} days={trendRange} locale={locale} />
                <SleepBarsChart checkins={checkins} days={trendRange} locale={locale} />
                <HabitsCalendar checkins={checkins} medicationLogs={medicationLogs} days={trendRange} locale={locale} />
                <WhatHelpsCard checkins={checkins} locale={locale} />
              </div>

              {medicationLogs.length > 0 && (() => {
                const adh = summarizeAllMedicationsAdherence(medicationLogs);
                return (
                  <Card className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-base">
                        {locale === 'ar' ? 'الالتزام بالأدوية' : 'Medication Adherence'}
                      </h3>
                      <span className="font-code font-bold text-lg text-[var(--primary)]">
                        {adh.overallPct !== null ? `${adh.overallPct}%` : '—'}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--mute)]">
                      {adh.takenTotal} {locale === 'ar' ? 'جرعة أُخذت' : 'taken'} · {adh.missedTotal}{' '}
                      {locale === 'ar' ? 'جرعة فائتة' : 'missed'}
                    </div>
                    {adh.mostMissedMed && (
                      <div className="text-xs text-[var(--danger)] font-medium">
                        {locale === 'ar' ? 'أكثر دواء فائت:' : 'Most missed:'}{' '}
                        {adh.mostMissedMed.medName} ({adh.mostMissedMed.count})
                      </div>
                    )}
                  </Card>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* TAB: CIRCLE (S22) */}
      {tab === 'circle' && (
        <div className="max-w-2xl mx-auto space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-2xl font-bold">{t(locale, 'S22_title')}</h2>
            <Button variant="primary" onClick={() => openGatedFeature(() => setSubMode('add_circle'))}>
              <UserPlus className="w-4 h-4" strokeWidth={1.75} />
              <span>{t(locale, 'S22_addRelative')}</span>
            </Button>
          </div>

          {/* Join by Invite Code (rejects self-invite) */}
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
                  setJoinError('');
                  setJoinSuccess('');
                  try {
                    const peek = await getInviteByCode(joinCodeInput);
                    if (
                      peek &&
                      peek.status === 'open' &&
                      peek.creatorRole === 'doctor' &&
                      peek.creatorUid !== profile.uid &&
                      doctorSlotAccess.needsUpgrade
                    ) {
                      routeToDoctorUpgrade(peek.code);
                      return;
                    }
                    const inv = await acceptInviteCode({
                      code: joinCodeInput,
                      acceptorUid: profile.uid,
                      acceptorName: profile.displayName,
                    });
                    setJoinCodeInput('');
                    setPendingUpgradeInviteCode('');
                    setJoinSuccess(
                      locale === 'ar'
                        ? `تم قبول دعوة ${inv.creatorName} بنجاح`
                        : `Accepted invite from ${inv.creatorName}`
                    );
                    await onReload();
                  } catch (e) {
                    const raw = e instanceof Error ? e.message : '';
                    if (raw.includes('SELF_INVITE_FORBIDDEN')) {
                      setJoinError(
                        locale === 'ar'
                          ? 'مرفوض: لا يمكنك إضافة نفسك باستخدام كود دعوتك.'
                          : 'Rejected: You cannot add yourself using your own invite code.'
                      );
                    } else if (raw.includes('ALREADY_LINKED')) {
                      setJoinError(
                        locale === 'ar'
                          ? 'أنت مرتبط بالفعل بهذا الشخص.'
                          : 'You are already linked with this person.'
                      );
                    } else {
                      setJoinError(raw || (locale === 'ar' ? 'كود غير صالح' : 'Invalid code'));
                    }
                  }
                }}
              >
                {locale === 'ar' ? 'تأكيد' : 'Join'}
              </Button>
            </div>
            {joinError && <p className="text-xs text-[var(--danger)] font-medium">{joinError}</p>}
            {joinSuccess && <p className="text-xs text-[var(--primary)] font-medium">{joinSuccess}</p>}
          </Card>

          {/* Doctors / Care Team Section */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-[var(--mute)]">
              {locale === 'ar'
                ? `فريق الأطباء والمعالجين (${activeDoctors.length})`
                : `Doctors & Care Team (${activeDoctors.length})`}
            </h3>
            {activeDoctors.map((docLink) => {
              const role = resolveDoctorRole(docLink);
              const isPrescriber = role === 'psychiatrist';
              return (
                <Card
                  key={docLink.id}
                  onClick={() => {
                    setSelectedPerson(docLink);
                    setSubMode('person_detail');
                  }}
                  className="flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-[14px] bg-[var(--sky-soft)] text-[var(--sky)] flex items-center justify-center font-bold shrink-0">
                      د
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold truncate">د. {docLink.memberName}</div>
                      <div className="text-xs text-[var(--mute)] flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[var(--primary)]">
                          {getDoctorRoleLabel(role, locale)}
                        </span>
                        {isPrescriber && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{locale === 'ar' ? 'يصف الأدوية' : 'Prescribes meds'}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="text-sm font-medium text-[var(--sky)] shrink-0">
                    {locale === 'ar' ? 'إدارة' : 'Manage'}
                  </span>
                </Card>
              );
            })}
            <Card
              onClick={() => {
                if (doctorSlotAccess.needsUpgrade) {
                  routeToDoctorUpgrade();
                  return;
                }
                setInviteTargetType('doctor');
                setInviteDoctorRole(hasActivePrescriber ? 'psychologist' : 'psychiatrist');
                setSubMode('add_circle');
              }}
              className="text-center py-5 bg-[var(--sky-soft)]/45 border-[var(--sky)]/30 text-[var(--sky)] font-medium space-y-1"
            >
              <div>
                +{' '}
                {activeDoctors.length === 0
                  ? t(locale, 'S22_addDoctor')
                  : doctorSlotAccess.needsUpgrade
                  ? locale === 'ar'
                    ? 'ترقية الباقة لإضافة طبيب أو معالج آخر'
                    : 'Upgrade plan to add another doctor'
                  : locale === 'ar'
                  ? 'إضافة طبيب أو معالج آخر'
                  : 'Add another doctor or therapist'}
              </div>
              {activeDoctors.length >= 1 && (
                <div className="text-[11px] font-normal text-[var(--mute)]">
                  {doctorSlotAccess.needsUpgrade
                    ? locale === 'ar'
                      ? `مستخدم ${activeDoctors.length} من ${doctorSlotAccess.allowedSlots} — ادفع فرق السعر فقط (+50% من الباقة الأساسية)`
                      : `Using ${activeDoctors.length} of ${doctorSlotAccess.allowedSlots} slot(s) — pay only the difference (+50% of base plan)`
                    : locale === 'ar'
                    ? `لديك ${doctorSlotAccess.remainingSlots} مقعد متاح في باقتك الحالية`
                    : `${doctorSlotAccess.remainingSlots} paid slot(s) available on your current plan`}
                </div>
              )}
            </Card>
          </div>

          {/* Relatives Section */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-[var(--mute)]">{t(locale, 'S22_relatives')}</h3>
            {activeRelatives.map((rel, idx) => {
              const tones = [
                { bg: 'var(--sage-soft)', fg: 'var(--sage)' },
                { bg: 'var(--warm-soft)', fg: 'var(--warm)' },
                { bg: 'var(--lavender-soft)', fg: 'var(--lavender)' },
              ];
              const tone = tones[idx % tones.length];
              return (
                <Card
                  key={rel.id}
                  onClick={() => {
                    setSelectedPerson(rel);
                    setSubMode('person_detail');
                  }}
                  className="flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-11 h-11 rounded-[14px] flex items-center justify-center font-bold"
                      style={{ backgroundColor: tone.bg, color: tone.fg }}
                    >
                      {rel.memberName.slice(0, 1)}
                    </div>
                    <div>
                      <div className="font-semibold">{rel.memberName}</div>
                      <div className="text-xs text-[var(--mute)]">
                        {rel.relation} · {locale === 'ar' ? 'متصل' : 'Connected'}
                      </div>
                    </div>
                  </div>
                  <span className="text-sm font-medium text-[var(--primary)]">{locale === 'ar' ? 'إدارة' : 'Manage'}</span>
                </Card>
              );
            })}
          </div>

          <p className="text-xs text-[var(--mute)] text-center">{t(locale, 'S22_info')}</p>
        </div>
      )}

      {/* TAB: SETTINGS (S31) */}
      {tab === 'settings' && (
        <div className="max-w-lg mx-auto space-y-4">
          <h2 className="text-2xl font-bold">{t(locale, 'tabSettings')}</h2>
          <Card>
            <ProfilePhotoUploader
              uid={profile.uid}
              role="client"
              name={profile.displayName}
              photoUrl={subject.photoUrl || profile.photoUrl || null}
              locale={locale}
              onPhotoChanged={(nextUrl) => onPhotoChanged?.(nextUrl)}
            />
          </Card>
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
              <span className="flex items-center gap-2.5 font-medium">
                <span className="w-8 h-8 rounded-[10px] bg-[var(--warm-soft)] text-[var(--warm)] flex items-center justify-center">
                  <Palette className="w-4 h-4" strokeWidth={1.85} />
                </span>
                <span>{locale === 'ar' ? 'المظهر' : 'Theme'}</span>
              </span>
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
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-[var(--line)]">
              <span className="font-medium">{t(locale, 'S04b_settingsLabel')}</span>
              <select
                value={profile.addressForm ?? ''}
                onChange={(e) => onUpdateProfile({ addressForm: e.target.value as AddressForm })}
                className="min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
              >
                {!profile.addressForm && <option value="" disabled>—</option>}
                <option value="female">{t(locale, 'S04b_female', 'unspecified')}</option>
                <option value="male">{t(locale, 'S04b_male', 'unspecified')}</option>
                <option value="unspecified">{t(locale, 'S04b_unspecified', 'unspecified')}</option>
              </select>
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
              onClick={() => setSubMode('subscription')}
              className="w-full px-5 py-4 flex items-center justify-between hover:bg-[var(--primary-soft)]/35 cursor-pointer border-b border-[var(--line)]"
            >
              <span className="flex items-center gap-3 font-medium">
                <span className="w-9 h-9 rounded-[12px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center">
                  <CreditCard className="w-4 h-4" strokeWidth={1.85} />
                </span>
                <span className="text-start">
                  <span className="block">{t(locale, 'S31_subscription')}</span>
                  <span className="block text-xs text-[var(--mute)] font-normal">
                    {entitlement.status === 'active_subscription' && mySubscription
                      ? `${locale === 'ar' ? 'نشط حتى' : 'Active until'} ${new Date(
                          mySubscription.expiresAt
                        ).toLocaleDateString()}`
                      : entitlement.isDoctorFreeTier
                      ? locale === 'ar'
                        ? 'مجاني (>١٠ مرضى مرتبطين)'
                        : 'Free Doctor Access (>10 Patients)'
                      : entitlement.status === 'active_trial'
                      ? locale === 'ar'
                        ? `فترة تجريبية: متبقي ${entitlement.trialDaysRemaining} يوم`
                        : `Free trial: ${entitlement.trialDaysRemaining} days left`
                      : locale === 'ar'
                      ? 'انتهت التجربة — الاشتراك مطلوب'
                      : 'Trial ended — subscription required'}
                  </span>
                </span>
              </span>
              <BackIcon locale={locale === 'ar' ? 'en' : 'ar'} />
            </button>
            <button
              type="button"
              onClick={() => setSubMode('privacy')}
              className="w-full px-5 py-4 flex items-center justify-between hover:bg-[var(--lavender-soft)]/40 cursor-pointer border-b border-[var(--line)]"
            >
              <span className="flex items-center gap-3 font-medium">
                <span className="w-9 h-9 rounded-[12px] bg-[var(--lavender-soft)] text-[var(--lavender)] flex items-center justify-center">
                  <Shield className="w-4 h-4" strokeWidth={1.85} />
                </span>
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

          <PWAInstallButton locale={locale} variant="secondary" className="w-full" />
        </div>
      )}

      {/* C02 BottomNav (mobile/tablet thumb zone + calm colorful active highlights) */}
      <nav
        className="fixed bottom-0 inset-x-0 z-30 pb-safe bg-[var(--surface)]/92 backdrop-blur-md border-t border-[var(--line)]"
        aria-label="Primary navigation"
      >
        <div className="max-w-2xl mx-auto grid grid-cols-4 h-16">
          {[
            {
              id: 'home' as PatientTab,
              label: t(locale, 'tabHome'),
              icon: Home,
              activeColor: 'var(--primary)',
              activeSoft: 'var(--primary-soft)',
            },
            {
              id: 'trends' as PatientTab,
              label: t(locale, 'tabTrends'),
              icon: TrendingUp,
              activeColor: 'var(--warm)',
              activeSoft: 'var(--warm-soft)',
            },
            {
              id: 'circle' as PatientTab,
              label: t(locale, 'tabCircle'),
              icon: Users,
              badge: pendingLinks.length > 0,
              activeColor: 'var(--sky)',
              activeSoft: 'var(--sky-soft)',
            },
            {
              id: 'settings' as PatientTab,
              label: t(locale, 'tabSettings'),
              icon: Settings,
              activeColor: 'var(--lavender)',
              activeSoft: 'var(--lavender-soft)',
            },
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
                style={active ? { color: item.activeColor } : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                  active ? 'font-semibold' : 'text-[var(--mute)]'
                }`}
              >
                <span
                  className="px-3.5 py-1 rounded-full transition-colors"
                  style={active ? { backgroundColor: item.activeSoft } : undefined}
                >
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.2 : 1.75} />
                </span>
                <span className="text-[11px]">{item.label}</span>
                {item.badge && (
                  <span className="absolute top-2 ms-6 w-2 h-2 rounded-full bg-[var(--warm)]" />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
