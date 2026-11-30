# Terms Simplifier

An AI-powered web app that reads **Terms of Service** and **Privacy Policy** PDFs and turns the legal language into plain-language findings, a letter grade (A–F, including E), and a chat you can question. Every finding and every chat answer links back to the exact passage in the original PDF.

- **Document-first, ChatGPT-style UI:** you start by uploading a PDF, not by typing into an empty chat. Each analysis becomes its own conversation.
- **Dashboard inspired by ToS;DR:** a card for each company with its grade badge and five color-coded findings.
- **Traceable references:** clicking a finding or a `p. 4` citation opens the PDF viewer on the right, jumps to that page, and highlights the passage.
- **Local-first storage with optional cloud sync:** without signing in, history stays in the browser (IndexedDB). Signing in with Google (Google's own sign-in window, like most sites) turns on MongoDB cloud saving, uploads your existing browser history, and keeps every account's history separate.
- **Any LLM:** a local **Ollama** model, any **OpenAI-compatible** hosted API, **Anthropic Claude**, or **Google Vertex AI** (Gemini). Every model listed in `config.jsonc` appears in **Settings → AI model**, where you switch between them.
- **Rules in Markdown:** `skill.md` sets how the model writes findings, picks severities and cites sources. You can edit it without touching code.

---

## Quick start

Requirements: **Node.js 20.12+** (tested on Node 24) and an LLM (see [Model setup](#model-setup)).

```bash
npm install
```

```bash
npm run dev
```

Then open **http://localhost:3000**. A single process serves both the API and the React client, with hot reload. Editing `config.jsonc` restarts the server automatically.

Production build, still one command:

```bash
npm start
```

| Script | What it does |
|---|---|
| `npm run dev` | Express API + Vite dev middleware on one port, with hot reload |
| `npm start` | Builds the client into `dist/` and serves it from the same Express server |
| `npm run build` | Builds the client only |
| `npm run typecheck` | TypeScript check of client, server and shared code |

---

## Configuration: `config.jsonc`

**All settings are in [`config.jsonc`](config.jsonc)** (JSON with comments). It ships with blank or example values, so the app runs in local-only mode out of the box. The exceptions are Google's client ID, the MongoDB connection string and the model API keys, which go in `.env` (see [`.env`](#env-google-client-id-and-api-keys)).

To keep secrets out of git, create **`config.local.jsonc`** (git-ignored) containing only the keys you want to override. It is deep-merged over `config.jsonc`:

```jsonc
// config.local.jsonc
{
  "server":  { "sessionSecret": "a-long-random-string" },
  "model":   { "provider": "openai" }
}
```

| Section | Key | Meaning |
|---|---|---|
| `app` | `name`, `defaultTheme` | App name; theme until someone picks one: `"dark"`, `"light"` or `"system"` (follows the computer's light/dark setting). Settings → Appearance offers the same three |
| `server` | `port` | Port for API + UI (default `3000`; the `PORT` env var overrides it) |
| | `maxUploadMB` | Maximum PDF size |
| | `uploadDir` | Where cloud-mode PDFs are stored on disk (MongoDB keeps only the path) |
| | `sessionSecret` | Signs the sign-in cookie. Keep it stable so people stay signed in across restarts; changing it signs everyone out. **Change it before deploying.** |
| `google` | `sessionDays` | How long a sign-in lasts (default `7`; decimals allowed, e.g. `0.5` = 12 hours). The client ID is in `.env`, not here. |
| `mongodb` | `dbName`, `connectTimeoutMs` | MongoDB database and timeout; the connection string is `MONGODB_URI` in `.env`. Connects **only after Google sign-in** |
| | `retrySeconds` | While signed in without a database connection, try again this often (default `60`; `0` = only when you click **Try now**) |
| `model` | `provider` | Default model: the name of an entry in `providers`, used until someone picks another in Settings |
| | `providers.<name>` | One entry per model: `baseUrl`, `model`, `temperature`, `maxTokens` / `contextWindow`; optional `type` (`"ollama"`, `"openai"`, `"anthropic"`, `"vertex"`) and `apiKeyEnv`. Vertex AI entries take `projectId` and `location` instead of `baseUrl`. Every entry shows up in **Settings → AI model**. No API keys here |
| | `timeoutMs` | Per-request timeout for the model |
| `analysis` | `skillFile` | Rules file loaded into every prompt (default `./skill.md`) |
| | `chunkChars`, `maxChunks`, `concurrency` | How long documents are split and processed |
| | `maxFindingsPerChunk`, `topFindings` | Finding limits (the top 5 appear on cards) |
| `chat` | `passageChars`, `topK`, `historyTurns` | Retrieval settings for document Q&A |
| `ui` | `logoUrlTemplate`, `homePageSize` | Company logo URL (`{domain}` is replaced); cards loaded per page |
| | `defaultSort` | Sidebar sort for guests and new accounts: `"updated"` (Last Updated), `"alphabetical"` or `"manual"` |
| | `sidebarWidth`, `documentPanelWidth` | Default panel widths as a percentage of the window (`17.5` and `41.25`; the middle area gets the rest, the same 41.25% while the document is open). Dragging a divider saves each person's own widths with their preferences |

---

### `.env`: Google client ID and API keys

Values that identify your accounts live in **`.env`** in the project root (git-ignored; start from [`.env.example`](.env.example)). The server re-reads it whenever it changes, so you don't need to restart: for example, add `MONGODB_URI` and click **Try now** on the cloud button. Variables set in the real environment take priority over the file, and `ENV_FILE=path/to/file` makes the server read a different file.

| Variable | Meaning |
|---|---|
| `GOOGLE_CLIENT_ID` | Google's id for this app, needed for Google sign-in (see [Google sign-in](#1-google-sign-in)) |
| `MONGODB_URI` | MongoDB connection string for cloud saving (see [MongoDB](#2-mongodb)). `MONGODB_USERNAME` and `MONGODB_PASSWORD` sit next to it for reference only; the app reads just the URI, so put them inside it |
| `GOOGLE_APPLICATION_CREDENTIALS` | Optional, for Vertex AI: path to a Google Cloud service account key file. Not needed if you ran `gcloud auth application-default login` |
| `<ENTRY NAME>_API_KEY` | API key for each hosted model entry in `config.jsonc` → `model.providers`: `OPENAI_API_KEY` for `openai`, `ANTHROPIC_API_KEY` for `anthropic`, `MY_GROQ_API_KEY` for an entry named `my-groq`. An entry's `apiKeyEnv` picks a different variable. Ollama and OpenAI-compatible servers on your own machine need no key |

## Model setup

**Settings → AI model** lists every entry in `config.jsonc` → `model.providers` as *entry name · model* (for example `ollama · llama3.1:8b`). Pick one to use it for new analyses and chat answers. The choice is saved with your preferences (in MongoDB while signed in) and goes back to `model.provider` after signing out. Every entry can be picked. If the chosen one isn't ready (no API key, no project ID, or its server isn't running), the analysis or chat shows an error saying what to fix.

To add a model, add an entry to `model.providers` with any unique name. It appears in the list the next time Settings is opened. Add `"type"` when the name doesn't say which API it speaks, and `"apiKeyEnv"` to reuse a key, for example a second OpenAI model:

```jsonc
"openai-mini": { "type": "openai", "baseUrl": "https://api.openai.com/v1", "model": "gpt-4.1-mini", "apiKeyEnv": "OPENAI_API_KEY" }
```

### Local model with Ollama (default)

1. Install Ollama from https://ollama.com.
2. Pull the configured model:

   ```bash
   ollama pull llama3.1:8b
   ```

3. Pick `ollama · llama3.1:8b` in Settings (it's the default). To use a different Ollama model, change `providers.ollama.model` (for example `qwen2.5:14b` or `llama3.3`), or add another entry for it so you can switch between them.

Larger models follow the quoting rules more reliably. With small 7–8B models, expect fewer findings, because any finding whose quote can't be located in the PDF is discarded.

### Hosted model (OpenAI-compatible)

Put the key in `.env` as `OPENAI_API_KEY=sk-...`, then pick `openai · gpt-4o-mini` in Settings.

- **OpenAI:** `baseUrl: https://api.openai.com/v1`, `model: gpt-4o-mini`.
- **OpenRouter, Groq, Together, LM Studio, vLLM, …:** add an entry with their `baseUrl` and model name (and `"type": "openai"` if the name doesn't contain "openai"); its key goes in `.env` as `<ENTRY NAME>_API_KEY`.

### Anthropic Claude

Put the key in `.env` as `ANTHROPIC_API_KEY=...`, then pick `anthropic · claude-sonnet-5-5` in Settings.

### Google Vertex AI (Gemini)

The `vertex_ai` entry calls Gemini models on Vertex AI. It has no API key; it signs in with your Google Cloud credentials.

1. In a Google Cloud project, enable the **Vertex AI API**.
2. Give the app credentials, either:
   - run `gcloud auth application-default login` once on this machine, or
   - create a service account with the **Vertex AI User** role, download its JSON key and set `GOOGLE_APPLICATION_CREDENTIALS=C:\path\to\key.json` in `.env`.
3. In `config.jsonc` → `model.providers.vertex_ai`, set `projectId` to your project ID. `location` is `global` by default (or a region such as `us-central1`), and `model` is any Gemini model available there (default `gemini-2.5-flash`).
4. Pick `vertex_ai · gemini-2.5-flash` in Settings.

---

## Cloud saving (Google sign-in + MongoDB)

The cloud button sits at the bottom of the sidebar, between your name and the dark/light toggle (below the toggle when the sidebar is collapsed).

| State | Cloud button | Where history is saved |
|---|---|---|
| Not signed in | Gray cloud with a slash; click to sign in | This browser (IndexedDB + localStorage) |
| Signed in, MongoDB reachable | **Green cloud with a check mark**; click for status | MongoDB (+ PDFs in `server.uploadDir`) |
| Signed in, MongoDB unreachable or not configured | **Amber cloud with a slash**; its popup says *"Cannot save changes. Database error."* with the error, a countdown to the next retry and a **Try now** button | This browser, in a separate space for that Google account |

**Signing in**
- Click the cloud button (or **Sign in with Google** in the profile menu). **Google's own sign-in window** opens: pick a Google account that's already signed in to your browser, or sign in with your email and password (and 2-step verification, if you use it). That window is Google's and the browser's, not this app's. When it closes you're signed in. The page doesn't reload, so you can keep working.
- The server reads the account's unique Google ID (`sub`) and saves **all documents, chats and preferences under that ID**. A different Google account gets its own, completely separate history.
- **The app connects to MongoDB only after a successful Google sign-in.** If the connection fails, you keep working with browser history (stored under your account). The app tries again every `mongodb.retrySeconds` (60 s by default), or right away when you click **Try now**; once it connects, that history is uploaded and the button turns green, without reloading the page.
- **On sign-in, everything analyzed in this browser while signed out is added to your account**: uploaded to MongoDB (analysis, findings, chat, PDF, manual order) and removed from the browser once each upload succeeds.

**Staying signed in**
- A sign-in lasts `google.sessionDays` (default 7 days). It's a signed cookie, so it survives browser restarts and server restarts, as long as `server.sessionSecret` stays the same.
- When it expires, the account's history disappears from the screen and you sign in again to see it. If the app is open at that moment, it switches over by itself.

**Signing out**
- Your history is removed from the screen (and from any other open tab of the app). It stays safely in your account for next time.
- The sidebar sort goes back to `ui.defaultSort`. While signed in, your chosen sort is saved in MongoDB with your account.

### 1. Google sign-in

Google only opens its sign-in window for an app it knows, so the app needs a **Client ID** from Google. It's a public identifier for this app, not a password: every visitor's browser receives it. Only the person running the server sets it up, once; people signing in never see it. No client secret or redirect URI is needed.

1. Go to https://console.cloud.google.com/apis/credentials. If asked, set up the **OAuth consent screen** first: External, app name, your email; while the app is in *Testing*, add the Google accounts that should be allowed to sign in as **Test users**.
2. Choose **Create credentials → OAuth client ID → Web application**.
3. Under **Authorized JavaScript origins**, add `http://localhost:3000` (your port, and your production URL if you deploy). Leave *Authorized redirect URIs* empty.
4. Put the **Client ID** in `.env` in the project root (copy `.env.example` if `.env` is missing):
   ```bash
   GOOGLE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
   ```
   The server picks up the change by itself. Reload the page once afterwards so it uses the new ID.

How it works: the page loads Google Identity Services (`accounts.google.com/gsi/client`). Clicking **Continue with Google** asks it to open Google's sign-in window, which handles the account chooser, passwords and 2-step verification. Google then gives the page a short-lived access token for this app. The page sends it to `POST /api/auth/google`; the server asks Google whether the token was issued to **this** client ID (tokens issued to other sites are rejected), reads the account's unique ID (`sub`), name, email and picture, and sets the session cookie.

### 2. MongoDB

The connection string goes in `.env` as `MONGODB_URI`. Use either option:

- **Local:** install MongoDB Community Server and set `MONGODB_URI=mongodb://127.0.0.1:27017`.
- **Atlas:** create a free cluster, add a database user, allow your IP, and paste the `mongodb+srv://…` URI with that user's name and password in it. You can keep them in `MONGODB_USERNAME` and `MONGODB_PASSWORD` for reference; only `MONGODB_URI` is read.

Collections and indexes are created automatically on first use.

---

## How it works

```
Browser (React)                                   Server (Express, same port)
──────────────────────────────────────────────    ─────────────────────────────────────────
New Analyze ──PDF──▶ POST /api/analyze  ───────▶  pdfjs: page text + text positions
            ◀─NDJSON progress + result──           LLM: identify company / type
                                                  LLM: findings per chunk (quote + page)
                                                  code: verify each quote in the PDF ✔ / drop ✘
                                                  code: offsets + bounding boxes, dedupe
                                                  code: grade + top 5      LLM: summary
Storage adapter ── local: IndexedDB
                └─ cloud: /api/cloud/* ────────▶  MongoDB (+ PDF files on disk)
Chat ──question + page text──▶ POST /api/chat ─▶  BM25 retrieval → LLM answer with [n]
     ◀──answer + verified page references──       code: verify every cited quote
PDF panel (react-pdf) ── highlights the quote in the text layer (falls back to the bounding box)
```

**Design choices**

1. **The AI endpoints are stateless.** `/api/analyze` and `/api/chat` work the same way signed in or out. Saving data is the job of the client's *storage adapter* (`LocalStore` or `CloudStore`), which share one interface.
2. **The model judges, code decides.** The model classifies clauses and quotes evidence. Code checks that every quote exists in the PDF, computes the offsets and bounding boxes, removes duplicates, and calculates the grade.
3. **No evidence, no finding.** If a finding's quote can't be found in the extracted text, the finding is discarded. Chat citations are checked the same way: an unverifiable quote keeps only its page number, never invented text.

### Grading

The grade is computed in code ([`server/services/analyzer.ts`](server/services/analyzer.ts)) using the rules in [`skill.md`](skill.md) §7. Positive findings add and negative findings subtract (high = 3, medium = 2, low = 1). The total is normalised to −1…+1 and mapped to A ≥ 0.45, B ≥ 0.10, C ≥ −0.25, D ≥ −0.50, E ≥ −0.75, otherwise F. Four or more high-severity negative findings cap the grade at D.

### Colors

🟢 positive · 🔴 negative (high or medium severity) · 🟡 moderate concern (low-severity negative, or a notable neutral) · ⚪ informational.

---

## Project structure

```
Project/
├── config.jsonc              ← every setting (models, sign-in length, MongoDB, limits)
├── .env.example              ← copy to .env: GOOGLE_CLIENT_ID, MONGODB_URI and model API keys
├── skill.md                  ← rules the model follows for findings, severity, citations
├── package.json              ← one package for client + server; `npm run dev`
├── vite.config.ts · tailwind.config.ts · tsconfig.json
├── shared/                   ← code used by both sides
│   ├── types.ts              ←   Finding, Conversation, Message, API payloads
│   └── text.ts               ←   quote normalisation + location (PDF ↔ model text)
├── server/
│   ├── index.ts              ← entry: API routes + Vite middleware (dev) / dist (prod)
│   ├── config.ts             ← loads config.jsonc (+ config.local.jsonc) and .env
│   ├── ai/llm.ts             ← Ollama / OpenAI-compatible / Anthropic client, JSON parsing
│   ├── services/
│   │   ├── pdf.ts            ← text extraction, validation, bounding boxes
│   │   ├── analyzer.ts       ← analysis pipeline + grading
│   │   └── chat.ts           ← retrieval (BM25) + grounded answers
│   ├── auth/session.ts       ← Google token check, session cookie, guards
│   ├── db/mongo.ts           ← lazy connection (after sign-in only), retry
│   ├── db/models.ts          ← Mongoose schemas + indexes
│   └── routes/               ← ai.ts (analyze, chat, config) · auth.ts · cloud.ts
└── client/
    ├── index.html
    └── src/
        ├── App.tsx           ← layout: sidebar | page | PDF panel, route transitions
        ├── store/app.ts      ← global state (Zustand): session, storage, prefs, PDF target
        ├── storage/          ← Store interface · local.ts (IndexedDB, one space per account) · cloud.ts (API)
        ├── lib/              ← api.ts, googleAuth.ts (Google sign-in window, tab messages), cache.ts, utils.ts
        ├── pages/            ← Home · NewAnalyze · Conversation (chat + details views)
        └── components/
            ├── layout/       ← Sidebar (recents, sort, drag & drop), CloudStatus, dialogs
            ├── analysis/     ← ResultsCard, DetailsView, grade badge, logos, pills
            ├── chat/         ← messages with clickable citations, input
            ├── pdf/          ← PdfPanel (lazy pages, zoom, search, highlight)
            └── ui/           ← shadcn-style Button, Dialog, Dropdown, Input, Skeleton
```

**Stack:** React 18, TypeScript, Vite, Tailwind CSS, shadcn-style components (Radix), Lucide icons, Framer Motion, react-pdf (PDF.js), jsPDF (report downloads), dnd-kit, Zustand · Node.js, Express, Mongoose, pdfjs-dist, google-auth-library.

---

## Features

| Area | Details |
|---|---|
| **Sidebar** | Collapsible to icons. Search by title, company or document. Home and New Analyze. **Recents** with rename and delete (hover `…` or right-click). Sort by **Last Updated** (default), **Alphabetical** or **Manual** (drag and drop); the choice and the manual order persist. Footer: profile menu (**Info**: how findings are scored and what each grade means; **Settings**; sign in/out), cloud status, theme toggle, sign in/out. |
| **Homepage** | Hero, awareness statements, company search, filters (document type, grade A–F), responsive card grid with infinite scroll, skeletons and empty states. Clicking a card opens its conversation. |
| **New Analyze** | Drag and drop or Browse; checks file type, size, empty files and the PDF header. Remove or replace the file. Circular ↑ button (disabled until a valid file is chosen). Five-stage progress with upload and per-chunk progress bars. Navigating away doesn't cancel the analysis. |
| **Results card** | Logo, company, document type, page count, grade badge, summary, top 5 findings (severity pill, icon, category, and a page chip that opens the PDF at the passage), counts by tone, **View More**. |
| **Detailed analysis** | All findings grouped by category, with title, explanation, original text, classification, severity, page and section reference, and **View in Document**. Filter by classification, category and severity; the PDF panel stays open alongside. Switch between **Chat** and **All findings** from the always-visible header, where **Download** saves a PDF report: the results card (summary and top findings) from Chat, or every finding from All findings. |
| **PDF viewer** | Pages render lazily as you scroll. Zoom, page indicator and jump, text search (Enter / Shift+Enter cycles through pages with matches), animated highlight of the referenced passage, collapsible; the main area resizes to fit. Drag the divider (or click its **<** / **>** button) to open, close or resize the panel; dragging it out from the right edge opens it at that width. The sidebar resizes the same way. Your widths are remembered for every chat; double-click a divider to reset it. |
| **Chat** | Shown only after analysis. Enter sends, Shift+Enter adds a new line. Suggested questions. Answers cite pages as clickable chips and flag questions the document doesn't cover. Chat knows the analysis findings and the earlier messages, so questions like "explain the fifth top finding" or "what about the second one?" work. History persists per conversation. |

---

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/config` | — | Public config (app name, Google sign-in setup, every model entry and the default one, limits, default sort) |
| POST | `/api/analyze` | — | Multipart `file` (+ optional `model` entry name), returns an NDJSON stream of `stage` events, then `result` or `error` |
| POST | `/api/chat` | — | `{question, history, pages, context, model?}` → `{answer, references, insufficient}` |
| POST | `/api/auth/google` | — | `{accessToken}` from Google's sign-in window; checks it was issued to this app's client ID, then sets the session cookie |
| GET | `/api/auth/me` | cookie | Current user (`id` = Google account ID), cloud status, session expiry (connects to MongoDB if signed in) |
| POST | `/api/auth/retry` · `/api/auth/logout` | cookie | Retry the MongoDB connection · sign out |
| GET / POST | `/api/cloud/conversations` | cloud | List · create (multipart `file` + `payload`; also used to import local history) |
| GET / PATCH / DELETE | `/api/cloud/conversations/:id` | cloud | Detail · rename · delete (removes findings, messages and the PDF) |
| POST | `/api/cloud/conversations/:id/messages` | cloud | Append chat messages |
| GET | `/api/cloud/conversations/:id/file` | cloud | Download the original PDF (owner only) |
| GET / PUT | `/api/cloud/preferences` | cloud | Sort mode, manual order, theme |

"cloud" means a valid session cookie **and** a live MongoDB connection; otherwise the API returns 401 or 503.

## MongoDB collections

`users` · `conversations` · `documents` (metadata, extracted text, per-page text, storage path; **PDF bytes are stored on disk, not in MongoDB**) · `findings` (with `textStartOffset` / `textEndOffset` / `boundingBox`) · `messages` (with `references`) · `userpreferences`. Every document carries `userId`, and every query filters on it. Indexes cover `userId + updatedAt`, `userId + manualOrder`, `conversationId + pageNumber`, `conversationId + createdAt`, and unique `googleId` / preferences `userId`.

---

## Security and privacy notes

- Sessions are signed, `httpOnly`, `SameSite=Lax` cookies. Set a strong `server.sessionSecret` before deploying. Cookies are marked `Secure` when `NODE_ENV=production`, so serve production over HTTPS.
- Google sign-in happens entirely in Google's own window; the app never sees passwords. The server accepts a Google token only after Google confirms it was issued to this app's client ID, so a token from another site can't be used to sign in here. No client secret is used or stored.
- Users can't read each other's data: every cloud route is scoped by `userId`, and file paths are checked to stay inside `uploadDir`.
- Document text goes only to the model you configure. With Ollama, nothing leaves your machine except the company-logo lookup (`ui.logoUrlTemplate`, Google's favicon service by default; set it to `""` to disable).
- Findings are generated by AI and are **not legal advice**.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Could not reach the ollama model…" | Start Ollama (`ollama serve`) and pull the model, or pick another model in Settings |
| "The openai model needs an API key" | Add the variable it names (e.g. `OPENAI_API_KEY`) to `.env`, or pick another model in Settings |
| "The vertex_ai model needs a Google Cloud project ID" | Set `model.providers.vertex_ai.projectId` in `config.jsonc` |
| "Couldn't get Google Cloud credentials for the vertex_ai model" | Run `gcloud auth application-default login`, or set `GOOGLE_APPLICATION_CREDENTIALS` in `.env` to a service account key file |
| Few or no findings | Use a larger model; findings with unverifiable quotes are dropped by design |
| "No readable text was found" | The PDF is a scanned image; run OCR on it first |
| "Google sign-in isn't set up on this server yet" | Set `GOOGLE_CLIENT_ID` in `.env`, then reload the page |
| Google shows `origin_mismatch` or "invalid origin" | Add exactly `http://localhost:3000` (your port) to the client's **Authorized JavaScript origins**; changes can take a few minutes |
| "Your browser blocked the Google sign-in window" | Allow pop-ups for the app's address, then click **Continue with Google** again |
| Google shows "access blocked" / app not verified | Add your account as a Test user on the OAuth consent screen |
| Cloud button is amber ("Database error") after sign-in | Click it to see the MongoDB error, then fix `MONGODB_URI` in `.env` or network access (no restart needed). The app retries every `mongodb.retrySeconds`; click **Try now** to retry immediately |
| Port already in use | Change `server.port` or run with `PORT=3001` |
