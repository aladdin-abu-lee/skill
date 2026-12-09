# Research Skill Repository: System Specification

Dec 9, 2026 · @Jasmine

## 1. Overview

The Research Skill Repository is a public website where researchers share agent skills converted from their papers, and where other people find and download those skills. It is hosted as a static site on GitHub Pages, with a public GitHub repository as its only backend.

A skill is a small folder of instructions and reference material that a language model can load and follow. Each skill in the repository carries out a method described in one research paper.

**Why it exists.** Converting a paper into a skill takes effort, and checking that the skill matches the paper takes expertise only the authors have. The repository lets authors do that work once and share the result, so others can build on it without repeating the effort. It accompanies a research paper on converting research artifacts into skills and will be released with that paper.

**What makes it different from a generic skill list.**

- Every skill is linked to a paper. Skills without a paper are not accepted.
- Skills carry a verification state. "Verified by authors" means an author of the paper tested the skill and recorded the models and conditions used.
- Unverified skills are still listed and usable, with a clear warning.

**Two user groups.**

| Group | Goal | Account needed |
| --- | --- | --- |
| Skill users | Find a skill, judge whether to trust it, download it | None |
| Paper authors | Submit a skill for their paper and get it marked as verified | GitHub |

A third role, the maintainer, reviews pull requests and grants the verified badge.

## 2. Scope

Version 1 is a static, read-mostly site: browsing happens on the site, and every write (submit, update, verify, report) happens on GitHub.

| In scope for version 1 | Out of scope for version 1 |
| --- | --- |
| List all skills with name, paper, status, verification badge, domain, activation | Accounts, passwords, or sessions on the site itself |
| Keyword search and four filters, running in the browser | Server-side or semantic (AI) search |
| Skill detail view with paper link, keywords, verification conditions, SKILL.md preview | Importing a paper and suggesting skills automatically |
| Download of a skill folder | Running or testing skills on the site |
| Guidelines for the two user groups | Combining several skills or detecting conflicts between them |
| Explanation of labels and search | Ratings, comments, or usage statistics |
| Submission and verification through GitHub pull requests | Skills that are not linked to a paper |

The paper-import assistant and multi-skill composition are planned as follow-on work and should not shape version 1 decisions beyond keeping the data format open to extension.

## 3. Users and main flows

There are three flows. Each one is a straight sequence, and only the third involves a decision by someone other than the user.

**Flow A: a skill user finds and downloads a skill**

1. Opens the site and lands on the Skills tab.
2. Types a search term or sets filters.
3. Opens a skill row to see its description, paper, keywords, and verification details.
4. Reads the verification badge and conditions.
5. Downloads the skill folder.
6. Tests the skill on their own model before using it.

**Flow B: a paper author submits a skill**

1. Reads the author column on the Guidelines tab.
2. Signs in to GitHub.
3. Creates a skill folder containing `SKILL.md`, `meta.json`, and optionally `references/` and `tests/`.
4. Opens a pull request against the repository.
5. Automated checks validate the folder (see FR-18).
6. A maintainer reviews and merges.
7. The site rebuilds and the skill appears, marked "Not verified" unless Flow C has also completed.

**Flow C: an author gets the verified badge**

1. The author records the models, conditions, and tests in the `verified` block of `meta.json`.
2. The author opens or updates a pull request.
3. A maintainer confirms that the pull request author is a listed author of the paper.
4. If confirmed, the maintainer merges and the skill shows "Verified by authors".
5. If not confirmed, the skill stays "Not verified" and the maintainer explains what is missing in the pull request.

## 4. Functional requirements

"Must" items are required for release. "Should" items are expected but can follow shortly after.

