# SAATHI — AI-Ready Task & Team Productivity Platform

A React + TypeScript + Vite productivity workspace with 22-column task execution telemetry, recurring streak tracking, interactive subtasks, multi-dimensional tags, shared team boards with multi-member assignment, offline sync queuing, and an offline-first Android APK with optional multi-device server sync.

---

## Download SAATHI (Windows, macOS, Linux & Android)

Install the latest packages directly from [GitHub Releases](https://github.com/shivamcuj/SAATHI/releases):

| Platform | Package / Method | Download / Build |
| --- | --- | --- |
| **Windows (x64)** | Installer (`.exe`) · Portable (`.zip`) | [SAATHI-Windows-Setup.exe](https://github.com/shivamcuj/SAATHI/releases/latest/download/SAATHI-Windows-Setup.exe) · [SAATHI-Windows-Portable.zip](https://github.com/shivamcuj/SAATHI/releases/latest/download/SAATHI-Windows-Portable.zip) |
| **Android** | Offline-First APK (`2.3.2`) | [saathi-android.apk](https://github.com/shivamcuj/SAATHI/releases/latest/download/saathi-android.apk) · [Repo Raw APK](https://github.com/shivamcuj/SAATHI/raw/main/downloads/saathi-android.apk) |
| **macOS (Universal)** | Electron `.dmg` / `.zip` | `npm install && npm run desktop:build:mac` (or enable [CI Release Workflow](docs/github-release-workflow.yml)) |
| **Linux (x64)** | Portable (`.tar.xz`) · `AppImage` / `.deb` | [SAATHI-Linux.tar.xz](https://github.com/shivamcuj/SAATHI/releases/latest/download/SAATHI-Linux.tar.xz) (`tar -xf SAATHI-Linux.tar.xz && ./SAATHI-Linux/todo-app`) · or `npm run desktop:build:linux` for `.AppImage`/`.deb` |

> **Enable Cloud Builds for macOS (`.dmg`) & Linux `.AppImage`/`.deb`:** Building `.dmg` on Windows is blocked by Apple/`electron-builder` host constraints. Copy [docs/github-release-workflow.yml](docs/github-release-workflow.yml) to `.github/workflows/release.yml` and push with `gh auth refresh -s workflow` so GitHub Actions automatically builds & attaches `.dmg`, `.AppImage`, `.deb`, `.exe`, and `.apk` on every `v*` tag.

> **Built-in AI Prediction:** Every desktop, web, and Android build runs the trained `HistGradientBoostingClassifier` (`gbdt_delay_model.joblib`, `94.0%` OOF ROC-AUC) locally for instant task delay risk forecasts and deadline/priority tips while adding tasks.

### Offline, Home Screen Widget & Multi-Device Sync on Android
- **Standalone Offline Mode (default):** Works completely on-device without Wi-Fi or an external backend (`SaathiDbStore` + `LocalApiHandler`), including sign-up/sign-in, personal tasks, AI task predictions, recurring `Daily`/`Weekly`/`Bi-weekly`/`Monthly` streak rollover, subtasks, tags, teams, and CSV exports saved to **Downloads**.
- **Home Screen Widget (`SaathiWidgetProvider`):** Displays Today pending count, Overdue count, and Daily streak status directly on your Android home screen (even offline), with scrollable pending tasks, 1-tap checkbox completion, and a `+` quick-add shortcut into the app composer.
- **Online Sync Mode:** Tap the floating **`Offline • Sync`** pill inside the app anytime to connect a PC/LAN (`http://<PC-IP>:5173`) or cloud server URL and automatically sync tasks and teams across devices for your email ID with automatic offline caching and reconnection merge.

---

## Getting Started

```bash
npm install
npm run dev
```

Vite starts on `http://localhost:5173` and mounts the Node API directly in-process — no separate backend command or proxy required. Accounts, sessions, teams, and tasks are persisted locally in `server/data/db.json` (git-ignored, created on first signup).

### Production Build & Server

```bash
npm run build
npm start
```

This builds `dist/` and serves both the static client and `/api/*` endpoints from Node (default `http://localhost:4173`). Configure `PORT` and `DATA_DIR` as needed:

```bash
PORT=8080 DATA_DIR=/var/lib/saathi node server/index.mjs
```

### Android (Capacitor) Build

SAATHI includes a pre-configured Capacitor Android project (`capacitor.config.ts` and `android/`) with safe-area insets, hardware Back button handling, status bar theme syncing, local deadline/streak notifications, and offline mutation queuing.

```bash
# Build web bundle and sync assets & plugins to android/
npm run cap:sync

# Open the native Android project in Android Studio (requires JDK & Android SDK)
npm run cap:open
```

When pointing an Android APK to a remote API server, set `VITE_API_URL` before running `npm run cap:sync`:

```bash
VITE_API_URL=https://your-api-domain.com npm run cap:sync
```

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server + mounted API with HMR (`http://localhost:5173`) |
| `npm run build` | Type-check (`tsc --noEmit`) and build production assets to `dist/` |
| `npm start` | Serve built `dist/` + API via `server/index.mjs` |
| `npm run preview` | Vite preview server with mounted API |
| `npm run typecheck` | Run TypeScript type check only |
| `npm test` | Run all Vitest test suites (`store`, `tasks`, `api`, `mobile`) |
| `npm run cap:sync` | Build production bundle and sync to Capacitor `android/` |
| `npm run cap:open` | Open `android/` in Android Studio |

---

## Key Features

### 1. Personal Workspace & Execution Telemetry (`v2`)
- **5-Digit Telemetry IDs:** Tasks are assigned structured dataset IDs (`TSK-00001`–`TSK-99999`, e.g., `TSK-00270`).
- **22-Column AI Dataset Engine (`src/lib/analytics.ts`):** Captures creation date, initial due date, rescheduled dates, effective deadline, completion date, priority, category, recurrence, lead days, shift count, shift days, shift reason, completion delta, actual duration, and delay status (`Early`, `On Time`, `Delayed`, `Pending`).
- **KPI Summary & CSV Import/Export (`KpiSummary.tsx`):** Live On-Time Delivery %, Delayed Delivery %, Deadline Shifts, and Top Bottleneck metrics, with 1-click **Export AI Dataset (CSV)** and **Import CSV** support.
- **Deadline Shift Tracking (`ShiftReasonModal.tsx`):** Postponing an existing task's deadline prompts for a structured bottleneck reason (`Dependency Block`, `Scope Expansion`, `Resource Reallocation`, `Client Feedback Delay`, `Technical Roadblock`) while preserving `originalDueDate` and incrementing `shiftCount`.
- **Supabase SQL Schema (`supabase/schema.sql`):** Ready-to-deploy PostgreSQL schema with generated telemetry columns, Row-Level Security (RLS) policies, and `v_task_analytics_dataset` view.

### 2. Recurring Tasks & Streak Tracking
- **Automatic Rollover (`Daily`, `Weekly`, `Bi-weekly`, `Monthly`):** Completed recurring tasks automatically spawn the next cycle's pending occurrence on rollover (via both `GET /api/tasks`, `GET /api/teams/:teamId/tasks`, and live midnight `NowContext` checks) while keeping past completion records intact for streak history and AI telemetry.
- **Editable Recurrence & Streak Badges:** Change any task's recurrence cadence after creation inside its **Details** panel; recurring tasks show active streak counts (`🔥`) on their chip.

### 3. Subtasks, Tags, Categories & Filtering
- **Interactive Subtasks / Checklists:** Add, check off, and delete checklist steps inside any task; progress % and completion stay synchronized with subtask completion.
- **Color-Coded Tags & Categories:** Categorize tasks across 8 engineering/operations domains and attach up to 15 `#tags` per task with click-to-filter support.
- **Deadlines & Timezones:** Optional date and 24-hour clock time (`dueAt` ISO instant + IANA `dueTimeZone`), overdue highlighting, and `"Today"` / `"Tomorrow"` badges.
- **Search, Filter & Sort:** Filter by `All`, `Pending`, `Overdue`, `Completed`, `#tag`, or `Category`, and sort by newest, due date, or priority (`urgent` / `high` / `medium` / `low`).

### 4. Shared Teams & Collaborative Assignment
- **Shared Team Boards:** Create teams, invite or add members by email (pending invites auto-join on sign-in), rename/delete teams, or leave a team.
- **Multi-Member & Whole-Team Assignment:** Assign tasks to **All Members (Everyone)**, a single member, or any subset of 2–3+ teammates using the multi-select picker in `AddTaskForm.tsx`.
- **Shared Tracking & Management Permissions:** Any team member can check off tasks, update subtasks/progress, create tasks with assignees, and delete tasks (with idempotent deletion and multi-identifier resolution).
- **Cross-Team "Assigned to you" Panel:** Aggregates all team tasks assigned to you directly or to `All Members` on the **My tasks** page for quick progress tracking.

### 5. Mobile, Notifications & Offline Sync
- **Local Reminders (`src/lib/notifications.ts`):** Toggle reminders from the header bell icon for upcoming deadlines (30 minutes prior for timed tasks, 9:00 AM for date-only tasks) and an 8:00 PM evening reminder if any `Daily` streak task is still incomplete.
- **True Offline Mode & Mutation Queue (`src/lib/offlineQueue.ts`):** Caches active session user, personal tasks, team list, and team boards in `localStorage`. Offline edits, creations, and deletions are queued, coalesced, and automatically replayed when network connectivity returns.
- **Native Android Polish (`src/lib/capacitor.ts`):** Syncs Android status bar colors/icons with Light/Dark theme, handles hardware Back button navigation (closes drawer/steps back before exiting), and enforces touch-friendly targets and safe-area insets.

---

## Project Structure

```text
android/                       # Native Capacitor Android project
capacitor.config.ts            # Capacitor configuration (com.saathi.todo)
supabase/
└── schema.sql                 # PostgreSQL schema & 22-column analytics view
server/
├── api.mjs                    # Auth, personal/team task routes, recurrence rollover, validation
├── auth.mjs                   # scrypt password hashing & session token helpers
├── store.mjs                  # Atomic JSON store (temp + fsync + rename + lock)
├── index.mjs                  # Production HTTP server (dist + API)
└── data/db.json               # Runtime database (git-ignored)
src/
├── App.tsx                    # Auth gate, theme status bar sync, workspace shell
├── main.tsx                   # React root + ErrorBoundary + AuthProvider + NowProvider
├── index.css                  # Tailwind v4 styles, safe-area variables, mobile polish
├── types.ts                   # Task, Team, TeamTask, Telemetry, ReassignControl types
├── lib/
│   ├── analytics.ts           # 22-column telemetry computation & CSV import/export
│   ├── api.ts                 # Fetch client with VITE_API_URL & credentials support
│   ├── capacitor.ts           # Native Android status bar, back button, network listener
│   ├── flush.ts               # Unmount/navigation pending-save flush coordinator
│   ├── notifications.ts       # Local deadline & daily streak reminder scheduler
│   ├── offlineQueue.ts        # Team/personal caching & offline mutation replay queue
│   ├── priority.ts            # Priority ranking and badge styles
│   ├── supabase.ts            # Supabase client & task <-> SQL row mappers
│   ├── tasks.ts               # Pure task state, formatting, rollover, and streak logic
│   └── team.ts                # Multi-assignee formatting & shared team permissions
├── context/
│   ├── AuthContext.tsx        # Email/password auth + offline user continuity
│   └── NowContext.tsx         # Live clock for overdue states & midnight recurrence rollover
├── hooks/
│   ├── useAssignedTasks.ts    # Cross-team assigned task feed
│   ├── useTaskStore.ts        # Personal tasks sync, revisions, conflicts & offline flush
│   ├── useTeamBoard.ts        # Shared board polling, optimistic PATCH, offline queue
│   ├── useTeams.ts            # Team CRUD & offline cache
│   └── useTheme.ts            # Light/dark theme persistence
└── components/
    ├── AddTaskForm.tsx        # Task composer with category, priority, repeat, multi-assignee, tags
    ├── AssignedTasksPanel.tsx # Cross-team "Assigned to you" panel
    ├── AuthScreen.tsx         # Simple email & password sign-in / registration
    ├── DeadlineFields.tsx     # Date/time inputs with Today / Tomorrow shortcuts
    ├── ErrorBoundary.tsx      # Recoverable runtime error fallback
    ├── Header.tsx             # Workspace header, offline/sync pill, reminder toggle, theme, sign out
    ├── KpiSummary.tsx         # Analytics KPI grid + CSV import/export controls
    ├── ShiftReasonModal.tsx   # Reschedule bottleneck reason selector modal
    ├── Sidebar.tsx            # Personal / Teams navigation (desktop + mobile drawer)
    ├── StatusBar.tsx          # Task count summary & clear completed button
    ├── TaskItem.tsx           # Task row, subtasks, tags, progress slider, editable recurrence/deadline
    ├── TaskList.tsx           # Filtered/sorted task list & empty states
    ├── TasksPage.tsx          # Private workspace view + KPI summary + notifications sync
    ├── TeamPage.tsx           # Shared team board, member management & assignee filtering
    ├── Toolbar.tsx            # Filter pills, search, category/tag chips & sort selector
    ├── Workspace.tsx          # Main responsive shell + Android Back/network lifecycle
    └── icons.tsx              # Custom SVG icon set
tests/
├── api.test.mjs               # API revision, team permission, recurrence & multi-assignee tests
├── mobile.test.ts             # Offline queue coalescing, caching & notification trigger tests
├── store.test.mjs             # Atomic JSON store tests
└── tasks.test.ts              # Task CRUD, telemetry CSV, rollover & formatting tests
```

---

## API & Storage Notes

- **Authentication:** Salted `scrypt` password hashes and SHA-256 hashed opaque `todo_session` cookies (`HttpOnly`, `SameSite=Lax`, 30-day TTL; set `COOKIE_SECURE=1` over HTTPS).
- **Secure Password Reset (`server/mailer.mjs` & Offline Recovery Keys):**
  - **Windows / Linux / macOS Desktop (No Terminal Required):** Every new account receives a one-time 24-character **Personal Recovery Key** (`XXXX-XXXX-...`, stored salted & `scrypt`-hashed) with Copy and `.txt` backup so passwords can be reset offline anytime — and **Security, Recovery Key & Email Reset** inside the sidebar lets desktop users rotate their Recovery Key or test & save a free **Gmail App Password** / **Brevo SMTP** account directly in the app.
  - **Web / Self-Hosted SMTP:** Supports standard SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `APP_ORIGIN` in `.env.example`, zero extra npm dependencies) with 256-bit single-use SHA-256-hashed tokens, anti-enumeration `200` responses, 60-second email cooldowns, IP rate limits, fail-closed checks on non-loopback hosts & unconfigured desktop builds, full session revocation, and password-change security alerts.
- **Concurrency:** Personal task updates (`PUT /api/tasks`) and team task updates (`PATCH /api/teams/:teamId/tasks/:taskId`) use `If-Match` optimistic revision/version locking (`409` on conflict). Team task `DELETE` operations are idempotent.
- **Team Endpoints:**
  - `GET / POST /api/teams`, `PATCH / DELETE /api/teams/:teamId`
  - `POST /api/teams/:teamId/members`, `DELETE /api/teams/:teamId/members/:userId`
  - `DELETE /api/teams/:teamId/invites/:inviteId`, `POST /api/teams/:teamId/leave`
  - `GET / POST /api/teams/:teamId/tasks`, `PATCH / DELETE /api/teams/:teamId/tasks/:taskId`
  - `GET /api/me/assigned-tasks`
