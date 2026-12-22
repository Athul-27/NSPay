# AI-Native Procurement & Travel Workflow — Build Plan

> Hackathon: plain-language request → approval, mapped to monthly project cost.
> Timeline: **1 day** · Quality target: **production-grade** · AI: **mocked first, LLM-swappable later**

---

## 0. Status (updated 2026-12-21)

| Phase | Status | Notes |
|---|---|---|
| 0 · Environment & scaffolding | ✅ Done | Postgres 18 running, Prisma migrated + seeded, both apps run |
| 1 · Auth & roles | ✅ Done | JWT + bcrypt + rate-limit; client login/register, route guards, role nav |
| 2 · Core procurement engine | ✅ Done | Lifecycle, budget policy, approval chains, notifications; unit tests green |
| 3 · AI intake (mock) | ✅ Done | Rule-based parser behind `IntakeService`; client prefill UI with confidence + matched chips |
| 4 · Travel & reimbursement | ✅ Done | Multi-currency travel, receipt upload (multer), duplicate warnings, **reimbursement approve/reject endpoints + UI** |
| 5 · Notifications, filters, exports | ✅ Done | API + bell + filters + XLSX/PDF + monthly project-cost rollup (`GET /api/dashboard/rollup` + Dashboard card) |
| 6 · Admin & polish | ✅ Done | Templates / budget policies / user roles admin tabs; badges, empty states, responsive |
| 7 · Verification & demo prep | ✅ Done | README.md done; 152 Vitest tests green; live 25/25 INR smoke; demo rehearsal done |
| 8 · P0 security hardening | ✅ Done | Authenticated receipt downloads, passport masking, fail-closed routing, mark-paid, 409 guards |
| 9 · Round-2 remediation (P1–P3) | ✅ Done | FX snapshots, semantic dedupe, overlap warnings, awaiting-payment tile, reroute/guards |
| 10 · Base-currency switch USD → INR | ✅ Done | `amountInr` / `fxRateToInr`, `RATES_TO_INR` (9 currencies), seeds rescaled, backfill verified zero NULLs |
| 11 · Branding & chat card | ✅ Done | NSPay logo banner (data-URI), red-N favicon, mobile-sized floating assistant card |

Server smoke-tested end-to-end: create → 2-step approval chain → APPROVED, notifications, intake, travel → reimbursement → approver decision, rollup, Decimal→number serialization.

### Remaining work (phased roadmap, 20 items)
- **Phase 1 (quick wins, frontend only):** ✅ DONE — visual timeline, voice input, search & sort, saved views, mobile polish, dark mode toggle.
- **Phase 2 (audit & trust):** ✅ DONE — audit trail, override reasons, comment threads, SLA deadlines + reminders, bulk approve, refresh tokens.
- **Phase 3 (data & integrations):** ✅ DONE — live FX sync (open.er-api.com, manual-sticky rows), policy version history + diff view, two-person quorum approval.
- **Phase 4 (hard / AI & forms):** ✅ DONE — receipt OCR (tesseract.js, parse + apply), anomaly detection (outlier/velocity/high-value/duplicate-pattern warnings), dynamic form fields on templates + requests.
- **Phase 5 (verification):** ✅ DONE — Playwright E2E suite (20 tests: auth, requests, approvals, ux, reimbursements), two consecutive green runs.
- **Phase 6 (AI assistant):** ✅ DONE — hybrid LLM chat assistant: server-side proxy to hosted Qwen (OpenAI-compatible, key in gitignored server/.env only), /api/chat with per-user rate limit + context-aware system prompt, ChatAssistant free-form mode with structured intake handoff and graceful fallback. 353 server tests pass. Pending: user pastes LLM_API_KEY into server/.env for the live happy-path smoke.

---

