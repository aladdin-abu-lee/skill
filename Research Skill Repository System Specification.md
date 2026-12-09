# Research Skill Repository: System Specification

Dec 9, 2026 · @Jasmine · Revision 3: site accounts, saved library, and author dashboard, built on free tiers

## 1. Overview

The Research Skill Repository is a public website where researchers share agent skills converted from their papers, and where other people find, save, and download those skills. The site is served as static files from GitHub Pages. A small serverless API on Vercel and a MongoDB Atlas database hold accounts and personal data. The published skills themselves stay in a public GitHub repository. Every part runs on a free tier.

A skill is a small folder of instructions and reference material that a language model can load and follow. Each skill in the repository carries out a method described in one research paper.

**Why it exists.** Converting a paper into a skill takes effort, and checking that the skill matches the paper takes expertise only the authors have. The repository lets authors do that work once and share the result, so others can build on it without repeating the effort. It accompanies a research paper on converting research artifacts into skills and will be released with that paper.

**What makes it different from a generic skill list.**

- Every skill is linked to a paper. Skills without a paper are not accepted.
- Skills carry a verification state. "Verified by authors" means an author of the paper tested the skill and recorded the models and conditions used.
- Unverified skills are still listed and usable, with a clear warning.

**Two user groups.**

| Group | Goal | Account needed |
| --- | --- | --- |
| Skill users | Find a skill, judge whether to trust it, download it, and optionally save it to a personal library | None to browse, download, or save on one device. A site account to keep a library across devices |
| Paper authors | Submit a skill for their paper, manage it, and get it marked as verified | A site account, created by signing in with GitHub |

A third role, the maintainer, reviews submissions and grants the verified badge.

**Revision history.** Revision 1 kept the site read-only and sent every write to GitHub. Revision 2 added sign up and sign in on the site, a saved library, and a "My skills" dashboard. Revision 3 settles how to run all of this for free (section 11, questions 12 to 14) and records what has been built. The GitHub repository is still the single source of truth for published skills. The site opens pull requests on the author's behalf, so maintainers keep the same review process.

## 2. Scope

Version 1 has three parts. Browsing runs entirely in the browser. Accounts, libraries, and drafts go through the API. Published skill content changes only through merged pull requests.

| In scope for version 1 | Out of scope for version 1 |
| --- | --- |
| List all skills with name, paper, status, verification badge, domain, activation | Passwords stored by the site, and sign in by email (section 7) |
| Keyword search and four filters, running in the browser | Server-side or semantic (AI) search |
| Skill detail view with paper link, keywords, verification conditions, SKILL.md preview | Importing a paper and suggesting skills automatically |
| Download of a skill folder | Running or testing skills on the site |
| Sign up and sign in on the site with GitHub | Sign in with ORCID (authors type their ORCID iD as evidence instead) |
| Saved library: save, unsave, note, and list skills; works signed out and syncs after sign in | Sharing libraries publicly or between users |
| "My skills" author dashboard: draft, submit, edit, and track skills; request verification | Combining several skills or detecting conflicts between them |
| Submission through the site, which opens a GitHub pull request; direct pull requests still accepted | Skills that are not linked to a paper |
| Maintainer queue for authorship claims | Publishing a skill without maintainer review |
| Guidelines and an explanation of labels and search | Binary files in `references/` or `tests/` through the site |

The paper-import assistant and multi-skill composition are planned as follow-on work and should not shape version 1 decisions beyond keeping the data format open to extension.

## 3. Users and main flows

There are six flows. Flows A to C are unchanged from revision 1 except for where they start. Flows D to F are new.

**Flow A: a skill user finds and downloads a skill**

1. Opens the site and lands on the Skills tab.
2. Types a search term or sets filters.
3. Opens a skill row to see its description, paper, keywords, and verification details.
4. Reads the verification badge and conditions.
5. Downloads the skill folder, or saves it to their library (Flow E).
6. Tests the skill on their own model before using it.

**Flow B: a paper author submits a skill**

1. Signs in (Flow D) and opens "My skills".
2. Chooses "New skill" and fills in a form that mirrors `meta.json`, writes or pastes SKILL.md, and optionally adds text files to `references/` and `tests/`.
3. The draft saves automatically. Drafts are private and stored in the database.
4. Chooses "Submit for review". The API runs the same checks as the validator (FR-18) and shows any errors next to the fields.
5. If the checks pass, the API opens a pull request through the project's GitHub App. The pull request body names the submitter's GitHub account and any authorship claim.
6. The dashboard shows the submission state: Draft, Submitted, Changes requested, Published, or Closed. Webhooks from GitHub keep this up to date.
7. A maintainer reviews and merges. The site rebuilds and the skill appears, marked "Not verified" unless Flow C has also completed.

