---
id: APR-057
title: Owner P5a D1/D2 approval and gated Production Planning implementation scope
phase: 12-implementation-planning
status: approved
version: 1.0.0
owners: [project-sponsor]
depends_on: [PLAN-P5A-DELIVERY-001, APR-056, APR-025, ADR-0020, GOV-CODEX-CONTEXT-001, PLAN-DEV-WORKFLOW-001]
last_reviewed: 2026-11-16
approval: Actual Owner OWNER DIRECTIVE - P5a D1/D2 APPROVAL in this conversation
---

# P5a D1/D2 approved; execution separately gated

The actual Owner approved D1 and D2 in OWNER DIRECTIVE - P5a D1/D2 APPROVAL.
This records that human decision only. Protected-control changes and product
execution are not authorized by that decision.

Approved design: the P5a discovery report immediately preceding that directive,
identified here as P5a-discovery-r1 and preserved without semantic change in
[P5a delivery](../../12-implementation-planning/P5A_PRODUCTION_PLANNING_DELIVERY.md).
This revision label identifies the approved chat report; it does not invent an
additional decision. The Git commit below is the inspected SOURCE baseline,
not a claim that the chat design or this approval record was committed there.

**D1 APPROVED; D2 APPROVED. PRODUCT EXECUTION BLOCKED until the Owner separately
approves the exact final reconciliation and bounded implementation execution,
the matching controls are applied, and validation passes. NOT IMPLEMENTED,
VERIFIED, SOFTWARE ACCEPTED OR DEPLOYED.**

## D1 approved surface

Personal current exact-customer ACT-PLAN only. Reuse these eight unchanged v1
commands: DraftProductionOrder, PlanProductionOrder, ReleaseProductionOrder,
PlanMaterialAllocation, AssignMaterialAllocation, IssueAllocatedMaterial,
ReleaseMaterialAllocation and RecordStationReferral.

Approve six narrow read routes under /ui-api/production/v1/: customers/query,
demand/query, demand/detail, orders/query, orders/detail and materials/query;
commands is a closed adapter for the eight commands, not a ninth business command.
Use the existing Persian RTL shell and public Identity/Sales/Inventory/Production
owner ports, strict envelopes, exact kg, audit and durable idempotency.

Route cardinality is 1-16 operations with unique UUIDs, accepted Station enums,
fresh operation UUIDs on revision and immutable released routes. Repeated Stations
are allowed. MAKE includes CONFIRMED and IN_PRODUCTION demand.

The Owner acknowledges: release applies the server-current route without expected
route-version protection; there is no remaining-production-demand calculation or
one-Production-order-per-Sales-item constraint; assignment is nonexclusive and
does not reserve stock; issue restricts the whole physical Unit even when planned
kg is smaller and does not post consumed quantity; issued allocation cannot be
reversed by the unissued-release command; referral records adjacent-route evidence
without completion, personnel assignment or stock movement.

Disclose these limits at the relevant decision. Show existing associated orders;
do not invent quantity caps, matching/conversion rules or automatic substitutions.
Retain scoped filtering before paging, coherent bounded read snapshots, fresh
authority on success/private errors, signed session/scope/filter-bound cursors,
minimal DTOs and nondisclosing missing/foreign-ID behavior. Referral readback has
a 1024-fact ceiling plus sentinel and at most 15 latest current-edge receipts;
overflow/inconsistency is unavailable, never partial actionable evidence.

Persist an independently namespaced encrypted exact intent before sending.
Unavailable/lost responses remain uncertain; recover the identical envelope/key
under current authority. Readback alone cannot resolve uncertainty. Interlocks
cover all workspaces in the same tab; cross-tab session changes fence stale
sessions, while server authorization/locks/idempotency govern competing tabs.

## D2 approved verification

Require pinned Windows checks, isolated real PostgreSQL with approved restricted
roles, actual Chromium E2E, accessibility/reflow, authorization/customer-isolation,
release/replan and competing allocation/issue races, rollback/audit/outcome failure,
lost responses/uncertain COMMIT/same-key recovery, and relevant P4a-P4d regressions.
Complete the full applicable final root gate and build. Preserve independent
Engineering/API, Security, Database and QA/UX implementation review; close all
required findings before requesting acceptance. Design review is not executed
implementation evidence; local checks are not hosted CI.

The approved synthetic profile is a five-minute writer-only baseline followed by
five-minute normal/peak windows at 20/40 complete read-only lookups per minute.
Use 20 sessions: 19 HTTP plus one actual Chromium, with 5/10 browser journeys
included in the respective 100/200 totals. Each window schedules each of the
eight managerial commands once/minute and Sales, Receiving, reservation request,
reservation activation and Dispatch twice/minute each on independent valid fixtures.

Separately test 20000 Production orders, 2000 per each of ten customers, and 20000
allocations including 10000 under one selected order; use deterministic distribution,
interleaved foreign rows, 1/4/16-operation routes and 30 additional lookups. Include
separate 1024/1025-referral boundary fixtures.

API reads/command adapters: p95 <=2s, p99 <=4s. Browser views/complete lookup:
p95 <=3s, p99 <=6s. Existing background-writer absolute budgets remain binding.
Zero correctness/isolation failures. Retain raw samples, plans, actual pacing,
concurrency/waits, counts, failures and small-sample tail limitations. No pooled
history results, factory-capacity claim, silent threshold change or relative waiver.
Existing indexes first; any required index/migration/architecture/dependency change
requires separate evidence-backed Owner approval.

## Exclusions and activation

No P5b execution/completion, P5c genealogy, Coil-to-Sheet/material conversion,
personnel/shared Station accounts, new Production commands/rules, correction/rework,
issued-material reversal, migrations/indexes/dependencies, deployment/pilot/UAT,
production-data operations, remote push/release or history rewrite.

APR-000 through APR-056 remain unchanged. P4d remains software accepted under
APR-056 and NOT DEPLOYED. P4a's deployment gate remains OPEN. Existing production
posting/lineage and customer isolation invariants are preserved.

Stages A/B documentation preparation and Stage C final control/execution authority
are separate Owner decisions recorded in P5a delivery only when actually issued.
This record grants neither stage by itself. Do not borrow P4d execution authority,
change hooks or activate a mismatched gate/unlock. Ordinary implementation fixes
remain within subsequently approved exact scope; additional paths/commands or
excluded changes require separate authority. No agent Git-write grant is proposed;
local commits remain Owner-executed after the applicable acceptance/final-diff gate.

## Authorization manifest fields

- Gate result: APPROVED
- Explicit approver: Actual Project Owner, OWNER DIRECTIVE - P5a D1/D2 APPROVAL; protected reconciliation and implementation execution separately pending
- Git commit: `e49313669d13b636d86a4b57d41926ccc401e81b`

These fields record approved D1/D2 against the inspected source baseline. They
do not record approval of any protected-control reconciliation or product execution.
