// Google sign-in / session / cloud connection status.
import { Router } from 'express';
import { mongoAccount } from '../config';
import { ensureMongo } from '../db/mongo';
import { clearSession, googleSignIn, sessionExpiresAt, syncUser, toPublicUser } from '../auth/session';
import type { Request } from 'express';
import type { SessionInfo } from '../../shared/types';

export const authRouter = Router();

const SIGNED_OUT: SessionInfo = { user: null, cloud: { connected: false, error: null }, expiresAt: null };

/** Connects to MongoDB (only once a user is signed in) and reports the result. */
async function sessionInfo(req: Request, force = false): Promise<SessionInfo> {
  const s = req.session!;
  const base = { user: toPublicUser(s), expiresAt: sessionExpiresAt(s) };
  const cloud = await ensureMongo(force);
  if (cloud.connected) {
    try {
      await syncUser(s);
    } catch (err) {
      return { ...base, cloud: { connected: false, error: (err as Error).message } };
    }
  }
  return { ...base, cloud: cloud.connected ? { ...cloud, account: mongoAccount() } : cloud };
}

authRouter.post('/google', (req, res) => void googleSignIn(req, res));

authRouter.get('/me', async (req, res) => {
  res.json(req.session ? await sessionInfo(req) : SIGNED_OUT);
});

authRouter.post('/retry', async (req, res) => {
  if (!req.session) return res.status(401).json({ error: 'Not signed in.' });
  res.json(await sessionInfo(req, true));
});

authRouter.post('/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});