Authors who prefer GitHub can still open a pull request by hand, as in revision 1. The skill then shows in their dashboard once its `owners` field lists them.

**Flow C: an author gets the verified badge**

1. In "My skills" or on the skill's detail view, the author chooses "Request verification". For a new skill, they tick "I am an author of this paper and have tested this skill" instead.
2. The author fills in the models, conditions, and test files. If they have not yet been confirmed as an author of the paper, they also say how a maintainer can confirm it (ORCID iD, institutional email, or a profile page). This creates an authorship claim.
3. The API opens or updates a pull request that fills the `verified` block of `meta.json`.
4. A maintainer reviews the claim in the Review tab and confirms that the submitter is a listed author of the paper.
5. If confirmed, the maintainer approves the claim and merges, and the skill shows "Verified by authors". Later submissions by the same person for the same paper need no new claim.
6. If not confirmed, the skill stays "Not verified" and the maintainer writes what is missing. The author sees this in the dashboard and in the pull request.

**Flow D: a person signs up or signs in**

1. Chooses "Sign in with GitHub" in the header. There is one button for both sign up and sign in, since the first sign in creates the account.
2. Is sent to GitHub, approves the app, and returns to the page they started on.
3. On first sign in, the API creates a user record from the GitHub profile. The display name starts as the GitHub name and can be changed on the Account page.
4. Any skills saved while signed out are merged into the account library.
5. "Sign out" ends the session on the server and removes the token from the browser.

**Flow E: a person saves skills to a library**

1. Chooses "☆ Save" on a skill row or in the detail view.
2. If signed in, the save is written through the API. If signed out, it is kept in the browser's local storage and a note offers sign in to keep it across devices.
3. Opens "Library" to see saved skills, with the same search and filters as the Skills tab, plus a private note per skill.
4. A saved skill that has been removed from the repository is listed under "No longer available".
5. When a saved skill changes, the library row shows "Updated since you saved it", "Now verified by authors", or "Verified badge removed".

**Flow F: a maintainer handles the queue**

1. Signs in. Maintainers are the GitHub logins listed in the API's `MAINTAINERS` setting.
2. Opens the Review tab to see pending authorship claims, each with the paper, its author list, and the evidence.
3. Approves or rejects each claim with a short reason. The result is stored with the maintainer's login and the date.
4. Merging and requesting changes still happen in GitHub.

## 4. Functional requirements

"Must" items are required for release. "Should" items are expected but can follow shortly after. The Status column records what the current build does.