## 1. Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 19 + Vite 8 + TypeScript | Fast dev server, typed |
| Styling | Tailwind CSS v4 (custom ui kit, no shadcn) | Fast, polished UI |
| Backend | Node.js + Express + TypeScript | Clean REST API, layered services |
| ORM | Prisma | Typed schema, migrations, seed |
| Database | PostgreSQL 18 (local) | `postgresql://hackathon_app:admin@localhost:5432/hackathon` ✅ verified |
| Auth | JWT + bcrypt | Role-based (REQUESTER / APPROVER / ADMIN) |
| Validation | Zod | Shared validation patterns |
| Export | exceljs (Excel) + pdfkit (PDF) | Mature libs |
| Uploads | multer | Receipt images/files |
| Tests | Vitest + supertest | Critical-path unit tests |

**Scope guard:** everything stays on `localhost` — no remote servers or external DBs are touched.

## 2. Project Structure

```
Hackathon/
├── PLAN.md
├── server/
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── seed.ts
│   ├── src/
│   │   ├── index.ts              # app entry
│   │   ├── routes/               # auth, requests, travel, intake, receipts, exports, notifications, admin
│   │   ├── services/             # policy, budget, approval, duplicate, intake, export, currency
│   │   ├── middleware/           # auth (JWT), validate (zod), errorHandler
│   │   ├── lib/                  # prisma client, jwt, exchange rates
│   │   └── utils/
│   └── tests/                    # policy, approval-chain, duplicate-detection
└── client/
    └── src/
        ├── pages/                # Login, Dashboard, NewRequest, MyRequests, Approvals,
        │                         # Travel, Reimbursement, Admin
        ├── components/
        ├── lib/api.ts            # typed fetch client
        └── context/              # auth context
```

## 3. Data Model (Prisma)

- **User** — id, name, email (unique), passwordHash, role (`REQUESTER | APPROVER | ADMIN`), department
- **PurchaseRequest** — id, type (`MATERIAL | SERVICE | TRAVEL | MISC`), title, description, amount (Decimal), currency, projectId, department, status (`DRAFT | PENDING | APPROVED | REJECTED | PAID`), createdById, timestamps
- **ApprovalTemplate** — id, name, requestType, isActive (configurable approval chains per type)
- **ApprovalStep** — id, requestId, templateId, approverId, stepOrder, status (`PENDING | APPROVED | REJECTED | SKIPPED`), decidedAt, comment
- **TravelRequest** — id, requestId (FK), origin, destination, domestic (bool), departDate, returnDate, travelers, estimatedCost, currency
- **Reimbursement** — id, travelRequestId, requesterId, amount, currency, status, submittedAt
- **Receipt** — id, reimbursementId, filePath, vendor, amount, currency, date, ocrNote (nullable)
- **Notification** — id, userId, type, title, message, read (bool), createdAt
- **BudgetPolicy** — id, department, category, monthlyLimitInr, isActive

**Multi-currency:** every monetary record stores `amount + currency`. A fixed exchange-rates table (INR base, `RATES_TO_INR`) normalizes amounts for budget checks and monthly project cost rollups.

