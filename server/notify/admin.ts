import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cert, getApps, initializeApp, applicationDefault, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

/**
 * Lazy Firebase Admin access for server-only writes (notifications, delivery status).
 * Credentials: on Cloud Run in the same Google project the default service account is used;
 * locally set GOOGLE_APPLICATION_CREDENTIALS, or FIREBASE_SERVICE_ACCOUNT_JSON (the JSON itself).
 * Without credentials the notification server is disabled and the app keeps its in-app fallback.
 */
interface AppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

let cached: { app: App; db: Firestore; auth: Auth } | null | undefined;
let reason = '';

function readConfig(): AppletConfig | null {
  try {
    return JSON.parse(readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf8'));
  } catch {
    return null;
  }
}

function hasCredentials(): boolean {
  return Boolean(
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      process.env.K_SERVICE // running on Cloud Run → metadata-server credentials
  );
}

export function getAdmin(): { app: App; db: Firestore; auth: Auth } | null {
  if (cached !== undefined) return cached;
  const cfg = readConfig();
  if (!cfg?.projectId) {
    reason = 'firebase-applet-config.json not found';
    cached = null;
    return cached;
  }
  if (!hasCredentials()) {
    reason = 'No Firebase Admin credentials (set GOOGLE_APPLICATION_CREDENTIALS or FIREBASE_SERVICE_ACCOUNT_JSON)';
    cached = null;
    return cached;
  }
  try {
    const credential = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
      ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))
      : applicationDefault();
    const app = getApps()[0] ?? initializeApp({ credential, projectId: cfg.projectId });
    const db = cfg.firestoreDatabaseId ? getFirestore(app, cfg.firestoreDatabaseId) : getFirestore(app);
    cached = { app, db, auth: getAuth(app) };
  } catch (err) {
    reason = `Firebase Admin init failed: ${(err as Error).message}`;
    cached = null;
  }
  return cached;
}

export function adminUnavailableReason(): string {
  getAdmin();
  return reason;
}

/** Test hook. */
export function resetAdminForTests(): void {
  cached = undefined;
  reason = '';
}
