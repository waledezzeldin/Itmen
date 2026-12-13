# CI/CD Setup Guide (`staging.etamman.com` & `etamman.com`)

This project includes a GitHub Actions pipeline (`.github/workflows/ci-cd.yml`), a production `Dockerfile`, and an automated unit test suite (`tests/*.test.ts`).

## Flow Overview

1. **Pull Request → `main`**
   - Runs **mandatory checks**: rules sync check, TypeScript type-check (`npm run lint`), Firestore rules lint (`npm run lint:rules`), unit tests (`npm test`), and production build (`npm run build`).
   - If **every check passes**, automatically deploys to **`https://staging.etamman.com`**.
   - If **any test fails**, deployment is **blocked**.
2. **Merge to `main`**
   - Re-runs the full test & build suite.
   - If **every check passes**, automatically deploys to **`https://etamman.com`**.

## Run Checks Locally

```bash
npm test          # Run all unit tests
npm run lint      # TypeScript check
npm run lint:rules # Lint Firestore security rules
npm run ci        # Run full CI gate (lint + rules + tests + build)
```

## One-Time GitHub & Cloud Setup

### 1. Push this project to GitHub
Export/sync this project from AI Studio to your GitHub repository with `main` as the default branch.

### 2. Enable Branch Protection on `main`
In GitHub → **Settings → Branches → Add branch protection rule** for `main`:
- Enable **Require a pull request before merging**.
- Enable **Require status checks to pass before merging** and select **`Type-check, Rules Lint, Unit Tests & Build`**.

### 3. Create Two GitHub Environments
In GitHub → **Settings → Environments**, create:
- **`staging`** (URL: `https://staging.etamman.com`)
- **`production`** (URL: `https://etamman.com`) — optionally add required reviewers if you want manual approval before production deploy.

### 4. Add Secrets & Variables in Each Environment

| Type | Name | Staging Example | Production Example |
| :--- | :--- | :--- | :--- |
| **Secret** | `GCP_PROJECT_ID` | Your staging GCP/Firebase project ID | Your production GCP/Firebase project ID |
| **Secret** | `GCP_SA_KEY` | Service Account JSON with Cloud Run Admin + Storage/Artifact Registry + Secret Manager Accessor + Firebase Rules Admin | Same for production |
| **Secret** | `FIREBASE_PROJECT_ID` | Optional: staging Firebase project ID (for deploying `firestore.rules`) | Optional: production Firebase project ID |
| **Variable** | `CLOUD_RUN_SERVICE` | `itmen-staging` | `itmen-prod` |
| **Variable** | `GCP_REGION` | `europe-west2` | `europe-west2` |
| **Variable** | `AI_PROVIDER` | `gemini` | `gemini` |
| **Variable** | `AI_MODEL` | `gemini-4-hydrogen` | `gemini-4-hydrogen` |
| **Variable** | `AI_PAID_TIER` | `false` *(or `true` once billed)* | `true` *(required for AI in production)* |

Also store **`GEMINI_API_KEY`** in **Google Cloud Secret Manager** inside each project so Cloud Run mounts it securely at runtime.

### 5. Map Custom Domains in DNS
In **Google Cloud Run → Domain Mappings**:
- Map `staging.etamman.com` → `itmen-staging`
- Map `etamman.com` → `itmen-prod`

Add the CNAME / A records provided by Cloud Run in your `etamman.com` DNS provider. SSL certificates are provisioned automatically.
