# Memora: Database and API Design

Related: [Architecture](01-architecture.md) · [Roadmap and checklist](03-roadmap.md)

## 1. Data model

```mermaid
erDiagram
    USER ||--o{ SESSION : has
    USER ||--o{ MEMORY : owns
    USER ||--o{ COLLECTION : owns
    USER ||--o{ TAG : owns
    USER ||--o{ CONVERSATION : owns
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ USAGE_RECORD : generates
    USER ||--o{ INSIGHT : receives
    MEMORY ||--o| DOCUMENT : "has file"
    MEMORY ||--o{ DOCUMENT_CHUNK : "split into"
    MEMORY ||--o{ MEMORY_VERSION : "has history"
    MEMORY ||--o{ PROCESSING_JOB : "processed by"
    MEMORY ||--o{ SHARED_MEMORY : "shared through"
    MEMORY }o--o{ COLLECTION : "grouped in"
    CONVERSATION ||--o{ MESSAGE : contains
    MESSAGE }o--o{ DOCUMENT_CHUNK : cites
```

Every tenant-owned document stores `userId` directly, even where it could be derived from a parent. One missing join then cannot leak data, and every index can start with the tenant.

## 2. Models

All models have `createdAt` and `updatedAt`. Four are added to the brief's list: **Session** (revocable logins), **AuthToken** (password reset), **MemoryVersion** (history) and **Insight**.

### User

| Field           | Type         | Rules                                                            |
| --------------- | ------------ | ---------------------------------------------------------------- |
| email           | string       | lowercase, unique                                                |
| passwordHash    | string       | optional for Google-only users, excluded from queries by default |
| googleId        | string       | unique when present                                              |
| name, avatarKey | string       | name 1 to 80 characters                                          |
| preferences     | object       | theme, AI model from the allowlist                               |
| aiConsentAt     | date or null | null means no AI processing                                      |

### Session

`userId`, `refreshTokenHash`, `previousTokenHash`, `userAgent`, `expiresAt`, `revokedAt`

### AuthToken

`userId`, `purpose`, `tokenHash`, `expiresAt`, `usedAt`. Single use, 30 minutes.

### Memory

| Field                             | Type                | Rules                                                                           |
| --------------------------------- | ------------------- | ------------------------------------------------------------------------------- |
| userId                            | ObjectId            | required, immutable                                                             |
| type                              | enum                | note, text, pdf, docx, image, url                                               |
| title                             | string              | 1 to 200 characters                                                             |
| description                       | string              | up to 1,000 characters                                                          |
| content                           | string              | the user's text or the extracted text, up to 1 MB                               |
| contentTruncated                  | boolean             | true when extracted text exceeded the limit. Chunks still cover all of it       |
| category                          | string              | one per memory                                                                  |
| tags                              | string[]            | normalised, up to 20                                                            |
| collectionIds                     | ObjectId[]          | up to 50                                                                        |
| sourceUrl, urlMetadata            | string, object      | URL memories only                                                               |
| status                            | enum                | uploaded, processing, extracting_text, generating_embeddings, completed, failed |
| processingError                   | object              | safe code and message for the user                                              |
| indexedVersion                    | number              | the chunk version that search may use                                           |
| contentHash                       | string              | SHA-256, used to detect exact duplicates                                        |
| ai                                | object              | summary, keywords and suggested metadata, kept apart from user values           |
| isFavorite, archivedAt, deletedAt | boolean, date, date | `deletedAt` means in the trash                                                  |
| viewCount, lastViewedAt           | number, date        | "Frequently accessed"                                                           |

AI suggestions live in `ai` and are copied into `tags` or `category` only when the user accepts them. AI never overwrites the user's own values.

`fileUrl` from the brief is not stored. The API returns a short-lived signed URL built from the Document's storage key.

### Document

`userId`, `memoryId` (unique), `storageKey` (unique), `originalName`, `mimeType`, `sizeBytes`, `checksum`, `pageCount`, `ocrPages`

### DocumentChunk

