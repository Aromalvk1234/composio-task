import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
export const config = {
  geminiKey: env.GEMINI_API_KEY || '',
  nebiusKey: env.NEBIUS_API_KEY || '',
  openrouterKey: env.OPENROUTER_API_KEY || '',
  tavilyKey: env.TAVILY_API_KEY || '',
  redisUrl: env.UPSTASH_REDIS_REST_URL || '',
  redisToken: env.UPSTASH_REDIS_REST_TOKEN || '',
  // Paid providers never spend more than this in total. 0 turns them off.
  budgetUsd: Math.max(0, Number(env.PAID_BUDGET_USD) || 0),
  // Paid providers stop at the start of this day (UTC), for credit that expires. Blank means no paid use; "none" means no end date, leaving only the limit above.
  paidUntil: env.PAID_UNTIL || '',
  dailyLimit: Number(env.DAILY_GENERATION_LIMIT || 20),
  hourlyPerVisitor: Number(env.HOURLY_LIMIT_PER_VISITOR || 6),
  port: Number(env.PORT || 3000),
};
// A free host wipes its disk on restart, which would reset the spending record, so paid models
// are only used there when the record is kept in Redis.
const paidAllowed = config.budgetUsd > 0 && (!env.RENDER || Boolean(config.redisUrl && config.redisToken));

// Tried in order. "nebius:" and "openrouter:" models need their key; plain names are Gemini models.
config.models = (env.AI_MODELS || 'gemini-helium,gemini-3.8-flash,gemini-3.5-flash-lite').split(',').map((m) => m.trim())
  .filter((m) => m && (m.startsWith('nebius:') ? config.nebiusKey && paidAllowed : m.startsWith('openrouter:') ? config.openrouterKey : config.geminiKey));
config.live = config.models.length > 0;
