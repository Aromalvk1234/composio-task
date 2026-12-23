import { directory } from './directory.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
const link = (u, label) => (safeUrl(u) ? `<a href="${esc(u)}" rel="noopener nofollow">${esc(label)}</a>` : esc(label));
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const DIFFICULTY = { easy: ['Easy', 'go'], moderate: ['Moderate', 'slow'], hard: ['Hard', 'stop'], closed: ['Closed to new developers', 'stop'] };
const ACCESS = { open: ['Open', 'go'], limited: ['Open, with limits', 'slow'], gated: ['Needs approval first', 'stop'], closed: ['Closed', 'stop'], unknown: ['Not confirmed', 'unsure'] };
const TRIED_BY = { person: 'Done by hand', agent: 'Done by the agent', both: 'Done by a person and an agent together' };
const SOLO = { yes: ['Yes', 'go'], limited: ['Up to a point', 'slow'], no: ['No', 'stop'], unknown: ['Not confirmed', 'unsure'] };
const STAGE = { just_me: 'Just you', test_users: 'Test users', public: 'The public' };
const WHO = { agent: 'Agent can do this', you: 'You do this', together: 'Agent prepares, you finish' };
const PHASE = { set_up: 'Set up the app', test: 'Test it', go_public: 'Open it to the public' };
const STATUS = { documented: 'Documented', reported: 'Reported', unconfirmed: 'Not confirmed' };

const layout = (title, body, { description = '', script = false } = {}) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400..600&family=JetBrains+Mono:wght@400;500&display=swap">
<link rel="stylesheet" href="/style.css">${script ? '<script src="/app.js" defer></script>' : ''}</head>
<body><a class="skip" href="#main">Skip to content</a>
<header class="top band"><div class="frame"><a class="brand" href="/"><img src="/favicon.svg" alt="" width="22" height="22">Consent Path</a><nav><a href="/#guides">Guides</a><a href="/method">How we check</a></nav></div></header>
<main id="main">${body}</main>
<footer class="foot band"><div class="frame"><p>Independent guides, not affiliated with the providers. Rules change, so check the linked source before you commit to a date.</p></div></footer>
</body></html>`;

const searchForm = (value = '') => `<form class="ask" id="ask" action="/" autocomplete="off">
<label for="q">App name or website</label>
<div class="ask-row"><input id="q" name="q" value="${esc(value)}" placeholder="Klaviyo, or airtable.com" maxlength="120" required role="combobox" aria-expanded="false" aria-controls="hints" aria-autocomplete="list"><button>Get the guide</button></div>
<ul id="hints" role="listbox" hidden></ul><p class="ask-msg" id="ask-msg" role="status"></p></form>`;

const badge = ([label, tone]) => `<span class="badge ${tone}">${esc(label)}</span>`;

export function homePage({ guides, recent, directory: d }) {
  const managed = d.toolkits.filter((t) => t.managed).length;
  const row = (g) => `<li><a class="row" href="/g/${esc(g.slug)}"><span class="row-name">${esc(g.name)}</span><span class="row-line">${esc(g.verdict.headline)}</span><span class="row-facts">${badge(DIFFICULTY[g.verdict.difficulty])}<span><b>Work</b> ${esc(g.verdict.hands_on)}</span><span><b>Wait</b> ${esc(g.verdict.wait)}</span></span></a></li>`;
  const group = (title, note, items) => (items.length ? `<section class="group"><h2>${title}</h2><p class="muted">${note}</p><ul class="rows">${items.map(row).join('')}</ul></section>` : '');
  const have = new Set(guides.map((g) => g.slug));
  const live = recent.filter((r) => !have.has(r.slug));
  return layout('Consent Path: how to get your OAuth app approved', `