| ID | Area | Requirement | Priority | Status |
| --- | --- | --- | --- | --- |
| FR-1 | Navigation | Sections reachable by URL hash: Skills (`#skills`), Library (`#library`), My skills (`#mine`), Guidelines (`#guidelines`), Keywords and search (`#how`), Account (`#account`), Review (`#review`, maintainers only). Skills is the default. | Must | Done |
| FR-2 | Skill list | Show every skill as a compact row: name, short paper name, first author, venue, verification badge, paper status, domains, activation, save button. | Must | Done |
| FR-3 | Skill list | Sort author-verified skills first, then alphabetically by name. | Must | Done |
| FR-4 | Skill list | Show a count of results and of author-verified results. | Must | Done |
| FR-5 | Search | One text box. Matching follows the rules in section 6. | Must | Done |
| FR-6 | Filters | Four filters: verification, paper status, domain, activation. All apply together with search. | Must | Done |
| FR-7 | Skill detail | Expanding a row shows: description, full paper citation with link, keywords with their source, verification details, paper status, activation, SKILL.md preview. | Must | Done |
| FR-8 | Skill detail | Each skill has its own shareable URL (`#skill/<id>`). | Should | Done |
| FR-9 | Download | Download SKILL.md from the detail view. | Must | Done |
| FR-10 | Download | Download the whole skill folder as a zip. | Should | To build |
| FR-11 | Verification | Show "Verified by authors" or "Not verified" on every row and detail view. | Must | Done |
| FR-12 | Verification | For verified skills show: who verified, date, generator model, models tested, conditions, link to tests. | Must | Placeholders until FR-17 |
| FR-13 | Verification | Show a warning on verified skills that use outside the listed conditions is untested, and on unverified skills that no author has checked them. | Must | Done |
| FR-14 | Guidelines | A Guidelines section with two columns, one for skill users and one for paper authors, plus the folder layout, the `meta.json` template, and the accounts table. | Must | Done |
| FR-15 | Explanation | A section that explains the three kinds of labels and exactly how search matches. The text must stay in step with the real behavior. | Must | Done |
| FR-16 | Accounts | "Sign in with GitHub" starts sign in through the project's GitHub App and returns the person to the page they were on. The first sign in creates the account. The site never sees or stores a GitHub password or GitHub token. | Must | Done |
| FR-17 | Data | The site reads published skills from the generated `skills.json`, not from data typed into the page and not from the database. Adding a skill folder is enough to list it. | Must | Done (`scripts/build-index.mjs`, `.github/workflows/site.yml`) |
| FR-18 | Submission | An automated check validates `meta.json` against the schema in section 5, confirms SKILL.md exists, and confirms domains and activation use allowed values. The same check runs in the API before it opens a pull request and in GitHub Actions on every pull request. | Must | Done |
| FR-19 | Submission | A pull request template and an issue template for authors who work in GitHub directly. Pull requests opened by the site include a maintainer checklist automatically. | Should | Site side done; templates to build |
| FR-20 | Empty state | When nothing matches, say so and suggest a shorter word or clearing a filter. | Must | Done |
| FR-21 | Accounts | The header shows the signed-in person's avatar and name with a menu: Library, My skills, Account, Review queue (maintainers), Sign out. | Must | Done |
| FR-22 | Accounts | Account page: display name, linked GitHub account, papers confirmed as author, download my data (JSON), delete my account. Deleting removes the user, sessions, library, drafts, and claims from the database. Published skills stay, because they are in the public repository. | Must | Done |
| FR-23 | Library | Save and unsave from the list and detail views. Saved state shows on every row as text ("☆ Save" or "★ Saved"). | Must | Done |
| FR-24 | Library | Library view lists saved skills with the same search and filters, plus the date saved and a private note. | Must | Done |
| FR-25 | Library | Signed-out saves go to local storage and merge into the account on next sign in. | Should | Done |
| FR-26 | Library | Flag saved skills that were updated, gained or lost the badge, or were removed since saving. | Should | Done |
| FR-27 | My skills | List every skill the person owns (published skills whose `owners` include them, plus their drafts, submissions, and authorship claims), with state and pull request link. | Must | Done |
| FR-28 | My skills | Create and edit a skill with a form that mirrors `meta.json`, a plain-text SKILL.md editor, and upload of text files for `references/` and `tests/`. Drafts autosave three seconds after the last change. | Must | Done |
| FR-29 | My skills | "Submit for review" validates, then opens a pull request through the GitHub App. Submitting again updates the same pull request. "Edit" on a published skill opens a pull request that changes it. | Must | Done |
| FR-30 | My skills | Submission state stays in step with GitHub through webhooks: changes requested, merged, closed, reopened. | Must | Done |
| FR-31 | Verification | "Request verification" collects the `verified` block and, when needed, authorship evidence that becomes a claim. | Must | Done |
| FR-32 | Maintainer | A queue of pending authorship claims with approve and reject actions, each recorded with reviewer, date, and reason. | Must | Done |
| FR-33 | Owners | A published skill can be edited through the site only by people listed in its `owners`, or by maintainers. A confirmed author who requests verification is added to `owners` in that pull request. | Should | Done |
| FR-34 | Resilience | If the API is down, browsing, search, download, and local saving still work. A banner says that account features are unavailable. | Must | Done |

## 5. Data model

Published skills live as folders in the GitHub repository. Personal data lives in MongoDB. Nothing about a published skill is stored only in the database.

### 5.1 Skill folders (repository)

```
skills/<skill-id>/
  SKILL.md        the skill itself (required)
  meta.json       paper, labels, owners, verification (required)
  references/     longer material the skill points to (optional)
  tests/          task items and expected behavior (optional; required for verification)
```

`<skill-id>` is lowercase letters, digits, and single hyphens, up to 64 characters. It is unique and never reused. Files added through the site must be text (`.md`, `.txt`, `.json`, `.jsonl`, `.yaml`, `.yml`, `.csv`), at most 200 KB each, 1 MB and 20 files in total. SKILL.md is at most 100 KB.

