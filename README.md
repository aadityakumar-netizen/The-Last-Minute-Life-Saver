# The Last-Minute Life Saver · Vibe2Ship

A personal productivity workspace with deadline prioritization, study blueprints,
habit tracking, time-block scheduling, rescue plans, and the Lumina coach.

## Local development

Requires Node.js 22+ and MongoDB. Copy `.env.example` to `.env` and configure the
local database `vibe2ship_dev`. Run:

```sh
npm ci
npm run dev
```

Open http://localhost:3000. The server handles API requests and Vite handles the frontend.
Run `npm run lint`, `npm run build`, and `npm test`.
Full database integration tests require a **disposable local** MongoDB instance:
`TEST_MONGODB_URI=mongodb://127.0.0.1:27017/vibe2ship_test npm test`.
The tests clear only collections in that explicitly named local test database.

## Vercel deployment

Keep the Vite framework, root directory at repository root, and output directory
`dist`. Explicit API and OAuth rewrites invoke the Node serverless function rather
than serving the development server or exposing a server bundle publicly.

Configure **Preview first** using a dedicated MongoDB database user with read/write
access only to `vibe2ship_preview`. Later configure Production separately with
a different user restricted to `vibe2ship`.

| Name | Preview | Production |
| --- | --- | --- |
| MONGODB_DB | vibe2ship_preview | vibe2ship |
| MONGODB_URI | Atlas connection URI with /vibe2ship_preview | Atlas connection URI with /vibe2ship |
| GEMINI_API_KEY | Optional separate test key | Optional production key |
| VITE_GOOGLE_CLIENT_ID | Optional Google OAuth client ID | Optional Google OAuth client ID |

Never put database or Gemini credentials in VITE_ variables or commit them to Git.
The database name in the URI must match the environment exactly. Missing or wrong
configuration cannot fall back to another database. Redeploy after adding variables.
GET /api/health reports database readiness and whether an AI key is configured, without
returning credentials. AI features use rule-based fallbacks when the key is absent. Rescue Mode also opens a validated, time-bounded local plan when the AI response is invalid, unavailable, rate-limited, or too slow; source is labeled in the rescue interface. The timer supports pause, resume, skip, and explicit task completion.
Google Calendar also requires the exact deployment origin plus /auth/callback on the
Google OAuth client. Live AI and Calendar require separate integration testing.

## First secure release

Previous accounts were browser-only simulations, not MongoDB accounts. Register a
new server account; old plaintext password records and simulated session records
are removed on app startup. Existing local planner records are preserved but not
automatically transferred to a new account. Registered accounts sync tasks, habits, time blocks and reminders to MongoDB.
Existing valid browser-local workspace data for the same server account ID is imported
when that account has no cloud copy. Guest workspaces and coach chat stay on-device.
Offline changes are cached and retried on reconnect or by using Retry sync; section
revisions prevent silent overwrites when another device edits the same section.
Use Sync now or reload to pull updates, and choose explicitly if a conflict is shown.
Server sessions use hashed opaque tokens, HttpOnly cookies and expiry. Guest sessions
have distinct IDs and expire after one day. Account password hashes are salted scrypt.
No existing production records are migrated or deleted by this upgrade.
