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

## Development deployment — 2026-12-27

The Owner-authorized target was the checkout-specific development installation:
configuration root matched this checkout, HTTP port 56310 and PostgreSQL port
56449. The supported Stop completed, and the project cluster helper authenticated
PostgreSQL 18.6 against its configured data directory and loopback port. A
pre-migration custom-format [backup](../../artifacts/backups/uat15-pre-migration-2026-12-27T21-27-15.811Z.dump)
was created (302,459 bytes); `pg_restore -l` and a full decode to `NUL` succeeded.
It was not restored. No reset or data cleanup occurred.

The supported development Start rebuilt the application and applied
`0040_inventory_scrap.sql` and `0041_production_material_report.sql` with the
normal migration and runtime-grant workflow. The migration runner verified all
**41** committed checksums and reported no pending migrations. Before migration,
production orders, operations, source facts, product batches, station events,
Inventory production origins, units and ledger rows each numbered zero. Thus no
historical manager approval or scrap inventory needed conversion or backfill;
this check does not establish compatibility of arbitrary nonempty historical data.
Other existing development records were retained.

Focused privilege checks passed: runtime can SELECT/INSERT station events and
production origins but cannot UPDATE them; it can SELECT/INSERT/UPDATE units and
SELECT/INSERT ledger entries; it cannot SELECT the migration ledger or CREATE in
production schema and has no superuser, createdb or createrole attribute. This is
not a complete privilege audit. `/health/ready` returned HTTP 200 at
`http://127.0.0.1:56310/`. Read-only Chromium opened administrator, Production
Manager, operator and Inventory workspaces and the manager active execution queue.
The queue was empty, so a pending classification was not exercised on this
installation; reuse the earlier isolated UAT-15 classification browser evidence.
The Inventory state selector has no `SCRAPPED` option and no separate scrap view
was found in that screen. Backend separate discovery and segregation have prior
isolated verification, but a usable separate scrap Inventory presentation was
**not verified and is currently absent from that workspace**. This pre-existing
accepted-implementation gap remains open; it was not treated as a deployment
failure or silently expanded into a frontend redesign.

The existing optional demo provisioning check passed on a fresh isolated
PostgreSQL 18.6 cluster with all 41 migrations: invalid provisioning rolled back,
initial and repeat provisioning succeeded without changing account/grant
snapshots, and all 14 configured credentials matched their stored hashes. This
used isolated synthetic data. No production write verification or manual UAT was
performed on development; accepted UAT-15 isolated write evidence remains the
basis for classification and stock behavior. The factory order-code and
accepted-report/posted-stock correction decisions remain unresolved, all prior
UAT limitations remain in force, and unrestricted UAT-15 remains **BLOCKED**.
No commit or push was performed. Earlier statements in this report that no
deployment occurred describe their historical checkpoints.

## Scrap Inventory workspace follow-up — 2026-12-28

A separate Persian RTL scrap view is available within Warehouse Inventory. It
queries the existing `SCRAPPED` discovery state, keeping those units separate
from ordinary stock, and provides exact-kind/technical-unit search, signed-cursor
paging, loading, empty, retry and permission feedback. Each row explicitly labels
its UUID as a **technical unit identifier**, not a factory or business code,
and displays current ledger-backed weight and non-allocatable status. Its weight
detail shows the original posted production weight separately. The existing
customer-scoped backward genealogy action is available per unit. It requires the
user to choose the correct authorized customer when that scope is not already
selected. No total is inferred from a page, and no new role, stock writer, sale,
valuation or order-number rule was introduced.

**Remaining presentation limitation:** Inventory discovery does not return the
source unit, customer, registration timestamp or order associations. Those fields
are therefore not populated automatically in the scrap list. The authorized
backward trace can show the source's intake code when one exists, the recorded
scrap event time, and technical order associations after selection of the correct
customer; it does not provide a confirmed factory order code. A produced source
may itself lack a business code. Automatically presenting all requested fields
would need an appropriately scoped projection and authorization review. Do not
interpret this follow-up as completing that remaining requirement.

