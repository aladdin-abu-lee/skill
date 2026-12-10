// Single entry point for the API. vercel.json rewrites every path here as ?__path=/<path>.
import { ObjectId } from 'mongodb';
import { HttpError, readBody, parseJson, send, cors } from '../lib/http.js';
import { db, logEvent, rateLimit } from '../lib/db.js';
import {
  githubStart, githubCallback, exchange, requireUser, requireMaintainer, logout, publicUser, isMaintainer,
} from '../lib/auth.js';
import {
  readSkill, repoHasTests, commitAndOpenPr, verifyWebhook, skillsPath, fetchPublicSkill, checkApp,
  pullRequestInfo, commentOnPullRequest, closePullRequest,
} from '../lib/github.js';
import { validateSubmission, hasTests, SKILL_ID } from '../lib/validate.js';

const MAX_LIBRARY = 500;
const MAX_OPEN_SUBMISSIONS = 50;
const KINDS = ['new', 'edit', 'verify'];
const EDITABLE = ['draft', 'changes_requested', 'submitted'];

const oid = (s) => {
  try {
    return new ObjectId(String(s));
  } catch {
    throw new HttpError(404, 'Not found.');
  }
};
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// ---------------------------------------------------------------- account

async function getMe(req) {
  return { user: publicUser(await requireUser(req)) };
}

async function patchMe(req, body) {
  const u = await requireUser(req);
  const name = str(body.display_name, 100).trim();
  if (!name) throw new HttpError(422, 'Display name is required.');
  await (await db()).collection('users').updateOne({ _id: u._id }, { $set: { display_name: name } });
  return { user: publicUser({ ...u, display_name: name }) };
}

async function exportMe(req) {
  const u = await requireUser(req);
  const d = await db();
  const [library, submissions, claims] = await Promise.all([
    d.collection('library').find({ user_id: u._id }).toArray(),
    d.collection('submissions').find({ user_id: u._id }).toArray(),
    d.collection('claims').find({ user_id: u._id }).toArray(),
  ]);
  return { exported_at: new Date(), user: publicUser(u), library, submissions, claims };
}

async function deleteMe(req) {
  const u = await requireUser(req);
  const d = await db();
  await Promise.all([
    d.collection('sessions').deleteMany({ user_id: u._id }),
    d.collection('library').deleteMany({ user_id: u._id }),
    d.collection('submissions').deleteMany({ user_id: u._id }),
    d.collection('claims').deleteMany({ user_id: u._id }),
  ]);
  await d.collection('users').deleteOne({ _id: u._id });
  await logEvent(u._id, 'account.delete', u.github_login);
  return { deleted: true };
}

// ---------------------------------------------------------------- library

function libItem(x) {
  return {
    skill_id: x.skill_id,
    saved_at: x.saved_at,
    saved_version: x.saved_version ?? null,
    saved_verified: x.saved_verified ?? null,
    note: x.note || '',
  };
}

function checkSkillId(id) {
  if (!SKILL_ID.test(id) || id.length > 64) throw new HttpError(422, 'Invalid skill ID.');
}

async function getLibrary(req) {
  const u = await requireUser(req);
  const items = await (await db()).collection('library').find({ user_id: u._id }).sort({ saved_at: -1 }).toArray();
  return { items: items.map(libItem) };
}

async function putLibrary(req, skillId, body) {
  const u = await requireUser(req);
  checkSkillId(skillId);
  const d = await db();
  const exists = await d.collection('library').findOne({ user_id: u._id, skill_id: skillId });
  if (!exists && (await d.collection('library').countDocuments({ user_id: u._id })) >= MAX_LIBRARY)
    throw new HttpError(422, `Your library is full (${MAX_LIBRARY} skills).`);
  const set = {};
  if ('note' in body) set.note = str(body.note, 1000);
  const onInsert = {
    saved_at: new Date(),
    saved_version: Number.isInteger(body.saved_version) ? body.saved_version : null,
    saved_verified: typeof body.saved_verified === 'boolean' ? body.saved_verified : null,
  };
  const item = await d.collection('library').findOneAndUpdate(
    { user_id: u._id, skill_id: skillId },
    { $set: set, $setOnInsert: onInsert },
    { upsert: true, returnDocument: 'after' },
  );
  return { item: libItem(item) };
}

