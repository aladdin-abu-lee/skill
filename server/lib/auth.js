import crypto from 'node:crypto';
import { db, rateLimit } from './db.js';
import { HttpError, redirect, clientIp } from './http.js';

const SESSION_DAYS = 30;

export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');

// MAINTAINERS is a comma-separated list. Numeric entries match the GitHub user ID, which never changes;
// other entries match the login, which can be renamed and later taken by someone else. Prefer IDs.
function maintainers() {
  return (process.env.MAINTAINERS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isMaintainer(user) {
  if (!user) return false;
  const list = maintainers();
  return list.includes(String(user.github_id)) || list.includes(String(user.github_login).toLowerCase());
}

export function publicUser(u) {
  return {
    id: String(u._id),
    github_id: u.github_id,
    github_login: u.github_login,
    display_name: u.display_name,
    avatar_url: u.avatar_url,
    confirmed_papers: u.confirmed_papers || [],
    maintainer: isMaintainer(u),
    created_at: u.created_at,
  };
}

// Only allow returning to pages on the site itself.
function safeReturn(ret) {
  const site = process.env.SITE_URL;
  if (typeof ret === 'string' && ret.startsWith(site)) return ret;
  return site;
}

// Step 1: send the browser to GitHub.
export async function githubStart(req, res, query) {
  await rateLimit(`signin:${clientIp(req)}`, 30, 600);
  const state = newToken();
  const d = await db();
  await d.collection('oauth_states').insertOne({
    _id: hash(state),
    return_to: safeReturn(query.get('return')),
    expires_at: new Date(Date.now() + 10 * 60 * 1000),
  });
  const u = new URL('https://github.com/login/oauth/authorize');
  u.searchParams.set('client_id', process.env.GITHUB_CLIENT_ID);
  u.searchParams.set('redirect_uri', `${process.env.API_URL}/auth/github/callback`);
  u.searchParams.set('state', state);
  u.searchParams.set('allow_signup', 'true');
  redirect(res, u.toString());
}

// Step 2: GitHub sends the browser back here with a code.
export async function githubCallback(req, res, query) {
  const d = await db();
  const state = query.get('state') || '';
  const st = await d.collection('oauth_states').findOneAndDelete({ _id: hash(state) });
  if (!st) throw new HttpError(400, 'Sign in expired or was started elsewhere. Please try again.');
  const back = st.return_to;
  const code = query.get('code');
  if (!code) return redirect(res, back);

  const tr = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: `${process.env.API_URL}/auth/github/callback`,
    }),
  }).then((r) => r.json());
  if (!tr.access_token) throw new HttpError(400, 'GitHub did not accept the sign in. Please try again.');

  const gh = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${tr.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'research-skill-repository',
    },
  }).then((r) => r.json());
  if (!gh.id) throw new HttpError(502, 'Could not read the GitHub profile.');
  // The GitHub token is not stored. Only the identity is kept.

  const now = new Date();
  const user = await d.collection('users').findOneAndUpdate(
    { github_id: gh.id },
    {
      $set: { github_login: gh.login, avatar_url: gh.avatar_url, last_login_at: now },
      $setOnInsert: { display_name: gh.name || gh.login, confirmed_papers: [], created_at: now },
    },
    { upsert: true, returnDocument: 'after' },
  );

  // Hand the browser a one-time code in the URL fragment. The site swaps it for a session token.
  const once = newToken();
  await d.collection('login_codes').insertOne({
    _id: hash(once),
    user_id: user._id,
    expires_at: new Date(Date.now() + 2 * 60 * 1000),
  });
  const [base, frag] = back.split('#');
  redirect(res, `${base}#login=${once}&to=${encodeURIComponent(frag || '')}`);
}

// Step 3: the site exchanges the one-time code for a session token.
export async function exchange(req, res, body) {
  const d = await db();
  const lc = await d.collection('login_codes').findOneAndDelete({ _id: hash(String(body.code || '')) });
  if (!lc || lc.expires_at < new Date()) throw new HttpError(400, 'Sign in code expired. Please sign in again.');
  const token = newToken();
  await d.collection('sessions').insertOne({
    _id: hash(token),
    user_id: lc.user_id,
    created_at: new Date(),
    expires_at: new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000),
    user_agent: String(req.headers['user-agent'] || '').slice(0, 200),
  });
  return { token };
}

function bearer(req) {
  const h = String(req.headers.authorization || '');
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}

export async function requireUser(req) {
  const t = bearer(req);
  if (!t) throw new HttpError(401, 'Please sign in.');
  const d = await db();
  const s = await d.collection('sessions').findOne({ _id: hash(t), expires_at: { $gt: new Date() } });
  if (!s) throw new HttpError(401, 'Your session has ended. Please sign in again.');
  const u = await d.collection('users').findOne({ _id: s.user_id });
  if (!u) throw new HttpError(401, 'Account not found.');
  u.session_id = s._id;
  return u;
}

export async function requireMaintainer(req) {
  const u = await requireUser(req);
  if (!isMaintainer(u)) throw new HttpError(403, 'Maintainers only.');
  return u;
}

export async function logout(req) {
  const t = bearer(req);
  if (t) await (await db()).collection('sessions').deleteOne({ _id: hash(t) });
}
