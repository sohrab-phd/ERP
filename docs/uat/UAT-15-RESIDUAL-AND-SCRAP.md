# UAT-15 — Residual and Scrap

**OWNER ACCEPTED within the verified scope; unrestricted UAT-15 remains BLOCKED.** The Owner accepted the implemented corrections and their recorded verification on baseline `8db827084abb55a84933a91f8ef9cfea29af2da3`. This is not manual factory UAT or development deployment. Prior UAT-06–08 and unrestricted UAT-09–14 limitations remain in force.

## Delivered behavior

An assigned operator reports actual inputs, output and unclassified remainder in whole kilograms. If a remainder exists, Production stores an immutable `RESULT_REPORTED` event and keeps the operation in progress. The manager queue identifies it as awaiting classification. A current Production Manager (`ACT-PLAN`) submits residual and scrap quantities against the exact report event and instruction revision; the per-source split must exactly match the report. The order lock serializes decisions. Only the manager's accepted decision completes the operation and invokes Inventory in the same transaction. The old public `CompleteProductionOperation` route is denied; internal completion remains restricted to the station path. A transformation without remainder does not require an empty classification. PROCESS and explicit manager dispatch remain in place; a successor cannot start before completion and dispatch.

Inventory posts each scrap piece as a distinct `SCRAPPED` unit with its own ledger/balance and production origin. It is not available for ordinary allocation or reservation; explicit scrap discovery is separate from ordinary stock discovery. Residual is an `AVAILABLE` unit. The input is consumed once, with separate stock-in effects for output, residual and scrap. Scrap facts retain source unit, production operation and order associations; new scrap units participate in forward/backward genealogy. Historical fact-only scrap remains traceable without fabricated stock or manager approvals. Forward migrations 0040 and 0041 do not backfill historical stock. Authoritative production batch quantities are whole kg; whole-valued decimal input is normalized, with no rounding of historical data. Unbalanced measured results are rejected, without tolerance or automatic classification.

## Executed evidence

All database runs used Windows, Node 24.21.0, fresh isolated PostgreSQL 18.6, separate owner/runtime roles and synthetic data. The [operator and manager Chromium run](../../artifacts/tests/uat15-classification-runs/run-1eKr3n/chromium.log) exercised the actual Persian RTL report, pending manager queue indicator, classification and explicit dispatch. The 1,500 kg source was issued as a whole unit against a 1,000 kg allocation; the operator reported **1,000 kg actual consumption, 850 kg output and 150 kg unclassified remainder**, and the manager classified 120 kg residual and 30 kg scrap. The original source retained 500 kg, distinct from the new residual. No production facts appeared before classification; successor execution was denied before finalization. A previous browser run timed out waiting for the manager queue ([failure](../../artifacts/tests/uat15-classification-runs/run-U92toy/chromium.log)); later runs passed, including the final run. The intermittent failure was not conclusively diagnosed.

- [Focused PostgreSQL integration](../../artifacts/tests/uat15-targeted-tests/run-joair9/chromium.log): two cases passed. Tests cover manager decision, operator denial, stale and imbalanced decisions, concurrent different-key decisions with one winner, accepted same-key replay, duplicate rejection, source/residual/scrap ledger reconciliation, residual allocation, scrap allocation rejection and backward scrap genealogy. They also cover invalid reconciliation, fractional non-sheet measurements, input above its issued allocation, and a no-remainder completion without manager classification. Whole-valued decimal reporting is stored canonically.
- [Atomic failure/retry](../../artifacts/tests/uat15-atomic-tests/run-GqWIPS/chromium.log): injected scrap-origin failure rolled back facts, original inventory state and operation result; the same manager command succeeded after the fault was removed.
- [Bounded multi-source test](../../artifacts/tests/uat15-batch-tests/run-PXrRLk/chromium.log): 16 sources each produced residual and scrap in one bundle with 33 output units.
- TypeScript compilation and the affected genealogy and execution UI unit tests passed (38 tests). The UI/UX Pro Max verifier passed. New integration tests are registered in the standard runner.
- [Inventory discovery regression](../../artifacts/tests/uat15-inventory-discovery-tests/run-viuiiG/chromium.log) **failed before its assertions**: its older production fixture received command admission denial. This historical failure was subsequently resolved by the fixture-only correction and passing rerun below. The initial 0041 migration run failed on a constraint name; after correction, fresh migrations through 0041 passed. Earlier diagnostics are retained.

