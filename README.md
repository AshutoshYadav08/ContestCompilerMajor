# Contest Compiler

**A Full-Stack Competitive Programming Platform & Asynchronous Online Judge**

Contest Compiler is a web-based coding contest management and automated code evaluation platform built with **Next.js 14 (App Router)**, **TypeScript**, **Clerk**, **Convex**, **Monaco Editor**, and **JDoodle**. It enables organisers to author timed programming contests with custom constraints and hidden test suites, while providing participants with a resizable browser IDE, asynchronous code execution, multi-language support, and real-time derived leaderboards.

---

## Evaluation Summary

| Dimension | Implementation Details |
| :--- | :--- |
| **Project Category** | Competitive Programming Platform / Automated Online Judge / EdTech SaaS |
| **Architectural Pattern** | Decoupled Frontend + Next.js Backend-for-Frontend (BFF) REST Layer + Serverless Reactive DB & Scheduled Worker Pipeline |
| **Frontend Stack** | Next.js 14.2 (App Router), React 18, TypeScript 5.5 (Strict), Tailwind CSS 3.4, `@monaco-editor/react` |
| **Backend & Persistence** | Convex Serverless Database, Queries, Transactional Mutations, Scheduled Internal Actions, HTTP Router |
| **Authentication & RBAC** | Clerk (`@clerk/nextjs`) + Svix Webhook Sync + Self-Healing Profile Sync + Dual-Role RBAC (`organiser`, `participant`) |
| **Code Execution Engine** | JDoodle Execution REST API (`real` mode) with built-in deterministic Mock Judge (`fake` mode) for offline/CI testing |
| **Supported Runtimes** | Python 3 (`python3`), C++17 (`cpp17`), Java 21 (`java`), JavaScript / Node.js (`nodejs`) |
| **Scoring & Ranking** | Weighted **Points** mode & **ICPC** mode with configurable wrong-attempt time penalties and tie-breaking |

---

## Table of Contents

