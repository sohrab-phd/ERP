# UAT-17 — Final Weighing

**SCOPED OWNER ACCEPTED; unrestricted UAT-17 BLOCKED.** The Owner accepts the
verified final-weighing implementation within the scope and limits recorded
here. The eight Production unit failures, missing mixed-order race and final
module-boundary gate were addressed in the focused cleanup below. Baseline
`e913f74fd07c50ae805b695c70f0c1c39334bf3a`. After the historical assessment
below, the Owner approved a bounded complete-order final-weighing capability,
forward schema and narrow Warehouse authorization. This scoped software acceptance
does not establish unrestricted UAT-17 or completed factory UAT; the stated
business and verification limits remain.

The accepted scope covers stock-backed, production-backed and mixed orders with
one MAKE/STOCK method per Sales line; immutable Production Manager fulfillment
declarations; complete-order final weighing and independently measured line
weights; narrow Warehouse and customer-scoped Sales access; and the exact-source-
pinned test-only historical-loader boundary exception. Inventory and Production
facts remain unchanged by weighing. The Owner's acceptance preserves the separate
weight facts and does not grant shipping, invoicing, reopening or correction
authority. Local verification artifacts referenced below are retained outside the
commit; the recorded run names and results are the evidence summary.

## Production fulfillment follow-up — current status

The Owner subsequently authorized an explicit Production Manager declaration for
selected Sales lines. The implementation adds Production-owned immutable
declarations in forward migration 0044. A scoped Manager previews each line's
related order states, completed operations, recorded terminal output and material
custody checks; the declaration binds the exact demand and evidence. The command
rechecks evidence and current authority under the shared Sales-order lock. A
declared line cannot accept a further Production Order or execute further work;
reopening remains outside scope. Preview reads use READ COMMITTED, not a frozen
snapshot; the command revalidates the submitted evidence binding.

For MAKE orders, weighing requires a declaration for each line and verified
terminal products still in their customer-scoped Inventory custody. The aggregate
measurement and optional independently entered line measurements are distinct;
no line value is inferred from the aggregate and no sum tolerance is applied.
Existing stock readiness remains in place. Weighing does not post inventory or
authorize shipment or invoicing.

The Owner clarified that each Sales line uses one supply method; a single line
is not split between stock and production. Forward migration 0045 adds an
immutable Sales assessment identifying MAKE or STOCK for each mixed-order line.
Production and reservation admission use that assignment. Existing confirmed
orders are not backfilled or reclassified. Mixed package preparation is limited
to stock lines; the mixed assessment does not authorize shipment transitions.
The existing weighted-order Sales workflow supports the mixed assessment. Guided
piece-count registration remains separate: stock selection requires an existing
whole-kilogram demand and does not convert pieces to weight.
Each completed Production Order currently must have a linked terminal product
fact. Process-only orders without one and legacy noncanonical weight strings
remain fail-closed. Factory
reopening, partial shipment, commercial discrepancy acceptance and post-weighing
correction procedures remain open.

Fresh isolated PostgreSQL evidence includes the [combined 12-case stock and
production regression](../../artifacts/tests/uat17-isolated/run-CfNvZk/test.log):
declaration, independent line weight, replay, two completed Production Orders,
unlinked-finalization denial, and concurrent declaration versus draft. It also
preserves aggregate-only stock and verifies a single independently measured line
on a two-line order, including its exact item association and absence on the other
line. A [separate two-line run](../../artifacts/tests/uat17-isolated/run-mpBIKn/test.log)
recorded independent 9 kg and 7 kg line measurements with a separate 20 kg
aggregate, replay and unchanged Ledger. A [cross-operation finalized-WIP run](../../artifacts/tests/uat17-isolated/run-z0LaHP/test.log)
verified its 110 kg source is counted once in the declaration and final-weight
reference, with no Ledger or Production fact changes after weighing. The
two-completed-order case also checks the 200 kg combined
weighing reference. The [separate deterministic race run](../../artifacts/tests/uat17-isolated/run-zqGkxM/test.log)
verified weighing while unpack and dispatch waited on the shared order boundary.
The [targeted manager/Warehouse Chromium run](../../artifacts/tests/uat17-isolated/run-WUdSbW/test.log)
exercised the 1,000 / 1,030 / 990 / 988 kg scenario, with 30 kg residual,
10 kg scrap and a separately entered 987 kg line measurement. Its screenshots
include the [manager preview](../../artifacts/tests/uat17-fulfillment-chromium/run-MDxDsi/manager-preview.png),
which was inspected after the checkbox layout correction. Earlier test-navigation
failures are retained in the artifact directory.