Focused evidence: [isolated PostgreSQL 18.6 and Chromium log](../../artifacts/tests/man01-verification/1798447151201-browser/browser.log)
covered eleven synthetic scrap units, empty and populated views, two real cursor
pages, exact 30 kg posted detail, source-code trace, recorded event date and
technical order association, Sales denial and exclusion from ordinary inventory.
The [focused browser script](../../tools/test/uat15-scrap-inventory-chromium.mjs)
uses the existing isolated harness. Eleven affected Inventory UI unit tests,
TypeScript build and targeted ESLint passed. Independent review identified and
confirmed fixes for trace direction, measured-versus-current weight, accessible
row actions, per-view cursor/page-size state and return focus. This was not an
exhaustive security or usability audit.

The supported development launcher rebuilt and restarted the local instance; HTTP
readiness and the empty Warehouse scrap view passed. On restart its PostgreSQL
listener was absent and the recorded PID no longer existed; the stale process
record was removed after matching the configured development data path and port.
No database reset or operational fixture was used. The existing unrestricted
UAT-15 block, unresolved factory order-code and post-posting correction decisions,
and all prior UAT limitations remain. No manual UAT restart, commit or push occurred.

## Scrap projection authorization assessment — follow-up

The requested direct source, stock-registration date and order-association
projection remains **blocked under the currently approved disclosure rules**.
The [customer isolation policy](../06-security-rbac-audit/CUSTOMER_ISOLATION.md#p4a-inventory-only-organizational-warehouse-exception--apr-048)
limits organizational Warehouse Inventory reads to the P4a whitelist and excludes
production-order, operation and source-document access. The [approved Inventory
contract](../12-implementation-planning/P4A_INVENTORY_READ_CONTRACT_DESIGN.md#exact-response-whitelist)
sets an exact detail whitelist that omits these additional fields, including
registration time. The later staff-only policy permits factory-wide activity for
approved actions; it does not clearly amend this narrower exception. UAT-15's
scrap-stock direction does not itself record such a disclosure amendment.

Independent authorization and data-source reviews confirmed that the same live
organizational Warehouse grant can technically obtain a customer-scoped genealogy
context, but deriving that context automatically from an Inventory unit and
returning trace data via the organizational Inventory exception would expand the
approved disclosure boundary. Technical feasibility is not approval. No projection,
role or access control was changed and no new isolation or browser test is claimed.
The existing manual customer-scoped genealogy flow remains available. The previously
implemented development scrap view was confirmed available: readiness HTTP 200 and
an empty Warehouse scrap view passed; no operational test records were inserted.

A potential narrowly bounded reconciliation would authorize a current personal
organizational Warehouse user, for one selected scrap unit only, to read its
actual registration time, verified source-material business references where
available, and specifically named order-association fields. It would derive the
customer from the verified unit, obtain the normal Identity-issued scoped context,
use the customer-filtered bounded genealogy/source-owner ports, recheck both
permissions before disclosure, reject mismatched or incomplete ancestry, and avoid
per-row list expansion. This is a review proposal, **not an authorization**. The
Owner would need to specify which order reference may be disclosed and how it is
labeled; the Sales `SO-` reference is not assumed to be the unresolved factory
order code. Missing source codes must remain explicitly unavailable. Once the
boundary is resolved, isolated cross-customer, unauthorized, missing-data and
Chromium checks remain required. Prior UAT limitations and unrestricted UAT-15's
**BLOCKED** status remain unchanged; no reset, manual UAT restart, commit or push.

## Owner scoped acceptance — scrap Inventory view

The Owner accepts the implemented segregated scrap Inventory workspace and its
successful development deployment within the documented verification scope. This
acceptance does not resolve the direct presentation of source-material business
references, registration dates or order associations. An explicit authorization
amendment is required before extending Warehouse disclosure beyond the existing
whitelist. Factory business order-code identity and authorized correction procedures
for accepted reports and posted inventory remain unresolved. No policy, projection
or business decision is changed by this acceptance.

Carry source-to-scrap traceability, multiple/missing source references and permitted
order associations into UAT-22. Carry the disclosure authorization decision,
customer-scope isolation and negative-access verification into UAT-23. Neither
carry-forward is closed. Prior verification and UAT limitations remain in force;
unrestricted UAT-15 acceptance remains **BLOCKED**. References above to no commit
or deployment describe the historical checkpoints at which they were recorded.