**meta.json fields**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | Yes | Display name of the skill, up to 120 characters |
| `short` | string | Yes | Short paper or system name shown in the list row, up to 60 characters |
| `description` | string | Yes | One or two sentences on what the skill does |
| `paper` | string | Yes | Full paper title |
| `authors` | array of strings | Yes | In paper order |
| `venue` | string | Yes | Venue and year, or arXiv identifier |
| `url` | string | Yes | `https` DOI or arXiv link where one exists |
| `status` | string | Yes | One of: Published, arXiv, Under review, Under submission |
| `keywords` | array of strings | Yes | Copied verbatim from the paper when the paper prints keywords |
| `keywords_source` | string | Yes | `paper` or `submitter` |
| `domains` | array of strings | Yes | One or more values from the fixed domain list |
| `activation` | string | Yes | One of: Always on, Triggered, Safety check |
| `owners` | array of objects | Yes | People who may manage the skill through the site. Each is `{ "github_id": number, "github": "login" }`. The numeric ID is the key, because logins can change. Set by the API from the submitter's account. May be empty for pipeline-generated skills |
| `version` | integer | Yes | Starts at 1. The API increases it whenever SKILL.md changes. Used for "Updated since you saved it" |
| `verified` | object or null | Yes | `null` when not verified |
| `verified.by` | string | When verified | Name of the verifying author |
| `verified.date` | string | When verified | Date as `YYYY-MM-DD` |
| `verified.generator` | string | When verified | Model that generated the skill, or "hand-written" |
| `verified.models` | array of strings | When verified | Models the tests were run on |
| `verified.conditions` | string | When verified | Inputs and settings tested |

**Fixed domain list (initial).** Behavior change, Caregiving, Clinical care, Diet, Mental health, Personal informatics, Physical activity, Sleep. The list, the statuses, and the activations are defined once, in `server/lib/validate.js`. The API and the Actions validator import that file, and the index builder copies the values into `skills.json`, which the site and the guidelines read. (A separate `domains.json` was not used because the API is deployed from `server/` alone and cannot read files outside it.)

**Initial content.** Five skills, each with a placeholder SKILL.md:

| Skill ID | Paper | Status | Verified |
| --- | --- | --- | --- |
| `rupture-identification-resolution` | Lee et al., arXiv:2609.25287 | Under review | Yes |
| `rubrix-caregiver-risk-audit` | Goel et al., Findings of ACL 2026 | Published | Yes |
| `bloom-activity-coach` | Jörke et al., CHI 2026 | Published | No |
| `casebot-self-experiment-design` | Ishita et al., CHI 2026 | Published | No |
| `pre-consultation-intake` | Li et al., CHI 2024 | Published | No |

### 5.2 Database collections (MongoDB)

All collections live in one MongoDB Atlas database. Only the API connects to it. The API creates the indexes on first use.

| Collection | Fields | Indexes and notes |
| --- | --- | --- |
| `users` | `_id`, `github_id`, `github_login`, `display_name`, `avatar_url`, `confirmed_papers` (paper URLs the person is confirmed as an author of), `created_at`, `last_login_at` | Unique on `github_id`. The maintainer role is not stored; it comes from the `MAINTAINERS` setting |
| `sessions` | `_id` (SHA-256 hash of the session token), `user_id`, `created_at`, `expires_at` (30 days), `user_agent` | TTL on `expires_at`. The raw token exists only in the person's browser |
| `oauth_states` | `_id` (hash of the sign-in `state` value), `return_to`, `expires_at` (10 minutes) | TTL. Protects sign in against forged callbacks |
| `login_codes` | `_id` (hash of a one-time code), `user_id`, `expires_at` (2 minutes) | TTL. Single use; deleted when exchanged for a session |
| `library` | `_id`, `user_id`, `skill_id`, `saved_at`, `saved_version`, `saved_verified`, `note` (up to 1,000 characters) | Unique on (`user_id`, `skill_id`). Up to 500 per person |
| `submissions` | `_id`, `user_id`, `kind` (`new`, `edit`, `verify`), `skill_id`, `meta`, `skill_md`, `files` (list of `{ path, content }` text files), `evidence`, `state` (`draft`, `submitted`, `changes_requested`, `merged`, `closed`), `pr_number`, `pr_url`, `review_note`, `validation_errors`, `created_at`, `updated_at` | Index on (`user_id`, `updated_at`) and on `pr_number`. Up to 50 open per person |
| `claims` | `_id`, `user_id`, `skill_id`, `paper`, `paper_url`, `authors`, `evidence`, `github_login`, `display_name`, `state` (`pending`, `approved`, `rejected`), `reviewed_by`, `reviewed_at`, `reason`, `created_at` | Index on (`state`, `created_at`) for the queue |
| `rate` | `_id` (key and time window), `n`, `expires_at` | TTL. Counters for rate limits |
| `events` | `_id`, `user_id`, `action`, `target`, `at` | Audit log of submissions, claim decisions, and account deletions. TTL of 1 year |

The `library.skill_id` and `submissions.skill_id` values refer to folder names in the repository. The database never copies published skill content, so the repository stays the single source for what the site displays.

## 6. Labels and search

