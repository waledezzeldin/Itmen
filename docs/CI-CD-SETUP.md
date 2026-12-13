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

### Domains
Cloud Run → **Domain mappings**: `staging.etamman.com` → `itmen-staging`, `etamman.com` → `itmen-prod`, then add the DNS records Cloud Run shows. SSL is automatic.

## Important: staging data

The app reads its Firebase settings from `firebase-applet-config.json`, which is built into the image. If staging and production use the same file, **staging writes to the live database**. Before real users, create a separate Firebase project for staging and give the staging build its own config.
