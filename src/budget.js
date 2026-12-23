// A hard stop on paid AI spending. Providers such as Nebius only send alerts and then charge the
// card on file, so the limit has to live here. The most a request could cost is set aside before
// it is sent, and the unused part is returned afterwards. If a request fails, nothing is returned,
// because it may still have been billed.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, config } from './config.js';
import { durable, redis } from './store.js';

// Dollars per million tokens, input then output, without cache discounts. A paid model that isn't
// listed is refused, because its cost can't be limited.
const PRICES = [
  [/glm-5\.3-flash/i, 0.15, 0.5], [/glm-5\.[34](?!-flash)/i, 1.4, 4.4], [/deepseek-v4\.1-flash.*-fast/i, 0.6, 2.4], [/deepseek-v4\.1-flash/i, 0.3, 1.2],
  [/deepseek-v4-pro/i, 1.32, 3.96], [/kimi-k3\.1-pro/i, 2, 10], [/qwen3\.8-27b/i, 0.45, 3],
  [/nemotron-3\.5-super-vl/i, 0.3, 0.9], [/gpt-oss-120b/i, 0.15, 0.6],
];
export const priceOf = (model) => { const p = PRICES.find(([re]) => re.test(model)); return p && { input: p[1], output: p[2] }; };

export class BudgetError extends Error {}
const LEDGER = path.join(ROOT, 'data/cache/spend.log');

function fileLedger(file) {
  const total = async () => {
    try { return (await readFile(file, 'utf8')).split('\n').filter(Boolean).reduce((a, x) => a + Number(x), 0); } catch (e) { if (e.code === 'ENOENT') return 0; throw e; }
  };
  return { total, add: async (n) => { await mkdir(path.dirname(file), { recursive: true }); await appendFile(file, `${n}\n`); return total(); } };
}
const redisLedger = {
  add: async (n) => Number(await redis('INCRBYFLOAT', 'spend', String(n))),
  total: async () => Number(await redis('GET', 'spend')) || 0,
};

// Naming a file always uses that file, so tests can't add to the real total.
export function createBudget({ limit = config.budgetUsd, until = config.paidUntil, now = Date.now, file, ledger = durable && !file ? redisLedger : fileLedger(file || LEDGER) } = {}) {
  return {
    total: () => ledger.total(),
    async reserve(model, inputChars, maxOutput) {
      if (until !== 'none' && !(now() < Date.parse(until))) throw new BudgetError(`Paid use ended on ${until || 'an unset date'}`);
      const price = priceOf(model);
      if (!price) throw new BudgetError(`No price is known for ${model}, so its cost can't be limited`);
      // Real text is about four characters per token. Assuming two keeps this on the safe side.
      const most = ((inputChars / 2) * price.input + maxOutput * price.output) / 1e6;
      const after = await ledger.add(most);
      if (!(after <= limit)) {
        await ledger.add(-most);
        throw new BudgetError(`The $${limit} spending limit has been reached`);
      }
      return async (usage) => {
        const actual = ((usage.prompt_tokens || 0) * price.input + (usage.completion_tokens || 0) * price.output) / 1e6;
        if (usage.prompt_tokens) await ledger.add(actual - most);
        return actual;
      };
    },
  };
}
