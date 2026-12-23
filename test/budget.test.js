import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BudgetError, createBudget, priceOf } from '../src/budget.js';
import { createSession, resetModels } from '../src/llm.js';

const M = 'zai-org/GLM-5.3';
const temp = async () => path.join(await mkdtemp(path.join(os.tmpdir(), 'budget-')), 'spend.log');

test('many requests at once never pass the limit, even across restarts', async () => {
  const file = await temp();
  const run = () => createBudget({ until: '2999-01-01', limit: 1, file }).reserve(M, 100_000, 24_000).then(() => 1, (e) => { assert.ok(e instanceof BudgetError); return 0; });
  await Promise.all(Array.from({ length: 30 }, run));
  const spent = await createBudget({ until: '2999-01-01', limit: 1, file }).total();
  assert.ok(spent <= 1, String(spent));
});

test('stops at the limit when requests come one by one', async () => {
  const b = createBudget({ until: '2999-01-01', limit: 1, file: await temp() });
  let ok = 0;
  for (let i = 0; i < 12; i++) ok += await b.reserve(M, 100_000, 24_000).then(() => 1, () => 0);
  assert.equal(ok, 5);
  assert.ok(await b.total() <= 1);
});

test('unused money is returned after a request, but not after a failure', async () => {
  const b = createBudget({ until: '2999-01-01', limit: 5, file: await temp() });
  const settle = await b.reserve(M, 100_000, 24_000);
  await settle({ prompt_tokens: 10_000, completion_tokens: 1000 });
  assert.ok(Math.abs(await b.total() - 0.0184) < 1e-9);
  await b.reserve(M, 100_000, 24_000);
  assert.ok(await b.total() > 0.17);
});

test('no limit set, or an unknown price, means no spending', async () => {
  const file = await temp();
  await assert.rejects(createBudget({ until: '2999-01-01', limit: 0, file }).reserve(M, 10, 10), BudgetError);
  await assert.rejects(createBudget({ until: '2999-01-01', limit: 5, file }).reserve('someone/new-model', 10, 10), BudgetError);
  assert.equal(priceOf('zai-org/GLM-5.3-Flash').input, 0.15);
});

test('at the limit, nothing is sent to Nebius and a free model takes over', async () => {
  resetModels();
  let sent = 0;
  const s = createSession({
    models: ['nebius:zai-org/GLM-5.3', 'gemini-x'],
    budget: createBudget({ until: '2999-01-01', limit: 0.001, file: await temp() }),
    fetcher: async () => { sent++; },
    client: { interactions: { create: async () => ({ id: 'g', output_text: 'ok' }) } },
  });
  assert.equal((await s.ask({ input: 'hello' })).output_text, 'ok');
  assert.equal(sent, 0);
});

test('stops on the cut-off date, and without a date', async () => {
  const file = await temp();
  const at = (day, until = '2026-12-29') => createBudget({ limit: 5, until, file, now: () => Date.parse(day) }).reserve(M, 10, 10);
  await at('2026-12-28T23:59:00Z');
  await assert.rejects(at('2026-12-29T00:00:00Z'), /ended/);
  await assert.rejects(at('2026-12-28', ''), /ended/);
  await at('2030-01-01', 'none');
  await assert.rejects(createBudget({ until: 'none', limit: 0.001, file: await temp() }).reserve(M, 100_000, 24_000), /limit/);
});
