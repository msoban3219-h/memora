# Memora: Architecture

Status: implemented. This describes the design as built. [The checklist](03-roadmap.md) records what has been verified.
Versions, prices and limits were checked on 2026-12-30 against the npm registry and vendor documentation.

Related: [Database and API design](02-database-and-api.md) · [Checklist](03-roadmap.md) · [Deployment](04-deployment.md)

## 1. Product architecture

Memora does three things: **capture** (save anything), **understand** (extract, index and organise it), and **recall** (search it or ask about it, with sources).

| Capability | User-facing features                                                               | Depends on                 |
| ---------- | ---------------------------------------------------------------------------------- | -------------------------- |
| Capture    | Notes, text, PDF, DOCX, images, URLs, drag and drop                                | Storage, validation, queue |
| Understand | Extraction, OCR, embeddings, suggested category, tags and summary                  | Background jobs, Gemini    |
| Recall     | Keyword, semantic and hybrid search, AI assistant with citations, related memories | Search indexes, RAG        |
| Organise   | Collections, tags, favorites, archive, trash, version history                      | MongoDB                    |
| Reflect    | Dashboard, weekly insights, usage analytics                                        | Scheduled jobs             |
| Control    | Sharing, export, AI consent, sessions, theme                                       | Auth                       |

Two product rules shape the design:

1. **The app is useful without AI.** If the user has not consented to AI processing, or Gemini is down, saving, organising and keyword search still work.
2. **An answer without evidence is a failure.** The assistant cites saved sources or says it could not find the answer.

## 2. System architecture

```mermaid
flowchart TB
    user([User browser])

    subgraph app[One Next.js app on Vercel]
        subgraph client[Website: React]
            ui[Pages and components]
            query[TanStack Query: server state]
            store[Zustand: interface state and access token]
        end
        subgraph server[API: Express inside a Next.js route]
            mw[Middleware: rate limit, auth, validation]
            modules[Feature modules: auth, memories, search, chat]
            rag[RAG service]
        end
        subgraph background[Background jobs]
            ingest[Document pipeline]
            enrich[Enrichment and insights]
            clean[Purge and recovery sweeps]
        end
    end

    cron([Vercel Cron, daily])
    mongo[(MongoDB Atlas: data, files, rate limits, text and vectors)]
    gemini[[Gemini API]]

    user --> ui
    ui --> query
    ui --> store
    query -->|REST and SSE over HTTPS| mw
    mw --> modules
    modules --> rag
    modules --> mongo
    modules -->|after the response| background
    cron --> clean
    rag --> mongo
    rag --> gemini
    ingest --> mongo
    ingest --> gemini
    enrich --> mongo
    enrich --> gemini
    clean --> mongo
```

This is a **modular monolith**. Next.js serves the pages, and one catch-all route, `apps/web/src/pages/api/[...path].ts`, hands every `/api` request to the Express app. Website and API therefore share one address, one deployment and one login cookie.

Three choices need a reason:

- **Express stays, inside Next.js.** Rewriting about 60 endpoints as route handlers would add risk and no feature. Express is also independent of the host: the same app runs on Vercel, in Docker or alone in tests.
- **The API uses the Pages Router, the pages use the App Router.** Only a Pages API route gives Express the real Node.js request and response, which it needs for uploads and streaming.
- **The screens are client components.** They show private data that needs the access token, and that token exists only in the browser's memory. Next.js provides routing, the document, its security headers and the server.

### Running without a permanent server

Vercel starts copies of the app when visits arrive and may stop them afterwards. That changes four things:

| Need            | On a permanent server                | On Vercel                                                                             |
| --------------- | ------------------------------------ | ------------------------------------------------------------------------------------- |
| Background jobs | Worker process with BullMQ and Redis | After the response, kept alive with `waitUntil` for at most five minutes              |
| Lost jobs       | BullMQ retries                       | Every job is also a MongoDB record. A sweep on visits and once a day starts it again  |
| Files           | A folder, or S3                      | MongoDB GridFS, or S3                                                                 |
| Rate limits     | Redis                                | MongoDB for sign-in, upload and AI limits. The general limit is counted per copy only |