| Field                                              | Type            | Notes                                                      |
| -------------------------------------------------- | --------------- | ---------------------------------------------------------- |
| userId, memoryId                                   | ObjectId        | tenant and parent                                          |
| kind                                               | enum            | `chunk`, or `summary` for one whole-memory vector          |
| version, index                                     | number          | version and order                                          |
| text                                               | string          | passage text                                               |
| page, heading                                      | number, string  | for citations                                              |
| embedding                                          | BinData float32 | 768 dimensions. Absent without AI consent                  |
| embeddingModel                                     | string          | detects vectors that need re-indexing                      |
| title, tags, memoryType, category, memoryCreatedAt | copied          | needed because search filters must be in the same document |

Every memory type produces chunks, including plain notes, so search works the same way for all of them. The `summary` row powers related memories and near-duplicate detection without needing a fourth index.

### Remaining models

| Model         | Main fields                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------- |
| Collection    | userId, name, description, color, icon                                                      |
| Tag           | userId, name, color                                                                         |
| Conversation  | userId, title, lastMessageAt, optional scope (collection or memories)                       |
| Message       | userId, conversationId, role, content, status, citations[], model, token counts             |
| MemoryVersion | userId, memoryId, version, snapshot of title, description, content and tags. Latest 20 kept |
| Notification  | userId, type, title, body, link, readAt                                                     |
| ProcessingJob | userId, memoryId, type, state, stage, attempts, error, startedAt, finishedAt                |
| SharedMemory  | userId, memoryId, tokenHash, includeFile, expiresAt, revokedAt, viewCount                   |
| UsageRecord   | userId, day, operation, model, inputTokens, outputTokens, requests                          |
| Insight       | userId, type, periodStart, periodEnd, content, sourceMemoryIds[]                            |

A citation stores `label`, `memoryId`, `chunkId`, `page`, `heading`, `titleSnapshot` and a short `quote`, so old answers stay readable after a document is re-indexed. When a memory is permanently deleted, its quotes and titles are removed from past messages too.

### Why these shapes

- **Collection membership sits on the memory.** Storing member ids on the collection would create an ever-growing array.
- **Messages are separate from conversations.** Embedding them would eventually hit MongoDB's 16 MB document limit.
- **Chunks are separate from memories** because vector search returns whole documents, and lists should not load vectors.
- **Usage is one row per user, day, operation and model**, updated with `$inc`. Charts stay fast without storing every call.

## 3. Indexes

| Collection        | Index                                                                              | Serves                            |
| ----------------- | ---------------------------------------------------------------------------------- | --------------------------------- |
| users             | `{email}` unique, `{googleId}` unique partial                                      | Login                             |
| sessions          | `{refreshTokenHash}` unique, `{previousTokenHash}`, `{userId}`, TTL on `expiresAt` | Refresh, reuse detection, cleanup |
| authtokens        | `{tokenHash}` unique, TTL on `expiresAt`                                           | Password reset                    |
| memories          | `{userId, deletedAt, createdAt, _id}`                                              | Default list                      |
| memories          | `{userId, deletedAt, updatedAt, _id}`                                              | Recently updated                  |
| memories          | `{userId, deletedAt, title, _id}`, case-insensitive collation                      | Alphabetical                      |
| memories          | `{userId, tags}`, `{userId, collectionIds}`, `{userId, contentHash}`               | Filters, duplicates               |
| memories          | `{deletedAt}` partial                                                              | Purge job                         |
| documents         | `{memoryId}` unique, `{storageKey}` unique                                         | File lookup                       |
| documentchunks    | `{memoryId, version, kind, index}` unique, `{userId}`                              | Re-indexing, cleanup              |
| collections, tags | `{userId, name}` unique, case-insensitive collation                                | No duplicate names                |
| conversations     | `{userId, lastMessageAt}`                                                          | History                           |
| messages          | `{conversationId, createdAt}`, `{userId}`                                          | Thread, cleanup                   |
| memoryversions    | `{memoryId, version}` unique                                                       | History                           |
| notifications     | `{userId, readAt, createdAt}`, TTL after 90 days                                   | Bell menu                         |
| processingjobs    | `{memoryId, createdAt}`, `{state, updatedAt}`                                      | Status, recovery sweep            |
| sharedmemories    | `{tokenHash}` unique, `{memoryId}`                                                 | Public link                       |
| usagerecords      | `{userId, day, operation, model}` unique                                           | Atomic daily totals               |
| insights          | `{userId, type, periodStart}` unique                                               | No repeated weekly insight        |