Search is plain text matching in the browser, and none of the labels is generated by a model. The Library view uses the same rules over the saved skills only, and also matches the person's private note.

**Three kinds of labels**

| Label | Source | Used for |
| --- | --- | --- |
| Paper keywords | Copied word for word from the paper's keywords section. If the paper prints none, the submitter writes them and `keywords_source` is `submitter`. | Search |
| Domain | Chosen by the submitter from the fixed list. Maintainers add new domains through a pull request. | Search and the Domain filter |
| Activation | Chosen by the submitter. Always on: shapes the whole conversation. Triggered: loads only when a specific situation occurs. Safety check: reviews a response before it is sent. | Search and the Activation filter |

Keywords are kept verbatim because they are the words that field already uses. The fixed domain list exists because author keywords are inconsistent across papers and do not work as a filter.

**Search rules**

1. The query is lowercased and split on whitespace into words.
2. For each skill, these fields are joined into one lowercased string: name, short name, description, paper title, authors, venue, keywords, domains, activation. In the Library view, the private note is added.
3. A skill matches when every query word appears in that string as a substring. Word order does not matter.
4. An empty query matches every skill.
5. Filters are applied together with the query. A skill must pass all of them.
6. Matching skills are sorted author-verified first, then by name.

**What search does not do.** No synonyms, no stemming, no spelling correction, no relevance ranking, and no search inside SKILL.md. "LLM" does not find "large language model". Nothing typed in the search box is sent to a server, including when signed in.

**Acceptance examples (against the five initial skills)**

| Query or filter | Expected result |
| --- | --- |
| Empty query, no filters | 5 skills, 2 author-verified |
| `sleep experiment` | 1 skill (CASEbot) |
| `care` | 2 skills (RubRIX, pre-consultation intake) |
| Paper status: Under review | 1 skill (Rupture) |
| Activation: Safety check | 1 skill (RubRIX) |

## 7. Verification and accounts

All identity comes from GitHub. The site never stores passwords or GitHub tokens. The verified badge is still granted only by a maintainer through a merged pull request.

**Verification states**

| State | Meaning | How a skill gets it |
| --- | --- | --- |
| Not verified | Generated by the pipeline or submitted without author testing. Usable, with a warning. | Default when `verified` is `null` |
| Verified by authors | An author of the paper tested the skill and recorded models, conditions, and tests. | A maintainer approves the authorship claim and merges the pull request that fills the `verified` block |

**Verification rules**

- The badge reflects only what is in `meta.json` on the main branch. The database records claims and their review, but it does not set the badge.
- Verification applies to the listed models and conditions. The site states that use outside them is untested.
- Verification does not claim the skill reproduces the paper's findings. It records that the authors checked it.
- A verified skill must have at least one file in `tests/`, either in the submission or already in the repository.
- When someone not confirmed as an author of the paper changes SKILL.md through the site, the API removes the badge in that pull request and says so in its description. Maintainers apply the same rule to hand-made pull requests.

**Why GitHub sign in, not email and password.** Storing passwords would mean handling password resets, sending email, and protecting a password database. GitHub sign in avoids all of this and costs nothing. It also gives the identity that the submission flow needs, since every published change is a GitHub pull request. Sign up is the first sign in. Skill users without GitHub can still browse, download, and save skills on their own device.

**How sign in works.** GitHub Pages and the API are on different sites (`*.github.io` and `*.vercel.app`), and browsers block cookies between them. So the site uses a session token sent in a header instead of a cookie.

1. The site sends the browser to `GET /auth/github/start?return=<current page>` on the API. The return address must be on the site.
2. The API stores a random `state` value (hashed) for 10 minutes and redirects to GitHub's authorize page for the project's GitHub App.
3. GitHub redirects back to `/auth/github/callback`. The API checks `state`, exchanges the code for a GitHub user token using the app's client secret, reads the GitHub user ID and login, and then discards the GitHub token.
4. The API creates or updates the `users` record, creates a one-time code that is valid for 2 minutes, and redirects to the return page with `#login=<code>` in the URL fragment. Fragments are never sent to servers.
5. The site immediately removes the fragment from the address bar and exchanges the code with `POST /auth/exchange` for a session token valid for 30 days. The token is kept in the browser's local storage.
6. Every API call sends the token in an `Authorization: Bearer` header. The server stores only a hash of it.

Keeping the token in local storage means a script injected into the page could read it. The site prevents injection by rendering all user content as text and by a Content Security Policy that allows only the site's own scripts (NFR-5). If the project later moves to a custom domain shared by the site and the API, the token can move to an `HttpOnly` cookie.