After the mixed changes, the affected [stock and production PostgreSQL regression rerun](../../artifacts/tests/uat17-isolated/run-rvIu81/test.log)
passed 17/17, including the weighing/unpack and weighing/dispatch lock races.
After the final Planning projection correction, the [production-fulfillment rerun](../../artifacts/tests/uat17-isolated/run-xC1Izm/test.log)
passed 6/6, including competing declaration and production creation.
The focused Sales and weighing interface and recovery unit run passed 15/15.
The affected Sales, reservation and shipping unit tests passed 34/34 after the
Sales command-registry assertion was updated for the new mixed command; their
related read-contract unit tests passed 15/15. Focused lint passed after a new
type-safety lint error in mixed assessment was corrected. The module-boundary
check at that point reported the three previously documented historical fixture
errors; the later cleanup below corrects two and addresses the third through the
Owner-authorized exception.

The independent review checked scoped access, immutable declaration evidence,
lock ordering, terminal output linkage and the manager preview. It identified
and led to corrections for incomplete preview evidence, vacuous material-status
wording, malformed finalization links and the preview consistency label. A
[separate packed-weight guard test](../../artifacts/tests/uat17-isolated/run-Utz0Dh/test.log)
passed with every selected unit packed and Inventory custody verified before
the sum guard rejected 10 kg against an 11 kg demand. Its synthetic historical
Sales assessment was seeded through database transitions rather than the current
Sales confirmation service, which would reject the stale observation; actual
reservation, packing, owner reads and weighing guard used real PostgreSQL. This
is defensive historical-state evidence, not proof that the current Sales
workflow creates that history. The [initial mixed-order PostgreSQL run](../../artifacts/tests/uat17-isolated/run-D00FJy/test.log)
passed both migration-shape and full mixed-readiness scenarios, including replay,
stock-only reservation, denial of production on the stock line, both readiness
partitions, independent line measurements, unchanged Ledger and Production facts,
and denial of mixed shipment drafting. An [isolated Chromium Sales run](../../artifacts/tests/uat17-mixed-sales/mixed-chromium.json)
recorded the two-line weighted assessment. No unrestricted acceptance is claimed.
The [expanded mixed PostgreSQL run](../../artifacts/tests/uat17-isolated/run-ReKPng/test.log)
also exercised malformed and cross-order assignments, duplicate stock selections,
foreign-actor reservation denial, reservation priority after production starts,
and the Planning detail and production reference projections' exclusion of stock
lines.

The independent mixed-order review found and helped correct a nullable database
constraint and a misleading Warehouse reference label. It inspected the shared
order lock, scoped projections and package-command allowlist. A [mixed-order
weighing/unpack race](../../artifacts/tests/uat17-isolated/run-13cCzB/test.log)
now verifies that unpack waits for the exact weighing backend's order lock; the
accepted 108 kg measurement remains durable, ledger and Production facts remain
unchanged, and unpack invalidates the prior readiness binding. Exhaustive tests
of every excluded mixed shipment transition are outside this cleanup. Existing
generic isolation evidence applies; the initial
mixed reservation denial does not by itself establish every mixed-specific
customer and installation isolation case.

The historical Production unit run failed 8 of 14 cases; the same result was
reproduced from the accepted commit in an isolated archive ([baseline log](../../artifacts/tests/uat17-unit-baseline-334464fca7db4c0e9b7cb9622c6956e8/baseline-production-unit.log),
[pre-cleanup log](../../artifacts/tests/uat17-production-unit-final.log)). The
focused cleanup classified and corrected them as follows:

