import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { confirmDocHosts, excerpt, generateGuide, probeAuthorize, tidyDraft } from '../src/agent.js';
import { parseJson, resetModels } from '../src/llm.js';
import { lookupToolkit } from '../src/directory.js';

beforeEach(() => resetModels());

test('knows which apps Composio covers', () => {
  for (const n of ['Notion', 'Slack', 'Gmail']) assert.equal(lookupToolkit(n)?.managed, true, n);
  for (const n of ['Klaviyo', 'Vimeo', 'Xero', 'Shopify', 'Webflow']) assert.equal(lookupToolkit(n)?.managed, false, n);
  assert.equal(lookupToolkit('Nonexistent App'), null);
});
test('long pages are cut around the words asked for', () => {
  const t = `${'a '.repeat(4000)}NEEDLE here${' b'.repeat(9000)}`;
  const e = excerpt(t, 'needle');
  assert.match(e, /NEEDLE here/);
  assert.ok(e.length < 11_100);
});

test('full run: a false quote is repaired or marked, never trusted', { timeout: 60_000 }, async () => {
  const quote = 'This domain is for use in';
  const claim = (id, q) => ({ id, text: 'x', source_url: 'https://example.com/', quote: q });
  const base = { verdict: { evidence: ['c1', 'c99'] }, stages: [], prerequisites: [], steps: [], blockers: [], unknowns: [], oauth: { authorize_url: '', evidence: [] } };
  const replies = [
    { output_text: JSON.stringify({ found: true, name: 'Example App', website: 'https://example.com', official_domains: ['example.com'], start_urls: [], note: '' }) },
    { steps: [{ type: 'function_call', id: 'f1', name: 'open_page', arguments: { url: 'https://example.com' } }, { type: 'function_call', id: 'f2', name: 'open_page', arguments: { url: 'http://169.254.169.254/latest' } }] },
    { steps: [], output_text: 'notes' },
    { output_text: JSON.stringify({ ...base, claims: [claim('c1', quote), claim('c2', 'approval always takes three days'), claim('c3', 'you must pay fifty dollars first')] }) },
    { output_text: JSON.stringify({ claims: [claim('c2', quote)] }) },
    { output_text: JSON.stringify({ problems: [{ id: 'c2', verdict: 'overstated', corrected: 'narrower', reason: 'r' }], edits: [] }) },
  ];
  const sent = [];
  const client = { interactions: { create: async (p) => { sent.push(p); return { id: `i${sent.length}`, usage: {}, ...replies[sent.length - 1] }; } } };
  const g = await generateGuide('example', { client });
  assert.deepEqual(g.claims.map((c) => c.status), ['documented', 'documented', 'unconfirmed']);
  assert.equal(g.claims[1].text, 'narrower');
  assert.equal(g.second_check.corrections.length, 1);
  assert.deepEqual(g.verdict.evidence, ['c1']);
  assert.equal(g.slug, 'example-app');
  assert.equal(sent[2].input.find((x) => x.call_id === 'f2').is_error, true);
});
test('a request that never answers is given up on', { timeout: 30_000 }, async () => {
  const client = { interactions: { create: () => new Promise(() => {}) } };
  await assert.rejects(generateGuide('example', { client, callTimeout: 50 }), /overloaded/);
});
test('moves to the next model when one runs out for the day', async () => {
  const tried = [];
  const client = { interactions: { create: async ({ model }) => {
    tried.push(model);
    if (tried.length === 1) throw Object.assign(new Error('requests per day limit exceeded'), { status: 429 });
    return { id: 'x', output_text: JSON.stringify({ found: false }) };
  } } };
  await assert.rejects(generateGuide('example', { client }), /identify/);
  assert.equal(new Set(tried).size, 2);
});
test('a used-up daily allowance fails at once instead of retrying', async () => {
  let calls = 0;
  const client = { interactions: { create: async () => { calls++; throw Object.assign(new Error('Generate content requests per day limit exceeded on Free Tier'), { status: 429 }); } } };
  await assert.rejects(generateGuide('example', { client }), /allowance for today/);
  assert.ok(calls <= 3);
});
test('a run that starts on Gemini carries its conversation over to Nebius', async () => {
  const sent = [];
  const client = { interactions: { create: async () => {
    if (sent.length || client.used) throw Object.assign(new Error('requests per day limit exceeded'), { status: 429 });
    client.used = true;
    return { id: 'g1', output_text: JSON.stringify({ found: true, name: 'Example App', website: 'https://example.com', official_domains: ['example.com'], start_urls: ['https://example.com/'], note: '' }) };
  } } };
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    const message = sent.length === 1 ? { content: '', tool_calls: [{ id: 't1', type: 'function', function: { name: 'open_page', arguments: '{"url":"https://example.com/"}' } }] } : sent.length === 2 ? { content: 'my notes' } : { content: 'not json' };
    return new Response(JSON.stringify({ choices: [{ message }], usage: { prompt_tokens: 5, completion_tokens: 2 } }));
  };
  await assert.rejects(generateGuide('example', { client, fetcher, models: ['gemini-x', 'nebius:org/GLM-5.3'], budget: { reserve: async () => async () => 0 } }), /overloaded/);
  assert.equal(sent[0].model, 'org/GLM-5.3');
  assert.deepEqual(sent[1].messages.slice(-2).map((m) => m.role), ['assistant', 'tool']);
  assert.ok(sent[2].messages.some((m) => m.content === 'my notes'));
  assert.match(sent[2].messages.at(-1).content, /Reply with JSON only/);
});
test('reads JSON wrapped in reasoning or code fences', () => assert.deepEqual(parseJson('<think>{x}</think>```json\n{"a":1}\n```'), { a: 1 }));
test('unexpected values from the model are put right', () => {
  const g = tidyDraft({ verdict: { difficulty: 'tricky', individual: 'yes' }, stages: [{ stage: 'just_me', access: 'open' }, { stage: 'x', access: 'maybe' }, { stage: 'go public', access: 'gated' }], steps: [{ who: 'human', phase: 'test' }] });
  assert.deepEqual(g.stages.map((s) => s.stage), ['just_me', 'test_users', 'public']);
  assert.equal(g.stages[1].access, 'unknown');
  assert.equal(g.steps[0].who, 'together');
});
test('a templated sign-in address is not tested', async () => assert.equal(await probeAuthorize('https://{shop}.myshopify.com/admin/oauth/authorize'), null));
test('a shared docs host counts as official only when the provider links to it', async () => {
  const docs = { url: 'https://acme.readme.io/docs/oauth', links: [] };
  const link = [{ url: 'https://acme.readme.io/docs/start', label: 'Docs' }];
  const none = async () => ({ ok: false });
  const home = { url: 'https://acme.com/', links: [] };
  assert.deepEqual(await confirmDocHosts([docs, { ...home, links: link }], ['acme.com'], none), ['acme.readme.io']);
  assert.deepEqual(await confirmDocHosts([docs, home], ['acme.com'], none), []);
  assert.deepEqual(await confirmDocHosts([docs, { url: 'https://community.acme.com/t/1', links: link }], ['acme.com'], none), [], 'a forum post is not proof');
  assert.deepEqual(await confirmDocHosts([{ url: 'https://other.readme.io/x', links: [] }, { ...home, links: [{ url: 'https://other.readme.io/x', label: 'x' }] }], ['acme.com'], none), [], 'the name must match');
  const hop = { ...home, links: [{ url: 'https://acme.com/docs/api', label: 'API' }] };
  assert.deepEqual(await confirmDocHosts([docs, hop], ['acme.com'], async (url) => ({ ok: true, url, links: url.endsWith('/docs/api') ? link : [] })), ['acme.readme.io']);
});
