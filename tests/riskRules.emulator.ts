import assert from 'node:assert/strict';
import { deleteApp as deleteAdminApp, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const local = emulator?.match(/^(127\.0\.0\.1|localhost):(\d+)$/);
if (!local) throw new Error('This test requires a local Firestore emulator');
const projectId = 'demo-itmen-risk';
const adminApp = initializeAdminApp({ projectId });
const userApp = initializeApp({ projectId });
const trusted = adminFirestore(adminApp);
const browser = getFirestore(userApp);
connectFirestoreEmulator(browser, local[1], Number(local[2]), {
  mockUserToken: { sub: 'test_patient', email_verified: true, firebase: { sign_in_provider: 'password' } },
});

try {
  const record = {
    uid: 'test_patient', displayName: 'Synthetic Patient', country: 'EG', dialect: 'egyptian',
    protocolIds: ['mood', 'risk'],
    consent: {
      shareWithDoctor: true, shareChatWithDoctor: false, alertTrustedContact: true,
      allowRelativeReports: true, version: 1,
    },
    currentRiskLevel: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  };
  const subject = doc(browser, 'subjects/test_patient');
  await setDoc(subject, record);
  await updateDoc(subject, { displayName: 'Updated Synthetic Patient', updatedAt: serverTimestamp() });

  const alert = {
    level: 3, reasons: ['Synthetic test'], source: 'rules',
    safetyScreenShown: true, deliveries: [],
  };
  await assert.rejects(updateDoc(subject, { currentRiskLevel: 3, updatedAt: serverTimestamp() }), { code: 'permission-denied' });
  await assert.rejects(setDoc(doc(browser, 'subjects/test_patient/alerts/test'), {
    ...alert, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }), { code: 'permission-denied' });

  await trusted.doc('subjects/test_patient/alerts/test').set({ ...alert, createdAt: new Date(), updatedAt: new Date() });
  assert.equal((await getDocFromServer(doc(browser, 'subjects/test_patient/alerts/test'))).get('level'), 3);
  console.log('Firestore rules: normal profile edits and server-created alerts verified');
} finally {
  await Promise.all([deleteApp(userApp), deleteAdminApp(adminApp)]);
}