async function deleteLibrary(req, skillId) {
  const u = await requireUser(req);
  await (await db()).collection('library').deleteOne({ user_id: u._id, skill_id: skillId });
  return { deleted: true };
}

// Merge items saved in the browser while signed out. Existing account entries win.
async function mergeLibrary(req, body) {
  const u = await requireUser(req);
  const d = await db();
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, MAX_LIBRARY);
  const ops = items
    .filter((x) => x && typeof x.skill_id === 'string' && SKILL_ID.test(x.skill_id))
    .map((x) => ({
      updateOne: {
        filter: { user_id: u._id, skill_id: x.skill_id },
        update: {
          $setOnInsert: {
            saved_at: x.saved_at && !isNaN(Date.parse(x.saved_at)) ? new Date(x.saved_at) : new Date(),
            saved_version: Number.isInteger(x.saved_version) ? x.saved_version : null,
            saved_verified: typeof x.saved_verified === 'boolean' ? x.saved_verified : null,
            note: str(x.note, 1000),
          },
        },
        upsert: true,
      },
    }));
  if (ops.length) await d.collection('library').bulkWrite(ops, { ordered: false });
  return getLibrary(req);
}

// ---------------------------------------------------------------- submissions

function cleanSubmission(body) {
  const out = {};
  if ('kind' in body) {
    if (!KINDS.includes(body.kind)) throw new HttpError(422, 'Unknown submission kind.');
    out.kind = body.kind;
  }
  if ('skill_id' in body) out.skill_id = str(body.skill_id, 64).trim();
  if ('meta' in body) {
    if (!body.meta || typeof body.meta !== 'object' || Array.isArray(body.meta)) throw new HttpError(422, 'meta must be an object.');
    out.meta = body.meta;
  }
  if ('skill_md' in body) out.skill_md = str(body.skill_md, 200_000);
  if ('files' in body) {
    out.files = (Array.isArray(body.files) ? body.files : [])
      .slice(0, 40)
      .map((f) => ({ path: str(f && f.path, 200), content: str(f && f.content, 300_000) }));
  }
  if ('evidence' in body) out.evidence = str(body.evidence, 2000);
  return out;
}

function subSummary(s) {
  return {
    id: String(s._id),
    kind: s.kind,
    skill_id: s.skill_id,
    name: (s.meta && s.meta.name) || '',
    state: s.state,
    pr_number: s.pr_number || null,
    pr_url: s.pr_url || null,
    review_note: s.review_note || '',
    updated_at: s.updated_at,
    created_at: s.created_at,
  };
}

function subFull(s) {
  return {
    ...subSummary(s),
    meta: s.meta || {},
    skill_md: s.skill_md || '',
    files: s.files || [],
    evidence: s.evidence || '',
    validation_errors: s.validation_errors || [],
    source: s.source || null,
    import_notes: s.import_notes || [],
  };
}

async function ownSubmission(u, id) {
  const s = await (await db()).collection('submissions').findOne({ _id: oid(id) });
  if (!s || !s.user_id.equals(u._id)) throw new HttpError(404, 'Not found.');
  return s;
}

async function mySkills(req) {
  const u = await requireUser(req);
  const d = await db();
  const [subs, claims] = await Promise.all([
    d.collection('submissions').find({ user_id: u._id }).sort({ updated_at: -1 }).limit(200).toArray(),
    d.collection('claims').find({ user_id: u._id }).sort({ created_at: -1 }).limit(200).toArray(),
  ]);
  return {
    submissions: subs.map(subSummary),
    claims: claims.map((c) => ({ id: String(c._id), skill_id: c.skill_id, paper_url: c.paper_url, state: c.state, reason: c.reason || '' })),
  };
}

async function createSubmission(req, body) {
  const u = await requireUser(req);
  const d = await db();
  const open = await d.collection('submissions').countDocuments({ user_id: u._id, state: { $in: EDITABLE } });
  if (open >= MAX_OPEN_SUBMISSIONS) throw new HttpError(422, `You have ${open} open drafts or submissions. Finish or delete some first.`);
  const c = cleanSubmission(body);
  if (!c.kind) c.kind = 'new';
  const now = new Date();
  const doc = { user_id: u._id, state: 'draft', meta: {}, skill_md: '', files: [], evidence: '', ...c, created_at: now, updated_at: now };
  const r = await d.collection('submissions').insertOne(doc);
  return { submission: subFull({ ...doc, _id: r.insertedId }) };
}

