// Global app state: session/cloud status, active storage adapter, conversations, preferences, PDF panel.
//
// Who owns the history on screen:
//   signed out                     → guest browser history
//   signed in + MongoDB connected  → that Google account's cloud history
//   signed in + MongoDB down       → that Google account's own browser space
// Signing in hands the guest history to the account; signing out (or the session expiring)
// hides the account's history and resets the sort order to config.ui.defaultSort.
import { create } from 'zustand';
import type { BoundingBox, CloudStatus, ConversationSummary, Preferences, PublicConfig, PublicUser, SessionInfo, SortMode, Theme } from '@shared/types';
import * as API from '@/lib/api';
import { clearCaches } from '@/lib/cache';
import { broadcastAuth, GoogleSignInError, loadGoogle, onAuthMessage, requestGoogleToken, type AuthMessage } from '@/lib/googleAuth';
import { uid } from '@/lib/utils';
import { CloudStore } from '@/storage/cloud';
import { accountLocalStore, guestStore, preferenceDefaults, setPreferenceDefaults, type LocalStore } from '@/storage/local';
import type { Store } from '@/storage/types';

let initStarted = false;

const SIGNED_OUT: SessionInfo = { user: null, cloud: { connected: false, error: null }, expiresAt: null };
type SessionReason = 'init' | 'signin' | 'signout' | 'retry' | 'expired';

export interface PdfTarget {
  conversationId: string;
  pageNumber: number;
  quote?: string;
  boundingBox?: BoundingBox | null;
  findingId?: string;
  nonce: string; // changes on every click so the same reference can be re-focused
}

interface Toast { id: string; message: string; tone: 'default' | 'success' | 'error' }

interface AppState {
  ready: boolean;
  /** True once we know who is signed in and which storage to read. */
  sessionReady: boolean;
  config: PublicConfig | null;
  user: PublicUser | null;
  sessionExpiresAt: string | null;
  /** busy: connecting now · nextRetryAt: when the next automatic reconnect runs (ms epoch), if any. */
  cloud: CloudStatus & { busy: boolean; syncMessage: string | null; nextRetryAt: number | null };
  /** Google's sign-in window is open. */
  signingIn: boolean;
  store: Store;
  /** Bumped when the visible history changes owner; open conversations are closed. */
  viewEpoch: number;
  conversations: ConversationSummary[];
  conversationsLoading: boolean;
  prefs: Preferences;
  sidebarCollapsed: boolean;
  signInOpen: boolean;
  settingsOpen: boolean;
  pdf: { open: boolean; conversationId: string | null; target: PdfTarget | null };
  toasts: Toast[];

  init(): Promise<void>;
  signIn(): void;
  signOut(): Promise<void>;
  sessionExpired(): Promise<void>;
  /** Try connecting to the database again; `auto` = the background retry (no failure toast). */
  retryCloud(auto?: boolean): Promise<void>;
  loadConversations(): Promise<void>;
  addConversation(c: ConversationSummary): void;
  touchConversation(id: string): void;
  renameConversation(id: string, title: string): Promise<void>;
  deleteConversation(id: string): Promise<void>;
  setSortMode(mode: SortMode): void;
  setManualOrder(ids: string[]): void;
  setTheme(theme: Theme): void;
  /** The theme actually shown: "system" resolved to dark or light. */
  resolvedTheme: 'dark' | 'light';
  infoOpen: boolean;
  setInfoOpen(open: boolean): void;
  /** Picks the AI model (an entry name from config.jsonc → model.providers) for new analyses and chat. */
  setModel(id: string): void;
  /** Re-reads the server's public config, e.g. to pick up models added to config.jsonc. */
  refreshConfig(): Promise<void>;
  /** Saves a dragged panel width (% of the window); null goes back to the config.jsonc default. */
  setPanelWidth(panel: 'sidebar' | 'document', percent: number | null): void;
  toggleSidebar(): void;
  setSignInOpen(open: boolean): void;
  setSettingsOpen(open: boolean): void;
  openPdf(conversationId: string): void;
  openReference(t: Omit<PdfTarget, 'nonce'>): void;
  closePdf(): void;
  toast(message: string, tone?: Toast['tone']): void;
}

const darkScheme = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);

/** "system" → the operating system's current light/dark setting. */
export const resolveTheme = (theme: Theme): 'dark' | 'light' => (theme === 'system' ? (darkScheme()?.matches ? 'dark' : 'light') : theme);

/** Shows a theme; returns what's actually shown. */
function applyTheme(theme: Theme): 'dark' | 'light' {
  const resolved = resolveTheme(theme);
  document.documentElement.classList.toggle('dark', resolved === 'dark');
  return resolved;
}

