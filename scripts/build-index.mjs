#!/usr/bin/env node
// Validates every skills/<id>/ folder and writes skills.json for the site.
//
//   node scripts/build-index.mjs            validate, then write skills.json
//   node scripts/build-index.mjs --check    validate only (used on pull requests)
//   node scripts/build-index.mjs --out _site/skills.json
//
// The rules are the API's own (server/lib/validate.js), so a skill that the site
// would refuse is also refused when someone opens a pull request by hand.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateSubmission, hasTests, SKILL_ID, STATUSES, DOMAINS, ACTIVATIONS,
} from '../server/lib/validate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_DIR = path.resolve(ROOT, process.env.SKILLS_PATH || 'skills');
const args = process.argv.slice(2);
const CHECK_ONLY = args.includes('--check');
const outArg = args.indexOf('--out');
const OUT = path.resolve(ROOT, outArg >= 0 ? args[outArg + 1] : 'skills.json');

// Skills whose verification details are still bracketed blanks from the initial content.
// For these, problems in `verified` and a missing tests/ folder are warnings, not errors.
// Remove an ID once its real verification details and tests/ are in the repository.
const VERIFICATION_PENDING = new Set([
  'rupture-identification-resolution',
  'rubrix-caregiver-risk-audit',
]);

const META_KEYS = ['name', 'short', 'description', 'paper', 'authors', 'venue', 'url', 'status', 'keywords',
  'keywords_source', 'domains', 'activation', 'owners', 'version', 'verified'];

const errors = [];
const warnings = [];
const problem = (list, id, field, message) => list.push({ id, field, message });

// Every file under dir, as paths relative to dir with forward slashes.
function walk(dir, rel = '') {
  const out = [];
  for (const ent of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (ent.name === '.DS_Store') continue;
    const r = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) out.push(...walk(dir, r));
    else out.push(r);
  }
  return out;
}

function readSkill(id) {
  const dir = path.join(SKILLS_DIR, id);
  const all = walk(dir);
  const has = (f) => all.includes(f);

  if (!SKILL_ID.test(id) || id.length > 64)
    problem(errors, id, 'folder', 'Folder name must be lowercase letters, digits, and single hyphens (up to 64 characters).');
  if (!has('meta.json')) { problem(errors, id, 'meta.json', 'Missing.'); return null; }
  if (!has('SKILL.md')) problem(errors, id, 'SKILL.md', 'Missing.');

  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  } catch (e) {
    problem(errors, id, 'meta.json', `Not valid JSON: ${e.message}`);
    return null;
  }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    problem(errors, id, 'meta.json', 'Must be a JSON object.');
    return null;
  }

  for (const k of Object.keys(meta)) if (!META_KEYS.includes(k)) problem(errors, id, k, 'Unknown field in meta.json.');
  if (!Array.isArray(meta.owners)) problem(errors, id, 'owners', 'Required. Use [] when no one owns the skill yet.');
  else meta.owners.forEach((o, i) => {
    if (!o || !Number.isInteger(o.github_id) || typeof o.github !== 'string' || !o.github)
      problem(errors, id, `owners[${i}]`, 'Each owner is { "github_id": number, "github": "login" }.');
  });
  if (!Number.isInteger(meta.version) || meta.version < 1) problem(errors, id, 'version', 'A whole number, starting at 1.');

  const skillMd = has('SKILL.md') ? fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8') : '';
  const extra = all.filter((f) => f !== 'meta.json' && f !== 'SKILL.md');
  const files = extra.map((f) => ({ path: f, content: fs.readFileSync(path.join(dir, f), 'utf8') }));

  const pending = VERIFICATION_PENDING.has(id);
  for (const e of validateSubmission({ skill_id: id, meta, skill_md: skillMd, files })) {
    const soft = pending && (e.field === 'verified' || e.field.startsWith('verified.'));
    problem(soft ? warnings : errors, id, e.field, e.message);
  }
  if (meta.verified && !hasTests(files))
    problem(pending ? warnings : errors, id, 'tests/', 'A verified skill needs at least one file in tests/.');

  return {
    id,
    ...Object.fromEntries(META_KEYS.map((k) => [k, meta[k] === undefined ? null : meta[k]])),
    skill_md: skillMd,
    files: extra.sort(),
  };
}

if (!fs.existsSync(SKILLS_DIR)) {
  console.error(`No skills folder at ${SKILLS_DIR}`);
  process.exit(1);
}

const ids = fs.readdirSync(SKILLS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
  .map((d) => d.name)
  .sort();
const skills = ids.map(readSkill).filter(Boolean);

// GitHub Actions shows these as annotations on the pull request.
const inActions = !!process.env.GITHUB_ACTIONS;
const rel = (id) => path.relative(ROOT, path.join(SKILLS_DIR, id, 'meta.json'));
for (const w of warnings) {
  const msg = `${w.id}: ${w.field}: ${w.message}`;
  console.log(inActions ? `::warning file=${rel(w.id)}::${msg}` : `warning  ${msg}`);
}
for (const e of errors) {
  const msg = `${e.id}: ${e.field}: ${e.message}`;
  console.log(inActions ? `::error file=${rel(e.id)}::${msg}` : `error    ${msg}`);
}

if (errors.length) {
  console.log(`\n${errors.length} error(s) in ${new Set(errors.map((e) => e.id)).size} skill(s). Nothing was written.`);
  process.exit(1);
}

console.log(`${skills.length} skill(s) valid${warnings.length ? `, ${warnings.length} warning(s)` : ''}.`);
if (CHECK_ONLY) process.exit(0);

const index = {
  generated_at: new Date().toISOString(),
  allowed: { statuses: STATUSES, domains: DOMAINS, activations: ACTIVATIONS },
  skills,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(index) + '\n');
console.log(`Wrote ${path.relative(ROOT, OUT) || OUT}.`);