// Creates a new-skill draft from a public GitHub repository. The author reviews it before submitting.
async function importSubmission(req, body) {
  const u = await requireUser(req);
  await rateLimit(`import:${u._id}`, 10, 3600);
  const d = await db();
  const open = await d.collection('submissions').countDocuments({ user_id: u._id, state: { $in: EDITABLE } });
  if (open >= MAX_OPEN_SUBMISSIONS) throw new HttpError(422, `You have ${open} open drafts or submissions. Finish or delete some first.`);
  const got = await fetchPublicSkill(str(body.url, 500));
  const notes = got.notes.slice();
  if (got.source.repo.split('/')[0].toLowerCase() !== String(u.github_login).toLowerCase())
    notes.push(`This repository belongs to ${got.source.repo.split('/')[0]}, not you. Submit it only if you have the right to share it.`);
  const now = new Date();
  const doc = {
    user_id: u._id, kind: 'new', state: 'draft', skill_id: got.skill_id,
    meta: { status: 'Published', keywords_source: 'paper', activation: 'Triggered', domains: [], authors: [], keywords: [], ...got.meta, verified: null },
    skill_md: got.skill_md.slice(0, 200_000), files: got.files, evidence: '',
    source: got.source, import_notes: notes, created_at: now, updated_at: now,
  };
  const r = await d.collection('submissions').insertOne(doc);
  await logEvent(u._id, 'submission.import', `${got.source.repo}@${got.source.sha}`);
  return { submission: subFull({ ...doc, _id: r.insertedId }) };
}

async function getSubmission(req, id) {
  const u = await requireUser(req);
  return { submission: subFull(await ownSubmission(u, id)) };
}

async function patchSubmission(req, id, body) {
  const u = await requireUser(req);
  const s = await ownSubmission(u, id);
  if (!EDITABLE.includes(s.state)) throw new HttpError(409, 'This submission is closed. Start a new one.');
  const c = cleanSubmission(body);
  delete c.kind; // kind is fixed at creation
  if (s.pr_number) delete c.skill_id; // the branch and pull request are tied to the ID
  const upd = { ...c, updated_at: new Date() };
  await (await db()).collection('submissions').updateOne({ _id: s._id }, { $set: upd });
  return { submission: subFull({ ...s, ...upd }) };
}

async function deleteSubmission(req, id) {
  const u = await requireUser(req);
  const s = await ownSubmission(u, id);
  if (s.state === 'submitted' || s.state === 'changes_requested')
    throw new HttpError(409, 'This submission has an open pull request. Withdraw it first.');
  await (await db()).collection('submissions').deleteOne({ _id: s._id });
  return { deleted: true };
}

// The author drops a submission under review: the pull request is closed with a note, and any
// pending authorship claim for it is withdrawn. Published skills are not affected.
async function withdrawSubmission(req, id) {
  const u = await requireUser(req);
  await rateLimit(`withdraw:${u._id}`, 20, 3600);
  const s = await ownSubmission(u, id);
  if (s.state !== 'submitted' && s.state !== 'changes_requested') throw new HttpError(409, 'Only a submission under review can be withdrawn.');
  const d = await db();
  if (s.pr_number) {
    await commentOnPullRequest(s.pr_number, `**Withdrawn by the submitter** (@${u.github_login}).`);
    await closePullRequest(s.pr_number);
  }
  await d.collection('submissions').updateOne({ _id: s._id }, { $set: { state: 'withdrawn', updated_at: new Date() } });
  await d.collection('claims').updateMany(
    { user_id: u._id, skill_id: s.skill_id, state: 'pending' },
    { $set: { state: 'withdrawn', reviewed_at: new Date() } },
  );
  await logEvent(u._id, 'submission.withdraw', `${s.skill_id}#${s.pr_number || ''}`);
  return { submission: subFull({ ...s, state: 'withdrawn' }) };
}

// Field order for meta.json files written to the repository.
function orderedMeta(m) {
  const keys = ['name', 'short', 'description', 'paper', 'authors', 'venue', 'url', 'status', 'keywords',
    'keywords_source', 'domains', 'activation', 'owners', 'version', 'verified'];
  const out = {};
  for (const k of keys) out[k] = m[k] === undefined ? null : m[k];
  if (out.verified) {
    const v = out.verified;
    out.verified = { by: v.by, date: v.date, generator: v.generator, models: v.models, conditions: v.conditions };
  }
  return out;
}

