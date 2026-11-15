---
id: APR-055
title: Owner D1/D2 approval and bounded P4d Dispatch UI implementation authorization
phase: 12-implementation-planning
status: approved
version: 1.0.0
owners: [project-sponsor]
depends_on: [PLAN-P4D-DELIVERY-001, APR-054, APR-024, ADR-0019, GOV-CODEX-CONTEXT-001, PLAN-DEV-WORKFLOW-001]
last_reviewed: 2026-11-15
approval: Actual Owner OWNER DECISION - P4d D1/D2 APPROVED in this conversation
---

# P4d implementation authorized - final protected reconciliation pending

The actual Owner's **OWNER DECISION - P4d D1/D2 APPROVED** formally approves the
bounded [P4d delivery design](../../12-implementation-planning/P4D_DISPATCH_DELIVERY.md)
at verified design commit `90eca1022fd2ed2ff329ff8ad552a5b966edc883`.
That commit contains exactly the efficiency policy, current phase, index and
P4d delivery document. This records the actual human decision, not agent approval.
APR-000 through APR-054 remain unchanged.

**D1 APPROVED; D2 APPROVED. IMPLEMENTATION AUTHORIZED IN BOUNDED SCOPE;
EXECUTION BLOCKED UNTIL SEPARATE FINAL PROTECTED-CONTROL RECONCILIATION IS
APPROVED, APPLIED AND VALIDATED. NOT IMPLEMENTED OR VERIFIED; OWNER SOFTWARE
ACCEPTANCE PENDING.**

## Actual Owner decisions

| Decision | Approved scope and binding conditions |
| --- | --- |
| D1 | Exactly seven scoped Shipping discovery/read routes and the fixed adapter for eight existing commands; native Persian RTL Dispatch workspace in the accepted shell; current personal exact-customer ACT-SHIP; narrow Identity/Sales/Inventory owner-read ports; exact whole-Unit/kg values; separate irreversible-operation confirmations; encrypted pending persistence, original same-key recovery, session fencing and existing cross-workspace write interlocks. Existing Shipping commands and transactions remain unchanged. |
| D2 | The delivery document's complete focused/final unit and real PostgreSQL, actual Chromium, security/isolation/session-race, concurrency/stock/duplicate-effect/rollback/audit/lost-COMMIT, P1/P2/P4a/P4b/P4c regression, build/static/applicable CI and independent Engineering/API, Security, Database and QA/UX implementation verification. Fix all required findings. Existing structures/indexes first; no inherited P4b relative-performance waiver. |

Preserve ACTIVE Reservation -> Package -> Pack/Unpack -> Shipment Assignment ->
READY -> LOADING -> Explicit Dispatch -> Verified Readback. Derive pre-dispatch
manifest from assigned packages, not empty pre-dispatch dispatch facts. Verify
consumed reservations and committed inventory effects through the owner services
after dispatch. Preserve atomic IPS exit, exact customer/role scope, reservation
consumption, audit and durable recovery.

## Approved synthetic D2 protocol and absolute targets

Up to 20 authenticated sessions with staggered starts; 20 normal/40 peak logical
lookups per minute for five minutes each. The approved delivery protocol specifies
19 HTTP sessions plus one actual Chromium session, 100/200 total logical lookups
including 5/10 browser lookups, the five-minute writer-only baseline and concurrent
Shipping/Sales/Receiving/Reservation workloads, and the separate bounded
20,000-document history/skew scenario. Those exact documented definitions remain
binding; this record introduces no new measurement protocol or factory-capacity
claim.

| Measurement | Approved absolute budget |
| --- | --- |
| Server reads and Shipping commands | p95 <= 2 seconds; p99 <= 4 seconds |
| Browser read/navigation journeys | p95 <= 3 seconds; p99 <= 6 seconds |
| Correctness | Zero failures |

Retain raw samples, counts, pacing, failed runs, SQL plans and observed contention.
Small-sample p99 is not a population-level service guarantee. No migration/index
without separate evidence-based Owner authorization. Local CI-equivalent checks
must not be called hosted CI. Historical design review does not replace the
required independent final implementation reviews.

## Owner-acknowledged limits and exclusions

No package edit/cancel, assigned-package detach/reassignment, shipment cancel or
unready, unloading/return to DRAFT after LOADING, dispatch reversal or automatic
repair of invalid irreversible assignment. Whole-Unit restrictions remain binding.
Use the documented advisory prevention, bounded overflow detection, warnings and
safe blocked states; backend authorization/validation/concurrency remain decisive.

No new business rules/commands, delivery confirmation, Sales closure, QC, finance,
carrier prerequisites, migrations, indexes or dependencies. No product execution
under the obsolete P4c unlock. No push, deployment, factory UAT/data operation,
pilot, P5 or P4d software self-acceptance. P4c remains accepted under APR-054 and
NOT DEPLOYED; P4a's deployment gate remains OPEN; APR-051/052 remain unchanged.

## Separately authorized Stage A and stop

The actual Owner's **P4d - EXECUTE STAGE A ONLY** directive authorizes exactly one
local unlock path addition for this APR-055 file, creation of this record and
updates to current phase, approvals, index and the P4d delivery document. Preserve
every other unlock field/permission/command and leave the canonical gate unchanged.
This narrow documentation grant is not approval of the final P4d gate/unlock
proposal. Stop after documentation preparation/validation; the Owner will commit
manually, without agent Git-write attempts or ACL/sandbox/hook changes.

The existing local whitelist also lacks the P4d delivery document. Stage A's
single APR-055 addition does not admit that fifth document write. Leave it
unchanged and report the missing exact path rather than expand this grant or
bypass the gate. Its older OPEN/design-only wording is superseded by this actual
Owner decision; reconciling that page remains a Stage A blocker.

## Authorization manifest fields

- Gate result: APPROVED
- Explicit approver: Actual Project Owner, OWNER DECISION - P4d D1/D2 APPROVED; final protected-control reconciliation remains separately pending
- Git commit: `90eca1022fd2ed2ff329ff8ad552a5b966edc883`

These manifest fields approve implementation scope against the reviewed design;
they do not approve applying the final protected-control reconciliation or assert
software acceptance.
