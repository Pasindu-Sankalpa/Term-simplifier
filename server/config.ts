// Loads config.jsonc (+ optional git-ignored config.local.jsonc) and .env from the project root.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import type { ModelOption, PublicConfig, SortMode, Theme } from '../shared/types';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Which HTTP API a model entry speaks. */
export type ModelApi = 'ollama' | 'openai' | 'anthropic' | 'vertex';
const MODEL_APIS: ModelApi[] = ['ollama', 'openai', 'anthropic', 'vertex'];

/** One entry under model.providers in config.jsonc. Its API key is never here: it's read from .env. */
interface ProviderConfig {
  type?: ModelApi; // guessed from the entry's name / baseUrl when missing
  baseUrl?: string; // required except for Vertex AI, whose endpoint comes from "location"
  model: string;
  projectId?: string; // Vertex AI: Google Cloud project ID
  location?: string; // Vertex AI: "global" (default) or a region such as "us-central1"
  apiKeyEnv?: string; // .env variable holding the key; default <ENTRY NAME>_API_KEY
  temperature?: number | null;
  maxTokens?: number;
  contextWindow?: number;
}

export interface AppConfig {
  app: { name: string; defaultTheme: Theme };
  server: { port: number; maxUploadMB: number; uploadDir: string; sessionSecret: string };
  google: { sessionDays: number };
  mongodb: { dbName: string; connectTimeoutMs: number; retrySeconds: number }; // the URI is MONGODB_URI in .env
  model: { provider: string; timeoutMs: number; providers: Record<string, ProviderConfig> };
  analysis: { skillFile: string; chunkChars: number; maxChunks: number; concurrency: number; maxFindingsPerChunk: number; topFindings: number };
  chat: { passageChars: number; topK: number; historyTurns: number };
  ui: { logoUrlTemplate: string; homePageSize: number; defaultSort: SortMode; sidebarWidth: number; documentPanelWidth: number };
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

// .env holds GOOGLE_CLIENT_ID, MONGODB_URI and the model API keys (ENV_FILE points to another file).
// Real environment variables win over it. The file is read again whenever it changes, so keys and
// MONGODB_URI added while the server is running are picked up without a restart.
const envFile = path.resolve(ROOT, process.env.ENV_FILE || '.env');
const fromEnvironment = new Set(Object.keys(process.env));
const fromFile = new Set<string>();
let envStamp = Number.NaN;

/** Re-reads .env if it changed since the last call (cheap: one stat). */
export function refreshEnv() {
  let stamp = -1;
  try {
    stamp = fs.statSync(envFile).mtimeMs;
  } catch {
    /* no .env */
  }
  if (stamp === envStamp) return;
  envStamp = stamp;
  let values: NodeJS.Dict<string> = {};
  try {
    if (stamp >= 0) values = parseEnv(fs.readFileSync(envFile, 'utf8'));
  } catch (err) {
    console.warn(`  [config] could not read ${envFile}: ${(err as Error).message}`);
  }
  for (const key of [...fromFile]) {
    if (!(key in values)) {
      delete process.env[key];
      fromFile.delete(key);
    }
  }
  for (const [key, value] of Object.entries(values)) {
    if (fromEnvironment.has(key) || value === undefined) continue;
    process.env[key] = value;
    fromFile.add(key);
  }
}
refreshEnv();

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
  if (!['dark', 'light', 'system'].includes(cfg.app.defaultTheme)) cfg.app.defaultTheme = 'dark';
  const pct = (v: unknown, fallback: number, min: number, max: number) => (Number(v) >= min && Number(v) <= max ? Number(v) : fallback);
  cfg.ui.sidebarWidth = pct(cfg.ui.sidebarWidth, 17.5, 5, 50);
  cfg.ui.documentPanelWidth = pct(cfg.ui.documentPanelWidth, 41.25, 15, 80);
  const mongo = cfg.mongodb as AppConfig['mongodb'] & { uri?: unknown };
  if (mongo.uri) console.warn('  [config] mongodb.uri is no longer read. Put it in .env as MONGODB_URI.');
  delete mongo.uri;
  const retry = Number(cfg.mongodb.retrySeconds);
  cfg.mongodb.retrySeconds = Number.isFinite(retry) && retry >= 0 ? retry : 60;

  // Every well-formed entry under model.providers becomes a choice in Settings → AI model.
  const providers: Record<string, ProviderConfig> = {};
  for (const [id, raw] of Object.entries(cfg.model?.providers ?? {})) {
    const p = raw as ProviderConfig & { apiKey?: unknown };
    if (!p || typeof p !== 'object' || typeof p.model !== 'string' || !p.model.trim()) {
      console.warn(`  [config] model.providers.${id} is skipped: it needs a "model".`);
      continue;
    }
    if (p.type && !MODEL_APIS.includes(p.type)) {
      console.warn(`  [config] model.providers.${id}.type must be "ollama", "openai", "anthropic" or "vertex"; guessing it instead.`);
      delete p.type;
    }
    if (apiOf(id, p) !== 'vertex' && typeof p.baseUrl !== 'string') {
      console.warn(`  [config] model.providers.${id} is skipped: it needs a "baseUrl".`);
      continue;
    }
    if (p.apiKey) console.warn(`  [config] model.providers.${id}.apiKey is no longer read. Put the key in .env as ${keyEnvOf(id, p)}.`);
    delete p.apiKey;
    providers[id] = p;
  }
  const ids = Object.keys(providers);
  if (!ids.length) throw new Error('config.jsonc: model.providers needs at least one entry with a "model" (and a "baseUrl", except for Vertex AI).');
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
  baseUrl: string; // for Vertex AI, the endpoint for "location" unless baseUrl overrides it
  projectId: string;
  location: string;
  keyEnv: string;
  apiKey: string; // '' when not set in .env
}

