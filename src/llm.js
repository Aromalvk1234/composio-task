// One interface over several AI providers, so a run can move to another when one is used up or
// overloaded. It keeps its own copy of the conversation, because no provider can see another's.
import { GoogleGenAI } from '@google/genai';
import { BudgetError, createBudget } from './budget.js';
import { config } from './config.js';

const CHAT = {
  nebius: { url: 'https://api.tokenfactory.nebius.com/v1/chat/completions', key: () => config.nebiusKey },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', key: () => config.openrouterKey },
};
// "nebius:org/model" names a chat provider. A name without a prefix is a Gemini model.
export const parseModel = (spec) => { const m = spec.match(/^(nebius|openrouter):(.+)$/); return m ? { provider: m[1], model: m[2] } : { provider: 'gemini', model: spec }; };

export const dailyLimit = (e) => /per day|per-day|PerDay|insufficient (funds|balance|credit)/i.test(String(e.message || e)) || e.status === 402;
const restingUntil = new Map();

const toMessages = (input) => (typeof input === 'string'
  ? [{ role: 'user', content: input }]
  : input.map((x) => ({ role: 'tool', tool_call_id: x.call_id, content: x.result.map((r) => r.text).join('\n') })));
const flatten = (messages) => messages.map((m) => `[${m.role}]\n${m.content || ''}${m.tool_calls ? `\nCalled: ${JSON.stringify(m.tool_calls.map((c) => c.function))}` : ''}`).join('\n\n');

export function parseJson(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const from = t.indexOf('{');
  return JSON.parse(t.slice(from, t.lastIndexOf('}') + 1));
}

async function chat({ provider, model }, messages, params, signal, fetcher, budget) {
  const schema = params.response_format?.schema;
  const body = {
    model,
    max_tokens: 40_000,
    messages: [{ role: 'system', content: params.system_instruction }, ...messages],
    ...(params.tools && { tools: params.tools.map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } })) }),
  };
  if (provider === 'nebius' && params.generation_config?.thinking_level === 'low') body.reasoning_effort = 'low';
  if (schema) {
    // Only some models can be held to a schema. The rest are asked, and the reply is checked below.
    if (provider === 'openrouter' || /GLM-5\.4|gpt-oss/i.test(model)) body.response_format = { type: 'json_schema', json_schema: { name: 'reply', schema } };
    const last = body.messages.at(-1);
    body.messages[body.messages.length - 1] = { ...last, content: `${last.content}\n\nReply with JSON only, following this schema:\n${JSON.stringify(schema)}` };
  }
  const payload = JSON.stringify(body);
  // OpenRouter is only used for its free models, so anything else there is refused.
  if (provider === 'openrouter' && !model.endsWith(':free')) throw new BudgetError('Only free OpenRouter models are allowed');
  const settle = provider === 'nebius' ? await budget.reserve(model, payload.length, body.max_tokens) : null;
  if (signal.aborted) throw new Error('AI service timeout');
  const res = await fetcher(CHAT[provider].url, { method: 'POST', signal, headers: { authorization: `Bearer ${CHAT[provider].key()}`, 'content-type': 'application/json' }, body: payload });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(text.slice(0, 600) || `HTTP ${res.status}`), { status: res.status });
  const j = JSON.parse(text);
  const cost = settle ? await settle(j.usage || {}) : 0;
  const m = j.choices?.[0]?.message;
  if (!m) throw Object.assign(new Error(j.error?.message || 'Empty reply'), { status: j.error?.code || 502 });
  if (schema) try { parseJson(m.content); } catch { throw Object.assign(new Error('Reply was not valid JSON'), { status: 502 }); }
  const calls = (m.tool_calls || []).map((c) => { let args = {}; try { args = JSON.parse(c.function.arguments || '{}'); } catch { /* the tool reports the missing argument */ } return { type: 'function_call', id: c.id, name: c.function.name, arguments: args }; });
  const u = j.usage || {};
  return { cost, output_text: m.content || '', steps: calls, usage: { total_input_tokens: u.prompt_tokens, total_cached_tokens: u.prompt_tokens_details?.cached_tokens, total_output_tokens: u.completion_tokens } };
}