async function submitSubmission(req, id) {
  const u = await requireUser(req);
  await rateLimit(`submit:${u._id}`, 10, 3600);
  const d = await db();
  const s = await ownSubmission(u, id);
  if (!EDITABLE.includes(s.state)) throw new HttpError(409, 'This submission is closed. Start a new one.');

  const me = { github_id: u.github_id, github: u.github_login };
  const maint = isMaintainer(u);
  const meta = { ...(s.meta || {}) };
  const notes = [];
  const existing = SKILL_ID.test(s.skill_id || '') ? await readSkill(s.skill_id) : null;

  if (s.kind === 'new') {
    if (existing && !s.pr_number) throw new HttpError(422, 'Validation failed.', { errors: [{ field: 'skill_id', message: 'A skill with this ID already exists. IDs are never reused.' }] });
    meta.owners = [me];
    meta.version = 1;
    meta.verified = meta.verified || null;
  } else {
    if (!existing) throw new HttpError(404, `Skill "${s.skill_id}" is not in the repository.`);
    const owners = Array.isArray(existing.meta.owners) ? existing.meta.owners : [];
    const isOwner = owners.some((o) => o && o.github_id === u.github_id);
    if (s.kind === 'edit' && !isOwner && !maint) throw new HttpError(403, 'Only owners of this skill can edit it through the site. Open a pull request on GitHub instead.');
    meta.owners = isOwner ? owners : [...owners, me];
    if (!isOwner) notes.push(`Submitter asks to be added to \`owners\`.`);
    const changed = (s.skill_md || '') !== existing.skill_md;
    meta.version = (Number.isInteger(existing.meta.version) ? existing.meta.version : 1) + (changed ? 1 : 0);
    if (s.kind === 'edit') {
      meta.verified = existing.meta.verified || null;
      const confirmed = (u.confirmed_papers || []).includes(existing.meta.url);
      if (changed && meta.verified && !confirmed) {
        meta.verified = null;
        notes.push('SKILL.md changed by someone not confirmed as an author, so the verified badge is removed (open question 7 default).');
      }
    } else if (!meta.verified) {
      throw new HttpError(422, 'Validation failed.', { errors: [{ field: 'verified', message: 'Fill in the verification details.' }] });
    }
  }

  const errors = validateSubmission({ skill_id: s.skill_id, meta, skill_md: s.skill_md, files: s.files });
  if (meta.verified && !hasTests(s.files) && !(existing && (await repoHasTests(s.skill_id))))
    errors.push({ field: 'files', message: 'A verified skill needs at least one file in tests/.' });

  const confirmed = (u.confirmed_papers || []).includes(meta.url);
  let claim = null;
  if (meta.verified && !confirmed && !maint) {
    if (!s.evidence || !s.evidence.trim())
      errors.push({ field: 'evidence', message: 'Tell the maintainers how to confirm you are an author (ORCID iD, institutional email, or profile page).' });
  }
  if (errors.length) {
    await d.collection('submissions').updateOne({ _id: s._id }, { $set: { validation_errors: errors, updated_at: new Date() } });
    throw new HttpError(422, 'Validation failed.', { errors });
  }

  if (meta.verified && !confirmed && !maint) {
    claim = await d.collection('claims').findOneAndUpdate(
      { user_id: u._id, skill_id: s.skill_id, state: 'pending' },
      {
        $set: { paper_url: meta.url, paper: meta.paper, authors: meta.authors, evidence: s.evidence, github_login: u.github_login, display_name: u.display_name },
        $setOnInsert: { created_at: new Date() },
      },
      { upsert: true, returnDocument: 'after' },
    );
  }

  const base = `${skillsPath()}/${s.skill_id}`;
  const files = [
    { path: `${base}/meta.json`, content: JSON.stringify(orderedMeta(meta), null, 2) + '\n' },
    { path: `${base}/SKILL.md`, content: s.skill_md.endsWith('\n') ? s.skill_md : s.skill_md + '\n' },
    ...(s.files || []).map((f) => ({ path: `${base}/${f.path}`, content: f.content })),
  ];
  const kindText = { new: 'Add skill', edit: 'Update skill', verify: 'Verify skill' }[s.kind];
  const title = `${kindText}: ${meta.name} (${s.skill_id})`;
  const authorship = maint
    ? 'Submitter is a maintainer.'
    : confirmed
      ? 'Submitter is already confirmed as an author of this paper.'
      : claim
        ? `Authorship claim pending in the maintainer queue. Evidence:\n\n> ${s.evidence.replace(/\n/g, '\n> ')}`
        : 'No verification requested, so no authorship check is needed.';
  const body = [
    `Submitted through the site by @${u.github_login} (GitHub user ID ${u.github_id}).`,
    '',
    `| | |`,
    `| --- | --- |`,
    `| Kind | ${kindText} |`,
    `| Skill ID | \`${s.skill_id}\` |`,
    `| Paper | ${meta.paper} |`,
    `| Link | ${meta.url} |`,
    `| Verification | ${meta.verified ? 'Requested' : 'Not verified'} |`,
    ...(s.source ? [`| Imported from | [${s.source.repo}@${s.source.sha.slice(0, 7)}](${s.source.url}) (later edits on the site may differ) |`] : []),
    '',
    '**Authorship**',
    '',
    authorship,
    ...(notes.length ? ['', '**Notes**', '', ...notes.map((n) => `- ${n}`)] : []),
    '',
    '**Maintainer checklist**',
    '',
    '- [ ] Skill is linked to the paper and stays within its scope',
    '- [ ] Keywords match the paper, or are marked as submitter-written',
    '- [ ] If verification is requested: authorship confirmed in the maintainer queue and `tests/` present',
    '',
    `<!-- submission:${s._id} -->`,
  ].join('\n');

  const pr = await commitAndOpenPr({
    branch: `site/${s.skill_id}/${s._id}`,
    files,
    message: `${title}\n\nCo-authored-by: ${u.github_login} <${u.github_id}+${u.github_login}@users.noreply.github.com>`,
    title,
    body,
    prNumber: s.pr_number,
  });

  const upd = { state: 'submitted', pr_number: pr.number, pr_url: pr.url, validation_errors: [], meta, updated_at: new Date(), submitted_at: new Date() };
  await d.collection('submissions').updateOne({ _id: s._id }, { $set: upd });
  await logEvent(u._id, 'submission.submit', `${s.skill_id}#${pr.number}`);
  return { submission: subFull({ ...s, ...upd }) };
}

