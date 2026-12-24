import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  Banknote,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  KeyRound,
  Pill,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { t } from '../shared/i18n';
import { UserAvatar } from '../components/UserAvatar';
import {
  CareInvite,
  CareLink,
  ChatMessage,
  ClinicalAlert,
  DailyCheckin,
  DailyMedicationLog,
  DoctorCommission,
  DoctorNote,
  DoctorProfile,
  DoctorSettlement,
  Locale,
  Medication,
  PreVisitSummary,
  ProtocolModuleId,
  QuestionnaireResult,
  RelativeReport,
  RiskLevel,
  SubjectRecord,
  UserProfile,
} from '../shared/types';
import {
  canLinkPrescribe,
  getDoctorRoleLabel,
  resolveDoctorRole,
} from '../shared/careTeam';
import {
  formatDose,
  localDateId,
  resolveEffectiveMedicationForDate,
  summarizeAllMedicationsAdherence,
} from '../shared/medications';
import {
  acceptInviteCode,
  acknowledgeAlert,
  createInviteCode,
  getDoctorProfile,
  getSubjectRecord,
  listAlertsForSubject,
  listChatMessages,
  listCheckins,
  listDoctorCommissionsForDoctor,
  listDoctorNotes,
  listDoctorSettlementsForDoctor,
  listMedicationLogs,
  listQuestionnaires,
  listMedications,
  listPreVisitSummaries,
  listRelativeReports,
  logAudit,
  registerDoctorProfile,
  savePreVisitSummary,
  scheduleAppointment,
  seedCompetitionDemoPersonas,
  updateSubjectProtocol,
} from '../lib/repository';
import {
  AdherenceCompletionStrip,
  BeforeAfterCard,
  buildTimelineEvents,
  DoctorTimelineChart,
  IndicatorHeatStrip,
  QuestionnaireTrendChart,
} from '../components/DoctorTrendCharts';
import { isModuleSelectable, MODULE_CATALOGUE } from '../shared/questionBank';
import { assessRiskRules, safetySeverityLabel, stabilityBandForScore } from '../shared/riskEngine';
import { acknowledgeNotificationsForAlert, notifyEvent } from '../lib/notifications';
import { generatePreVisitSummary } from '../lib/agentClient';
import { DoctorMedicationsPanel } from '../components/DoctorMedicationsPanel';
import { DoctorTeamNotesPanel } from '../components/DoctorTeamNotesPanel';
import { DoctorEarningsPanel } from '../components/DoctorEarningsPanel';
import { AccountSettingsPanel } from '../components/AccountSettingsPanel';
import {
  BackIcon,
  BottomShortcutNav,
  Button,
  Card,
  RiskBadge,
  StabilityBadge,
  type BottomShortcutNavItem,
} from '../components/ui';

interface PatientRow {
  link: CareLink;
  subject: SubjectRecord;
}

