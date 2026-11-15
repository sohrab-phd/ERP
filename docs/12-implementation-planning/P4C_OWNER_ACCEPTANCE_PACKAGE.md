---
id: IMPL-P4C-ACCEPTANCE-001
title: P4c Reservation UI Owner software acceptance package
phase: 12-implementation-planning
status: approved
version: 1.0.0
owners: [delivery-lead, chief-solution-architect, security-architect]
depends_on: [APR-054, APR-053, IMPL-P4C-001, PLAN-P4C-IMPLEMENTATION-001, PLAN-P4C-READINESS-001, APR-052, APR-051, APR-049]
last_reviewed: 2026-11-15
approval: APR-054
---

# P4c SOFTWARE ACCEPTED BY OWNER — NOT DEPLOYED

[APR-054](../00-governance/approved-baselines/APR-054-p4c-owner-software-acceptance.md)
records the actual Owner's formal2026-11-15software acceptance, limited to APR-053.
Accepted product: `ef4314123a7c2501c086a4a0aef5dedf597f3463`.
Accepted documentation/control closure: `98e610a2fcacab90f3a5695464c191a8706e8598`.
Full root verification, expanded browser proof, D7 and independent reviews remain
as recorded below; this acceptance closure does not rerun them. The Owner accepts
the bounded operational limitations without resolving them or authorizing deployment.

Authority is [APR-053](../00-governance/approved-baselines/APR-053-p4c-reservation-ui-implementation-authorization.md)
at reviewed design `797e8c03feb3a995085e6ef17c0e1fd0c52336ed`; governance preparation
commit `bacd64a8bbcd86e45ccf5b5ceedb51b9f1982a1c` precedes implementation.
The actual2026-11-09 Owner reply separately authorized
[bounded gate reconciliation](P4C_GATE_RECONCILIATION_PROPOSAL.md). Historical
APRs and accepted migrations remain unchanged. The
[implementation record](P4C_IMPLEMENTATION_STATUS.md) owns delivered source and
verification details; the [plan](P4C_IMPLEMENTATION_PLAN.md) fixes test boundaries.

## Bounded software behavior

Personally authorized exact-customer ACT-SALES users discover reservations, inspect
immutable lifecycle evidence, open confirmed STOCK demand and select only original
recorded Units. New UI requests use the complete observed eligible whole-kg Unit,
with a distinct informed confirmation. Activation requires a separate confirmation.
The fixed adapter reuses RequestReservation and ActivateReservation unchanged;
Sales confirmation/selection and REQUESTED intent are never presented as allocation.

Four new read routes and one command route under the existing `/ui-api` boundary
implement the approved `/reservations/v1/...` contracts. Existing P4b customer/
order/assessment discovery is reused. No Warehouse Reservation browsing, expanded
Sales grants, command semantics, Shipping/Production action, money, cancellation,
release, repair, expiry, top-up or splitting is added. Accepted bearer Warehouse
activation remains unchanged. Read-only owner snapshots, current post-snapshot
authority, minimal DTOs, scoped cursors, exact quantities, session fences and
isolated encrypted same-key recovery/interlock remain mandatory.

## Prominent irreversible limits — Owner acknowledged, not resolved

- REQUESTED persists and consumes line request capacity without reserving stock.
- No implemented edit/cancel/transfer/expiry can undo that intent. Rejected
  activation may leave a permanently blocked request still consuming capacity.
- A partial ACTIVE claim excludes another active claim on the Unit despite
  leftover kg. Current Shipping requires the claim to match the whole current
  Unit quantity; partial stock is not necessarily shippable.
- Fractional or oversized Units can be ineligible for new whole-Unit entry;
  no rounding, replacement beyond original selections, split or repair is offered.
- Availability is an observation, not priority or activation guarantee. Each
  Unit request/activation commits independently; no multi-Unit batch rollback.
- Closing local recovery does not cancel a server operation. An accepted replay
  receipt is historical; current lifecycle must be read again and may be CONSUMED.

These constraints must be demonstrated with factory users during future UAT,
including blocked intent handling, partial legacy stock, correct physical Unit
identification and handoff to existing operational support. No pilot/UAT or repair
policy is fabricated by engineering verification.

## Current evidence and remaining gates

| Area | Actual current result |
| --- | --- |
| Focused correctness |117PASS,0fail/skip on real PostgreSQL18.6 and pinned Windows Node24.21/npm11.19; includes three new snapshot/drift/cap probes and storage/UI regressions. |
| Actual Chromium |24PASS on real backend/PG, including all original21checks plus native Sales-to-Reservation/no-allocation, Receiving canonical same-key recovery with one stock effect, Inventory Unit/Lot/Back exact-value/focus navigation. Five fresh matching command completion proofs, keyboard/validation focus, scoped recovery, account/role/session races and375px/400% workspace evidence. Independent QA review PASS; no clipping blocker; successful task cleanup and initial stopped cluster restored. |
| Full acceptance |PASS: build, frozen-runtime checks, formatting, lint, module boundaries, type checking,311unit/component and437PostgreSQL integration tests; zero failures/cancellations/skips/todos. All43registered PG files, no filter/exclusion; initial stopped cluster restored. Two earlier test-only ESLint/formatting failures remain retained. |
| D7 performance |PASS on final frozen C run: valid three300s windows plus90s history,100/200logical lookups including5/10actual Chromium;20,000synthetic history across10customers/30extra HTTP lookups.1545successful server/owner records,75browser measurements, zero errors/budget failures, cleanup/restoration true. Worst server read p95=62.522ms/p99=159.246ms; Reservation command453.537ms; complete browser lookup1858.206ms. Both earlier failed attempts remain retained. |
| Independent reviews |FINAL engineering/API, security, database/D6/D7 and QA/UX PASS; all required findings CLOSED. Independently recomputed raw quantiles/pacing and all68final hashes; no blocking/required/high/critical finding remains. |

