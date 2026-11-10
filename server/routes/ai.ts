// Stateless AI endpoints, used in both local and cloud mode. Persistence is the client's storage layer's job.
import { Router } from 'express';
import multer from 'multer';
import { config, publicConfig } from '../config';
import { withModel } from '../ai/llm';
import { analyzeDocument } from '../services/analyzer';
import { answerQuestion } from '../services/chat';
import { extractPdf, PdfError } from '../services/pdf';
import type { AnalyzeEvent, ChatRequest } from '../../shared/types';

export const aiRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.server.maxUploadMB * 1024 * 1024 } });

aiRouter.get('/config', (_req, res) => res.json(publicConfig()));

/** POST /api/analyze (multipart "file") → NDJSON stream of AnalyzeEvent lines. */
aiRouter.post('/analyze', (req, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Accel-Buffering', 'no');
    const send = (e: AnalyzeEvent) => res.write(JSON.stringify(e) + '\n');

    if (uploadErr) {
      const tooBig = (uploadErr as { code?: string }).code === 'LIMIT_FILE_SIZE';
      send({ type: 'error', error: tooBig ? `The file is larger than ${config.server.maxUploadMB} MB.` : uploadErr.message });
      return res.end();
    }
    if (!req.file) {
      send({ type: 'error', error: 'No PDF was uploaded.' });
      return res.end();
    }
    try {
      send({ type: 'stage', stage: 'extract', message: 'Extracting document text…' });
      const pages = await extractPdf(new Uint8Array(req.file.buffer));
      send({ type: 'stage', stage: 'extract', message: `Extracted ${pages.length} page${pages.length === 1 ? '' : 's'}.`, progress: 1 });
      const model = typeof req.body?.model === 'string' ? req.body.model : null;
      const result = await withModel(model, () => analyzeDocument(pages, req.file!.originalname, (stage, message, progress) => send({ type: 'stage', stage, message, progress })));
      send({ type: 'result', result });
    } catch (err) {
      if (!(err instanceof PdfError)) console.error('[analyze]', err);
      send({ type: 'error', error: (err as Error).message || 'Analysis failed.' });
    }
    res.end();
  });
});

/** POST /api/chat → grounded answer with verified page references. */
aiRouter.post('/chat', async (req, res) => {
  const body = req.body as ChatRequest;
  if (!body?.question?.trim() || !Array.isArray(body.pages)) return res.status(400).json({ error: 'question and pages are required' });
  try {
    res.json(await withModel(typeof body.model === 'string' ? body.model : null, () => answerQuestion(body)));
  } catch (err) {
    console.error('[chat]', err);
    res.status(502).json({ error: (err as Error).message });
  }
});