The left column still works: set `REDIS_URL` and start `worker.ts`. Docker Compose does this.

### Request path

`route → validate → authenticate → controller → service → repository → MongoDB`

- **Routes** declare the path, middleware and schema.
- **Controllers** translate HTTP to a service call and back. No business rules.
- **Services** hold business rules and know nothing about Express, so the worker can reuse them.
- **Tenant guard.** A Mongoose plugin makes any query on private data throw unless it filters by `userId`. System jobs must opt out explicitly with `allTenants`. This replaced the repository layer first planned, because it cannot be bypassed by forgetting to use it.

### Repository layout

```text
memora/                       repository root
  apps/
    web/src/
      app/                    Next.js routes: one small file per address
      pages/api/[...path].ts  hands /api requests to Express
      proxy.ts                Content-Security-Policy with a new nonce per visit
      screens/                what the routes show
      components/  layouts/  hooks/  lib/  stores/
    api/src/
      handler.ts              entry point used by Next.js
      server.ts               entry point for development
      worker.ts               optional worker for a server of your own
      config/                 validated environment, database, redis, logger
      modules/                auth, users, memories, collections, conversations,
                              insights, notifications, sharing, usage
      ai/                     provider, extraction, chunker, search drivers, rag
      jobs/                   queue, handlers, ingestion
      middleware/  utils/
    api/tests/
  packages/shared/            Zod schemas and the types inferred from them
  docker/  docs/  .github/workflows/
```

Changes from the structure in the brief:

- Each module keeps its model, service and data mapping together. A feature then lives in one folder.
- `packages/shared` holds the Zod schemas. One schema drives the React form, the API validation, the TypeScript type and the OpenAPI document.
- `worker.ts`, `insights` and `sharing` are added.

## 3. Key flows

### Document ingestion

```mermaid
sequenceDiagram
    actor U as User
    participant A as API
    participant S as File storage
    participant M as MongoDB
    participant Q as Job queue
    participant W as Background job
    participant G as Gemini

    U->>A: Upload file
    A->>A: Check size, extension and real file signature
    A->>S: Store under a random private key
    A->>M: Transaction: Memory, Document, ProcessingJob
    A->>Q: Enqueue job id
    A-->>U: 202 Accepted, status uploaded
    Q->>W: Deliver job
    W->>M: Status extracting_text
    W->>S: Read file
    W->>W: Extract text page by page
    opt Page has almost no text and AI consent is on
        W->>G: OCR the page image
    end
    W->>W: Normalise and chunk
    W->>M: Status generating_embeddings
    W->>G: Embed each chunk
    W->>M: Insert new chunks, switch active version, delete old chunks
    W->>M: Status completed, create notification
    U->>A: Poll status while not finished
```

Reliability decisions:

- **Lost jobs.** The job record is committed with the memory. If the process stops, a sweep finds jobs that are queued or running for too long and starts them again. After eight attempts the document is marked as failed, so one that never finishes cannot loop forever.
- **Duplicate runs.** Jobs are idempotent. Chunks are written under a new `version`, and search only trusts the version the memory points to. A crash halfway never exposes partial results.
- **Retries.** Temporary errors (429, 5xx, timeouts) retry with exponential backoff. Permanent errors (encrypted or corrupt file) fail at once with a clear message. Users can retry failed jobs.

### Asking a question

```mermaid
sequenceDiagram
    actor U as User
    participant A as API
    participant G as Gemini
    participant M as MongoDB

    U->>A: Question
    A->>M: Load recent turns
    A->>G: Plan: standalone query, filters, intent
    A->>G: Embed query
    par
        A->>M: Vector search filtered by userId
    and
        A->>M: Text search filtered by userId
    end
    A->>A: Fuse rankings, limit chunks per memory
    A->>M: Re-check ownership, deletion and version
    alt Not enough evidence
        A-->>U: Could not find this in your memories
    else Evidence found
        A-->>U: SSE sources
        A->>G: Grounded prompt
        G-->>A: Token stream
        A-->>U: SSE text deltas
        A->>A: Validate citation markers
        A->>M: Save message, citations and token usage
        A-->>U: SSE done
    end
```

