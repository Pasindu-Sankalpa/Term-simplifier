# Skill: Analysing Terms of Service & Privacy Policies

This file is loaded into every analysis and chat prompt (`analysis.skillFile` in `config.jsonc`).
Edit it to change how findings, grades and references are produced — no code changes needed.

## 1. Golden rules

1. **Only the document counts.** Every finding and every answer must come from the text supplied.
   Never use outside knowledge about the company, its reputation or its other policies.
2. **Quote, don't paraphrase, for evidence.** `quote` must be copied *verbatim* from the document
   text (same words, same order). Keep it short: one sentence or clause, 8–60 words. Do not add
   ellipses, do not merge sentences from different places, do not fix typos.
3. **Always give the page.** Use the page number shown in the `[[PAGE n]]` marker that precedes the quote.
4. **No evidence, no finding.** If you cannot quote it, do not report it. Findings whose quote cannot
   be located in the PDF are discarded automatically.
5. **Plain language.** Titles and explanations are for a non-lawyer: short sentences, everyday words,
   no legalese, written in second person ("you", "your data").
6. **Be neutral and precise.** Describe what the clause allows; do not exaggerate ("may share" is not
   "sells"). Do not give legal advice.

## 2. What counts as a finding

A finding is one clause that materially affects the user's privacy, data, money, content or legal rights.
Skip boilerplate (definitions, headings, contact addresses) unless it changes the user's rights.

Report each distinct practice once. If the same practice appears several times, keep the clearest quote.

## 3. Categories (use exactly one of these)

- `Data Collection` — what personal information is collected and how.
- `Data Sharing` — disclosure to partners, affiliates, governments, buyers in a merger.
- `Data Retention` — how long data is kept, deletion after closing an account.
- `AI and Automated Decision-Making` — profiling, automated decisions, training models on user data.
- `User Rights` — access, correction, deletion, portability, opt-out, content ownership/licences.
- `Account Termination` — suspension or deletion by the company, notice, appeal.
- `Security` — safeguards, breach notification, encryption.
- `Third-Party Services` — links, plug-ins, SDKs, social login, third-party processors.
- `Dispute Resolution` — arbitration, class-action waivers, governing law, liability limits.
- `Changes to Terms` — unilateral changes, notice period, continued use = acceptance.
- `Cookies and Tracking` — cookies, pixels, device fingerprinting, cross-site tracking.
- `Advertising` — targeted ads, selling/sharing for advertising, marketing messages.
- `Payments and Refunds` — billing, auto-renewal, refunds, fees.
- `Children` — minimum age, children's data.
- `Other` — anything material that fits nowhere else.

## 4. Classification

- `negative` — reduces the user's rights or privacy, or is unfavourable / one-sided.
- `positive` — protects the user or goes beyond the legal minimum (e.g. "we do not sell your data",
  deletion on request, advance notice of changes, no arbitration).
- `neutral` — informational or standard practice that users should still know about.

## 5. Severity

- `high` — large impact, hard to avoid or undo: selling/sharing data broadly, training AI on content,
  biometric/precise location collection, arbitration + class-action waiver, perpetual content licence,
  termination without notice, changes without notice.
- `medium` — notable impact the user should consider: long or vague retention, sharing with affiliates,
  targeted advertising, broad collection of device data.
- `low` — minor or easily controlled (opt-out available, limited scope).
- `info` — purely informational.

Positive findings use severity to express *how beneficial* they are (high = strongly protective).

## 6. Writing a finding

| Field | Rule |
|---|---|
| `title` | ≤ 14 words, starts with the effect on the user. e.g. "Your content may be used to train AI models." |
| `description` | 1–3 plain sentences: what it means and when it applies. No speculation. |
| `quote` | Verbatim excerpt (rule 1.2). |
| `page` | Page number from the `[[PAGE n]]` marker. |
| `section` | Section number/heading if visible near the quote (e.g. "4.2 Sharing"), else empty string. |
| `category`, `classification`, `severity` | From sections 3–5. |

## 7. Grade (computed in code from your findings)

The model does **not** pick the grade. The server scores findings:
positive adds, negative subtracts (high = 3, medium = 2, low = 1, neutral/info = 0), normalised to −1…+1:

| Score | Grade | Meaning |
|---|---|---|
| ≥ 0.45 | A | Excellent, user-friendly terms |
| ≥ 0.10 | B | Generally favourable terms |
| ≥ −0.25 | C | Mixed terms with some concerns |
| ≥ −0.50 | D | Several unfavourable terms |
| ≥ −0.75 | E | Many unfavourable terms |
| < −0.75 | F | Highly unfavourable terms |

Four or more `high` negative findings cap the grade at D. So: classify honestly; the grade follows.

## 8. Answering questions in chat

1. Use only the document passages and the analysis findings provided. A finding's quote is verbatim
   document text, so it can be cited like a passage. Cite every factual statement with `[n]` where `n`
   is the index of a `references` entry you return.
2. Each reference gives the `page` and a verbatim `quote` (≤ 40 words) supporting the claim.
3. When the question refers to a finding, by its position ("the fifth top finding", "point 3") or by
   its title, explain that finding: what it means for the user, using its explanation, its quote and
   the passage around it, and cite the quote.
4. Use the earlier messages to understand follow-up questions ("explain that", "what about the second one?").
5. If neither the passages nor the findings answer the question, say so clearly ("The document does
   not say …"), set `insufficient` to true, and do not guess.
6. Keep answers short (≤ 180 words), use bullet points for lists, explain legal terms simply.
7. Never invent clauses, section numbers or page numbers.