Type, category and favorite filters use the list indexes and filter the remainder. More indexes would slow every write, so additions need `explain()` evidence. Run `npm run db:explain -w @memora/api` to measure.

### Atlas Search indexes: two

| Name            | Collection     | Purpose                                                                                               |
| --------------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| `chunks_vector` | documentchunks | `embedding` (768, dotProduct), filters: userId, kind, memoryId, memoryType, category, memoryCreatedAt |
| `chunks_text`   | documentchunks | Full text on text, title and tags, with the same filters                                              |

`dotProduct` is correct because `gemini-embedding-2` returns normalised vectors at 768 dimensions.

These indexes update shortly **after** a write. A memory deleted a moment ago can still appear in raw results, which is why every search re-checks the live memory first.

## 4. Consistency and cleanup

**Transactions** are used where a partial write would be wrong:

- Upload: Memory, Document and ProcessingJob
- Editing metadata that is copied to chunks
- Deleting a collection and removing it from memories
- Switching to a newly indexed version
- Resetting a password and revoking all sessions

External calls never run inside a transaction.

| Event                                         | Cleanup                                                                                                                                             |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Memory moved to trash                         | Hidden from lists, search and chat at once. Share links stop working                                                                                |
| Memory purged (after 30 days, or by the user) | Queued job deletes the file, chunks, versions, jobs, shares and Document, scrubs citations, then deletes the Memory last so a failed run can resume |
| Collection deleted                            | Memories are kept and unlinked                                                                                                                      |
| Account deleted                               | Sessions revoked at once, then a job purges all data and files                                                                                      |
| AI consent withdrawn                          | Embeddings, AI metadata and insights are deleted. Keyword search remains                                                                            |

## 5. API conventions

Base path `/api/v1`. Interactive documentation at `/api/docs`.

```json
{ "success": true, "data": {}, "meta": { "nextCursor": "..." } }
```

```json
{
  "success": false,
  "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [], "requestId": "..." }
}
```

- **Pagination** is cursor-based, so new items do not cause duplicates or gaps while scrolling. Hybrid search returns one ranked page of up to 50 results.
- **Status codes:** 200, 201, 202 (queued), 204, 400, 401, 403, 404, 409, 413, 415, 422 (validation), 429, 500, 503 (AI unavailable).
- Every endpoint needs an access token unless marked _public_.

## 6. Endpoints

### Auth

| Method | Path                  | Purpose                                               |
| ------ | --------------------- | ----------------------------------------------------- |
| POST   | /auth/register        | Create account, _public_                              |
| POST   | /auth/login           | Log in, _public_                                      |
| POST   | /auth/two-factor      | Second step: authenticator or recovery code, _public_ |
| POST   | /auth/refresh         | Rotate the refresh cookie, _public_                   |
| POST   | /auth/logout          | End this session, _cookie_                            |
| POST   | /auth/forgot-password | Send reset email, _public_                            |
| POST   | /auth/reset-password  | Set new password, _public_                            |
| GET    | /auth/google          | Start Google sign-in, _public_, optional              |
| GET    | /auth/google/callback | Finish Google sign-in, _public_, optional             |

### Users

| Method             | Path                                | Purpose                                     |
| ------------------ | ----------------------------------- | ------------------------------------------- |
| GET, PATCH, DELETE | /users/me                           | Profile, update, delete account             |
| PUT, DELETE        | /users/me/avatar                    | Profile picture                             |
| POST               | /users/me/password                  | Change password                             |
| POST               | /users/me/two-factor/setup          | Get a secret for an authenticator app       |
| POST               | /users/me/two-factor/enable         | Confirm with a code, returns recovery codes |
| POST               | /users/me/two-factor/recovery-codes | Replace recovery codes                      |
| POST               | /users/me/two-factor/disable        | Turn off with a code                        |
| PATCH              | /users/me/preferences               | Theme and AI model                          |
| PUT                | /users/me/ai-consent                | Grant or withdraw consent                   |
| GET                | /users/me/sessions                  | Active sessions                             |
| DELETE             | /users/me/sessions/:id              | Revoke a session                            |

### Memories

