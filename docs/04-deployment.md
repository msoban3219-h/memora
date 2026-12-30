# Memora: Deployment

This guide has not been carried out yet. Check each provider's current plans and prices first.

## What you need

| Part           | Requirement                                                                  |
| -------------- | ---------------------------------------------------------------------------- |
| Web            | `docker/web.Dockerfile`, or any static host that can proxy `/api`            |
| API and worker | `docker/api.Dockerfile` twice. The worker's command is `node dist/worker.js` |
| MongoDB        | Atlas. Its free cluster allows three search indexes and Memora uses two      |
| Redis          | `maxmemory-policy noeviction`, or queued jobs can be lost                    |
| Files          | A **private** S3-compatible bucket, such as Cloudflare R2                    |
| Email          | Any SMTP service, for password resets                                        |
| Gemini         | A key with billing on, before inviting real users                            |

For a small demo, one service is enough: set `RUN_WORKER=true` on the API and leave out the worker. It handles one document at a time. On hosts that pause idle services, jobs wait until the next visit.

Do not use local file storage in production unless the API and worker share one disk.

## Steps

1. **Database.** Create the Atlas cluster and a user limited to this database. Allow only your hosts to connect.
2. **Settings.** Enter these in each host's secret settings, never in the repository. Use the same values for the API and worker.

   | Name                                                | Value                                                                                                                                  |
   | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
   | `NODE_ENV`                                          | `production`                                                                                                                           |
   | `WEB_URL`, `API_URL`                                | Both the public web address when the web host proxies `/api`                                                                           |
   | `TRUST_PROXY`                                       | The exact number of proxies in front of the API. Too high lets clients fake their address, too low makes everyone share one rate limit |
   | `MONGODB_URI`, `REDIS_URL`, `SMTP_URL`, `MAIL_FROM` | From your providers                                                                                                                    |
   | `JWT_SECRET`, `FILE_URL_SECRET`                     | New random values, different from each other and from development                                                                      |
   | `ENCRYPTION_KEY`                                    | A new random value. Keep a safe copy: if it is lost or changed, authenticator and recovery codes stop working                          |
   | `STORAGE_DRIVER`                                    | `s3`, plus the `S3_*` settings                                                                                                         |
   | `SEARCH_DRIVER`                                     | `atlas`                                                                                                                                |
   | `GEMINI_API_KEY`                                    | Your key                                                                                                                               |

3. **Search indexes.** Run `node dist/search-indexes.js` once in the API container and wait for "Ready".
4. **Start** the API, then the worker, then the web app. The web container needs `API_UPSTREAM`, the API's internal address.
5. **Check** with `node scripts/smoke.mjs https://your-address`. It creates one account and deletes it.
6. **By hand:** reset a password by email, upload a PDF, ask about it and open the citation.
7. **Tune answers.** Run `npm run ai:eval -w @memora/api` with the real key and set `RAG_MIN_SIMILARITY` from the result. The default of 0.45 is a guess.

## Same address for web and API

Serve both from one site. The included nginx setup does this by forwarding `/api/`. On separate domains the browser may block the session cookie, and you would need `COOKIE_SAMESITE=none` and `VITE_API_URL` when building the web app. If another proxy sits in front of the included nginx, configure `real_ip` there, because it replaces `X-Forwarded-For`.

## Google sign-in (optional)

1. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), create a project and fill in the consent screen. Choose **External**.
2. Create an OAuth client of type **Web application**.
3. Add the authorised redirect address `<API_URL>/api/v1/auth/google/callback`. For development that is `http://localhost:4000/api/v1/auth/google/callback`.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then restart.

While the consent screen is in testing mode, only the test users you list there can sign in.

## Running it

- **Health:** `/health/live` for restarts, `/health/ready` for traffic.
- **Backups:** turn on Atlas backups and bucket versioning, and practise a restore.
- **Releases:** the worker finishes current jobs within 25 seconds of `SIGTERM`. Unfinished jobs are picked up again.
- **Changing the embedding model** requires processing every memory again. Old and new vectors cannot be compared.
- **Costs:** `AI_DAILY_TOKEN_LIMIT` limits each user. Also set a budget alert with Google.

## Before real users

- [ ] CI is green, including the integration and Docker jobs
- [ ] AI evaluation run and the threshold set
- [ ] Billing on, so Google does not use content for training
- [ ] Backup restore tested
- [ ] Error alerts connected to the logs
- [ ] Privacy policy and terms written
- [ ] Independent security review
