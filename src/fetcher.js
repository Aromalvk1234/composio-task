// Fetches public web pages on behalf of the agent. URLs come from users, a model and
// web pages, so every connection is checked against private address ranges at connect
// time (not before it), which also covers redirects and DNS rebinding.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';
import { config } from './config.js';

const MAX_BYTES = 4_000_000;
const TIMEOUT_MS = 15_000;
const UA = 'Mozilla/5.0 (compatible; OAuthGuideBot/1.0)';

const blocked = new net.BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(ip, bits, 'ipv4');

export function isPublicAddress(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return !blocked.check(ip, 'ipv4');
  if (kind === 6) {
    // Only global unicast (2000::/3), and not the ranges that embed an IPv4 address.
    const low = ip.toLowerCase();
    return /^[23]/.test(low) && !/^2002:/.test(low) && !/^2001:0{0,4}:/.test(low);
  }
  return false;
}

export function parsePublicUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('That is not a valid URL'); }
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only http and https pages can be opened');
  if (url.username || url.password) throw new Error('URLs with credentials are not allowed');
  if (url.port && !['80', '443'].includes(url.port)) throw new Error('Non-standard ports are not allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) ? !isPublicAddress(host) : !host.includes('.')) throw new Error('That address is not public');
  url.hash = '';
  return url;
}

function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { all: true, verbatim: true }, (err, list) => {
    if (err) return cb(err);
    const ok = list.filter((a) => isPublicAddress(a.address));
    if (!ok.length) return cb(new Error('That address is not public'));
    ok.sort((a, b) => a.family - b.family);
    if (options.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

function once(url) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.get(url, {
      lookup: safeLookup,
      headers: { 'user-agent': UA, accept: 'text/html,text/markdown,text/plain,application/json;q=0.9,*/*;q=0.5', 'accept-language': 'en', 'accept-encoding': 'gzip, br, deflate' },
    }, (res) => {
      const enc = res.headers['content-encoding'];
      let stream = res;
      if (enc === 'gzip') stream = res.pipe(zlib.createGunzip());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
      const chunks = [];
      let size = 0;
      const done = () => { clearTimeout(timer); resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }); };
      stream.on('data', (c) => {
        size += c.length;
        chunks.push(c);
        if (size > MAX_BYTES) { done(); req.destroy(); }
      });
      stream.on('end', done);
      stream.on('error', (e) => { clearTimeout(timer); reject(e); });
    });
    const timer = setTimeout(() => req.destroy(new Error('The page took too long to respond')), TIMEOUT_MS);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

export async function fetchRaw(raw, { maxRedirects = 6 } = {}) {
  let url = parsePublicUrl(raw);
  for (let i = 0; i <= maxRedirects; i++) {
    const res = await once(url);
    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
      url = parsePublicUrl(new URL(res.headers.location, url).href);
      continue;
    }
    return { ...res, url: url.href };
  }
  throw new Error('Too many redirects');
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', trade: '™', bull: '•' };
export function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