<section class="hero band"><div class="frame"><h1>Will it take an hour, <br><span class="mark">or a month?</span></h1>
<p class="lede">Before your users can connect an app, its provider has to accept yours. Look up what that takes: the work, the wait, the limits and what usually goes wrong.</p>
${searchForm()}
<p class="muted">No guide yet? An agent reads the provider’s docs and writes one while you watch, usually in a few minutes.</p></div></section>
<div class="frame body"><div id="guides">${group('You’ll need your own app', 'Composio has no ready-made OAuth app for these, so every developer has to register one.', guides.filter((g) => !g.composio?.managed))}
${group('You may not need your own', 'Composio already runs an OAuth app for these. The guides cover when to use it and when to register yours.', guides.filter((g) => g.composio?.managed))}
${guides.length ? '' : '<p class="muted">No ready-made guides yet.</p>'}</div>
${live.length ? `<section class="group"><h2>Recently written by the agent</h2><p class="muted">Checked automatically, not reviewed by a person.</p><ul class="chips">${live.map((r) => `<li><a href="/g/${esc(r.slug)}">${esc(r.name)}</a></li>`).join('')}</ul></section>` : ''}
<p class="muted">Suggestions come from <a href="${esc(d.source)}">Composio’s directory</a> of ${d.toolkits.length.toLocaleString('en')} OAuth toolkits. ${managed} have a ready-made app and ${(d.toolkits.length - managed).toLocaleString('en')} need your own.</p></div>`, { description: 'Clear guides to setting up an OAuth app and getting it approved: effort, waiting time, limits and blockers, with sources.', script: true });
}

export function guidePage(g) {
  const claims = new Map(g.claims.map((c, i) => [c.id, { ...c, n: i + 1 }]));
  const refs = (ids = []) => { const c = ids.map((id) => claims.get(id)).filter(Boolean); return c.length ? ` <span class="refs">${c.map((x) => `<a class="ref ${x.status}" href="#source-${x.n}" title="${esc(STATUS[x.status])}: ${esc(x.text)}">${x.n}</a>`).join('')}</span>` : ''; };
  const cited = (ids) => refs(ids) || ' <span class="nosrc">No source</span>';
  const v = g.verdict;
  const s = g.generated.checked;
  const fact = (k, val, extra = '') => `<div><dt>${k}</dt><dd>${val}${extra}</dd></div>`;
  const none = g.oauth_support === 'no';
  const reviewed = g.review ? `Compared again with the provider’s docs, separately from the agent, on ${day(g.review.date)}. ` : 'Written by an agent and checked automatically, not reviewed by a person. ';

  const composio = g.composio?.managed
    ? `<p><strong>Maybe not.</strong> Composio already runs an approved OAuth app for ${esc(g.name)}, so you can connect users today without any of the steps below. ${link(g.composio.url, 'See the toolkit')}.</p><p>Register your own when you want your name on the consent screen, need permissions theirs doesn’t request, or expect enough traffic that sharing its rate limits becomes a problem. ${link('https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app', 'How the two compare')}.</p>`
    : g.composio ? `<p><strong>Yes.</strong> Composio supports ${esc(g.name)} but doesn’t provide the OAuth app, so you’ll register your own and add its client ID and secret. ${link(g.composio.url, 'See the toolkit')}.</p>`
      : `<p><strong>Yes, if you want users to connect ${esc(g.name)}.</strong> It isn’t in Composio’s OAuth directory (checked ${day(directory.checked)}), so there is no ready-made app to use.</p>`;

  const stages = `<ol class="path">${g.stages.map((x) => { const [label, tone] = ACCESS[x.access]; return `<li class="${tone}"><h3>${STAGE[x.stage]}</h3>${badge([label, tone])}<p>${esc(x.summary)}${cited(x.evidence)}</p><p class="how"><b>To get here</b> ${esc(x.to_get_here)}</p></li>`; }).join('')}</ol>`;

  let n = 0;
  const steps = Object.keys(PHASE).map((p) => { const list = g.steps.filter((x) => x.phase === p); return list.length ? `<h3 class="phase">${PHASE[p]}</h3><ol class="steps" start="${n + 1}">${list.map((x) => `<li value="${++n}"><h4>${esc(x.title)}</h4><p>${esc(x.detail)}${cited(x.evidence)}</p><p class="who ${x.who}"><b>${WHO[x.who]}.</b> ${esc(x.who_note)}</p><p class="done"><b>Done when</b> ${esc(x.done_when)}</p></li>`).join('')}</ol>` : ''; }).join('');
  const split = (who) => g.steps.filter((x) => who.includes(x.who)).map((x) => `<li>${esc(x.title)}</li>`).join('') || '<li>Nothing</li>';

  const o = g.oauth;
  const oauthRows = [['Sign-in address', o.authorize_url, 1], ['Token address', o.token_url, 1], ['PKCE', o.pkce], ['Tokens', o.tokens], ['Redirect rules', o.redirect_rules], ['Permissions', o.scopes]].filter((r) => r[1]);
  const tests = g.tests || [];

  return layout(`${g.name} OAuth app: setup and approval guide`, `
