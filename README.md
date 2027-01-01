# The Last-Minute Life Saver (Vibe2Ship)

**Turn looming deadlines into practical action plans.**

An AI-assisted productivity workspace for students and busy learners who need to prioritize assignments, manage study time, build habits, and recover when deadlines approach. The application combines a personal planner with a timed Rescue Mode and Lumina, an optional AI planning companion.

[Live application](https://vibe2ship-project.vercel.app/) · [GitHub repository](https://github.com/aadityakumar-netizen/The-Last-Minute-Life-Saver) · [Developer portfolio](https://aditya-portfolio-six-silk.vercel.app/)

> **Release:** Secure authentication, cloud workspace and Rescue Mode are merged into `main`. The hosted application uses the production database, with separate preview credentials and database isolation.

## Key features

| Feature | What it does |
| --- | --- |
| Dashboard | Shows pending commitments, upcoming deadlines, habit streaks and reminder summaries. |
| Smart agenda | Create tasks with deadlines, estimated duration, priority, category and notes; view a decision matrix and request AI prioritization. |
| Rescue Mode | Convert an urgent task into a sequence of actionable, timed steps. Pause, resume, skip, or explicitly mark the task complete. Launch from the agenda or a deadline reminder. |
| Study planner | Request a study blueprint for a learning objective or upcoming exam. |
| Time-block scheduler | Organize daily focus slots and breaks; optionally export planned blocks to Google Calendar. |
| Habit tracker | Record habit completion and track streaks. |
| Lumina companion | Chat-based productivity support and optional browser voice interaction. |
| Secure accounts | Register, sign in or use an isolated guest session. Registered users can sync planner data across devices. |

Rescue Mode uses Gemini 3.5 Flash-Lite with structured output and response validation. If a key is missing, the AI response is invalid, or the request fails or times out, a clearly labeled local plan keeps the timer and core workflow usable. Local plans are rule-based, not AI-generated. Prioritization, scheduling, study blueprints and companion chat also use bounded Gemini requests and validated, clearly labeled local fallbacks. The scheduler preserves estimated task minutes where the selected window allows; habit streaks follow local daily or weekly completion cycles. Live Gemini output depends on valid credentials, provider availability and quota.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, Lucide icons, Motion |
| Backend | Node.js, Express, TypeScript |
| Database | MongoDB / MongoDB Atlas, official MongoDB Node.js driver |
| AI | Google Gemini API via `@google/genai` (server-side requests) |
| Integrations | Google Calendar OAuth, browser Web Speech API |
| Deployment | Vercel static frontend and Node serverless API |
| Testing | Node.js test runner, TypeScript checking, Vite production build |

## Architecture

```mermaid
flowchart LR
    UI["React + TypeScript"]
    API["Express API / Vercel function"]
    DB[("MongoDB")]
    AI["Google Gemini API"]
    Local["Browser storage / local rescue"]
    Calendar["Google Calendar (optional)"]
    UI -->|Same-origin API| API
    API --> DB
    API --> AI
    UI --> Local
    UI -->|User-authorized OAuth| Calendar
```

The frontend uses relative API paths, with explicit Vercel rewrites routing requests to the Express function. Database credentials and Gemini keys stay on the server. Authenticated planner data is stored per account, whereas guests and coach chat remain on-device. Local workspace changes are cached and synchronized when connectivity returns. Section revisions surface conflicts rather than silently overwriting another device's edits.

### Repository structure

```text
├── api/index.ts          # Vercel API entry point and route allowlist
├── backend/              # Authentication, workspace persistence, rescue generation
├── src/
│   ├── components/       # Planner, dashboard, rescue timer, habit and AI UI
│   ├── utils/            # API helpers, workspace sync, validation and rescue logic
│   ├── App.tsx           # App shell, navigation and feature orchestration
│   └── types.ts          # Shared TypeScript models
├── tests/                # Authentication, workspace and rescue regression tests
├── server.ts             # Express routes and Gemini integrations
├── dev.ts                # Local development / production server
├── vercel.json           # Deployment configuration and explicit rewrites
└── .env.example          # Environment variable template (no real secrets)
```

## Getting started

**Prerequisites:** Node.js 22+, npm and a running MongoDB instance.

1. Clone the repository (the maintained release is `main`):

   ```bash
   git clone https://github.com/aadityakumar-netizen/The-Last-Minute-Life-Saver.git
   cd The-Last-Minute-Life-Saver
   npm ci
   ```

2. Copy `.env.example` to `.env` (PowerShell: `Copy-Item .env.example .env`) and configure the local database:

   ```dotenv
   MONGODB_URI=mongodb://127.0.0.1:27017/vibe2ship_dev
   MONGODB_DB=vibe2ship_dev
   GEMINI_API_KEY=
   VITE_GOOGLE_CLIENT_ID=
   ```

   The two optional keys enable live Gemini and Google Calendar integration. Do not commit the populated .env file.

3. Start the local server:

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000). The local server serves both the API and the Vite frontend.

