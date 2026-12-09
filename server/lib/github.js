import crypto from 'node:crypto';
import { HttpError } from './http.js';

const API = 'https://api.github.com';
const repo = () => process.env.GITHUB_REPO;
const baseBranch = () => process.env.GITHUB_BRANCH || 'main';
export const skillsPath = () => (process.env.SKILLS_PATH || 'skills').replace(/\/+$/, '');

function appJwt() {
  const key = String(process.env.GITHUB_APP_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  const now = Math.floor(Date.now() / 1000);
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = enc({ alg: 'RS256', typ: 'JWT' });
  const body = enc({ iat: now - 60, exp: now + 540, iss: process.env.GITHUB_APP_ID });
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${body}`).sign(key, 'base64url');
  return `${head}.${body}.${sig}`;
}

async function call(path, { method = 'GET', body, token } = {}) {
  const r = await fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'research-skill-repository',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  return { status: r.status, data };
}

let cached = { token: '', expires: 0 };
async function installationToken() {
  if (cached.token && cached.expires - Date.now() > 5 * 60 * 1000) return cached.token;
  const jwt = appJwt();
  const inst = await call(`/repos/${repo()}/installation`, { token: jwt });
  if (inst.status !== 200) throw new HttpError(502, 'The GitHub App is not installed on the skills repository.');
  const t = await call(`/app/installations/${inst.data.id}/access_tokens`, { method: 'POST', token: jwt });
  if (t.status !== 201) throw new HttpError(502, 'Could not get a GitHub App token.');
  cached = { token: t.data.token, expires: Date.parse(t.data.expires_at) };
  return cached.token;
}

async function gh(path, opts = {}) {
  const token = await installationToken();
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
export async function commitAndOpenPr({ branch, files, message, title, body, prNumber }) {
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

export function verifyWebhook(raw, signature) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET || '';
  if (!secret || !signature) return false;
  const want = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(want);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
