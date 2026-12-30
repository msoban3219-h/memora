# Memora

**A private place for notes, documents, screenshots and links that you can search by meaning and ask questions about.** Answers cite the exact memory and page they came from, or say that nothing was found.

Next.js 16 · React 19 · TypeScript · Express 5 · MongoDB · Gemini · Vercel · Docker

**Live app:** [memora-nine.vercel.app](https://memora-nine.vercel.app/)

> **Status.** Website and API run as one Next.js app, tested locally as a production build with Vercel's settings and real Gemini calls. Atlas Search, S3, email and Google sign-in have not been run against the hosted services yet. See [what is verified](docs/03-roadmap.md#verification).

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
npm run dev       # starts the database, API and website
```

Open <http://localhost:5173>. API documentation is at <http://localhost:5173/api/docs/>.

To turn on AI, put a `GEMINI_API_KEY` in `.env`, restart, run `npm run ai:check -w @memora/api`, then allow AI processing in Settings. Google may use free-tier content to improve its products, so use sample documents only on the free tier.

## Put it online for free

Website and API deploy together to Vercel. You also need a free MongoDB Atlas cluster and a Gemini key. Redis, a second host and a file service are not needed. Follow the [deployment guide](docs/04-deployment.md).

With Docker, `npm run setup` and then `docker compose up --build` starts everything at <http://localhost:8080>.

## How it works

```mermaid
flowchart LB
  browser[Browser] -->|pages| next
  browser -->|"/api: REST, SSE"| express
  subgraph vercel[One Next.js app on Vercel]
    next[Pages] ~~~ express[Express API]
    express -->|after the response| jobs[Background jobs]
  end
  cron([Daily cron]) --> express
  express & jobs --> mongo[(MongoDB Atlas: data, files and vectors)]
  express & jobs --> gemini[[Gemini]]
```

1. An upload is checked and stored, and a job is recorded in the same step. The job runs after the response. If the host stops it, a sweep starts it again.
2. The job extracts text, reads scanned pages with Gemini, splits the text without crossing PDF pages, and creates embeddings. New chunks replace old ones in one step.
3. A question becomes a search query with filters. Vector and keyword results are merged by rank, then checked again against live memories.
4. The model answers from numbered sources. The server removes any citation that does not match a source it supplied.

## Decisions worth a look

| Decision                                        | Reason                                                          | Code                                                                                        |
| ----------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Express runs inside a Next.js route             | One deployment and one address, and the API still runs anywhere | [[...path].ts](apps/web/src/pages/api/[...path].ts), [handler.ts](apps/api/src/handler.ts)  |
| Jobs, files and rate limits can live in MongoDB | Works without a worker, disk or Redis                           | [queue.ts](apps/api/src/jobs/queue.ts), [storage.ts](apps/api/src/modules/files/storage.ts) |
| Queries without a `userId` throw an error       | Forgetting a filter fails loudly instead of leaking data        | [tenant.ts](apps/api/src/utils/tenant.ts)                                                   |
| One Zod schema for form, API, types and OpenAPI | They cannot drift apart                                         | [shared](packages/shared/src)                                                               |
| The answering model has no tools                | Text hidden in a document cannot make it act                    | [rag.ts](apps/api/src/ai/rag.ts)                                                            |
| Refresh tokens rotate, with reuse detection     | A stolen token ends the session                                 | [auth](apps/api/src/modules/auth)                                                           |
| Saved links are fetched with address pinning    | Blocks requests to private networks                             | [safeFetch.ts](apps/api/src/ai/extraction/safeFetch.ts)                                     |
| Limits on page depth and size before parsing    | A small hostile page could otherwise block the server           | [extraction](apps/api/src/ai/extraction/index.ts)                                           |

## Commands

| Command                                              | Purpose                                                     |
| ---------------------------------------------------- | ----------------------------------------------------------- |
| `npm test`                                           | API tests on a real MongoDB, and interface tests            |
| `npm run lint`, `npm run typecheck`, `npm run build` | Quality checks                                              |
| `npm run test:integration -w @memora/api`            | Real Redis and Atlas Search. Needs both; intended for CI    |
| `npm run setup -- --print`                           | Shows new random secrets for a host                         |
| `npm run ai:check -w @memora/api`                    | Checks a Gemini key and models                              |
| `npm run ai:eval -w @memora/api`                     | Measures retrieval, citations and refusals with real models |
| `npm run db:explain -w @memora/api`                  | Query plans and timings on 20,000 memories                  |
| `node scripts/smoke.mjs <address>`                   | Checks a running installation from outside                  |

## Documentation

[Architecture](docs/01-architecture.md) · [Database and API](docs/02-database-and-api.md) · [Checklist and verification](docs/03-roadmap.md) · [Deployment](docs/04-deployment.md)
