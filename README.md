# Research Skill Repository

A public website where researchers share agent skills built from their papers, and where other people find, save, and download those skills.

A **skill** is a small folder of instructions and reference material that a language model can load and follow. Each skill in this repository carries out a method described in one research paper.

**Live site:** https://aladdin-abu-lee.github.io/skill/
**API:** https://skill-pi-kohl.vercel.app

## What the system does

- **Every skill is linked to a paper.** Skills without a paper are not accepted.
- **Skills carry a verification state.** "Verified by authors" means an author of the paper tested the skill and recorded the models and conditions used. Unverified skills are still listed and usable, with a warning.
- **Anyone can browse, search, filter, and download** without an account. Search is plain keyword matching that runs entirely in the browser.
- **A saved library.** Anyone can save skills on their device. Signing in with GitHub keeps the library across devices, with private notes and flags such as "Updated since you saved it".
- **An author dashboard ("My skills").** Authors draft a skill in a form, submit it, and the site opens a GitHub pull request on their behalf. They can also request the verified badge.
- **A maintainer dashboard.** Visible only to maintainers: counts, the review queue with live pull request status, and authorship claims. Maintainers request changes or reject there. Approving is merging the pull request on GitHub, which the site cannot do.

The GitHub repository is the single source of truth for published skills. Nothing is published without a merged pull request.

## Architecture

The system has four parts, all on free tiers:

```
                         ┌──────────────────────────────┐
   Browser ── static ──▶ │ GitHub Pages                 │  index.html, app.js, config.js, skills.json
      │       files      └──────────────────────────────┘
      │                                ▲
      │                                │ deploy on merge to main
      │                  ┌──────────────────────────────┐
      │                  │ GitHub repository            │  skills/<id>/  (SKILL.md, meta.json, ...)
      │                  │ + GitHub Actions             │  validate → build skills.json → publish
      │                  └──────────────────────────────┘
      │                         ▲            │
      │       GitHub App token  │            │ webhooks (pull request events)
      │       (opens PRs)       │            ▼
      │                  ┌──────────────────────────────┐
      └── fetch + ─────▶ │ API on Vercel (server/)      │  sign in, library, drafts, submissions, claims
          Bearer token   └──────────────────────────────┘
                                       │
                                       ▼
                         ┌──────────────────────────────┐
                         │ MongoDB Atlas (M0)           │  users, sessions, library, drafts, claims
                         └──────────────────────────────┘
```

| Component | Role | Where | Cost |
| --- | --- | --- | --- |
| **GitHub repository** | Holds each skill as a folder under `skills/`, plus the site and API code | This repo | Free |
| **GitHub Actions** | Validates every pull request; on `main`, builds `skills.json` and deploys the site | `.github/workflows/site.yml` | Free |
| **GitHub Pages** | Serves the static site: list, search, filters, detail view, download | `index.html`, `app.js`, `config.js` | Free |
| **Vercel** | Runs the API as one Node serverless function. It is the only part that holds secrets | `server/` (Vercel Hobby) | Free |
| **MongoDB Atlas** | Stores personal data only: accounts, sessions, libraries, drafts, authorship claims | M0 cluster | Free (512 MB) |
| **GitHub App** | Signs people in with GitHub, and opens pull requests for site submissions | Registered on the owner's account | Free |

### Why it is split this way

- **Browsing never depends on the API.** The skill list comes from `skills.json`, a static file built from the repository. If Vercel or Atlas is down, browsing, search, download, and local saving still work, and a banner says account features are unavailable.
- **Secrets cannot live on GitHub Pages.** A static site is public files only. The MongoDB connection string and the GitHub App secrets live in Vercel's environment settings, so the API is the only component that can touch the database or GitHub on someone's behalf.
- **Published skills stay in Git, not the database.** The repository gives free file storage, history, public review, and downloads. MongoDB holds only small personal records and never copies skill content.

### How sign in works

