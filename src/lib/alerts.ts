import { createAlertAndNotifyRelatives } from './repository';
import { notifyAlert } from './notifications';
import type { AlertDispatchResult, CareLink, ClinicalAlert, CountryCode, SubjectRecord } from '../shared/types';

/**
 * Writes a clinical alert, keeps the in-app relative notice (offline-safe fallback), then asks
 * the server to deliver it (push / SMS / WhatsApp + 15-minute re-sends for red).
 * The returned result says honestly how many people it reached outside the app.
 */
export async function raiseAlert(p: {
  subject: SubjectRecord;
  subjectName: string;
  country: CountryCode;
  level: 1 | 2 | 3;
  reasons: string[];
  source: ClinicalAlert['source'];
  safetyScreenShown: boolean;
  links: CareLink[];
}): Promise<AlertDispatchResult> {
  const mine = p.links.filter((l) => l.subjectUid === p.subject.uid && l.status === 'active');
  const relatives = p.subject.consent.alertTrustedContact
    ? mine.filter((l) => l.type === 'relative' && l.permissions.receiveAlerts)
    : [];
  const doctors = p.subject.consent.shareWithDoctor
    ? mine.filter((l) => l.type === 'doctor' && l.permissions.receiveAlerts)
    : [];
  const alertId = await createAlertAndNotifyRelatives({
    subjectUid: p.subject.uid,
    subjectName: p.subjectName,
    country: p.country,
    level: p.level,
    reasons: p.reasons,
    source: p.source,
    safetyScreenShown: p.safetyScreenShown,
    relativesToNotify: relatives,
  });
  // Without the server: relatives see the in-app notice (red only), doctors see the alert in their dashboard.
  const fallback = (p.level === 3 ? relatives.length : 0) + doctors.length;
  return notifyAlert(p.subject.uid, alertId, fallback);
}
