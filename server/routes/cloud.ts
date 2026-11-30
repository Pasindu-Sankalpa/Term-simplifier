// Cloud persistence (MongoDB + file storage). Every route is scoped to req.userId.
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { config, resolvePath } from '../config';
import { requireCloud } from '../auth/session';
import { Conversation, DocumentModel, FindingModel, MessageModel, UserPreferences, type ConversationDoc, type FindingDoc } from '../db/models';
import type { AnalysisResult, ConversationDetail, ConversationSummary, Finding, Message, Preferences } from '../../shared/types';

export const cloudRouter = Router();
cloudRouter.use(requireCloud);

const uploadDir = resolvePath(config.server.uploadDir);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.server.maxUploadMB * 1024 * 1024 } });
const oid = (id: string) => (mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(id) : null);
const uid = (req: Request) => new mongoose.Types.ObjectId(req.userId);

const toFinding = (f: FindingDoc): Finding => ({
  id: String(f._id),
  title: f.title ?? '',
  description: f.description ?? '',
  originalText: f.originalText ?? '',
  category: f.category ?? 'Other',
  classification: (f.classification ?? 'neutral') as Finding['classification'],
  severity: (f.severity ?? 'low') as Finding['severity'],
  pageNumber: f.pageNumber ?? 1,
  section: f.section ?? '',
  textStartOffset: f.textStartOffset ?? 0,
  textEndOffset: f.textEndOffset ?? 0,
  boundingBox: (f.boundingBox as Finding['boundingBox']) ?? null,
  isTop: Boolean(f.isTop),
});

const toSummary = (c: ConversationDoc, top: Finding[]): ConversationSummary => ({
  id: String(c._id),
  title: c.title,
  companyName: c.companyName ?? '',
  companyLogo: c.companyLogo ?? '',
  documentType: (c.documentType ?? 'other') as ConversationSummary['documentType'],
  documentTitle: c.documentTitle ?? '',
  grade: (c.grade ?? 'C') as ConversationSummary['grade'],
  analysisStatus: (c.analysisStatus ?? 'complete') as ConversationSummary['analysisStatus'],
  manualOrder: c.manualOrder ?? 0,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
  topFindings: top,
});

async function ownConversation(req: Request) {
  const id = oid(String(req.params.id));
  return id ? Conversation.findOne({ _id: id, userId: uid(req) }) : null;
}

cloudRouter.get('/conversations', async (req, res) => {
  const convs = (await Conversation.find({ userId: uid(req) }).sort({ updatedAt: -1 }).lean()) as ConversationDoc[];
  const tops = (await FindingModel.find({ userId: uid(req), isTop: true }).lean()) as FindingDoc[];
  const byConv = new Map<string, Finding[]>();
  for (const f of tops) byConv.set(String(f.conversationId), [...(byConv.get(String(f.conversationId)) ?? []), toFinding(f)]);
  res.json(convs.map((c) => toSummary(c, byConv.get(String(c._id)) ?? [])));
});

cloudRouter.get('/conversations/:id', async (req, res) => {
  const c = await ownConversation(req);
  if (!c) return res.status(404).json({ error: 'Conversation not found.' });
  const [doc, findings, messages] = await Promise.all([
    DocumentModel.findOne({ conversationId: c._id, userId: uid(req) }).lean(),
    FindingModel.find({ conversationId: c._id, userId: uid(req) }).sort({ pageNumber: 1, textStartOffset: 1 }).lean(),
    MessageModel.find({ conversationId: c._id, userId: uid(req) }).sort({ createdAt: 1 }).lean(),
  ]);
  const all = (findings as FindingDoc[]).map(toFinding);
  const conv = c.toObject() as ConversationDoc;
  const detail: ConversationDetail = {
    ...toSummary(conv, all.filter((f) => f.isTop)),
    summary: conv.summary ?? '',
    score: conv.score ?? 0,
    findings: all,
    messages: messages.map((m) => ({
      id: String(m._id),
      role: m.role as Message['role'],
      content: m.content ?? '',
      references: (m.references ?? []) as Message['references'],
      insufficient: Boolean(m.insufficient),
      createdAt: (m.createdAt ?? new Date()).toISOString(),
    })),
    document: {
      id: String(doc?._id ?? ''),
      originalFileName: doc?.originalFileName ?? '',
      fileSize: doc?.fileSize ?? 0,
      mimeType: doc?.mimeType ?? 'application/pdf',
      uploadedAt: (doc?.uploadedAt ?? new Date()).toISOString(),
      pages: (doc?.pages ?? []) as ConversationDetail['document']['pages'],
    },
  };
  res.json(detail);
});

