import crypto from 'node:crypto';
import { HttpError } from './http.js';
import { FILE_PATH, LIMITS, SKILL_ID, parseFrontmatter, looksBinary } from './validate.js';

const API = 'https://api.github.com';
const repo = () => process.env.GITHUB_REPO;
const baseBranch = () => process.env.GITHUB_BRANCH || 'main';
export const skillsPath = () => (process.env.SKILLS_PATH || 'skills').replace(/\/+$/, '');

// Accepts the .pem pasted as is, with "\n" escapes, or wrapped in quotes copied from .env.example.
function privateKey() {
  let k = String(process.env.GITHUB_APP_PRIVATE_KEY || '').trim();
  if (/^(["']).*\1$/s.test(k)) k = k.slice(1, -1);
  return k.replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
}

function appJwt() {
  const now = Math.floor(Date.now() / 1000);
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = enc({ alg: 'RS256', typ: 'JWT' });
  const body = enc({ iat: now - 60, exp: now + 540, iss: process.env.GITHUB_APP_ID });
  let sig;
  try {
    sig = crypto.createSign('RSA-SHA256').update(`${head}.${body}`).sign(privateKey(), 'base64url');
  } catch (e) {
    console.error('GITHUB_APP_PRIVATE_KEY:', e.message);
    throw new HttpError(500, 'The server cannot read its GitHub App private key (GITHUB_APP_PRIVATE_KEY in Vercel).');
  }
  return `${head}.${body}.${sig}`;
}

async function call(path, { method = 'GET', body, token } = {}) {
  const r = await fetch(API + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Accept: 'application/vnd.github+json',
      'User-Agent': 'research-skill-repository',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).catch((e) => {
    console.error('GitHub API', path, e);
    throw new HttpError(502, 'Could not reach GitHub. Please try again.');
  });
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  return { status: r.status, data };
}

let cached = { token: '', expires: 0 };
async function installationToken() {
  if (cached.token && cached.expires - Date.now() > 5 * 60 * 1000) return cached.token;
  const jwt = appJwt();
  const inst = await call(`/repos/${repo()}/installation`, { token: jwt });
  if (inst.status === 401) throw new HttpError(502, 'GitHub rejected the app credentials. Check GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY in Vercel.');
  if (inst.status !== 200) throw new HttpError(502, `The GitHub App is not installed on ${repo()}.`);
  const t = await call(`/app/installations/${inst.data.id}/access_tokens`, { method: 'POST', token: jwt });
  if (t.status !== 201) throw new HttpError(502, 'Could not get a GitHub App token.');
  cached = { token: t.data.token, expires: Date.parse(t.data.expires_at) };
  return cached.token;
}

// For GET /health/github: reports whether the app can act on the skills repository. Never returns secrets.
export async function checkApp() {
  if (!process.env.GITHUB_APP_ID) return { ok: false, error: 'GITHUB_APP_ID is not set.' };
  try {
    await installationToken();
    return { ok: true, repo: repo() };
  } catch (e) {
    return { ok: false, error: e instanceof HttpError ? e.message : 'Unexpected error.' };
  }
}

// Without GitHub App settings (local development), read-only calls go out unauthenticated.
async function gh(path, opts = {}) {
  const token = process.env.GITHUB_APP_ID ? await installationToken() : null;
  return call(path, { ...opts, token });
}

// Read a text file from the base branch. Returns null when it does not exist.
export async function readRepoFile(path) {
  const r = await gh(`/repos/${repo()}/contents/${encodeURI(path)}?ref=${baseBranch()}`);
  if (r.status === 404) return null;
  if (r.status !== 200 || !r.data || Array.isArray(r.data)) throw new HttpError(502, `Could not read ${path} from GitHub.`);
  return Buffer.from(r.data.content, 'base64').toString('utf8');
}

export async function repoHasTests(skillId) {
  const r = await gh(`/repos/${repo()}/contents/${encodeURI(`${skillsPath()}/${skillId}/tests`)}?ref=${baseBranch()}`);
  return r.status === 200 && Array.isArray(r.data) && r.data.length > 0;
}

export async function readSkill(skillId) {
  const meta = await readRepoFile(`${skillsPath()}/${skillId}/meta.json`);
  if (meta == null) return null;
  let parsed;
  try {
    parsed = JSON.parse(meta);
  } catch {
    throw new HttpError(502, `meta.json for ${skillId} in the repository is not valid JSON.`);
  }
  const skillMd = (await readRepoFile(`${skillsPath()}/${skillId}/SKILL.md`)) || '';
  return { meta: parsed, skill_md: skillMd };
}

// Commit `files` on top of the base branch to `branch` (force-updated), then open a pull request
// if `prNumber` is not given or that pull request is closed.
// The app only ever writes to site/* branches. Branch protection on main is the real guard;
// this stops a bug or a crafted skill ID from reaching any other branch.
export async function commitAndOpenPr({ branch, files, message, title, body, prNumber }) {
  if (!/^site\/[a-z0-9-]+\/[0-9a-f]{24}$/.test(branch) || branch === baseBranch())
    throw new HttpError(500, 'Refusing to write outside a site/ branch.');
  const prefix = skillsPath() + '/';
  if (files.some((f) => !f.path.startsWith(prefix) || f.path.includes('..')))
    throw new HttpError(500, 'Refusing to write outside the skills folder.');
  const ref = await gh(`/repos/${repo()}/git/ref/heads/${baseBranch()}`);
  if (ref.status !== 200) throw new HttpError(502, 'Could not read the base branch.');
  const baseSha = ref.data.object.sha;
  const baseCommit = await gh(`/repos/${repo()}/git/commits/${baseSha}`);

  const tree = await gh(`/repos/${repo()}/git/trees`, {
    method: 'POST',
    body: {
      base_tree: baseCommit.data.tree.sha,
      tree: files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.content })),
    },
  });
  if (tree.status !== 201) throw new HttpError(502, 'Could not create the commit tree.');

  const commit = await gh(`/repos/${repo()}/git/commits`, {
    method: 'POST',
    body: { message, tree: tree.data.sha, parents: [baseSha] },
  });
  if (commit.status !== 201) throw new HttpError(502, 'Could not create the commit.');

  const created = await gh(`/repos/${repo()}/git/refs`, {
    method: 'POST',
    body: { ref: `refs/heads/${branch}`, sha: commit.data.sha },
  });
  if (created.status === 422) {
    const upd = await gh(`/repos/${repo()}/git/refs/heads/${branch}`, {
      method: 'PATCH',
      body: { sha: commit.data.sha, force: true },
    });
    if (upd.status !== 200) throw new HttpError(502, 'Could not update the branch.');
  } else if (created.status !== 201) {
    throw new HttpError(502, 'Could not create the branch.');
  }

  if (prNumber) {
    const pr = await gh(`/repos/${repo()}/pulls/${prNumber}`);
    if (pr.status === 200 && pr.data.state === 'open') {
      await gh(`/repos/${repo()}/pulls/${prNumber}`, { method: 'PATCH', body: { title, body } });
      return { number: pr.data.number, url: pr.data.html_url };
    }
  }
  const pr = await gh(`/repos/${repo()}/pulls`, {
    method: 'POST',
    body: { title, body, head: branch, base: baseBranch() },
  });
  if (pr.status !== 201) throw new HttpError(502, 'Could not open the pull request.');
  return { number: pr.data.number, url: pr.data.html_url };
}