1. [Problem Statement & Solution Overview](#1-problem-statement--solution-overview)
2. [System Architecture & Data Flow](#2-system-architecture--data-flow)
3. [Key Features](#3-key-features)
4. [Tech Stack](#4-tech-stack)
5. [Repository Structure](#5-repository-structure)
6. [Database Schema & Domain Model](#6-database-schema--domain-model)
7. [API Reference](#7-api-reference)
8. [Code Judging, Verdicts & Standings Logic](#8-code-judging-verdicts--standings-logic)
9. [Environment Configuration](#9-environment-configuration)
10. [Local Setup & Deployment Guide](#10-local-setup--deployment-guide)
11. [Engineering Highlights & Security Controls](#11-engineering-highlights--security-controls)
12. [Known Limitations & Future Roadmap](#12-known-limitations--future-roadmap)

---

## 1. Problem Statement & Solution Overview

Running coding assessments or community programming contests typically requires stitching together separate tools for registration gating, problem hosting, sandboxed multi-language code execution, and penalty-aware leaderboard calculation. Synchronous code execution in web handlers also causes request timeouts under concurrent contest traffic.

**Contest Compiler** addresses these challenges through three core architectural choices:
1. **Strict API Boundary (BFF Pattern):** The browser client communicates exclusively via standard `fetch` calls (`lib/apiClient.ts`) to Next.js `/api/*` Route Handlers. Identity verification (`auth()` via Clerk) and Convex mutations happen strictly server-side, preventing client-side tampering with `organiserId` or `participantId`.
2. **Non-Blocking Asynchronous Judging Queue:** Code runs and official contest submissions return `HTTP 202 Accepted` immediately after persisting a `queued` record and scheduling an asynchronous Convex internal action (`ctx.scheduler.runAfter(0, ...)`).
3. **Materialized Contest Standings:** Instead of recomputing full leaderboards across every historical submission on each read, judged submissions incrementally update per-participant problem state (`participantProblemStates`) and materialized leaderboard rows (`standings`), with an idempotent rebuild fallback (`seed.bootstrap`).

---

## 2. System Architecture & Data Flow

### High-Level Component Architecture

```mermaid
flowchart LR
    subgraph Client["Browser Client (React 18 / Next.js)"]
        UI["Dashboards & Resizable Split-Pane UI"]
        IDE["Monaco Code Editor (vs-dark)"]
        AuthCtx["AuthContext (Dual-Role State)"]
        APIClient["lib/apiClient.ts (Plain Fetch)"]
    end

    subgraph BFF["Next.js 14 Server (App Router BFF)"]
        MW["middleware.ts (clerkMiddleware)"]
        Routes["app/api/* Route Handlers"]
        ConvexBridge["app/api/_lib/convex.ts (convex/nextjs)"]
    end

    subgraph Identity["Authentication"]
        Clerk["Clerk Auth Service"]
    end

    subgraph Backend["Convex Serverless Backend (backend-api/convex)"]
        Webhook["HTTP Action: /api/clerk/webhook (Svix)"]
        QM["Queries & Transactional Mutations"]
        DB[("Convex 9-Table Relational Schema")]
        Scheduler["Scheduled Internal Actions (judge0.ts)"]
        Derived["Materialized Standings Engine (state.ts)"]
    end

    subgraph Judge["Execution Provider"]
        JDoodle["JDoodle REST API (/v1/execute)"]
        FakeJudge["Deterministic Mock Evaluator (JDOODLE_MODE=fake)"]
    end

    UI --> IDE
    UI --> AuthCtx
    UI --> APIClient
    APIClient -->|HTTP JSON| MW --> Routes
    Routes -->|Verify Session| Clerk
    Clerk -->|User Lifecycle Webhooks| Webhook
    Webhook --> QM
    Routes --> ConvexBridge -->|fetchQuery / fetchMutation| QM
    QM <--> DB
    QM -->|ctx.scheduler.runAfter(0)| Scheduler
    Scheduler -->|Real Mode| JDoodle
    Scheduler -->|Fake Mode| FakeJudge
    Scheduler -->|completeBatchJudging| Derived
    Derived --> DB
```

### Asynchronous Submission Judging Pipeline

```mermaid
sequenceDiagram
    actor P as Participant
    participant FE as Problem IDE Page
    participant API as Next.js POST /api/submissions
    participant CVX as Convex (submissions.queue)
    participant ACT as Internal Action (judge0.dispatchSubmissionBatch)
    participant JDG as JDoodle API / Mock Judge
    participant ST as Derived State (state.ts)

    P->>FE: Click "Submit"
    FE->>API: POST { contestId, problemId, languageId, sourceCode }
    API->>API: Verify Clerk session (userId)
    API->>CVX: fetchMutation(api.submissions.queue, { ..., participantId: userId })
    CVX->>CVX: Validate contest window, approval status, attempt cap & runtime
    CVX->>CVX: Insert submission (queued) + hidden judgeTasks
    CVX->>ACT: ctx.scheduler.runAfter(0, dispatchSubmissionBatch)
    CVX-->>API: Return queued Submission record
    API-->>FE: 202 Accepted (pipelineStatus: "queued")

    par Background Evaluation
        ACT->>CVX: markBatchDispatched (pipelineStatus: "processing")
        loop For each hidden test case
            ACT->>JDG: Execute sourceCode with test stdin & CPU limit
            JDG-->>ACT: stdout, stderr, compileOutput, cpuTime, memory
            ACT->>ACT: Classify verdict (AC / WA / TLE / MLE / CE / RE)
        end
        ACT->>CVX: completeBatchJudging(submissionId, taskResults)
        CVX->>CVX: Aggregate priority verdict & weighted/ICPC score
        CVX->>ST: applyJudgedSubmissionToDerivedState()
        ST->>CVX: Patch participantProblemStates & recompute standings
    and Client Polling
        FE->>API: GET /api/submissions?id=... (every 1.2s while queued/processing)
        API-->>FE: Updated pipelineStatus & final verdict/metrics
    end
```

---

## 3. Key Features

### Dual-Role User Experience (`Organiser` & `Participant`)
- **Seamless Role Switching:** Authenticated users can toggle between **Participant** and **Organiser** workspaces directly from the navigation bar, with preferences persisted per user.
- **Resilient Clerk Profile Synchronization:** User accounts sync via verified Clerk Svix webhooks (`user.created`, `user.updated`, `user.deleted`) and automatically self-heal on login via `POST /api/me/sync` if webhook delivery is delayed or unconfigured locally.
- **Custom Handle Management:** Unique, normalized `@username` handles (3–24 lowercase alphanumeric/underscore characters) with automatic collision resolution and profile editing (`fullName`, `organisation`, `dob`).

### Contest Creation & Lifecycle Management
- **Multi-Problem Authoring Wizard:** Tabbed contest builder (`/createcontest`) supporting future start-time enforcement, custom duration (minimum 10 minutes), registration mode selection, wrong-attempt penalty configuration, per-problem point values, CPU/memory limits, public sample cases, and hidden judge test cases.
- **Automated Contest Phases:** Contests transition dynamically across `upcoming`, `running`, and `ended` phases based on ISO timestamps, accompanied by a live countdown `ContestTimer` in both contest headers and the problem-solving navbar.
- **Registration Modes & Lobby Moderation:**
  - **Open Mode (`open`):** Automatically approves joining participants and initializes their problem/standing state rows.
  - **Approval Mode (`approval`):** Places join requests into an organiser-moderated **Lobby** (`pending` -> `approved` / `rejected`), allowing rejected users to re-apply while the contest remains active.

### Interactive Browser IDE & Execution Workspace
- **Resizable Split-Pane Layout:** Draggable vertical divider (statement/submissions vs. code editor) and horizontal divider (Monaco editor vs. I/O & results console).
- **Multi-Language Support with Per-Language Buffers:** Pre-configured competitive programming boilerplates for **Python 3**, **C++17**, **Java 21**, and **JavaScript (Node.js)**. Switching languages preserves unsaved code buffers per language within the session.
- **Dual Execution Modes:**
  - **Run (`POST /api/run-code`):** Evaluates code against public sample test cases (comparing actual vs. expected output) or user-supplied custom `stdin` without affecting contest penalties or attempt limits.
  - **Submit (`POST /api/submissions`):** Evaluates code against hidden test cases during active contest windows, enforcing participant authorization and per-problem submission caps.

### Live Organiser Monitoring & Analytics
- **Live Standings Tab:** Auto-refreshing leaderboard with rank, handle, solved count, score, and penalty minutes.
- **Lobby Tab:** Real-time pending badge counter with one-click participant approval/rejection.
- **Submission Events Feed:** Chronological live stream of contest submissions with unseen-event badges and an interactive **Submitted Code Viewer Modal** with clipboard copy support.
- **Problem Analytics:** Per-problem breakdown of unique participants who attempted (`triedBy`), solved (`solvedBy`), and overall acceptance rate percentage.
- **History Dashboards:** Dedicated views for organiser-created contests (`/history-contests`) and participant contest history with final rank, score, and penalty summaries (`/history-participation`).

---

## 4. Tech Stack

| Layer | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Framework** | Next.js (App Router) | `14.2.23` | SSR/CSR routing, BFF `/api/*` REST proxy endpoints, edge middleware |
| **UI Library** | React & Tailwind CSS | `18.3.1` / `3.4.7` | Responsive dark-themed UI components and resizable IDE workspace |
| **Code Editor** | `@monaco-editor/react` | `^4.7.0` | Client-side syntax highlighting, code editing (`vs-dark`), dynamic SSR-safe import |
| **Language** | TypeScript | `5.5.3` | End-to-end static typing across frontend, API payloads, and Convex schema |
| **Authentication** | Clerk (`@clerk/nextjs`) | `^5.7.6` | Session management, modal/page sign-in & sign-up, server route protection |
| **Webhook Security** | Svix (`svix`) | `^1.49.0` | Cryptographic signature verification for Clerk webhook events |
| **Backend & DB** | Convex (`convex`) | `^1.16.0` | Document-relational database, indexed queries, ACID mutations, background scheduler |
| **Code Judge** | JDoodle REST API | `v1` | Remote sandboxed compilation and execution across Python, C++, Java, and Node.js |

---

## 5. Repository Structure

```text
ContestCompilerMajor/
├── app/                                      # Next.js 14 App Router (Frontend & BFF API)
│   ├── api/                                  # Server-side BFF REST Route Handlers
│   │   ├── _lib/convex.ts                    # Server-only Convex fetchQuery / fetchMutation bridge
│   │   ├── bootstrap/route.ts                # POST: Legacy schema backfill & derived state rebuild
│   │   ├── contest/route.ts                  # GET: Full contest detail, problems, standings & stats
│   │   ├── contests/route.ts                 # GET: List contests | POST: Create contest (Auth)
│   │   ├── join-request/route.ts             # POST: Request contest entry (Auth)
│   │   ├── join-request/review/route.ts      # POST: Organiser approve/reject join request (Auth)
│   │   ├── me/route.ts                       # GET: Fetch current authenticated user profile
│   │   ├── me/sync/route.ts                  # POST: Self-healing Clerk -> Convex user sync
│   │   ├── profile/route.ts                  # GET / POST: Read & update user profile details
│   │   ├── run-code/route.ts                 # POST: Queue sample/custom code run | GET: Poll run
│   │   ├── submissions/route.ts              # POST: Queue official submission | GET: Poll verdict
│   │   └── users/route.ts                    # GET: Query user directory or single user by ID
│   ├── contest/[id]/page.tsx                 # Contest lobby, standings, organiser dashboard
│   ├── contest/[id]/[problemId]/page.tsx     # Resizable split-pane problem viewer & Monaco IDE
│   ├── createcontest/page.tsx                # Organiser contest & multi-problem authoring wizard
│   ├── history-contests/page.tsx             # Organiser's created contests archive
│   ├── history-participation/page.tsx        # Participant's contest history & rank/score summary
│   ├── profile/page.tsx                      # Handle (@username) & user metadata settings
│   ├── sign-in/[[...sign-in]]/page.tsx       # Clerk sign-in route
│   ├── sign-up/[[...sign-up]]/page.tsx       # Clerk sign-up route
│   ├── layout.tsx                            # Root HTML shell, PWA manifest metadata & Navbar
│   ├── page.tsx                              # Home dashboard (quick join by ID, live/upcoming lists)
│   └── providers.tsx                         # ClerkProvider & AuthProvider tree
├── backend-api/                              # Standalone Convex Backend Package
│   ├── convex/
│   │   ├── schema.ts                         # Complete 9-table Convex schema & index definitions
│   │   ├── contests.ts                       # Contest CRUD, detail aggregation & join-request mutations
│   │   ├── submissions.ts                    # Submission queueing, validation & batch judging completion
│   │   ├── runs.ts                           # Ephemeral sample/custom code execution lifecycle
│   │   ├── judge0.ts                         # Node action dispatcher for JDoodle API & Fake Evaluator
│   │   ├── state.ts                          # Incremental & full-rebuild derived standings engine
│   │   ├── users.ts                          # User normalization, unique handle generator & Clerk sync
│   │   ├── http.ts                           # Convex HTTP router (/api/clerk/webhook via Svix)
│   │   ├── seed.ts                           # Schema migration backfill & derived state bootstrap
│   │   └── utils.ts                          # Runtimes, normalizers, tie-breaker sorting & stats helpers
│   └── package.json                          # Backend scripts (convex dev / convex deploy)
├── components/                               # Reusable UI Components
│   ├── ContestTimer.tsx                      # Live phase-aware countdown timer (full & mini modes)
│   ├── MonacoCodeEditor.tsx                  # Client-only Monaco wrapper with vs-dark config
│   ├── Navbar.tsx                            # Responsive top navigation, role switcher & Clerk controls
│   ├── PageScaffold.tsx                      # Consistent page header & layout container
│   ├── InfoCard.tsx                          # Dashboard section card
│   ├── LoadingState.tsx                      # Skeleton/spinner state feedback
│   └── Icons.tsx                             # Custom SVG icon set
├── context/
│   └── AuthContext.tsx                       # Dual-role state, Clerk-to-Convex sync & retry logic
├── lib/
│   ├── apiClient.ts                          # Typed browser REST client (pure fetch, no-store cache)
│   ├── contestUtils.ts                       # Phase badge styling & CTA label helpers
│   └── userDisplay.ts                        # Consistent @username and secondary name formatting
├── types/
│   └── index.ts                              # Shared domain TypeScript interfaces
├── middleware.ts                             # Clerk Next.js request middleware
└── .env.example                              # Environment variable template
```

---

## 6. Database Schema & Domain Model

Defined in [`backend-api/convex/schema.ts`](backend-api/convex/schema.ts), the persistence layer consists of **9 indexed tables**:

| Table | Primary Purpose | Key Fields | Indexes |
| :--- | :--- | :--- | :--- |
| `users` | User identity, RBAC roles, rating, and profile metadata | `id` (Clerk ID), `username`, `email`, `role`, `roles`, `rating`, `fullName`, `organisation` | `by_public_id`, `by_username`, `by_role` |
| `problems` | Problem statements, constraints, samples, hidden tests & limits | `id`, `code`, `title`, `statement`, `points`, `samples`, `hiddenTests`, `execution`, `checkerMode` | `by_public_id` |
| `contests` | Contest schedule, ruleset, registration mode & roster | `id`, `name`, `slug`, `organiserId`, `schedule`, `registrationMode`, `ruleSet`, `problemIds`, `participants` | `by_public_id`, `by_organiser` |
| `joinRequests` | Participant entry requests for approval-gated contests | `id`, `contestId`, `participantId`, `status` (`pending` \| `approved` \| `rejected`), `requestedAt` | `by_public_id`, `by_contest` |
| `submissions` | Official contest code submissions & aggregated verdicts | `id`, `contestId`, `problemId`, `participantId`, `languageId`, `sourceCode`, `pipelineStatus`, `verdict`, `score`, `testcaseResults` | `by_public_id`, `by_contest`, `by_contest_participant`, `by_contest_participant_problem` |
| `judgeTasks` | Individual per-testcase execution tasks for a submission | `id`, `ownerType`, `ownerId`, `order`, `testCaseId`, `stdin`, `expectedOutput`, `verdict`, `timeMs`, `memoryKb` | `by_public_id`, `by_owner` |
| `runExecutions` | Scratchpad runs against sample or custom `stdin` | `id`, `contestId`, `problemId`, `languageId`, `sourceCode`, `inputMode`, `stdin`, `pipelineStatus`, `stdout`, `stderr` | `by_public_id`, `by_problem` |
| `participantProblemStates` | Materialized per-user, per-problem attempt & solve tracking | `id`, `contestId`, `participantId`, `problemId`, `attempts`, `wrongAttemptsBeforeAccepted`, `solved`, `bestScore`, `acceptedAt` | `by_contest`, `by_contest_participant`, `by_contest_participant_problem` |
| `standings` | Materialized per-user contest score, solved count & penalty | `id`, `contestId`, `participantId`, `solved`, `score`, `penalty`, `lastAcceptedAt`, `updatedAt` | `by_contest`, `by_contest_participant` |

---

## 7. API Reference

### Next.js BFF REST Endpoints (`app/api/*`)

| Method | Endpoint | Auth Required | Convex Function | Description |
| :--- | :--- | :---: | :--- | :--- |
| `GET` | `/api/me` | Yes (Clerk) | `users.list` | Returns the current authenticated user's Convex profile. |
| `POST` | `/api/me/sync` | Yes (Clerk) | `users.syncFromClerk` | Upserts the active Clerk user into Convex (self-healing login sync). |
| `GET` | `/api/profile` | Yes (Clerk) | `users.list` | Fetches the authenticated user's editable profile fields. |
| `POST` | `/api/profile` | Yes (Clerk) | `users.updateProfile` | Updates `username` (enforcing uniqueness), `fullName`, `organisation`, `dob`. |
| `GET` | `/api/users?id=...` | No | `users.list` | Lists all normalized users or fetches a specific user by public ID. |
| `GET` | `/api/contests` | No | `contests.list` | Lists all contests ordered by start time descending. |
| `POST` | `/api/contests` | Yes (Clerk) | `contests.create` | Creates a new contest and inserts all authored problem documents (`201`). |
| `GET` | `/api/contest?id=...` | No | `contests.detail` | Returns contest metadata, phase, problems, standings, join requests, events & stats. |
| `POST` | `/api/join-request` | Yes (Clerk) | `contests.requestJoin` | Submits a join request (auto-approves if `registrationMode === "open"`). |
| `POST` | `/api/join-request/review` | Yes (Organiser) | `contests.reviewJoinRequest` | Approves or rejects a pending join request (verifies `organiserId`). |
| `POST` | `/api/run-code` | No | `runs.queue` | Queues an asynchronous sample or custom-input run (`202 Accepted`). |
| `GET` | `/api/run-code?id=...` | No | `runs.getById` | Polls execution status, `stdout`, `stderr`, runtime (ms), and memory (KB) for a run. |
| `POST` | `/api/submissions` | Yes (Participant) | `submissions.queue` | Validates contest rules and queues an official hidden-test submission (`202 Accepted`). |
| `GET` | `/api/submissions?id=...` | No | `submissions.getById` | Polls submission judging progress, per-testcase summary, score, and verdict. |
| `POST` | `/api/bootstrap` | No | `seed.bootstrap` | Normalizes legacy records and rebuilds all derived standings from raw submissions. |

### Convex HTTP Actions (`backend-api/convex/http.ts`)

| Method | Endpoint | Verification | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/clerk/webhook` | Svix HMAC (`svix-id`, `svix-timestamp`, `svix-signature`) | Processes Clerk `user.created`, `user.updated`, and `user.deleted` lifecycle events. |

---

## 8. Code Judging, Verdicts & Standings Logic

### Supported Language Runtimes

| Language ID | Display Label | Monaco Language | JDoodle Language | JDoodle `versionIndex` |
| :---: | :--- | :--- | :--- | :---: |
| `71` | Python 3 | `python` | `python3` | `5` |
| `54` | C++17 | `cpp` | `cpp17` | `2` |
| `62` | Java 21 | `java` | `java` | `5` |
| `63` | JavaScript | `javascript` | `nodejs` | `6` |

### Execution Classification & Multi-Test Verdict Aggregation
Each test case output is normalized (CRLF -> LF, trimmed) and classified in [`backend-api/convex/judge0.ts`](backend-api/convex/judge0.ts). When a submission runs against multiple hidden test cases, [`backend-api/convex/submissions.ts`](backend-api/convex/submissions.ts) aggregates results as follows:
- **`Accepted`:** Every test case passes exact output comparison within CPU and memory constraints.
- **Failure Priority Order:** If one or more test cases fail, the overall submission verdict is selected by highest severity:
  1. `Compilation Error`
  2. `Memory Limit Exceeded`
  3. `Runtime Error`
  4. `Time Limit Exceeded`
  5. `Wrong Answer`
- **Scoring Modes:**
  - **`points` (Default):** Partial credit proportional to passed test weights: $\text{round}\left(\text{ProblemPoints} \times \frac{\text{PassedWeight}}{\text{TotalWeight}}\right)$.
  - **`icpc`:** All-or-nothing points awarded strictly when all test cases pass.

### Leaderboard Ranking & Tie-Breaking
Standings in [`backend-api/convex/utils.ts`](backend-api/convex/utils.ts) and [`backend-api/convex/state.ts`](backend-api/convex/state.ts) rank participants deterministically using four criteria:
1. **Total Score** (Descending — sum of `bestScore` across contest problems)
2. **Problems Solved** (Descending — count of problems with an `Accepted` verdict)
3. **Total Penalty** (Ascending — $\sum (\text{WrongAttemptsBeforeFirstAC} \times \text{wrongAttemptPenaltyMinutes})$)
4. **Last Accepted Timestamp** (Ascending — earliest completion time wins ties; identical tuples share the same rank)

---

## 9. Environment Configuration

### Frontend Environment Variables (`.env.local` in Project Root)

| Variable | Required | Description |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_CONVEX_URL` | **Yes** | Convex Cloud deployment URL (e.g., `https://<deployment>.convex.cloud`) used by `app/api/_lib/convex.ts`. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | **Yes** | Clerk publishable key for client & middleware authentication. |
| `CLERK_SECRET_KEY` | **Yes** | Clerk secret key used by Next.js server routes (`auth()`, `currentUser()`). |
| `CONVEX_CLOUD_URL` | Optional | Reference alias for your Convex Cloud URL (`.env.example`). |
| `CONVEX_HTTP_URL` | Optional | Convex HTTP Actions base URL (`https://<deployment>.convex.site`) for webhooks. |
| `NEXT_PUBLIC_CONVEX_HTTP_URL` | Optional | Public reference to Convex HTTP Actions site URL. |

### Backend Environment Variables (Convex Deployment Settings)

Configure these inside the **Convex Dashboard -> Settings -> Environment Variables** (or via `npx convex env set`):

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `JDOODLE_MODE` | Yes* | `real` | Set to `real` for live JDoodle execution, or `fake` for offline/mock evaluation without API keys. |
| `JDOODLE_CLIENT_ID` | If `real` | — | JDoodle API Client ID (required when `JDOODLE_MODE=real`). |
| `JDOODLE_CLIENT_SECRET` | If `real` | — | JDoodle API Client Secret (required when `JDOODLE_MODE=real`). |
| `JDOODLE_BASE_URL` | Optional | `https://api.jdoodle.com/v1` | Base endpoint for JDoodle execution requests. |
| `CLERK_WEBHOOK_SECRET` | Optional | — | Svix signing secret from Clerk Dashboard for `POST /api/clerk/webhook`. |

---

## 10. Local Setup & Deployment Guide

### Prerequisites
- **Node.js** `>= 18.17` and `npm`
- A free **Convex** account ([convex.dev](https://www.convex.dev/))
- A free **Clerk** application ([clerk.com](https://clerk.com/))
- *(Optional)* **JDoodle** Compiler API credentials ([jdoodle.com](https://www.jdoodle.com/compiler-api)) — not required if using `JDOODLE_MODE=fake`

### Step 1: Initialize & Run the Convex Backend

```bash
cd backend-api
npm install
npx convex dev
```

1. Follow the CLI prompt to link or create a Convex project. This generates `backend-api/convex/_generated/*` (which the root Next.js `tsconfig.json` imports via the `@convex-api` path alias) and outputs your `https://<deployment>.convex.cloud` URL.
2. Configure the execution provider mode on your Convex deployment:
   - **Option A — Offline / Evaluation Mode (No external judge keys needed):**
     ```bash
     npx convex env set JDOODLE_MODE fake
     ```
   - **Option B — Live Multi-Language Code Execution:**
     ```bash
     npx convex env set JDOODLE_MODE real
     npx convex env set JDOODLE_CLIENT_ID your_jdoodle_client_id
     npx convex env set JDOODLE_CLIENT_SECRET your_jdoodle_client_secret
     ```

> **Tip — Deterministic Testing in `fake` Mode:**
> When `JDOODLE_MODE=fake` is active, you can deterministically trigger any judge verdict by including specific tokens anywhere in your submitted code (e.g., inside a comment):
> - `// accepted` or `// correct` -> **Accepted**
> - `// compile_error` or `// syntax_error` -> **Compilation Error**
> - `// infinite_loop` or `// timeout` -> **Time Limit Exceeded**
> - `// memory_limit` or `// out_of_memory` -> **Memory Limit Exceeded**
> - `// runtime_error` or `// segfault` -> **Runtime Error**

### Step 2: Configure & Run the Next.js Frontend

Open a second terminal in the project root:

```bash
npm install
```

Create `.env.local` in the root directory:

```env
NEXT_PUBLIC_CONVEX_URL=https://<your-deployment>.convex.cloud
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
```

Start the development server:

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

### Step 3: Production Build & Deployment

1. **Deploy Convex Backend:**
   ```bash
   cd backend-api
   npx convex deploy
   ```
2. **Configure Clerk Webhook (Optional for instant background sync):**
   Point a Clerk webhook endpoint to `https://<your-deployment>.convex.site/api/clerk/webhook` subscribing to `user.created`, `user.updated`, and `user.deleted`, then set `CLERK_WEBHOOK_SECRET` in Convex.
3. **Build & Start Next.js App (or deploy to Vercel):**
   ```bash
   npm run build
   npm run start
   ```

---

## 11. Engineering Highlights & Security Controls

- **Server-Enforced Identity & Authorization:** Mutating routes (`/api/contests`, `/api/join-request`, `/api/join-request/review`, `/api/submissions`, `/api/profile`) extract `userId` directly from Clerk's server-side `auth()` token rather than trusting client request bodies.
- **Contest Integrity Guards:** `submissions.queue` validates server-side that (a) the user is either the contest organiser or an approved participant, (b) `Date.now()` falls strictly within `[startTime, endTime]`, (c) the problem supports the requested `languageId`, and (d) the user has not exceeded `maxAttemptsPerProblem`.
- **Credential Isolation:** JDoodle client secrets and Clerk webhook signing secrets live exclusively in the Convex backend environment; zero judge credentials or Convex admin tokens are exposed to browser bundles.
- **Fault-Tolerant Auth Hydration:** `AuthContext.tsx` implements automatic profile discovery (`/api/me`), on-demand upsert (`/api/me/sync`), exponential/delayed retry recovery, and a graceful local Clerk fallback user object so transient network hiccups never block UI rendering.
- **Schema Backward-Compatibility & Self-Repair:** `utils.ts` normalizes legacy and modern document shapes seamlessly (`normalizeContest`, `normalizeProblem`), while `POST /api/bootstrap` can backfill documents and deterministically replay all judged submissions to rebuild `standings`.

---

## 12. Known Limitations & Future Roadmap

- **Polling vs. Push Subscriptions:** To maintain a strict plain-REST BFF boundary (`fetch` in `lib/apiClient.ts`), live contest views and active submission verdicts currently use short-interval HTTP polling (`0.9s–5s`). Migrating read-only subscriptions to Server-Sent Events (SSE) or WebSockets would reduce idle polling overhead at large contest scale.
- **Hidden Test Output Exposure:** Detailed per-testcase execution metadata is stored on `submissions`. Adding a strict server-side projection filter in `contests.detail` and `submissions.getById` to strip hidden test `stdout`/`stderr` payloads for non-organisers would further harden competitive anti-cheat guarantees.
- **Leaderboard Freeze Enforcement:** The schema and UI include `leaderboard.isFrozen` / `freezeLeaderboardLastMinutes` scaffolding; wiring automatic time-window freeze snapshots during the final minutes of ICPC-style contests is a natural next extension.
- **Multiple Hidden Test Authoring UI:** The Convex schema and batch judge engine already iterate over arbitrary arrays of weighted `samples` and `hiddenTests`; expanding `/createcontest` to dynamically add multiple sample and hidden test pairs per problem in the UI requires no backend schema changes.