/** Create a conversation from a finished analysis (also used to import local history after sign-in). */
cloudRouter.post('/conversations', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'PDF file is required.' });
  const payload = JSON.parse(String(req.body.payload ?? '{}')) as {
    analysis: AnalysisResult; title?: string; messages?: Message[]; createdAt?: string; updatedAt?: string;
  };
  const a = payload.analysis;
  if (!a?.findings || !a?.pages) return res.status(400).json({ error: 'analysis payload is required.' });
  const userId = uid(req);
  const createdAt = payload.createdAt ? new Date(payload.createdAt) : new Date();
  const updatedAt = payload.updatedAt ? new Date(payload.updatedAt) : createdAt;

  const minOrder = await Conversation.findOne({ userId }).sort({ manualOrder: 1 }).select('manualOrder').lean();
  const conv = new Conversation({
    userId,
    title: payload.title || a.companyName,
    companyName: a.companyName,
    companyLogo: a.companyLogo,
    documentType: a.documentType,
    documentTitle: a.documentTitle,
    grade: a.grade,
    score: a.score,
    summary: a.summary,
    analysisStatus: 'complete',
    manualOrder: (minOrder?.manualOrder ?? 0) - 1, // new conversations go to the top in manual mode
    createdAt,
    updatedAt,
  });
  const docId = new mongoose.Types.ObjectId();
  const rel = path.join(String(userId), `${docId}.pdf`);
  fs.mkdirSync(path.join(uploadDir, String(userId)), { recursive: true });
  fs.writeFileSync(path.join(uploadDir, rel), req.file.buffer);

  conv.documentId = docId;
  await conv.save({ timestamps: false });
  await DocumentModel.create({
    _id: docId,
    userId,
    conversationId: conv._id,
    originalFileName: req.file.originalname,
    storageReference: rel,
    fileSize: req.file.size,
    mimeType: req.file.mimetype || 'application/pdf',
    extractedText: a.pages.map((p) => p.text).join('\n\n'),
    pages: a.pages,
    uploadedAt: createdAt,
  });
  const findings = await FindingModel.insertMany(
    a.findings.map(({ id: _id, ...f }) => ({ ...f, userId, conversationId: conv._id })),
  );
  if (payload.messages?.length) {
    await MessageModel.insertMany(payload.messages.map(({ id: _id, ...m }) => ({ ...m, userId, conversationId: conv._id, createdAt: new Date(m.createdAt) })));
  }
  const tops = (findings as unknown as FindingDoc[]).filter((f) => f.isTop).map(toFinding);
  res.status(201).json(toSummary(conv.toObject() as ConversationDoc, tops));
});

cloudRouter.patch('/conversations/:id', async (req, res) => {
  const c = await ownConversation(req);
  if (!c) return res.status(404).json({ error: 'Conversation not found.' });
  const title = String(req.body?.title ?? '').trim().slice(0, 200);
  if (!title) return res.status(400).json({ error: 'Title is required.' });
  c.title = title;
  await c.save();
  res.json({ ok: true, updatedAt: c.updatedAt });
});