<article class="guide">
<header class="g-head band"><div class="frame"><p class="crumb"><a href="/#guides">Guides</a></p><h1>${esc(g.name)}</h1><p class="lede">${esc(v.headline)}</p>
${none ? '<p class="alert">We found no way for outside developers to register an OAuth app here. The steps below cover what to do instead.</p>' : g.oauth_support === 'unclear' ? '<p class="alert">We couldn’t confirm that outside developers can register an OAuth app here. Settle that before you start.</p>' : ''}
<dl class="facts">${fact('Difficulty', badge(DIFFICULTY[v.difficulty]))}${fact('First connection', esc(v.hands_on), ' <small>our estimate</small>')}${fact('Work to go public', esc(v.public_effort), ' <small>our estimate</small>')}${fact('Provider’s wait', esc(v.wait))}${fact('Cost', esc(v.cost))}${fact('Possible without a company?', badge(SOLO[v.individual]))}</dl>
<p>${esc(v.individual_note)}${refs(v.evidence)}</p>
<div class="tools"><button data-copy-link>Copy link</button><button data-copy="/g/${esc(g.slug)}.md">Copy for an agent</button><a href="/g/${esc(g.slug)}.md">Markdown</a><a href="/g/${esc(g.slug)}.json">JSON</a></div>
<p class="stamp">${reviewed}Sources read ${day(g.generated.date)}. ${s.documented + s.reported} of ${g.claims.length} facts matched to their source. <a href="#sources">See them all</a></p></div></header>
<div class="frame body">