| Baseline failure | Classification and correction |
| --- | --- |
| Full completion and private Inventory admission | Obsolete fixture: use assigned workstation instruction; retain direct-command denial, facts and admission assertions. |
| Residual and scrap | Obsolete fixture and assertion: operator reports the remainder; a manager classifies it, including the accepted scrap-unit posting. |
| Mass balance, forged manager field and lineage | Obsolete fixture: exercise the current instruction with exact validation/authorization guards and no source writes. |
| WIP finalization | Obsolete fixture: use current instructions and prove successor denial until manager dispatch, then finalization without a second quantity post. |
| Station declaration and empty activity | Obsolete fixture and assertion: the operator's legacy declaration is denied; current PROCESS confirmation completes without an Inventory batch. |
| Coil-to-sheet measurements | Obsolete fixture and scrap-output assertion: reject fractional actuals and both fractional manager classifications, then verify normalized whole-kg facts and scrap unit. |
| Fractional non-coil measurements | Obsolete fixture and assertion: UAT-15 requires whole-kg production measurements for non-coil sources too. |
| Prior-station referral | Obsolete fixture: complete through a PROCESS instruction and retain valid/invalid referral and no-post assertions. |

No confirmed product defect or unresolved business requirement was found among
these eight failures. The corrected Production file passed 14/14; the combined
[directly affected unit run](../../artifacts/tests/uat17-production-cleanup-units.log)
passed 63/63. Independent review found and prompted corrections to broad rejection,
lineage, dispatch and fractional-classification assertions, and found no remaining
blocking defect in the cleanup.

Two historical boundary findings were private type-only imports; they now use the
existing public module exports. The third was the historical fixture's nonliteral
import of a verified runtime from a unique per-run directory. The Owner subsequently
authorized a narrow test-only exception. The checker now admits only the exact
import node in the exact fixture with its normalized full source pinned; fixture
changes fail closed. The focused checker regression passed, including altered loader
targets and baselines, relocated or additional dynamic imports, unrelated test and
production dynamic imports/`require`, and private module imports. The boundary
check passed across 368 files. Independent review found no blocking issue. Focused
lint and formatting passed. Earlier build and `git diff --check` passed; the
separately documented baseline whole-project lint failures remain. The Owner has
accepted the scoped implementation; unrestricted UAT-17 and factory UAT remain
blocked or outstanding as described above.

## Historical stock-backed implementation and limits

At that checkpoint, the uncommitted candidate recorded an immutable Sales-owned aggregate
measurement with whole kg, actor, time, optional evidence, product associations,
reference weights and signed discrepancies. It uses the command envelope for
durable outcome/audit and does not change stock or production. The dedicated
Warehouse workflow and exact-customer Sales read are subject to the narrow Owner
authorization. Migration 0043 is forward-only. No individual line weight was
fabricated; independently measured line entry was added in the follow-up above.
Warehouse commands use the existing order number; the server resolves it within
the installation and authority scope before entering the UUID-based command
envelope. A nonexistent number is rejected before admission and consumes no
idempotency key. For an admitted command, the envelope owns durable outcomes and
exact replay. Warehouse responses do not assert that every rejected request was
durably recorded.

Stock eligibility is conservatively limited to the exact confirmed selection,
with every line's full demanded kg in active packed claims and matching current
Inventory custody. A reservation by itself is insufficient. Production-backed
orders were **not eligible** at that checkpoint: independent review found that completion of one
Production Order establishes completion of its route, not of its Sales demand;
another Production Order may still be created for the same line. Inferring full
readiness from that state or from a weight threshold would violate the approved
complete-order boundary. The 1,000/1,030/990/988 kg end-to-end production
measurement is therefore not delivered. Finalized WIP support also remains open.