## 4. RAG pipeline

### Indexing

| Step      | Design                                                                                                           | Why                                                         |
| --------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Extract   | `unpdf` for PDF, `mammoth` for DOCX, `@mozilla/readability` for web pages                                        | PDF pages stay separate, so page citations are exact        |
| OCR       | Only for images and for PDF pages with almost no text. The page is rendered and sent to Gemini                   | Avoids paying for pages that already contain text           |
| Normalise | Unicode NFKC, rejoin hyphenated line breaks, collapse whitespace                                                 | Cleaner matching                                            |
| Chunk     | About 500 tokens with about 15% overlap, split on headings, paragraphs, then sentences. Never crosses a PDF page | Small enough to be precise, large enough to be meaningful   |
| Embed     | `gemini-embedding-2` at 768 dimensions, one request per chunk                                                    | See the note below                                          |
| Store     | Vectors as BSON `BinData` float32                                                                                | About 3 KB per vector, far smaller than an array of doubles |

DOCX files have no reliable page numbers, so their citations use the nearest heading.

**Two traps in the current embedding model:**

- `gemini-embedding-2` returns **one combined vector** when given several inputs in one call. The common "embed this array of chunks" pattern would silently corrupt the index.
- It does not accept `task_type`. Documents must be sent as `title: {title} | text: {content}` and queries as `task: question answering | query: {content}`.

Vectors from different models are not comparable, so each chunk records its model and dimensions. Changing the model means re-indexing.

### Retrieval

1. **Plan.** A small model returns validated JSON: a standalone query, filters (type, category, dates) and an intent. "The three algorithms I saved last month" becomes a query plus a date range. If planning fails, the raw question is used.
2. **Route by intent.** "Summarise my last uploaded PDF" is a lookup, not a similarity search, so it loads that document's chunks directly. "Compare these two documents" retrieves from each document separately.
3. **Search twice.** Vector search finds meaning. Text search finds exact names, codes and acronyms that embeddings miss.
4. **Fuse** with Reciprocal Rank Fusion: `score = Σ 1 / (60 + rank)`. It uses ranks because the two raw scores are on different scales.
5. **Gate.** Reload the parent memories by `userId` and drop anything deleted or outdated.
6. **Abstain** when the best vector score is below a threshold and there is no strong keyword match. The default of 0.45 is a starting guess until the evaluation is run with a real key.

Fusion runs in the API, not in MongoDB's `$rankFusion` stage. That stage is a valid alternative on MongoDB 8.0+, but doing it here keeps the raw scores needed for step 6 and makes the logic unit-testable.

### Generation

- Each passage is given a label (`S1`, `S2`) and wrapped in clear delimiters. The model must cite labels after each claim.
- The server checks every label. Unknown labels are removed, so a citation can never point to a source that was not retrieved. This proves the source is real, **not** that it supports the sentence. The evaluation set measures that second part.
- Statements from sources and the model's own suggestions are returned in separate sections and styled differently.

### Prompt injection

Uploaded text is untrusted and may contain "ignore your instructions". No prompt fully prevents this, so the design limits what a successful attack could do:

- The answering model has **no tools**. It cannot fetch, write, delete or send.
- Retrieval is filtered by `userId` in code. The model never chooses whose data is read.
- Planner output is validated by a schema, and `userId` is not part of that schema.
- Answers render as sanitised Markdown with **no remote images**, which blocks a known data-leak technique.

### Evaluation

A small labelled set of documents and questions, including unanswerable and adversarial ones, reports recall@k, citation correctness and correct-refusal rate. It runs on demand because it uses the real API.

## 5. Security design