## 4. API Surface

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/auth/register` · `/api/auth/login` | JWT, bcrypt, rate-limited |
| GET/POST | `/api/requests` | list (filters: type, status, dept, currency) + create |
| GET | `/api/requests/:id` | detail + approval chain |
| POST | `/api/requests/:id/approve` · `/reject` | approver-only, advances chain |
| POST | `/api/intake` | **mock AI**: NL description → prefilled form JSON |
| GET | `/api/approvals/pending` | approver queue |
| POST | `/api/travel` · `/api/travel/:id` | travel requests (domestic/intl) |
| POST | `/api/reimbursements` | multipart w/ receipt upload |
| GET | `/api/reimbursements/duplicates` | duplicate-detection report |
| GET | `/api/notifications` · `/api/notifications/:id/read` | in-app feed |
| GET | `/api/export/requests.xlsx` · `/api/export/requests.pdf` | filtered export |
| GET | `/api/admin/policies` · `/api/admin/templates` | budget policies + approval templates |

## 5. Feature Breakdown

### 5.1 Purchase Requests
- Forms for Material / Service / Travel / Misc (single form, type switch)
- Monthly project cost: requests grouped by `projectId` → normalized USD monthly rollup shown on Dashboard

### 5.2 AI Intake (mock first)
- `IntakeService` interface → `MockIntakeService` (rule-based keyword/regex extraction:
  "need 10 laptops for engineering, ~₹5L, by Jan 15" → `{type, qty, department, amount, currency, deadline}`)
- Later swap: `LlmIntakeService` (OpenAI/Azure) implementing the same interface — no caller changes

### 5.3 Policy & Budget Checks
- On submit: department monthly limit check (BudgetPolicy) + category rules → block/warn
- Configurable sequential approval chains via ApprovalTemplate (multi-approver supported)

### 5.4 Travel & Reimbursement
- Domestic vs international flags drive required fields & rules
- Multi-currency: currency selector + fixed rates; reimbursement converts to base USD
- Receipt upload (multer, local `/uploads` dir)

### 5.5 Duplicate Detection
- Flag when: same vendor + same amount + date within ±2 days → warn on submit, report in UI

### 5.6 Notifications, Filters, Export
- In-app notification feed (created on: submitted, approved step, rejected, budget warning)
- List filters: type, status, department, currency, date range
- Excel + PDF export of filtered request list

### 5.7 Auth & Roles
- JWT auth, bcrypt hashing, role middleware
- Frontend: route guards + role-based nav (Requester sees own + new; Approver sees queue; Admin sees policies/templates)

---

## 6. Phases

Each phase has: **Goal → Tasks → Deliverable → Exit criteria (verification)**.
Phases run strictly in order; each phase ends with a working, verifiable state.

### Phase 0 — Environment & Scaffolding *(~45 min)*
**Goal:** Both apps run; DB connected; schema in place.

Tasks:
1. `GRANT ALL ON SCHEMA public TO hackathon_app;` (one-time, local DB only)
2. Scaffold `server/` (Express + TS + tsx dev runner) and `client/` (Vite React-TS)
3. Install Tailwind + shadcn/ui in client; install Prisma, zod, bcrypt, jsonwebtoken, multer, exceljs, pdfkit, vitest in server
4. Write `prisma/schema.prisma` (full model from §3) → `prisma migrate dev`
5. `.env` files (server: DATABASE_URL, JWT_SECRET, PORT; client: VITE_API_URL) — gitignored
6. Seed script: 3 demo users (requester, approver, admin) + exchange rates + 1 approval template + budget policies

**Deliverable:** `npm run dev` works in both apps; `/health` returns 200; DB has seeded tables.
**Exit criteria:** psql query shows seeded users; client renders hello page; server starts without errors.

---

### Phase 1 — Authentication & Roles *(~1 h)*
**Goal:** Secure login; role-based access enforced on both ends.

Tasks:
1. `POST /api/auth/register`, `POST /api/auth/login` (bcrypt hash, JWT with role + id, expiry)
2. Auth middleware (`requireAuth`, `requireRole(...)`), centralized error handler, auth rate-limit
3. Zod schemas for auth payloads
4. Client: login/register page, auth context (token in memory + localStorage), route guards, role-based nav

**Deliverable:** Users can register/login; protected routes reject unauthenticated/wrong-role requests.
**Exit criteria:** Wrong-role API call → 403; expired/missing token → 401; login redirects to role-appropriate dashboard.

---

### Phase 2 — Core Procurement Engine *(~2 h)*  ← the heart of the app
**Goal:** Full request lifecycle: create → policy check → approval chain → decision.

Tasks:
1. `PurchaseRequest` CRUD routes with filters (type, status, department, currency, date range)
2. Currency service: fixed rates table → `toUsd(amount, currency)`
3. Policy & budget service: department monthly limit check (sum of normalized USD per project/month) → BLOCK on over-limit, WARN otherwise
4. Approval engine: on submit, instantiate ApprovalSteps from template; approve/reject advances chain; final approval sets request APPROVED; any rejection sets REJECTED
5. Duplicate detection service (vendor + amount + date ±2 days) wired into create/reimburse paths
6. Notification service: create notification on submit / step-approved / rejected / budget-warning

**Deliverable:** Complete API-driven lifecycle works.
**Exit criteria:** Seed a request → auto-routes to approver 1 → approve → approver 2 → approve → status APPROVED; over-budget request blocked; notifications created. **Vitest unit tests pass for policy check, approval chain, duplicate detection.**

---

### Phase 3 — AI Intake (Mock) *(~45 min)*
**Goal:** Plain-language description → prefilled form, behind a swappable interface.

Tasks:
1. `IntakeService` interface: `parse(description): Promise<IntakeResult>`
2. `MockIntakeService`: regex/keyword extraction (type, qty, department, amount, currency incl. ₹/$/€ symbols and "5L/50k" shorthand, deadline)
3. `POST /api/intake` (auth required)
4. Client: "Describe your need..." textarea on New Request → auto-fills form fields (user can edit before submit)

**Deliverable:** One-click AI prefill demo works.
**Exit criteria:** "Need 10 laptops for engineering, ~₹5L, by Jan 15" prefills the form correctly; swapping to a real LLM later requires only a new class implementing the same interface.

---

### Phase 4 — Travel & Reimbursement *(~1 h)*
**Goal:** Domestic + international travel, multi-currency, receipts, duplicates.

Tasks:
1. `TravelRequest` routes: domestic/international fields, validation rules per type
2. Reimbursement: multipart upload (multer → local `/uploads`), currency + amount, links to travel request
3. Receipt duplicate check on submit (reuse Phase 2 service) → warning response
4. Client: travel request form, reimbursement page with receipt upload + duplicate warning UI

**Deliverable:** Travel → reimbursement → receipt flow complete.
**Exit criteria:** Submit a duplicate receipt → warning shown with the original receipt referenced; multi-currency amounts normalize correctly in responses.

---

### Phase 5 — Notifications, Filters & Exports *(~1 h)*
**Goal:** Visibility + judge-friendly outputs.

Tasks:
1. Notifications feed API + client bell/dropdown with unread badge, mark-as-read
2. Filters UI on My Requests / Approvals lists (type, status, dept, currency, date range)
3. `GET /api/export/requests.xlsx` (exceljs) and `.pdf` (pdfkit) — respects active filters
4. Dashboard: monthly project cost rollup (normalized USD by projectId), status cards

**Deliverable:** Exported files download and open correctly.
**Exit criteria:** Filtered list exports match the filter; dashboard totals reconcile with request amounts after currency conversion.

---

### Phase 6 — Admin & Polish *(~45 min)*
**Goal:** Configurable approvals visible; UI demo-ready.

Tasks:
1. Admin page: manage ApprovalTemplates (ordered approver lists per request type) + BudgetPolicies
2. UI polish: status badges, empty states, loading skeletons, error toasts, consistent spacing/typography
3. Responsive pass on key pages

**Deliverable:** Admin can change an approval chain and it affects new requests.
**Exit criteria:** Edit a template as admin → new request follows the new chain.

---

### Phase 7 — Final Verification & Demo Prep *(~30 min)*
**Goal:** Everything green; demo rehearsed.

Tasks:
1. Run full test suite (`vitest run`) — all pass
2. End-to-end smoke: fresh seed → run the §8 demo script start to finish
3. Fix any breakages; confirm `.env` not committed; README with run instructions

**Deliverable:** Rehearsed demo + passing tests + README.
**Exit criteria:** Demo script completes without manual DB intervention.

---

## 7. Time Summary

| Phase | Focus | Est. |
|---|---|---|
| 0 | Environment & scaffolding | 45m |
| 1 | Auth & roles | 1h |
| 2 | Core procurement engine (+tests) | 2h |
| 3 | AI intake mock | 45m |
| 4 | Travel & reimbursement | 1h |
| 5 | Notifications, filters, exports | 1h |
| 6 | Admin & polish | 45m |
| 7 | Verification & demo prep | 30m |
| | **Total** | **~8h** |

## 8. Demo Script (for judging)

1. Login as requester → type a plain-language need → AI intake prefills the form → submit
2. Budget check passes → approval chain: approver 1 → approver 2 → approved, notifications fire
3. Show duplicate-receipt warning on a reimbursement
4. Show multi-currency travel request (USD/INR) + monthly project cost rollup
5. Export filtered list to Excel + PDF
6. Login as admin → change an approval template → prove the new chain applies