// ---------------------------------------------------------------- maintainer dashboard
// The app reads, comments, and closes. It never merges: merging happens on GitHub under the maintainer's own login.

// Returns null when the pull request cannot be read.
export async function pullRequestInfo(number) {
  const r = await gh(`/repos/${repo()}/pulls/${number}`);
  if (r.status !== 200 || !r.data) return null;
  const p = r.data;
  return {
    state: p.merged ? 'merged' : p.state,
    mergeable_state: p.mergeable_state || 'unknown',
    changed_files: p.changed_files, additions: p.additions, deletions: p.deletions,
    files_url: `${p.html_url}/files`,
  };
}

export async function commentOnPullRequest(number, body) {
  const r = await gh(`/repos/${repo()}/issues/${number}/comments`, { method: 'POST', body: { body } });
  if (r.status !== 201) throw new HttpError(502, 'Could not comment on the pull request.');
}

export async function closePullRequest(number) {
  const r = await gh(`/repos/${repo()}/pulls/${number}`, { method: 'PATCH', body: { state: 'closed' } });
  if (r.status !== 200) throw new HttpError(502, 'Could not close the pull request.');
}

// ---------------------------------------------------------------- import from a public repository

const META_KEYS = ['name', 'short', 'description', 'paper', 'authors', 'venue', 'url', 'status', 'keywords',
  'keywords_source', 'domains', 'activation'];