## Review and open requirements

Independent engineering/security-oriented reviews identified and led to correction of the legacy public completion bypass, unnecessary no-remainder manager step, invalid reports exceeding their issued allocation, missing scrap-unit genealogy, the 33-output bound and noncanonical whole-kg report data. Final independent review of the queue projection, added tests and historical fixture repair is now complete, as recorded below. The selected tests do not constitute a full security matrix, a full affected regression run or a crash-at-commit proof.

[OQ-004](../00-governance/team-answers/OQ-004.md) leaves the factory order-code identity unresolved. Existing Sales order numbers and internal Sales/Production UUIDs must not be relabeled as the factory code without that decision. New scrap facts preserve internal order associations, but the requested factory order-code association is not established. The approved pre-report blocked-work discrepancy and instruction-correction path has now been demonstrated below; correction of an accepted material report remains outside that proof. A balanced but incorrectly reported result has no implemented correction or withdrawal path while awaiting classification; the approved correction procedure needs clarification before treating that operational case as resolved. No tolerance, automatic adjustment, cancellation procedure, valuation or sale behavior has been invented.

Outstanding business decisions concern the factory order code and accepted-report/posted-stock correction. The independent verification follow-up below resolves the earlier engineering evidence gaps. Comprehensive coil-to-sheet conversion remains UAT-16 and wider end-to-end traceability UAT-22. No development data reset, deployment, manual UAT restart or push was performed.


## Completion of outstanding verification

The approved **pre-report** discrepancy path passed on isolated PostgreSQL 18.6
([two-case verification run](../../artifacts/tests/uat15-verification/run-pPG8cw/chromium.log)).
An operator's 1,000 kg input / 850 kg output / 149 kg remainder was rejected with
no stock change. The operator recorded the discrepancy and actual readings in
`BlockStationInstruction.observations`; the manager corrected the instruction
against the exact blocked-event identity and resolved that event. The operator
then submitted verified 150 kg remainder, and the manager classified 120/30 kg.
The original instruction revision and discrepancy event remained unchanged,
and the rejected command retained an audit record. This proves authorized
instruction correction and remeasurement, without treating the 1 kg difference
as a tolerance or an automatic adjustment. A first run failed only because the
new audit assertion used the wrong column name; the corrected run passed.

The same run traversed two pending reports across `ACTIVE` queue pages with
`limit=1`, checked `pendingClassification` on both and denied a disabled manager.
The bounded cursor loop detects cycles. Cross-customer and station scope were
reviewed in the SQL; this particular executed case uses one customer/station.
The strengthened [atomicity rerun](../../artifacts/tests/uat15-atomic-tests/run-YFMXf7/chromium.log)
also compares derived Inventory units, origins, balances/issues, product batches
and the full operation record, excluding orphan stock and premature completion.

Queue investigation identified a **fixture synchronization gap**: `p5aActions.idle`
tracks `/production/v1/` and the Planning panel, not `/production-execution/v1/`.
The reused fixture could therefore continue while the Execution queue was loading.
An instrumented fixture now waits for Execution catalog/queue requests, the active
tab and its successful ACTIVE response. Both the [normal run](../../artifacts/tests/uat15-queue-runs/run-jGf93B/chromium.log)
and [controlled 500 ms read-delay run](../../artifacts/tests/uat15-queue-slow-runs/run-dDjsiY/chromium.log)
passed, including actual operator/manager classification. Request logs show READY
and ACTIVE returning 200. No product queue defect or environment failure was
reproduced. The old timeout lacks sufficient telemetry to attribute its exact
cause retrospectively; it is retained as historical failure evidence. No product
queue behavior was changed during this investigation.

