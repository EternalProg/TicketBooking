# Test Evidence — Phase 8 backend freeze

Date: 2026-10-08. Source of truth for the academic defense: what ran, where, and with what numbers.
Unit tests use in-memory fakes (`src/__tests__/unit/setup.ts`); integration tests use real
services against a MySQL `_test` database + real Redis (CI/Docker only).

## Gates (all green where runnable in this sandbox)

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npm run typecheck` | PASS (0 errors) |
| Lint | `npm run lint` | PASS (0 errors, 13 pre-existing warnings in unrelated files) |
| Unit | `npm test` | PASS — 16 files, 282 tests |
| Coverage | `npm run test:coverage` | PASS — same 282 tests; see numbers below |
| Integration | `npm run test:integration` | NOT RUN in sandbox (no MySQL/Redis/`.env.test`); written CI-compatible, runs in CI per `.github/workflows/ci.yml` |

Note: unit runs in this sandbox require the same env vars CI provides at job level, e.g.
`DATABASE_URL=mysql://…/ticket_booking_test REDIS_URL=redis://localhost:6379
JWT_ACCESS_SECRET=… JWT_REFRESH_SECRET=… npm test`.
Without them, 10 test files abort in `src/config/env.ts` (`process.exit(1)`) — a pre-existing
sandbox condition, not a code failure: with the vars set, all 16 files / 282 tests pass.

## Coverage (`npm run test:coverage`, v8)

Overall: **Statements 92.93% (684/736) · Branches 83.54% (264/316) ·
Functions 95.27% (141/148) · Lines 93.22% (661/709)**.

Per-module highlights (Lines %):

| Module | Lines | Notes |
|--------|-------|-------|
| events | 98.3 | controller 97.4, service 98.3 |
| auth | 96.7 | service 97.4 |
| recommendations | 92.1 | strategies 95.8, service 90.7 |
| categories | 90.4 | service 92.9 |
| admin | 89.0 | service 86.2 (untested: exotic date-range branches) |
| middleware | 92.3 | |
| plugins | 77.8 | rate-limit largely untested (40% stmts) |
| lib | 64.3 | `prisma.ts` 0% by design (real client never touched by fakes) |

## Section 13 core-test mapping (IMPLEMENTATION_PLAN.md §13, items 1–10)

| # | Requirement | Test name → file:line |
|---|-------------|----------------------|
| 1 | Book available future published event, decrement capacity | "should create a booking and decrement available tickets" → `src/__tests__/unit/bookings.unit.test.ts:6` |
| 2 | Reject quantity > availability (409) | "should reject oversell with 409" → `src/__tests__/unit/bookings.unit.test.ts:48` (service-level: `src/__tests__/unit/bookings.service.test.ts:186`) |
| 3 | Reject duplicate confirmed booking (409) | "should reject duplicate booking with 409" → `src/__tests__/unit/bookings.unit.test.ts:27` (service-level: `src/__tests__/unit/bookings.service.test.ts:203`) |
| 4 | Reactivate cancelled booking, decrement full new quantity | "should reactivate cancelled booking and decrement the FULL new quantity" → `src/__tests__/unit/bookings.service.test.ts:280` |
| 5 | Cancel >24h before start, restore capacity | "should cancel and return tickets" → `src/__tests__/unit/bookings.service.test.ts:369`; boundary "should allow cancel more than 24h before the event" → `src/__tests__/unit/bookings.service.test.ts:387` |
| 6 | Reject cancel within 24h (409 BOOKING_CANCEL_WINDOW_CLOSED) | "should reject cancel within 24h of the event with 409 and stable code" → `src/__tests__/unit/bookings.service.test.ts:403` |
| 7 | Reject booking past / DRAFT / CANCELLED / sold-out events | past → `src/__tests__/unit/bookings.service.test.ts:260`; DRAFT → `src/__tests__/unit/bookings.unit.test.ts:106`; CANCELLED → `src/__tests__/unit/bookings.unit.test.ts:121`; sold-out ≡ zero-availability case of #2 |
| 8 | Reject admin capacity reduction below sold tickets | "should reject capacity reduction below sold tickets with 409 and stable code" → `src/__tests__/unit/events.service.test.ts:488` |
| 9 | Deterministic search/category/date/price/sort/pagination slice | "should combine search, price, availability, and sort" → `src/__tests__/unit/events.unit.test.ts:323` (+ category slug/ID tests at `:26`, `:38`) |
| 10 | Exact recommendation score/components, Ukrainian reasons | "matches the hand-computed total score of 0.59" → `src/__tests__/unit/recommendation.test.ts:77`; "emits 1-3 Ukrainian reasons ordered by signal" → `src/__tests__/unit/recommendation.test.ts:128` |
| 11–12 | Cold-start fallback; negative validation matrix | "cold-start returns popularity strategy with scored, explained items" → `src/__tests__/unit/recommendations.unit.test.ts:41`; validation matrix spread across `events.unit.test.ts` (400/401/403/404/409 cases) |

Phase 8 additions: "should exclude PUBLISHED past events from the public list"
→ `src/__tests__/unit/events.unit.test.ts:108`; "should default to ascending order when order
is omitted" → `src/__tests__/unit/events.unit.test.ts:261`; extended POST-201 assertions
(soldTickets/occupancy) in "should create event as admin and return 201" → `:390`.

## Integration coverage (Phase 8, `src/__tests__/integration/app.integration.test.ts`)

Pre-existing (ran in CI, not in sandbox): health, register+login, logout blacklist,
admin event create+update, booking create+cancel.

Added (written CI-compatible against existing `setup.ts` helpers; **written-only in sandbox**,
NOT executed — no MySQL/Redis reachable, no `.env.test`):

- "should decrement capacity on booking and restore it on cancel" (create → GET availableTickets −2 → cancel → GET restored)
- "should reject a duplicate confirmed booking with 409"
- "should hide DRAFT events from the public list but show them to admins"
- "should keep admin summary totals consistent after a booking" (confirmedBookings 1, ticketsSold 2, totalRevenue 100)
- "should reflect an interest update in recommendations strategy" (popularity → personalized)

Correctness cross-checks done without a live DB: route paths/methods/payloads match the
real route registrations; `setInterests` invalidates the recommendations cache and
booking create/cancel invalidate the event cache (`src/observers/booking.observer.ts`), so the
read-after-write assertions are not stale; summary arithmetic matches
`PrismaReportRepository` (`Number()` conversions, CONFIRMED-only revenue).

## Swagger audit

Every `/api/*` route declares `tags` + `description` + success `response` schema
(verified by injecting the built app and walking `app.swagger().paths`; the only untagged
route is the infra `GET /health` probe, intentionally undocumented).
Phase 8 fixes: `PUT /api/events/:id` → 200 `eventResponseSchema`;
`DELETE /api/events/:id` and `DELETE /api/categories/:id` → 200 `{ message: string }`
(same inline shape as the existing logout response).
