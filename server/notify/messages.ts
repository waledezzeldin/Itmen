import type { AddressForm, CountryCode, Locale, NotificationKind } from '../../src/shared/types.ts';

/**
 * Notification wording (server-side, bilingual). Arabic follows the address-form rule:
 * the recipient's form for verbs addressed to them, the subject's form for pronouns about them.
 * Push/SMS/WhatsApp bodies stay generic — no clinical reasons, levels or scores leave the app.
 */
export interface Person {
  name: string;
  locale: Locale;
  form: AddressForm;
  country: CountryCode;
}

export interface Built {
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  /** Text sent outside the app (push, SMS, WhatsApp), in the recipient's language. */
  outTitle: string;
  outBody: string;
}

export const TIME_ZONES: Record<CountryCode, string> = {
  EG: 'Africa/Cairo',
  AE: 'Asia/Dubai',
  SA: 'Asia/Riyadh',
};

const fem = (p: Person) => p.form === 'female';
/** Recipient-addressed verb: masc / fem. */
const v = (p: Person, m: string, f: string) => (fem(p) ? f : m);

export function formatWhen(iso: string, p: Person): { ar: string; en: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { ar: iso, en: iso };
  const opts: Intl.DateTimeFormatOptions = {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: TIME_ZONES[p.country] ?? 'Africa/Cairo',
  };
  return { ar: d.toLocaleString('ar-EG', opts), en: d.toLocaleString('en-GB', opts) };
}

function pick(p: Person, ar: { t: string; b: string }, en: { t: string; b: string }, out?: { ar: [string, string]; en: [string, string] }): Built {
  const o = out ?? { ar: [ar.t, ar.b], en: [en.t, en.b] };
  const [outTitle, outBody] = p.locale === 'ar' ? o.ar : o.en;
  return { titleAr: ar.t, titleEn: en.t, bodyAr: ar.b, bodyEn: en.b, outTitle, outBody };
}

export interface MessageInput {
  kind: NotificationKind;
  recipient: Person;
  subject?: Person;
  actorName?: string;
  emergencyNumber?: string;
  level?: 1 | 2 | 3;
  reasons?: string[];
  when?: string;
  approved?: boolean;
  role?: 'doctor' | 'relative';
  /** circle_joined: the invitee accepted and the patient still has to confirm. */
  pendingConfirm?: boolean;
}