An Owner decision is needed on an authoritative whole-order/line completeness
fact or an explicit declaration: identify its owner, authorized actor, required
evidence, scope, staleness/revocation and treatment of subsequent production.
This is not a request for a weight tolerance, scrap classification or inventory
adjustment. UAT-18 owns any later shipping linkage; a weighing record does not
authorize shipment or invoice issuance.

## Historical stock-backed verification

On isolated Windows PostgreSQL 18.6 with Node 24.21.0 and distinct restricted
owner/runtime roles, [six focused tests](../../artifacts/tests/uat17-isolated/run-zcVT5s/test.log)
passed with no skips: representative and partial Production orders both fail closed; a
two-line packed-stock aggregate covers stale unpack, two command contenders,
same-key replay/conflict, audit, Sales scope and unchanged Ledger; partial packed
stock is denied. Audit-failure injection verified rollback and same-key retry;
actor, time and audit attribution were checked. Separate synthetic records tested
foreign-installation denial, sanitized responses, pagination and cursor tampering.
An [affected-case rerun](../../artifacts/tests/uat17-isolated/run-QpbdCq/test.log)
also denied reuse of the cursor by a fresh session of the same actor.
The 1,030 kg production fixture independently records 990 kg
output, 30 kg residual and 10 kg scrap, but no final weight is recorded for it.
The partial-stock case also fails the selected-unit match, so it does not isolate
the additional full-demand-sum guard. Races between weighing and unpack/dispatch
and exhaustive installation-isolation combinations are not established by these cases.

The earlier [two-test run](../../artifacts/tests/uat17-isolated/run-19W5YB/test.log)
and [Chromium production scenario](../../artifacts/tests/uat17-isolated/run-Q7OwZb/test.log)
used the unsafe completed-route assumption. They are historical evidence only,
not acceptance evidence. The first sandbox Chromium attempt failed before UI
execution because its GPU process exited. A later fresh isolated
[Warehouse stock Chromium run](../../artifacts/tests/uat17-isolated/run-MFizA7/test.log)
passed using an actual login, 1,000 kg stock reference, 988 kg measurement and
12 kg discrepancy after the disclosure changes. The
[screenshot](../../artifacts/tests/uat17-chromium/run-78Ujkv/final-weighing.png)
was inspected; it is not factory UAT.

Migration 0043 applied on a fresh isolated cluster. Targeted command-envelope,
cursor and browser-intent unit tests passed 23/23; the UI/UX skill verifier passed.
Targeted lint passed on changed code apart from the three unchanged `app.ts`
receiving-field errors documented in UAT-16. The module-boundary checker reports
the three previously documented historical fixture errors only. Independent
engineering/security review identified and led to the fail-closed Production
guard, exact stock-coverage guard and Warehouse disclosure corrections. Its
re-review found no remaining direct identifier exposure by source inspection;
these focused checks do not establish unrestricted acceptance.
Independent review also identified unverified bounded acquisition and client-
disconnect cancellation for the paged reads. Carry resource saturation and
disconnect verification to UAT-23; do not claim those reliability checks passed.

## Historical pre-implementation findings

Final customer-order weighing is not implemented. The existing administrative
weighing projection is for incoming receiving: it reads procurement arrivals
([store](../../apps/backend/src/infrastructure/postgresql/receiving-store.ts),
[label](../../apps/backend/src/operator/administrator-portal.ts)). The Warehouse
Inventory workspace is not an order final-weighing workflow. The previous
[commercial weighing scope review](../12-implementation-planning/WEIGHBRIDGE_HUMAN_TICKET_SCOPE_REVIEW.md)
explicitly deferred this branch and identified unresolved ownership, aggregation,
linking and authority. The current task confirms the Warehouse Manager's business
responsibility and measured whole kg as the invoice weight basis. The subsequent
Owner direction authorizes the bounded schema and authorization changes.