/** A theme someone picked is remembered in this browser (index.html applies it before the app loads). */
function rememberTheme(theme: Theme) {
  try {
    localStorage.setItem('ts-theme', theme);
  } catch {
    /* ignore */
  }
}

/** The theme picked in this browser, or null to use config.app.defaultTheme. */
const storedTheme = (): Theme | null => {
  try {
    const t = localStorage.getItem('ts-theme');
    return t === 'dark' || t === 'light' || t === 'system' ? t : null;
  } catch {
    return null;
  }
};

/** Runs fn while holding a lock shared by all of this app's tabs (so two tabs never upload the same history). */
async function withTabLock(name: string, fn: () => Promise<void>): Promise<void> {
  if ('locks' in navigator) await navigator.locks.request(name, fn);
  else await fn();
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const useApp = create<AppState>((set, get) => {
  let sessionSeq = 0;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let expiring = false;
  let signInSeq = 0; // the latest click on "Sign in"; older, replaced attempts are ignored

  /** Switches to the right storage for a session and hands browser history to a newly signed-in account. */
  async function applySession(info: SessionInfo, reason: SessionReason) {
    const seq = ++sessionSeq;
    const gid = info.user?.id ?? null;
    const cloud = Boolean(gid && info.cloud.connected);
    const prev = get().store;
    const next: Store = !gid ? guestStore : cloud ? (prev.id === `cloud:${gid}` ? prev : new CloudStore(gid)) : accountLocalStore(gid);
    const switching = prev.id !== next.id;

    if (switching) clearCaches();
    scheduleExpiry(info.expiresAt);
    set((s) => ({
      user: info.user,
      sessionExpiresAt: info.expiresAt,
      cloud: { ...info.cloud, busy: false, syncMessage: null, nextRetryAt: null },
      store: next,
      sessionReady: true,
      ...(switching
        ? { conversations: [], conversationsLoading: true, pdf: { open: false, conversationId: null, target: null }, viewEpoch: s.sessionReady ? s.viewEpoch + 1 : s.viewEpoch }
        : {}),
    }));
    scheduleCloudRetry(Boolean(gid && !cloud));

    if (gid) {
      // Everything analyzed in this browser now belongs to this account.
      await moveHistory(cloud ? [guestStore, accountLocalStore(gid)] : [guestStore], next, cloud);
      guestStore.clearPreferences();
    } else if (reason === 'signout' || reason === 'expired') {
      guestStore.clearPreferences(); // back to config.ui.defaultSort
    }
    if (seq !== sessionSeq) return;

    await get().loadConversations();
    const prefs = await next.getPreferences().catch(() => preferenceDefaults());
    if (seq !== sessionSeq) return;
    const theme = cloud && prefs.theme ? prefs.theme : get().prefs.theme;
    if (cloud && prefs.theme) rememberTheme(theme);
    set({ prefs: { ...prefs, theme }, resolvedTheme: applyTheme(theme) });
  }

  function scheduleExpiry(expiresAt: string | null) {
    clearTimeout(expiryTimer);
    if (!expiresAt) return;
    const at = new Date(expiresAt).getTime();
    expiryTimer = setTimeout(
      () => (at > Date.now() + 1000 ? scheduleExpiry(expiresAt) : void get().sessionExpired()),
      Math.min(Math.max(at - Date.now(), 0), 2_000_000_000), // setTimeout can't wait longer than ~24 days
    );
  }

  /** While signed in without a database connection, reconnect automatically every config.cloudRetrySeconds. */
  function scheduleCloudRetry(needed: boolean) {
    clearTimeout(retryTimer);
    const secs = get().config?.cloudRetrySeconds ?? 60;
    if (!needed || !(secs > 0)) return;
    set((s) => ({ cloud: { ...s.cloud, nextRetryAt: Date.now() + secs * 1000 } }));
    retryTimer = setTimeout(() => void get().retryCloud(true), secs * 1000);
  }

  let moving: Promise<void> = Promise.resolve();
  function moveHistory(sources: LocalStore[], dest: Store, toCloud: boolean) {
    const run = () => withTabLock('ts-move-history', () => doMove(sources, dest, toCloud));
    moving = moving.then(run, run);
    return moving;
  }

  /** Copies each conversation (with its PDF and chat) into dest, then deletes the browser copy. */
  async function doMove(sources: LocalStore[], dest: Store, toCloud: boolean) {
    let moved = 0;
    let failed = 0;
    for (const src of sources) {
      if (src.id === dest.id) continue;
      const list = await src.listConversations().catch(() => []);
      if (!list.length) continue;
      const srcPrefs = await src.getPreferences();
      const idMap = new Map<string, string>();
      let i = 0;
      for (const summary of [...list].reverse()) {
        i++;
        set((s) => ({ cloud: { ...s.cloud, syncMessage: `${toCloud ? 'Saving browser history to the cloud' : 'Adding browser history to your account'} (${i}/${list.length})…` } }));
        try {
          const c = await src.getConversation(summary.id);
          if (!c) continue;
          const file = await src.getPdf(c.id);
          const created = await dest.createConversation({
            analysis: {
              companyName: c.companyName, companyDomain: '', companyLogo: c.companyLogo, documentType: c.documentType,
              documentTitle: c.documentTitle, summary: c.summary, grade: c.grade, score: c.score, findings: c.findings, pages: c.document.pages,
            },
            file,
            fileName: c.document.originalFileName,
            title: c.title,
            messages: c.messages,
            createdAt: c.createdAt,
            updatedAt: c.updatedAt,
          });
          idMap.set(c.id, created.id);
          await src.deleteConversation(c.id);
          moved++;
        } catch (err) {
          failed++;
          console.warn('Could not move conversation', summary.id, err);
        }
      }
      if (srcPrefs.manualConversationOrder.length && idMap.size) {
        const destPrefs = await dest.getPreferences().catch(() => preferenceDefaults());
        const mapped = srcPrefs.manualConversationOrder.map((id) => idMap.get(id)).filter(Boolean) as string[];
        await dest.savePreferences({ manualConversationOrder: [...mapped, ...destPrefs.manualConversationOrder.filter((id) => !mapped.includes(id))] }).catch(() => {});
      }
    }
    set((s) => ({ cloud: { ...s.cloud, syncMessage: null } }));
    if (moved) get().toast(toCloud ? `Saved ${plural(moved, 'conversation')} from this browser to your cloud history.` : `Added ${plural(moved, 'conversation')} from this browser to your account.`, 'success');
    if (failed) get().toast(`${plural(failed, 'conversation')} couldn't be moved. They'll be tried again next time you sign in.`, 'error');
  }

  /** Reads the new session after a successful sign-in (here or in another tab) and switches to that account. */
  async function completeSignIn() {
    set((s) => ({ signingIn: false, signInOpen: false, cloud: { ...s.cloud, busy: true } }));
    const info = await API.getSession().catch(() => null);
    if (!info?.user) {
      set((s) => ({ cloud: { ...s.cloud, busy: false } }));
      get().toast("Sign-in didn't complete. Please try again.", 'error');
      return;
    }
    const sameAccount = get().user?.id === info.user.id;
    await applySession(info, 'signin');
    if (sameAccount) return;
    get().toast(
      info.cloud.connected
        ? `Signed in as ${info.user.email}. Cloud saving is on.`
        : `Signed in as ${info.user.email}. The cloud database isn't reachable, so your history is kept in this browser under your account.`,
      info.cloud.connected ? 'success' : 'default',
    );
  }

  async function handleAuthMessage(m: AuthMessage) {
    if (m.kind === 'signout') {
      if (!get().user) return;
      await applySession(SIGNED_OUT, 'signout');
      get().toast('Signed out.');
      return;
    }
    await completeSignIn(); // another tab signed in
  }

  return {
    ready: false,
    sessionReady: false,
    config: null,
    user: null,
    sessionExpiresAt: null,
    cloud: { connected: false, error: null, busy: false, syncMessage: null, nextRetryAt: null },
    signingIn: false,
    store: guestStore,
    viewEpoch: 0,
    conversations: [],
    conversationsLoading: true,
    prefs: { ...preferenceDefaults(), theme: storedTheme() ?? 'dark' },
    resolvedTheme: resolveTheme(storedTheme() ?? 'dark'),
    infoOpen: false,
    sidebarCollapsed: false,
    signInOpen: false,
    settingsOpen: false,
    pdf: { open: false, conversationId: null, target: null },
    toasts: [],

    async init() {
      if (initStarted) return; // StrictMode runs effects twice in dev
      initStarted = true;
      set({ resolvedTheme: applyTheme(get().prefs.theme) });
      // "System" follows the operating system as it changes (e.g. automatic dark mode at night).
      darkScheme()?.addEventListener('change', () => {
        if (get().prefs.theme === 'system') set({ resolvedTheme: applyTheme('system') });
      });
      API.setUnauthorizedHandler(() => void get().sessionExpired());
      onAuthMessage((m) => void handleAuthMessage(m));

      const config = await API.getConfig().catch(() => null);
      if (config) setPreferenceDefaults({ conversationSortMode: config.ui.defaultSort, theme: config.defaultTheme });
      // No theme picked in this browser yet: use the configured default (dark, light or system).
      const theme = storedTheme() ?? config?.defaultTheme ?? get().prefs.theme;
      set({ config, prefs: { ...preferenceDefaults(), theme }, resolvedTheme: applyTheme(theme) });
      if (config?.googleClientId) loadGoogle(config.googleClientId).catch(() => {}); // ready before anyone clicks

      const session = await API.getSession().catch(() => SIGNED_OUT);
      set({ ready: true });
      await applySession(session, 'init');
    },

    signIn() {
      const clientId = get().config?.googleClientId;
      if (!clientId) {
        get().toast("Google sign-in isn't set up on this server yet.", 'error');
        return;
      }
      // Opens Google's own sign-in window. Must run straight from a click so the browser allows it.
      const seq = ++signInSeq;
      const token = requestGoogleToken();
      set({ signingIn: true });
      token
        .then(async (accessToken) => {
          set((s) => ({ signingIn: false, cloud: { ...s.cloud, busy: true } }));
          await API.googleSignIn(accessToken);
          broadcastAuth('signin');
          await completeSignIn();
        })
        .catch((err: Error) => {
          if (err instanceof GoogleSignInError && err.cancelled) {
            if (seq === signInSeq) set({ signingIn: false });
            return;
          }
          set((s) => ({ signingIn: false, cloud: { ...s.cloud, busy: false } }));
          get().toast(err.message, 'error');
          if (/still loading|couldn't load/i.test(err.message)) loadGoogle(clientId).catch(() => {});
        });
    },

    async signOut() {
      await API.signOut().catch(() => {});
      broadcastAuth('signout');
      await applySession(SIGNED_OUT, 'signout');
      get().toast('Signed out.');
    },

    async sessionExpired() {
      if (!get().user || expiring) return;
      expiring = true;
      try {
        await applySession(SIGNED_OUT, 'expired');
        await API.signOut().catch(() => {});
        get().toast('Your sign-in has expired. Sign in again to see your saved history.', 'error');
      } finally {
        expiring = false;
      }
    },

    async retryCloud(auto = false) {
      if (!get().user || get().cloud.busy) return;
      clearTimeout(retryTimer);
      set((s) => ({ cloud: { ...s.cloud, busy: true, nextRetryAt: null } }));
      const info = await API.retryCloud().catch((err) =>
        (err as { status?: number }).status === 401 ? SIGNED_OUT : { user: get().user, expiresAt: get().sessionExpiresAt, cloud: { connected: false, error: (err as Error).message } },
      );
      await applySession(info, info.user ? 'retry' : 'expired');
      if (!info.user) get().toast('Your sign-in has expired. Sign in again to see your saved history.', 'error');
      else if (info.cloud.connected) get().toast('Connected to the cloud. Changes are saved to your account again.', 'success');
      else if (!auto) {
        const secs = get().config?.cloudRetrySeconds ?? 0;
        get().toast(`Cannot save changes. Database error.${secs > 0 ? ` Trying again in ${secs}s.` : ''}`, 'error');
      }
    },

    async loadConversations() {
      const store = get().store;
      set({ conversationsLoading: true });
      try {
        const list = await store.listConversations();
        if (get().store === store) set({ conversations: list });
      } catch (err) {
        if (get().store === store) get().toast((err as Error).message, 'error');
      } finally {
        if (get().store === store) set({ conversationsLoading: false });
      }
    },

    addConversation(c) {
      set((s) => ({
        conversations: [c, ...s.conversations.filter((x) => x.id !== c.id)],
        prefs: s.prefs.manualConversationOrder.length ? { ...s.prefs, manualConversationOrder: [c.id, ...s.prefs.manualConversationOrder] } : s.prefs,
      }));
      if (get().prefs.manualConversationOrder.length) void get().store.savePreferences({ manualConversationOrder: get().prefs.manualConversationOrder });
    },

    touchConversation(id) {
      const now = new Date().toISOString();
      set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? { ...c, updatedAt: now } : c)) }));
    },

    async renameConversation(id, title) {
      const prev = get().conversations;
      set({ conversations: prev.map((c) => (c.id === id ? { ...c, title, updatedAt: new Date().toISOString() } : c)) });
      try {
        await get().store.renameConversation(id, title);
      } catch (err) {
        set({ conversations: prev });
        get().toast((err as Error).message, 'error');
      }
    },

    async deleteConversation(id) {
      const prev = get().conversations;
      set((s) => ({
        conversations: prev.filter((c) => c.id !== id),
        prefs: { ...s.prefs, manualConversationOrder: s.prefs.manualConversationOrder.filter((x) => x !== id) },
        pdf: s.pdf.conversationId === id ? { open: false, conversationId: null, target: null } : s.pdf,
      }));
      try {
        await get().store.deleteConversation(id);
        if (get().store.kind === 'local') await get().store.savePreferences({ manualConversationOrder: get().prefs.manualConversationOrder });
      } catch (err) {
        set({ conversations: prev });
        get().toast((err as Error).message, 'error');
      }
    },

    setSortMode(mode) {
      const s = get();
      // Entering manual mode the first time: seed the manual order from what's on screen now.
      const order = mode === 'manual' && !s.prefs.manualConversationOrder.length ? sortConversations(s.conversations, s.prefs).map((c) => c.id) : s.prefs.manualConversationOrder;
      set({ prefs: { ...s.prefs, conversationSortMode: mode, manualConversationOrder: order } });
      void s.store.savePreferences({ conversationSortMode: mode, manualConversationOrder: order }).catch((e) => get().toast(e.message, 'error'));
    },

    setManualOrder(ids) {
      set((s) => ({ prefs: { ...s.prefs, manualConversationOrder: ids } }));
      void get().store.savePreferences({ manualConversationOrder: ids }).catch((e) => get().toast(e.message, 'error'));
    },

    setTheme(theme) {
      rememberTheme(theme);
      set((s) => ({ prefs: { ...s.prefs, theme }, resolvedTheme: applyTheme(theme) }));
      void get().store.savePreferences({ theme }).catch(() => {});
    },

    setModel(id) {
      set((s) => ({ prefs: { ...s.prefs, model: id } }));
      void get().store.savePreferences({ model: id }).catch((e) => get().toast(e.message, 'error'));
    },

    setPanelWidth(panel, percent) {
      const key = panel === 'sidebar' ? 'sidebarWidth' : 'documentPanelWidth';
      const value = percent === null ? null : Math.round(percent * 100) / 100;
      set((s) => ({ prefs: { ...s.prefs, [key]: value } }));
      void get().store.savePreferences({ [key]: value }).catch(() => {});
    },

    async refreshConfig() {
      const config = await API.getConfig().catch(() => null);
      if (!config) return;
      setPreferenceDefaults({ conversationSortMode: config.ui.defaultSort, theme: config.defaultTheme });
      set({ config });
    },

    toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    setSignInOpen: (signInOpen) => set({ signInOpen }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
    setInfoOpen: (infoOpen) => set({ infoOpen }),
    openPdf: (conversationId) => set((s) => ({ pdf: { ...s.pdf, open: true, conversationId } })),
    openReference: (t) => set({ pdf: { open: true, conversationId: t.conversationId, target: { ...t, nonce: uid() } } }),
    closePdf: () => set((s) => ({ pdf: { ...s.pdf, open: false, target: null } })),

    toast(message, tone = 'default') {
      const id = uid();
      set((s) => ({ toasts: [...s.toasts, { id, message, tone }] }));
      setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 4500);
    },
  };
});

