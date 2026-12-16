# CI/CD Setup Guide (`staging.etamman.com` & `etamman.com`)

Pipeline: `.github/workflows/ci-cd.yml`. Container: `Dockerfile`. Tests: `tests/*.test.ts`.

## Branch flow

| Event | Tests | Deploy |
| :--- | :--- | :--- |
| Push to any branch, or a pull request into `staging` / `main` | Yes | No |
| Push to `staging` | Yes | `https://staging.etamman.com` (only if tests pass) |
| Merge `staging` → `main` | Yes | `https://etamman.com` (only if tests pass) |

- Daily work happens on `staging` (or short feature branches merged into `staging`).
- When staging looks right, open a pull request **`staging` → `main`** and merge it. Pull requests into `main` from any other branch fail the "Main accepts merges from staging only" check.
- **Until Google Cloud is connected**, the deploy jobs still run but skip with a notice ("Google Cloud not connected yet"). Tests always run and the pipeline stays green.

The checks (same as CI):

```bash
npm run ci   # lint + rules lint + tests + build
```

## One-time GitHub setup (can be done now)

1. Create the branch: `git checkout -b staging` then `git push -u origin staging`.
2. GitHub → **Settings → Branches → Add rule** for `main`:
   - Require a pull request before merging.
   - Require status checks: **Type-check, Rules Lint, Unit Tests & Build** and **Main accepts merges from staging only**.
3. Optional: the same rule for `staging` with only the test check, if you want pull requests into staging too.
4. GitHub → **Settings → Environments**: create **`staging`** and **`production`**. For production you can add yourself as a required reviewer to approve each live deploy.

## Connecting Google Cloud (later)

Add these in each GitHub environment. As soon as `GCP_SA_KEY` and `GCP_PROJECT_ID` exist, that environment starts deploying.

| Type | Name | Staging | Production |
| :--- | :--- | :--- | :--- |
| Secret | `GCP_PROJECT_ID` | staging project ID | production project ID |
| Secret | `GCP_SA_KEY` | service-account JSON (Cloud Run Admin, Service Account User, Artifact Registry Writer, Cloud Build Editor, Secret Manager Secret Accessor) | same, production project |
| Secret | `FIREBASE_PROJECT_ID` | optional: deploys `firestore.rules` (needs Firebase Rules Admin) | optional |
| Variable | `CLOUD_RUN_SERVICE` | `itmen-staging` | `itmen-prod` |
| Variable | `GCP_REGION` | `europe-west1` | `europe-west1` |
| Variable | `AI_PROVIDER` / `AI_MODEL` | `gemini` / `gemini-4-hydrogen` | same |
| Variable | `AI_PAID_TIER` | `false` (or `true` once billed) | `true` (required for AI in production) |

Store `GEMINI_API_KEY` in Google Cloud **Secret Manager** in each project; Cloud Run mounts it at runtime.

Later improvement: replace the JSON key with Workload Identity Federation (keyless) via `google-github-actions/auth` `workload_identity_provider`.

## Notifications (push, SMS/WhatsApp, re-send)

The server sends notifications through `server/notify/`. Without the settings below the app still works, but notifications are in-app only and `GET /api/notify/config` reports `server:false`.

1. **Firebase Admin:** on Cloud Run in the same Google project as Firebase, nothing to add (the service account is used). Otherwise set `FIREBASE_SERVICE_ACCOUNT_JSON` (from Secret Manager). The service account needs the Firestore *Cloud Datastore User* role.
2. **Web Push:** run `npx web-push generate-vapid-keys` once. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secret) and `VAPID_SUBJECT` (`mailto:` address). Use the same keys on every deploy, or existing subscriptions stop working.
3. **SMS / WhatsApp (optional):** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (secret), `TWILIO_SMS_FROM`, `TWILIO_WHATSAPP_FROM`. WhatsApp outside the 24 h window needs approved message templates.
4. **Scheduler:** set `CRON_SECRET` (secret) and create a Cloud Scheduler job every 5 minutes: `POST https://<service-url>/api/notify/cron` with header `X-Cron-Secret: <value>`. Cloud Run can scale to zero, so the built-in 5-minute loop is only a fallback. This drives the 15-minute re-send of red alerts, the relative report request 48 h before an appointment and the daily check-in reminder.
5. Other: `NOTIFY_MAX_ATTEMPTS` (default 8), `SUPER_ADMIN_EMAILS`, `NOTIFY_INTERNAL_CRON=false` to turn the in-process loop off.

Set these once on each Cloud Run service (they are kept on later deploys):

```
gcloud run services update itmen-staging --region europe-west1 \
  --update-env-vars VAPID_PUBLIC_KEY=...,VAPID_SUBJECT=mailto:...,TWILIO_SMS_FROM=... \
  --update-secrets VAPID_PRIVATE_KEY=VAPID_PRIVATE_KEY:latest,CRON_SECRET=CRON_SECRET:latest,TWILIO_AUTH_TOKEN=TWILIO_AUTH_TOKEN:latest
```

Deploy the Firestore rules too (`notifications`, `users/{uid}/pushSubscriptions`, `questionnaires`).

### Domains
Cloud Run → **Domain mappings**: `staging.etamman.com` → `itmen-staging`, `etamman.com` → `itmen-prod`, then add the DNS records Cloud Run shows. SSL is automatic.

## Important: staging data

The app reads its Firebase settings from `firebase-applet-config.json`, which is built into the image. If staging and production use the same file, **staging writes to the live database**. Before real users, create a separate Firebase project for staging and give the staging build its own config.
