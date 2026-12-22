import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, config } from './config.js';
import { GuideError, generateGuide } from './agent.js';
import { directory, lookupToolkit, slugify } from './directory.js';
import { countToday, durable, getGuide, listLibrary, listRecent, saveGuide } from './store.js';
import { guideMarkdown, guidePage, homePage, jobPage, methodPage, messagePage } from './render.js';

const jobs = new Map();
const visits = new Map();
const MAX_RUNNING = 3;
const STATIC = { '/style.css': 'text/css', '/app.js': 'text/javascript', '/favicon.svg': 'image/svg+xml' };

const send = (res, status, body, type = 'text/html') => {
  res.writeHead(status, {
    'content-type': `${type}; charset=utf-8`,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  });
  res.end(body);
};
const json = (res, status, data) => send(res, status, JSON.stringify(data), 'application/json');

function overHourlyLimit(req) {
  // The last entry is the one added by the host's own proxy, so visitors can't forge it.
  const ip = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;
  const recent = (visits.get(ip) || []).filter((t) => t > Date.now() - 3_600_000);
  if (recent.length >= config.hourlyPerVisitor) return true;
  visits.set(ip, [...recent, Date.now()]);
  if (visits.size > 5000) visits.clear();
  return false;
}

async function start(req, res) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 2000) return json(res, 413, { error: 'That is too long.' }); }
  let query;
  try { query = String(JSON.parse(body).query || '').replace(/\s+/g, ' ').trim(); } catch { return json(res, 400, { error: 'Bad request.' }); }
  if (query.length < 2 || query.length > 120) return json(res, 400, { error: 'Enter an app name or website.' });

  const bare = query.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  for (const slug of new Set([slugify(query), slugify(lookupToolkit(query)?.name || query), slugify(bare.split('.').slice(-2, -1)[0] || '')])) {
    if (slug && await getGuide(slug)) return json(res, 200, { url: `/g/${slug}` });
  }
  const running = [...jobs.values()].filter((j) => !j.done);
  const same = running.find((j) => j.key === query.toLowerCase());
  if (same) return json(res, 200, { url: `/live/${same.id}` });
  if (!config.live) return json(res, 503, { error: 'Live guides are not switched on for this copy of the site.' });
  if (running.length >= MAX_RUNNING) return json(res, 429, { error: 'Three guides are being written right now. Please try again in a couple of minutes.' });
  if (overHourlyLimit(req)) return json(res, 429, { error: 'You have reached the hourly limit for new guides. Please try again later.' });
  if (await countToday() > config.dailyLimit) return json(res, 429, { error: 'Today’s limit for new guides has been reached. The ready-made guides are still available.' });

  const job = { id: randomUUID(), key: query.toLowerCase(), query, events: [], listeners: new Set(), done: false };
  jobs.set(job.id, job);
  const push = (e) => { job.events.push(e); for (const l of job.listeners) l(e); };
  generateGuide(query, { onEvent: push })
    .then(async (g) => { if (!(await getGuide(g.slug))?.library) await saveGuide(g); push({ type: 'done', text: 'Guide ready', url: `/g/${g.slug}` }); })
    .catch((e) => {
      if (!(e instanceof GuideError)) console.error(e);
      push({ type: 'error', text: e instanceof GuideError ? e.message : 'Something went wrong while writing this guide. Please try again.' });
    })
    .finally(() => { job.done = true; setTimeout(() => jobs.delete(job.id), 3_600_000).unref(); });
  return json(res, 202, { url: `/live/${job.id}` });
}

function stream(req, res, job) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
  const write = (e) => { res.write(`data: ${JSON.stringify(e)}\n\n`); if (e.type === 'done' || e.type === 'error') res.end(); };
  // Listen only while the job runs; replaying a finished one ends the stream by itself.
  if (!job.done) job.listeners.add(write);
  const beat = setInterval(() => res.write(': still here\n\n'), 15_000);
  res.on('close', () => { clearInterval(beat); job.listeners.delete(write); });
  job.events.forEach(write);
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://x');
    if (req.method === 'POST' && pathname === '/api/guides') return await start(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Not allowed.' });
    if (STATIC[pathname]) return send(res, 200, await readFile(path.join(ROOT, 'public', pathname)), STATIC[pathname]);
    if (pathname === '/healthz') return json(res, 200, { ok: true, live: Boolean(config.live), durable });
    if (pathname === '/api/directory') return json(res, 200, directory.toolkits.map((t) => [t.name, t.managed ? 1 : 0]));
    if (pathname === '/') return send(res, 200, homePage({ guides: await listLibrary(), recent: await listRecent().catch(() => []), directory }));
    if (pathname === '/method') return send(res, 200, methodPage({ guides: await listLibrary() }));
    let m;
    if ((m = pathname.match(/^\/g\/([a-z0-9-]+)(\.md|\.json)?$/))) {
      const guide = await getGuide(m[1]);
      if (!guide) return send(res, 404, messagePage('No guide here yet', 'We don’t have a guide at this address. Search for the app on the home page and the agent will write one.'));
      if (m[2] === '.json') return json(res, 200, guide);
      if (m[2] === '.md') return send(res, 200, guideMarkdown(guide), 'text/markdown');
      return send(res, 200, guidePage(guide));
    }
    if ((m = pathname.match(/^\/live\/([0-9a-f-]{36})$/))) {
      const job = jobs.get(m[1]);
      return job ? send(res, 200, jobPage(job)) : send(res, 404, messagePage('This run has ended', 'Search for the app again. If its guide was finished, you’ll go straight to it.'));
    }
    if ((m = pathname.match(/^\/api\/live\/([0-9a-f-]{36})$/))) {
      const job = jobs.get(m[1]);
      return job ? stream(req, res, job) : json(res, 404, { error: 'This run has ended.' });
    }
    return send(res, 404, messagePage('Page not found', 'That address doesn’t lead anywhere.'));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, messagePage('Something went wrong', 'Please try again in a moment.'));
    else res.end();
  }
});
server.listen(config.port, () => console.log(`Ready on http://localhost:${config.port} (live generation ${config.live ? 'on' : 'off'}, ${durable ? 'durable' : 'local'} storage)`));