export function DoctorPortal({
  profile,
  linksAsDoctor,
  isAdmin,
  onReload,
  onUpdateProfile,
  onPhotoChanged,
  onOpenNotifications,
  onSignOut,
}: {
  profile: UserProfile;
  linksAsDoctor: CareLink[];
  isAdmin: boolean;
  onReload: () => Promise<void>;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onPhotoChanged?: (nextUrl: string | null) => void;
  onOpenNotifications: () => void;
  onSignOut: () => void;
}) {
  const locale = profile.locale;
  const [doctorDoc, setDoctorDoc] = useState<DoctorProfile | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(true);

  // Registration form
  const [licenseNo, setLicenseNo] = useState('');
  const [authority, setAuthority] = useState(
    profile.country === 'AE' ? 'DHA / DOH' : profile.country === 'SA' ? 'SCFHS' : 'Egyptian Medical Syndicate'
  );
  const [clinicName, setClinicName] = useState('');
  const [regSaving, setRegSaving] = useState(false);

  // Triage List (D1)
  const [portalSection, setPortalSection] = useState<'patients' | 'earnings' | 'profile'>('patients');
  const [commissions, setCommissions] = useState<DoctorCommission[]>([]);
  const [settlements, setSettlements] = useState<DoctorSettlement[]>([]);
  const [loadingEarnings, setLoadingEarnings] = useState(false);
  const [earningsLoaded, setEarningsLoaded] = useState(false);
  const [rows, setRows] = useState<PatientRow[]>([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | 1 | 2 | 3>('all');
  const [seedingDemo, setSeedingDemo] = useState(false);

  // Selected Patient Detail (D2 / D3 / D4)
  const [activeRow, setActiveRow] = useState<PatientRow | null>(null);
  const [viewTab, setViewTab] = useState<'record' | 'meds' | 'notes' | 'summary' | 'manage'>('record');
  const [checkins, setCheckins] = useState<DailyCheckin[]>([]);
  const [alerts, setAlerts] = useState<ClinicalAlert[]>([]);
  const [relReports, setRelReports] = useState<RelativeReport[]>([]);
  const [summaries, setSummaries] = useState<PreVisitSummary[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [medicationLogs, setMedicationLogs] = useState<DailyMedicationLog[]>([]);
  const [doctorNotes, setDoctorNotes] = useState<DoctorNote[]>([]);
  const [questionnaires, setQuestionnaires] = useState<QuestionnaireResult[]>([]);
  const [chatMsgs, setChatMsgs] = useState<ChatMessage[]>([]);
  const [showFullChat, setShowFullChat] = useState(false);
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState('');

  // D4 Panels state
  const [ackNote, setAckNote] = useState('');
  const [ackCalled, setAckCalled] = useState(true);
  const [protocolDraft, setProtocolDraft] = useState<ProtocolModuleId[]>([]);
  const [apptDate, setApptDate] = useState(new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 16));
  const [patientInvite, setPatientInvite] = useState<CareInvite | null>(null);
  const [copiedInvite, setCopiedInvite] = useState<'code' | 'link' | null>(null);
  const [showRedeemCodeBox, setShowRedeemCodeBox] = useState(false);
  const [patientCodeInput, setPatientCodeInput] = useState('');
  const [redeemingCode, setRedeemingCode] = useState(false);
  const [redeemError, setRedeemError] = useState('');
  const [redeemSuccessMsg, setRedeemSuccessMsg] = useState('');

  const scopedDoctorLinks = useMemo(
    () => linksAsDoctor.filter((l) => l.type === 'doctor' && l.memberUid === profile.uid),
    [linksAsDoctor, profile.uid]
  );

  const linksSignature = scopedDoctorLinks.map((l) => `${l.id}:${l.status}`).join('|');

  const loadDoctorAndRows = async (isCancelled?: () => boolean) => {
    setLoadingDoc(true);
    try {
      const docProf = await getDoctorProfile(profile.uid);
      if (isCancelled?.()) return;
      setDoctorDoc(docProf);
      const activeDoctorLinks = scopedDoctorLinks.filter((l) => l.status === 'active');
      if (activeDoctorLinks.length > 0) {
        setLoadingRows(true);
        const loaded: PatientRow[] = [];
        for (const link of activeDoctorLinks) {
          if (isCancelled?.()) return;
          try {
            const subj = await getSubjectRecord(link.subjectUid);
            if (subj) loaded.push({ link, subject: subj });
          } catch {
            // Skip if patient withdrew consent
          }
        }
        if (isCancelled?.()) return;
        loaded.sort((a, b) => b.subject.currentRiskLevel - a.subject.currentRiskLevel);
        setRows(loaded);
        setLoadingRows(false);
      } else {
        setRows([]);
      }
    } finally {
      if (!isCancelled?.()) {
        setLoadingDoc(false);
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    loadDoctorAndRows(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [profile.uid, linksSignature]);

  const loadEarnings = async () => {
    setLoadingEarnings(true);
    try {
      const [comms, stls] = await Promise.all([
        listDoctorCommissionsForDoctor(profile.uid).catch(() => []),
        listDoctorSettlementsForDoctor(profile.uid).catch(() => []),
      ]);
      setCommissions(comms);
      setSettlements(stls);
      setEarningsLoaded(true);
    } finally {
      setLoadingEarnings(false);
    }
  };

  useEffect(() => {
    if (portalSection === 'earnings' && !earningsLoaded) {
      loadEarnings();
    }
  }, [portalSection, earningsLoaded, profile.uid]);

  const openPatientRecord = async (row: PatientRow) => {
    setActiveRow(row);
    setViewTab('record');
    setProtocolDraft(row.subject.protocolIds);
    setShowFullChat(false);
    setSummaryError('');
    logAudit({
      actorUid: profile.uid,
      action: 'doctor_open_record',
      subjectUid: row.subject.uid,
    }).catch(() => {});
    const [chk, alr, rep, sum, meds, mLogs, qs, notes] = await Promise.all([
      listCheckins(row.subject.uid, 30).catch(() => []),
      listAlertsForSubject(row.subject.uid, false).catch(() => []),
      listRelativeReports(row.subject.uid).catch(() => []),
      listPreVisitSummaries(row.subject.uid).catch(() => []),
      listMedications(row.subject.uid).catch(() => []),
      listMedicationLogs(row.subject.uid, 30).catch(() => []),
      listQuestionnaires(row.subject.uid, 30).catch(() => [] as QuestionnaireResult[]),
      listDoctorNotes(row.subject.uid).catch(() => [] as DoctorNote[]),
    ]);
    setQuestionnaires(qs ?? []);
    setCheckins(chk);
    setAlerts(alr);
    setRelReports(rep);
    setSummaries(sum);
    setMedications(meds);
    setMedicationLogs(mLogs);
    setDoctorNotes(notes);
    if (row.subject.consent.shareChatWithDoctor) {
      const msgs = await listChatMessages(row.subject.uid, 30).catch(() => []);
      setChatMsgs(msgs);
    } else {
      setChatMsgs([]);
    }
  };

  const reloadActiveDoctorNotes = async (subjectUid: string) => {
    const notes = await listDoctorNotes(subjectUid).catch(() => [] as DoctorNote[]);
    setDoctorNotes(notes);
  };

  const reloadActiveMedications = async (subjectUid: string) => {
    const [meds, mLogs] = await Promise.all([
      listMedications(subjectUid).catch(() => []),
      listMedicationLogs(subjectUid, 30).catch(() => []),
    ]);
    setMedications(meds);
    setMedicationLogs(mLogs);
  };

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (riskFilter !== 'all' && r.subject.currentRiskLevel !== riskFilter) return false;
      if (searchQuery.trim() && !r.subject.displayName.toLowerCase().includes(searchQuery.toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [rows, riskFilter, searchQuery]);

  if (loadingDoc) {
    return <div className="py-12 text-center text-[var(--mute)]">{t(locale, 'loading')}</div>;
  }

  // D0 Registration / Verification Gate
  if (!doctorDoc) {
    return (
      <div className="max-w-lg mx-auto py-6 space-y-6">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">
            {locale === 'ar' ? 'تسجيل حساب طبيب نفسي' : 'Clinician Verification Registration'}
          </h1>
          <p className="text-sm text-[var(--ink-2)]">
            {locale === 'ar'
              ? 'أدخل بيانات الترخيص الطبي لربط المرضى وإدارة البروتوكولات العلاجية.'
              : 'Enter your clinical license details to link patients and configure follow-up protocols.'}
          </p>
        </div>

        <Card className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium">
              {locale === 'ar' ? 'رقم الترخيص الطبي' : 'Medical License Number'}
            </label>
            <input
              type="text"
              value={licenseNo}
              onChange={(e) => setLicenseNo(e.target.value)}
              placeholder="EG-PSY-48219"
              dir="ltr"
              className="w-full min-h-[48px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] font-code"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium">
              {locale === 'ar' ? 'الجهة المانحة للترخيص' : 'Issuing Authority'}
            </label>
            <input
              type="text"
              value={authority}
              onChange={(e) => setAuthority(e.target.value)}
              className="w-full min-h-[48px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--bg)]"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium">
              {locale === 'ar' ? 'اسم العيادة أو المستشفى' : 'Clinic / Hospital Name'}
            </label>
            <input
              type="text"
              value={clinicName}
              onChange={(e) => setClinicName(e.target.value)}
              placeholder={locale === 'ar' ? 'عيادة السلام النفسية' : 'Al-Salam Mental Health Clinic'}
              className="w-full min-h-[48px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--bg)]"
            />
          </div>
          <Button
            variant="primary"
            className="w-full"
            disabled={regSaving || !licenseNo.trim() || !clinicName.trim()}
            onClick={async () => {
              setRegSaving(true);
              try {
                await registerDoctorProfile(profile.uid, {
                  displayName: profile.displayName,
                  licenseNo: licenseNo.trim(),
                  authority: authority.trim(),
                  country: profile.country,
                  clinicName: clinicName.trim(),
                });
                notifyEvent({ type: 'doctor_application' });
                await loadDoctorAndRows();
              } finally {
                setRegSaving(false);
              }
            }}
          >
            {regSaving ? t(locale, 'loading') : locale === 'ar' ? 'إرسال طلب الاعتماد' : 'Submit for Verification'}
          </Button>
        </Card>
      </div>
    );
  }

  if (doctorDoc.status === 'pending' && !isAdmin) {
    return (
      <div className="max-w-md mx-auto py-12 text-center space-y-4">
        <Card className="space-y-3">
          <h2 className="text-xl font-bold">
            {locale === 'ar' ? 'حسابك تحت المراجعة' : 'Your account is under review'}
          </h2>
          <p className="text-sm text-[var(--ink-2)]">
            {locale === 'ar'
              ? `رقم الترخيص ${doctorDoc.licenseNo} (${doctorDoc.authority}) قيد التحقق من فريق الإدارة.`
              : `License ${doctorDoc.licenseNo} (${doctorDoc.authority}) is awaiting admin verification.`}
          </p>
        </Card>
      </div>
    );
  }

  // ─── D2 / D3 / D4 Active Patient Detail View ───────────────────────────────
  if (activeRow) {
    const subj = activeRow.subject;
    const timelineEvents = buildTimelineEvents({ medications, alerts, relReports, questionnaires, locale });
    const subjHasMedPlan = medications.some((m) => {
      const st = resolveEffectiveMedicationForDate(m, localDateId()).state;
      return st === 'active' || st === 'tapering';
    });
    const openAlerts = alerts.filter((a) => !a.ackAt);
    const latestSummary = summaries[0];

    const doctorDetailNavItems: BottomShortcutNavItem[] = [
      {
        id: 'patients',
        label: locale === 'ar' ? 'المرضى' : 'Patients',
        icon: Users,
        active: true,
        onClick: () => {
          setActiveRow(null);
          setPortalSection('patients');
        },
        activeColor: 'var(--primary)',
        activeSoft: 'var(--primary-soft)',
      },
      {
        id: 'earnings',
        label: locale === 'ar' ? 'الأرباح' : 'Profits',
        icon: Banknote,
        active: false,
        onClick: () => {
          setActiveRow(null);
          setPortalSection('earnings');
        },
        activeColor: 'var(--warm)',
        activeSoft: 'var(--warm-soft)',
      },
      {
        id: 'alerts',
        label: locale === 'ar' ? 'الإشعارات' : 'Alerts',
        icon: Bell,
        active: false,
        onClick: onOpenNotifications,
        activeColor: 'var(--sky)',
        activeSoft: 'var(--sky-soft)',
      },
      {
        id: 'profile',
        label: locale === 'ar' ? 'الإعدادات' : 'Settings',
        icon: Settings,
        active: false,
        onClick: () => {
          setActiveRow(null);
          setPortalSection('profile');
        },
        activeColor: 'var(--lavender)',
        activeSoft: 'var(--lavender-soft)',
      },
    ];

    return (
      <div className="space-y-6 pb-24">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveRow(null)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
            >
              <BackIcon locale={locale} />
            </button>
            <UserAvatar
              uid={subj.uid}
              name={subj.displayName}
              photoUrl={subj.photoUrl}
              size="lg"
              ring={subj.currentRiskLevel >= 2 ? 'coral' : 'primary'}
            />
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold">{subj.displayName}</h1>
                <RiskBadge level={subj.currentRiskLevel} locale={locale} />
                {(() => {
                  const latest = checkins[0];
                  if (!latest) return null;
                  const computed =
                    typeof latest.scores.stabilityScore === 'number'
                      ? {
                          score: latest.scores.stabilityScore,
                          band: latest.scores.stabilityBand ?? stabilityBandForScore(latest.scores.stabilityScore),
                        }
                      : (() => {
                          const r = assessRiskRules({
                            scores: latest.scores,
                            freeText: latest.freeText,
                            recentCheckins: checkins.slice(1),
                          });
                          return { score: r.stabilityScore, band: r.stabilityBand };
                        })();
                  return <StabilityBadge score={computed.score} band={computed.band} locale={locale} />;
                })()}
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)]">
                  {getDoctorRoleLabel(resolveDoctorRole(activeRow.link), locale)}
                </span>
              </div>
              <div className="text-xs text-[var(--mute)] mt-1 flex items-center gap-2">
                <span>{subj.country}</span>
                <span aria-hidden="true">·</span>
                <span>{subj.protocolIds.join(' / ')}</span>
                {subj.nextAppointmentAt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {locale === 'ar' ? 'الميعاد الجاي:' : 'Next visit:'}{' '}
                      {new Date(subj.nextAppointmentAt).toLocaleDateString()}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="inline-flex flex-wrap p-1 rounded-[12px] bg-[var(--surface)] border border-[var(--line)]">
            {[
              { id: 'record' as const, label: locale === 'ar' ? 'سجل المتابعة' : 'Follow-up Record' },
              {
                id: 'meds' as const,
                label:
                  locale === 'ar'
                    ? `الأدوية (${medications.filter((m) => m.status !== 'stopped').length})`
                    : `Medications (${medications.filter((m) => m.status !== 'stopped').length})`,
              },
              {
                id: 'notes' as const,
                label:
                  locale === 'ar'
                    ? `ملاحظات الأطباء (${doctorNotes.length})`
                    : `Team Notes (${doctorNotes.length})`,
              },
              { id: 'summary' as const, label: locale === 'ar' ? 'ملخص ما قبل الجلسة' : 'Pre-Visit Summary' },
              { id: 'manage' as const, label: locale === 'ar' ? 'التنبيهات والبروتوكول' : 'Alerts & Protocol' },
            ].map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => setViewTab(tb.id)}
                className={`px-3.5 py-2 rounded-[8px] text-sm font-medium cursor-pointer whitespace-nowrap ${
                  viewTab === tb.id ? 'bg-[var(--primary)] text-[var(--on-primary)]' : 'text-[var(--ink-2)]'
                }`}
              >
                {tb.label}
              </button>
            ))}
          </div>
        </div>

        {/* D2 Record View */}
        {viewTab === 'record' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-5">
              <DoctorTimelineChart checkins={checkins} events={timelineEvents} locale={locale} />
              <IndicatorHeatStrip
                checkins={checkins}
                protocolIds={subj.protocolIds}
                hasMedicationPlan={subjHasMedPlan}
                locale={locale}
              />
              <QuestionnaireTrendChart results={questionnaires} locale={locale} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <AdherenceCompletionStrip checkins={checkins} medicationLogs={medicationLogs} locale={locale} />
                <BeforeAfterCard checkins={checkins} events={timelineEvents} locale={locale} />
              </div>

              <Card className="space-y-3">
                <h3 className="font-semibold text-lg">
                  {locale === 'ar' ? 'سجل الإجابات اليومية' : 'Daily Check-in Log'}
                </h3>
                <div className="divide-y divide-[var(--line)]">
                  {checkins.slice(0, 10).map((c, idx) => {
                    const fallback =
                      typeof c.scores.stabilityScore === 'number' && c.scores.safetySeverity !== undefined
                        ? null
                        : assessRiskRules({
                            scores: c.scores,
                            freeText: c.freeText,
                            recentCheckins: checkins.slice(idx + 1),
                          });
                    const stabilityScore = c.scores.stabilityScore ?? fallback?.stabilityScore ?? 100;
                    const stabilityBand =
                      c.scores.stabilityBand ?? fallback?.stabilityBand ?? stabilityBandForScore(stabilityScore);
                    const safetySev = c.scores.safetySeverity ?? fallback?.safetySeverity ?? 0;
                    return (
                      <div key={c.date} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-sm flex-wrap">
                            <span className="font-code font-semibold tabular-nums">{c.date}</span>
                            <RiskBadge level={c.riskLevel} locale={locale} />
                            <StabilityBadge score={stabilityScore} band={stabilityBand} locale={locale} />
                            {safetySev >= 1 && (
                              <span
                                className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
                                  safetySev >= 4
                                    ? 'bg-[var(--danger)]/10 border-[var(--danger)]/30 text-[var(--danger)]'
                                    : safetySev >= 2
                                    ? 'bg-[var(--risk-orange)]/10 border-[var(--risk-orange)]/30 text-[var(--risk-orange)]'
                                    : 'bg-[var(--risk-yellow)]/10 border-[var(--risk-yellow)]/30 text-[var(--risk-yellow)]'
                                }`}
                              >
                                {safetySeverityLabel(safetySev, locale)}
                              </span>
                            )}
                            <span className="text-xs text-[var(--mute)] tabular-nums">
                              Mood {c.scores.mood ?? '—'}/10 · Sleep {c.scores.sleepHours ?? '—'}h
                            </span>
                            {c.scores.missedMedicationNames && c.scores.missedMedicationNames.length > 0 && (
                              <span className="text-xs font-medium text-[var(--danger)]">
                                · {locale === 'ar' ? 'دواء فائت:' : 'Missed:'}{' '}
                                {c.scores.missedMedicationNames.join(', ')}
                              </span>
                            )}
                          </div>
                          {c.freeText && <p className="text-sm text-[var(--ink-2)]">{c.freeText}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>

            <div className="lg:col-span-4 space-y-5">
              {/* Compact Medication Snapshot */}
              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-base flex items-center gap-1.5">
                    <Pill className="w-4 h-4 text-[var(--primary)]" />
                    <span>{locale === 'ar' ? 'الأدوية الحالية' : 'Current Medications'}</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setViewTab('meds')}
                    className="text-xs text-[var(--primary)] font-semibold cursor-pointer"
                  >
                    {locale === 'ar' ? 'إدارة' : 'Manage'}
                  </button>
                </div>
                {(() => {
                  const todayStr = localDateId();
                  const currentMeds = medications.filter((m) => {
                    const eff = resolveEffectiveMedicationForDate(m, todayStr);
                    return eff.state === 'active' || eff.state === 'tapering';
                  });
                  const adh = summarizeAllMedicationsAdherence(medicationLogs);
                  if (currentMeds.length === 0) {
                    return (
                      <p className="text-xs text-[var(--mute)]">
                        {locale === 'ar'
                          ? 'لم تُضف أدوية لهذا المريض بعد.'
                          : "No medications in the doctor's plan yet."}
                      </p>
                    );
                  }
                  return (
                    <div className="space-y-2">
                      {adh.overallPct !== null && (
                        <div className="text-xs text-[var(--ink-2)] flex items-center justify-between">
                          <span>{locale === 'ar' ? 'نسبة الالتزام:' : 'Adherence:'}</span>
                          <span className="font-code font-bold">{adh.overallPct}%</span>
                        </div>
                      )}
                      {currentMeds.map((m) => {
                        const eff = resolveEffectiveMedicationForDate(m, todayStr);
                        return (
                          <div
                            key={m.id}
                            className={`p-2.5 rounded-[10px] border text-xs ${
                              eff.state === 'tapering'
                                ? 'border-[var(--warm)]/40 bg-[var(--warm-soft)]/25'
                                : 'border-[var(--line)] bg-[var(--bg)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold">{m.name}</span>
                              <span className="font-code text-[var(--primary)]">
                                {formatDose(eff.effectiveDoseAmount, eff.effectiveDoseUnit, locale)}
                              </span>
                            </div>
                            {eff.state === 'tapering' && eff.effectiveStopDate && (
                              <div className="text-[11px] text-[var(--warm)] mt-0.5">
                                {locale === 'ar'
                                  ? `تخفيف تدريجي · يتوقف ${eff.effectiveStopDate}`
                                  : `Tapering · stops ${eff.effectiveStopDate}`}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {adh.mostMissedMed && (
                        <div className="text-[11px] text-[var(--danger)] font-medium">
                          {locale === 'ar' ? 'الأكثر تفويتًا:' : 'Most missed:'}{' '}
                          {adh.mostMissedMed.medName} ({adh.mostMissedMed.count})
                        </div>
                      )}
                    </div>
                  );
                })()}
              </Card>

              {/* Relative Reports */}
              <Card className="space-y-3">
                <h3 className="font-semibold text-lg">
                  {locale === 'ar' ? 'تقارير القريب الموثوق' : 'Trusted Relative Reports'}
                </h3>
                {relReports.length === 0 ? (
                  <p className="text-sm text-[var(--mute)]">
                    {locale === 'ar' ? 'لا توجد تقارير أقارب بعد.' : 'No relative reports submitted yet.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {relReports.map((rep) => (
                      <div key={rep.id} className="p-3.5 rounded-[14px] bg-[var(--bg)] border border-[var(--line)] space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-sm">{rep.relativeName}</span>
                          <RiskBadge level={rep.riskLevel} locale={locale} />
                        </div>
                        {rep.answers.map((a) => (
                          <div key={a.questionId} className="text-xs text-[var(--ink-2)]">
                            <span className="font-medium">{a.label}:</span> {a.value}
                          </div>
                        ))}
                        {rep.freeText && <p className="text-xs text-[var(--ink)] pt-1">{rep.freeText}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Chat Consent Gate */}
              <Card className="space-y-3">
                <h3 className="font-semibold text-lg">
                  {locale === 'ar' ? 'المحادثة الحرة' : 'Free Talk Access'}
                </h3>
                {!subj.consent.shareChatWithDoctor ? (
                  <p className="text-sm text-[var(--mute)]">
                    {locale === 'ar'
                      ? 'المستخدم لم يفعل مشاركة نص المحادثة الحرة.'
                      : 'Patient has not enabled full free-talk sharing.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    <Button
                      variant="secondary"
                      className="w-full"
                      onClick={() => setShowFullChat(!showFullChat)}
                    >
                      {showFullChat
                        ? locale === 'ar'
                          ? 'إخفاء المحادثة'
                          : 'Hide chat'
                        : locale === 'ar'
                        ? `افتح المحادثة (${chatMsgs.length})`
                        : `View consented chat (${chatMsgs.length})`}
                    </Button>
                    {showFullChat && (
                      <div className="max-h-60 overflow-y-auto space-y-2 pt-2">
                        {chatMsgs.map((m) => (
                          <div key={m.id} className="text-xs p-2.5 rounded-[10px] bg-[var(--bg)]">
                            <span className="font-semibold">{m.role === 'user' ? subj.displayName : 'Agent'}:</span>{' '}
                            {m.text}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* D2b Medications & Gradual Tapering Plan */}
        {viewTab === 'meds' && (
          <DoctorMedicationsPanel
            locale={locale}
            subjectUid={subj.uid}
            doctorUid={profile.uid}
            doctorName={profile.displayName}
            medications={medications}
            medicationLogs={medicationLogs}
            canPrescribe={
              subj.isSyntheticDemo === true && subj.demoOwnerUid === profile.uid
                ? true
                : canLinkPrescribe(activeRow.link, subj)
            }
            doctorRoleLabel={getDoctorRoleLabel(resolveDoctorRole(activeRow.link), locale)}
            onChanged={() => reloadActiveMedications(subj.uid)}
          />
        )}

        {/* D2c Private Inter-Doctor Care-Team Notes */}
        {viewTab === 'notes' && (
          <DoctorTeamNotesPanel
            locale={locale}
            subjectUid={subj.uid}
            doctorUid={profile.uid}
            doctorName={profile.displayName}
            doctorRole={resolveDoctorRole(activeRow.link)}
            notes={doctorNotes}
            onChanged={() => reloadActiveDoctorNotes(subj.uid)}
          />
        )}

        {/* D3 Pre-Visit Summary View */}
        {viewTab === 'summary' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="text-xl font-bold">
                  {locale === 'ar' ? 'ملخص ما قبل الجلسة (AI)' : 'AI Pre-Visit Clinical Summary'}
                </h2>
                <p className="text-xs text-[var(--mute)]">
                  {locale === 'ar'
                    ? 'بيانات منزوعة الهوية · يقارن كلام المستخدم بتقرير القريب والأدوية مع ذكر التواريخ'
                    : 'De-identified synthesis · Highlights self-report vs. relative observations, missed meds & taper status'}
                </p>
              </div>
              <Button
                variant="primary"
                disabled={generatingSummary}
                onClick={async () => {
                  setGeneratingSummary(true);
                  setSummaryError('');
                  try {
                    const res = await generatePreVisitSummary({
                      locale,
                      checkins,
                      relativeReports: relReports,
                      alerts,
                      protocolIds: subj.protocolIds,
                      medications,
                      medicationLogs,
                      questionnaires,
                      knownNames: [subj.displayName, ...relReports.map((r) => r.relativeName)],
                    });
                    await savePreVisitSummary(subj.uid, {
                      period: `Last ${checkins.length} check-ins`,
                      text: res.text,
                      trendSummary: res.trendSummary,
                      discrepancies: res.discrepancies,
                      suggestedQuestions: res.suggestedQuestions,
                      citations: res.citations,
                      modelVersion: res.modelVersion,
                      promptVersion: res.promptVersion,
                      generatedAt: new Date().toISOString(),
                    });
                    const updated = await listPreVisitSummaries(subj.uid);
                    setSummaries(updated);
                  } catch (e) {
                    setSummaryError(e instanceof Error ? e.message : 'Failed to generate');
                  } finally {
                    setGeneratingSummary(false);
                  }
                }}
              >
                <Sparkles className="w-4 h-4" strokeWidth={1.75} />
                <span>
                  {generatingSummary
                    ? t(locale, 'loading')
                    : locale === 'ar'
                    ? 'توليد ملخص الزيارة الآن'
                    : 'Generate Pre-Visit Summary'}
                </span>
              </Button>
            </div>

            {summaryError && <p className="text-sm text-[var(--danger)]">{summaryError}</p>}

            {!latestSummary ? (
              <Card className="py-12 text-center text-[var(--mute)]">
                <FileText className="w-8 h-8 mx-auto mb-2 opacity-60" strokeWidth={1.75} />
                <p>
                  {locale === 'ar'
                    ? 'اضغط «توليد ملخص الزيارة» لتحليل آخر 14 يوم وتقارير القريب.'
                    : 'Click Generate Pre-Visit Summary to synthesize recent check-ins and relative observations.'}
                </p>
              </Card>
            ) : (
              <div className="space-y-5">
                <Card className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-[var(--mute)]">
                    <span>{latestSummary.period}</span>
                    <span className="font-code">
                      {latestSummary.modelVersion} · {latestSummary.promptVersion}
                    </span>
                  </div>
                  <p className="text-[16px] leading-relaxed">{latestSummary.text}</p>
                  {latestSummary.trendSummary && (
                    <p className="text-sm text-[var(--ink-2)] pt-2 border-t border-[var(--line)]">
                      {latestSummary.trendSummary}
                    </p>
                  )}
                </Card>

                {latestSummary.discrepancies.length > 0 && (
                  <Card className="border-[var(--warm)]/50 space-y-3">
                    <h3 className="font-semibold text-[var(--warm)]">
                      {locale === 'ar'
                        ? 'اختلافات بين كلام المستخدم وملاحظات القريب'
                        : 'Discrepancies: Self-Report vs. Relative Observation'}
                    </h3>
                    <div className="space-y-3">
                      {latestSummary.discrepancies.map((d, i) => (
                        <div key={i} className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-[12px] bg-[var(--bg)] text-sm">
                          <div>
                            <div className="font-semibold">{d.topic}</div>
                            <div className="text-xs font-code text-[var(--mute)]">{d.dateRef}</div>
                          </div>
                          <div>
                            <span className="text-xs text-[var(--mute)] block">
                              {locale === 'ar' ? 'المستخدم:' : 'Patient:'}
                            </span>
                            {d.subjectStatement}
                          </div>
                          <div>
                            <span className="text-xs text-[var(--mute)] block">
                              {locale === 'ar' ? 'القريب:' : 'Relative:'}
                            </span>
                            {d.relativeStatement}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                <Card className="space-y-2">
                  <h3 className="font-semibold">
                    {locale === 'ar' ? 'أسئلة مقترحة للجلسة' : 'Suggested Session Questions'}
                  </h3>
                  <ul className="list-disc list-inside space-y-1.5 text-sm text-[var(--ink-2)]">
                    {latestSummary.suggestedQuestions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                  {latestSummary.citations.length > 0 && (
                    <div className="pt-3 text-xs text-[var(--mute)]">
                      {locale === 'ar' ? 'الاستشهادات:' : 'Citations:'} {latestSummary.citations.join(' · ')}
                    </div>
                  )}
                </Card>
              </div>
            )}
          </div>
        )}

        {/* D4 Alerts, Protocol & Appointment */}
        {viewTab === 'manage' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="space-y-4">
              <h3 className="font-semibold text-lg">
                {locale === 'ar' ? `التنبيهات (${openAlerts.length} مفتوح)` : `Alerts (${openAlerts.length} open)`}
              </h3>
              {alerts.length === 0 ? (
                <p className="text-sm text-[var(--mute)]">{locale === 'ar' ? 'لا توجد تنبيهات.' : 'No alerts recorded.'}</p>
              ) : (
                <div className="space-y-3">
                  {alerts.map((al) => (
                    <div key={al.id} className="p-4 rounded-[14px] bg-[var(--bg)] border border-[var(--line)] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <RiskBadge level={al.level} locale={locale} />
                        <span className="text-xs text-[var(--mute)]">{al.source}</span>
                      </div>
                      <ul className="text-sm text-[var(--ink)] list-disc list-inside">
                        {al.reasons.map((r, idx) => (
                          <li key={idx}>{r}</li>
                        ))}
                      </ul>
                      {al.ackAt ? (
                        <div className="text-xs text-[var(--primary)] flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                          <span>
                            {locale === 'ar' ? 'تم الاستلام' : 'Acknowledged'} · {al.doctorNote || ''}
                          </span>
                        </div>
                      ) : (
                        <div className="space-y-2 pt-2 border-t border-[var(--line)]">
                          <input
                            type="text"
                            value={ackNote}
                            onChange={(e) => setAckNote(e.target.value)}
                            placeholder={locale === 'ar' ? 'ملاحظة متابعة…' : 'Follow-up note…'}
                            className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-sm"
                          />
                          <label className="flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={ackCalled}
                              onChange={(e) => setAckCalled(e.target.checked)}
                            />
                            <span>{locale === 'ar' ? 'تم التواصل مع المستخدم' : 'Contacted patient'}</span>
                          </label>
                          <Button
                            variant="primary"
                            className="w-full min-h-[42px] text-sm"
                            onClick={async () => {
                              await acknowledgeAlert(subj.uid, al.id!, profile.uid, ackNote, ackCalled);
                              await acknowledgeNotificationsForAlert(profile.uid, al.id!).catch(() => {});
                              const refreshed = await listAlertsForSubject(subj.uid, false);
                              setAlerts(refreshed);
                            }}
                          >
                            {locale === 'ar' ? 'تأكيد استلام التنبيه' : 'Acknowledge Alert'}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <div className="space-y-5">
              {/* Protocol Modules */}
              <Card className="space-y-3">
                <h3 className="font-semibold text-lg">
                  {locale === 'ar' ? 'بروتوكول المتابعة' : 'Assigned Protocol Modules'}
                </h3>
                <p className="text-xs text-[var(--mute)]">
                  {locale === 'ar'
                    ? 'المزاج والنوم ونمط الحياة بيتسألوا دايمًا. اختار الموديولات اللي أسئلتها تتبدّل في التسجيل اليومي. أعراض الأدوية بتتفعّل لوحدها لما يكون فيه خطة أدوية.'
                    : 'Mood, sleep and lifestyle are always asked. Choose the modules whose items rotate through the daily check-in. Side effects turn on automatically when there is a medication plan.'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {MODULE_CATALOGUE.map((mod) => {
                    const active = protocolDraft.includes(mod.id);
                    const selectable = isModuleSelectable(mod.id);
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        disabled={!selectable && !active}
                        onClick={() =>
                          setProtocolDraft((prev) =>
                            prev.includes(mod.id) ? prev.filter((x) => x !== mod.id) : [...prev, mod.id]
                          )
                        }
                        className={`min-h-[44px] px-3 py-2 rounded-[12px] border text-sm text-start cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 ${
                          active
                            ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)]'
                            : 'border-[var(--line)]'
                        }`}
                      >
                        <span className="font-medium block">{locale === 'ar' ? mod.labelAr : mod.labelEn}</span>
                        {mod.status === 'specialist_required' && (
                          <span className="text-[11px] block text-[var(--mute)]">
                            {locale === 'ar' ? 'قريبًا' : 'Coming soon'}
                          </span>
                        )}
                        {(mod.noteAr || mod.noteEn) && (
                          <span className="text-[11px] block text-[var(--mute)]">{locale === 'ar' ? mod.noteAr : mod.noteEn}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={async () => {
                    const ids = protocolDraft.includes('mood') ? protocolDraft : (['mood', ...protocolDraft] as ProtocolModuleId[]);
                    await updateSubjectProtocol(subj.uid, ids);
                    setProtocolDraft(ids);
                    setActiveRow({ ...activeRow, subject: { ...subj, protocolIds: ids } });
                  }}
                >
                  {t(locale, 'save')}
                </Button>
              </Card>

              {/* Schedule Next Appointment */}
              <Card className="space-y-3">
                <h3 className="font-semibold text-lg flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                  <span>{locale === 'ar' ? 'تحديد ميعاد الجلسة الجاية' : 'Schedule Next Session'}</span>
                </h3>
                <input
                  type="datetime-local"
                  value={apptDate}
                  onChange={(e) => setApptDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                />
                <p className="text-xs text-[var(--mute)]">
                  {locale === 'ar'
                    ? 'هيتبعت طلب تقرير للقريب الموثوق قبل الميعاد بيومين تلقائيًا.'
                    : 'Relatives with report permissions are prompted 48h prior.'}
                </p>
                <Button
                  variant="primary"
                  className="w-full"
                  onClick={async () => {
                    const iso = new Date(apptDate).toISOString();
                    await scheduleAppointment({
                      subjectUid: subj.uid,
                      doctorUid: profile.uid,
                      doctorName: profile.displayName,
                      at: iso,
                    });
                    notifyEvent({ type: 'appointment_scheduled', subjectUid: subj.uid });
                    setActiveRow({ ...activeRow, subject: { ...subj, nextAppointmentAt: iso } });
                  }}
                >
                  {locale === 'ar' ? 'حفظ الميعاد' : 'Save Appointment'}
                </Button>
              </Card>
            </div>
          </div>
        )}
        <BottomShortcutNav
          items={doctorDetailNavItems}
          ariaLabel={locale === 'ar' ? 'تنقل بوابة الطبيب' : 'Doctor portal navigation'}
        />
      </div>
    );
  }

  // ─── D1 Triage Dashboard ───────────────────────────────────────────────────
  const redCount = rows.filter((r) => r.subject.currentRiskLevel === 3).length;
  const orangeCount = rows.filter((r) => r.subject.currentRiskLevel === 2).length;
  const yellowCount = rows.filter((r) => r.subject.currentRiskLevel === 1).length;

  const pendingDoctorLinks = scopedDoctorLinks.filter((l) => l.status === 'pending');

  const handleCopyInvite = async (kind: 'code' | 'link', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedInvite(kind);
      setTimeout(() => setCopiedInvite((prev) => (prev === kind ? null : prev)), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const handleRedeemPatientCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = patientCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    setRedeemingCode(true);
    setRedeemError('');
    setRedeemSuccessMsg('');
    try {
      const inv = await acceptInviteCode({
        code: cleaned,
        acceptorUid: profile.uid,
        acceptorName: profile.displayName,
        asDoctor: true,
      });
      setPatientCodeInput('');
      setShowRedeemCodeBox(false);
      setRedeemSuccessMsg(
        locale === 'ar'
          ? `تم إرسال طلب الربط للمريض (${inv.creatorName}) وبانتظار تأكيده من حسابه.`
          : `Link request sent to ${inv.creatorName}, awaiting their confirmation.`
      );
      await onReload();
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (raw.includes('SELF_INVITE_FORBIDDEN')) {
        setRedeemError(
          locale === 'ar'
            ? 'لا يمكنك استخدام كود دعوة قمت بإنشائه بنفسك.'
            : 'You cannot redeem an invite code you created yourself.'
        );
      } else if (raw.includes('ALREADY_LINKED')) {
        setRedeemError(
          locale === 'ar'
            ? 'هذا المريض مرتبط بحسابك بالفعل.'
            : 'This patient is already linked to your account.'
        );
      } else if (raw.includes('LINK_ALREADY_PENDING')) {
        setRedeemError(
          locale === 'ar'
            ? 'يوجد طلب ربط معلّق بالفعل بانتظار تأكيد هذا المريض.'
            : 'A link request is already pending confirmation from this patient.'
        );
      } else if (raw.includes('NOT_DOCTOR_PATIENT_INVITE')) {
        setRedeemError(
          locale === 'ar'
            ? 'هذا الكود غير مخصص لدعوة طبيب. اطلب من المريض إنشاء كود من «دعوة طبيب».'
            : 'This code is not a patient-to-doctor invite. Ask the patient to generate a Doctor Invite code.'
        );
      } else if (raw.includes('Invite not found')) {
        setRedeemError(
          locale === 'ar'
            ? 'الكود غير صحيح أو غير موجود. تأكد من الحروف والأرقام.'
            : 'Invite code not found. Please check the characters.'
        );
      } else if (raw.includes('Invite expired')) {
        setRedeemError(
          locale === 'ar'
            ? 'انتهت صلاحية هذا الكود. اطلب من المريض إنشاء كود جديد.'
            : 'This invite code has expired. Ask the patient for a new code.'
        );
      } else if (raw.includes('Invite is no longer open')) {
        setRedeemError(
          locale === 'ar'
            ? 'تم استخدام هذا الكود أو إلغاؤه مسبقًا.'
            : 'This invite code has already been used or revoked.'
        );
      } else {
        setRedeemError(
          raw || (locale === 'ar' ? 'تعذر إضافة المريض بهذا الكود.' : 'Could not redeem this code.')
        );
      }
    } finally {
      setRedeemingCode(false);
    }
  };

  const doctorNavItems: BottomShortcutNavItem[] = [
    {
      id: 'patients',
      label: locale === 'ar' ? 'المرضى' : 'Patients',
      icon: Users,
      active: portalSection === 'patients',
      onClick: () => setPortalSection('patients'),
      activeColor: 'var(--primary)',
      activeSoft: 'var(--primary-soft)',
      badgeCount: pendingDoctorLinks.length,
    },
    {
      id: 'earnings',
      label: locale === 'ar' ? 'الأرباح' : 'Profits',
      icon: Banknote,
      active: portalSection === 'earnings',
      onClick: () => setPortalSection('earnings'),
      activeColor: 'var(--warm)',
      activeSoft: 'var(--warm-soft)',
    },
    {
      id: 'alerts',
      label: locale === 'ar' ? 'الإشعارات' : 'Alerts',
      icon: Bell,
      active: false,
      onClick: onOpenNotifications,
      activeColor: 'var(--sky)',
      activeSoft: 'var(--sky-soft)',
    },
    {
      id: 'profile',
      label: locale === 'ar' ? 'الإعدادات' : 'Settings',
      icon: Settings,
      active: portalSection === 'profile',
      onClick: () => setPortalSection('profile'),
      activeColor: 'var(--lavender)',
      activeSoft: 'var(--lavender-soft)',
    },
  ];

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <UserAvatar
            uid={doctorDoc.uid}
            name={doctorDoc.displayName}
            photoUrl={doctorDoc.photoUrl || profile.photoUrl}
            size="lg"
            ring="primary"
          />
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">
              {portalSection === 'earnings'
                ? locale === 'ar'
                  ? 'الأرباح والعمولات'
                  : 'Earnings & Settlements'
                : portalSection === 'profile'
                  ? locale === 'ar'
                    ? 'الحساب والإعدادات'
                    : 'Profile & Settings'
                  : t(locale, 'D1_title')}
            </h1>
            <p className="text-sm text-[var(--mute)] truncate">
              د. {doctorDoc.displayName} · {doctorDoc.clinicName} · {doctorDoc.licenseNo}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {portalSection === 'earnings' ? (
            <Button variant="secondary" onClick={loadEarnings}>
              <RefreshCw className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.75} />
              <span>{locale === 'ar' ? 'تحديث' : 'Refresh'}</span>
            </Button>
          ) : portalSection === 'patients' ? (
            <>
              <Button
                variant="secondary"
                disabled={seedingDemo}
                onClick={async () => {
                  setSeedingDemo(true);
                  try {
                    await seedCompetitionDemoPersonas(profile.uid, profile.displayName);
                    await onReload();
                  } finally {
                    setSeedingDemo(false);
                  }
                }}
              >
                <Sparkles className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.75} />
                <span>{seedingDemo ? t(locale, 'loading') : t(locale, 'D1_loadDemo')}</span>
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setShowRedeemCodeBox((prev) => !prev);
                  setRedeemError('');
                  setRedeemSuccessMsg('');
                }}
              >
                <KeyRound className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.75} />
                <span>{locale === 'ar' ? 'إضافة مريض بكود' : 'Add Patient by Code'}</span>
              </Button>
              <Button
                variant="primary"
                onClick={async () => {
                  const inv = await createInviteCode({
                    creatorUid: profile.uid,
                    creatorName: profile.displayName,
                    creatorRole: 'doctor',
                    targetType: 'patient',
                    relation: 'doctor',
                    permissions: { receiveAlerts: true, submitReports: false, viewReportContentBySubject: false },
                  });
                  setCopiedInvite(null);
                  setPatientInvite(inv);
                }}
              >
                <UserPlus className="w-4 h-4" strokeWidth={1.75} />
                <span>{t(locale, 'D1_invitePatient')}</span>
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {portalSection === 'profile' ? (
        <AccountSettingsPanel
          role="doctor"
          profile={profile}
          locale={locale}
          doctorDoc={doctorDoc}
          onUpdateProfile={onUpdateProfile}
          onPhotoChanged={(nextUrl) => {
            setDoctorDoc((prev) => {
              if (!prev) return prev;
              if (nextUrl === null) {
                const { photoUrl: _removed, ...rest } = prev;
                return rest;
              }
              return { ...prev, photoUrl: nextUrl };
            });
            onPhotoChanged?.(nextUrl);
          }}
          onOpenNotifications={onOpenNotifications}
          onSignOut={onSignOut}
        />
      ) : portalSection === 'earnings' ? (
        <DoctorEarningsPanel
          locale={locale}
          commissions={commissions}
          settlements={settlements}
          loading={loadingEarnings}
        />
      ) : (
        <>

      {redeemSuccessMsg && (
        <Card className="border-[var(--safe)]/40 bg-[var(--safe-soft)]/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-[var(--safe)] font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{redeemSuccessMsg}</span>
          </div>
          <Button variant="ghost" onClick={() => setRedeemSuccessMsg('')}>
            {t(locale, 'close')}
          </Button>
        </Card>
      )}

      {showRedeemCodeBox && (
        <Card className="border-[var(--primary)]/40 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[var(--primary)]" />
                <span>{locale === 'ar' ? 'إضافة مريض باستخدام كود المريض' : 'Add a Patient Using Their Invite Code'}</span>
              </h2>
              <p className="text-xs text-[var(--mute)] mt-1">
                {locale === 'ar'
                  ? 'أدخل الكود الذي أنشأه المريض لك من حسابه (دوائر الرعاية ← دعوة طبيب). سيحتاج المريض لتأكيد الربط مرة واحدة ليظهر في قائمتك.'
                  : 'Enter the code your patient generated from their Care Circle → Invite Doctor screen. The patient will confirm once to activate the link.'}
              </p>
            </div>
            <Button variant="ghost" onClick={() => setShowRedeemCodeBox(false)}>
              {t(locale, 'close')}
            </Button>
          </div>

          <form onSubmit={handleRedeemPatientCode} className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={patientCodeInput}
              onChange={(e) => {
                setPatientCodeInput(e.target.value.toUpperCase());
                setRedeemError('');
              }}
              placeholder={locale === 'ar' ? 'مثال: AB12CD34' : 'e.g. AB12CD34'}
              maxLength={16}
              dir="ltr"
              className="flex-1 min-w-[200px] min-h-[44px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] font-code text-base tracking-[0.15em] uppercase"
            />
            <Button type="submit" variant="primary" disabled={redeemingCode || !patientCodeInput.trim()}>
              {redeemingCode
                ? t(locale, 'loading')
                : locale === 'ar'
                ? 'ربط المريض'
                : 'Add Patient'}
            </Button>
          </form>

          {redeemError && (
            <p className="text-xs text-[var(--danger)] font-medium">{redeemError}</p>
          )}
        </Card>
      )}

      {patientInvite && (
        <Card className="flex flex-col sm:flex-row items-center justify-between gap-4 border-[var(--primary)]/40">
          <div className="space-y-2">
            <div className="text-sm font-semibold">
              {locale === 'ar' ? 'كود دعوة المريض الجديد (صالح 72 ساعة):' : 'New patient invite code (valid 72h):'}
            </div>
            <div className="font-code text-2xl font-bold tracking-[0.2em] text-[var(--primary)]" dir="ltr">
              {patientInvite.code}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopyInvite('code', patientInvite.code)}
                className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-xs font-medium hover:border-[var(--primary)] cursor-pointer"
              >
                {copiedInvite === 'code' ? (
                  <Check className="w-3.5 h-3.5 text-[var(--safe)]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[var(--primary)]" />
                )}
                <span>
                  {copiedInvite === 'code'
                    ? locale === 'ar'
                      ? 'تم نسخ الكود'
                      : 'Code copied'
                    : locale === 'ar'
                    ? 'نسخ الكود'
                    : 'Copy Code'}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  handleCopyInvite('link', `${window.location.origin}/?invite=${patientInvite.code}`)
                }
                className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-xs font-medium hover:border-[var(--primary)] cursor-pointer"
              >
                {copiedInvite === 'link' ? (
                  <Check className="w-3.5 h-3.5 text-[var(--safe)]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[var(--primary)]" />
                )}
                <span>
                  {copiedInvite === 'link'
                    ? locale === 'ar'
                      ? 'تم نسخ الرابط'
                      : 'Link copied'
                    : locale === 'ar'
                    ? 'نسخ رابط الدعوة'
                    : 'Copy Invite Link'}
                </span>
              </button>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="p-2 bg-white rounded-[10px]">
              <QRCodeSVG value={`${window.location.origin}/?invite=${patientInvite.code}`} size={72} />
            </div>
            <Button variant="ghost" onClick={() => setPatientInvite(null)}>
              {t(locale, 'close')}
            </Button>
          </div>
        </Card>
      )}

      {pendingDoctorLinks.length > 0 && (
        <Card className="border-[var(--warm)]/40 bg-[var(--warm)]/5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--warm)]" />
              <span>
                {locale === 'ar'
                  ? `طلبات ربط بانتظار تأكيد المريض (${pendingDoctorLinks.length})`
                  : `Pending Patient Confirmations (${pendingDoctorLinks.length})`}
              </span>
            </div>
            <Button variant="ghost" onClick={() => onReload()} className="min-h-[34px] px-2.5 text-xs">
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{locale === 'ar' ? 'تحديث' : 'Refresh'}</span>
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingDoctorLinks.map((pl) => (
              <div
                key={pl.id}
                className="ps-1.5 pe-3 py-1 rounded-full border border-[var(--warm)]/40 bg-[var(--surface)] text-xs flex items-center gap-2"
              >
                <UserAvatar uid={pl.subjectUid} name={pl.subjectName} size="xs" ring="none" />
                <span className="font-semibold">{pl.subjectName}</span>
                <span className="text-[var(--mute)]">
                  · {locale === 'ar' ? 'بانتظار تأكيد المريض' : 'Awaiting confirmation'}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Triage Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: 'all' as const, label: locale === 'ar' ? `الكل (${rows.length})` : `All (${rows.length})` },
            { id: 3 as const, label: `${t(locale, 'D_risk3')} (${redCount})` },
            { id: 2 as const, label: `${t(locale, 'D_risk2')} (${orangeCount})` },
            { id: 1 as const, label: `${t(locale, 'D_risk1')} (${yellowCount})` },
          ].map((f) => (
            <button
              key={String(f.id)}
              type="button"
              onClick={() => setRiskFilter(f.id)}
              className={`min-h-[40px] px-3.5 rounded-[10px] border text-sm font-medium tabular-nums cursor-pointer ${
                riskFilter === f.id
                  ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                  : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink-2)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[240px]">
          <Search className="w-4 h-4 text-[var(--mute)] absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={locale === 'ar' ? 'بحث بالاسم…' : 'Search patient…'}
            className="w-full min-h-[42px] ps-9 pe-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] text-sm"
          />
        </div>
      </div>

      {/* C20 Triage Table */}
      {loadingRows ? (
        <Card className="py-10 text-center text-[var(--mute)]">{t(locale, 'loading')}</Card>
      ) : filteredRows.length === 0 ? (
        <Card className="py-12 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-[var(--mute)] mx-auto" strokeWidth={1.75} />
          <p className="text-[var(--ink-2)]">{t(locale, 'D1_empty')}</p>
        </Card>
      ) : (
        <Card className="p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--bg)]/60 text-xs text-[var(--mute)]">
                  <th className="py-3 px-4 text-start font-medium">{locale === 'ar' ? 'الاسم' : 'Patient'}</th>
                  <th className="py-3 px-4 text-start font-medium">{locale === 'ar' ? 'دورك' : 'Your Role'}</th>
                  <th className="py-3 px-4 text-start font-medium">{locale === 'ar' ? 'المستوى' : 'Risk'}</th>
                  <th className="py-3 px-4 text-start font-medium">{locale === 'ar' ? 'آخر مزاج' : 'Mood'}</th>
                  <th className="py-3 px-4 text-start font-medium">{locale === 'ar' ? 'النوم' : 'Sleep'}</th>
                  <th className="py-3 px-4 text-start font-medium">{locale === 'ar' ? 'آخر متابعة' : 'Last Check-in'}</th>
                  <th className="py-3 px-4 text-start font-medium">{locale === 'ar' ? 'البروتوكول' : 'Protocol'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)] text-sm">
                {filteredRows.map((row) => (
                  <tr
                    key={row.subject.uid}
                    onClick={() => openPatientRecord(row)}
                    className="hover:bg-[var(--primary-soft)]/35 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4 font-semibold">
                      <div className="flex items-center gap-3">
                        <UserAvatar
                          uid={row.subject.uid}
                          name={row.subject.displayName}
                          photoUrl={row.subject.photoUrl}
                          size="sm"
                          ring={row.subject.currentRiskLevel >= 2 ? 'coral' : 'subtle'}
                        />
                        <span>{row.subject.displayName}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--primary)] font-medium whitespace-nowrap">
                      {getDoctorRoleLabel(resolveDoctorRole(row.link), locale)}
                    </td>
                    <td className="py-3.5 px-4">
                      <RiskBadge level={row.subject.currentRiskLevel} locale={locale} />
                    </td>
                    <td className="py-3.5 px-4 tabular-nums">
                      {row.subject.lastMood !== undefined ? `${row.subject.lastMood}/10` : '—'}
                    </td>
                    <td className="py-3.5 px-4 tabular-nums">
                      {row.subject.lastSleep !== undefined ? `${row.subject.lastSleep}h` : '—'}
                    </td>
                    <td className="py-3.5 px-4 font-code text-xs text-[var(--mute)]">
                      {row.subject.lastCheckinDate || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--ink-2)]">
                      {row.subject.protocolIds.join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
        </>
      )}
      <BottomShortcutNav
        items={doctorNavItems}
        ariaLabel={locale === 'ar' ? 'تنقل بوابة الطبيب' : 'Doctor portal navigation'}
      />
    </div>
  );
}
