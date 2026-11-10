// Thin fetch helpers for the server API.
import type { AnalysisResult, AnalyzeEvent, ChatRequest, ChatResponse, PublicConfig, SessionInfo } from '@shared/types';

export class ApiError extends Error {
  constructor(message: string, public status: number, public cloudUnavailable = false) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
/** Called when the server says the sign-in session is gone (expired cookie) during a cloud request. */
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);
export const notifyUnauthorized = () => onUnauthorized?.();

export async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = init.body && !(init.body instanceof FormData) ? { 'content-type': 'application/json', ...init.headers } : init.headers;
  const res = await fetch(url, { credentials: 'same-origin', ...init, headers });
  if (res.status === 401 && url.startsWith('/api/cloud')) notifyUnauthorized();
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(data?.error ?? `Request failed (${res.status})`, res.status, Boolean(data?.cloudUnavailable));
  return data as T;
}

export const getConfig = () => api<PublicConfig>('/api/config');
export const getSession = () => api<SessionInfo>('/api/auth/me');
export const retryCloud = () => api<SessionInfo>('/api/auth/retry', { method: 'POST' });
export const googleSignIn = (accessToken: string) => api<{ ok: true }>('/api/auth/google', { method: 'POST', body: JSON.stringify({ accessToken }) });
export const signOut = () => api('/api/auth/logout', { method: 'POST' });
export const askQuestion = (body: ChatRequest) => api<ChatResponse>('/api/chat', { method: 'POST', body: JSON.stringify(body) });

export type AnalyzeProgress = AnalyzeEvent | { type: 'upload'; progress: number };

/**
 * Uploads a PDF and follows the NDJSON progress stream.
 * Uses XHR (not fetch) to get upload progress and read the stream incrementally.
 */
export function analyzePdf(file: File, model: string | null, onEvent: (e: AnalyzeProgress) => void): { promise: Promise<AnalysisResult>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<AnalysisResult>((resolve, reject) => {
    let seen = 0;
    let result: AnalysisResult | null = null;
    let error: string | null = null;
    const drain = () => {
      const text = xhr.responseText;
      let nl: number;
      while ((nl = text.indexOf('\n', seen)) >= 0) {
        const line = text.slice(seen, nl).trim();
        seen = nl + 1;
        if (!line) continue;
        try {
          const e = JSON.parse(line) as AnalyzeEvent;
          if (e.type === 'result') result = e.result;
          else if (e.type === 'error') error = e.error;
          onEvent(e);
        } catch {
          /* ignore malformed line */
        }
      }
    };
    xhr.open('POST', '/api/analyze');
    xhr.upload.onprogress = (e) => e.lengthComputable && onEvent({ type: 'upload', progress: e.loaded / e.total });
    xhr.onprogress = drain;
    xhr.onload = () => {
      drain();
      if (result) resolve(result);
      else reject(new Error(error ?? `Analysis failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error('Network error — is the server running?'));
    xhr.onabort = () => reject(new Error('Analysis cancelled.'));
    const form = new FormData();
    if (model) form.append('model', model); // before the file, so the server has it as soon as the upload ends
    form.append('file', file);
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}