/** Which API an entry speaks: its "type", else a guess from its name and baseUrl. (A declaration, so load() can use it.) */
function apiOf(id: string, p: ProviderConfig): ModelApi {
  if (p.type) return p.type;
  const url = p.baseUrl ?? '';
  if (/vertex/i.test(id) || /aiplatform\.googleapis\.com/i.test(url)) return 'vertex';
  if (/anthropic|claude/i.test(id) || /anthropic\.com/i.test(url)) return 'anthropic';
  if (/ollama/i.test(id) || /:11434\b/.test(url)) return 'ollama';
  return 'openai';
}

/** Vertex AI endpoint: the global host, or the regional one for any other location. */
const vertexHost = (location: string) => (location === 'global' ? 'https://aiplatform.googleapis.com' : `https://${location}-aiplatform.googleapis.com`);

const isLocalUrl = (url: string) => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(url);

/** The model entry to use: `id` when it exists in config.jsonc, otherwise the default (model.provider). */
export function resolveModel(id?: string | null): ResolvedModel {
  refreshEnv();
  const key = id && config.model.providers[id] ? id : config.model.provider;
  const p = config.model.providers[key];
  const type = apiOf(key, p);
  const location = p.location?.trim() || 'global';
  const keyEnv = keyEnvOf(key, p);
  return {
    ...p,
    id: key,
    type,
    baseUrl: p.baseUrl?.trim() || (type === 'vertex' ? vertexHost(location) : ''),
    projectId: p.projectId?.trim() ?? '',
    location,
    keyEnv,
    apiKey: (process.env[keyEnv] ?? '').trim(),
  };
}

/** Hosted APIs need a key; Ollama and OpenAI-compatible servers on this machine (LM Studio, vLLM) don't. */
export const needsApiKey = (m: ResolvedModel) => m.type === 'anthropic' || (m.type === 'openai' && !isLocalUrl(m.baseUrl));

/**
 * What an entry still needs before it can run, or null when it's ready. Checked when the model is
 * used (the error then shows in the app), never when it's picked in Settings.
 */
export function missingSetting(m: ResolvedModel): { what: string; where: string } | null {
  if (m.type === 'vertex') return m.projectId ? null : { what: 'a Google Cloud project ID', where: `model.providers.${m.id}.projectId in config.jsonc` };
  if (needsApiKey(m) && !m.apiKey) return { what: 'an API key', where: `${m.keyEnv} in .env` };
  return null;
}

/** Every model entry in config.jsonc, for the Settings dropdown. All of them can be picked. */
export function modelOptions(): ModelOption[] {
  return Object.keys(config.model.providers).map((id) => ({ id, model: config.model.providers[id].model }));
}

/**
 * The MongoDB username shown in the cloud popup: MONGODB_USERNAME from .env, else the user inside
 * MONGODB_URI (mongodb[+srv]://user:pass@host). Never the password.
 */
export function mongoAccount(): string | null {
  refreshEnv();
  const name = (process.env.MONGODB_USERNAME ?? '').trim();
  if (name) return name;
  const m = (process.env.MONGODB_URI ?? '').trim().match(/^mongodb(?:\+srv)?:\/\/([^:@/]+)(?::[^@/]*)?@/i);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/** MongoDB connection string, from .env (MONGODB_USERNAME / MONGODB_PASSWORD there are for reference only). */
export const mongoUri = () => {
  refreshEnv();
  return (process.env.MONGODB_URI ?? '').trim();
};

/** Google's OAuth client ID for this app, from .env. It's public (Google shows it to every visitor's browser), so no secret is involved. */
export const googleClientId = () => {
  refreshEnv();
  return (process.env.GOOGLE_CLIENT_ID ?? '').trim();
};
export const googleEnabled = () => Boolean(googleClientId());

export const resolvePath = (p: string) => path.resolve(ROOT, p);

export function publicConfig(): PublicConfig {
  return {
    appName: config.app.name,
    defaultTheme: config.app.defaultTheme,
    googleEnabled: googleEnabled(),
    googleClientId: googleClientId() || null,
    mongoConfigured: Boolean(mongoUri()),
    cloudRetrySeconds: config.mongodb.retrySeconds,
    maxUploadMB: config.server.maxUploadMB,
    models: modelOptions(),
    defaultModel: config.model.provider,
    ui: { homePageSize: config.ui.homePageSize, defaultSort: config.ui.defaultSort, sidebarWidth: config.ui.sidebarWidth, documentPanelWidth: config.ui.documentPanelWidth },
  };
}