// Accepts https://github.com/<owner>/<repo>[/tree/<ref>[/<folder>]], with or without .git or a trailing slash.
export function parseRepoUrl(input) {
  let u;
  try {
    u = new URL(String(input || '').trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !/^(www\.)?github\.com$/.test(u.hostname)) return null;
  let parts;
  try {
    parts = u.pathname.replace(/\.git$/, '').split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  if (parts.length < 2 || !/^[A-Za-z0-9_.-]+$/.test(parts[0]) || !/^[A-Za-z0-9_.-]+$/.test(parts[1])) return null;
  if (parts.length > 2 && parts[2] !== 'tree' && parts[2] !== 'blob') return null;
  return { owner: parts[0], name: parts[1], rest: parts.slice(3) };
}

// Reads a skill folder from a public GitHub repository at an exact commit.
// Returns { skill_id, meta, skill_md, files, notes, source }. Never trusts verified, owners, or version.
export async function fetchPublicSkill(input) {
  const p = parseRepoUrl(input);
  if (!p) throw new HttpError(422, 'Paste a link like https://github.com/owner/repo or https://github.com/owner/repo/tree/main/folder.');
  const full = `${p.owner}/${p.name}`;

  const info = await gh(`/repos/${full}`);
  if (info.status !== 200) throw new HttpError(422, `Could not find ${full}. Only public repositories can be imported.`);
  if (info.data.private) throw new HttpError(422, 'Only public repositories can be imported.');

  // Branch names may contain "/", so try the longest folder-free prefix that resolves.
  let ref = info.data.default_branch, folder = '', sha = '';
  const rest = p.rest;
  if (rest.length && rest[rest.length - 1].toLowerCase() === 'skill.md') rest.pop();
  for (let i = rest.length ? 1 : 0; i <= Math.min(rest.length, 4); i++) {
    const tryRef = i ? rest.slice(0, i).join('/') : ref;
    const c = await gh(`/repos/${full}/commits/${encodeURIComponent(tryRef)}`);
    if (c.status === 200) {
      ref = tryRef;
      sha = c.data.sha;
      folder = rest.slice(i).join('/');
      break;
    }
  }
  if (!sha) throw new HttpError(422, 'Could not find that branch or folder in the repository.');

  const t = await gh(`/repos/${full}/git/trees/${sha}?recursive=1`);
  if (t.status !== 200) throw new HttpError(502, 'Could not list the repository files.');
  if (t.data.truncated) throw new HttpError(422, 'The repository is too large to scan. Paste the link to the skill folder instead.');
  const prefix = folder ? folder.replace(/\/+$/, '') + '/' : '';
  const blobs = t.data.tree.filter((x) => x.type === 'blob' && x.path.startsWith(prefix));

  const skillFiles = blobs.filter((x) => /(^|\/)skill\.md$/i.test(x.path));
  if (!skillFiles.length) throw new HttpError(422, `No SKILL.md found in ${folder ? folder : 'the repository'}.`);
  if (skillFiles.length > 1) {
    const dirs = skillFiles.slice(0, 10).map((x) => x.path.replace(/\/?[^/]+$/, '') || '(root)').join(', ');
    throw new HttpError(422, `Found more than one SKILL.md (${dirs}). Paste the link to one skill folder.`);
  }
  const root = skillFiles[0].path.replace(/[^/]+$/, '');

  const notes = [];
  const take = [];
  for (const b of blobs) {
    if (!b.path.startsWith(root)) continue;
    const rel = b.path.slice(root.length);
    if (b === skillFiles[0] || rel === 'meta.json') take.push({ rel, b });
    else if (!FILE_PATH.test(rel)) notes.push(`Skipped ${rel}: only SKILL.md, meta.json, and text files directly in references/ or tests/ are imported.`);
    else if (b.size > LIMITS.fileBytes) notes.push(`Skipped ${rel}: over 200 KB.`);
    else if (take.length >= LIMITS.files + 2) notes.push(`Skipped ${rel}: more than ${LIMITS.files} files.`);
    else take.push({ rel, b });
  }

  const raw = async (path) => {
    const r = await fetch(`https://raw.githubusercontent.com/${full}/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`)
      .catch(() => null);
    if (!r || !r.ok) throw new HttpError(502, `Could not download ${path}.`);
    return Buffer.from(await r.arrayBuffer());
  };
  const got = await Promise.all(take.map(async ({ rel, b }) => ({ rel, buf: await raw(b.path) })));

  let skill_md = '', meta = {};
  const files = [];
  for (const { rel, buf } of got) {
    const text = buf.toString('utf8');
    if (buf.includes(0) || looksBinary(text)) {
      notes.push(`Skipped ${rel}: not a text file.`);
      continue;
    }
    if (rel === skillFiles[0].path.slice(root.length)) skill_md = text;
    else if (rel === 'meta.json') {
      try {
        const m = JSON.parse(text);
        for (const k of META_KEYS) if (m && m[k] !== undefined) meta[k] = m[k];
        if (m && (m.verified || m.owners || m.version)) notes.push('Ignored verified, owners, and version from meta.json. The site sets these; request verification separately.');
      } catch (e) {
        notes.push(`meta.json is not valid JSON (${e.message}), so the form fields were left empty.`);
      }
    } else files.push({ path: rel, content: text });
  }

  const fm = parseFrontmatter(skill_md) || {};
  const folderName = root.replace(/\/$/, '').split('/').pop() || p.name;
  const guess = String(fm.name || folderName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (!meta.description && fm.description) meta.description = fm.description.slice(0, 600);
  if (!take.some((x) => x.rel === 'meta.json')) notes.push('No meta.json found. Fill in the paper details in the form.');

  return {
    skill_id: SKILL_ID.test(guess) ? guess : '',
    meta,
    skill_md,
    files,
    notes,
    source: { repo: full, ref, sha, path: root.replace(/\/$/, ''), url: `https://github.com/${full}/tree/${sha}/${root}` },
  };
}

export function verifyWebhook(raw, signature) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET || '';
  if (!secret || !signature) return false;
  const want = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(want);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