| Method     | Path                                     | Purpose                                             |
| ---------- | ---------------------------------------- | --------------------------------------------------- |
| GET        | /memories                                | List with filters, sort and cursor                  |
| POST       | /memories                                | Create a note, text or URL memory                   |
| POST       | /memories/upload                         | Upload a PDF, DOCX, image or text file. Returns 202 |
| GET, PATCH | /memories/:id                            | Read, update                                        |
| DELETE     | /memories/:id                            | Move to trash                                       |
| PUT        | /memories/:id/favorite                   | Set or clear favorite                               |
| PUT        | /memories/:id/archive                    | Set or clear archive                                |
| GET        | /memories/trash                          | List trash                                          |
| POST       | /memories/:id/restore                    | Restore from trash                                  |
| DELETE     | /memories/:id/permanent                  | Delete permanently                                  |
| GET        | /memories/:id/status                     | Processing status                                   |
| POST       | /memories/:id/retry                      | Retry failed processing                             |
| GET        | /memories/:id/file                       | Get a signed file URL                               |
| GET        | /memories/:id/related                    | Related memories                                    |
| GET        | /memories/duplicates                     | Possible duplicates                                 |
| POST       | /memories/:id/suggestions                | Generate AI metadata                                |
| POST       | /memories/:id/suggestions/apply          | Accept chosen suggestions                           |
| GET        | /memories/:id/versions                   | Version history                                     |
| POST       | /memories/:id/versions/:version/restore  | Restore a version                                   |
| GET        | /memories/export?format=markdown or json | Stream an export                                    |

Literal paths such as `/memories/trash` are registered before `/memories/:id`.

### Collections and tags

| Method             | Path                      | Purpose                                 |
| ------------------ | ------------------------- | --------------------------------------- |
| GET, POST          | /collections              | List, create                            |
| GET, PATCH, DELETE | /collections/:id          | Details with statistics, rename, delete |
| POST, DELETE       | /collections/:id/memories | Add or remove memories by id            |
| GET                | /tags                     | List with counts                        |
| PATCH, DELETE      | /tags/:id                 | Rename, delete                          |

### Search

| Method | Path                                     | Purpose                                     |
| ------ | ---------------------------------------- | ------------------------------------------- |
| GET    | /search?mode=keyword, semantic or hybrid | Search with type, category and date filters |
| GET    | /search/suggestions?q=                   | Autocomplete                                |

### AI assistant

| Method             | Path                        | Purpose                        |
| ------------------ | --------------------------- | ------------------------------ |
| GET, POST          | /conversations              | List, create                   |
| GET, PATCH, DELETE | /conversations/:id          | Read, rename, delete           |
| GET                | /conversations/:id/messages | Message history                |
| POST               | /conversations/:id/messages | Ask. Response is an SSE stream |

The stream sends `sources`, `delta`, `done` and `error` events. The browser reads it with `fetch`, because `EventSource` cannot send a POST body or an `Authorization` header.

### Dashboard, insights, notifications, sharing, usage

| Method    | Path                    | Purpose                                          |
| --------- | ----------------------- | ------------------------------------------------ |
| GET       | /dashboard              | Totals, recent items, categories, frequent items |
| GET       | /activity               | Recent activity                                  |
| GET       | /insights               | List insights                                    |
| POST      | /insights/generate      | Write this week's insight now                    |
| GET       | /notifications          | List                                             |
| PATCH     | /notifications/:id/read | Mark one read                                    |
| POST      | /notifications/read-all | Mark all read                                    |
| GET, POST | /memories/:id/shares    | List or create share links                       |
| DELETE    | /shares/:id             | Revoke a link                                    |
| GET       | /public/shares/:token   | View a shared memory, _public_                   |
| GET       | /usage                  | Storage and AI token usage                       |
| GET       | /ai/models              | Models the user may choose                       |

### Files and settings

| Method | Path          | Purpose                                             |
| ------ | ------------- | --------------------------------------------------- |
| GET    | /files/:token | Download through a short-lived signed address       |
| GET    | /config       | Which optional features are on and limits, _public_ |

### Operations

| Method | Path              | Purpose                                                 |
| ------ | ----------------- | ------------------------------------------------------- |
| GET    | /api/health/live  | Process is running, _public_                            |
| GET    | /api/health/ready | MongoDB is reachable, and Redis if it is used, _public_ |
| GET    | /api/cron         | Daily clean-up. Needs `CRON_SECRET`                     |

Recent activity is derived from memory, conversation and version timestamps. A separate activity log is not planned unless review shows it is needed.
