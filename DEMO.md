# NSPay - Demo Runbook

> Every dollar, accounted for.

NSPay is an AI-native procurement and travel command center: plain-language request intake,
automated budget and policy gates, amount-banded approval chains with quorum and SLA tracking,
travel and reimbursement with receipt OCR, and multi-currency spend reporting - in one app.

This runbook walks the three demo personas (requester, approver, admin) end to end. Every fact
below was verified against the running app and database on 2026-12-22.

---

## 1. Quick start

Prerequisites: Node.js 20+, PostgreSQL 18 running on `localhost:5432` (database `hackathon`,
user `hackathon_app`).

One-click (Windows): run `NSPay.bat` from the repo root (or `launcher.ps1`, which supports
`-AutoRun` / `-AutoStop`). It starts PostgreSQL (if needed), the API, and the client -
seeding is manual (below).

Manual start:

```powershell
# Terminal 1 - API (http://localhost:4000)
cd server
npm install
copy .env.example .env   # then edit DATABASE_URL, JWT secret, LLM_* if needed
npx prisma migrate deploy
npm run db:seed          # base users, FX rates, default templates
npm run db:seed:demo     # bulk volume data + extra demo users (sahil, meera, divya, ananya, karan)
npm run seed:demo        # the [Demo] dataset (idempotent - wipes and re-creates [Demo]* rows)
npm run dev

# Terminal 2 - client (http://localhost:5173)
cd client
npm install
npm run dev
```

Health check: `curl http://localhost:4000/health` returns `{"ok":true,"service":"hackathon-server",...}`.

Seed order matters: `seed:demo` (the curated `[Demo]` showcase rows) requires the demo users
created by `db:seed:demo` and fails loudly if they are missing. Both seeders are idempotent.

Note: as of this writing both dev servers are already running (`:4000` API, `:5173` client).
Do not kill them mid-demo. Re-seeding with `npm run seed:demo` only touches `[Demo]`-prefixed
data; it does not remove smoke/E2E test artifacts (see section 10).

---

## 2. AI assistant: setup and current state

The assistant has two paths:

1. Rule-based intake (default, zero configuration). Keyword/regex parsing extracts type,
   department, amount, currency, quantity, deadline, and travel fields. This path always works,
   needs no API key, and powers the suggestion chips and the "File a request" button.
2. Free-form LLM chat (optional). Conversational refinement calls an OpenAI-compatible endpoint
   configured via `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` in `server/.env`
   (defaults: `http://10.140.242.89/v1`, model `qwen3`).

