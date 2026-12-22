import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, config } from './config.js';

// The checked-in library lives in data/guides. Live guides go to Redis when configured, because
// free hosts wipe their disk on every restart, which would break links people have shared.
const LIB = path.join(ROOT, 'data/guides');
const LOCAL = path.join(ROOT, 'data/cache/guides');
export const durable = Boolean(config.redisUrl && config.redisToken);
const okSlug = (s) => /^[a-z0-9][a-z0-9-]{0,59}$/.test(s);

export async function redis(...cmd) {
  const r = await fetch(config.redisUrl, { method: 'POST', headers: { authorization: `Bearer ${config.redisToken}`, 'content-type': 'application/json' }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(8000) });
  const j = await r.json();
  if (j.error) throw new Error(`Storage error: ${j.error}`);
  return j.result;
}
const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

export async function getGuide(slug) {
  if (!okSlug(slug)) return null;
  const lib = await readJson(path.join(LIB, `${slug}.json`));
  if (lib) return { ...lib, library: true };
  if (durable) { const v = await redis('GET', `guide:${slug}`); return v ? JSON.parse(v) : null; }
  return readJson(path.join(LOCAL, `${slug}.json`));
}

export async function saveGuide(guide, { library = false } = {}) {
  if (!okSlug(guide.slug)) throw new Error('Bad guide name');
  if (durable && !library) {
    await redis('SET', `guide:${guide.slug}`, JSON.stringify(guide));
    await redis('ZADD', 'guides', Date.now(), JSON.stringify([guide.slug, guide.name]));
    return;
  }
  const dir = library ? LIB : LOCAL;
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${guide.slug}.json`), JSON.stringify(guide, null, 2));
}

export async function listLibrary() {
  const files = (await readdir(LIB).catch(() => [])).filter((f) => f.endsWith('.json'));
  return (await Promise.all(files.map((f) => readJson(path.join(LIB, f))))).sort((a, b) => a.name.localeCompare(b.name));
}

export async function listRecent(n = 12) {
  if (durable) {
    const rows = (await redis('ZRANGE', 'guides', 0, n * 2, 'REV')).map((r) => JSON.parse(r));
    return [...new Map(rows).entries()].slice(0, n).map(([slug, name]) => ({ slug, name }));
  }
  const files = (await readdir(LOCAL).catch(() => [])).filter((f) => f.endsWith('.json')).slice(0, n);
  return (await Promise.all(files.map((f) => readJson(path.join(LOCAL, f))))).map((g) => ({ slug: g.slug, name: g.name }));
}

const memory = new Map();
export async function countToday() {
  const k = `count:${new Date().toISOString().slice(0, 10)}`;
  if (durable) { const n = await redis('INCR', k); if (n === 1) await redis('EXPIRE', k, 172800); return n; }
  memory.set(k, (memory.get(k) || 0) + 1);
  return memory.get(k);
}
