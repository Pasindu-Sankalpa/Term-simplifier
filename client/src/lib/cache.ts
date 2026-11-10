// In-memory caches so switching between conversations is instant.
import type { ConversationDetail } from '@shared/types';
import type { Store } from '@/storage/types';

const details = new Map<string, ConversationDetail>();
const pdfs = new Map<string, Promise<Blob>>();
export const scrollPositions = new Map<string, number>();

const key = (store: Store, id: string) => `${store.id}:${id}`;

/** Drop everything cached for the previous account (on sign-in, sign-out or account switch). */
export function clearCaches() {
  details.clear();
  pdfs.clear();
  scrollPositions.clear();
}

export async function loadDetail(store: Store, id: string, fresh = false): Promise<ConversationDetail | null> {
  const k = key(store, id);
  if (!fresh && details.has(k)) return details.get(k)!;
  const d = await store.getConversation(id);
  if (d) details.set(k, d);
  return d;
}

export const peekDetail = (store: Store, id: string) => details.get(key(store, id)) ?? null;
export const putDetail = (store: Store, d: ConversationDetail) => details.set(key(store, d.id), d);

export function loadPdf(store: Store, id: string): Promise<Blob> {
  const k = key(store, id);
  if (!pdfs.has(k)) {
    const p = store.getPdf(id);
    p.catch(() => pdfs.delete(k));
    pdfs.set(k, p);
  }
  return pdfs.get(k)!;
}
