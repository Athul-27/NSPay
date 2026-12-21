<div align="center">

```
███╗   ██╗ ███████╗ ██████╗   █████╗   ██╗   ██╗ 
████╗  ██║ ██╔════╝ ██╔══██╗ ██╔══██╗  ╚██╗ ██╔╝ 
██╔██╗ ██║ ███████╗ ██████╔╝ ███████║   ╚████╔╝  
██║╚██╗██║ ╚════██║ ██╔══██║ ╚██╔╝ ██║   ╚██╔╝   
██║ ╚████║ ███████║ ██║  ██║  ╚═╝  ██║    ╚═╝    
╚═╝  ╚═══╝ ╚══════╝ ╚═╝  ╚═╝  ╚═╝  ██║    ╚═╝    
```

### 💸 Every rupee, accounted for.

**The AI-native procurement & travel command center.**
Describe a need in plain language → NSPay parses it, checks policy & budget,
routes it through multi-step approvals, and rolls every rupee up into
monthly project spend in INR. 🚀

[![React 19](https://img.shields.io/badge/React_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![Express 5](https://img.shields.io/badge/Express_5-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL_18-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Prisma 6](https://img.shields.io/badge/Prisma_6-2D3748?style=for-the-badge&logo=prisma&logoColor=white)](https://www.prisma.io)
[![Tailwind v4](https://img.shields.io/badge/Tailwind_v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Vite 8](https://img.shields.io/badge/Vite_8-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev)

[![Tests](https://img.shields.io/badge/unit_tests-152_passing-22c55e?style=flat-square)](#-running-tests)
[![Status](https://img.shields.io/badge/status-demo_ready-b91c1c?style=flat-square)](#-the-60-second-demo)
[![AI](https://img.shields.io/badge/AI_intake-LLM_swappable-a855f7?style=flat-square)](#-notes--future-proofing)
[![Currencies](https://img.shields.io/badge/currencies-9_to_INR-f59e0b?style=flat-square)](#-features)

</div>

---

## 🤖 Meet the NSPay Assistant

> [!IMPORTANT]
> A floating **AI chat assistant** lives in the corner of every page.
> Type *"5 laptops for Engineering around 6000 INR by Feb 20"* → get a parsed
> request card with confidence score → hit **Submit** → it's routed for approval.
> No forms. No friction. Magic. ✨

The assistant can also **refine drafts conversationally** ("make it 8 laptops"),
hand off to a fully prefilled editable form (**Review in form**), or redirect
travel requests to the Travel page.

---

## ✨ Features

| | Feature | What it does |
|---|---|---|
| 🧠 | **AI Intake** | Plain language → structured request: type, department, amount, currency, quantity, deadline — with confidence % and matched-token chips. Rule-based today, **LLM-swappable** by design. |
| 💬 | **Chat Assistant** | Conversational request creation with confirm-before-submit safety. |
| 🛡️ | **Budget & Policy Gates** | Department **and per-project** monthly limits (INR-normalized): **hard block (422)** over limit, **warning banner** over 80%. Admins manage project budgets at runtime. |
| 🔀 | **Approval Chains** | Template-driven, multi-step, per request type — **routed by amount** (low-value vs high-value templates via INR bands: High Value ≥ ₹20,00,000 (minAmountInr 2000000); Low Value ≤ ₹85,000 (maxAmountInr 85000)). Admins rewire them at runtime — zero code changes. |
| ✈️ | **Travel & Reimbursement** | Domestic/international trips with **passport & visa capture**, receipt upload (JPEG/PNG/WEBP/PDF) with spend categories, **duplicate detection** (same vendor + amount ± 48h). |
| 💱 | **Multi-Currency** | 9 currencies normalized to INR (base currency, rate 1) for every budget check and rollup — other currencies convert to INR at snapshot time, and INR is the default request currency. **Rates are DB-backed and admin-editable**, with static fallbacks. |
| 📊 | **Monthly Rollups** | Spend by project, department & month — filterable live dashboard with hand-rolled SVG charts. |
| 📈 | **Spend Report** | Company-paid vs employee-paid vs pending totals, 6-month split chart, and travel **estimated-vs-actual variance**. |
| ✏️ | **Edit, Cancel & Duplicate Guards** | Owners can edit or cancel their requests; creating a near-identical request (or receipt) surfaces a **dismissible duplicate warning**. |
| 📤 | **Excel + PDF Export** | One click, honors every active filter. Branded landscape PDF. |
| 🔔 | **Notifications** | Every approval step, rejection, payment and reimbursement fires an in-app notification. |
| 🎨 | **Ramp-caliber UI** | Dark mode, animations, accessible modals, currency-scatter login screen. |

---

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

---

## 🛠️ Tech Stack

| Layer | Tech |
|---|---|
| 🖥️ Client | **React 19** · **Vite 8** · **Tailwind CSS v4** · TypeScript · react-router 7 |
| ⚙️ Server | **Express 5** · TypeScript (NodeNext ESM) · Zod v4 · multer |
| 🗄️ Data | **PostgreSQL 18** · **Prisma 6** |
| 🔐 Auth | JWT (12h) · bcryptjs · role guards (REQUESTER / APPROVER / ADMIN) |
| 📤 Reports | ExcelJS · PDFKit |
| 🧪 Tests | Vitest — **152 unit tests** |

---

## 🚀 Getting Started

### ⚡ One-Click Launch (Windows)

Double-click **`NSPay.bat`** 🖱️ — the launcher checks PostgreSQL, the API
(`:4000`) and the web UI (`:5173`), starts whatever is down, waits for the
health check, and opens your browser.

| Button | Action |
|---|---|
| ▶️ **Run NSPay** | Starts everything (idempotent), then opens http://localhost:5173 |
| 🌐 **Open UI** | Opens the web UI (enabled once running) |
| ⏹️ **Stop All** | Stops API + web (PostgreSQL service keeps running) |

Headless mode:

```powershell
powershell -File launcher.ps1 -AutoRun [-NoBrowser]   # start everything, exit 0/1
powershell -File launcher.ps1 -AutoStop               # stop API + web
```

### 📋 Prerequisites

- Node.js **20+**
- PostgreSQL running locally

### 🗄️ Database

Create role + database as the `postgres` superuser:

```sql
CREATE USER hackathon_app WITH PASSWORD 'admin' CREATEDB;
CREATE DATABASE hackathon OWNER hackathon_app;
GRANT ALL ON SCHEMA public TO hackathon_app;
```

### ⚙️ Server

```bash
cd server
npm install
cp .env.example .env        # set DATABASE_URL, JWT_SECRET, PORT
npx prisma migrate deploy
npm run db:seed             # 👥 demo users · 📜 approval templates · 💰 budget policies · 📁 project budgets · 💱 FX rates · 📦 60+ demo requests
npm run dev                 # tsx watch → http://localhost:4000
```

`server/.env`:

```
DATABASE_URL=postgresql://hackathon_app:admin@localhost:5432/hackathon
JWT_SECRET=<any long random string>
PORT=4000
```

> [!TIP]
> Health check: **http://localhost:4000/health**

### 🖥️ Client

```bash
cd client
npm install
npm run dev                 # → http://localhost:5173
```

The dev server proxies `/api` to port `4000`.

---

## 🔑 Demo Accounts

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

---

## 🎬 The 60-Second Demo

1. 🧑‍💻 Log in as `requester@demo.com` → click the **chat bubble** →
   *"5 laptops for Engineering around 6000 INR by Feb 20"* → review the parsed
   card → **Submit request**. *(Or use **New Request** → AI Intake box.)*
2. 🛡️ Budget check passes → request goes **PENDING** through the 2-step
   Material approval chain.
3. ✅ Log in as `approver@demo.com` → **Approvals** → approve step 1 →
   `approver2@demo.com` approves step 2 → status **APPROVED**, notifications fire.
4. 👑 `admin@demo.com` → marks the request **PAID** from its detail page.
5. ✏️ Back as `requester@demo.com` → **edit** or **cancel** a pending request —
   and try creating a near-copy of an existing one to see the **duplicate
   warning** banner.
6. ✈️ **Travel** page → book an international trip (**passport + visa** fields)
   → **Reimbursements** → upload categorized receipts → watch the
   **duplicate warning** fire for a repeated vendor+amount.
7. 📊 **Dashboard** → filter by department/project/month → check the
   **Spend Report** card (company vs employee paid, travel variance) →
   **Export XLSX / PDF**.
8. 👑 Admin → **Projects & Rates** tab → tune a project budget or FX rate →
   over-budget requests now get **hard-blocked** instantly.

---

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
| 📥 GET | `/api/approvals/pending` | approver queue (role-gated) |
| ✈️ POST/GET | `/api/travel` | travel requests + list · international **passport/visa** |
| 🧾 POST/GET | `/api/reimbursements` | multipart claim w/ up to 5 categorized receipt files |
| 👯 GET | `/api/reimbursements/duplicates` | duplicate-receipt report |
| ✅ POST | `/api/reimbursements/:id/approve` · `/reject` | approver/admin decision |
| 💳 POST | `/api/reimbursements/:id/pay` | admin: APPROVED → **PAID** (else 409) |
| 🔔 GET | `/api/notifications` · POST `/:id/read` · `/read-all` | in-app feed |
| 📁 GET | `/api/projects` | active project budgets (for the request form) |
| 📊 GET | `/api/dashboard/rollup` | monthly INR rollup (department/project/status/date filters) |
| 📈 GET | `/api/dashboard/report` | company-paid vs employee-paid vs pending · 6-month split · travel variance |
| 📤 GET | `/api/export/requests.xlsx` · `/requests.pdf` | filtered exports |
| 👑 * | `/api/admin/users` · `/templates` · `/policies` · `/projects` · `/rates` | roles, amount-banded chains, budget limits, project budgets, FX rates |

---

## 📁 Project Structure

```
Hackathon/
├── NSPay.bat                  # 🖱️ one-click launcher (double-click)
├── launcher.ps1               # launcher GUI + headless -AutoRun/-AutoStop
├── PLAN.md                    # build plan & demo script
├── server/
│   ├── prisma/                # schema + seed + seed-demo
│   ├── src/
│   │   ├── routes/            # auth · requests · approvals · intake · travel · projects
│   │   │                      # reimbursements · notifications · export · admin · dashboard
│   │   ├── services/          # lifecycle · intake · policy · approval · rollup
│   │   │                      # duplicate · export · notifications · status · report
│   │   ├── middleware/        # JWT auth · zod validation · error handler
│   │   └── lib/               # prisma · rates · uploads · serialize · errors · paths
│   ├── tests/                 # 🧪 Vitest (152)
│   └── uploads/               # 🧾 receipt files (private - authenticated download only)
└── client/
    └── src/
        ├── pages/             # Login · Register · Dashboard · NewRequest · Requests
        │                       # RequestDetail · Approvals · Travel · Reimbursements
        │                       # Notifications · Admin
        ├── components/        # ChatAssistant · CurrencyScatter · Layout · ui · Toast
        ├── lib/               # typed API client · theme · types
        └── context/           # auth context
```

---

## 🧪 Running Tests

```bash
cd server && npx vitest run        # ✅ 152 passing
cd client && npm run build         # production build (tsc + vite)
```

---

## 🔒 Security & Integrity (Round 2)

> [!IMPORTANT]
> **Receipt files are no longer public.** The `/uploads` static mount is
> gone. Files download **only** via authenticated
> **`GET /api/receipts/:id/file`** (JWT required).

| Viewer | Access |
|---|---|
| 👑 ADMIN | ✅ 200 |
| 📦 Request creator | ✅ 200 |
| ✅ Request step-approver (any step) | ✅ 200 |
| 🧾 Reimbursement requester | ✅ 200 |
| 🚫 Unrelated authenticated user | 403 |
| 🔒 Anonymous | 401 |
| ❓ Missing file / path escape | 404 (path containment under the uploads dir) |

`filePath` is stripped from **every** API response (`server/src/lib/redact.ts`);
the client downloads via Bearer blob fetch (`downloadFile` in
`client/src/lib/api.ts`).

### 🛂 Passport masking

Travel passports are masked for non-owner, non-admin viewers —
`M4521879` → `M*****79` (first 1 + last 2 chars). The owner and admins see
the full number. Masking is display-layer redaction; the stored value is
unchanged.

### 🚦 Fail-closed approval routing

No matching template **never** auto-approves anymore: the request routes to
an **ADMIN step** (`templateId: null`) for explicit human review, or returns
**422** when no admin exists. Missing configuration degrades to review,
never to auto-approval.

### 💳 New endpoint: mark reimbursement paid

**`POST /api/reimbursements/:id/pay`** — ADMIN only. `APPROVED → PAID`,
anything else **409** `"Reimbursement is not approved for payment"`. Notifies
the requester. Completes the reimbursement lifecycle so `employeePaidInr` means
*actually paid*.

### 📈 Report semantics (revised)

| Field | Definition |
|---|---|
| `employeePaidInr` + monthly employee-paid | **PAID** reimbursements only |
| `approvedAwaitingInr` **(new, top-level)** | **APPROVED** reimbursements awaiting payment |
| Travel variance "actual" | **APPROVED/PAID** reimbursements only |
| Monthly reimbursement bucketing | By the parent travel's `createdAt` (falls back to the reimbursement's `submittedAt`) |

The dashboard adds an **Awaiting payment** tile, and 409 responses toast
with an auto-refresh.

### ⚔️ 409 conflict semantics (guards)

| Action | Guard | Message |
|---|---|---|
| Decide an already-decided step | double-decide | `Approval step already decided - refresh and try again` |
| Edit after a decision | edit-after-progress | `Request changed - refresh and try again` |
| Cancel after finalization | cancel-after-final | `Request already finalized - refresh and try again` |
| Pay a non-approved reimbursement | mark-paid | `Reimbursement is not approved for payment` |

Decisions use transactional conditional updates — concurrent double-clicks
can no longer advance a chain twice (verified live: parallel approvals yield
one `200` + one `409`). Editing a **PENDING** request that changes
amount/currency re-routes the chain (steps are rebuilt only while still
PENDING).

### 💱 FX snapshots

INR amounts are snapshotted at write time, so history never drifts when an
admin edits a rate later:

| Model | Snapshot fields |
|---|---|
| `PurchaseRequest`, `Reimbursement` | `amountInr` + `fxRateToInr` |
| `TravelRequest` | `estimatedCostInr` + `fxRateToInr` |

Written at create/submit/edit; read with fallback to live rates for legacy
rows. Backfill history once:

```bash
cd server && npm run db:backfill-inr
```

### ⚠️ Template overlap warnings

Active approval templates with overlapping amount bands are allowed
(seeded overlaps are intentional) but **advisory**: admin template
create/update returns `warnings: string[]` naming the overlapping pairs,
and the Templates tab shows a banner. `pickTemplate` resolves overlaps
deterministically (most bounds first, then narrowest band).

### 🧹 Duplicate hygiene

- **Semantic request dedupe**: a near-copy matches when the INR amount is
  within **1%** AND title Jaccard ≥ **0.5** OR description Jaccard ≥ **0.8**
  (same requester, recent window) — surfaced as a dismissible warning.
- **Orphaned upload cleanup**: files are unlinked when the DB write fails;
  the duplicate receipt scan is scoped instead of table-wide.

---

## 📝 Notes & Future-Proofing

> [!TIP]
> **Mock AI is swappable** — intake lives behind the `IntakeService` interface
> (`server/src/services/intake.ts`). Drop in a real LLM implementation and the
> routes, chat assistant and confirmation flow stay **exactly the same**.

> [!NOTE]
> **Multi-currency** — rates live in the database (`Rate` table, admin-editable
> via `/api/admin/rates`) with static fallbacks in `server/src/lib/rates.ts`;
> INR is the base currency (rate 1) and every amount is INR-normalized for
> budget checks and rollups — other currencies convert to INR at snapshot
> time, and INR is the default request currency.

> [!NOTE]
> **Uploads** — receipts are stored on local disk under `server/uploads`
> (created on startup) and are **not publicly served**: files download only
> via authenticated `GET /api/receipts/:id/file`. For production: swap to
> object storage (S3-compatible).

> [!IMPORTANT]
> **Secrets** — `server/.env` is never committed; use `.env.example` as the
> template and set a long random `JWT_SECRET`.

---

<div align="center">

**Built for the hackathon. Designed like production.** 💪

*NSPay — every rupee, accounted for.*

</div>