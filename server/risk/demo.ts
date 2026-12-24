import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { buildDemoPersonas } from '../../src/shared/demoPersonas.ts';
import { CONSENT_VERSION } from '../../src/shared/safetyConfig.ts';

const SUBCOLLECTIONS = [
  'checkins', 'questionnaires', 'messages', 'alerts', 'appointments',
  'relativeReports', 'summaries', 'medications', 'medicationLogs',
] as const;

/** Write only the server's built-in synthetic fixtures for this authenticated doctor. */
export async function seedDemo(db: Firestore, doctorUid: string, doctorName: string): Promise<void> {
  const safeDoctorName = doctorName.trim().slice(0, 80) || 'Doctor';
  const personas = buildDemoPersonas({ doctorUid, doctorName: safeDoctorName });
  for (const p of personas) {
    const subjRef = db.doc(`subjects/${p.uid}`);
    const linkId = `${p.uid}_${doctorUid}_doctor`;
    const linkRef = db.doc(`links/${linkId}`);
    await db.runTransaction(async (batch) => {
      const [subject, link, ...collections] = await Promise.all([
        batch.get(subjRef), batch.get(linkRef),
        ...SUBCOLLECTIONS.map((name) => batch.get(subjRef.collection(name).limit(200))),
      ]);
      if (subject.exists && (!subject.get('isSyntheticDemo') || subject.get('demoOwnerUid') !== doctorUid)) {
        throw new Error('Synthetic record identifier is already in use');
      }
      const at = FieldValue.serverTimestamp();
      batch.set(subjRef, {
        uid: p.uid,
        displayName: p.displayName.slice(0, 80),
        country: p.country,
        dialect: p.dialect,
        protocolIds: p.protocolIds.slice(0, 10),
        consent: { ...p.consent, version: CONSENT_VERSION },
        currentRiskLevel: p.currentRiskLevel,
        ...(p.nextAppointmentAt ? { nextAppointmentAt: p.nextAppointmentAt.slice(0, 40) } : {}),
        lastCheckinDate: p.lastCheckinDate,
        lastMood: p.lastMood,
        lastSleep: p.lastSleep,
        missedStreak: p.missedStreak,
        isSyntheticDemo: true,
        demoOwnerUid: doctorUid,
        createdAt: subject.get('createdAt') ?? at,
        updatedAt: at,
      }, { merge: true });

      if (!link.exists) {
        batch.create(linkRef, {
          id: linkId, subjectUid: p.uid, memberUid: doctorUid, subjectName: p.displayName.slice(0, 80),
          memberName: safeDoctorName, type: 'doctor', relation: 'doctor',
          permissions: { receiveAlerts: true, submitReports: false, viewReportContentBySubject: false },
          status: 'active', consentVersion: CONSENT_VERSION, createdAt: at, updatedAt: at,
        });
      }

      // Keep replacement atomic. Only delete obsolete fixtures, never the same path twice.
      const newPaths = new Set<string>();
      const write = (ref: FirebaseFirestore.DocumentReference, value: FirebaseFirestore.DocumentData) => {
        newPaths.add(ref.path);
        batch.set(ref, value);
      };
      for (const c of p.checkins) {
        write(subjRef.collection('checkins').doc(c.date), {
          date: c.date,
          answers: c.answers.slice(0, 10),
          scores: c.scores,
          ...(c.freeText ? { freeText: c.freeText.slice(0, 2000) } : {}),
          riskLevel: c.riskLevel,
          riskReasons: c.riskReasons.slice(0, 10),
          riskSource: c.riskSource,
          missed: c.missed,
          createdAt: at,
          updatedAt: at,
        });
      }

      for (const qRes of p.questionnaires) {
        const qId = qRes.id || `${qRes.instrument}_${qRes.date}`;
        write(subjRef.collection('questionnaires').doc(qId), {
          instrument: qRes.instrument,
          date: qRes.date,
          items: qRes.items.slice(0, 9),
          total: qRes.total,
          createdAt: at,
        });
      }

      for (const med of p.medications) {
        write(subjRef.collection('medications').doc(med.id), {
          id: med.id,
          name: med.name.slice(0, 100),
          form: med.form,
          doseAmount: med.doseAmount,
          doseUnit: med.doseUnit,
          ...(med.doseLabel ? { doseLabel: med.doseLabel.slice(0, 80) } : {}),
          frequency: med.frequency,
          timesOfDay: med.timesOfDay.slice(0, 4),
          ...(med.instructions ? { instructions: med.instructions.slice(0, 300) } : {}),
          status: med.status,
          startDate: med.startDate,
          taperSteps: med.taperSteps.slice(0, 12),
          ...(med.stopDate ? { stopDate: med.stopDate } : {}),
          ...(med.stopReason ? { stopReason: med.stopReason.slice(0, 300) } : {}),
          prescribedByUid: med.prescribedByUid,
          prescribedByName: med.prescribedByName.slice(0, 80),
          createdAt: at,
          updatedAt: at,
        });
      }

      for (const log of p.medicationLogs) {
        write(subjRef.collection('medicationLogs').doc(log.date), {
          date: log.date,
          entries: log.entries.slice(0, 20),
          takenCount: log.takenCount,
          missedCount: log.missedCount,
          skippedCount: log.skippedCount,
          source: log.source,
          createdAt: at,
          updatedAt: at,
        });
      }

      for (const al of p.alerts) {
        const alertId = al.id || subjRef.collection('alerts').doc().id;
        write(subjRef.collection('alerts').doc(alertId), {
          level: al.level,
          reasons: al.reasons.slice(0, 10),
          source: al.source,
          safetyScreenShown: al.safetyScreenShown,
          ...(al.ackAt ? { ackAt: al.ackAt.slice(0, 40) } : {}),
          ...(al.ackByUid ? { ackByUid: al.ackByUid } : {}),
          ...(al.doctorNote ? { doctorNote: al.doctorNote.slice(0, 1000) } : {}),
          ...(al.contactCalledBack !== undefined ? { contactCalledBack: al.contactCalledBack } : {}),
          ...(al.deliveries ? { deliveries: al.deliveries.slice(0, 10) } : {}),
          createdAt: at,
          updatedAt: at,
        });
      }

      for (const rep of p.relativeReports) {
        const repId = rep.id || subjRef.collection('relativeReports').doc().id;
        write(subjRef.collection('relativeReports').doc(repId), {
          relativeUid: rep.relativeUid,
          relativeName: rep.relativeName.slice(0, 80),
          type: rep.type,
          answers: rep.answers.slice(0, 12),
          ...(rep.concernChips ? { concernChips: rep.concernChips.slice(0, 10) } : {}),
          ...(rep.freeText ? { freeText: rep.freeText.slice(0, 2000) } : {}),
          riskLevel: rep.riskLevel,
          riskReasons: rep.riskReasons.slice(0, 10),
          submittedAt: rep.submittedAt.slice(0, 40),
          createdAt: at,
        });
      }

      for (const msg of p.messages) {
        write(subjRef.collection('messages').doc(msg.id), {
          role: msg.role,
          text: msg.text.slice(0, 2000),
          riskLevel: msg.riskLevel,
          ...(msg.riskReason ? { riskReason: msg.riskReason.slice(0, 400) } : {}),
          dayKey: msg.dayKey,
          createdAt: at,
        });
      }

      for (const appt of p.appointments) {
        write(subjRef.collection('appointments').doc(appt.id), {
          at: appt.at.slice(0, 40),
          doctorUid: appt.doctorUid,
          doctorName: appt.doctorName.slice(0, 80),
          status: appt.status,
          ...(appt.notes ? { notes: appt.notes.slice(0, 500) } : {}),
          createdAt: at,
          updatedAt: at,
        });
      }

      for (const sum of p.summaries) {
        write(subjRef.collection('summaries').doc(sum.id), {
          period: sum.period.slice(0, 60),
          text: sum.text.slice(0, 6000),
          ...(sum.trendSummary ? { trendSummary: sum.trendSummary.slice(0, 1500) } : {}),
          discrepancies: sum.discrepancies.slice(0, 10),
          suggestedQuestions: sum.suggestedQuestions.slice(0, 10),
          citations: sum.citations.slice(0, 20),
          modelVersion: sum.modelVersion.slice(0, 80),
          promptVersion: sum.promptVersion.slice(0, 40),
          generatedAt: sum.generatedAt.slice(0, 40),
          createdAt: at,
        });
      }
      for (const collection of collections) {
        for (const doc of collection.docs) {
          if (!newPaths.has(doc.ref.path)) batch.delete(doc.ref);
        }
      }
    });
  }
}
