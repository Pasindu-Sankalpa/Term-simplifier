// Document Q&A: BM25 retrieval over page passages plus the analysis findings → grounded answer with verified page citations.
import { config } from '../config';
import { completeJson } from '../ai/llm';
import { locateQuote, tokenize } from '../../shared/text';
import type { ChatFinding, ChatRequest, ChatResponse, Reference } from '../../shared/types';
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

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/**
 * Findings the question points at: by position in the top list ("the fifth point", "#5", "finding 3")
 * or by most of a finding's title words.
 */
function mentionedFindings(question: string, findings: ChatFinding[]): ChatFinding[] {
  const q = question.toLowerCase();
  const top = findings.filter((f) => f.topRank).sort((a, b) => (a.topRank ?? 0) - (b.topRank ?? 0));
  const out = new Set<ChatFinding>();

  const positions = new Set<number>();
  ORDINALS.forEach((word, i) => new RegExp(`\\b${word}\\b`).test(q) && positions.add(i + 1));
  for (const m of q.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)\b/g)) positions.add(Number(m[1]));
  for (const m of q.matchAll(/(?:#\s*|\bno\.?\s*|\bnumber\s+|\bpoint\s+|\bfinding\s+|\bitem\s+)(\d{1,2})\b/g)) positions.add(Number(m[1]));
  if (/\blast\b/.test(q) && top.length) positions.add(top.length);
  for (const n of positions) if (top[n - 1]) out.add(top[n - 1]);
  if (!positions.size && /\btop\b.*\bfindings?\b|\bfindings?\b.*\btop\b/.test(q)) top.forEach((f) => out.add(f));

  const words = new Set(tokenize(question));
  for (const f of findings) {
    const t = [...new Set(tokenize(f.title))];
    if (t.length >= 3 && t.filter((w) => words.has(w)).length / t.length >= 0.6) out.add(f);
  }
  return [...out].slice(0, 6);
}

const describe = (f: ChatFinding) =>
  [f.classification, f.severity && `${f.severity} severity`, f.category, `page ${f.pageNumber}`, f.section && `section ${f.section}`].filter(Boolean).join(', ');

/** The findings as the model sees them: the top list numbered like the results card, then the rest. */
function findingsBlock(findings: ChatFinding[]): string {
  if (!findings.length) return '(none)';
  const top = findings.filter((f) => f.topRank).sort((a, b) => (a.topRank ?? 0) - (b.topRank ?? 0));
  const rest = findings.filter((f) => !f.topRank).slice(0, 40);
  const lines: string[] = [];
  if (top.length) {
    lines.push('Top findings, numbered as on the results card:');
    for (const f of top) {
      lines.push(`${f.topRank}. ${f.title} (${describe(f)})`);
      if (f.description) lines.push(`   Explanation: ${f.description}`);
      if (f.quote) lines.push(`   Quote: "${f.quote}"`);
    }
  }
  if (rest.length) {
    lines.push('', 'Other findings:');
    for (const f of rest) lines.push(`- ${f.title} (${describe(f)})${f.quote ? ` Quote: "${f.quote.slice(0, 300)}"` : ''}`);
  }
  return lines.join('\n');
}

export async function answerQuestion(req: ChatRequest): Promise<ChatResponse> {
  const passages = buildPassages(req.pages);
  const recent = req.history.slice(-config.chat.historyTurns);
  const lastUser = [...recent].reverse().find((m) => m.role === 'user')?.content ?? '';
  const lastAnswer = [...recent].reverse().find((m) => m.role === 'assistant')?.content ?? '';
  const findings = req.context.findings ?? [];

  // Findings the question refers to, here or in the previous question ("explain the second one").
  const mentioned = mentionedFindings(req.question, findings);
  const followUp = mentioned.length ? [] : mentionedFindings(lastUser, findings);
  const focus = [...mentioned, ...followUp];

  // Search with the question, the previous turn and the referenced findings' own words.
  const query = [req.question, req.question, lastUser, lastAnswer.slice(0, 600), ...focus.map((f) => `${f.title} ${f.quote ?? ''}`)].join(' ');
  const hits = retrieve(passages, query, config.chat.topK);
  // Always include the passage that holds each referenced finding's quote.
  for (const f of focus) {
    if (!f.quote) continue;
    const p = passages.find((x) => x.pageNumber === f.pageNumber && locateQuote(x.text, f.quote!)) ?? passages.find((x) => locateQuote(x.text, f.quote!));
    if (p && !hits.includes(p)) hits.push(p);
  }
  hits.sort((a, b) => a.id - b.id);

  const system = `${loadSkill()}

You answer questions about ${req.context.companyName}'s ${req.context.documentType === 'privacy_policy' ? 'Privacy Policy' : 'Terms of Service'}.
Follow section 8 of the rules above. Reply with JSON only:
{"answer": "markdown answer with [1], [2] citation markers", "references": [{"id": 1, "page": <page number>, "quote": "verbatim supporting excerpt"}], "insufficient": false}`;

  const context = hits.length
    ? hits.map((p) => `[Passage — page ${p.pageNumber}]\n${p.text}`).join('\n\n')
    : '(No passage matched this question. Use the findings above if they answer it.)';
  const focusNote = focus.length
    ? `\nThe question refers to: ${focus.map((f) => (f.topRank ? `top finding ${f.topRank} ("${f.title}")` : `"${f.title}"`)).join('; ')}.\n`
    : '';
  const user = `Findings from the analysis of this document. Each quote is verbatim document text, so you may cite it like a passage.
${findingsBlock(findings)}

Document passages:
${context}
${focusNote}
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
    insufficient: Boolean(r.insufficient) || (hits.length === 0 && findings.length === 0),
  };
}