<section><h2>Do you need your own app?</h2>${composio}</section>
<section><h2>How far you can get</h2>${stages}</section>
<section><h2>Have these ready</h2><ul class="ready">${g.prerequisites.map((p) => `<li><b>${esc(p.item)}</b> <span>${esc(p.why)}${cited(p.evidence)}</span></li>`).join('')}</ul></section>
<section><h2>Steps</h2>${safeUrl(g.console_url) ? `<p>Start in ${link(g.console_url, host(g.console_url))}. ${safeUrl(g.docs_url) ? `The official docs are at ${link(g.docs_url, host(g.docs_url))}.` : ''}</p>` : ''}${steps}</section>
<section><h2>What to hand to an agent</h2><div class="split"><div><h3>It can do or prepare</h3><ul>${split(['agent', 'together'])}</ul></div><div><h3>It needs you for</h3><ul>${split(['you', 'together'])}</ul></div></div></section>
<section><h2>If you get stuck</h2><div class="blocks">${g.blockers.map((b) => `<details><summary>${esc(b.problem)}</summary><p><b>Why</b> ${esc(b.why)}${cited(b.evidence)}</p><p><b>What to do</b> ${esc(b.next)}</p></details>`).join('')}</div></section>
<section><h2>Technical details</h2><div class="scroll"><table class="kv">${oauthRows.map(([k, val, mono]) => `<tr><th scope="row">${k}</th><td>${mono ? `<code>${esc(val)}</code>` : esc(val)}</td></tr>`).join('')}</table></div>${refs(o.evidence) ? `<p>Sources${refs(o.evidence)}</p>` : ''}</section>
<section><h2>What we couldn’t confirm</h2>${g.unknowns.length ? `<ul class="ready">${g.unknowns.map((u) => `<li><b>${esc(u.question)}</b> <span>${esc(u.find_out)}</span></li>`).join('')}</ul>` : '<p>Nothing significant.</p>'}</section>
<section><h2>What we tried</h2>${tests.length ? `<ul class="ready">${tests.map((t) => `<li><b>${esc(t.what)}</b> <span>${esc(t.result)}. ${TRIED_BY[t.by] || TRIED_BY.agent}, ${day(t.date)}.</span></li>`).join('')}</ul>` : '<p>Nothing yet. This guide is based on reading, not on setting up an app.</p>'}</section>
${g.second_check?.corrections.length ? `<section><h2>What the second check corrected</h2><ul class="ready">${g.second_check.corrections.map((c) => `<li><span><s>${esc(c.before)}</s></span> <span>${esc(c.after || 'Marked as not confirmed.')} <small>${esc(c.reason)}</small></span></li>`).join('')}</ul></section>` : ''}
<section id="sources"><h2>Sources</h2><p class="legend"><span class="ref documented">1</span> Provider’s own docs <span class="ref reported">2</span> Forum or third party <span class="ref unconfirmed">3</span> Not backed by its source, so don’t rely on it</p><p class="legend"><span class="nosrc">No source</span> marks general advice, or something the agent wrote without citing a page.</p>
<ol class="claims">${[...claims.values()].map((c) => `<li id="source-${c.n}" value="${c.n}" class="${c.status}"><p>${esc(c.text)}${c.as_of ? ` <small>Source dated ${esc(c.as_of)}</small>` : ''}</p>${c.status === 'unconfirmed' ? `<p class="from">${esc(c.problem)}. ${link(c.source_url, host(c.source_url))}</p>` : `<p class="from"><q>${esc(c.quote)}</q> ${link(c.source_url, c.source_title || host(c.source_url))}</p>`}</li>`).join('')}</ol>
${g.research.unreadable.length ? `<p class="muted">The agent couldn’t read: ${g.research.unreadable.map((u) => link(u, host(u))).join(', ')}</p>` : ''}</section>
</div></article>`, { description: `${v.headline} Work: ${v.hands_on}. Wait: ${v.wait}. Cost: ${v.cost}.`, script: true });
}

export function guideMarkdown(g) {
  const num = new Map(g.claims.map((c, i) => [c.id, i + 1]));
  const refs = (ids = []) => ids.filter((i) => num.has(i)).map((i) => `[${num.get(i)}]`).join('');
  const v = g.verdict;
  const L = [`# ${g.name}: OAuth app setup and approval`, '', v.headline, '', `- Difficulty: ${DIFFICULTY[v.difficulty][0]}`, `- First connection: ${v.hands_on} (estimate)`, `- Work to go public: ${v.public_effort} (estimate)`, `- Provider's wait: ${v.wait}`, `- Cost: ${v.cost}`, `- Possible without a company: ${SOLO[v.individual][0]}. ${v.individual_note} ${refs(v.evidence)}`, `- Composio-managed app: ${g.composio ? (g.composio.managed ? 'available' : 'not available, bring your own') : 'not in directory'}`, `- Create the app at: ${g.console_url || 'not found'}`, `- Sources read: ${g.generated.date}`, '', '## How far you can get', ''];
  for (const s of g.stages) L.push(`- **${STAGE[s.stage]}** (${ACCESS[s.access][0]}): ${s.summary} To get here: ${s.to_get_here} ${refs(s.evidence)}`);
  L.push('', '## Have these ready', '', ...g.prerequisites.map((p) => `- ${p.item}: ${p.why} ${refs(p.evidence)}`), '', '## Steps', '');
  g.steps.forEach((s, i) => L.push(`${i + 1}. **${s.title}** (${WHO[s.who]}) ${s.detail} Done when: ${s.done_when} ${refs(s.evidence)}`));
  if (g.tests?.length) L.push('', '## What we tried', '', ...g.tests.map((t) => `- ${t.what}: ${t.result}. (${TRIED_BY[t.by] || TRIED_BY.agent}, ${t.date})`));
  L.push('', '## If you get stuck', '', ...g.blockers.map((b) => `- **${b.problem}** ${b.why} Next: ${b.next} ${refs(b.evidence)}`), '', '## Technical details', '', `- Authorise: ${g.oauth.authorize_url || 'not found'}`, `- Token: ${g.oauth.token_url || 'not found'}`, `- PKCE: ${g.oauth.pkce}`, `- Tokens: ${g.oauth.tokens}`, `- Redirects: ${g.oauth.redirect_rules}`, `- Scopes: ${g.oauth.scopes}`, '', '## Not confirmed', '', ...g.unknowns.map((u) => `- ${u.question} ${u.find_out}`), '', '## Sources', '');
  g.claims.forEach((c, i) => L.push(`${i + 1}. [${STATUS[c.status]}] ${c.text} ${c.source_url}`));
  return `${L.join('\n')}\n`;
}