// ---------------------------------------------------------------- maintainer queue

async function listClaims(req) {
  await requireMaintainer(req);
  const cs = await (await db()).collection('claims').find({ state: 'pending' }).sort({ created_at: 1 }).limit(200).toArray();
  return {
    claims: cs.map((c) => ({
      id: String(c._id), skill_id: c.skill_id, paper: c.paper, paper_url: c.paper_url, authors: c.authors || [],
      evidence: c.evidence, github_login: c.github_login, display_name: c.display_name, created_at: c.created_at,
    })),
  };
}

async function decideClaim(req, id, body) {
  const m = await requireMaintainer(req);
  if (!['approve', 'reject'].includes(body.decision)) throw new HttpError(422, 'decision must be approve or reject.');
  const d = await db();
  const c = await d.collection('claims').findOne({ _id: oid(id) });
  if (!c) throw new HttpError(404, 'Not found.');
  const state = body.decision === 'approve' ? 'approved' : 'rejected';
  await d.collection('claims').updateOne(
    { _id: c._id },
    { $set: { state, reviewed_by: m.github_login, reviewed_at: new Date(), reason: str(body.reason, 1000) } },
  );
  if (state === 'approved') await d.collection('users').updateOne({ _id: c.user_id }, { $addToSet: { confirmed_papers: c.paper_url } });
  await logEvent(m._id, `claim.${state}`, `${c.skill_id}:${c.github_login}`);
  return { id, state };
}

