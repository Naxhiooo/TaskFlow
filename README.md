# TaskFlow

> A full-stack SaaS project management application built as a portfolio project.
> Real-time Kanban boards, team collaboration, role-based access, and activity auditing — inspired by Trello and Linear.

---

## Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Demo Credentials](#demo-credentials)
- [API Overview](#api-overview)
- [Tests](#tests)
- [Design Decisions](#design-decisions)

---

## Features

### Task Management
- **Kanban board** — drag-and-drop across 5 columns (Backlog → To Do → In Progress → In Review → Done) with horizontal auto-scroll
- **Task details** — title, description, status, priority, due date, multiple assignees, color labels, comments
- **Multi-assignee** — assign multiple team members per task, shown as stacked avatars on the card
- **Labels** — project-scoped color labels; create, edit, and delete directly from the task modal
- **Filters** — filter the Kanban board by priority, assignee, or text search in real time
- **Role-based task access** — Members can only edit/delete their own tasks; Admins and Owners are unrestricted

### Collaboration
- **Comments** — per-task threaded comments with inline edit/delete
- **@mentions** — type `@name` in a comment to mention a member; they receive an instant notification
- **Real-time sync** — task create/update/delete events broadcast via WebSocket to all project members simultaneously

### Teams & Projects
- **Projects** — create multiple projects; each has its own board, members, labels, and activity log
- **Invitations** — invite members by email; invitation accept/decline flow with email notification
- **Role-based permissions** — Owner, Admin, Member roles enforced on both backend and frontend

### Activity & Analytics
- **Activity feed** — full audit log per project, grouped by day, with before/after change pills for status, priority, title, and date
- **Project stats** — KPI cards (total, completed, this week, in-progress), bar charts by status/priority, and workload table per member
- **Export to CSV** — download the full activity log as a UTF-8 CSV compatible with Excel

### Notifications
- In-app notification bell with real-time badge counter
- Notifications for task assignments, comments, @mentions, and project invitations
- Mark individual or all notifications as read; paginated history

### User Account
- **Authentication** — local email/password with email verification, plus OAuth via Google and GitHub
- **JWT** — short-lived access tokens (15 min) with silent refresh (7 day refresh token)
- **Profile** — update display name, upload avatar image, change password

### UI / UX
- **Dark / light theme** — toggle in the topbar; respects `prefers-color-scheme` on first load, saved to `localStorage`
- **Responsive** — sidebar collapses to a slide-in drawer on mobile
- **Animations** — tab switch fade-in, Kanban column stagger, card entrance, modal scale, notification slide-in
- **Lazy loading** — all routes are lazily loaded with `loadComponent`; `PreloadAllModules` warms chunks in the background

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        CLIENT (Angular 22)                       │
│                                                                  │
│  ┌──────────┐  ┌──────────────┐  ┌──────────┐  ┌────────────┐  │
│  │  Auth    │  │   Projects   │  │Dashboard │  │  Profile   │  │
│  │ Feature  │  │   Feature    │  │ Feature  │  │  Feature   │  │
│  └──────────┘  └──────────────┘  └──────────┘  └────────────┘  │
│         │               │                                        │
│         └───────────────┴──── HTTP (JWT Bearer) ───────────────►│
│                              WebSocket (Socket.io) ─────────────►│
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    BACKEND (Express + TypeScript)                 │
│                                                                  │
│  Routes → Middleware (auth, RBAC, validation) → Controller       │
│                         │                                        │
│                    Service layer                                  │
│                (business logic, change detection,                 │
│                 activity logging, notifications)                  │
│                         │                                        │
│                  Repository layer                                 │
│          ┌──────────────┼──────────────┐                         │
│          │              │              │                         │
│          ▼              ▼              ▼                         │
│      Prisma ORM     Mongoose       ioredis                       │
└──────────┬──────────────┬──────────────┬────────────────────────┘
           │              │              │
     ┌─────▼─────┐  ┌─────▼──────┐  ┌──▼─────┐
     │PostgreSQL │  │  MongoDB   │  │ Redis  │
     │(relational│  │(audit logs)│  │(cache) │
     │  data)    │  │            │  │        │
     └───────────┘  └────────────┘  └────────┘
```

**Data flow for a task update:**
1. Angular calls `PATCH /projects/:id/tasks/:taskId`
2. `requireProjectAccess` + `requireTaskAccess` middlewares validate JWT and check role
3. `taskService.update` compares old vs new values field-by-field, writes a structured `changes` object
4. Repository updates PostgreSQL via Prisma; activity log written to MongoDB
5. Socket.io broadcasts `task:updated` to the project room
6. Notification sent to newly-added assignees

---

## Tech Stack

### Backend
| Layer | Technology | Notes |
|---|---|---|
| Runtime | Node.js 26 + TypeScript | Strict mode |
| Framework | Express 4 | Repository + Service pattern |
| Primary DB | PostgreSQL 16 via Prisma ORM | Migrations, type-safe queries |
| Audit DB | MongoDB 7 via Mongoose | Append-only activity logs |
| Cache | Redis 7 via ioredis | Rate limiting |
| Real-time | Socket.io 4 | Project rooms, task events, notifications |
| Auth | JWT + Passport.js OAuth2 | Access 15 min / Refresh 7 d |
| Email | Nodemailer (SMTP); Mailpit in development | Invitations, account emails, reminders; retried when they fail |
| File uploads | Multer | Avatar images |
| Testing | Jest + ts-jest | Unit tests for services (27 tests) |

### Frontend
| Layer | Technology | Notes |
|---|---|---|
| Framework | Angular 22 | Standalone components only |
| State | Angular Signals | No NgRx or BehaviorSubjects |
| Drag & drop | Angular CDK `DragDropModule` | Kanban with auto-scroll |
| Styling | Global SCSS | CSS custom properties, no component styles |
| Forms | Reactive Forms | With custom validation |
| Real-time | Socket.io client | Synced with backend rooms |
| Animations | Pure CSS keyframes | No Angular Animations module needed |

---

## Project Structure

```
taskflow/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma          # Full data model
│   │   └── migrations/            # PostgreSQL migration history
│   ├── src/
│   │   ├── __tests__/             # Jest unit tests (27 tests)
│   │   ├── config/                # DB connections, env, upload, passport
│   │   ├── controllers/           # Thin request handlers
│   │   ├── interfaces/            # TypeScript DTOs and response types
│   │   ├── middlewares/           # auth, RBAC (project + task), error, validation
│   │   ├── models/                # Mongoose ActivityLog model
│   │   ├── repositories/          # All DB access (Prisma + Mongoose)
│   │   ├── routes/                # Express routers
│   │   ├── services/              # Business logic, notifications, email
│   │   ├── scripts/seed.ts        # Demo data (15 users, 6 projects, 73 tasks)
│   │   └── utils/                 # JWT, hashing, response helpers, logging
│   ├── .env.example
│   └── jest.config.ts
│
├── frontend/
│   └── src/app/
│       ├── core/
│       │   ├── guards/            # authGuard, guestGuard
│       │   ├── interceptors/      # JWT attach, token refresh, error handling
│       │   └── services/          # socket, notification, storage, theme
│       ├── features/
│       │   ├── auth/              # Login, register, verify email, OAuth callback
│       │   ├── dashboard/         # Projects overview
│       │   ├── profile/           # Avatar, name, password
│       │   └── projects/
│       │       ├── components/    # kanban-board, task-card, task-modal,
│       │       │                  # task-comments, activity-feed, project-stats,
│       │       │                  # member-list, kanban-filters
│       │       ├── pages/         # project-list, project-detail, join
│       │       └── services/      # task, project, comment, label, activity, stats
│       ├── layouts/               # MainLayout (sidebar+topbar), AuthLayout
│       └── shared/
│           ├── components/        # toast, confirm-dialog, notification-bell
│           ├── interfaces/        # Shared TypeScript types
│           ├── pipes/             # dateFormat, initials, statusLabel
│           └── utils/             # API error parser
│
├── docker-compose.yml             # PostgreSQL + MongoDB + Redis
└── .gitignore
```

---

## Getting Started

### Prerequisites

- **Node.js 26** (LTS), the version CI and the Docker images use. The frontend's Angular 22 requires Node `^22.22.3 || ^24.15.0 || >=26.0.0`.
- **Docker + Docker Compose** (for the databases and the test inbox)

### 1 — Configure

```bash
cd backend
cp .env.example .env
```

Edit `backend/.env`: generate the two JWT secrets, choose the database passwords (the same one in `POSTGRES_PASSWORD` and `DATABASE_URL`, and in `MONGO_PASSWORD` and `MONGO_URI`). As it comes, email goes to Mailpit (step 2) and never reaches a real inbox; to send real emails, set an SMTP account instead. The Google and GitHub keys are optional: the sign-in pages only show the providers that have them. The API checks this file when it starts, and lists anything missing or still set to an example value.

### 2 — Start the databases

From the repository root:

```bash
docker compose --env-file backend/.env up -d
```

Starts PostgreSQL, MongoDB, Redis and Mailpit with the credentials from `backend/.env`. Mailpit keeps every email the API sends, the verification and password links included: read them at http://localhost:8025. They listen on 127.0.0.1 only, so other machines on the network cannot reach them.

### 3 — Backend

```bash
cd backend
npm install
npx prisma migrate dev           # Apply schema to PostgreSQL
npm run seed -- --reset-demo     # Load demo data (optional)
npm run dev                      # → http://localhost:3000
```

A database created with `prisma db push` before the migrations recorded the `task_assignees` table already has it. Mark that migration as applied once, then apply the rest:

```bash
npx prisma migrate resolve --applied 20261130201000_add_task_assignees
npx prisma migrate deploy
```

### 4 — Frontend

```bash
cd frontend
npm install
npm start                        # → http://localhost:4200
```

The dev server forwards `/api`, `/socket.io` and `/uploads` to the API on port 3000 (`proxy.conf.json`), so the app uses the same relative addresses as in production.

---

## Demo Credentials

`npm run seed -- --reset-demo` (from `backend/`) replaces the demo data: it deletes the `@taskflow.dev` users and the projects they own, and leaves every other account and project alone. It refuses to run with `NODE_ENV=production`.

All the demo users share one password, which the seed prints when it finishes: a random one on each run, or `SEED_PASSWORD` from `backend/.env`.

| Role | Email |
|------|-------|
| Owner | `demo@taskflow.dev` |
| Member | `jordan@taskflow.dev` |
| QA | `sofia@taskflow.dev` |

The seed creates **6 projects**, **73 tasks**, **15 team members**, and **16 comments** with realistic data.

---

## API Overview

Base URL: `http://localhost:3000/api/v1`

| Resource | Method | Endpoint |
|---|---|---|
| Auth | POST | `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/refresh` |
| Me | GET | `/auth/me` |
| OAuth | GET | `/auth/google`, `/auth/github` |
| Projects | GET / POST | `/projects` |
| Project | GET / PATCH / DELETE | `/projects/:id` |
| Members | POST / DELETE | `/projects/:id/members` |
| Invitations | POST | `/projects/invitations/accept`, `/invitations/decline` |
| Tasks | GET / POST | `/projects/:id/tasks` |
| Task | GET / PUT / DELETE | `/projects/:id/tasks/:taskId` |
| Several tasks | PATCH / DELETE | `/projects/:id/tasks/bulk` (`taskIds`, up to 500, plus `status`, `priority`, `assign` or `unassign`; all of them or none) |
| Restore | POST | `/projects/:id/tasks/:taskId/restore`, `/projects/:id/tasks/bulk/restore` |
| Comments | GET / POST / PATCH / DELETE | `/projects/:id/tasks/:taskId/comments` |
| Labels | GET / POST / PATCH / DELETE | `/projects/:id/labels` |
| Label ↔ Task | POST / DELETE | `/projects/:id/labels/:labelId/tasks/:taskId` |
| Activity | GET | `/projects/:id/activity?page=1&limit=20` |
| Activity CSV | GET | `/projects/:id/activity/export` |
| Stats | GET | `/projects/:id/stats` |
| Notifications | GET / PATCH | `/notifications`, `/notifications/:id/read`, `/notifications/read-all` |
| User | GET / PATCH / DELETE | `/users/me` (PATCH takes the avatar too; DELETE deletes the account) |
| Password | PATCH | `/users/me/password` |
| Notification settings | GET / PUT | `/users/me/notification-preferences` |

---

## Tests

```bash
cd backend
npm test              # run all tests
npm run test:coverage # with coverage report
```

The backend suites cover the services, the repositories' queries, the access rules and validation of the routes, the error answers, the rate limits and the configuration checks. Prisma, MongoDB and email are mocked, so the tests need no database.

The integration suites run the real API against a PostgreSQL database of their own and check who can reach what: anyone outside a project, a resource of another project, and each role. They need an empty database with the migrations applied, named in `TEST_DATABASE_URL` (never the one you work with):

```bash
cd backend
DATABASE_URL=<test database> npx prisma migrate deploy
TEST_DATABASE_URL=<test database> npm run test:integration
```

The frontend tests (Vitest) cover the interceptors, the guards, the token renewal, the task service, the due dates and moving cards on the board:

```bash
cd frontend
npx ng test --watch=false
```

Each pull request, and each push to `main`, runs the CI in `.github/workflows/ci.yml`: type checks, tests, the migrations applied to an empty PostgreSQL and compared with `schema.prisma`, both builds, and an audit of the production dependencies. Dependabot proposes dependency updates every week.

---

## Deployment

TaskFlow runs on one domain: nginx serves the SPA and forwards `/api`, `/socket.io` and `/uploads` to the API, so the SPA needs no configuration and no CORS is involved. `docker-compose.prod.yml` is an example of the whole stack:

```bash
cp .env.production.example .env.production       # fill it in; never commit it
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

- Only the web server publishes a port (`WEB_PORT`). Put a TLS terminator in front of it (Caddy, Traefik, a load balancer…) and raise `TRUST_PROXY` by one for it.
- The API applies the pending migrations when it starts (`prisma migrate deploy`, which never resets data), and it refuses to start while the configuration is incomplete or keeps example values.
- The databases are reachable only inside the stack. The API connects with users that own the TaskFlow databases but are not administrators; the scripts in `deploy/` create them the first time.
- In Google and GitHub, register `<APP_URL>/api/v1/auth/google/callback` and `<APP_URL>/api/v1/auth/github/callback`.
- Avatars live in the `uploads` volume: back it up along with the databases.
- The API runs its daily jobs itself, from `JOBS_HOUR` in `JOBS_TIME_ZONE`: the purge of the projects and tasks deleted more than 30 days ago (until then their owners can restore them), and the due-date reminders (a notification for each task due that day or overdue, and one email per person; each person can turn them off in their profile). With several API instances, a PostgreSQL advisory lock runs each job on one of them at a time, and every job is safe to run twice. They are on in production; elsewhere only with `JOBS_ENABLED=true`, since the reminders email everyone in the database.
- The API checks the SMTP server when it starts, and logs it if it does not answer or refuses the credentials. The account emails and the reminders go out from a queue in memory, after the answer, the account emails first: one that fails is tried again after 30 s, 2 min and 10 min, and then given up, in the error log. What is still in the queue when the API stops is lost, and the shutdown logs it. Invitations go out during the request, so the inviter learns whether they did.

---

## Design Decisions

**Why two databases?**
PostgreSQL handles all relational data with strict consistency guarantees. MongoDB stores activity logs as an append-only feed — no foreign keys needed, documents are self-contained, and write patterns are insert-only. This avoids adding significant write load to the primary DB.

**Why Angular Signals instead of NgRx?**
For a project of this size, Signals provide reactive state with zero boilerplate. Each service exposes typed `signal<T>()` values that components read directly. The result is less code, easier debugging, and no action/reducer/selector ceremony.

**Why structured `changes` metadata in activity logs?**
Storing `{ changes: { status: { from: "TODO", to: "DONE" } } }` instead of a flat string enables the activity feed to render rich before/after UI without re-fetching data and makes the exported CSV informative rather than cryptic.

**Why role-based task access at the middleware level?**
Putting the ownership check in `requireTaskAccess` middleware keeps the service layer clean and makes it easy to audit security rules in one place. ADMIN/OWNER bypass the check entirely; MEMBER must be creator or assignee.

**Why `PreloadAllModules`?**
Initial load only downloads the main chunk. After that, Angular preloads all lazy route chunks in the background so navigation feels instant — without the complexity of a custom preloading strategy.
