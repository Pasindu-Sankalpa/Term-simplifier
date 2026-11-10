// Document analysis pipeline:
//   identify company/type → extract findings chunk-by-chunk (model) → verify quotes against the PDF (code)
//   → de-duplicate → grade + top findings (code) → plain-language summary (model).
// The model judges clauses; code verifies evidence and computes the grade.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { config, resolvePath } from '../config';
import { completeJson } from '../ai/llm';
import { locateQuote, normalize, tokenize } from '../../shared/text';
import { CATEGORIES } from '../../shared/types';
import type { AnalysisResult, AnalyzeStage, Classification, DocumentType, Finding, Grade, Severity } from '../../shared/types';
import { boundingBoxFor, type ExtractedPage } from './pdf';

type OnStage = (stage: AnalyzeStage, message: string, progress?: number) => void;

export function loadSkill(): string {
  try {
    return fs.readFileSync(resolvePath(config.analysis.skillFile), 'utf8');
  } catch {
    return '';
  }
}

interface RawFinding {
  title?: string; description?: string; quote?: string; page?: number | string; section?: string;
  category?: string; classification?: string; severity?: string;
}

const SEVERITIES: Severity[] = ['info', 'low', 'medium', 'high'];
const CLASSES: Classification[] = ['positive', 'neutral', 'negative'];
const WEIGHT: Record<Severity, number> = { info: 0, low: 1, medium: 2, high: 3 };

// ── 1. Identify ──────────────────────────────────────────────────────────────
async function identify(pages: ExtractedPage[], fileName: string, skill: string) {
  const all = pages.map((p) => p.text).join('\n');
  const sample = all.slice(0, 5000) + (all.length > 6500 ? '\n…\n' + all.slice(-1500) : '');
  const system = `${skill}\n\nYou identify legal documents. Reply with JSON only.`;
  const user = `File name: "${fileName}"\n\nDocument text (excerpt):\n"""\n${sample}\n"""\n\nReturn JSON:
{"companyName": "the company or service that wrote this document (short, e.g. 'OpenAI (ChatGPT)')",
 "companyDomain": "the company's main website domain if stated or obvious from the text, e.g. 'openai.com', else ''",
 "documentType": "terms_of_service" | "privacy_policy" | "other",
 "documentTitle": "the document's own title, e.g. 'Privacy Policy'"}`;
  try {
    const r = await completeJson<{ companyName?: string; companyDomain?: string; documentType?: string; documentTitle?: string }>({ system, messages: [{ role: 'user', content: user }] });
    const type = (['terms_of_service', 'privacy_policy', 'other'] as const).find((t) => t === r.documentType) ?? guessType(all);
    return {
      companyName: (r.companyName || '').trim() || fileName.replace(/\.pdf$/i, ''),
      companyDomain: String(r.companyDomain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''),
      documentType: type as DocumentType,
      documentTitle: (r.documentTitle || '').trim() || (type === 'privacy_policy' ? 'Privacy Policy' : 'Terms of Service'),
    };
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    const type = guessType(all);
    return { companyName: fileName.replace(/\.pdf$/i, ''), companyDomain: '', documentType: type, documentTitle: type === 'privacy_policy' ? 'Privacy Policy' : 'Terms of Service' };
  }
}

function guessType(text: string): DocumentType {
  const t = text.slice(0, 4000).toLowerCase();
  const privacy = (t.match(/privacy|personal (data|information)/g) ?? []).length;
  const terms = (t.match(/terms of (service|use)|agreement|you agree/g) ?? []).length;
  return privacy > terms ? 'privacy_policy' : 'terms_of_service';
}

// ── 2. Chunk ─────────────────────────────────────────────────────────────────
function buildChunks(pages: ExtractedPage[]): string[] {
  const size = config.analysis.chunkChars;
  const chunks: string[] = [];
  let cur = '';
  for (const p of pages) {
    const body = p.text.trim();
    if (!body) continue;
    for (let i = 0; i < body.length; i += size) {
      const piece = `[[PAGE ${p.pageNumber}]]\n${body.slice(i, i + size)}\n`;
      if (cur && cur.length + piece.length > size) {
        chunks.push(cur);
        cur = '';
      }
      cur += piece;
    }
  }
  if (cur) chunks.push(cur);
  return chunks.slice(0, config.analysis.maxChunks);
}