GitHub Pages (`*.github.io`) and the API (`*.vercel.app`) are on different sites, so browsers block cookies between them. The site uses a session token in a header instead:

1. The site sends the browser to the API's `/auth/github/start`, which redirects to GitHub.
2. GitHub redirects back to the API's `/auth/github/callback`. The API reads the GitHub user ID and login, then discards the GitHub token.
3. The API redirects back to the site with a one-time, two-minute code in the URL fragment (`#login=<code>`).
4. The site exchanges the code at `POST /auth/exchange` for a 30-day session token, kept in local storage and sent as `Authorization: Bearer`. The server stores only a hash of it.

The site never sees or stores a password or GitHub token. All user content is rendered as text, and a Content Security Policy allows only the site's own scripts.

### How a submission becomes a published skill

1. An author fills in the form in **My skills**. Drafts autosave to MongoDB.
2. **Submit for review** runs the validator (`server/lib/validate.js`). If it passes, the API uses the GitHub App to commit the files to a branch `site/<skill-id>/<submission-id>` and open a pull request with a maintainer checklist.
3. GitHub Actions validates the pull request again.
4. A maintainer reviews and merges in GitHub. Webhooks keep the author's dashboard in step (changes requested, merged, closed).
5. On merge, Actions rebuilds `skills.json` and redeploys the site. The skill appears within a few minutes.

Authors who prefer GitHub can open a pull request by hand; the same validator runs on it.

### Verification

The "Verified by authors" badge reflects only the `verified` block in `meta.json` on `main`. To get it, an author requests verification, records the models, conditions, and tests, and, if not already confirmed, gives evidence of authorship (ORCID iD, institutional email, or profile page). A maintainer approves the claim in the Dashboard tab and merges the pull request. If someone not confirmed as an author later changes SKILL.md, the API removes the badge in that pull request.

## Repository layout

```
index.html, app.js, config.js   The static site (no build framework)
skills/<skill-id>/
  SKILL.md                      The skill itself (required)
  meta.json                     Paper, labels, owners, verification (required)
  references/                   Longer material the skill points to (optional)
  tests/                        Task items and expected behavior (required for verification)
scripts/build-index.mjs         Validates all skill folders and writes skills.json
.github/workflows/site.yml      Validate on PRs; build and deploy to Pages on main
server/                         The API deployed to Vercel
  api/index.js                  Single function; all routes
  lib/                          auth, db, github, http helpers, and the shared validator
  README.md                     One-time setup for Atlas, Vercel, and the GitHub App
```

Allowed values for paper status, domains, and activation are defined once, in `server/lib/validate.js`. The API and the Actions validator import it, and the index builder copies the values into `skills.json` for the site.

## Adding a skill

Through the site: sign in, open **My skills**, choose **Enter it manually**, and submit. If the skill is already in a public GitHub repository, choose **Import from a GitHub repository** and paste the repository or folder link. The API copies `SKILL.md`, `meta.json`, and the text files in `references/` and `tests/` at the current commit into a draft, lists anything it skipped, and records the source commit in the pull request. It never takes `verified`, `owners`, or `version` from the imported `meta.json`.

`SKILL.md` must start with a header whose `name` is the skill ID and whose `description` says what the skill does (up to 1,024 characters).

By hand: add a folder under `skills/<skill-id>/` with `SKILL.md` and `meta.json`, then open a pull request. Check it locally first:

```sh
node scripts/build-index.mjs --check
```

No change to site code is needed; adding the folder is enough to list it.

## Running locally

```sh
node scripts/build-index.mjs --out skills.json
python3 -m http.server 8000      # then open http://localhost:8000
```

To run the site without accounts, set `API_BASE` to `''` in `config.js`. Browsing works and saves stay in the browser.

## Setting up the API

See [`server/README.md`](server/README.md) for creating the MongoDB Atlas cluster, the Vercel project (root directory `server`), and the GitHub App, and for the environment variables. Check the deployment at `<API_URL>/health`, which returns `{"ok":true}`.