The approved targets are server read and Reservation command p95≤2s/p99≤4s,
browser read/navigation journey p95≤3s/p99≤6s, zero correctness failures and
investigation of material contention/read waits. No relative-percentage writer
threshold or inherited P4b waiver applies. The fixed synthetic profile uses up to
20sessions (19HTTP+one actual Chromium),20/40staggered lookups/minute, same-schema
low-rate writers and one bounded20,000-request history case. Report each route/
command/view separately; browser n5/10 and command n10/window make p99 an observed
maximum with limited tail confidence, not a population SLA.

## Failure retention and evidence availability

The earlier108focused pass, subsequent test-helper TypeScript failure and corrected
117pass are separate overlapping runs. Source review found storage publish-order
and UI filter/rejection defects; corrections have targeted executed regressions.
Static acceptance attempts found test-only lint/formatting errors before regression
execution. Browser-tool attempts exposed selector/wire-field assumptions, fixture
cleanup, keyboard-event metadata and logout/login synchronization errors. The
18-pass run and all prior failed helper runs remain retained before the expanded
21-pass result. None is erased or relabelled as an initial all-pass result. These
overlapping runs are not additive. Final records attribute each correction/run.

The first D7 attempt is also retained as invalid/failed evidence. The baseline
scheduled300s but ran613.451s; after a519.935s observation gap,30remaining writers
started in roughly41ms. Normal-phase browser failures report a closed Chromium
debugger. On-time HTTP samples do not replace missing UI proof. A scheduling
validity guard and explicit planned/actual start records are required before the
same approved protocol can be repeated. This is test-runner correction, not a
new workload, latency target, relative-writer waiver or product optimization.
The corrected-runner pre-browser attempt also caught a cleanup-block lint error;
it was corrected before browser execution. The expanded browser attempt passed
the native Sales-to-Reservation flow, then exposed a missing synthetic receiving
station in the test fixture. The actual Receiving UI correctly withheld its form;
the fixture must supply the same explicit test station as prior accepted browser
fixtures. These attempts remain retained; no product configuration is changed.
The fixture also needed its existing real-command COIL catalogue seed and an
exact server-backed option wait. A later old browser assertion raced asynchronous
command encryption/dispatch; it now waits for a fresh matching actual response,
cleared pending state and canonical accepted detail. The corrected24-check run
passes. Prior21and partial expanded results remain separately retained, not added
to24. Only four test/tool files differ from the full311/437snapshot; product and
registered PG test sources remain unchanged. QA reviewed the optional test-station
passthrough and found build/typecheck plus native browser proof sufficient.
The second D7 attempt's baseline was valid300.013s (all45writers, no reads,
max14.3ms start lateness), then stopped on two browser errors and query400.
Expired setup cursor is a source-supported inference; the original400body was
not retained. Native Search now restarts traversal before the no-read baseline
and inside each measured list journey; both reads/time remain measured. Product
cursor lifetime, grants, workload rates and latency targets remain unchanged.
This performance-script-only change is snapshot C; B's24browser proof remains valid.

Complete local ignored receipts/logs are under `artifacts/tests/p4c-implementation/`:
`environment.json`, `focused.json`/`.log`, `acceptance.json`/`.log`,
`chromium.json`/`.log`, `performance.json`/`.log`, `raw-samples.json`,
`sql-plans.json`, `reviews.md`, `source-snapshot.json` and three RTL screenshots.
All listed final evidence is complete. Existing launcher and runner histories retain previous
failures inside the fixed receipt files/append-only logs. Ignored evidence is
local and is not promised to exist remotely after pushing source documentation.

## Preserved boundaries and final handoff target

P1/P2/P4a/P4b acceptance remains. P4a's pre-0019 migration-wide writer-overhead
deployment gate is OPEN. P4b APR-051/052 retains its documented relative-writer
exception, both runs and UNKNOWN root cause; no relative-only reinvestigation.
Operational environment/security, backup/restore, training and factory UAT gates
remain. No new migration/index/schema, hook/OS/service change, deployment, pilot,
push or P3/P4d/P5 implementation is authorized by software acceptance.

The delivered stop is **P4c SOFTWARE ACCEPTED BY OWNER — NOT DEPLOYED**.
Software acceptance is recorded; push, deployment/pilot, factory UAT and any P4d
authority remain separate and ungranted. Stop after documentation-only closure;
naming P4d as the next proposed UI capability does not start it.
