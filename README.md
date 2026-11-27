# To-Do

A React + TypeScript + Vite to-do app with priority, deadlines (date and optional time), filtering,
search, dark mode, email/password accounts, private personal tasks, and shared team boards.
Everything is stored server-side in one JSON file.

## Getting started

```bash
npm install
npm run dev
```

Vite opens http://localhost:5173. Accounts and tasks are kept in `server/data/db.json`, which is
created on the first signup. `npm run dev` starts the API and the app together — no second process
and no proxy.

To run the production build:

```bash
npm run build
npm start
```

That serves `dist/` and the API from a single Node server (default http://localhost:4173). Set
`PORT` and `DATA_DIR` to change the port or where the JSON database lives:

```bash
PORT=8080 DATA_DIR=/var/lib/todo node server/index.mjs
```

## Scripts

| Command             | What it does                                          |
| ------------------- | ----------------------------------------------------- |
| `npm run dev`       | Dev server (app + API) with hot module reloading      |
| `npm run build`     | Type-check (`tsc`), then build to `dist/`             |
| `npm start`         | Serve the built app + API with Node                   |
| `npm run preview`   | Vite's preview server (also mounts the API)           |
| `npm run typecheck` | Type-check only, no build                             |

## Accounts

- **Email + password.** Register with an email and a password of at least 8 characters.
- **Per-user tasks.** Tasks are stored under the signed-in user's id; two accounts cannot see each
  other's tasks.
- **Hashed passwords.** Passwords are salted and hashed with scrypt. Only the hash is written to
  `db.json` — never the password itself.
- **Sessions.** Signing in sets an opaque `todo_session` cookie (`HttpOnly`, `SameSite=Lax`, 30-day
  expiry). Only a SHA-256 hash of each token is stored server-side. Signing out deletes the session.
- **Rate limiting.** Ten failed sign-ins for the same email within 15 minutes are throttled.
- **Forgot password (local only).** Without a mail provider, the reset link is printed to the server
  console. Open it to choose a new password; links are single-use and expire after 30 minutes. A
  reset also invalidates every existing session for that account.

If you set `COOKIE_SECURE=1`, session cookies get the `Secure` flag — do this when serving over
HTTPS.

## Teams

The sidebar separates **My tasks** from every team you belong to. Each team has one shared board,
visible to all its members; personal tasks are never shown there.

- **Host creates the team.** Whoever creates a team is its host (👑). The host can rename or delete
  the team, add/remove people, and reassign any task.
- **Add people by email.** If the email already has an account, they join immediately. If not, a
  pending invite is created and they join automatically as soon as they register or sign in with
  that email — no accept step.
- **Permissions.** Every team member can tick completion and move the progress bar on any task on the
  shared board, so a task assigned by the host can be tracked by the whole team. Renaming, deleting,
  and reassigning a task are limited to its assignee and the host; teammates without that role see
  those controls hidden. A non-host can only assign a new task to themselves; the host can assign to
  any member and reassign later.
- **Leaving or removal.** Members can leave; the host cannot (they delete the team instead). Tasks
  belonging to someone who leaves or is removed stay on the board and go back to the host.
- **Live sharing.** The board refreshes every 10 seconds and when the tab regains focus. Each edit
  is saved as its own PATCH, so two people editing different tasks never overwrite each other.
- **Assignee filter.** Narrow the shared board to one person's tasks with the "Assigned to" dropdown.
- **Limits.** 50 members per team, 2,000 tasks per team, and 20 hosted teams per user.

Sign-in is email/password only. Google sign-in is not wired up yet; the team features work with any
email/password account.

## Features

- **Accounts** — register, sign in, sign out, stay signed in across reloads and restarts
- **Add** tasks with priority (high / medium / low) and an optional deadline, with an optional clock time alongside the date
- **Expand any task** (▾) to log progress and notes:
  - **Progress slider** 0–100% with quick-set chips (0 / 25 / 50 / 75 / 100)
  - **Notes field** for free-form updates like "outline done, half the draft written"
  - A `%` pill and 📝 marker appear on the row so you can see status at a glance
- **Progress and completion stay in sync** — hitting 100% marks the task done; unchecking reopens it at 0%
- **Complete** via checkbox — finished tasks dim, strike through, and sink to the bottom
- **Edit** inline by clicking the task text; Enter saves, Escape cancels, blank input is discarded
- **Delete** a single task, or clear all completed ones at once
- **Filter** All / Pending / Overdue / Completed, with live counts — the Overdue tab turns red when anything is late
- **Full details on every task, including completed ones** — expand a row for status, priority, full deadline, when it was added, its progress slider, and its notes
- **Search** filters tasks as you type
- **Sort** by newest, deadline (undated last), or priority (high first)
- **Overdue** highlighting on past-due tasks; "Today" / "Tomorrow" labels. A deadline with a time becomes overdue the moment that time passes; a date-only deadline becomes overdue the next day
- **Dark mode** toggle that follows your OS on first visit and is remembered after
- **Autosave** to the server on a short debounce, with a retry button if a save fails

Tasks created before `progress`/`notes` existed are migrated automatically: completed ones become
100%, open ones 0%.

## Structure

```
server/
├── api.mjs                  # routes, validation, rate limiting, auth + team permissions
├── auth.mjs                 # scrypt hashing + token helpers
├── store.mjs                # atomic JSON-file storage
├── index.mjs                # production server (static dist + API + SPA fallback)
└── data/db.json             # created at runtime, git-ignored
src/
├── App.tsx                  # auth gate: sign-in screen or Workspace
├── main.tsx                 # React root + ErrorBoundary + AuthProvider
├── index.css                # Tailwind v4 entry + dark variant
├── types.ts                 # Task, Team, TeamTask, filters, view state
├── lib/
│   ├── api.ts               # fetch wrappers for auth, personal tasks, teams
│   ├── tasks.ts             # pure logic: create/filter/sort/dates/parsing
│   ├── team.ts              # assignee labels + edit-permission helper
│   ├── flush.ts             # registry that waits for pending autosaves
│   └── priority.ts          # priority ordering and badge styling
├── context/
│   └── AuthContext.tsx      # current user + login/register/logout/reset
├── hooks/
│   ├── useTaskStore.ts      # private board: load, debounced save, retry
│   ├── useTeams.ts          # team list + create/rename/delete/members/invites
│   ├── useTeamBoard.ts      # shared board: poll, per-task PATCH, optimistic edits
│   └── useTheme.ts          # theme state + <html class="dark">
└── components/
    ├── AuthScreen.tsx       # login / register / forgot / reset forms
    ├── Workspace.tsx        # sidebar + header + active board
    ├── Sidebar.tsx          # My tasks / teams / create team (desktop + drawer)
    ├── TeamPage.tsx         # shared board, members, invites, host controls
    ├── TasksPage.tsx        # private board
    ├── Header.tsx           # title, email, menu, theme toggle, sign out
    ├── AddTaskForm.tsx      # text, priority, deadline, optional assignee
    ├── Toolbar.tsx          # filter tabs, search, sort
    ├── TaskList.tsx         # list + empty states + team metadata
    ├── TaskItem.tsx         # checkbox, badges, inline editing, details, reassign
    ├── StatusBar.tsx        # remaining count + optional clear completed
    └── ErrorBoundary.tsx    # shows a recoverable message instead of a blank page
```

All task state logic lives in `src/lib/tasks.ts` as pure functions, so it is easy to test or reuse.
The server independently sanitises every task before writing it, so the JSON file can never drift
out of shape.

## Notes

- Tailwind CSS v4 is wired through `@tailwindcss/vite` — no `tailwind.config.js` needed.
- Dark mode uses a custom `dark` variant bound to the `dark` class on `<html>`.
- A tiny inline script in `index.html` applies the saved theme before first paint to avoid a flash.
- `localStorage` is used only for the theme (`todo-app.theme`). Tasks live on the server.
- The JSON store writes atomically (temp file + rename), so a crash mid-write cannot corrupt it.
- Back up `server/data/db.json` to keep a copy of all accounts and tasks.
- `db.json` holds `users`, `sessions`, `resets`, `tasks` (keyed by user id), `teams`, `memberships`,
  `teamInvites`, and `teamTasks` (keyed by team id). A deadline is `dueDate` (`YYYY-MM-DD`) plus an
  optional `dueTime` (`HH:MM`, 24-hour local time).
- Team API routes (all require the session cookie):
  - `GET/POST /api/teams`, `PATCH/DELETE /api/teams/:teamId`
  - `POST /api/teams/:teamId/members`, `DELETE /api/teams/:teamId/members/:userId`
  - `DELETE /api/teams/:teamId/invites/:inviteId`, `POST /api/teams/:teamId/leave`
  - `GET/POST /api/teams/:teamId/tasks`, `PATCH/DELETE /api/teams/:teamId/tasks/:taskId`
- Non-members get 404 for team routes, so team names and tasks are not leaked. Personal tasks use a
  whole-array `PUT /api/tasks`; team tasks use individual POST/PATCH/DELETE requests to avoid
  overwriting a teammate's concurrent change.