| ID | Area | Requirement | Priority |
| --- | --- | --- | --- |
| FR-1 | Navigation | Three sections reachable by URL hash: Skills (`#skills`), Guidelines (`#guidelines`), Keywords and search (`#how`). Skills is the default. | Must |
| FR-2 | Skill list | Show every skill as a compact row: name, short paper name, first author, venue, verification badge, paper status, domains, activation. | Must |
| FR-3 | Skill list | Sort author-verified skills first, then alphabetically by name. | Must |
| FR-4 | Skill list | Show a count of results and of author-verified results. | Must |
| FR-5 | Search | One text box. Matching follows the rules in section 6. | Must |
| FR-6 | Filters | Four filters: verification, paper status, domain, activation. All apply together with search. | Must |
| FR-7 | Skill detail | Expanding a row shows: description, full paper citation with link, keywords with their source, verification details, paper status, activation, SKILL.md preview. | Must |
| FR-8 | Skill detail | Each skill has its own shareable URL (for example `#skill/<id>`). | Should |
| FR-9 | Download | Download SKILL.md from the detail view. | Must |
| FR-10 | Download | Download the whole skill folder as a zip. | Should |
| FR-11 | Verification | Show "Verified by authors" or "Not verified" on every row and detail view. | Must |
| FR-12 | Verification | For verified skills show: who verified, date, generator model, models tested, conditions, link to tests. | Must |
| FR-13 | Verification | Show a warning on verified skills that use outside the listed conditions is untested, and on unverified skills that no author has checked them. | Must |
| FR-14 | Guidelines | A Guidelines section with two columns, one for skill users and one for paper authors, plus the folder layout, the `meta.json` template, and the accounts table. | Must |
| FR-15 | Explanation | A section that explains the three kinds of labels and exactly how search matches. The text must stay in step with the real behavior. | Must |
| FR-16 | Accounts | "Sign in with GitHub" and "Sign up" link to GitHub. The site holds no credentials. | Must |
| FR-17 | Data | The site reads skills from files in the repository, not from data typed into the page. Adding a skill folder is enough to list it. | Must |
| FR-18 | Submission | An automated check on each pull request validates `meta.json` against the schema in section 5, confirms SKILL.md exists, and confirms domains and activation use allowed values. | Must |
| FR-19 | Submission | A pull request template and an issue template guide authors and users. | Should |
| FR-20 | Empty state | When nothing matches, say so and suggest a shorter word or clearing a filter. | Must |

## 5. Data model

Each skill is one folder in the repository, and `meta.json` in that folder is the single source of everything the site displays about it.

**Folder layout**

```
skills/<skill-id>/
  SKILL.md        the skill itself (required)
  meta.json       paper, labels, verification (required)
  references/     longer material the skill points to (optional)
  tests/          task items and expected behavior (optional; required for verification)
```

`<skill-id>` is lowercase letters, digits, and hyphens. It is unique and never reused.

**meta.json fields**

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | Yes | Display name of the skill |
| `short` | string | Yes | Short paper or system name shown in the list row |
| `description` | string | Yes | One or two sentences on what the skill does |
| `paper` | string | Yes | Full paper title |
| `authors` | array of strings | Yes | In paper order |
| `venue` | string | Yes | Venue and year, or arXiv identifier |
| `url` | string | Yes | DOI or arXiv link where one exists |
| `status` | string | Yes | One of: Published, arXiv, Under review, Under submission |
| `keywords` | array of strings | Yes | Copied verbatim from the paper when the paper prints keywords |
| `keywords_source` | string | Yes | `paper` or `submitter` |
| `domains` | array of strings | Yes | One or more values from the fixed domain list |
| `activation` | string | Yes | One of: Always on, Triggered, Safety check |
| `verified` | object or null | Yes | `null` when not verified |
| `verified.by` | string | When verified | Name of the verifying author |
| `verified.date` | string | When verified | ISO date |
| `verified.generator` | string | When verified | Model that generated the skill, or "hand-written" |
| `verified.models` | array of strings | When verified | Models the tests were run on |
| `verified.conditions` | string | When verified | Inputs and settings tested |

**Fixed domain list (initial).** Behavior change, Caregiving, Clinical care, Diet, Mental health, Personal informatics, Physical activity, Sleep. The list lives in one file in the repository (for example `domains.json`) so that the site, the validator, and the guidelines all read the same values.

**Initial content.** Five skills, each with a placeholder SKILL.md:

| Skill ID | Paper | Status | Verified |
| --- | --- | --- | --- |
| `rupture-identification-resolution` | Lee et al., arXiv:2609.25287 | Under review | Yes |
| `rubrix-caregiver-risk-audit` | Goel et al., Findings of ACL 2026 | Published | Yes |
| `bloom-activity-coach` | Jörke et al., CHI 2026 | Published | No |
| `casebot-self-experiment-design` | Ishita et al., CHI 2026 | Published | No |
| `pre-consultation-intake` | Li et al., CHI 2024 | Published | No |

## 6. Labels and search

Search is plain text matching in the browser, and none of the labels is generated by a model.

**Three kinds of labels**

