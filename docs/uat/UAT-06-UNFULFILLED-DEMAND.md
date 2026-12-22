# UAT-06 — Unfulfilled Demand

**Status: BLOCKED; engineering acceptance pending.** Baseline: `530ab997596c0eba19d6bb34161ddf3deb61d884`.

## Decision brief

- **Approved:** Sales owns structured lost demand, including reason, quantity,
  value and recovery opportunity. It can exist without an order and is distinct
  from overdue, delayed, awaiting supply, rejected quotations and cancellation
  (TERM-005, BR-013). Authorized unfulfilled remainder may support order closure;
  payment, invoice and delivery are not closure guards (OQ-007).
- **Owner/factory decisions needed:** Who may record, review, close, reopen and
  authorize an unfulfilled remainder; actual procedures, reason codes and
  quantities/value handling; and effects of changes/cancellation on reservations,
  production and already-produced material. Do not interpret the conceptual
  catalogue as an executable authority decision.
- **Required capabilities:** assessment of feasibility and partial/full unmet
  demand, reason and recovery recording, separate reporting, and the conceptual
  RECORDED → REVIEWED → CLOSED / REOPENED_AS_INQUIRY lifecycle. The catalogue
  names RecordFulfillmentNotFeasible, RecordUnfulfilledDemand,
  ReviewUnfulfilledDemand, CloseUnfulfilledDemand and ReopenAsInquiry; exact
  command contracts remain subject to the unresolved procedure and authority.
- **Dependencies:** Sales owns the fact and order-remainder relationship;
  Inventory supplies stock availability, Procurement purchase feasibility, and
  Production make feasibility through their approved boundaries. Reservation and
  production effects require explicit policy; availability is not itself lost demand.
- **Subsequent UAT:** UAT-06 and any scenarios requiring this lifecycle or its
  reporting remain blocked. Existing independent later capabilities may be
  assessed separately against their own prerequisites; the roadmap does not
  establish a blanket block on every later suite. Cross-module and end-to-end
  claims covering unfulfilled demand remain blocked.

## Corrective maintenance

The Sales authorization test now asserts that a new customer-role grant is
rejected by the staff-only database constraint and checks finance-role denial,
while retaining the other authorization and resource-isolation assertions.
The administrator navigation label now matches the existing
production-demand and fulfillment-review projection. No permissions or data
were changed. Build passed. The targeted authorization case passed on isolated
PostgreSQL 18.6. An earlier full Sales regression run passed 22/23 while an
intermediate fixture change still failed; the corrected case was then rerun on
its own. A focused isolated Chromium/PostgreSQL 18.6 smoke check confirmed the
corrected visible label opens the production-demand projection with a read-only
indicator (`tools/test/uat06-admin-label-chromium.mjs`).
Independent engineering/security source re-review found no blocking issue in the
final change. The former authenticated legacy customer-session denial was not
tested: current schema prohibits creating that grant. Bounded independent database
and QA source/evidence review found no blocking issue in the correction, confirming
the named grant constraint, single-role boundary and retained isolation assertions.
It did not independently rerun tests; the earlier full Sales run remains 22/23.
The Owner accepted this corrective maintenance scope only; UAT-06 remains blocked.

Sales supports registration and STOCK/MAKE fulfillment assessments, but the
structured unfulfilled-demand record, partial/full lost-demand capture, reason,
recovery, reporting and authorized remainder closure are not implemented.
The backlog retains `RecordUnfulfilledDemand` and `ReopenAsInquiry` as candidates
pending factory procedure and authority. A technical production NOT_FEASIBLE
decision is not an unfulfilled-demand fact. BR-013 keeps lost demand distinct
from overdue orders and permits it without a Sales Order. Do not infer either
from stock shortfall or production review.

An independent source review found that the administrator navigation labels a
production-demand projection as unfulfilled demand. That projection is not an
authoritative lost-demand report. The label has since been corrected as above;
the missing workflow and policy remain unresolved.

Windows Node 24.21.0 / isolated PostgreSQL 18.6: existing Sales integration
suite **22 passed, 1 failed**. The failure occurs during fixture setup: an
`ACT-CUST` grant with an empty scope violates `role_grant_check`, so the intended
authorization assertions did not run. The passing cases include STOCK assessment,
insufficient stock rejection, audit rollback, replay and session revocation;
they do not establish unfulfilled-demand behavior. No UAT-06 lifecycle tests
could execute against the absent implementation. No development data was used.

Independent engineering/business/security source review confirmed the scope
gap and misleading report label; it did not execute tests. The later bounded
database and QA review of the correction is described above. Authorization,
auditability, recovery, transitions,
reason recording and reporting for the missing feature remain unverified.
Factory-approved procedures and authority, implementation, targeted verification,
and the remaining reviews are prerequisites to acceptance. The fixture and label
corrections do not implement the missing lifecycle.
