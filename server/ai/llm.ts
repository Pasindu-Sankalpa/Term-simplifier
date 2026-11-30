// Minimal provider-agnostic LLM client (Ollama, OpenAI-compatible, Anthropic) using fetch.
//
// Which model answers is decided per request: routes wrap their work in withModel(<entry name>),
// and every complete() call inside uses that entry from config.jsonc → model.providers.
import { AsyncLocalStorage } from 'node:async_hooks';
import { GoogleAuth } from 'google-auth-library';
import { config, missingSetting, resolveModel, type ResolvedModel } from '../config';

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

let googleCloud: GoogleAuth | null = null;

/** Vertex AI signs in with Google Cloud Application Default Credentials (gcloud login or a service account key). */
async function vertexToken(m: ResolvedModel): Promise<string> {
  googleCloud ??= new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  try {
    const token = await googleCloud.getAccessToken();
    if (!token) throw new Error('no access token was returned');
    return token;
  } catch (err) {
    throw new Error(
      `Couldn't get Google Cloud credentials for the ${m.id} model (${(err as Error).message}). ` +
        'Run "gcloud auth application-default login", or set GOOGLE_APPLICATION_CREDENTIALS in .env to a service account key file.',
    );
  }
}

export async function complete({ system, messages, json }: CompleteOptions): Promise<string> {
  const m = resolveModel(chosenModel.getStore());
  const missing = missingSetting(m);
  if (missing) throw new Error(`The ${m.id} model needs ${missing.what}. Set ${missing.where}, or pick another model in Settings.`);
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
    case 'vertex': {
      const url = `${base}/v1/projects/${encodeURIComponent(m.projectId)}/locations/${encodeURIComponent(m.location)}/publishers/google/models/${encodeURIComponent(m.model)}:generateContent`;
      const generationConfig: Record<string, unknown> = { maxOutputTokens: m.maxTokens ?? 8192 };
      if (m.temperature != null) generationConfig.temperature = m.temperature;
      if (json) generationConfig.responseMimeType = 'application/json';
      const data = await post(m, url, {
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((x) => ({ role: x.role === 'assistant' ? 'model' : 'user', parts: [{ text: x.content }] })),
        generationConfig,
      }, { authorization: `Bearer ${await vertexToken(m)}` });
      const candidate = data.candidates?.[0];
      const text = (candidate?.content?.parts ?? [])
        .filter((p: { text?: string; thought?: boolean }) => typeof p.text === 'string' && !p.thought)
        .map((p: { text: string }) => p.text)
        .join('');
      if (!text) throw new Error(`Vertex AI returned no text (${candidate?.finishReason ?? data.promptFeedback?.blockReason ?? 'no candidates'}).`);
      return text;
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