/** The model entry new analyses and chat use: the saved choice while it's still in config.jsonc, else the default. */
export function selectedModel(s: Pick<AppState, 'config' | 'prefs'>): string | null {
  const models = s.config?.models ?? [];
  return s.prefs.model && models.some((m) => m.id === s.prefs.model) ? s.prefs.model : (s.config?.defaultModel ?? null);
}

/** Panel widths in % of the window: the person's dragged width, else the config.jsonc default. */
export function panelWidths(s: Pick<AppState, 'config' | 'prefs'>): { sidebar: number; document: number } {
  return {
    sidebar: s.prefs.sidebarWidth ?? s.config?.ui.sidebarWidth ?? 17.5,
    document: s.prefs.documentPanelWidth ?? s.config?.ui.documentPanelWidth ?? 41.25,
  };
}

export function sortConversations(list: ConversationSummary[], prefs: Preferences): ConversationSummary[] {
  const out = [...list];
  switch (prefs.conversationSortMode) {
    case 'alphabetical':
      return out.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
    case 'manual': {
      const pos = new Map(prefs.manualConversationOrder.map((id, i) => [id, i]));
      return out.sort((a, b) => (pos.get(a.id) ?? -1e6 + a.manualOrder) - (pos.get(b.id) ?? -1e6 + b.manualOrder));
    }
    default:
      return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
