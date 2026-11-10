// Document Q&A: BM25 retrieval over page passages → grounded answer with verified page citations.
import { config } from '../config';
import { completeJson } from '../ai/llm';
import { locateQuote, tokenize } from '../../shared/text';
import type { ChatRequest, ChatResponse, Reference } from '../../shared/types';
import { loadSkill } from './analyzer';

interface Passage { id: number; pageNumber: number; text: string; tokens: string[] }

function buildPassages(pages: ChatRequest['pages']): Passage[] {
  const size = config.chat.passageChars;
  const out: Passage[] = [];
  for (const p of pages) {
    const sentences = p.text.replace(/\s+/g, ' ').match(/[^.!?;]+[.!?;]*\s*/g) ?? [];
    let cur = '';
    const flush = () => {
      if (cur.trim()) out.push({ id: out.length + 1, pageNumber: p.pageNumber, text: cur.trim(), tokens: tokenize(cur) });
      cur = '';
    };
    for (const s of sentences) {
      if (cur.length + s.length > size) flush();
      cur += s;
    }
    flush();
  }
  return out;
}

function retrieve(passages: Passage[], query: string, k: number): Passage[] {
  const q = [...new Set(tokenize(query))];
  if (!q.length) return passages.slice(0, k);
  const N = passages.length;
  const avg = passages.reduce((s, p) => s + p.tokens.length, 0) / Math.max(1, N);
  const df = new Map(q.map((t) => [t, passages.filter((p) => p.tokens.includes(t)).length]));
  const scored = passages.map((p) => {
    let s = 0;
    for (const t of q) {
      const tf = p.tokens.filter((x) => x === t || (t.length > 4 && x.startsWith(t.slice(0, -1)))).length;
      if (!tf) continue;
      const idf = Math.log(1 + (N - df.get(t)! + 0.5) / (df.get(t)! + 0.5));
      s += idf * ((tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (p.tokens.length / avg))));
    }
    return { p, s };
  });
  return scored.sort((a, b) => b.s - a.s).slice(0, k).filter((x) => x.s > 0).map((x) => x.p).sort((a, b) => a.id - b.id);
}

export async function answerQuestion(req: ChatRequest): Promise<ChatResponse> {
  const passages = buildPassages(req.pages);
  const recent = req.history.slice(-config.chat.historyTurns);
  const lastUser = [...recent].reverse().find((m) => m.role === 'user')?.content ?? '';
  const hits = retrieve(passages, `${req.question} ${req.question} ${lastUser}`, config.chat.topK);

  const system = `${loadSkill()}

You answer questions about ${req.context.companyName}'s ${req.context.documentType === 'privacy_policy' ? 'Privacy Policy' : 'Terms of Service'}.
Follow section 8 of the rules above. Reply with JSON only:
{"answer": "markdown answer with [1], [2] citation markers", "references": [{"id": 1, "page": <page number>, "quote": "verbatim supporting excerpt"}], "insufficient": false}`;

  const findingsList = req.context.findings.slice(0, 40).map((f) => `- ${f.title} (p. ${f.pageNumber}, ${f.category})`).join('\n');
  const context = hits.length
    ? hits.map((p) => `[Passage — page ${p.pageNumber}]\n${p.text}`).join('\n\n')
    : '(No passage in the document matched this question.)';
  const user = `Known findings from the analysis (for orientation only; cite passages, not this list):
${findingsList || '(none)'}

Document passages:
${context}

Question: ${req.question}`;

  const r = await completeJson<{ answer?: string; references?: { id?: number; page?: number; quote?: string }[]; insufficient?: boolean }>({
    system,
    messages: [...recent.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: user }],
  });

  // Verify each citation against the document text; fix the page if the quote lives elsewhere.
  const references: Reference[] = [];
  for (const [i, ref] of (r.references ?? []).entries()) {
    const id = Number(ref.id) || i + 1;
    const quote = String(ref.quote ?? '').trim();
    const claimed = Number(ref.page);
    const order = [...req.pages].sort((a, b) => Number(b.pageNumber === claimed) - Number(a.pageNumber === claimed));
    const found = quote ? order.find((p) => locateQuote(p.text, quote)) : undefined;
    if (found) references.push({ id, pageNumber: found.pageNumber, quote, verified: true });
    else if (req.pages.some((p) => p.pageNumber === claimed)) references.push({ id, pageNumber: claimed, quote: '', verified: false });
  }

  return {
    answer: String(r.answer ?? '').trim() || 'The document does not contain enough information to answer this question.',
    references,
    insufficient: Boolean(r.insufficient) || hits.length === 0,
  };
}
