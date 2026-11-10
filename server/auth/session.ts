// Google sign-in + signed session cookie.
//
//   1. The browser opens Google's own sign-in window (Google Identity Services). Google and the
//      browser handle picking an already signed-in account or typing an email and password.
//   2. Google gives the page a short-lived access token issued to this app's client ID.
//   3. The page posts it to /api/auth/google. We ask Google whether the token was issued to OUR
//      client ID (so a token obtained by another site is rejected) and read the account's unique
//      id ("sub"), name, email and picture.
//   4. A signed session cookie is set (lasts google.sessionDays).
import type { NextFunction, Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import { config, googleClientId, googleEnabled } from '../config';
import { ensureMongo } from '../db/mongo';
import { User } from '../db/models';
import type { PublicUser } from '../../shared/types';

const COOKIE = 'ts_session';

export interface SessionUser { googleId: string; name: string; email: string; picture: string }
type SessionToken = SessionUser & { exp?: number };

declare module 'express-serve-static-core' {
  interface Request { session?: SessionToken; userId?: string }
}

const cookieBase = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIES !== '1',
});

// ── Sign-in ──────────────────────────────────────────────────────────────────

const google = new OAuth2Client();

class SignInError extends Error {}

/** POST /api/auth/google { accessToken } → sets the session cookie. */
export async function googleSignIn(req: Request, res: Response) {
  if (!googleEnabled()) return res.status(400).json({ error: "Google sign-in isn't set up on this server yet." });
  const accessToken = typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
  if (!accessToken) return res.status(400).json({ error: "Google didn't return a sign-in token. Please try again." });
  try {
    setSession(res, await verifyGoogleToken(accessToken));
    await ensureMongo(true).catch(() => undefined); // first moment we're allowed to contact MongoDB
    res.json({ ok: true });
  } catch (err) {
    console.warn('[auth] Google sign-in failed:', (err as Error).message);
    res.status(401).json({ error: err instanceof SignInError ? err.message : 'Google sign-in failed. Please try again.' });
  }
}

/** Confirms with Google that the token belongs to this app, then reads the account's profile. */
async function verifyGoogleToken(accessToken: string): Promise<SessionUser> {
  const info = await google.getTokenInfo(accessToken).catch(() => {
    throw new SignInError("Google couldn't confirm this sign-in. Please try again.");
  });
  if (info.aud !== googleClientId()) throw new SignInError('This Google sign-in was made for a different app.');
  if (!info.sub) throw new SignInError("Google didn't return an account id.");

  const r = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!r.ok) throw new SignInError("Couldn't read your Google profile. Please try again.");
  const p = (await r.json()) as { sub?: string; name?: string; email?: string; picture?: string };
  if (p.sub !== info.sub) throw new SignInError('Google returned details for a different account.');

  const email = p.email ?? info.email ?? '';
  return { googleId: info.sub, name: p.name || email || 'User', email, picture: p.picture ?? '' };
}

// ── Session cookie ───────────────────────────────────────────────────────────

export function setSession(res: Response, user: SessionUser) {
  const ms = Math.max(1, config.google.sessionDays * 86_400_000);
  const token = jwt.sign({ ...user }, config.server.sessionSecret, { expiresIn: Math.floor(ms / 1000) });
  res.cookie(COOKIE, token, { ...cookieBase(), maxAge: ms }); // persistent: survives browser and server restarts
}

export const clearSession = (res: Response) => res.clearCookie(COOKIE);

/** Attaches req.session when a valid, unexpired cookie is present (never rejects). */
export function readSession(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (token) {
    try {
      req.session = jwt.verify(token, config.server.sessionSecret) as SessionToken;
    } catch {
      /* expired or tampered → treated as signed out */
    }
  }
  next();
}

export const sessionExpiresAt = (s: SessionToken) => (s.exp ? new Date(s.exp * 1000).toISOString() : null);

// ── Users ────────────────────────────────────────────────────────────────────

const userIdCache = new Map<string, string>();

/** Upserts the MongoDB user for a Google account and returns its id. All cloud data hangs off this user. */
export async function syncUser(s: SessionUser): Promise<string> {
  const u = await User.findOneAndUpdate(
    { googleId: s.googleId },
    { $set: { name: s.name, email: s.email, profileImage: s.picture }, $setOnInsert: { createdAt: new Date() } },
    { upsert: true, new: true },
  );
  userIdCache.set(s.googleId, String(u._id));
  return String(u._id);
}

/** Requires a signed-in user AND a live MongoDB connection; sets req.userId. */
export async function requireCloud(req: Request, res: Response, next: NextFunction) {
  if (!req.session) return res.status(401).json({ error: 'Your sign-in has expired. Sign in again to see your saved history.' });
  const status = await ensureMongo();
  if (!status.connected) return res.status(503).json({ error: status.error, cloudUnavailable: true });
  try {
    req.userId = userIdCache.get(req.session.googleId) ?? (await syncUser(req.session));
    next();
  } catch (err) {
    next(err);
  }
}

/** The public user id is the Google account id, so the browser can keep separate history per account. */
export const toPublicUser = (s: SessionUser): PublicUser => ({ id: s.googleId, name: s.name, email: s.email, profileImage: s.picture });