| Risk                    | Control                                                                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cross-tenant access     | The tenant guard, a mandatory filter in both search indexes, a re-check after retrieval, and dedicated tests. Another user's id returns 404, not 403                                                                                  |
| Stolen tokens           | 15-minute access token held in memory only. Refresh token in an `HttpOnly`, `Secure` cookie, rotated on every use, stored hashed. Reusing an old one revokes that session                                                             |
| Stolen passwords        | Optional two-factor codes (RFC 6238). The secret is encrypted with AES-256-GCM and tied to its user. A code works once, guesses are limited per account, and Google sign-in cannot skip it. Recovery codes are stored as keyed hashes |
| CSRF                    | Only the auth endpoints use cookies. They use `SameSite` and an `Origin` check                                                                                                                                                        |
| Account discovery       | Identical responses for unknown email and wrong password, and for password reset                                                                                                                                                      |
| Password handling       | bcrypt cost 12. Maximum 72 **bytes**, because bcrypt ignores anything longer                                                                                                                                                          |
| Malicious files         | Signature check, size and 300-page limits, decompression limits for DOCX, depth and size limits for HTML, parsing with a timeout                                                                                                      |
| File access             | Private storage. Short-lived signed URLs issued after an ownership check                                                                                                                                                              |
| SSRF through saved URLs | HTTP(S) only, block private and metadata IP ranges, pin the resolved IP, re-check every redirect, cap time and size                                                                                                                   |
| Injected scripts        | Strict Content-Security-Policy. A script runs only with the nonce of that visit                                                                                                                                                       |
| Shared links            | 256-bit random token stored hashed, optional expiry, revocable, limited field list, `noindex`                                                                                                                                         |
| Abuse and cost          | Rate limits per IP and per user, plus a daily AI token budget per user                                                                                                                                                                |
| Leaked secrets          | Environment validated at startup, `.env` ignored by git and left out of the build, tokens and content redacted from logs                                                                                                              |

Known trade-off: a revoked session's access token stays valid until it expires, at most 15 minutes. Checking the session on every request would close this at the cost of a database read. Sensitive actions such as changing a password will do that check.

### AI privacy

Google's pricing page states that **free-tier Gemini content is used to improve its products, and paid-tier content is not**. For a personal memory app this matters:

- Use only sample documents while developing on the free tier.
- Enable billing before inviting real users.
- AI processing is an explicit opt-in per user, and every AI job checks it.

## 6. Technology decisions

### Constraints that change the obvious choice

| Finding                                                                                                                              | Decision                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| TypeScript 7.1 is current, but `typescript-eslint` 8.79 supports only `<6.1.0`                                                       | Pin **TypeScript 6.0.3**                                                                             |
| `@langchain/google-genai` still depends on the older `@google/generative-ai` SDK. LangChain says `@langchain/google` will replace it | Use **`@langchain/google`** (`ChatGoogle`). It is pre-1.0, so pin it and hide it behind an interface |
| `@langchain/google` exports no embeddings class                                                                                      | Use Google's own **`@google/genai`** for embeddings                                                  |
| An Atlas free cluster allows **3** search and vector indexes in total, 0.5 GB and 100 operations per second                          | Use two indexes. Title suggestions use an ordinary query. Keep vectors small                         |
| Vercel refuses requests over 4.5 MB and stops functions after 5 minutes on the free plan                                             | Uploads are limited to 4 MB there, and long jobs are restarted or marked as failed                   |
| BullMQ loses jobs if Redis evicts keys                                                                                               | If Redis is used, set `maxmemory-policy noeviction`                                                  |

### Gemini models

| Use                               | Model                   | Paid price per 1M tokens (input / output) |
| --------------------------------- | ----------------------- | ----------------------------------------- |
| Answers and insights              | `gemini-helium`         | $1.50 / $7.50                             |
| Planning, tagging, summaries, OCR | `gemini-3.5-flash-lite` | $0.30 / $2.50                             |
| Embeddings                        | `gemini-embedding-2`    | $0.20 / not applicable                    |

If the chosen model is busy or silent for 15 seconds, the other configured model (`AI_FAST_MODEL`, or `AI_CHAT_MODEL` when the fast one was chosen) answers instead and the busy one is skipped for two minutes. The model is never changed in the middle of an answer, and each answer stores the model that wrote it.

All three have a free tier. Names are configuration, because Google retires models often. Settings offer an allowlist, never a free-text model name.

### Dependencies