| Label | Source | Used for |
| --- | --- | --- |
| Paper keywords | Copied word for word from the paper's keywords section. If the paper prints none, the submitter writes them and `keywords_source` is `submitter`. | Search |
| Domain | Chosen by the submitter from the fixed list. Maintainers add new domains through a pull request. | Search and the Domain filter |
| Activation | Chosen by the submitter. Always on: shapes the whole conversation. Triggered: loads only when a specific situation occurs. Safety check: reviews a response before it is sent. | Search and the Activation filter |

Keywords are kept verbatim because they are the words that field already uses. The fixed domain list exists because author keywords are inconsistent across papers and do not work as a filter.

**Search rules**

1. The query is lowercased and split on whitespace into words.
2. For each skill, these fields are joined into one lowercased string: name, short name, description, paper title, authors, venue, keywords, domains, activation.
3. A skill matches when every query word appears in that string as a substring. Word order does not matter.
4. An empty query matches every skill.
5. Filters are applied together with the query. A skill must pass all of them.
6. Matching skills are sorted author-verified first, then by name.

**What search does not do.** No synonyms, no stemming, no spelling correction, no relevance ranking, and no search inside SKILL.md. "LLM" does not find "large language model". Nothing typed is sent to a server.

**Acceptance examples (against the five initial skills)**

| Query or filter | Expected result |
| --- | --- |
| Empty query, no filters | 5 skills, 2 author-verified |
| `sleep experiment` | 1 skill (CASEbot) |
| `care` | 2 skills (RubRIX, pre-consultation intake) |
| Paper status: Under review | 1 skill (Rupture) |
| Activation: Safety check | 1 skill (RubRIX) |

## 7. Verification and accounts

The verified badge is granted by a maintainer through a merged pull request, and all identity is handled by GitHub.

**Verification states**

| State | Meaning | How a skill gets it |
| --- | --- | --- |
| Not verified | Generated by the pipeline or submitted without author testing. Usable, with a warning. | Default when `verified` is `null` |
| Verified by authors | An author of the paper tested the skill and recorded models, conditions, and tests. | Maintainer merges a pull request that fills the `verified` block, after confirming authorship |

**Rules**

- The badge reflects only what is in `meta.json` on the main branch. There is no separate database.
- Verification applies to the listed models and conditions. The site states that use outside them is untested.
- Verification does not claim the skill reproduces the paper's findings. It records that the authors checked it.
- A verified skill must have at least one file in `tests/`.
- When SKILL.md changes after verification, the maintainer decides whether the badge stays. The simplest rule is that any change to SKILL.md by a non-author removes it.

**Accounts**

| Action | Account needed |
| --- | --- |
| Browse, search, read, download | None |
| Report a problem or ask a question (GitHub issue) | GitHub |
| Submit or update a skill (pull request) | GitHub |
| Get the verified badge | GitHub, plus confirmation of authorship |

The site stores no accounts, passwords, or sessions. A static page cannot keep them safely, and every action that needs identity already happens on GitHub. The "Sign in with GitHub" link should return the person to the repository after login by using GitHub's `return_to` parameter.

## 8. Architecture and deployment

The system is one public GitHub repository that holds the skills, a build step that turns them into an index, and a static site served by GitHub Pages.

| Component | What it does | Notes |
| --- | --- | --- |
| `skills/` folders | Hold each skill's files and `meta.json` | The only place content is edited |
| Validator | Checks every `meta.json` and folder on each pull request | GitHub Actions; fails the check with a readable message |
| Index builder | Reads all `meta.json` files and writes one `skills.json` | GitHub Actions on merge to main |
| Static site | Loads `skills.json`, renders the list, runs search and filters in the browser | `index.html` plus assets; no server |
| GitHub Pages | Serves the site | Should live under the lab's GitHub organization once it exists |

**On each merge to main**

1. The validator runs.
2. The index builder writes `skills.json` and, if FR-10 is included, one zip per skill.
3. GitHub Pages publishes the site.

**Technology constraints**

- No backend service and no database.
- No build framework is required. Plain HTML, CSS, and JavaScript are enough at this size. A framework is acceptable if it still deploys to GitHub Pages with no server.
- No third-party scripts or trackers.
- The repository URL, the pipeline link, and the site name are configuration values in one place.

## 9. Non-functional requirements

The site should stay simple, compact, and safe to host without maintenance.