| Requirement | Assessment |
| --- | --- |
| Eligible orders/products and Warehouse Manager command | **BLOCKED:** no final-weighing eligibility query, command, or Warehouse screen found. Eligibility cannot be tested. |
| Actual weight, discrepancy and audit | **BLOCKED:** no final measurement record, comparison, or weighing audit exists. No tolerance, acceptance, scrap or inventory adjustment is inferred. |
| Order/product association and multiple lines | **BLOCKED:** no final-weighing association exists. An aggregate scale result does not establish per-line weights. |
| Shipping and invoicing access | **BLOCKED:** [Shipping](../../apps/backend/src/modules/shipping/contracts.ts) entry kg is reserved inventory quantity; [Finance invoice evidence](../../apps/backend/src/modules/finance/contracts.ts) has no final weight. Neither is a final-weight source. Do not overwrite Shipping or stock kg. |
| Authorization, stale commands, concurrency, replay and audit | **UNEXECUTED:** no final-weighing command or policy exists to exercise. Existing command infrastructure is not proof of these properties for a future command. |
| Preserve other quantities | Existing [Sales contracts](../../apps/backend/src/modules/sales/contracts.ts) distinguish demanded kg and piece demand; Production and Inventory have their own facts. Preservation across final weighing is **unverified** because no such write exists. |

## Historical representative scenario gap

At the pre-implementation assessment, the requested 1,000 kg ordered, 1,030 kg
consumed, 990 kg production output and 988 kg final measurement was not established.
The later verified scenario is recorded in the current-status section above.
The production fixture must use
approved material semantics: 1,030 kg consumed must reconcile to 990 kg output
plus 40 kg separately evidenced and manager-classified production remainder or
another approved output. Production's existing exact mass-balance rule does not
permit an unexplained 40 kg loss. The 988 kg scale measurement is a separate
commercial fact: its 2 kg difference from output, and its difference from ordered
weight, must be visible without inventing tolerance, scrap, stock correction or
line allocation. The 40 kg classification must come from the actual production
evidence, not from either weighing difference. Allocation weight remains a
separate measured/recorded fact and cannot be inferred from these numbers.

## Historical design and decisions assessment

The Owner subsequently approved a forward schema and owner/port
design for immutable final-measurement evidence, including whole kg, actor/time,
correct installation/customer/order and approved product associations, atomic
audit and durable command outcome. Existing inventory Ledger/Balance and
production facts remain untouched. A read contract for downstream Shipping and
Finance must preserve existing customer and Warehouse disclosure boundaries;
its consumers and grants remain limited to the specific Owner authorization.

The Owner/factory must specify: eligible order and product states; whether each
measurement covers an entire order, selected products or a shipment, and how
multiple/partial measurements relate; what independently measured line evidence
is needed for multi-line orders; the source and identity of measurement evidence;
the permitted Warehouse command and precisely scoped readers; and what the user
does with a discrepancy before any finalization. Clarify the authoritative
comparison bases and whether an aggregate figure may be used for invoicing when
line prices or cutting services differ. No allocation formula, thresholds,
reweighing/correction authority or Shipping/invoicing lifecycle is assumed.

## Historical assessment verification and review

- Source inspection and independent engineering/security-oriented review both
  identified the missing capability and downstream contract gaps. No code change
  or regression test was made; there is no final-weighing command to exercise.
- The requested isolated PostgreSQL 18.6 representative run and targeted
  Chromium Warehouse final-weighing workflow are **not run**, because their
  target workflow does not exist. Current shell Node is 24.13.0, versus the
  project's 24.21.0 pin; no isolated database configuration was supplied in the
  session. Previously verified UAT-04, UAT-15 and UAT-16 evidence is retained
  only for the behavior and limits stated in those reports, not counted as new
  UAT-17 proof.
- UI/UX vendored verification passed: 75 files, pinned revision
  `b7d5353e0130feb8c5574ef1251f8a1db1873ccb`. No frontend correction was made.
- UAT-16 records pre-existing whole-project lint and boundary failures; these
  were not rerun and no new product code was introduced. They remain open.

UAT-06–08 blockers, unrestricted UAT-09–16 limitations, and UAT-22/UAT-23
traceability, disclosure and security carry-forwards remain unchanged. No
deployment, development reset, manual UAT restart, commit or push was performed.