export function buildMessage(m: MessageInput): Built {
  const r = m.recipient;
  const s = m.subject;
  const sName = s?.name ?? '';
  switch (m.kind) {
    case 'safety_alert_relative': {
      const sf = s ? fem(s) : false;
      // call him/her: recipient gender × subject gender
      const callAr = fem(r) ? (sf ? 'كلّميها' : 'كلّميه') : sf ? 'كلّمها' : 'كلّمه';
      const ar = {
        t: 'تنبيه أمان من اطمّن',
        b: `${sName} ${sf ? 'محتاجة' : 'محتاج'} حد ${sf ? 'يطمّن عليها' : 'يطمّن عليه'} دلوقتي. ${callAr} حالًا، ولو في خطر ${v(r, 'اتصل', 'اتصلي')} بالإسعاف ${m.emergencyNumber}.`,
      };
      const en = {
        t: 'Etamman safety alert',
        b: `${sName} needs someone to check on them now. Please call them right away. If they are in danger, call ${m.emergencyNumber}.`,
      };
      return pick(r, ar, en);
    }
    case 'clinical_alert_doctor':
    case 'relative_concern_doctor': {
      const lvlAr = m.level === 3 ? 'أحمر' : m.level === 2 ? 'برتقالي' : 'أصفر';
      const lvlEn = m.level === 3 ? 'Red' : m.level === 2 ? 'Orange' : 'Yellow';
      const why = (m.reasons ?? []).slice(0, 3).join(' · ');
      const isRel = m.kind === 'relative_concern_doctor';
      const ar = {
        t: isRel ? `بلاغ قلق من قريب — ${sName}` : `تنبيه ${lvlAr} — ${sName}`,
        b: isRel ? `${m.actorName ?? 'قريب'} بعت بلاغ قلق (مستوى ${lvlAr}). ${why}` : why || 'افتح ملف المريض للتفاصيل.',
      };
      const en = {
        t: isRel ? `Relative concern — ${sName}` : `${lvlEn} alert — ${sName}`,
        b: isRel ? `${m.actorName ?? 'A relative'} sent a concern report (${lvlEn}). ${why}` : why || 'Open the patient record for details.',
      };
      return pick(r, ar, en, {
        ar: [`اطمّن: تنبيه ${lvlAr}`, `فيه تنبيه جديد لمريض (${sName}). افتح اطمّن للتفاصيل.`],
        en: [`Etamman: ${lvlEn} alert`, `New alert for a patient (${sName}). Open Etamman for details.`],
      });
    }
    case 'appointment_scheduled': {
      const w = formatWhen(m.when ?? '', r);
      return pick(
        r,
        { t: 'ميعاد جلستك الجاية', b: `${m.actorName ?? 'دكتورك'} حدّد ميعاد جلستك: ${w.ar}.` },
        { t: 'Your next session', b: `${m.actorName ?? 'Your doctor'} scheduled your next session: ${w.en}.` }
      );
    }
    case 'medication_plan_updated':
      return pick(
        r,
        { t: 'خطة الأدوية اتحدّثت', b: `${m.actorName ?? 'دكتورك'} حدّث خطة أدويتك. ${v(r, 'افتح', 'افتحي')} التطبيق ${v(r, 'وشوف', 'وشوفي')} التفاصيل.` },
        { t: 'Medication plan updated', b: `${m.actorName ?? 'Your doctor'} updated your medication plan. Open the app to see the details.` }
      );
    case 'report_request_relative': {
      const sf = s ? fem(s) : false;
      return pick(
        r,
        {
          t: `تقرير قبل جلسة ${sName}`,
          b: `جلسة ${sName} بعد يومين. تقريرك القصير (دقيقتين) بيساعد الدكتور ${sf ? 'يفهم حالتها' : 'يفهم حالته'} أحسن.`,
        },
        { t: `Report before ${sName}'s session`, b: `${sName}'s session is in two days. Your short report (2 minutes) helps the doctor.` }
      );
    }
    case 'checkin_reminder':
      return pick(
        r,
        { t: v(r, 'عامل إيه النهارده؟', 'عاملة إيه النهارده؟'), b: 'تسجيل النهارده بياخد أقل من دقيقتين.' },
        { t: 'How are you today?', b: 'Today’s check-in takes under two minutes.' }
      );
    case 'doctor_application':
      return pick(
        r,
        { t: 'طبيب جديد في انتظار التحقق', b: `${m.actorName ?? ''} قدّم بيانات الترخيص للمراجعة.` },
        { t: 'New doctor awaiting verification', b: `${m.actorName ?? ''} submitted licence details for review.` }
      );
    case 'doctor_verification_result':
      return m.approved
        ? pick(
            r,
            { t: 'تم التحقق من حسابك', b: `حسابك كطبيب اتفعّل. ${v(r, 'تقدر', 'تقدري')} تستقبل مرضى دلوقتي.` },
            { t: 'Your account is verified', b: 'Your doctor account is active. You can now receive patients.' }
          )
        : pick(
            r,
            { t: 'طلب التحقق محتاج مراجعة', b: `مقدرناش نأكد بيانات الترخيص. ${v(r, 'افتح', 'افتحي')} التطبيق للتفاصيل.` },
            { t: 'Verification needs attention', b: 'We could not confirm your licence details. Open the app for details.' }
          );
    case 'circle_joined': {
      const roleAr = m.role === 'doctor' ? 'كطبيب' : 'كقريب';
      const roleEn = m.role === 'doctor' ? 'as your doctor' : 'as a trusted relative';
      if (m.pendingConfirm) {
        return pick(
          r,
          { t: 'حد قبل دعوتك', b: `${m.actorName ?? ''} قبل دعوتك ${roleAr}. ${v(r, 'أكّد', 'أكّدي')} من صفحة دايرتك عشان يبدأ.` },
          { t: 'Invitation accepted', b: `${m.actorName ?? ''} accepted your invitation ${roleEn}. Confirm it in your circle to start.` }
        );
      }
      return pick(
        r,
        { t: 'حد جديد في دايرتك', b: `${m.actorName ?? ''} انضم لدايرتك ${roleAr}.` },
        { t: 'New member in your circle', b: `${m.actorName ?? ''} joined your care circle ${roleEn}.` }
      );
    }
  }
}
