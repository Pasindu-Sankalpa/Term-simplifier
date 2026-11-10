// Single entry point: API + React client on one port.
// Dev: Vite runs as middleware (HMR). Production (`npm start`): serves the built client from /dist.
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { config, ROOT, googleEnabled, modelOptions } from './config';
import { readSession } from './auth/session';
import { aiRouter } from './routes/ai';
import { authRouter } from './routes/auth';
import { cloudRouter } from './routes/cloud';

const isProd = process.env.NODE_ENV === 'production';
const app = express();
const server = http.createServer(app);

app.disable('x-powered-by');
app.use(express.json({ limit: '30mb' }));
app.use(cookieParser());
app.use(readSession);

app.use('/api', aiRouter);
app.use('/api/auth', authRouter);
app.use('/api/cloud', cloudRouter);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[api]', err);
  res.status(500).json({ error: err.message || 'Server error' });
});

if (isProd) {
  const dist = path.join(ROOT, 'dist');
  if (!fs.existsSync(dist)) throw new Error('Client build missing — run `npm start` (it builds first).');
  app.use(express.static(dist, { index: false }));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: path.join(ROOT, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: { server } },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

server.listen(config.server.port, () => {
  console.log(`\n  ${config.app.name} → http://localhost:${config.server.port}`);
  const models = modelOptions().map((m) => `${m.id} · ${m.model}${m.id === config.model.provider ? ' (default)' : ''}${m.missingKey ? ` (needs ${m.missingKey} in .env)` : ''}`);
  console.log(`  models: ${models.join(', ')}`);
  console.log(`  google sign-in: ${googleEnabled() ? `configured (sessions last ${config.google.sessionDays} day(s))` : 'not configured (set GOOGLE_CLIENT_ID in .env; local history only)'}`);
  console.log(`  mongodb: ${config.mongodb.uri ? 'configured (connects after sign-in)' : 'not configured'}\n`);
});
