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
- [x] Docker, CI and deployment guide

## Verification

Checked on 2026-12-30 on Windows 10 with Node 24 and MongoDB 7.0.28.

### Run and passing

| Check                                                   | Result                                                                                                                                                                                                        |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API tests on a real MongoDB, including tenant isolation | 84 of 84                                                                                                                                                                                                      |
| Interface tests                                         | 24 of 24                                                                                                                                                                                                      |
| Lint, types, production build                           | Clean                                                                                                                                                                                                         |
| `npm audit --omit=dev`                                  | 0 known vulnerabilities                                                                                                                                                                                       |
| Smoke test on the production build                      | Passed                                                                                                                                                                                                        |
| Browser, by hand                                        | Account cycle with password reset and deletion, two-factor setup and sign-in, notes, uploads, link saving, search, collections, sharing, versions, trash, insights, both themes, mobile width, offline screen |
| Query plans, 5,000 of 20,000 memories                   | All checked lists use an index. Memory list 8 ms, dashboard 58 ms (medians)                                                                                                                                   |
| Local search, 5,000 passages                            | Vector 278 ms, keyword 55 ms (medians)                                                                                                                                                                        |

The assistant, insights and image reading were tested with a stand-in for Gemini that gives canned answers. This proves the flow, not the quality of answers.

### Written but never run

- [ ] Real Gemini calls, and the evaluation of answers (`npm run ai:check`, `npm run ai:eval`)
- [ ] Redis and BullMQ, and the separate worker process
- [ ] Atlas Vector Search and Atlas Search
- [ ] Docker images, Compose and the GitHub Actions workflow (only their syntax was checked)
- [ ] S3 storage, SMTP email
- [ ] Google sign-in with a real account. The redirects, checks and session are tested with Google's replies simulated
- [ ] Deployment to a public address

### Known gaps

- An account made with a password cannot be linked to Google later.
- Someone who loses both their phone and recovery codes cannot get back in without help from an administrator.
- `RAG_MIN_SIMILARITY` is a guess until the evaluation is run.
- No screen-reader test, load test or independent security review.
- Two moderate advisories remain in the Tailwind typography plugin. It runs only at build time, on our own styles.