### Identifier decision still required

| Existing field | Canonical meaning and suitability |
| --- | --- |
| `sales.sales_order.business_number` | Unique identity-backed Sales number; sequence gaps are valid, not chronology or counts. |
| `sales.sales_order.order_number` / `orderNumber` | Immutable `SO-` reference with at least eight digits, established by migration 0027 and used across Sales and Planning. Candidate factory code, but not confirmed as the physical pieces/scrap code. |
| Sales `order_id`, Production `id`, `salesOrderId`, `itemId` | Internal UUID relationships, retained for scrap and genealogy. |
| Displayed `OP-<8 UUID hex>` | Abbreviated Production UUID; not a separately allocated business identifier. |

No separate customer external-order code or factory `orderCode` field was found.
The Sales execution-reference owner port currently omits `orderNumber`; simply
relabeling its UUID or exposing SO does not settle the factory definition. The
specific Owner decision is: **is the immutable existing SO reference the physical
order code for customer-order pieces and scrap, or must an existing shop-floor
code be explicitly associated with it?** The first option can reuse existing
numbers, including existing historical values. The second requires the actual
code's source, uniqueness/scope and approved relationship. No new numbering or
fabricated historical code has been introduced.

An accepted `RESULT_REPORTED` cannot currently be withdrawn or superseded, and
posted stock correction remains unresolved. The Owner must establish whether and
how a reported result is returned for operator remeasurement, which existing actor
may do so, and how the replacement is bound to the superseded report. The approved
pre-report instruction correction does not itself grant this authority. These
business limitations remain outside scoped verification acceptance.


### Inventory regression correction and final review

The repaired [Inventory discovery regression](../../artifacts/tests/uat15-discovery-final/run-rVdqsp/chromium.log)
passed **32/32**, with no failures or skips, against a fresh isolated PostgreSQL
18.6 database. Despite its inherited `chromium.log` filename, this is integration
evidence. The exact initial guard was `productionPolicies.canTarget` in the
composition root: ACT-OP requires both `operatorStationAllowed` and an active
`holdsStationResponsibility`. The old `prepare` closure called the current MES
begin command without operational responsibility.

Fixture-only corrections use a private historical registry for historical starts,
explicit manager dispatch for successors, and migration 0035's expected rejection
of unsupported customer/customer-scoped Warehouse grants. Valid historical
fractional measurements and fact-only scraps remain valid read assertions. They
are prepared with SHA-256-checked Production/Inventory owner source from accepted
baseline `8db8270`, transpiled by the installed pinned TypeScript. Current HTTP
composition and authorization remain unchanged. This test helper requires Git and
the baseline commit, and resolves relative dependencies against the current
compiled tree; it is historical read-state preparation, not current write-workflow
verification. Intermediate failed fixture runs are retained in artifacts.

Final independent engineering/security-oriented source review **PASS** for the
queue projection, report binding, serialization, atomic Inventory admission,
pagination and added tests. No blocking code finding remains in that reviewed
scope. The reviewer independently strengthened and executed the atomicity test;
other cited executions are implementer evidence. The queue's one-customer test
and source review do not claim a new exhaustive cross-customer RBAC matrix.
All four UAT-15 regression files are registered exactly once in the standard
integration runner. TypeScript, targeted ESLint/format checks and final diff checks
passed. Existing successful classification, mass, reuse, scrap segregation,
concurrency, whole-kg and genealogy evidence was reused.

**Scoped Owner acceptance: ACCEPTED** for the implemented
classification/scrap workflow and the demonstrated pre-report discrepancy,
queue and historical Inventory regression corrections. **Unrestricted UAT-15: BLOCKED** pending factory order-code
identity and an approved accepted-report/posted-stock correction procedure.
No deployment, development reset, manual UAT restart or push occurred.
All earlier UAT limitations remain in force.
