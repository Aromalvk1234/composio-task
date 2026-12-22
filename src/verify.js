// Decides how far each claim can be trusted. This is ordinary code on purpose: the model that
// wrote a claim should not be the one that says it checks out.
export const normalize = (s) => s.normalize('NFKC').toLowerCase()
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/[^\p{L}\p{N}$€£%]+/gu, ' ').trim();

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const under = (host, domain) => host === domain || host.endsWith(`.${domain}`);
const COMMUNITY = /(^|\.)(community|communities|communityhub|devcommunity|forum|forums|discuss|discourse|groups|answers)\./;

export function sourceKind(url, officialDomains = []) {
  const host = hostOf(url);
  const official = officialDomains.map((d) => d.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').toLowerCase()).filter((d) => d.includes('.'));
  if (!official.some((d) => under(host, d))) return 'reported';
  return COMMUNITY.test(`${host}.`) || /\/(forums?|community|discussions?)\//i.test(url) ? 'reported' : 'documented';
}

const pageKey = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\.md$/, '').replace(/\/$/, '') + x.search).toLowerCase(); } catch { return u; } };

export function findPage(pages, url) {
  const k = pageKey(url);
  return pages.find((p) => pageKey(p.url) === k || pageKey(p.requested || p.url) === k);
}

export function checkClaim(claim, pages, officialDomains) {
  const page = findPage(pages, claim.source_url);
  const quote = normalize(claim.quote || '');
  const words = quote ? quote.split(' ').length : 0;
  let problem = '';
  if (!page) problem = 'The cited page was not opened';
  else if (words < 4) problem = 'The quote is too short to check';
  else if (!` ${normalize(page.text)} `.includes(` ${quote} `)) problem = 'The quote was not found on the cited page';
  return problem
    ? { ...claim, status: 'unconfirmed', problem }
    : { ...claim, source_url: page.url, source_title: page.title || '', status: sourceKind(page.url, officialDomains) };
}

export const checkClaims = (claims, pages, officialDomains) => claims.map((c) => checkClaim(c, pages, officialDomains));

// Claim IDs belong in the evidence lists, but models sometimes write them into sentences too.
export function stripClaimIds(node) {
  for (const [k, v] of Object.entries(node)) {
    if (k === 'evidence' || k === 'id') continue;
    if (typeof v === 'string') node[k] = v.replace(/\s*[([]\s*c\d+(?:\s*(?:,|and)\s*c\d+)*\s*[)\]]/g, '');
    else if (v && typeof v === 'object') stripClaimIds(v);
  }
  return node;
}

// Points at claims that do not exist are dropped, so the page never shows a dead reference.
export function cleanReferences(node, ids) {
  if (Array.isArray(node)) node.forEach((n) => cleanReferences(n, ids));
  else if (node && typeof node === 'object') {
    if (Array.isArray(node.evidence)) node.evidence = [...new Set(node.evidence)].filter((id) => ids.has(id));
    for (const [k, v] of Object.entries(node)) if (k !== 'evidence') cleanReferences(v, ids);
  }
  return node;
}

// The passage around a quote, so a reviewer can judge it in context.
export function passage(claim, pages, around = 500) {
  const text = findPage(pages, claim.source_url)?.text || '';
  const words = claim.quote.match(/[\p{L}\p{N}]+/gu)?.slice(0, 5) || [];
  const at = words.length ? text.search(new RegExp(words.join('[^\\p{L}\\p{N}]+'), 'iu')) : -1;
  let out = at < 0 ? claim.quote : text.slice(Math.max(0, at - around), at + claim.quote.length + around);
  // A claim may join two parts of one page. Show where its other figures come from, so a correct
  // detail isn't thrown out just because it sits further down.
  for (const n of new Set(claim.text.match(/\d[\d,.]*\d|\d/g) || [])) {
    if (new RegExp(`(?<!\\d)${n.replace(/[.]/g, '\\.')}(?!\\d)`).test(out)) continue;
    const i = text.search(new RegExp(`(?<!\\d)${n.replace(/[.]/g, '\\.')}(?!\\d)`));
    if (i >= 0) out += `\n[elsewhere on the page] ${text.slice(Math.max(0, i - 150), i + 150)}`;
  }
  return out;
}

const numbers = (s) => s.match(/\d+(?:[.,]\d+)*/g) || [];

// Applies a reviewer's corrections. An edit that brings in a number no claim contains is refused.
export function applyReview(guide, claims, review) {
  const corrections = [];
  const byId = new Map((review.problems || []).map((p) => [p.id, p]));
  const next = claims.map((c) => {
    const p = byId.get(c.id);
    if (!p || c.status === 'unconfirmed') return c;
    if (p.verdict === 'overstated' && p.corrected) {
      corrections.push({ before: c.text, after: p.corrected, reason: p.reason });
      return { ...c, text: p.corrected };
    }
    corrections.push({ before: c.text, after: '', reason: p.reason });
    return { ...c, status: 'unconfirmed', problem: `The source doesn\u2019t support this. ${p.reason}` };
  });
  const known = new Set(next.flatMap((c) => numbers(`${c.text} ${c.quote} ${c.as_of || ''}`)).flatMap((n) => [n, n.replace(/^0/, '')]));
  for (const c of next) for (const part of (c.as_of || '').split('-')) known.add(part).add(part.replace(/^0/, ''));
  for (const e of review.edits || []) {
    if (!e.find || e.find.length < 12 || e.find === e.replace) continue;
    const had = new Set(numbers(e.find));
    if (numbers(e.replace).some((n) => !had.has(n) && !known.has(n))) continue;
    let used = false;
    const walk = (node) => {
      for (const [k, v] of Object.entries(node)) {
        if (typeof v === 'string' && !k.endsWith('_url') && v.includes(e.find)) { node[k] = v.replace(e.find, () => e.replace); used = true; }
        else if (v && typeof v === 'object') walk(v);
      }
    };
    const { claims: _skip, ...body } = guide;
    walk(body);
    for (const k of Object.keys(body)) guide[k] = body[k];
    if (used) corrections.push({ before: e.find, after: e.replace, reason: e.reason });
  }
  return { claims: next, corrections };
}

export function evidenceSummary(claims) {
  const s = { documented: 0, reported: 0, unconfirmed: 0 };
  for (const c of claims) s[c.status]++;
  return s;
}