**How the site writes to GitHub.** A GitHub App, installed only on the skills repository with permission to read and write contents and pull requests, opens all pull requests from the site. It commits the files to a branch named `site/<skill-id>/<submission-id>` with a `Co-authored-by` line for the submitter, and opens the pull request with a description that records the submitter's GitHub account, the authorship status or claim, and a maintainer checklist. Submitters do not need to fork the repository or give the site access to their own repositories.

**Accounts**

| Action | Account needed |
| --- | --- |
| Browse, search, read, download | None |
| Save skills on this device | None (local storage) |
| Keep a library across devices | Site account |
| Submit, edit, or track a skill | Site account |
| Report a problem or ask a question (GitHub issue) | GitHub |
| Get the verified badge | Site account, plus a confirmed authorship claim |
| Review claims | Site account whose GitHub login is in `MAINTAINERS` |

## 8. Architecture and deployment

The system has four parts: a public GitHub repository for skills, a static site on GitHub Pages, a serverless API on Vercel, and a MongoDB Atlas database. All four are on free tiers. The site works for browsing even when the API and database are unavailable.

```
 Browser ── static files ──▶ GitHub Pages (index.html, app.js, config.js, later skills.json and zips)
    │
    └── fetch + Bearer token ─▶ API on Vercel (server/) ──▶ MongoDB Atlas M0
                                    │   ▲
                   GitHub App token │   │ webhooks (pull request events)
                                    ▼   │
                              GitHub repository (skills/, Actions)
```

| Component | What it does | Where it lives | Cost |
| --- | --- | --- | --- |
| `skills/` folders | Hold each skill's files and `meta.json` | The repository, under `SKILLS_PATH` | Free |
| Static site | Renders the list, runs search and filters, and calls the API for account features | `index.html`, `app.js`, `config.js` at the repository root, on GitHub Pages | Free |
| API | Sign in, sessions, library, drafts, submissions, claims, GitHub webhooks | `server/`, one Node function on Vercel Hobby at `skill-pi-kohl.vercel.app` | Free for non-commercial use |
| MongoDB Atlas | Stores the collections in section 5.2 | Atlas M0 cluster | Free (512 MB) |
| GitHub App | Sign in with GitHub, and opening pull requests | Registered under the owner's GitHub account | Free |
| Validator | Checks every `meta.json` and folder | `server/lib/validate.js`, used by the API and by `scripts/build-index.mjs` in GitHub Actions | Free |
| Index builder | Reads all `meta.json` files and writes `skills.json` (one zip per skill: to build) | `scripts/build-index.mjs`, run by `.github/workflows/site.yml` | Free |

**Why there must be an API.** A GitHub Pages site is public files only, so it cannot keep a secret. Talking to MongoDB requires a connection string, and finishing a GitHub sign in requires a client secret. Either one placed in the page would be readable by anyone. MongoDB's Data API, which once allowed limited browser access, has been retired. The API is therefore the only component that holds secrets, and it keeps them in Vercel's environment settings.

**Database network access.** Vercel's free plan has no fixed IP addresses, so Atlas must allow connections from anywhere (`0.0.0.0/0`). The database user's password, kept only in Vercel, is what protects it.

**API endpoints**

| Method and path | Purpose |
| --- | --- |
| `GET /auth/github/start`, `GET /auth/github/callback`, `POST /auth/exchange` | Sign in and sign up |
| `POST /auth/logout` | End the session |
| `GET /me`, `PATCH /me`, `DELETE /me`, `GET /me/export` | Account |
| `GET /me/library`, `PUT /me/library/:skillId`, `DELETE /me/library/:skillId`, `POST /me/library/merge` | Library |
| `GET /me/skills` | The person's submissions and claims |
| `POST /submissions`, `GET/PATCH/DELETE /submissions/:id`, `POST /submissions/:id/submit` | Drafts and submission |
| `GET /review/claims`, `POST /review/claims/:id` | Maintainer queue |
| `POST /webhooks/github` | Pull request events, checked by webhook signature |
| `GET /health` | Returns `{"ok":true}` for setup checks |

**On each merge to main**

1. The validator runs (GitHub Actions). It also runs on every pull request.
2. The index builder writes `skills.json` (one zip per skill: to build).
3. The workflow publishes the site to GitHub Pages.
4. The GitHub App webhook marks the matching submission as merged.

**Technology constraints**

- No server that the project must patch or keep running. The API runs on a managed serverless platform, and the database is managed by Atlas.
- No build framework for the site. Plain HTML, CSS, and JavaScript, deployed to GitHub Pages as static files. The API's only dependency is the official `mongodb` driver.
- No third-party scripts or trackers in the page. The only outside requests the page makes are to the project's API, GitHub avatars, and, during sign in, GitHub.
- The API address, repository URL, pipeline link, site name, and allowed values for the site are in `config.js`. The API's settings are environment variables listed in `server/.env.example`. Setup steps are in `server/README.md`.