// Everything waiting for review, newest activity last, with live pull request status and any pending claim.
async function listReviewSubmissions(req) {
  await requireMaintainer(req);
  const d = await db();
  const subs = d.collection('submissions');
  const queue = await subs.find({ state: { $in: ['submitted', 'changes_requested'] } }).sort({ submitted_at: 1 }).limit(50).toArray();
  const recent = await subs.find({ state: { $in: ['merged', 'closed', 'rejected', 'withdrawn'] } }).sort({ updated_at: -1 }).limit(10).toArray();
  const counts = Object.fromEntries((await subs.aggregate([
    { $match: { state: { $ne: 'draft' } } },
    { $group: { _id: '$state', n: { $sum: 1 } } },
  ]).toArray()).map((x) => [x._id, x.n]));

  const all = queue.concat(recent);
  const users = await d.collection('users').find({ _id: { $in: all.map((s) => s.user_id) } })
    .project({ github_login: 1, display_name: 1 }).toArray();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const claims = await d.collection('claims').find({ state: 'pending', user_id: { $in: queue.map((s) => s.user_id) } }).toArray();
  const prs = await Promise.all(queue.map((s) => (s.pr_number ? pullRequestInfo(s.pr_number).catch(() => null) : null)));

  const row = (s, i) => {
    const u = byId.get(String(s.user_id)) || {};
    const m = s.meta || {};
    const c = i == null ? null : claims.find((x) => x.user_id.equals(s.user_id) && x.skill_id === s.skill_id);
    return {
      id: String(s._id), kind: s.kind, state: s.state, skill_id: s.skill_id,
      name: m.name || s.skill_id, paper: m.paper || '', paper_url: m.url || '', authors: m.authors || [], venue: m.venue || '',
      github_login: u.github_login || '', display_name: u.display_name || '',
      pr_number: s.pr_number || null, pr_url: s.pr_url || '', review_note: s.review_note || '',
      submitted_at: s.submitted_at || null, updated_at: s.updated_at || null,
      pr: i == null ? null : prs[i],
      claim: c ? { id: String(c._id), evidence: c.evidence || '' } : null,
    };
  };
  return { counts, queue: queue.map((s, i) => row(s, i)), recent: recent.map((s) => row(s, null)) };
}

// Request changes or reject. Approving is merging the pull request on GitHub, which the API never does.
async function decideSubmission(req, id, body) {
  const m = await requireMaintainer(req);
  const decision = body.decision;
  if (!['request_changes', 'reject'].includes(decision)) throw new HttpError(422, 'decision must be request_changes or reject.');
  const note = str(body.note, 2000).trim();
  if (!note) throw new HttpError(422, 'Write a note for the author.');
  const d = await db();
  const s = await d.collection('submissions').findOne({ _id: oid(id) });
  if (!s) throw new HttpError(404, 'Not found.');
  if (!['submitted', 'changes_requested'].includes(s.state)) throw new HttpError(409, 'This submission is not waiting for review.');

  if (s.pr_number) {
    const head = decision === 'reject' ? 'Rejected by a maintainer' : 'Changes requested by a maintainer';
    await commentOnPullRequest(s.pr_number, `**${head}** (@${m.github_login})\n\n${note}`);
    if (decision === 'reject') await closePullRequest(s.pr_number);
  }
  const state = decision === 'reject' ? 'rejected' : 'changes_requested';
  await d.collection('submissions').updateOne({ _id: s._id }, { $set: { state, review_note: note, reviewed_by: m.github_login, updated_at: new Date() } });
  if (decision === 'reject') {
    await d.collection('claims').updateMany(
      { user_id: s.user_id, skill_id: s.skill_id, state: 'pending' },
      { $set: { state: 'rejected', reviewed_by: m.github_login, reviewed_at: new Date(), reason: note } },
    );
  }
  await logEvent(m._id, `submission.${decision}`, `${s.skill_id}#${s.pr_number || ''}`);
  return { id, state };
}

// ---------------------------------------------------------------- GitHub webhook

async function webhook(req, raw) {
  if (!verifyWebhook(raw, req.headers['x-hub-signature-256'])) throw new HttpError(401, 'Bad signature.');
  const event = req.headers['x-github-event'];
  const p = parseJson(raw);
  const pr = p.pull_request;
  if (!pr) return { ignored: true };
  let set = null;
  if (event === 'pull_request' && p.action === 'closed') set = { state: pr.merged ? 'merged' : 'closed' };
  else if (event === 'pull_request' && p.action === 'reopened') set = { state: 'submitted' };
  else if (event === 'pull_request_review' && p.action === 'submitted' && p.review.state === 'changes_requested')
    set = { state: 'changes_requested', review_note: str(p.review.body, 2000) };
  if (!set) return { ignored: true };
  const d = await db();
  await d.collection('submissions').updateMany(
    { pr_number: pr.number, state: { $nin: set.state === 'closed' ? ['merged', 'rejected', 'withdrawn'] : ['merged'] } },
    { $set: { ...set, updated_at: new Date() } },
  );
  return { ok: true };
}