export function createSession({ client, fetcher = fetch, models = config.models, system, timeout, say = () => {}, budget = createBudget() }) {
  const transcripts = new Map();
  const geminiIds = new Map();
  const usage = { input: 0, cached: 0, output: 0, calls: 0, usd: 0 };
  const used = {};
  let gemini = client;
  let n = 0;

  async function ask({ previous_interaction_id: prev, input, ...params }) {
    const messages = [...(transcripts.get(prev) || []), ...toMessages(input)];
    const full = { system_instruction: system, ...params };
    let last;
    for (const spec of models) {
      if ((restingUntil.get(spec) || 0) > Date.now()) continue;
      const target = parseModel(spec);
      const limit = timeout || (target.provider === 'gemini' ? 120_000 : 300_000);
      for (let attempt = 1; attempt <= 2; attempt++) {
        const abort = new AbortController();
        let timer;
        try {
          const call = target.provider === 'gemini'
            ? (gemini ??= new GoogleGenAI({ apiKey: config.geminiKey })).interactions.create({
              model: target.model, ...full,
              ...(!prev ? { input } : geminiIds.has(prev) ? { previous_interaction_id: geminiIds.get(prev), input } : { input: `The conversation so far:\n\n${flatten(messages)}\n\nContinue from here.` }),
            }, { maxRetries: 0 })
            : chat(target, messages, full, abort.signal, fetcher, budget);
          const r = await Promise.race([call, new Promise((_, no) => { timer = setTimeout(() => { abort.abort(); no(new Error('AI service timeout')); }, limit); })]);
          const u = r.usage || {};
          usage.calls++;
          usage.usd = Math.round((usage.usd + (r.cost || 0)) * 1e5) / 1e5;
          usage.input += (u.total_input_tokens || 0) + (u.total_tool_use_tokens || 0);
          usage.cached += u.total_cached_tokens || 0;
          usage.output += (u.total_output_tokens || 0) + (u.total_thought_tokens || 0);
          used[spec] = (used[spec] || 0) + 1;
          const id = `turn-${++n}`;
          const calls = (r.steps || []).filter((s) => s.type === 'function_call');
          transcripts.set(id, [...messages, { role: 'assistant', content: r.output_text || '', ...(calls.length && { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments || {}) } })) }) }]);
          if (target.provider === 'gemini' && r.id) geminiIds.set(id, r.id);
          return { ...r, id, calls };
        } catch (e) {
          last = e;
          const text = String(e.message);
          const slow = /AI service timeout/.test(text);
          if (e instanceof BudgetError) { console.error(e.message); break; }
          if (dailyLimit(e)) { restingUntil.set(spec, Date.now() + 3_600_000); break; }
          const temporary = e.status === 429 || e.status >= 500 || slow || /fetch failed|ECONNRESET|timeout/i.test(text);
          if (!temporary) { restingUntil.set(spec, Date.now() + 600_000); console.error(`${spec}: ${text.slice(0, 300)}`); break; }
          const wait = Number(text.match(/retry in ([\d.]+)s/i)?.[1]) || 4;
          // A model that is struggling is left alone for a while, so later steps don't wait on it again.
          if (attempt === 2 || slow || wait > 40) { restingUntil.set(spec, Date.now() + 600_000); break; }
          say('wait', `The AI service is busy. Trying again in ${Math.ceil(wait)} seconds`);
          await new Promise((ok) => setTimeout(ok, wait * 1000));
        } finally { clearTimeout(timer); }
      }
      say('wait', `${target.model.split('/').pop()} isn’t available right now. Moving to another model`);
    }
    throw (last instanceof BudgetError ? null : last) || new Error('requests per day limit exceeded');
  }
  return { ask, usage, used };
}
export const resetModels = () => restingUntil.clear();