## API reference

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Database and AI configuration readiness (no credentials) |
| GET | `/api/auth/me` | Current session |
| POST | `/api/auth/register`, `/api/auth/login` | Account creation and sign-in |
| POST | `/api/auth/guest`, `/api/auth/logout` | Guest session and sign-out |
| GET / POST | `/api/auth/workspace` | Load or update an authenticated workspace |
| POST | `/api/gemini/prioritize` | Task prioritization |
| POST | `/api/gemini/rescue-plan` | Validated timed rescue steps |
| POST | `/api/gemini/auto-schedule` | Suggested daily time blocks |
| POST | `/api/gemini/chat` | Lumina coach responses |
| POST | `/api/gemini/study-blueprint` | Study blueprint generation |
| GET | `/auth/callback` | Optional Calendar OAuth callback |

Protected routes require the appropriate session; same-origin checks and rate limits apply to relevant requests.

## Security and data isolation

- Passwords are salted and hashed using scrypt.
- Sessions use opaque tokens, hashed server-side, with HttpOnly cookies and expiry; production transport uses Secure cookies.
- Guest sessions are isolated and expire after one day; account sessions expire after seven days.
- Workspace access is account-scoped, with input validation and revision-based conflict handling.
- Database access fails closed when the environment or URI database name is incorrect.
- No database URI or Gemini API key is exposed in frontend variables or health responses.

Earlier browser-only accounts were not MongoDB accounts. Register a new server account to use cloud sync. Legacy plaintext credentials and simulated session records are removed at startup; existing local planner records are retained, but not automatically transferred to a different new account. Valid local data belonging to the same server account ID can be imported when that account has no saved cloud workspace.

## Testing

[![CI](https://github.com/aadityakumar-netizen/The-Last-Minute-Life-Saver/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aadityakumar-netizen/The-Last-Minute-Life-Saver/actions/workflows/ci.yml) · [Availability checks](https://github.com/aadityakumar-netizen/The-Last-Minute-Life-Saver/actions/workflows/availability.yml)

CI runs type checking, build and database-backed tests using an isolated MongoDB service. A read-only scheduled availability probe checks the public homepage and database readiness without submitting user data or calling the AI provider.

```bash
npm run lint
npm run build
npm test
```

For the full database-backed test suite, use a **disposable local MongoDB** database:

```bash
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/vibe2ship_test npm test
```

On PowerShell:

```powershell
$env:TEST_MONGODB_URI = "mongodb://127.0.0.1:27017/vibe2ship_test"
npm test
```

The integration tests clear collections only in that explicitly named local test database. They check session protection, account isolation, API rewrites, workspace sync and conflict handling, plus Rescue Mode validation, fallback behavior, cancellation and timer transitions. Never point test scripts at Atlas production or preview data.

## Deployment on Vercel

Import the GitHub repository and use the Vite framework preset, repository root as the root directory, `npm run build` as the build command and `dist` as the output directory. Keep deployment protection enabled for previews.

Use distinct MongoDB database users with access only to their respective databases, and separate configuration per environment.

| Variable | Preview | Production |
| --- | --- | --- |
| `MONGODB_DB` | `vibe2ship_preview` | `vibe2ship` |
| `MONGODB_URI` | Atlas URI targeting `/vibe2ship_preview` | Atlas URI targeting `/vibe2ship` |
| `GEMINI_API_KEY` | Optional separate test key | Optional production key |
| `VITE_GOOGLE_CLIENT_ID` | Optional Google OAuth client ID | Optional Google OAuth client ID |

The URI database name must match the configured environment exactly. Both Atlas SRV and standard replica-set URIs are supported; use Atlas's standard connection string if SRV DNS resolution fails, keeping credentials server-side. Redeploy the relevant environment after configuration changes. To configure Calendar, enable its API and authorize the exact deployment origin's `/auth/callback` redirect URI on your Google OAuth client. Live Gemini generation, calendar authorization and export require environment-specific verification; browser voice capabilities also depend on browser support and permissions.

## Author

See [COPYRIGHT.md](COPYRIGHT.md) for attribution and third-party notices. This does not change existing license terms.


**© 2026 The Last-Minute Life Saver · Designed & Developed by [Aditya Kumar](https://aditya-portfolio-six-silk.vercel.app/)**

[GitHub](https://github.com/aadityakumar-netizen) · [Portfolio](https://aditya-portfolio-six-silk.vercel.app/)

## Privacy and responsible disclosure

[Privacy & data information](https://vibe2ship-project.vercel.app/privacy.html) · [Security reporting](SECURITY.md)