| Area                | Packages (current version)                                                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web core            | next 16.5, react 19.3, @vercel/functions 4.0, tailwindcss 4.3, shadcn/ui, lucide-react 1.97                                                                           |
| Web state and forms | @tanstack/react-query 5.109, zustand 5.1, react-hook-form 7.94, @hookform/resolvers 7.1, zod 4.6                                                                      |
| Web interface       | motion 15.0 (the current name of Framer Motion), recharts 3.11, cmdk 1.1, sonner 2.0, react-markdown 10.1                                                             |
| API core            | express 5.3, mongoose 9.14, ioredis 6.2, bullmq 6.9, pino 10.4, pino-http 11.0                                                                                        |
| API security        | helmet 9.0, express-rate-limit 8.7, rate-limit-redis 6.0, bcrypt 6.0, jose 6.3, cookie-parser 1.4, google-auth-library 11.4                                           |
| Files and web pages | multer 2.5, file-type 22.4, @aws-sdk/client-s3 3.x, unpdf 3.1, @napi-rs/canvas 1.2, mammoth 1.13, @mozilla/readability 0.6, linkedom 0.18, undici 8.14, ipaddr.js 2.5 |
| AI                  | @langchain/core 1.5, @langchain/google 0.2, @langchain/textsplitters 1.0, @google/genai 3.12                                                                          |
| API docs and email  | @asteasolutions/zod-to-openapi 9.3, swagger-ui-express 5.0, nodemailer 11.4                                                                                           |
| Testing             | vitest 5.1, supertest 7.3, @testing-library/react 16.3, msw 3.0, mongodb-memory-server                                                                                |

`htmlparser2` is overridden to version 12 in the root `package.json`, because linkedom asks for a version with known denial-of-service flaws.

Choices where the brief allowed options:

- **Files in MongoDB (GridFS) on the free setup.** They are private documents, not public media, so Cloudinary does not fit. GridFS needs no second account. The free cluster holds 0.5 GB in total, so use the S3 driver for more than a demo.
- **Vitest over Jest.** It is fast, needs little configuration and works across the whole repository.
- **npm workspaces, no Turborepo.** Three packages do not need a build orchestrator.
- **Gemini for OCR.** It avoids running a heavy OCR engine on a small server. Without AI consent, image text is not extracted, and the interface will say so.
- **LangChain where it helps:** chat model, structured output, prompt templates and text splitting. Retrieval is written by hand, because tenant isolation and scoring should be visible in our own code.

## 7. Environments and deployment

| Part            | Development                                              | Vercel                          | Your own server (Docker)     |
| --------------- | -------------------------------------------------------- | ------------------------------- | ---------------------------- |
| Website         | `next dev` on port 5173                                  | Next.js                         | Next.js, standalone build    |
| API             | `tsx watch` on port 4000, reached through `/api` on 5173 | Inside Next.js                  | Inside Next.js               |
| Background jobs | Inside the API                                           | After the response, daily sweep | Worker with BullMQ and Redis |
| MongoDB         | `npm run db`, a local replica set                        | Atlas                           | Container, or Atlas          |
| Files           | Local folder                                             | GridFS                          | Volume, or S3                |

**Search drivers.** `SEARCH_DRIVER=local` compares vectors inside the API and uses MongoDB's own text index. It suits development, a demo and small data: about 0.3 seconds for 5,000 passages. `atlas` uses Atlas Vector Search and Atlas Search.

- **Domains.** Website and API always share one address, so browsers never treat the sign-in cookie as third-party.
- **Tests.** Most integration tests use `mongodb-memory-server` as a replica set, which supports transactions. Real vector search tests need Atlas or MongoDB's `mongodb-atlas-local` Docker image. They are set up to run in CI with that image.

## 8. Assumptions

1. The product is named **Memora**, chosen after the brief, which called it Recall.
2. One user equals one tenant. There are no teams or shared workspaces.
3. The interface is in English. Search works on other languages, with text ranking tuned for English.
4. Limits are 20 MB per file and 300 pages per PDF, both configurable. On Vercel a file can have at most 4 MB.
5. Deleted memories can be recovered for 30 days.
6. Billing and payments are out of scope.
