# NSPay

**NSPay — Every dollar, accounted for.** AI-native procurement & travel workflow: describe a need in plain language, and NSPay prefills the request via AI intake, runs budget/policy checks, routes it through configurable multi-step approvals, handles travel + reimbursement with receipt duplicate detection, and rolls everything up into monthly project cost in USD — with Excel/PDF export, notifications, and admin configuration.

## Features

- **AI intake (mock, LLM-swappable):** plain-language request → prefilled form with confidence and matched chips
- **Budget & policy checks:** department monthly limits (normalized to USD) block or warn on submit
- **Configurable approval chains:** multi-step, template-driven approvals per request type
- **Travel & reimbursement:** domestic/international travel, receipt upload (multer), duplicate detection (same vendor + amount within ±2 days)
- **Multi-currency:** fixed USD-based rates table normalizes amounts for budget checks and rollups
- **Monthly project cost rollup** in normalized USD per project/month
- **Notifications, filters, exports:** in-app feed, list filters, Excel (exceljs) + PDF (pdfkit) export
- **Admin configuration:** approval templates, budget policies, user roles

## Tech Stack

| Layer | Tech |
|---|---|
| Client | React 19, Vite 8, Tailwind CSS v4, TypeScript |
| Server | Express 5, TypeScript |
| DB / ORM | PostgreSQL 18, Prisma 6 |
| Auth | JWT + bcrypt |
| Validation | Zod |
| Tests | Vitest (28+ unit tests) |
| Exports / uploads | exceljs, pdfkit, multer |

## Project Structure

```
Hackathon/
├── NSPay.bat               # one-click launcher (double-click on Windows)
├── launcher.ps1             # launcher GUI + headless -AutoRun/-AutoStop modes
├── PLAN.md                  # build plan & demo script
├── server/
│   ├── prisma/              # schema + seed
│   ├── src/
│   │   ├── routes/          # auth, requests, approvals, intake, travel, ...
│   │   ├── services/        # policy, budget, approval, intake, export, ...
│   │   ├── middleware/      # JWT auth, zod validation, error handler
│   │   └── lib/             # prisma client, jwt, exchange rates
│   └── tests/               # Vitest unit tests
└── client/
    └── src/
        ├── pages/           # Login, Dashboard, NewRequest, Requests, Approvals, Travel, Reimbursement, Admin
        ├── components/
        ├── lib/             # typed API client
        └── context/         # auth context
```

## Getting Started

### One-Click Launch (Windows)

Double-click **`NSPay.bat`** in the repo root. A launcher window opens showing live status for PostgreSQL, the API (:4000), and the web UI (:5173):

- **Run NSPay** — starts whatever is down (idempotent), waits for the health check, then opens http://localhost:5173
- **Open UI** — opens the web UI (enabled once it's running)
- **Stop All** — stops the API and web servers (PostgreSQL service is left running)

Headless equivalents:

```powershell
powershell -File launcher.ps1 -AutoRun [-NoBrowser]   # start everything, wait for health, exit 0/1
powershell -File launcher.ps1 -AutoStop               # stop API + web
```

### Prerequisites

- Node.js 20+
- PostgreSQL running locally

### Database

Create the role and database as the `postgres` superuser:

```sql
CREATE USER hackathon_app WITH PASSWORD 'admin' CREATEDB;
CREATE DATABASE hackathon OWNER hackathon_app;
GRANT ALL ON SCHEMA public TO hackathon_app;
```

### Server

```bash
cd server
npm install
cp .env.example .env        # set DATABASE_URL, JWT_SECRET, PORT
npx prisma migrate deploy
npm run db:seed
npm run dev                 # tsx watch, http://localhost:4000
```

`server/.env`:

```
DATABASE_URL=postgresql://hackathon_app:admin@localhost:5432/hackathon
JWT_SECRET=<any long random string>
PORT=4000
```

Health check: `http://localhost:4000/health`

### Client

```bash
cd client
npm install
npm run dev                 # http://localhost:5173
```

The dev server proxies `/api` and `/uploads` to the server on port 4000.

## Demo Accounts

All passwords: `password123`

| Email | Department | Role |
|---|---|---|
| requester@demo.com | Engineering | REQUESTER |
| neha@demo.com | Sales | REQUESTER |
| approver@demo.com | Management | APPROVER |
| approver2@demo.com | Finance | APPROVER |
| admin@demo.com | IT | ADMIN |

## Running Tests

```bash
cd server && npx vitest run
```

Client production build:

```bash
cd client && npm run build
```

## API Overview

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/auth/register` · `/api/auth/login` | JWT, bcrypt, rate-limited |
| GET/POST | `/api/requests` | list (filters) + create |
| GET | `/api/requests/:id` | detail + approval chain |
| POST | `/api/requests/:id/approve` · `/reject` | approver-only, advances chain |
| POST | `/api/intake` | mock AI: NL description → prefilled form |
| GET | `/api/approvals/pending` | approver queue |
| POST | `/api/travel` · `/api/travel/:id` | travel requests |
| POST | `/api/reimbursements` | multipart w/ receipt upload |
| GET | `/api/reimbursements/duplicates` | duplicate-detection report |
| GET | `/api/notifications` · `/api/notifications/:id/read` | in-app feed |
| GET | `/api/export/requests.xlsx` · `.pdf` | filtered export |
| GET | `/api/admin/policies` · `/api/admin/templates` | budget policies + templates |

## Demo Script

1. Log in as `requester@demo.com` → **New Request** → AI intake box: *"Engineering team needs 5 laptops around 1200 USD each before Dec 20"* → **Analyze** → form prefills → submit
2. Budget check passes → approval chain runs (2 steps for MATERIAL)
3. Log in as `approver@demo.com` → approve step 1; `approver2@demo.com` → approve step 2 → status APPROVED, notifications fire
4. **Travel** page → **Reimbursements**: upload a receipt; a duplicate vendor+amount within ±2 days triggers a warning
5. **Requests** page: use filters, then **Export XLSX / PDF**
6. Log in as `admin@demo.com` → **Admin** tab: approval templates, budget policies, user roles

## Notes

- **Mock AI is swappable:** intake lives behind the `IntakeService` interface (`server/src/services/intake.ts`); `MockIntakeService` is the current implementation — a real LLM service can be dropped in without changing any callers.
- **Multi-currency:** a fixed USD-based rates table (`server/src/lib/rates.ts`) normalizes all amounts for budget checks and rollups.
- **Uploads:** receipt files are stored in a local `/uploads` directory on the server (created on startup), served at `/uploads`.
- **Secrets:** `server/.env` is not committed; use `.env.example` as the template.