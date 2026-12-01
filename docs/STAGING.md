# Staging

Staging is a second copy of this back end with its own database and synthetic data. Front-end PR previews use it, so nobody tests a preview against real applicants' data.

How the parts connect:

- The front end's Cloudflare Pages Function (`functions/api/[[path]].js` in ruidea-frontend) sends `/api/*` from `pasaporte.dea.ong` and `admin.pasaporte.dea.ong` to production.
- It sends `/api/*` from every other host (`<hash>.ruidea.pages.dev` previews, `<branch>.ruidea.pages.dev` aliases, `ruidea.pages.dev`) to the URL in the `STAGING_BACKEND_URL` Pages variable.
- If `STAGING_BACKEND_URL` is missing, is not https or names a production host, the function answers 503. It never falls back to production.
- This repo's CI deploys a branch you choose to the staging container app (`deploy-staging` in `.github/workflows/ci.yml`).

## Naming warning: `rg-disfam-staging` holds production

The resource group `rg-disfam-staging` holds the **production** container app `ruidea` (the back end of `pasaporte.dea.ong`). It also holds the DISFAM staging apps and the registry `acrdisfamstge6bc0b`.

- Do not put RUIDEA staging in `rg-disfam-staging`. The staging deploy job refuses that resource group and the app name `ruidea`.
- Rename the group or tag it as production. If you move or rename it, change the `RESOURCE_GROUP` default in `scripts/deploy.sh` in the same PR.

## What a person must create

The Azure resources are made by hand. Foreman's Azure access is read-only.

### 1. Resource group and container app

1. Create a resource group for RUIDEA staging, for example `rg-ruidea-staging`.
2. Create a Container Apps environment and a container app in it, for example `ruidea-staging`. Use ingress on port 3001 with https.
3. Choose a registry for the images. You can use `acrdisfamstge6bc0b`: staging images use the name `ruidea-backend-staging`, so they never share a tag with production images. A separate registry gives cleaner access control.
4. Give the container app pull access to the registry (a managed identity with `AcrPull`).

The first deploy sets the image. Until then, any placeholder image is fine.

### 2. PostgreSQL database

1. Create a PostgreSQL database that is **not** on the production server, for example a small Azure Database for PostgreSQL flexible server.
2. Put its URL in the container app's `DATABASE_URL` secret.

The container applies the Prisma migrations when it starts, so an empty database gets the whole schema on the first deploy.

### 3. Synthetic data

When the first revision runs, fill the database from a laptop. Do not run the seed inside the container: the image sets `NODE_ENV=production`, and the seed refuses to run with it.

```sh
DATABASE_URL='<staging database URL>' npm run db:seed:staging
```

The seed adds seven synthetic applicants (every review state, `@example.com` emails, `0000000N` DNIs), the passport counter, and one verifier key. It prints these values once:

- The applicant logins and their shared password.
- The `X-Verifier-Key` for the synthetic verifier.
- The admin login, and the `USER_ADMIN` and `CLAVE_HASHEADA_ADMIN` values to set on the container app.

If any table already has rows, the seed stops. Add `-- --force` to add the seed anyway (existing rows stay; duplicate emails are skipped).

### 4. Container app environment variables

Set these on the staging container app. Make every secret new: never copy a production value.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | The staging database (secret). |
| `JWT_SECRET` | A new random value (secret), for example `openssl rand -base64 48`. |
| `USER_ADMIN`, `CLAVE_HASHEADA_ADMIN` | From the seed output. |
| `VERIFY_PASSWORD` | A new shared verification password (secret). |
| `CORS_ORIGINS` | `https://*.ruidea.pages.dev,https://ruidea.pages.dev` |
| `FRONTEND_URL` | A staging front-end URL, for example `https://staging.ruidea.pages.dev`. Email links point here. |

Do **not** set these:

- `AZURE_STORAGE_CONNECTION_STRING`: leave it unset, or use a separate staging storage account. Never use the production blob account.
- `SMTP_KEY`: leave it unset. Emails then fail on staging, and no email reaches a real address.

Leave `NODE_ENV` as the image sets it (`production`). Staging is served over https through the Pages proxy, so the `Secure` and `SameSite=None` cookies that production mode sets work there.

A `*.` entry in `CORS_ORIGINS` matches one subdomain label. `https://*.ruidea.pages.dev` matches `https://abc123.ruidea.pages.dev`, but not `https://ruidea.pages.dev` or `https://a.b.ruidea.pages.dev`.

### 5. GitHub `staging` environment

In this repo, open Settings → Environments and create `staging`. Add these environment **variables**:

| Variable | Value |
| --- | --- |
| `STAGING_AZURE_CLIENT_ID` | The client id of an app registration for staging deploys. |
| `STAGING_AZURE_TENANT_ID` | The tenant id. |
| `STAGING_AZURE_SUBSCRIPTION_ID` | The subscription of the staging resource group. |
| `STAGING_ACR_NAME` | The registry from step 1, without `.azurecr.io`. |
| `STAGING_CONTAINER_APP` | The staging container app, for example `ruidea-staging`. |
| `STAGING_RESOURCE_GROUP` | The staging resource group, for example `rg-ruidea-staging`. |

Sign-in uses OIDC, so the environment needs no password or secret:

1. Create a separate app registration for staging. Do not reuse the production one.
2. Add a federated credential with the subject `repo:LectO-App/ruidea-backend:environment:staging`.
3. Give it `Contributor` on the staging resource group and `AcrPush` on the registry. Give it nothing on production.

The variables have `STAGING_` names, so a missing one never falls back to a production repository variable. If any of them is missing, the job skips its deploy steps and passes.

### 6. Cloudflare Pages variable

In the Cloudflare dashboard, open the `ruidea` Pages project → Settings → Variables and Secrets. Add `STAGING_BACKEND_URL` with the staging container app's https URL, for example `https://ruidea-staging.<environment>.westeurope.azurecontainerapps.io`.

- Set it for the **Preview** environment, so PR previews and branch aliases work.
- Also set it for **Production**: the production deployment also answers on `ruidea.pages.dev`, and that host uses staging. `pasaporte.dea.ong` ignores the variable.
- Redeploy (or push to the PR) after you change it. A deployment keeps the variables it was built with.

## Add the staging deploy job to CI

The `deploy-staging` job is in `docs/staging-ci.patch`, because the bot that wrote it may not change workflow files. A person with the `workflows` permission adds it:

```sh
git apply docs/staging-ci.patch
git rm docs/staging-ci.patch
git add .github/workflows/ci.yml
git commit -m "CI: deploy a chosen branch to staging by hand"
```

The patch adds a `branch` input to the manual run. It also makes the production deploy run on a manual run only when `branch` is empty. Pushes to master deploy to production as before.

## Deploy a branch to staging

1. In GitHub, open Actions → CI → Run workflow.
2. Keep "Use workflow from" on `master`. Type the branch in `branch`.
3. Run it.

The job checks out that branch, runs lint and the tests, builds the image `ruidea-backend-staging:<commit>` and points the staging container app at it.

If you leave `branch` empty, the workflow redeploys master to production, as before.

Staging has one back end. The last branch deployed is the one every preview uses.
