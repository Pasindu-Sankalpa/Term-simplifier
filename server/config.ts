// Loads config.jsonc (+ optional git-ignored config.local.jsonc) and .env from the project root.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ModelOption, PublicConfig, SortMode, Theme } from '../shared/types';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Which HTTP API a model entry speaks. */
export type ModelApi = 'ollama' | 'openai' | 'anthropic';

/** One entry under model.providers in config.jsonc. Its API key is never here: it's read from .env. */
interface ProviderConfig {
  type?: ModelApi; // guessed from the entry's name / baseUrl when missing
  baseUrl: string;
  model: string;
  apiKeyEnv?: string; // .env variable holding the key; default <ENTRY NAME>_API_KEY
  temperature?: number | null;
  maxTokens?: number;
  contextWindow?: number;
}

export interface AppConfig {
  app: { name: string; defaultTheme: Theme };
  server: { port: number; maxUploadMB: number; uploadDir: string; sessionSecret: string };
  google: { sessionDays: number };
  mongodb: { uri: string; dbName: string; connectTimeoutMs: number; retrySeconds: number };
  model: { provider: string; timeoutMs: number; providers: Record<string, ProviderConfig> };
  analysis: { skillFile: string; chunkChars: number; maxChunks: number; concurrency: number; maxFindingsPerChunk: number; topFindings: number };
  chat: { passageChars: number; topK: number; historyTurns: number };
  ui: { logoUrlTemplate: string; homePageSize: number; defaultSort: SortMode };
}

/** Strip // and /* *\/ comments and trailing commas, leaving string contents untouched. */
function parseJsonc(src: string): unknown {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"') j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && src[i + 1] === '*') {
      i = src.indexOf('*/', i + 2) + 1;
      if (i === 0) break;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

function deepMerge<T>(base: T, over: unknown): T {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return (over ?? base) as T;
  const res: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) res[k] = deepMerge(res[k], v);
  return res as T;
}

// .env holds GOOGLE_CLIENT_ID and the model API keys. Real environment variables win over it.
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

function load(): AppConfig {
  const read = (f: string) => parseJsonc(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  let cfg = read('config.jsonc') as AppConfig;
  if (fs.existsSync(path.join(ROOT, 'config.local.jsonc'))) cfg = deepMerge(cfg, read('config.local.jsonc'));
  if (process.env.PORT) cfg.server.port = Number(process.env.PORT);
  const g = (cfg.google ?? {}) as Record<string, unknown>;
  if (g.clientId || g.clientSecret || g.redirectUri) {
    console.warn('  [config] google.clientId / clientSecret / redirectUri are no longer used. Put the client ID in .env as GOOGLE_CLIENT_ID.');
  }
  cfg.google = { sessionDays: Number(g.sessionDays) > 0 ? Number(g.sessionDays) : 7 };
  if (!['manual', 'alphabetical', 'updated'].includes(cfg.ui.defaultSort)) cfg.ui.defaultSort = 'updated';
  const retry = Number(cfg.mongodb.retrySeconds);
  cfg.mongodb.retrySeconds = Number.isFinite(retry) && retry >= 0 ? retry : 60;

  // Every well-formed entry under model.providers becomes a choice in Settings → AI model.
  const providers: Record<string, ProviderConfig> = {};
  for (const [id, raw] of Object.entries(cfg.model?.providers ?? {})) {
    const p = raw as ProviderConfig & { apiKey?: unknown };
    if (!p || typeof p !== 'object' || typeof p.model !== 'string' || !p.model.trim() || typeof p.baseUrl !== 'string') {
      console.warn(`  [config] model.providers.${id} is skipped: it needs a "baseUrl" and a "model".`);
      continue;
    }
    if (p.apiKey) console.warn(`  [config] model.providers.${id}.apiKey is no longer read. Put the key in .env as ${keyEnvOf(id, p)}.`);
    delete p.apiKey;
    if (p.type && !['ollama', 'openai', 'anthropic'].includes(p.type)) {
      console.warn(`  [config] model.providers.${id}.type must be "ollama", "openai" or "anthropic"; guessing it instead.`);
      delete p.type;
    }
    providers[id] = p;
  }
  const ids = Object.keys(providers);
  if (!ids.length) throw new Error('config.jsonc: model.providers needs at least one entry with a "baseUrl" and a "model".');
  if (!providers[cfg.model.provider]) {
    console.warn(`  [config] model.provider "${cfg.model.provider}" isn't in model.providers; using "${ids[0]}".`);
    cfg.model.provider = ids[0];
  }
  cfg.model.providers = providers;
  return cfg;
}

/** .env variable that holds an entry's API key: "apiKeyEnv", or the entry name as OPENAI_API_KEY, MY_GROQ_API_KEY, … */
function keyEnvOf(id: string, p: Pick<ProviderConfig, 'apiKeyEnv'>) {
  return p.apiKeyEnv?.trim() || `${id.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`;
}

export const config = load();

export interface ResolvedModel extends ProviderConfig {
  id: string; // the entry's name in model.providers ("ollama", "openai", …)
  type: ModelApi;
  keyEnv: string;
  apiKey: string; // '' when not set in .env
}

const apiOf = (id: string, p: ProviderConfig): ModelApi =>
  p.type ?? (/anthropic|claude/i.test(id) || /anthropic\.com/i.test(p.baseUrl) ? 'anthropic' : /ollama/i.test(id) || /:11434\b/.test(p.baseUrl) ? 'ollama' : 'openai');

const isLocalUrl = (url: string) => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(url);

/** The model entry to use: `id` when it exists in config.jsonc, otherwise the default (model.provider). */
export function resolveModel(id?: string | null): ResolvedModel {
  const key = id && config.model.providers[id] ? id : config.model.provider;
  const p = config.model.providers[key];
  const keyEnv = keyEnvOf(key, p);
  return { ...p, id: key, type: apiOf(key, p), keyEnv, apiKey: (process.env[keyEnv] ?? '').trim() };
}

/** Hosted APIs need a key; Ollama and OpenAI-compatible servers on this machine (LM Studio, vLLM) don't. */
export const needsApiKey = (m: ResolvedModel) => m.type === 'anthropic' || (m.type === 'openai' && !isLocalUrl(m.baseUrl));

/** Every model entry in config.jsonc, for the Settings dropdown. */
export function modelOptions(): ModelOption[] {
  return Object.keys(config.model.providers).map((id) => {
    const m = resolveModel(id);
    return { id, model: m.model, missingKey: needsApiKey(m) && !m.apiKey ? m.keyEnv : null };
  });
}

/** Google's OAuth client ID for this app, from .env. It's public (Google shows it to every visitor's browser), so no secret is involved. */
export const googleClientId = () => (process.env.GOOGLE_CLIENT_ID ?? '').trim();
export const googleEnabled = () => Boolean(googleClientId());

export const resolvePath = (p: string) => path.resolve(ROOT, p);

export function publicConfig(): PublicConfig {
  return {
    appName: config.app.name,
    defaultTheme: config.app.defaultTheme,
    googleEnabled: googleEnabled(),
    googleClientId: googleClientId() || null,
    mongoConfigured: Boolean(config.mongodb.uri),
    cloudRetrySeconds: config.mongodb.retrySeconds,
    maxUploadMB: config.server.maxUploadMB,
    models: modelOptions(),
    defaultModel: config.model.provider,
    ui: { homePageSize: config.ui.homePageSize, defaultSort: config.ui.defaultSort },
  };
}
