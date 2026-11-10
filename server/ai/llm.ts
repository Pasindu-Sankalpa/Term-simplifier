// Minimal provider-agnostic LLM client (Ollama, OpenAI-compatible, Anthropic) using fetch.
//
// Which model answers is decided per request: routes wrap their work in withModel(<entry name>),
// and every complete() call inside uses that entry from config.jsonc → model.providers.
import { AsyncLocalStorage } from 'node:async_hooks';
import { config, needsApiKey, resolveModel, type ResolvedModel } from '../config';

export interface ChatMsg { role: 'user' | 'assistant'; content: string }
export interface CompleteOptions { system: string; messages: ChatMsg[]; json?: boolean }

const chosenModel = new AsyncLocalStorage<string | null>();

/** Runs fn with the given model entry (unknown or missing = the configured default). */
export const withModel = <T>(id: string | null, fn: () => Promise<T>): Promise<T> => chosenModel.run(id, fn);

async function post(m: ResolvedModel, url: string, body: unknown, headers: Record<string, string> = {}) {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.model.timeoutMs),
    });
  } catch (err) {
    const reason = (err as Error).name === 'TimeoutError' ? 'timed out' : (err as Error).message;
    throw new Error(`Could not reach the ${m.id} model at ${url} (${reason}). Check model.providers.${m.id} in config.jsonc.`);
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`Model request failed (${res.status}): ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

export async function complete({ system, messages, json }: CompleteOptions): Promise<string> {
  const m = resolveModel(chosenModel.getStore());
  if (needsApiKey(m) && !m.apiKey) throw new Error(`The ${m.id} model needs an API key. Add ${m.keyEnv}=<your key> to .env, or pick another model in Settings.`);
  const base = m.baseUrl.replace(/\/+$/, '');
  const bearer: Record<string, string> = m.apiKey ? { authorization: `Bearer ${m.apiKey}` } : {};

  switch (m.type) {
    case 'ollama': {
      const data = await post(m, `${base}/api/chat`, {
        model: m.model,
        stream: false,
        format: json ? 'json' : undefined,
        messages: [{ role: 'system', content: system }, ...messages],
        options: { temperature: m.temperature ?? 0.1, num_ctx: m.contextWindow ?? 16384 },
      }, bearer);
      return data.message?.content ?? '';
    }
    case 'openai': {
      const body: Record<string, unknown> = {
        model: m.model,
        messages: [{ role: 'system', content: system }, ...messages],
        max_tokens: m.maxTokens ?? 4096,
      };
      if (m.temperature != null) body.temperature = m.temperature;
      if (json) body.response_format = { type: 'json_object' };
      const data = await post(m, `${base}/chat/completions`, body, bearer);
      return data.choices?.[0]?.message?.content ?? '';
    }
    case 'anthropic': {
      const body: Record<string, unknown> = { model: m.model, system, messages, max_tokens: m.maxTokens ?? 4096 };
      if (m.temperature != null) body.temperature = m.temperature;
      const data = await post(m, `${base}/messages`, body, { 'x-api-key': m.apiKey, 'anthropic-version': '2023-06-01' });
      return (data.content ?? []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('');
    }
    default:
      throw new Error(`Unknown model type "${String(m.type)}" for model.providers.${m.id}`);
  }
}

/** Parse a JSON object out of a model reply (tolerates code fences and chatter around it). */
export function parseJsonReply<T>(raw: string): T {
  let s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) s = s.slice(a, b + 1);
  try {
    return JSON.parse(s);
  } catch {
    return JSON.parse(s.replace(/,(\s*[}\]])/g, '$1'));
  }
}

/** Ask for JSON; retry once with a stricter reminder if the reply doesn't parse. */
export async function completeJson<T>(opts: CompleteOptions): Promise<T> {
  const first = await complete({ ...opts, json: true });
  try {
    return parseJsonReply<T>(first);
  } catch {
    const retry = await complete({
      ...opts,
      json: true,
      messages: [...opts.messages, { role: 'assistant', content: first }, { role: 'user', content: 'That was not valid JSON. Reply again with ONLY the JSON object, no other text.' }],
    });
    return parseJsonReply<T>(retry);
  }
}
