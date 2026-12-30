# Memora

**A private place for notes, documents, screenshots and links that you can search by meaning and ask questions about.** Answers cite the exact memory and page they came from, or say that nothing was found.

React 19 · TypeScript · Express 5 · MongoDB · Redis and BullMQ · Gemini · Docker

**Live app:** [memora-nine.vercel.app](https://memora-nine.vercel.app/)

> **Status.** The web app is deployed. The parts that need outside services (Gemini, Atlas Search, S3, email, Google sign-in) are written but have not been run against the real services yet. See [what is verified](docs/03-roadmap.md#verification).

## What it does

- **Capture:** Markdown notes, text, PDF, DOCX, images and web pages, with drag and drop
- **Find:** keyword, semantic and combined search with filters and suggestions
- **Ask:** streamed answers with page-level citations, kept apart from the assistant's own suggestions
- **Organise:** collections, tags, favorites, archive, version history, and a trash with 30-day recovery
- **Reflect:** suggested tags and summaries, related memories, duplicates, weekly insights, usage charts
- **Control:** two-factor sign-in with recovery codes, optional Google sign-in, opt-in AI, revocable share links, Markdown and JSON export, session list, account deletion

Without a Gemini key, everything except the AI features works.

## Run it

You need Node.js 24. The first start downloads a private MongoDB, so it takes longer.

```bash
npm install
npm run setup     # creates .env with random secrets
npm run dev       # starts the database, API and web app
```

Open <http://localhost:5173>. API documentation is at <http://localhost:4000/api/docs>.

To turn on AI, put a `GEMINI_API_KEY` in `.env`, restart, run `npm run ai:check -w @memora/api`, then allow AI processing in Settings. Google may use free-tier content to improve its products, so use sample documents only on the free tier.

With Docker, `npm run setup` and then `docker compose up --build` starts everything at <http://localhost:8080>.

## How it works

```mermaid
flowchart LB
  web[React app] -->|REST, SSE| api[Express API]
  api --> mongo[(MongoDB: data, text and vectors)]
  api --> redis[(Redis: jobs, rate limits)]
  redis --> worker[Worker]
  worker --> mongo
  api & worker --> files[(Private files)]
  api & worker --> gemini[[Gemini]]
```

1. An upload is checked and stored, and a job is queued.
2. The worker extracts text, reads scanned pages with Gemini, splits the text without crossing PDF pages, and creates embeddings. New chunks replace old ones in one step.
3. A question becomes a search query with filters. Vector and keyword results are merged by rank, then checked again against live memories.
4. The model answers from numbered sources. The server removes any citation that does not match a source it supplied.

## Decisions worth a look

| Decision                                        | Reason                                                   | Code                                                    |
| ----------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------- |
| Queries without a `userId` throw an error       | Forgetting a filter fails loudly instead of leaking data | [tenant.ts](apps/api/src/utils/tenant.ts)               |
| One Zod schema for form, API, types and OpenAPI | They cannot drift apart                                  | [shared](packages/shared/src)                           |
| The answering model has no tools                | Text hidden in a document cannot make it act             | [rag.ts](apps/api/src/ai/rag.ts)                        |
| Refresh tokens rotate, with reuse detection     | A stolen token ends the session                          | [auth](apps/api/src/modules/auth)                       |
| Saved links are fetched with address pinning    | Blocks requests to private networks                      | [safeFetch.ts](apps/api/src/ai/extraction/safeFetch.ts) |
| Limits on page depth and size before parsing    | A small hostile page could otherwise block the worker    | [extraction](apps/api/src/ai/extraction/index.ts)       |

## Commands

| Command                                              | Purpose                                                     |
| ---------------------------------------------------- | ----------------------------------------------------------- |
| `npm test`                                           | API tests on a real MongoDB, and interface tests            |
| `npm run lint`, `npm run typecheck`, `npm run build` | Quality checks                                              |
| `npm run test:integration -w @memora/api`            | Real Redis and Atlas Search. Needs both; intended for CI    |
| `npm run ai:check -w @memora/api`                    | Checks a Gemini key and models                              |
| `npm run ai:eval -w @memora/api`                     | Measures retrieval, citations and refusals with real models |
| `npm run db:explain -w @memora/api`                  | Query plans and timings on 20,000 memories                  |
| `node scripts/smoke.mjs <address>`                   | Checks a running installation from outside                  |

## Documentation

[Architecture](docs/01-architecture.md) · [Database and API](docs/02-database-and-api.md) · [Checklist and verification](docs/03-roadmap.md) · [Deployment](docs/04-deployment.md)