export function htmlToText(html, base) {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim());
  const body = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|svg|noscript|template|head)\b[\s\S]*?<\/\1>/gi, ' ');
  const links = [];
  const seen = new Set();
  for (const m of body.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))[^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const u = new URL(decodeEntities(m[1] || m[2] || m[3]), base);
      u.hash = '';
      const label = decodeEntities(m[4].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 90);
      if (/^https?:$/.test(u.protocol) && label && !seen.has(u.href)) { seen.add(u.href); links.push({ url: u.href, label }); }
    } catch { /* ignore malformed links */ }
  }
  const text = decodeEntities(
    body.replace(/<(nav|footer)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n\n${'#'.repeat(+n)} `)
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article|pre|table|ul|ol|blockquote)>|<br\s*\/?>/gi, '\n')
      .replace(/<\/t[dh]>/gi, ' | ')
      .replace(/<[^>]+>/g, ' '),
  ).replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, text, links };
}

// Several docs sites send Markdown to clients that accept it.
export function markdownPage(text, base) {
  const links = new Map();
  for (const m of text.matchAll(/\[([^\]\n]{1,120})\]\(\s*<?([^)\s>]+)/g)) {
    try {
      const u = new URL(m[2], base);
      u.hash = '';
      if (/^https?:$/.test(u.protocol) && u.href !== base && !links.has(u.href)) links.set(u.href, { url: u.href, label: m[1].trim().slice(0, 90) });
    } catch { /* ignore malformed links */ }
  }
  return { title: text.match(/^#\s+(.+)$/m)?.[1].trim() || text.match(/^title:\s*["']?(.+?)["']?$/m)?.[1] || '', text: text.trim(), links: [...links.values()] };
}

// Many docs sites render in the browser, leaving no text in the HTML. Tavily's extractor is the fallback.
async function extractWithTavily(url) {
  const headers = { 'content-type': 'application/json' };
  if (config.tavilyKey) headers.authorization = `Bearer ${config.tavilyKey}`;
  else headers['X-Tavily-Access-Mode'] = 'keyless';
  const r = await fetch('https://api.tavily.com/extract', { method: 'POST', headers, body: JSON.stringify({ urls: [url], format: 'markdown', extract_depth: 'advanced' }), signal: AbortSignal.timeout(30_000) });
  if (!r.ok) return '';
  const j = await r.json();
  const text = j.results?.[0]?.raw_content || '';
  return text.length < 200 ? '' : text;
}

export async function openPage(raw) {
  const url = parsePublicUrl(raw).href;
  let status = 0, page = { title: '', text: '', links: [] }, finalUrl = url, error;
  try {
    const res = await fetchRaw(url);
    status = res.status;
    finalUrl = res.url;
    const type = res.headers['content-type'] || '';
    if (/html/i.test(type) || /^\s*<(!doctype|html)/i.test(res.body)) page = htmlToText(res.body, res.url);
    else if (/text|json|xml|markdown/i.test(type)) page = markdownPage(res.body, res.url);
  } catch (e) { error = e.message; }
  const missing = status === 404 || status === 410;
  let via = 'direct';
  if (!missing && (page.text.length < 600 || status >= 400)) {
    const text = await extractWithTavily(finalUrl).catch(() => '');
    if (text.length > page.text.length || status >= 400) { page = { ...page, text }; via = text ? 'tavily' : via; }
  }
  const ok = !missing && page.text.length > 150;
  return { ok, url: finalUrl, requested: url, status, via, title: page.title, text: ok ? page.text : '', links: page.links, error: ok ? undefined : error || `No readable text (HTTP ${status || 'none'})` };
}

// Many providers publish their OAuth addresses at a standard location (RFC 8414), which is more
// reliable than reading them out of prose.
export async function findOAuthMetadata(domains) {
  const roots = domains.map((d) => d.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')).filter((d) => d.includes('.')).slice(0, 8);
  const hosts = [...new Set(roots.flatMap((d) => (d.split('.').length > 2 ? [d] : [d, `www.${d}`, `api.${d}`, `accounts.${d}`, `login.${d}`, `identity.${d}`, `auth.${d}`])))];
  const found = await Promise.all(hosts.flatMap((h) => ['oauth-authorization-server', 'openid-configuration'].map(async (name) => {
    try {
      const res = await fetchRaw(`https://${h}/.well-known/${name}`, { maxRedirects: 2 });
      const j = JSON.parse(res.body);
      if (!j.authorization_endpoint || !j.token_endpoint) return null;
      const keep = Object.fromEntries(['issuer', 'authorization_endpoint', 'token_endpoint', 'revocation_endpoint', 'code_challenge_methods_supported', 'grant_types_supported'].filter((k) => j[k]).map((k) => [k, j[k]]));
      return { ok: true, url: res.url, requested: res.url, status: 200, title: 'Published OAuth settings', text: JSON.stringify(keep, null, 1), links: [], key: j.authorization_endpoint + j.token_endpoint };
    } catch { return null; }
  })));
  const seen = new Set();
  return found.filter((p) => p && !seen.has(p.key) && seen.add(p.key)).slice(0, 3);
}

// Sites on free app hosts have no known author, and some are AI-written guides like this one.
// Reading those would let one guide's mistakes, or our own, come back as evidence.
export const isAnonymousSite = (url) => { try { return /\.(vercel\.app|netlify\.app|onrender\.com|pages\.dev|workers\.dev|herokuapp\.com|replit\.app|lovable\.app|fly\.dev|web\.app)$/i.test(new URL(url).hostname); } catch { return false; } };

export async function searchWeb(query, { domains = [], max = 8 } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (config.tavilyKey) headers.authorization = `Bearer ${config.tavilyKey}`;
  else headers['X-Tavily-Access-Mode'] = 'keyless';
  const body = { query: query.slice(0, 380), max_results: max, search_depth: 'basic' };
  if (domains.length) body.include_domains = domains.slice(0, 10);
  const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error(`Search is unavailable (HTTP ${r.status})`);
  const j = await r.json();
  return (j.results || []).filter((x) => !isAnonymousSite(x.url)).map((x) => ({ url: x.url, title: x.title, snippet: (x.content || '').slice(0, 260) }));
}
