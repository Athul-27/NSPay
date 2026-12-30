<a id="top"></a>

<div align="center">

<img src="assets/nspay-banner.png" alt="NSPay — AI-native procurement and travel command center" width="100%">

<br>

[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![Express 5](https://img.shields.io/badge/Express-5-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Prisma 6](https://img.shields.io/badge/Prisma-6-2D3748?style=flat-square&logo=prisma&logoColor=white)](https://www.prisma.io)
[![Tailwind v4](https://img.shields.io/badge/Tailwind-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Vite 8](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev)

<br>

[![Tests](https://img.shields.io/badge/tests-361_passing-22c55e?style=flat-square)](#-running-tests)
[![Status](https://img.shields.io/badge/status-demo_ready-b91c1c?style=flat-square)](#-the-60-second-demo)
[![AI](https://img.shields.io/badge/AI-hybrid_LLM_%2B_rules-a855f7?style=flat-square)](#-see-it-in-motion)
[![Currencies](https://img.shields.io/badge/currencies-9_to_INR-f59e0b?style=flat-square)](#-features)

<br>

[![Quick start](https://img.shields.io/badge/Quick_start-0E7490?style=for-the-badge)](#-quick-start)
[![See it in motion](https://img.shields.io/badge/See_it_in_motion-6D28D9?style=for-the-badge)](#-see-it-in-motion)
[![60-second demo](https://img.shields.io/badge/60_second_demo-16A34A?style=for-the-badge)](#-the-60-second-demo)
[![Features](https://img.shields.io/badge/Features-B45309?style=for-the-badge)](#-features)
[![API](https://img.shields.io/badge/API-334155?style=for-the-badge)](#-api-overview)
[![Security](https://img.shields.io/badge/Security-7F1D1D?style=for-the-badge)](#-security-plainly-explained)

</div>

<img src="assets/metrics.svg" alt="NSPay at a glance: 361 unit tests, 9 currencies to INR, 10 demo accounts, 60+ seeded requests, hybrid AI intake, 5 receipts per request" width="100%">

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 🚀 Quick start

**Prerequisites:** Node.js **20+** and PostgreSQL 18 running locally.

**One-click (Windows):** double-click **`NSPay.bat`** — it checks PostgreSQL,
starts the API (`:4000`) and the UI (`:5173`), waits for the health check, and
opens your browser. Headless: `powershell -File launcher.ps1 -AutoRun`.

Manual setup:

1. **Clone** and create the database role as the `postgres` superuser:

```powershell
git clone https://github.com/Athul-27/NSPay.git
cd NSPay
```

```sql
CREATE USER hackathon_app WITH PASSWORD 'admin' CREATEDB;
CREATE DATABASE hackathon OWNER hackathon_app;
GRANT ALL ON SCHEMA public TO hackathon_app;
```

2. **Configure, migrate and seed the server** (run in this order — each step
   builds on the last):

```bash
cd server
npm install
cp .env.example .env        # set DATABASE_URL, JWT_SECRET (any long random string), PORT
npx prisma migrate deploy
npm run db:seed             # users · approval templates · budgets · project budgets · FX rates · 60+ requests
npm run db:seed:demo        # bulk [Demo] volume dataset
npm run seed:demo            # curated [Demo] storyline requests (needs the two seeders above)
npm run dev                 # tsx watch → http://localhost:4000
```

3. **Start the client:**

```bash
cd client && npm install && npm run dev   # → http://localhost:5173
```

> [!TIP]
> Health check: **http://localhost:4000/health** · Demo logins: [below](#-demo-accounts) ·
> Full presenter runbook: [DEMO.md](DEMO.md) · Stage script: [short-demo.md](short-demo.md)

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 🤖 See it in motion

A floating **NSPay Assistant** lives in the corner of every page. It is
**hybrid by design**: an LLM chat layer (any OpenAI-compatible endpoint via
`LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY`) hands request-style messages to a
deterministic rule-based intake parser — so the structured card works with or
without an API key.

```text
You: i need 10000 worth of 20 mouses for the sales department by Dec 25th.
Bot: Got it — 20 mouses, INR 10,000 for Sales, needed by Dec 25.
     ┌─ MATERIAL · 98% match ─────────────────────────────
     │ Amount      10,000 INR
     │ Quantity    20
     │ Department  Sales
     │ Deadline    2026-12-25
     └─ [ Submit request ]  [ Review in form ]  [ Discard ]
```

The assistant also **refines drafts conversationally** ("make it 8 laptops"),
hands off to a fully prefilled editable form (**Review in form**), and routes
travel requests to the Travel page. Submitting a card starts approval routing
immediately — with confirm-before-submit safety built in.

### The intake core

Dates like *"by Dec 25"* become real deadlines — ordinals, day-before-month
and rolled-over past dates included (`server/src/services/intake.ts`):

```ts
const yearToken = m[3] ?? m[6] ?? m[8];
let year: number;
if (yearToken) {
  year = parseInt(yearToken, 10);
} else {
  const now = new Date();
  year = now.getFullYear();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (new Date(year, monthIndex, day).getTime() < todayMid.getTime()) year += 1;
}
```

### Request pipeline

<img src="assets/flow.svg" alt="Request flow: your sentence, AI intake, budget gate, approval chain, PAID, INR rollup" width="100%">

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 🎬 The 60-Second Demo

1. 🧑‍💻 Log in as `requester@demo.com` → **chat bubble** →
   *"5 laptops for Engineering around 6000 INR by Feb 20"* → review the card →
   **Submit request**. *(Or **New Request** → AI Intake box.)*
2. 🛡️ Budget check passes → request goes **PENDING** through the 2-step
   Material approval chain.
3. ✅ `approver@demo.com` approves step 1 → `approver2@demo.com` approves
   step 2 → **APPROVED**, notifications fire.
4. 👑 `admin@demo.com` → marks the request **PAID** from its detail page.
5. ✏️ Back as `requester@demo.com` → **edit** or **cancel** a pending request —
   and try a near-copy of an existing one to see the **duplicate warning** banner.
6. ✈️ **Travel** → book an international trip (**passport + visa** fields) →
   **Reimbursements** → upload categorized receipts → watch the
   **duplicate receipt warning** fire.
7. 📊 **Dashboard** → filter by department/project/month → **Spend Report**
   (company vs employee paid, travel variance) → **Export XLSX / PDF**.
8. 👑 Admin → **Projects & Rates** → tune a project budget or FX rate →
   over-budget requests now get **hard-blocked** instantly.

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 🔑 Demo Accounts

> [!IMPORTANT]
> All passwords: **`password123`** 🤫

| 👤 Email | 🏢 Department | 🎭 Role |
|---|---|---|
| `requester@demo.com` | Engineering | REQUESTER |
| `sahil@demo.com` | Engineering | REQUESTER |
| `meera@demo.com` | Marketing | REQUESTER |
| `neha@demo.com` | Sales | REQUESTER |
| `ananya@demo.com` | Sales | REQUESTER |
| `karan@demo.com` | HR | REQUESTER |
| `divya@demo.com` | Operations | REQUESTER |
| `approver@demo.com` | Management | ✅ APPROVER (step 1) |
| `approver2@demo.com` | Finance | ✅ APPROVER (step 2) |
| `admin@demo.com` | IT | 👑 ADMIN |

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## ✨ Features

| | Feature | What it does |
|---|---|---|
| 🧠 | **AI Intake** | Plain language → structured request: type, department, amount, currency, quantity, deadline — with confidence % and matched-token chips. Hybrid LLM + rule-based, key optional. |
| 💬 | **Chat Assistant** | Conversational request creation with confirm-before-submit safety and resizable panel (edge/corner drag, size persisted). |
| 🛡️ | **Budget & Policy Gates** | Department **and per-project** monthly limits (INR-normalized): **hard block (422)** over limit, **warning banner** over 80%. Admins manage project budgets at runtime. |
| 🔀 | **Approval Chains** | Template-driven, multi-step, per request type — **routed by amount** (High Value ≥ ₹20,00,000 via `minAmountInr`; Low Value ≤ ₹85,000 via `maxAmountInr`). Admins rewire them at runtime — zero code changes. |
| ✈️ | **Travel & Reimbursement** | Domestic/international trips with **passport & visa capture**, receipt upload (JPEG/PNG/WEBP/PDF) with spend categories, **duplicate detection** (same vendor + amount ± 48h). |
| 💱 | **Multi-Currency** | 9 currencies normalized to INR (base currency, rate 1) for every budget check and rollup. **Rates are DB-backed and admin-editable**, with static fallbacks; INR is the default request currency. |
| 📊 | **Monthly Rollups** | Spend by project, department & month — filterable live dashboard with hand-rolled SVG charts. |
| 📈 | **Spend Report** | Company-paid vs employee-paid vs pending vs awaiting-payment totals, 6-month split chart, and travel **estimated-vs-actual variance**. |
| ✏️ | **Edit, Cancel & Duplicate Guards** | Owners can edit or cancel their requests; near-identical requests (or receipts) surface a **dismissible duplicate warning** (1% amount band + title/description similarity). |
| 📤 | **Excel + PDF Export** | One click, honors every active filter. Branded landscape PDF. |
| 🔔 | **Notifications** | Every approval step, rejection, payment and reimbursement fires an in-app notification. |
| 🎨 | **Ramp-caliber UI** | Dark mode, animations, accessible modals, currency-scatter login screen. |

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 🏗️ Architecture

```
  ┌─────────────────────┐      REST / JSON      ┌──────────────────────┐
  │   React 19 SPA      │ ────────────────────► │   Express 5 API      │
  │   Vite · Tailwind 4 │ ◄──────────────────── │   TypeScript · Zod   │
  │   Chat Assistant    │      JWT Bearer       ├──────────────────────┤
  └─────────────────────┘                       │  Service Layer       │
                                                │  lifecycle · intake  │
                                                │  policy · rollup     │
                                                │  duplicate · export  │
                                                │  report · status     │
                                                ├──────────────────────┤
                                                │  Prisma 6 ORM        │
                                                └──────────┬───────────┘
                                                          ▼
                                                ┌──────────────────────┐
                                                │   PostgreSQL 18      │
                                                │   + /uploads (disk)  │
                                                └──────────────────────┘
```

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 📡 API Overview

| Method | Endpoint | Notes |
|---|---|---|
| 🔐 POST | `/api/auth/register` · `/login` · `/me` | JWT + bcrypt, rate-limited |
| 📦 GET/POST | `/api/requests` | list (type/status/department/currency/date/q filters) + create · drafts · **duplicate-purchase warnings** on create |
| 📦 GET | `/api/requests/:id` | detail + full approval chain + attached receipts |
| ✏️ PATCH | `/api/requests/:id` | edit an editable request (owner only) |
| 🚫 POST | `/api/requests/:id/cancel` | cancel own request → **CANCELLED** |
| 🧾 POST | `/api/requests/:id/receipts` | attach up to 5 categorized receipt files (multipart) |
| 🔐 GET | `/api/receipts/:id/file` | private receipt download — JWT + authz (creator / step-approver / admin / reimbursement requester) |
| ✅ POST | `/api/requests/:id/approve` · `/reject` | current-step approver only, advances chain |
| 🔄 PATCH | `/api/requests/:id/status` | submit draft · mark paid (admin) |
| 🧠 POST | `/api/intake` | AI: NL description → structured draft + confidence |
| 💬 POST | `/api/chat` | LLM assistant (hybrid intake handoff via `[START_INTAKE]`) · 20 msg / 15 min per user |
| 📥 GET | `/api/approvals/pending` | approver queue (role-gated) |
| ✈️ POST/GET | `/api/travel` | travel requests + list · international **passport/visa** |
| 🧾 POST/GET | `/api/reimbursements` | multipart claim w/ up to 5 categorized receipt files |
| 👯 GET | `/api/reimbursements/duplicates` | duplicate-receipt report |
| ✅ POST | `/api/reimbursements/:id/approve` · `/reject` | approver/admin decision |
| 💳 POST | `/api/reimbursements/:id/pay` | admin: APPROVED → **PAID** (else 409) |
| 🔔 GET | `/api/notifications` · POST `/:id/read` · `/read-all` | in-app feed |
| 📁 GET | `/api/projects` | active project budgets (for the request form) |
| 📊 GET | `/api/dashboard/rollup` | monthly INR rollup (department/project/status/date filters) |
| 📈 GET | `/api/dashboard/report` | company-paid vs employee-paid vs pending vs awaiting · 6-month split · travel variance |
| 📤 GET | `/api/export/requests.xlsx` · `/requests.pdf` | filtered exports |
| 👑 * | `/api/admin/users` · `/templates` · `/policies` · `/projects` · `/rates` | roles, amount-banded chains, budget limits, project budgets, FX rates |

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 🛡️ Security, plainly explained

> [!IMPORTANT]
> **Receipt files are never public.** The `/uploads` static mount is gone.
> Files download **only** via authenticated **`GET /api/receipts/:id/file`**
> (JWT required), and `filePath` is stripped from **every** API response
> (`server/src/lib/redact.ts`).

| Viewer | Access |
|---|---|
| 👑 ADMIN | ✅ 200 |
| 📦 Request creator | ✅ 200 |
| ✅ Request step-approver (any step) | ✅ 200 |
| 🧾 Reimbursement requester | ✅ 200 |
| 🚫 Unrelated authenticated user | 403 |
| 🔒 Anonymous | 401 |
| ❓ Missing file / path escape | 404 (path containment under the uploads dir) |

- **Passport masking** — travel passports are masked for non-owner, non-admin
  viewers (`M4521879` → `M*****79`). Display-layer redaction; stored value unchanged.
- **Fail-closed routing** — no matching template **never** auto-approves: the
  request routes to an **ADMIN step** for human review, or returns **422** when
  no admin exists.
- **Transactional decisions** — concurrent double-clicks yield one `200` + one
  `409` (double-decide, edit-after-progress, cancel-after-final, pay-after-no-
  approval). Editing a PENDING request that changes amount re-routes the chain.
- **FX snapshots** — `amountInr` + `fxRateToInr` are written at create/submit/
  edit, so history never drifts when an admin edits a rate later
  (`npm run db:backfill-inr` backfills legacy rows once).
- **Secrets** — `server/.env` is never committed; `.env.example` is the template.

### Integrity details worth knowing

| Concern | Behavior |
|---|---|
| Report semantics | `employeePaidInr` + monthly employee-paid = **PAID** reimbursements only; `approvedAwaitingInr` (top-level) = **APPROVED** awaiting payment; travel variance "actual" = **APPROVED/PAID** only; monthly reimbursement buckets by parent travel's `createdAt` (fallback: reimbursement `submittedAt`) |
| 409 guards | double-decide · edit-after-progress · cancel-after-final · pay-after-no-approval — transactional conditional updates with exact in-app messages; concurrent double-clicks can no longer advance a chain twice |
| Template overlaps | overlapping active amount bands are allowed but **advisory**: admin writes return `warnings: string[]`, the Templates tab shows a banner, `pickTemplate` resolves deterministically (most bounds first, then narrowest band) |
| Duplicate hygiene | request dedupe: INR amount within **1%** AND title Jaccard ≥ **0.5** OR description Jaccard ≥ **0.8** (same requester, recent window); orphaned uploads unlinked on failed DB writes; receipt duplicate scan is scoped, not table-wide |
| Receipt downloads | client fetches via Bearer blob (`downloadFile` in `client/src/lib/api.ts`) |

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 🛠️ Tech Stack

| **Layer** | **Technology** |
|:---|:---|
| 🖥️ Client | **React 19** · **Vite 8** · **Tailwind CSS v4** · TypeScript · react-router 7 |
| ⚙️ Server | **Express 5** · TypeScript (NodeNext ESM) · Zod v4 · multer |
| 🗄️ Data | **PostgreSQL 18** · **Prisma 6** |
| 🔐 Auth | JWT (12h) · bcryptjs · role guards (REQUESTER / APPROVER / ADMIN) |
| 🤖 AI | Hybrid assistant — OpenAI-compatible LLM chat + deterministic rule-based intake |
| 📤 Reports | ExcelJS · PDFKit |
| 🧪 Tests | Vitest — **361 unit tests** · Playwright E2E helpers |

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 🧪 Running Tests

```bash
cd server && npx vitest run        # ✅ 361 passing
cd client && npm run build         # production build (tsc + vite)
```

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 🗂️ Project Map

<details>
<summary><b>Explore the source tree</b></summary>

<br>

```text
NSPay/
├── NSPay.bat                  # one-click launcher (double-click)
├── launcher.ps1               # launcher GUI + headless -AutoRun/-AutoStop
├── DEMO.md                    # presenter runbook (personas, demo data map)
├── short-demo.md              # 5-act, 60-second stage script
├── PLAN.md                    # build plan & phases
├── assets/                    # banner · metrics · flow · dividers
├── server/
│   ├── prisma/                # schema · seed · seed-demo (bulk volume)
│   ├── scripts/               # seed-demo.ts (curated [Demo] storyline)
│   ├── src/
│   │   ├── routes/            # auth · requests · chat · intake · approvals
│   │   │                      # travel · reimbursements · notifications
│   │   │                      # export · admin · dashboard · projects
│   │   ├── services/          # lifecycle · intake · policy · approval · rollup
│   │   │                      # duplicate · export · notifications · llm
│   │   ├── middleware/        # JWT auth · zod validation · error handler
│   │   └── lib/               # prisma · rates · uploads · redact · errors
│   ├── tests/                 # Vitest (361)
│   └── uploads/               # receipts (private, authenticated download only)
└── client/
    └── src/
        ├── pages/             # Login · Register · Dashboard · NewRequest
        │                      # Requests · RequestDetail · Approvals · Travel
        │                      # Reimbursements · Notifications · Admin
        ├── components/        # ChatAssistant · CurrencyScatter · Layout · ui
        ├── lib/               # typed API client · theme · types
        └── context/           # auth context
```

</details>

<div align="center">
  <img src="assets/divider.svg" alt="" width="72%">
</div>

## 📝 Good to know

> [!NOTE]
> **Demo data is idempotent** — re-running any seeder is safe; full reset order:
> `prisma migrate reset` → `db:seed` → `db:seed:demo` → `seed:demo`.

- **LLM key is optional** — chat degrades gracefully without one; the
  rule-based intake card keeps working either way.
- **Windows one-click**, manual start anywhere Node 20+ runs.
- **Over-budget requests are hard-blocked (422)**, above 80% of a limit they
  only warn — seeded template overlaps are intentional and advisory.
- Receipts live on local disk (`server/uploads`, created on startup); for
  production, swap to S3-compatible object storage.

<div align="center">

<img src="assets/divider.svg" width="72%">

<img src="client/public/favicon.svg" width="48" alt="NSPay icon" />

**NSPay — every rupee, accounted for.**

[Quick start](#-quick-start) · [60-second demo](#-the-60-second-demo) · [DEMO.md](DEMO.md) · [short-demo.md](short-demo.md)

Built for the hackathon. Designed like production. 💪

<a href="#top">Back to top ↑</a>

</div>