export const jobPage = (job) => layout(`Writing a guide: ${job.query}`, `<section class="live band" data-live="${esc(job.id)}"><div class="frame"><h1>Writing your guide</h1><p class="lede" id="live-title">${esc(job.query)}</p><p class="muted">This usually takes a few minutes. You can leave this page open; the guide will appear when it’s ready.</p><p class="now" id="now" role="status">Starting</p><ol class="log" id="log" aria-label="What the agent has done"></ol></div></section>`, { script: true });

export const messagePage = (title, text) => layout(title, `<section class="hero band"><div class="frame"><h1>${esc(title)}</h1><p class="lede">${esc(text)}</p>${searchForm()}</div></section>`, { script: true });

export function methodPage({ guides }) {
  const sum = (k) => guides.reduce((a, g) => a + g.generated.checked[k], 0);
  const fixes = guides.filter((g) => g.review).map((g) => `<h3><a href="/g/${esc(g.slug)}">${esc(g.name)}</a></h3><ul class="ready">${g.review.findings.map((f) => `<li><b>${esc(f.kind)}</b> <span>${esc(f.text)}</span></li>`).join('')}</ul>`).join('');
  return layout('How we check guides', `<article class="guide"><header class="g-head band"><div class="frame"><h1>How we check</h1><p class="lede">An AI agent writes each guide. It doesn’t get to decide whether its own facts are right.</p></div></header><div class="frame body">
<section><h2>What happens to every fact</h2><ol class="plain"><li>The agent opens real pages, starting with the provider’s own docs, and copies a short quote for each fact it uses.</li><li>Ordinary code, not AI, looks for that exact quote on the page. A changed number fails.</li><li>Facts that fail get one more look. If they still don’t match, the guide shows them as not confirmed.</li><li>A second AI pass, which didn’t write the guide, compares each fact with the passage around its quote. It corrects overstatements and news given without a date. Each guide lists those corrections.</li><li>Facts from the provider’s own site are marked documented. Forums and other sites are marked reported.</li></ol></section>
<section><h2>What this can’t catch</h2><p>A quote can be real and still be out of date, or be read the wrong way. Pages behind a login aren’t visible to the agent. Working-time figures are estimates, not measurements.</p></section>
${guides.length ? `<section><h2>Across the ready-made guides</h2><dl class="facts"><div><dt>Documented</dt><dd>${sum('documented')}</dd></div><div><dt>Reported</dt><dd>${sum('reported')}</dd></div><div><dt>Not confirmed</dt><dd>${sum('unconfirmed')}</dd></div></dl></section>` : ''}
${fixes ? `<section><h2>What a second look at the sources changed</h2><p>After the agent finished, key facts in these guides were compared with the providers’ docs again, using a separate AI assistant. For Notion, a person and that assistant also set up a real OAuth connection and ran it from approval to refresh. The other providers’ apps weren’t set up.</p>${fixes}</section>` : ''}</div></article>`);
}
