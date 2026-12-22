# NSPay - Short Demo Script (5-8 minutes, end to end)

All accounts use password `password123`. Full details in `DEMO.md`.

## Pre-flight (30 seconds)

1. API on `:4000`, client on `:5173` (or double-click `NSPay.bat`).
2. `LLM_API_KEY` set in `server/.env` and API restarted - otherwise free-form chat shows the
   "assistant unavailable" fallback (everything else still works).
3. Demo data seeded (`npm run db:seed`, `npm run db:seed:demo`, `npm run seed:demo` in `server/`).
4. Open two browser windows side by side - you will switch roles between acts. Log out
   (avatar menu) before logging in as the next person.

## Act 1 - Requester files a request (Ravi, `requester@demo.com`)

1. Log in -> Dashboard: stat cards, spend by department, period filters.
2. Open the chat assistant -> click the chip "5 laptops for Engineering around ₹4,00,000 by
   Feb 20" (or type any question if the LLM key is set - it answers with your real data).
3. Parsed card appears: Type / Amount / Department / Quantity / Deadline -> Submit.
4. Request is created as PENDING. Open it: lifecycle timeline, "Routed via: Material - 2-step",
   comment thread. Mention: budget gate checked at submission, anomaly scan ran.

## Act 2 - Approver works the queue (Priya, `approver@demo.com`)

1. Log in -> Approvals. Point out:
   - 3 OVERDUE items with red SLA badges ("[Demo] Onboarding kit laptops and badges",
     "[Demo] ZoomInfo enterprise subscription", "[Demo] Dell XPS 15 developer laptops").
   - Saved views (Awaiting me / High value) and amount sorting.
2. Open "[Demo] React workshop facilitator" (REJECTED) - show the rejection comment thread:
   "Not this quarter - resubmit as a two-team pilot...".
3. Open "[Demo] MacBook Pro M4 replacements" (₹3,96,000, 2-step) -> Approve with a comment.
   Chain advances to step 2; Arjun gets notified.

## Act 3 - Second approver completes the chain (Arjun, `approver2@demo.com`)

1. Log in -> the MacBook request is in his queue -> Approve step 2.
2. Request flips to APPROVED. Show the notification bell ("Request approved").

## Act 4 - Admin closes the loop (Ada, `admin@demo.com`)

1. Log in -> open the MacBook request -> "Mark as paid" (ADMIN only) -> status PAID.
2. Admin page -> Exchange rates -> "Sync live rates" (live API fetch, source badges,
   last-synced timestamp).
3. Approval templates -> "History" on any template -> version diff (what changed, when, by whom).
   One line: every policy change is snapshotted and audited.

## Act 5 - Optional wow moments (pick 1-2 if time allows)

- Quorum: "[Demo] NAS build for the media team" (₹6,80,000) shows a "1 of 2 approvals" pill -
  the step stays pending until a second distinct approver decides.
- Anomaly: "[Demo] AWS reserved instances top-up" (₹7,80,000) - high-value warning computed
  at submission.
- OCR: Reimbursements -> open a claim -> "Scan via OCR" on a receipt -> parsed vendor / amount /
  date -> Apply fields.

## 60-second version (if time is short)

Ravi files via chat chip -> Priya sees it in her queue with SLA badge and approves ->
Arjun approves step 2 -> Ada marks paid and shows live FX sync + policy history.
Four logins, one request, full lifecycle.

## Fallbacks

- LLM down / no key: use the suggestion chips and "File a request" - the rule-based intake
  path needs no API key.
- Login 429: rate limit is 30 attempts per IP per 15 min - wait or restart the API.
- Chat 429: 20 messages per user per 15 min.
- Stale UI: hard-refresh the client.