## 9. Non-functional requirements

The site should stay simple and compact. It must also protect the personal data it now holds.

| ID | Area | Requirement |
| --- | --- | --- |
| NFR-1 | Design | Compact layout with little white space. Skills are list rows, not large cards. One accent color. |
| NFR-2 | Responsive | Usable from 360 px width. Filters wrap, and the detail view and skill editor become one column on narrow screens. |
| NFR-3 | Accessibility | Keyboard reachable controls, visible focus, labels on all inputs, text contrast of at least 4.5:1. Badges, saved state, and submission states are distinguishable by text, not color alone. |
| NFR-4 | Performance | Search and filters respond without noticeable delay for up to 500 skills. API calls for the library and dashboard respond in under 1 second at the 95th percentile, apart from the first call after the function has been idle. |
| NFR-5 | Security: content | Skill content and metadata come from users and are untrusted. Render all of it as text, never as HTML. Accept only `https` links. The page's Content Security Policy allows scripts only from the site itself, so the page has no inline scripts. |
| NFR-6 | Security: sessions | Session tokens are random, 256-bit, valid for 30 days, stored hashed on the server, and sent only in the `Authorization` header. Sign in uses a hashed `state` value and a single-use, two-minute login code passed in the URL fragment. The API accepts cross-origin requests only from the site's origin and rejects state-changing requests from any other `Origin`. |
| NFR-7 | Security: API | Every endpoint checks that the session user owns the record or is a maintainer. Rate limits: 30 sign-in starts per 10 minutes per IP address, and 10 submissions per hour per person. Caps of 500 library items and 50 open submissions per person. Uploads are size-limited and must be text. Secrets exist only in Vercel's environment settings. |
| NFR-8 | Privacy | No analytics, tracking cookies, or cookies of any kind. Search queries never leave the browser. The Account page lists what is stored. Users can download and delete their data (FR-22). |
| NFR-9 | Maintainability | Adding a skill requires no change to site code. Allowed values for status, domain, and activation are defined once (after build step 1). |
| NFR-10 | Consistency | The Keywords and search section describes the real matching rules. A change to search requires a change to that text in the same pull request. |
| NFR-11 | Availability | Browsing never depends on the API (FR-34). A free Atlas cluster pauses after a long idle period and must be resumed from the Atlas dashboard. Export the database weekly once real users join, because the free tier has no automatic backups. |
| NFR-12 | Browser support | Current versions of Chrome, Firefox, Safari, and Edge. |
| NFR-13 | Language | English interface. |

## 10. Build status

The site (`index.html`, `app.js`, `config.js`) and the API (`server/`) are written. Both live in the `aladdin-abu-lee/skill` repository, which is also where skills will live. The site runs without the API: when `API_BASE` in `config.js` is empty, browsing works, saves stay in the browser, and account sections say that accounts are not set up yet. The site was tested in headless Chrome against a mock API: sign in, library merge, flags, deep links, the editor, and field errors on submit. The API's validator and routing were tested locally. The API has not yet run against real GitHub and MongoDB accounts.

| Area | Status | Still to do |
| --- | --- | --- |
| Tabs with hash navigation, skill list, search, filters, detail view, shareable links | Done | |
| Guidelines and the Keywords and search explanation | Done | Review of wording by the project owners |
| Sign in, sign out, account page, data export and deletion | Done | Set up accounts (`server/README.md`) and set `API_BASE` |
| Library with local saves, merge on sign in, notes, and flags | Done | |
| My skills: drafts, autosave, submit as pull request, edits, state tracking | Done | Test end to end with the GitHub App |
| Verification requests, authorship claims, maintainer queue | Done | Test end to end |
| Skill data | Done: `skills/<id>/` folders, built into `skills.json` by GitHub Actions | Fill in verification details and `tests/` for the two verified skills |
| Download | SKILL.md only, built in the browser | Serve real files; zip per skill (FR-10) |
| Validation of hand-made pull requests | Done: `Site` workflow on every pull request | Make it a required check |
| Pull request and issue templates | Site-made pull requests only | Templates (FR-19) |

**Build order from here.** Each step can ship on its own.

1. ~~Move skill data into `skills/<id>/` folders, add the validator and index builder, and load `skills.json`.~~ Done. Still open: one zip per skill (FR-10), and real verification details for the two verified skills.
2. Create the free accounts and connect them (`server/README.md`, about 30 minutes).
3. Test every flow end to end with two GitHub accounts: one maintainer and one author.
4. Decide the license (question 8) before accepting outside submissions, and add an "I agree" check to the submit form.

