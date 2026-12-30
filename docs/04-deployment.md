# Memora: Deployment

The website and the API are one Next.js app, so there is one thing to deploy. Check each provider's current plans first.

## Vercel, free

| Service       | Used for                      | Plan                                                    |
| ------------- | ----------------------------- | ------------------------------------------------------- |
| Vercel        | Website, API, background jobs | Hobby                                                   |
| MongoDB Atlas | Data, files, vectors          | Free cluster, 0.5 GB in total                           |
| Google Gemini | AI features. Optional         | Free tier. Google may use the content: sample data only |

### 1. Database

1. In Atlas, create a free cluster. Choose a region near your Vercel functions, which run in Washington, D.C. (`us-east-1`) unless you change it.
2. Under **Database Access**, add a user with a long generated password and only the role `readWrite` on the database `memora`.
3. Under **Network Access**, add `0.0.0.0/0`. Vercel's free plan has no fixed address, so Atlas cannot allow only your app. The password is then the only protection: make it long and never reuse it.
4. Under **Connect → Drivers**, copy the address. Put in the password, and the database name `memora` before the `?`:
   `mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/memora?retryWrites=true&w=majority`

### 2. Vercel project

Import the repository and set **Root Directory** to `apps/web`. `apps/web/vercel.json` sets the framework, the build and the daily job. If the project was created as a Vite app, that file also changes it to Next.js.

### 3. Settings

Create new secrets on your own computer:

```bash
npm run setup -- --print
```

Then add these in Vercel under **Settings → Environment Variables**, for **Production**:

| Name              | Value                                                                                |
| ----------------- | ------------------------------------------------------------------------------------ |
| `MONGODB_URI`     | The address from step 1                                                              |
| `WEB_URL`         | Your public address, such as `https://your-project.vercel.app`, without a last slash |
| `JWT_SECRET`      | From the command                                                                     |
| `FILE_URL_SECRET` | From the command                                                                     |
| `ENCRYPTION_KEY`  | From the command. Keep a copy: if it changes, two-factor sign-in stops working       |
| `CRON_SECRET`     | From the command                                                                     |
| `GEMINI_API_KEY`  | Your key. Without it the AI features stay off                                        |

Never put these in the repository. Settings apply to the next deployment, so choose **Redeploy** after a change.

### 4. Check

```bash
node scripts/smoke.mjs https://your-address
```

It creates one account and deletes it. Then sign up yourself, upload a PDF and ask about it.

### If something is wrong

| You see                             | Usual reason                                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| "Memora is not set up yet"          | The message names the settings to correct. They belong to one Vercel project and are not shared with others |
| "Memora is not available right now" | Usually Atlas refuses the connection. **Vercel → Logs** has the details                                     |
| Sign-in answers "not allowed"       | `WEB_URL` is not exactly the address in the browser                                                         |
| `/api/health/ready` shows an error  | The database cannot be reached: check Network Access and the password                                       |
| AI features are off                 | `GEMINI_API_KEY` is missing, or AI is not allowed in Settings → AI and privacy                              |

### Limits of the free setup

- Files can have at most 4 MB, because Vercel refuses larger requests.
- One document has five minutes. If it is stopped, it is tried again, and marked as failed after eight attempts.
- The daily job runs at about 06:00 UTC, up to an hour later. Visits also trigger the clean-up.
- The first visit after a pause is slower, because the app has to start.
- Vercel's Hobby plan is for personal projects. Read its terms before using it commercially.

## Optional services

- **Email**, for password resets: `SMTP_URL` and `MAIL_FROM`. Without them the "Forgot password?" link is hidden.
- **Atlas Search**, for larger collections: put the Atlas address in your local `.env`, run `npm run search:indexes -w @memora/api` once, wait for "Ready", then set `SEARCH_DRIVER=atlas`. The free cluster allows three indexes and Memora uses two.
- **S3 storage**: `STORAGE_DRIVER=s3` and the `S3_*` settings. Keep the bucket private.

### Google sign-in

1. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), create a project and fill in the consent screen. Choose **External**.
2. Create an OAuth client of type **Web application**.
3. Add the authorised redirect address `<WEB_URL>/api/v1/auth/google/callback`. For development that is `http://localhost:5173/api/v1/auth/google/callback`.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then redeploy.

While the consent screen is in testing mode, only the test users you list there can sign in.

## Your own server

`docker compose up --build` starts the app, a separate worker, MongoDB, Redis and a test mailbox. This suits larger files and more users. For real use:

- Put a proxy with HTTPS in front and set `TRUST_PROXY` to the exact number of proxies. Too high lets clients fake their address, too low makes everyone share one rate limit. Answers are streamed, so turn off buffering for `/api`.
- Set `REDIS_URL` for both the app and the worker, with `maxmemory-policy noeviction`, or queued jobs can be lost.
- Share one folder between app and worker, or use S3.

## Running it

- **Health:** `/api/health/live` for restarts, `/api/health/ready` for traffic.
- **Backups:** the free Atlas cluster has none. Export your data, or use a paid cluster and practise a restore.
- **Changing the embedding model** requires processing every memory again. Old and new vectors cannot be compared.
- **Tuning answers:** run `npm run ai:eval -w @memora/api` with a real key and set `RAG_MIN_SIMILARITY` from the result. The default of 0.45 is a guess.
- **Costs:** `AI_DAILY_TOKEN_LIMIT` limits each user. With billing on, also set a budget alert with Google.

## Before real users

- [ ] CI is green, including the integration and Docker jobs
- [ ] AI evaluation run and the threshold set
- [ ] Billing on, so Google does not use content for training
- [ ] Backup restore tested
- [ ] Error alerts connected to the logs
- [ ] Privacy policy and terms written
- [ ] Independent security review