cloudRouter.delete('/conversations/:id', async (req, res) => {
  const c = await ownConversation(req);
  if (!c) return res.status(404).json({ error: 'Conversation not found.' });
  const doc = await DocumentModel.findOne({ conversationId: c._id, userId: uid(req) });
  if (doc?.storageReference) fs.rmSync(path.join(uploadDir, doc.storageReference), { force: true });
  await Promise.all([
    DocumentModel.deleteMany({ conversationId: c._id, userId: uid(req) }),
    FindingModel.deleteMany({ conversationId: c._id, userId: uid(req) }),
    MessageModel.deleteMany({ conversationId: c._id, userId: uid(req) }),
    UserPreferences.updateOne({ userId: uid(req) }, { $pull: { manualConversationOrder: String(c._id) } }),
    c.deleteOne(),
  ]);
  res.json({ ok: true });
});

cloudRouter.post('/conversations/:id/messages', async (req, res) => {
  const c = await ownConversation(req);
  if (!c) return res.status(404).json({ error: 'Conversation not found.' });
  const msgs = (req.body?.messages ?? []) as Message[];
  await MessageModel.insertMany(msgs.map(({ id: _id, ...m }) => ({ ...m, userId: uid(req), conversationId: c._id, createdAt: new Date(m.createdAt) })));
  c.set('updatedAt', new Date());
  await c.save();
  res.json({ ok: true, updatedAt: c.updatedAt });
});

/** Streams the original PDF (only to its owner). */
cloudRouter.get('/conversations/:id/file', async (req, res) => {
  const c = await ownConversation(req);
  const doc = c && (await DocumentModel.findOne({ conversationId: c._id, userId: uid(req) }));
  if (!doc?.storageReference) return res.status(404).json({ error: 'File not found.' });
  const full = path.resolve(uploadDir, doc.storageReference);
  if (!full.startsWith(uploadDir + path.sep) || !fs.existsSync(full)) return res.status(404).json({ error: 'File not found.' });
  res.type('application/pdf').sendFile(full);
});

cloudRouter.get('/preferences', async (req, res) => {
  const p = await UserPreferences.findOne({ userId: uid(req) }).lean();
  res.json({
    conversationSortMode: (p?.conversationSortMode as Preferences['conversationSortMode'] | undefined) ?? config.ui.defaultSort,
    manualConversationOrder: p?.manualConversationOrder ?? [],
    theme: p?.theme ?? config.app.defaultTheme,
    model: p?.model && config.model.providers[p.model] ? p.model : null,
    sidebarWidth: typeof p?.sidebarWidth === 'number' ? p.sidebarWidth : null,
    documentPanelWidth: typeof p?.documentPanelWidth === 'number' ? p.documentPanelWidth : null,
  } as Preferences);
});

cloudRouter.put('/preferences', async (req, res) => {
  const body = req.body as Partial<Preferences>;
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (body.conversationSortMode && ['manual', 'alphabetical', 'updated'].includes(body.conversationSortMode)) set.conversationSortMode = body.conversationSortMode;
  if (body.theme === 'dark' || body.theme === 'light' || body.theme === 'system') set.theme = body.theme;
  const unset: Record<string, 1> = {};
  if (body.model === null) unset.model = 1;
  else if (typeof body.model === 'string' && config.model.providers[body.model]) set.model = body.model;
  for (const [key, min, max] of [['sidebarWidth', 5, 50], ['documentPanelWidth', 15, 80]] as const) {
    const v = body[key];
    if (v === null) unset[key] = 1;
    else if (typeof v === 'number' && v >= min && v <= max) set[key] = Math.round(v * 100) / 100;
  }
  if (Array.isArray(body.manualConversationOrder)) {
    set.manualConversationOrder = body.manualConversationOrder.map(String);
    // Mirror the order onto each conversation so it survives even without the preferences doc.
    await Conversation.bulkWrite(
      body.manualConversationOrder.flatMap((id, i) => {
        const _id = oid(id);
        return _id ? [{ updateOne: { filter: { _id, userId: uid(req) }, update: { $set: { manualOrder: i } }, timestamps: false } }] : [];
      }),
    );
  }
  await UserPreferences.updateOne({ userId: uid(req) }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { upsert: true });
  res.json({ ok: true });
});
