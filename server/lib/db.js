import { MongoClient } from 'mongodb';
import { HttpError } from './http.js';

// Reused across calls while the serverless instance stays warm.
let dbPromise = null;

async function ensureIndexes(d) {
  await Promise.all([
    d.collection('users').createIndex({ github_id: 1 }, { unique: true }),
    d.collection('sessions').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    d.collection('sessions').createIndex({ user_id: 1 }),
    d.collection('oauth_states').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    d.collection('login_codes').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    d.collection('rate').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    d.collection('library').createIndex({ user_id: 1, skill_id: 1 }, { unique: true }),
    d.collection('submissions').createIndex({ user_id: 1, updated_at: -1 }),
    d.collection('submissions').createIndex({ pr_number: 1 }),
    d.collection('claims').createIndex({ state: 1, created_at: 1 }),
    d.collection('claims').createIndex({ user_id: 1 }),
    d.collection('events').createIndex({ at: 1 }, { expireAfterSeconds: 365 * 24 * 3600 }),
  ]);
}

export function db() {
  if (!dbPromise) {
    if (!process.env.MONGODB_URI) throw new HttpError(500, 'MONGODB_URI is not set.');
    const client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 5 });
    dbPromise = client
      .connect()
      .then(async (c) => {
        const d = c.db(process.env.MONGODB_DB || 'skillrepo');
        await ensureIndexes(d);
        return d;
      })
      .catch((e) => {
        dbPromise = null;
        throw e;
      });
  }
  return dbPromise;
}

export async function logEvent(userId, action, target) {
  const d = await db();
  await d.collection('events').insertOne({ user_id: userId, action, target, at: new Date() });
}

// Fixed-window rate limit. Throws 429 when `max` is exceeded within `windowSec`.
export async function rateLimit(key, max, windowSec) {
  const d = await db();
  const win = Math.floor(Date.now() / 1000 / windowSec);
  const r = await d.collection('rate').findOneAndUpdate(
    { _id: `${key}:${win}` },
    { $inc: { n: 1 }, $setOnInsert: { expires_at: new Date((win + 1) * windowSec * 1000) } },
    { upsert: true, returnDocument: 'after' },
  );
  if (r && r.n > max) throw new HttpError(429, 'Too many requests. Please wait and try again.');
}