**Placeholders**

- The site name "Research Skill Repository" is a working title.
- All five SKILL.md files are short outlines marked as placeholders. They are not the pipeline's output.
- Verification details (date, generator model, models tested, conditions) are `[to fill in]` for the two verified skills, and they have no `tests/`. `VERIFICATION_PENDING` in `scripts/build-index.mjs` turns these into warnings; remove each ID once its details are real. Until then the API refuses site edits to these two skills, because it validates `verified` strictly.
- The five initial skills have empty `owners`, so only maintainers can edit them through the site until owners are added to their `meta.json` files.
- The pipeline link in the author guidelines is a placeholder until `PIPELINE_URL` is set.
- The RubRIX entry links to its dataset repository because no paper URL was available.

## 11. Open questions

These decisions belong to the project owners. Until a question is decided, the developer follows the default in the right-hand column. Questions 12 to 14 were decided in revision 3.

| # | Question | Decision or default |
| --- | --- | --- |
| 1 | What is the site's final name and URL? | Default: "Research Skill Repository" at the GitHub Pages address. A custom domain is not needed |
| 2 | Which GitHub organization hosts the repository? The organization does not exist yet. | Default: develop in `aladdin-abu-lee/skill` and transfer later. Register a new GitHub App under the organization when it exists, and update the API's settings |
| 3 | How does a maintainer confirm that a submitter is a listed author? | Default: the evidence in the claim (ORCID iD, institutional email domain, or profile page), checked by hand against the paper's author list |
| 4 | Who are the maintainers? | Default: the project owners, listed in `MAINTAINERS` |
| 5 | Is the fixed domain list of eight correct, and who may extend it? | Default: use the eight in section 5; maintainers extend by pull request |
| 6 | Are verbatim paper keywords the right rule, given that some papers print none? | Default: verbatim when available; submitter-written and labelled otherwise |
| 7 | Does the verified badge survive later edits to SKILL.md? | Default: removed when someone not confirmed as an author changes SKILL.md. The API applies this automatically |
| 8 | What license applies to submitted skills? | Not set. Must be decided before accepting outside submissions |
| 9 | Should unverified, pipeline-generated skills be listed for papers whose authors were not asked? | Default: listed with the "Not verified" warning. Such skills have empty `owners` until an author claims them |
| 10 | Is the 500-skill performance target (NFR-4) reasonable? | Default: yes, as a planning number |
| 11 | Should the paper-import assistant be part of this release? | Default: no. Out of scope for version 1 |
| 12 | Should people be able to sign up without GitHub (email link or Google)? | **Decided: no.** GitHub only. Email sign in would need a paid or rate-limited email service and more code. People without GitHub can still save skills on their device. Revisit if users ask |
| 13 | Should published skills move from the repository into MongoDB, removing pull requests? | **Decided: no.** The repository stores skill files, history, and downloads for free, keeps review public, and keeps browsing working if the API is down. MongoDB holds only small personal records |
| 14 | Which API host and domain? | **Decided: Vercel Hobby and Atlas M0, with no custom domain.** Sessions use a token in a header instead of a cookie (section 7). Total cost is $0. If the lab later provides a domain, move the site and API under it and switch to cookies |
| 15 | Who owns the Atlas, Vercel, and GitHub App accounts, and who receives their alerts? | Default: the project owners. Move to a shared lab account when the organization exists |
| 16 | How long are deleted or inactive accounts kept? | Default: deleted at once on request. No automatic removal of inactive accounts |
| 17 | Can a paper author take over a pipeline-generated skill for their paper? | Default: yes. Requesting verification adds them to `owners`, and the change takes effect when the maintainer merges |

**Glossary**

- **Skill**: a folder of instructions and reference material that a language model loads and follows.
- **Pipeline**: the project's tool that generates a skill from a paper.
- **Author-verified**: tested by an author of the linked paper, with models and conditions recorded.
- **Activation**: when a skill is in effect (always on, triggered, or as a safety check).
- **Maintainer**: a person with merge rights on the repository whose GitHub login is in `MAINTAINERS`.
- **Owner**: a person listed in a skill's `owners` who may manage it through the site.
- **Library**: a person's private list of saved skills.
- **Authorship claim**: a request, with evidence, to be recognized as an author of a paper. A maintainer approves or rejects it.
- **GitHub App**: the project's registered GitHub integration. It signs people in and opens pull requests for the site.
- **Session token**: a random value that proves a person is signed in. The browser keeps it; the server keeps only its hash.
