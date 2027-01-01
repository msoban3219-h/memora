# Memora: Checklist and Verification

Related: [Architecture](01-architecture.md) · [Database and API](02-database-and-api.md) · [Deployment](04-deployment.md)

"Built" means the code exists. The verification section says what has actually been run.

## Features

- [x] Accounts: register, login, logout, token rotation, password reset, profile, picture, sessions, deletion
- [x] Google sign-in (optional, off without credentials)
- [x] Two-factor authentication with an authenticator app and recovery codes
- [x] Memories: notes, text, PDF, DOCX, images, links, edit, archive, favorite, tags, categories, filters, sorting
- [x] Processing pipeline with status, retry and recovery
- [x] Scanned pages and images read by AI
- [x] Keyword, semantic and combined search, with suggestions
- [x] Assistant with streaming, citations, refusal and history
- [x] Suggested category, tags and summary
- [x] Related memories and possible duplicates
- [x] Collections with statistics
- [x] Weekly insights and notifications
- [x] Share links, export, version history, trash
- [x] Usage charts, daily AI limit, model choice
- [x] Command palette, shortcuts, light and dark themes, mobile layout
- [x] One Next.js app for website and API, made for Vercel's free plan
- [x] Docker, CI and deployment guide

## Verification

Checked between 2026-12-30 and 2027-01-01 on Windows 10 with Node 24 and MongoDB 7.0.28.

### Run and passing

| Check                                                                | Result                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API tests on a real MongoDB, including tenant isolation              | 99 of 99                                                                                                                                                                                                                                                                                         |
| Interface tests                                                      | 24 of 24                                                                                                                                                                                                                                                                                         |
| Lint, types, production build                                        | Clean                                                                                                                                                                                                                                                                                            |
| `npm audit --omit=dev`                                               | 0 known vulnerabilities                                                                                                                                                                                                                                                                          |
| Production build with Vercel's settings (no Redis, files in MongoDB) | Passed: every page, sign-up, uploads, streaming, search, cron, rate limits                                                                                                                                                                                                                       |
| The same build copied outside the project                            | Passed: PDF, scanned PDF, DOCX and image, so no file is missing from the build                                                                                                                                                                                                                   |
| Live site on Vercel with hosted Atlas and real Gemini, 2027-01-01    | 119 of 120 feature checks passed, run from outside through the API: accounts, two-factor, uploads, search, cited answers, insights, sharing, isolation between users. The daily job is off, because `CRON_SECRET` is not set there. In a browser, only the sign-up and sign-in pages were opened |
| Browser, by hand                                                     | Account cycle with password reset and deletion, two-factor setup and sign-in, notes, uploads, link saving, search, collections, sharing, versions, trash, insights, both themes, mobile width, offline screen                                                                                    |
| Query plans, 5,000 of 20,000 memories                                | All checked lists use an index. Memory list 8 ms, dashboard 58 ms (medians)                                                                                                                                                                                                                      |
| Local search, 5,000 passages                                         | Vector 278 ms, keyword 55 ms (medians)                                                                                                                                                                                                                                                           |

The automated tests use a stand-in for Gemini that gives canned answers. The assistant, insights and image reading were also run with real Gemini on a few small examples. This proves the flow, not the quality of answers.

### Hosted services and other checks

An empty box means it is written but has never been run.

- [x] Real Gemini calls: suggestions, search by meaning and a cited answer
- [ ] The evaluation of answers (`npm run ai:eval -w @memora/api`)
- [x] Redis and BullMQ with a separate worker (in GitHub Actions, before the move to Next.js)
- [x] Atlas Vector Search and Atlas Search, on Atlas Local in GitHub Actions. Not yet on a hosted cluster
- [x] The new Docker image, in GitHub Actions
- [ ] S3 storage, SMTP email
- [ ] Google sign-in with a real account. The redirects, checks and session are tested with Google's replies simulated
- [x] The complete app on Vercel with a hosted Atlas database
- [ ] The daily job on Vercel, which also writes the Monday insights. It needs `CRON_SECRET`

### Known gaps

- An account made with a password cannot be linked to Google later.
- Someone who loses both their phone and recovery codes cannot get back in without help from an administrator.
- On Vercel's free plan, files are limited to 4 MB and one document has five minutes to finish.
- Without email, a forgotten password cannot be reset, and the link to do so is hidden.
- `RAG_MIN_SIMILARITY` is a guess until the evaluation is run.
- No screen-reader test, load test or independent security review.
- Two moderate advisories remain in the Tailwind typography plugin. It runs only at build time, on our own styles.