async function extractFindings(chunk: string, skill: string, docType: DocumentType): Promise<RawFinding[]> {
  const system = `${skill}\n\nYou are a careful consumer-rights analyst. Follow the rules above exactly. Reply with JSON only.`;
  const user = `Below is part of a ${docType === 'privacy_policy' ? 'Privacy Policy' : 'Terms of Service'}. Page markers look like [[PAGE n]].
List up to ${config.analysis.maxFindingsPerChunk} material findings in this part (fewer is fine; none is fine if nothing is material).

"""
${chunk}
"""

Return JSON:
{"findings": [{"title": "...", "description": "...", "quote": "verbatim excerpt", "page": <number>, "section": "...",
  "category": "one of: ${CATEGORIES.join(' | ')}", "classification": "positive|neutral|negative", "severity": "info|low|medium|high"}]}`;
  const r = await completeJson<{ findings?: RawFinding[] }>({ system, messages: [{ role: 'user', content: user }] });
  return Array.isArray(r.findings) ? r.findings : [];
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

// ── 3. Verify against the PDF ────────────────────────────────────────────────
function verify(raw: RawFinding[], pages: ExtractedPage[]): Finding[] {
  const normCache = new Map<number, ReturnType<typeof normalize>>();
  const norm = (p: ExtractedPage) => normCache.get(p.pageNumber) ?? normCache.set(p.pageNumber, normalize(p.text)).get(p.pageNumber)!;
  const out: Finding[] = [];

  for (const f of raw) {
    const quote = String(f.quote ?? '').trim();
    const title = String(f.title ?? '').trim();
    if (!quote || !title) continue;
    const claimed = Number(f.page);
    const order = [...pages].sort((a, b) => Number(b.pageNumber === claimed) - Number(a.pageNumber === claimed) || Math.abs(a.pageNumber - claimed) - Math.abs(b.pageNumber - claimed));
    let hit: { page: ExtractedPage; start: number; end: number } | null = null;
    for (const p of order) {
      const loc = locateQuote(p.text, quote, norm(p));
      if (loc) { hit = { page: p, ...loc }; break; }
    }
    if (!hit) continue; // skill rule: no evidence, no finding

    const classification = CLASSES.find((c) => c === String(f.classification).toLowerCase()) ?? 'neutral';
    const severity = SEVERITIES.find((s) => s === String(f.severity).toLowerCase()) ?? 'low';
    const category = CATEGORIES.find((c) => c.toLowerCase() === String(f.category).toLowerCase()) ?? 'Other';
    out.push({
      id: crypto.randomUUID(),
      title: title.replace(/\s+/g, ' '),
      description: String(f.description ?? '').trim(),
      originalText: hit.page.text.slice(hit.start, hit.end).replace(/\s+/g, ' ').trim(),
      category,
      classification,
      severity,
      pageNumber: hit.page.pageNumber,
      section: String(f.section ?? '').trim(),
      textStartOffset: hit.start,
      textEndOffset: hit.end,
      boundingBox: boundingBoxFor(hit.page, hit.start, hit.end),
      isTop: false,
    });
  }
  return out;
}

function dedupe(findings: Finding[]): Finding[] {
  const jaccard = (a: string, b: string) => {
    const A = new Set(tokenize(a)), B = new Set(tokenize(b));
    const inter = [...A].filter((x) => B.has(x)).length;
    return inter / Math.max(1, new Set([...A, ...B]).size);
  };
  const kept: Finding[] = [];
  for (const f of [...findings].sort((a, b) => WEIGHT[b.severity] - WEIGHT[a.severity])) {
    const dup = kept.some(
      (k) =>
        (k.pageNumber === f.pageNumber && f.textStartOffset < k.textEndOffset && k.textStartOffset < f.textEndOffset) ||
        (k.category === f.category && jaccard(k.title, f.title) > 0.55),
    );
    if (!dup) kept.push(f);
  }
  return kept.sort((a, b) => a.pageNumber - b.pageNumber || a.textStartOffset - b.textStartOffset);
}

// ── 4. Grade (code, not model) ───────────────────────────────────────────────
export function grade(findings: Finding[]): { grade: Grade; score: number } {
  let sum = 0, total = 0, highNeg = 0;
  for (const f of findings) {
    const w = WEIGHT[f.severity];
    if (f.classification === 'neutral' || w === 0) continue;
    sum += f.classification === 'positive' ? w : -w;
    total += w;
    if (f.classification === 'negative' && f.severity === 'high') highNeg++;
  }
  const score = total ? sum / total : 0;
  let g: Grade = score >= 0.45 ? 'A' : score >= 0.1 ? 'B' : score >= -0.25 ? 'C' : score >= -0.5 ? 'D' : score >= -0.75 ? 'E' : 'F';
  if (highNeg >= 4 && 'ABC'.includes(g)) g = 'D';
  return { grade: g, score: Math.round(score * 100) / 100 };
}

function pickTop(findings: Finding[], n: number) {
  const rank = (f: Finding) => WEIGHT[f.severity] * 10 + (f.classification === 'negative' ? 5 : f.classification === 'positive' ? 3 : 0);
  const neg = findings.filter((f) => f.classification === 'negative').sort((a, b) => rank(b) - rank(a));
  const pos = findings.filter((f) => f.classification === 'positive').sort((a, b) => rank(b) - rank(a));
  const rest = findings.filter((f) => f.classification === 'neutral').sort((a, b) => rank(b) - rank(a));
  const top = [...neg.slice(0, n - 1), ...pos.slice(0, 1)];
  for (const f of [...neg.slice(n - 1), ...pos.slice(1), ...rest]) if (top.length < n) top.push(f);
  const ids = new Set(top.slice(0, n).map((f) => f.id));
  findings.forEach((f) => (f.isTop = ids.has(f.id)));
}

// ── Pipeline ─────────────────────────────────────────────────────────────────
export async function analyzeDocument(pages: ExtractedPage[], fileName: string, onStage: OnStage): Promise<AnalysisResult> {
  const skill = loadSkill();

  onStage('clauses', 'Identifying the company and document type…', 0);
  const info = await identify(pages, fileName, skill);

  const chunks = buildChunks(pages);
  let done = 0, firstError: Error | null = null;
  onStage('clauses', `Reading important clauses (0/${chunks.length})…`, 0);
  const raw = await mapLimit(chunks, config.analysis.concurrency, async (chunk) => {
    try {
      return await extractFindings(chunk, skill, info.documentType);
    } catch (err) {
      firstError ??= err as Error;
      console.warn('[analyze] chunk failed:', (err as Error).message);
      return [];
    } finally {
      done++;
      onStage('clauses', `Reading important clauses (${done}/${chunks.length})…`, done / chunks.length);
    }
  });
  if (firstError && raw.every((r) => r.length === 0)) throw firstError;

  onStage('evaluate', 'Verifying every finding against the original PDF…');
  const findings = dedupe(verify(raw.flat(), pages));
  if (!findings.length) throw new Error('The model did not return any findings that could be verified in the document. Try a stronger model in config.jsonc.');
  const g = grade(findings);
  pickTop(findings, config.analysis.topFindings);

  onStage('insights', 'Writing a plain-language summary…');
  let summary = '';
  try {
    const r = await completeJson<{ summary?: string }>({
      system: `${skill}\n\nReply with JSON only.`,
      messages: [{
        role: 'user',
        content: `These verified findings come from ${info.companyName}'s ${info.documentTitle} (grade ${g.grade}):\n${findings
          .map((f) => `- [${f.classification}/${f.severity}] ${f.title}`)
          .join('\n')}\n\nWrite a neutral 2–3 sentence plain-language summary for a non-lawyer, based only on these findings. Return {"summary": "..."}`,
      }],
    });
    summary = String(r.summary ?? '').trim();
  } catch (err) {
    console.warn('[analyze] summary failed:', (err as Error).message);
  }

  return {
    ...info,
    companyLogo: info.companyDomain ? config.ui.logoUrlTemplate.replace('{domain}', encodeURIComponent(info.companyDomain)) : '',
    summary,
    ...g,
    findings,
    pages: pages.map(({ pageNumber, text, width, height }) => ({ pageNumber, text, width, height })),
  };
}
