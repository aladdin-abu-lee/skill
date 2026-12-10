# Research Skill Repository API

A small serverless API for site accounts, the saved library, the author dashboard, and the maintainer queue. It runs free on Vercel Hobby with a free MongoDB Atlas M0 database. The website itself stays on GitHub Pages.

Everything here is public on GitHub Pages, so this folder holds **no secrets**. Secrets go only into Vercel's environment settings.

## One-time setup (about 30 minutes)

Do the steps in this order, because later steps need values from earlier ones.

### 1. MongoDB Atlas (free)

1. Sign up at https://www.mongodb.com/cloud/atlas and create a free **M0** cluster.
2. **Database Access** → add a database user with a strong password and the "Read and write to any database" role.
3. **Network Access** → add `0.0.0.0/0`. Vercel's free plan has no fixed IP addresses, so the user and password are what protect the database.
4. **Connect** → **Drivers** → copy the connection string. Put the password into it. This is `MONGODB_URI`.

The API creates its collections and indexes on first use.

### 2. Vercel project (free)

1. Sign up at https://vercel.com with GitHub. Choose **Add New → Project** and import this repository.
2. Set **Root Directory** to `server`. Set Framework Preset to **Other**. If you skip this, Vercel serves the website instead of the API: `<API_URL>/` shows the skill list and `<API_URL>/health` returns 404. To fix it later, go to **Settings → Build and Deployment → Root Directory**, then redeploy.
3. Deploy once, even though it will not work yet. Note the address. For this project it is `https://skill-pi-kohl.vercel.app`, which is `API_URL`.

### 3. GitHub App (free)

GitHub → **Settings → Developer settings → GitHub Apps → New GitHub App**.

| Setting | Value |
| --- | --- |
| GitHub App name | Any unique name, for example "Research Skill Repository" |
| Homepage URL | The site, for example `https://aladdin-abu-lee.github.io/skill/` |
| Callback URL | `<API_URL>/auth/github/callback` |
| Expire user authorization tokens | Leave on (the API does not keep user tokens) |
| Request user authorization (OAuth) during installation | Off |
| Webhook → Active | On |
| Webhook URL | `<API_URL>/webhooks/github` |
| Webhook secret | A long random string. This is `GITHUB_WEBHOOK_SECRET` |
| Repository permissions | **Contents: Read and write**, **Pull requests: Read and write** (Metadata: Read is added automatically) |
| Account permissions | None |
| Subscribe to events | **Pull request**, **Pull request review** |
| Where can this app be installed | **Any account**. A private app ("Only on this account") shows other people a 404 page when they try to sign in. Others installing it changes nothing, because the API only uses the installation on `GITHUB_REPO` |

After creating it:

1. Copy the **App ID** (`GITHUB_APP_ID`) and **Client ID** (`GITHUB_CLIENT_ID`).
2. **Generate a new client secret** (`GITHUB_CLIENT_SECRET`).
3. **Generate a private key**. A `.pem` file downloads. Its whole contents are `GITHUB_APP_PRIVATE_KEY`. Do not commit this file.
4. **Install App** → choose your account → **Only select repositories** → pick the repository that holds the skills.

### 4. Environment variables

In Vercel → Project → **Settings → Environment Variables**, add every variable in `.env.example` with real values. Then **Redeploy**.

Check that `<API_URL>/health` returns `{"ok":true}`, and that `<API_URL>/health/github` returns `{"ok":true,...}`. If the second one fails, its `error` says which GitHub App setting is wrong.

### 5. Connect the site

In `config.js` at the repository root, set `API_BASE` to `API_URL`. If the API is not on `*.vercel.app`, also add its address to `connect-src` in the Content-Security-Policy line of `index.html`.

Commit and push. Open the site, choose **Sign in with GitHub**, and approve the app. The first sign in creates your account.

### 6. GitHub Pages

The site is built by `.github/workflows/site.yml`, not served straight from the branch, because `skills.json` is generated.

1. Repository **Settings → Pages → Build and deployment → Source**: choose **GitHub Actions**.
2. **Actions** tab → **Site** → **Run workflow** (or push to `main`). When it finishes, the site is at `https://<owner>.github.io/<repo>/`. That address, with a trailing slash, must equal `SITE_URL`.

GitHub Pages is free for public repositories. A private repository needs a paid plan.

## How a submitted skill reaches the Skills tab

1. **Submit** in My skills: the API commits `skills/<id>/` to a branch `site/<id>/<submission-id>` and opens a pull request. Only the author sees the submission, on My skills.
2. The **Site** workflow checks the folder on the pull request with `scripts/build-index.mjs --check`. It uses the same rules as the API (`server/lib/validate.js`), so pull requests made by hand are checked too.
3. A maintainer merges. The webhook marks the submission **Published** on the author's dashboard.
4. The push to `main` runs the workflow again. It builds `skills.json` from every `skills/<id>/` folder and deploys the site. The skill appears for everyone a minute or two later.

To check skills locally: `node scripts/build-index.mjs` writes `skills.json` at the repository root. Serve the root with any static server (for example `python3 -m http.server`), because browsers do not load `skills.json` from a `file://` page.

## Notes

- **Maintainers** are the GitHub user IDs (or logins) in `MAINTAINERS`. Only they see the Dashboard tab. From it they request changes or reject; approving means merging the pull request on GitHub. The API never merges.
- **Branch protection** (required): in **Settings → Rules → Rulesets**, add a branch ruleset for `main` that requires a pull request, requires the **build** status check, and blocks force pushes and deletion. Leave the bypass list empty except for the repository admin, and never add the GitHub App. Then no submission and no API bug can publish a skill without the owner merging it.
- **Pull requests** are written to `GITHUB_REPO` under `SKILLS_PATH/<skill-id>/`, on branches named `site/<skill-id>/<submission-id>`.
- **Free-tier limits.** Atlas M0 pauses a cluster after a long period with no activity. Resume it from the Atlas dashboard. Vercel Hobby is for non-commercial use, which fits an academic project.
- **Local development**: `npm install`, then `npx vercel dev` with a `.env` file. Use a second GitHub App whose URLs point at `http://localhost:3000`, and set `SITE_URL` to the local site address.
