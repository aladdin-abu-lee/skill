// Allowed values, defined only here. scripts/build-index.mjs copies them into skills.json for the site,
// and uses this file's rules to check every skills/<id>/ folder on pull requests.
export const STATUSES = ['Published', 'arXiv', 'Under review', 'Under submission'];
export const ACTIVATIONS = ['Always on', 'Triggered', 'Safety check'];
// Broad research areas, modeled on arXiv's computer science categories. Specific topics belong in keywords.
export const DOMAINS = [
  'Human-computer interaction (HCI)', 'Machine learning (ML)', 'Natural language processing (NLP)',
  'Computer vision (CV)', 'Robotics', 'Information retrieval', 'Security and privacy',
  'Software engineering', 'Computers and society', 'Health and medicine',
  'Psychology and cognitive science', 'Education',
];

export const SKILL_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const FILE_PATH = /^(references|tests)\/[A-Za-z0-9._-]+\.(md|txt|json|jsonl|yaml|yml|csv)$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const LIMITS = {
  fileBytes: 200_000,
  filesTotalBytes: 1_000_000,
  files: 20,
  skillMdBytes: 100_000,
};

// Reads the header block at the top of SKILL.md ("---" lines around "key: value" pairs).
// Supports plain, quoted, and folded (">" or "|") values. Returns null when there is no header.
export function parseFrontmatter(md) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(String(md || ''));
  if (!m) return null;
  const out = {};
  const ls = m[1].split(/\r?\n/);
  for (let i = 0; i < ls.length; i++) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(ls[i]);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^[>|][+-]?$/.test(v)) {
      const block = [];
      while (i + 1 < ls.length && (/^\s+\S/.test(ls[i + 1]) || ls[i + 1].trim() === '')) block.push(ls[++i].trim());
      v = block.filter(Boolean).join(v[0] === '>' ? ' ' : '\n');
    } else if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    out[kv[1]] = v;
  }
  return out;
}

// True when text looks like a decoded binary file (null bytes or invalid UTF-8).
export const looksBinary = (t) => /[\u0000\uFFFD]/.test(String(t || ''));

const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isStrArr = (v) => Array.isArray(v) && v.length > 0 && v.every(isStr);

// Returns a list of { field, message }. Empty when valid.
export function validateSubmission({ skill_id, meta, skill_md, files }) {
  const e = [];
  const add = (field, message) => e.push({ field, message });

  if (!isStr(skill_id) || !SKILL_ID.test(skill_id) || skill_id.length > 64)
    add('skill_id', 'Use lowercase letters, digits, and single hyphens (up to 64 characters).');

  if (!meta || typeof meta !== 'object') {
    add('meta', 'meta.json is missing.');
    return e;
  }
  const text = { name: 120, short: 60, description: 600, paper: 400, venue: 200 };
  for (const [k, max] of Object.entries(text)) {
    if (!isStr(meta[k])) add(k, 'Required.');
    else if (meta[k].length > max) add(k, `Keep it under ${max} characters.`);
  }
  if (!isStrArr(meta.authors)) add('authors', 'List at least one author, in paper order.');
  if (!isStr(meta.url) || !/^https:\/\/[^\s]+$/.test(meta.url)) add('url', 'Must be an https link (DOI or arXiv).');
  if (!STATUSES.includes(meta.status)) add('status', `One of: ${STATUSES.join(', ')}.`);
  if (!isStrArr(meta.keywords)) add('keywords', 'List at least one keyword.');
  if (!['paper', 'submitter'].includes(meta.keywords_source)) add('keywords_source', 'Either "paper" or "submitter".');
  if (!Array.isArray(meta.domains) || !meta.domains.length || !meta.domains.every((d) => DOMAINS.includes(d)))
    add('domains', `Pick one or more of: ${DOMAINS.join(', ')}.`);
  if (!ACTIVATIONS.includes(meta.activation)) add('activation', `One of: ${ACTIVATIONS.join(', ')}.`);

  const v = meta.verified;
  if (v !== null && v !== undefined) {
    if (typeof v !== 'object') add('verified', 'Must be an object or null.');
    else {
      if (!isStr(v.by)) add('verified.by', 'Name of the verifying author.');
      if (!isStr(v.date) || !ISO_DATE.test(v.date)) add('verified.date', 'Date as YYYY-MM-DD.');
      if (!isStr(v.generator)) add('verified.generator', 'Model that generated the skill, or "hand-written".');
      if (!isStrArr(v.models)) add('verified.models', 'List the models the tests were run on.');
      if (!isStr(v.conditions)) add('verified.conditions', 'Describe the inputs and settings tested.');
    }
  }

  if (!isStr(skill_md)) add('skill_md', 'SKILL.md is required.');
  else if (Buffer.byteLength(skill_md) > LIMITS.skillMdBytes) add('skill_md', 'SKILL.md is over 100 KB. Move detail into references/.');
  else {
    const fm = parseFrontmatter(skill_md);
    if (!fm) add('skill_md', 'SKILL.md must start with a header: a "---" line, "name: <skill-id>", "description: ...", and another "---" line.');
    else {
      if (fm.name !== skill_id) add('skill_md', `The "name" in the SKILL.md header must be the skill ID ("${skill_id || ''}").`);
      if (!isStr(fm.description)) add('skill_md', 'The SKILL.md header needs a "description" that says what the skill does and when to use it.');
      else if (fm.description.length > 1024) add('skill_md', 'The "description" in the SKILL.md header must be 1,024 characters or fewer.');
    }
  }

  const list = Array.isArray(files) ? files : [];
  if (list.length > LIMITS.files) add('files', `At most ${LIMITS.files} files.`);
  let total = 0;
  const seen = new Set();
  for (const f of list) {
    if (!f || !FILE_PATH.test(f.path || '')) {
      add('files', `"${f && f.path}" must be references/<name> or tests/<name> with a text extension (.md, .txt, .json, .jsonl, .yaml, .csv).`);
      continue;
    }
    if (seen.has(f.path)) add('files', `"${f.path}" appears twice.`);
    seen.add(f.path);
    if (looksBinary(f.content)) add('files', `"${f.path}" is not a text file.`);
    const n = Buffer.byteLength(String(f.content || ''));
    total += n;
    if (n > LIMITS.fileBytes) add('files', `"${f.path}" is over 200 KB.`);
  }
  if (total > LIMITS.filesTotalBytes) add('files', 'Files are over 1 MB in total.');

  return e;
}

export function hasTests(files) {
  return (files || []).some((f) => f && String(f.path).startsWith('tests/'));
}