// ---------------------------------------------------------------- router

const routes = [
  ['GET', /^\/auth\/github\/start$/, (c) => githubStart(c.req, c.res, c.query), { raw: true }],
  ['GET', /^\/auth\/github\/callback$/, (c) => githubCallback(c.req, c.res, c.query), { raw: true }],
  ['POST', /^\/auth\/exchange$/, (c) => exchange(c.req, c.res, c.body)],
  ['POST', /^\/auth\/logout$/, async (c) => (await logout(c.req), { ok: true })],
  ['GET', /^\/me$/, (c) => getMe(c.req)],
  ['PATCH', /^\/me$/, (c) => patchMe(c.req, c.body)],
  ['DELETE', /^\/me$/, (c) => deleteMe(c.req)],
  ['GET', /^\/me\/export$/, (c) => exportMe(c.req)],
  ['GET', /^\/me\/library$/, (c) => getLibrary(c.req)],
  ['POST', /^\/me\/library\/merge$/, (c) => mergeLibrary(c.req, c.body)],
  ['PUT', /^\/me\/library\/([^/]+)$/, (c, m) => putLibrary(c.req, decodeURIComponent(m[1]), c.body)],
  ['DELETE', /^\/me\/library\/([^/]+)$/, (c, m) => deleteLibrary(c.req, decodeURIComponent(m[1]))],
  ['GET', /^\/me\/skills$/, (c) => mySkills(c.req)],
  ['POST', /^\/submissions$/, (c) => createSubmission(c.req, c.body)],
  ['POST', /^\/submissions\/import$/, (c) => importSubmission(c.req, c.body)],
  ['GET', /^\/submissions\/([0-9a-f]{24})$/, (c, m) => getSubmission(c.req, m[1])],
  ['PATCH', /^\/submissions\/([0-9a-f]{24})$/, (c, m) => patchSubmission(c.req, m[1], c.body)],
  ['DELETE', /^\/submissions\/([0-9a-f]{24})$/, (c, m) => deleteSubmission(c.req, m[1])],
  ['POST', /^\/submissions\/([0-9a-f]{24})\/submit$/, (c, m) => submitSubmission(c.req, m[1])],
  ['POST', /^\/submissions\/([0-9a-f]{24})\/withdraw$/, (c, m) => withdrawSubmission(c.req, m[1])],
  ['GET', /^\/review\/claims$/, (c) => listClaims(c.req)],
  ['POST', /^\/review\/claims\/([0-9a-f]{24})$/, (c, m) => decideClaim(c.req, m[1], c.body)],
  ['GET', /^\/review\/submissions$/, (c) => listReviewSubmissions(c.req)],
  ['POST', /^\/review\/submissions\/([0-9a-f]{24})$/, (c, m) => decideSubmission(c.req, m[1], c.body)],
  ['POST', /^\/webhooks\/github$/, (c) => webhook(c.req, c.rawBody), { webhook: true }],
  ['GET', /^\/health$/, async () => ({ ok: true })],
  ['GET', /^\/health\/github$/, () => checkApp()],
];

export default async function handler(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') return send(res, 204);
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = (url.searchParams.get('__path') || url.pathname).replace(/\/+$/, '') || '/';
    url.searchParams.delete('__path');

    for (const [method, re, fn, opts = {}] of routes) {
      const m = path.match(re);
      if (!m || method !== req.method) continue;
      const ctx = { req, res, query: url.searchParams };
      if (method !== 'GET') {
        const raw = await readBody(req);
        ctx.rawBody = raw;
        if (!opts.webhook) {
          // State-changing requests must come from the site and carry JSON.
          const origin = req.headers.origin;
          if (origin && origin !== new URL(process.env.SITE_URL).origin) throw new HttpError(403, 'Wrong origin.');
          if (raw.length && !String(req.headers['content-type'] || '').startsWith('application/json'))
            throw new HttpError(415, 'Send JSON.');
          ctx.body = parseJson(raw);
        }
      }
      const out = await fn(ctx, m);
      if (opts.raw) return; // handler already responded (redirects)
      return send(res, 200, out);
    }
    throw new HttpError(404, 'Not found.');
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message, ...(e.extra || {}) });
    console.error(e);
    return send(res, 500, { error: 'Something went wrong on the server.' });
  }
}