| ID | Area | Requirement |
| --- | --- | --- |
| NFR-1 | Design | Compact layout with little white space. Skills are list rows, not large cards. One accent color. |
| NFR-2 | Responsive | Usable from 360 px width. Filters wrap, and the detail view becomes one column on narrow screens. |
| NFR-3 | Accessibility | Keyboard reachable controls, visible focus, labels on all inputs, text contrast of at least 4.5:1. Badges are distinguishable by text, not color alone. |
| NFR-4 | Performance | Search and filters respond without noticeable delay for up to 500 skills. Above that, revisit the approach. |
| NFR-5 | Security | Skill content and metadata come from pull requests and are untrusted. Render all of it as text, never as HTML. Validate URLs as `https`. |
| NFR-6 | Privacy | No analytics, cookies, or third-party requests. Queries never leave the browser. |
| NFR-7 | Maintainability | Adding a skill requires no change to site code. Allowed values for status, domain, and activation are defined once. |
| NFR-8 | Consistency | The Keywords and search section describes the real matching rules. A change to search requires a change to that text in the same pull request. |
| NFR-9 | Browser support | Current versions of Chrome, Firefox, Safari, and Edge. |
| NFR-10 | Language | English interface. |

## 10. Prototype status

A working single-file prototype (`index.html`, with a zip containing five `skills/` folders) accompanies this document and shows the intended layout, wording, and search behavior.

| Area | In the prototype | Still to build |
| --- | --- | --- |
| Three tabs with hash navigation | Done |  |
| Skill list, badges, sort order, result count | Done |  |
| Search and four filters | Done, following section 6 |  |
| Skill detail view | Done | Shareable URL per skill (FR-8) |
| Guidelines for both groups | Done | Review of wording by the project owners |
| Keywords and search explanation | Done |  |
| GitHub sign in and sign up links | Done | Set the repository URL so login returns to the repository |
| Skill data | Embedded as JSON inside `index.html` | Load from a generated `skills.json` (FR-17) |
| Download | SKILL.md only, built in the browser | Serve real files; zip per skill (FR-10) |
| Validation of pull requests | None | Validator and schema (FR-18) |
| Pull request and issue templates | None | FR-19 |

**Placeholders in the prototype**

- The site name "Research Skill Repository" is a working title.
- All five SKILL.md files are short outlines marked as placeholders. They are not the pipeline's output.
- Verification details (date, generator model, models tested, conditions) are bracketed blanks for the two verified skills.
- The prototype's `meta.json` files do not yet contain `name`, `short`, `description`, `venue`, or `verified.generator`. Those values currently live only in the embedded JSON.
- The pipeline link in the author guidelines is a placeholder.
- The RubRIX entry links to its dataset repository because no paper URL was available.

## 11. Open questions

These decisions belong to the project owners and should be settled before or during development. Until then, the developer should follow the default in the right-hand column.

| # | Question | Default until decided |
| --- | --- | --- |
| 1 | What is the site's final name and URL? | "Research Skill Repository" on the lab organization's GitHub Pages |
| 2 | Which GitHub organization hosts the repository? The organization does not exist yet. | Develop in a personal repository and transfer later |
| 3 | How does a maintainer confirm that a submitter is a listed author? | Manual check of the GitHub profile or a commit from an institutional email matching the paper |
| 4 | Who are the maintainers? | The project owners |
| 5 | Is the fixed domain list of eight correct, and who may extend it? | Use the eight in section 5; maintainers extend by pull request |
| 6 | Are verbatim paper keywords the right rule, given that some papers print none? | Verbatim when available; submitter-written and labelled otherwise |
| 7 | Does the verified badge survive later edits to SKILL.md? | Removed when a non-author changes SKILL.md |
| 8 | What license applies to submitted skills? | Not set. Must be decided before accepting outside submissions |
| 9 | Should unverified, pipeline-generated skills be listed for papers whose authors were not asked? | Listed with the "Not verified" warning, as in the prototype |
| 10 | Is the 500-skill performance target (NFR-4) reasonable? | Yes, as a planning number |
| 11 | Should the paper-import assistant be part of this release? | No. Out of scope for version 1 |

**Glossary**

- **Skill**: a folder of instructions and reference material that a language model loads and follows.
- **Pipeline**: the project's tool that generates a skill from a paper.
- **Author-verified**: tested by an author of the linked paper, with models and conditions recorded.
- **Activation**: when a skill is in effect (always on, triggered, or as a safety check).
- **Maintainer**: a person with merge rights on the repository.