Current state (verified): `LLM_API_KEY` is set and free-form chat works end to end
(a data-aware question answered in ~1.5s with the user's real requests). If the key is ever
removed or the endpoint fails, chat degrades to: "The AI assistant is unavailable right now -
you can still file a request with the File a request button, or retry." The suggestion chips
and intake cards work regardless. To re-enable, set a valid `LLM_API_KEY` in `server/.env`
and restart the API.

Suggestion chips in the chat panel (exact texts):

- "5 laptops for Engineering around ₹4,00,000 by Feb 20"
- "12 seats of design software subscription for 240 EUR"
- "Consulting retainer for Marketing, ₹4,00,000"

Verified parse of the first chip: type MATERIAL, department Engineering, amount 400000 INR,
quantity 5, deadline "by Feb 20", confidence 0.98. Typing "File a request" (or any
file/raise/submit/create + request/order/phrasing) starts the same intake flow manually.

Rate limits: chat 20 messages per user per 15 min (429 -> "You're sending messages too quickly");
login/register 30 attempts per IP per 15 min.

---

## 3. Demo accounts

All accounts use password `password123`.

| Email | Name | Role | Department |
|---|---|---|---|
| requester@demo.com | Ravi Requester | REQUESTER | Engineering |
| sahil@demo.com | Sahil Jain | REQUESTER | Engineering |
| ananya@demo.com | Ananya Iyer | REQUESTER | Sales |
| neha@demo.com | Neha Kapoor | REQUESTER | Sales |
| karan@demo.com | Karan Verma | REQUESTER | HR |
| meera@demo.com | Meera Nair | REQUESTER | Marketing |
| divya@demo.com | Divya Rao | REQUESTER | Operations |
| approver@demo.com | Priya Approver | APPROVER | Management |
| approver2@demo.com | Arjun Approver | APPROVER | Finance |
| admin@demo.com | Ada Admin | ADMIN | IT |

Navigation (left rail): Dashboard, Requests, New Request, Approvals (APPROVER+ADMIN), Travel,
Reimbursements, Notifications, Admin (ADMIN only). Wrong-role URLs render "Access denied".

---

## 4. Walkthrough A - Requester (Ravi)

1. Log in as `requester@demo.com`. Land on the Dashboard: stat cards (Total / Pending /
   Approved / Rejected), period filter (All time / Last 30 days / Last 90 days / Last 6 months),
   "Spend by department", and "Monthly company versus employee paid spend".
2. Open the chat assistant and click the first suggestion chip. A parsed card appears with
   Type / Amount / Department / Quantity / Deadline and matched-token chips. Click Submit,
   confirm, and the request is created as PENDING.
   - Routing (verified): ₹4,00,000 MATERIAL matches template "Material - 2-step" ->
     step 1 Priya, step 2 Arjun. The request detail shows "Routed via: Material - 2-step".
   - Amount bands matter: <= ₹85,000 MATERIAL goes to 1-step "Material - Low Value" (Priya
     only); ₹2,000,000+ goes to "Material - High Value". The README's 60-second demo text
     ("around 6000 INR") actually routes to the 1-step template - use the chip text above to
     show the 2-step chain.
   - Budget gate: Engineering's December spend is ~₹51.7L of its ₹80L limit (65%), so +₹4L
     passes clean. Over 80% of the monthly limit shows an amber warning banner; over 100% is a
     hard block (422). A ₹4,00,000 Marketing request, for example, would push Marketing's
     December total (~₹9.2L of ₹16L) toward the 80% band.
3. Duplicate detection: submit a near-identical request again (same creator, amount within 1%,
   similar title) and the form shows "Possible duplicate request detected" with matched tokens.
4. Manual path: New Request -> describe in plain language -> "Analyze with AI" fills the form
   -> "Save as draft" or "Submit for approval". Optional project code feeds project rollups.
5. Travel: Travel page -> new trip. Domestic trips are one click; international trips require
   a passport number ("Passport number is required for international trips.") and a visa flag.
   Submit creates a TRAVEL request routed via "Travel - 1-step" (Priya).
6. Lifecycle as owner: on the request detail page you can Edit (draft, or pending while no step
   has been decided), Cancel request, add comments, and upload receipts. Approvers and the
   requester all see the comment thread (e.g., the Grafana Cloud request has 3 comments).

---

## 5. Walkthrough B - Approver (Priya, then Arjun)

1. Log in as `approver@demo.com`. Open Approvals. Saved views: All / Awaiting me / High value
   (high value = ₹200,000+). Sorts: Newest first / Oldest first / Amount: high to low / low to
   high. Search filters by title. Priya currently has 30 pending steps; Arjun has 22.
2. SLA and overdue: the first step of every chain gets a 48-hour deadline; each next step gets
   its own 48h deadline when reached. Overdue steps show a red "Overdue · Due <date>" badge.
   Three seeded steps are overdue right now: "[Demo] Onboarding kit laptops and badges"
   (Priya, due 2026-12-18), "[Demo] ZoomInfo enterprise subscription" (Priya, due
   2026-12-20), "[Demo] Dell XPS 15 developer laptops" step 2 (Arjun, due 2026-12-19).
   A background job (every 15 min) notifies approvers about steps overdue by more than 24h -
   three "Approval overdue" notifications exist from today's run.
3. Approve chain: open "[Demo] MacBook Pro M4 replacements" (₹396,000, 2-step). Click Approve,
   optionally add a comment. The chain advances to step 2 and Arjun is notified
   ("<Priya> approved a step of ... - your approval is step 2"). Log in as
   `approver2@demo.com`, approve step 2, and the request becomes APPROVED; Ravi gets a
   "Request approved" notification. Admin can then mark it PAID.
4. Rejection: a seeded example is "[Demo] React workshop facilitator" (₹120,000), rejected by
   Priya on 2026-12-12 with comment "Not this quarter - resubmit as a two-team pilot with a
   clearer adoption goal." Remaining steps are marked SKIPPED and the requester is notified.
5. Quorum (two-approver steps): "[Demo] NAS build for the media team" (MISC ₹680,000) uses
   template "[Demo] Misc - Quorum High Value" (quorum 2, band ₹500,000-₹1,000,000). Step 1
   shows a "1 of 2 approvals" pill - Priya's approval was recorded on 2026-12-14 but the step
   stays PENDING until a second distinct approval arrives.
   - If Priya clicks Approve again she gets 409 "You have already decided on this step"
     (a good guard demo).
   - A quorum step is completed when a second approver decides. Server-side, ADMIN users may
     decide the current step even when not assigned; note the UI only renders Approve/Reject
     for the assigned approver, so completing the quorum today means an admin API call
     (`POST /api/requests/:id/approve` with the admin token). After that, step 2 (Arjun, now
     with a fresh 48h SLA) can be approved through the UI like any other step.
   - Rejection on a quorum step rejects immediately, same as single-approver steps.
   - Quorum is template-level and API-configurable (`PATCH /api/admin/templates/:id` with
     `{"quorum": 2}`); the admin UI displays templates but has no quorum control.
6. Bulk decisions: tick the checkboxes on approval cards and decide in bulk (approve/reject
   with one shared comment); quorum-pending results are reported per request.
7. Notifications bell: unread counts per type (APPROVAL_REQUIRED, APPROVED, REJECTED, PAID,
   CANCELLED, REIMBURSEMENT_SUBMITTED, REIMBURSEMENT_APPROVED, sla.reminder). Mark read or
   mark all read.

---

## 6. Walkthrough C - Admin (Ada)

1. Log in as `admin@demo.com`. Admin page tabs: Users / Approval templates / Budget policies /
   Projects / Exchange rates.
2. Mark as paid: open any APPROVED request (e.g., finish the MacBook chain above) and click
   "Mark as paid" (ADMIN only; the API returns 409 unless the request is APPROVED). Seeded
   PAID examples: "[Demo] SSL wildcard certificate renewal" (₹118,000), "[Demo] Figma
   organization seats" (₹96,000).
3. Approval templates: the list shows each template's steps and approvers. "New template"
   takes name, request type (MATERIAL/SERVICE/TRAVEL/MISC), optional min/max INR band, and
   approver checkboxes - approvers become sequential steps (1 per approver, up to 10). Creating
   or updating records a PolicyVersion snapshot and an audit entry; overlapping amount bands
   produce a warning. "Edit fields" / "Save fields" manages dynamic form fields - see
   "[Demo] SaaS India campaign bundle", which carries form responses
   `{project_code: "PRJ-GROWTH", urgency: "Medium"}` from the "[Demo] Service - Growth
   (form fields)" template.
4. Budget policies: six department limits (verified): Engineering ₹80,00,000; Finance
   ₹12,00,000; HR ₹12,00,000; Marketing ₹16,00,000; Operations ₹25,00,000; Sales ₹20,00,000.
   Note: the policy history modal will be empty - PolicyVersion rows exist only for approval
   templates (4 seeded), not budget policies.
5. Projects: six project budgets (PRJ-GROWTH ₹8L, PRJ-INFRA ₹20L, PRJ-MOBILE ₹12L, PRJ-OPS
   ₹10L, PRJ-PLATFORM ₹3.5L, PRJ-WEB ₹16L). These double as the project registry served by
   `GET /api/projects`. Project-level budget example: "PRJ-PLATFORM capacity top-up" carries
   the warning "This request puts project PRJ-PLATFORM at 85% of its monthly budget limit."
6. Exchange rates: nine currencies converted to INR (USD 92.4984, EUR 98.8435, GBP 118.0498,
   SGD 70.9824, AED 25.1845, AUD 59.9988, CAD 64.1108, JPY 0.5714, INR 1.0 - values as of
   2026-12-22 10:22 UTC). "Sync live rates" syncs manually; a background FX sync job also runs
   (rates carry `source: api` and refresh periodically). Stored conversions keep the rate at
   submission time: e.g., the Dubai trip EUR 8,204.80 -> ₹739,170.43 (REJECTED), Hyderabad
   SGD 9,497.20 -> ₹616,748.17 (APPROVED).
7. Hard block demo: submit a request that pushes its department's monthly total over the limit
   and creation is rejected with 422. (An `budgetOverride` + reason >= 10 chars escape hatch
   exists in the API but is never sent by the UI.)
8. Users: change roles (audited as `admin.user.role_changed`). Promoting a requester to
   APPROVER/ADMIN makes them eligible as template approvers.

---

## 7. Demo data map

Totals (verified 2026-12-22): 118 purchase requests (10 DRAFT, 37 PENDING, 30 APPROVED,
15 REJECTED, 23 PAID, 3 CANCELLED), of which 26 are `[Demo]`-prefixed; 21 travel requests;
7 reimbursements; 16 receipts (all attached to reimbursement claims); 189 notifications
(37 read); 12 approval templates; 6 budget policies; 6 project budgets; 9 FX rates.

`[Demo]` requests by status:

- PENDING (13): AWS reserved instances top-up (SERVICE ₹7.8L), NAS build for the media team
  (MISC ₹6.8L, quorum), Dell XPS 15 developer laptops (MATERIAL ₹4.86L, step 2 overdue),
  MacBook Pro M4 replacements (MATERIAL ₹3.96L), Annual penetration test (SERVICE ₹3.4L,
  security-review template: Arjun then Priya), ZoomInfo enterprise subscription (₹3.12L,
  overdue), Brand refresh agency retainer (₹2.95L), Salesloft conversation intelligence
  (₹2.85L), SaaS India campaign bundle (₹2.5L, dynamic form fields), HubSpot Marketing Hub
  renewal (₹2.4L), Onboarding kit laptops and badges (MATERIAL ₹2.14L, overdue), Ergonomic
  assessment and chairs (MATERIAL ₹1.65L), HRIS annual license (₹1.01L).
- APPROVED (9): Pipeline analysis consultant (₹4.5L), Grafana Cloud observability plan
  (₹4.2L, 3 comments), Product launch video production (₹3.1L), Salesforce CRM add-on
  licenses (₹2.68L), Print fleet maintenance contract (₹2.05L), Engineering offsite venue
  deposit (₹1.8L), Security awareness training credits (₹1.05L), Bengaluru south zone roadmap
  trip (TRAVEL ₹60k), Mumbai client visit - pricing review (TRAVEL ₹55k).
- REJECTED (1): React workshop facilitator (MISC ₹1.2L, with rejection comment).
- PAID (2): SSL wildcard certificate renewal (₹1.18L), Figma organization seats (₹96k).
- CANCELLED (1): Fleet telematics renewal (MISC ₹2.4L).

Caveats (verified - do not overclaim on stage):

- All `[Demo]` requests have NULL deadline, quantity, and projectId. Only the SaaS India
  campaign bundle has form responses.
- Travel demo rows: Mumbai client visit (Pune->Mumbai, domestic, 2026-12-01..03, 1 traveler,
  ₹55,000, APPROVED), Bengaluru roadmap trip (2026-12-10..12, ₹60,000, APPROVED), Ergonomic
  assessment (Chennai intra-city, 2026-12-16, 2 travelers, ₹3,500, PENDING). Only the
  non-demo "Team offsite - Singapore" (PAID) carries a passport number and visa flag.
- Reimbursements: Neha has a SUBMITTED ₹28,600 Mumbai claim (IndiGo ₹6,400 FLIGHT + ITC
  Windsor ₹18,000 HOTEL + Bombay Adda ₹4,200 FOOD) and an APPROVED ₹30,500 Bengaluru claim
  (IndiGo ₹8,900 + Grand Mercantile ₹21,600, OCR done). Divya has a SUBMITTED ₹1,65,000
  ErgoWorks claim. Meera has two APPROVED claims (₹40,693.70 with 3 receipts; ₹2,89,494.48
  with 2). Ravi has an APPROVED ₹9,421.99 travel claim.
- Duplicate receipts: zero pairs exist in the seeded data (the two ₹144,747.24 Singapore
  receipts have different vendors, so they are not flagged). To demo, upload two receipts with
  the same vendor, amounts within ₹0.005, and dates within 48 hours - the duplicate scan runs
  on submission.
- Budget warnings (7, all non-demo): six "Exceeds 80% of monthly department budget" (Video
  Production - Q3 Campaign PENDING ₹1.3L; Team offsite - Singapore PAID; Cloudflare Business
  Plan PAID; Company Swag Refresh PAID; Top-of-Rack Network Switch DRAFT ₹8.2L; Salesforce
  Admin Support REJECTED) plus the PRJ-PLATFORM 85% project warning.
- December 2026 spend vs limits (PENDING+APPROVED+PAID): Engineering ₹51.7L/₹80L (65%),
  Finance ₹9.7L/₹12L (81% - already in the warning band), HR ₹4.6L/₹12L, Marketing ₹9.2L/₹16L,
  Operations ₹9.9L/₹25L, Sales ₹8.0L/₹20L.
- Audit log covers 14 action types (auth.login.succeeded/failed, request.created/cancelled/
  paid, approval.approved/rejected/advanced/quorum_pending/skipped, reimbursement.submitted/
  approved, admin.template.created/updated, admin.user.role_changed).
- Anomaly and duplicate flags are computed at submission time and not persisted (e.g., the
  ₹6.8L NAS request trips `high.value.single`, threshold ₹5,00,000).

---

## 8. Feature checklist

- AI intake: rule-based parser (type, department, amount/currency incl. lakh/crore/k
  shorthand, quantity, deadline, travel fields, confidence, matched tokens); LLM-swappable
  interface; optional free-form chat with 20-msg/15-min rate limit.
- Requests: 4 types (MATERIAL/SERVICE/TRAVEL/MISC), drafts, submit, owner edit/cancel,
  comments, timeline, receipt upload (max 5 files, JPEG/PNG/WEBP/PDF, OCR via tesseract.js),
  duplicate-request and duplicate-receipt detection.
- Budget and policy gates: per-department monthly limits, per-project budgets, >80% warning
  banner, >100% hard block (422), API-only override with reason, submission-time anomaly flags.
- Approvals: amount-banded templates, 1-10 sequential approvers, quorum 1 or 2, 48h SLA per
  step with overdue badges, 15-min reminder job for >24h overdue, bulk decide, reject skips
  remaining steps, admin fallback routing when no template matches.
- Travel: domestic/international, passport + visa validation, travelers, date range, estimated
  cost with FX conversion.
- Reimbursements: claims with receipts, OCR extraction, duplicate scan, approver decisions.
- Multi-currency: 9 currencies to INR, rate + converted amount stored per record, background
  sync job plus manual "Sync live rates".
- Dashboard: stat cards, period filters, spend by department, monthly company vs employee
  paid spend, rollup API.
- Exports: Excel and PDF of the filtered request list.
- Notifications: 8 types, per-user unread counts, mark read / mark all read.
- Admin: user roles, templates with dynamic form fields and overlap warnings, policy-version
  snapshots, budget policies, project budgets, exchange rates.
- Auth and platform: JWT access + refresh tokens, bcrypt, role-guarded routes, login/register
  rate limits, audit log, dark mode, 353 server unit tests + 20 Playwright E2E tests.

---

## 9. Troubleshooting and known limits

- Free-form chat says "assistant unavailable": the `LLM_API_KEY` in `server/.env` is missing or
  the endpoint is down. Chips, "File a request", and the New Request "Analyze with AI"
  button all still work. Fix: set a valid `LLM_API_KEY` in `server/.env`, restart the API.
- Login returns 429 "Too many attempts, try again later": 30 attempts per IP per 15 min,
  including failures. Wait for the window to reset.
- Test artifacts in queues: E2E runs left ~12 "E2E laptop/monitor/draft" requests, an "E2E
  probe", three "Smoke ..." requests, two "Smoke ..." templates, and a ₹250.75 admin
  reimbursement. `npm run seed:demo` does not remove them (only `[Demo]`-prefixed rows);
  filter them out with the Approvals search box or delete them manually.
- Quorum cannot be completed through the UI alone (section 5.5): the second approval must come
  from a different user, and the UI only offers the button to the assigned approver. Use the
  admin API call, or re-assign steps via a template with two approvers on separate steps.
- Budget policy history modal is empty: PolicyVersion snapshots exist only for approval
  templates. Not a bug to fix on stage - just know why.
- README mismatch: the 60-second demo claims a ₹6,000 laptop request runs a "2-step Material
  chain", but current templates route <= ₹85,000 MATERIAL to the 1-step "Material - Low
  Value". Use the ₹4,00,000 chip text for the 2-step story.
- psql is not on PATH. Use `& "C:\Program Files\PostgreSQL\18\bin\psql.exe"` with
  `$env:PGPASSWORD`; put SQL in a file and pass `-f` (inline `-c` quoting gets mangled by
  PowerShell).
- Ports: API `:4000` (override with `PORT`), client `:5173`. If the client shows stale UI,
  hard-refresh or restart Vite.
- Full data reset: `npx prisma migrate reset` then `npm run db:seed`, `npm run db:seed:demo`
  and `npm run seed:demo` (this wipes everything, including non-demo data).