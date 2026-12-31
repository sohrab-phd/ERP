---
id: PLAN-IMPLEMENTATION-BACKLOG-001
title: Implementation Capability Backlog
phase: 12-implementation-planning
status: in_review
version: 0.29.5
owners: [chief-solution-architect]
depends_on: [APR-057, APR-056, APR-055, PLAN-P4D-DELIVERY-001, APR-054, APR-053, IMPL-P4C-001, APR-052, APR-051, APR-050, TOOL-UIUX-001, APR-049, APR-048, APR-047, APR-043, APR-042, APR-041, APR-040, APR-039, APR-038, APR-037, ADR-0001, ADR-0006, ADR-0007, ADR-0011, GOV-QUESTIONS-001, GOV-SLICE-HOMES-001]
last_reviewed: 2026-12-03
approval: null
supersedes: null
---

# Implementation capability backlog

UAT-11B is Owner accepted within the verified scope and retains instruction-mode
execution; unrestricted UAT-11B is not a PASS. Migration 0039 is pending development
application. Manager browser route creation and full optional demo provisioning
with 0039 remain focused deployment checks. [The delivery record](../uat/UAT-11B-STATION-AGNOSTIC.md) records the
focused evidence and remaining limits. The type-based UAT-11A/12 descriptions below
are historical; all existing UAT blocks and unresolved requirements remain open.

The Owner accepted UAT-12 Guillotine within its verified scope and authorized
UAT-13. Unrestricted UAT-12 remains blocked by the remaining factory requirements,
verification gaps and independent review. The Production Manager chooses the
appropriate stations and sequence per order and assesses machine suitability and
technical capacity. Station names and counts are configurable within supported
types. Machine specifications, capacity configuration, automated capacity validation
and equipment management are outside project scope; missing capacity configuration
is not a defect or acceptance blocker. Do not initiate UAT-12A. See the
[Owner decision](../00-governance/registers/DECISIONS.md#uat-12--scoped-acceptance-and-machine-capacity-boundary)
and [UAT-12](../uat/UAT-12-GUILLOTINE.md). UAT-06–08 remain blocked and UAT-09
through UAT-11A limitations remain unchanged.

The Owner accepted UAT-11A station instances for the scoped architectural
checkpoint; migration 0038 was applied to development. The [execution record](../uat/UAT-11A-EXECUTION-PLAN.md)
details evidence and remaining verification and unrestricted acceptance limits.
The shared instruction-mode workspace is accepted for this checkpoint; evaluate
operation-specific UI requirements in the respective UAT suites. Fresh
initialization without mandatory demo fixtures was verified in isolation.
UAT-06–08 remain blocked; existing UAT-09–11 limitations remain unless specifically
resolved by the recorded evidence.

UAT-10 Owner decision: persistent operational station responsibility is controlled
by the Production Manager within administrator-granted station eligibility, unique
per operator and station. Tasks remain station-owned; individual task assignment
is not required. Routine in-progress reassignment is rejected, with security
revocation immediately effective. This supersedes older station-filter-only UI
assumptions for the affected workflow; it does not authorize scheduling or handover.
See [station responsibility architecture](ROLE_WORKSPACE_UI_ARCHITECTURE.md).
Implementation and focused PostgreSQL/Chromium evidence are recorded in
[UAT-10](../uat/UAT-10-GENERAL-OPERATOR.md); migration 0037 was applied to development.
Independent review remains open; the Owner accepted
the implementation within its verified scope and requires no historical recovery mechanism.
Do not treat this partial verification as acceptance of UAT-06–08 or unrestricted UAT-09/10.

## Post-demo continuation — 2026-12-02

The Owner confirms demo completion and authorizes P5c implementation under the
standing development directive. The current sequence is **P5c traceability →
remaining role-specific interfaces → controlled P3 pilot preparation**. See the
[maintained status and P5c delivery record](GENEALOGY_TRACE_IMPLEMENTATION_STATUS.md#p5c-frontend-delivery--2026-12-02).
P5c is now functionally complete and verified: 443 unit tests, 483 complete real
PostgreSQL tests and five actual Chromium runners pass on stable source evidence.
Formal Owner acceptance is not recorded. Stop feature expansion after the local
P5c delivery commit; the remaining role-specific interfaces are next, with no
push, deployment or factory pilot authorized by this completion.
Prior demo-only/P5c-not-authorized sections below are historical. Accepted
milestones remain accepted; formal P5b acceptance, deployment and pilot readiness
are separate from demo completion. No prior milestone is restarted.

## Current P5a accepted; P5b discovery and detailed planning authorized

**P5a SOFTWARE ACCEPTED BY OWNER on 2026-11-17; NOT DEPLOYED.** The actual
Owner issued **OWNER DIRECTIVE — FORMAL P5a SOFTWARE ACCEPTANCE AND NEXT-PHASE
AUTHORIZATION** after reviewing the final delivery and evidence integrity under
[APR-057](../00-governance/approved-baselines/APR-057-p5a-production-planning-ui-implementation-authorization.md).
The [P5a delivery record](P5A_PRODUCTION_PLANNING_DELIVERY.md#formal-owner-software-acceptance--2026-11-17)
records the exact accepted snapshot, evidence, limits and closure procedure.
Accepted local results: 374 unit tests, 464 real PostgreSQL integration tests,
15 actual Chromium journeys, complete final-candidate D2, accessibility/reflow,
and independent Engineering/API, Database, Security and QA/UX reviews with required
findings closed. Closure read-only verification matched all 83 source/compiled
entries and the report's source digest. These are retained results, not fresh test
runs. Hosted CI was not executed. Historical PostgreSQL control-event termination
cause remains unresolved operational/environmental risk.

**P5b discovery and detailed planning ONLY are authorized immediately.** The
[maintained P5b plan](IMPLEMENTATION_BACKLOG.md#p5b-personal-operator-execution--discovery-and-detailed-plan)
reuses accepted Production contracts; implementation awaits design/governance
approval and exact matching controls. P5c implementation is not authorized.
No staging, commit, push, release, deployment, production database changes,
factory pilot/UAT, P5a expansion or optional improvements are authorized.
P4a deployment gate remains OPEN; P4d remains accepted/NOT DEPLOYED.

Current APR-057 gate/unlock and immutable approval baselines remain untouched.
The standalone immutable acceptance record is pending a separate one-path unlock
addition proposed in P5a delivery; the actual Owner acceptance itself is recorded
here and is effective. Existing allowed documentation paths suffice for this
recording and P5b planning. Earlier scope sections retain historical context;
this latest actual Owner decision controls current status.



## P5b Personal operator execution — discovery and detailed plan

### DEMO_GATE_P5B_INTEGRATED_UI — continuation and execution packet

See the [Windows factory demo delivery record](FACTORY_DEMO_DELIVERY.md) for
the current distribution, verification and external clean-install status. The
historical rehearsal results below remain the P5b implementation baseline.

#### P5b implementation and rehearsal evidence — 2026-11-22

The native execution workspace is integrated with the existing browser host.
Individual operators choose the customer covered by their ACT-OP grant and can
filter current-route work by Station, view prerequisites, record arrival and
declaration, start orders and operations, and complete operations with actual
inputs, outputs, residuals, scrap and intact WIP finalization. Manager routing,
issue and referral use the existing Planning workspace. Manager execution
readback includes completed orders awaiting closure. Existing account and
customer grants govern every read and command. Encrypted browser recovery
replays the original request after an uncertain result.

The execution browser endpoints are under `/ui-api/production-execution/v1`.
Production owns current-route, allocation, consumption and work views. Inventory
owns issued materials, WIP, Ledger and Balance evidence. The audit projection
reports original accepted command decision times and actor attribution. The
existing completion command owns posting and state changes. The browser
requires exact decimal quantities and server-confirmed results.

The four new PostgreSQL tests passed. They cover scoped work lookup, role and
customer denials, grant revocation for reads and retries, remaining allocation
vs physical weight, original accepted audit receipts including no-material
completion, issued input through WIP to final output, replay and manager closure.
On 2026-11-23 all 468 PostgreSQL integration tests passed. The final unit rerun
passed all 400 tests. Build, formatting, lint and import boundaries passed.

The final Chromium rehearsal passed on Chrome 157 with disposable PostgreSQL
18.6. Warehouse registers a 110 kg Coil and finds it in Inventory. Sales creates
and confirms MAKE demand. Planning creates the order and route, assigns and
issues that Coil. An individual operator selects Station work, starts the order
and operation, records station events and posts 110 kg of Sheet. The test drops
the completion response after commit. Recovery in the UI replays the same
request once without reposting stock. Planning closes the order.

A separate confirmed STOCK demand lets Sales request and activate a reservation
in the UI. Ledger and Balance agree at 110 kg on hand and 110 kg reserved. In a
second issued order, the authorized operator posts 96 kg output, 11 kg reusable
residual and 3 kg scrap. The output and residual have stock balances. Scrap
has a source fact and no stock unit. A 390 px RTL viewport check passed. The
harness supplies synthetic accounts, catalogue, customer, separate STOCK demand
and issued order. Database queries observe the posted facts and quantities.

Reproduce with the pinned Windows runtime and isolated DB described in the
[developer workflow](../../README.md#developer-workflow). Build with
`npm run build`, set `NODE_ENV=test` and run
`node --env-file=.env.local tools/test/p5b-chromium.mjs`. The harness checks
the disposable database before setup. Evidence is written to the ignored
`artifacts/tests/p5b-implementation` directory. Independent review findings
for switching active orders and retiring used pagination controls were fixed
and rechecked. Factory-scale load and wider accessibility coverage remain open
for operational qualification.

#### Baseline and confirmed scope

The pre-demo source baseline is `d0e8e604b0af26e647b5d9edc69ba12a4a2b8cec`
(`chore(checkpoint): preserve accepted ERP state before factory demo`). It includes
accepted P5a and P4a–P4d. P5b development uses Node 24.21.0, npm 11.19.0 and
PostgreSQL 18.6. The latest tracked migration is
`0019_inventory_visibility_indexes.sql`. The Pilot roadmap remains the source of
next-slice sequencing after the demo. P5c awaits explicit Owner direction.

The Owner confirmed customer-scoped ACT-OP work filtered by Station. Each
operator uses an individual account. Recording residual or scrap requires OP
and the same customer’s PLAN `productionDisposition=true` on that account.
Stock for MAKE is issued without a STOCK reservation. The demo presents STOCK
reservation separately so that physical on-hand weight can be observed directly.

#### Acceptance register and rehearsal seed

The local rehearsal evidence below covers the integrated demo workflow. The
Owner controls client presentation and operational rollout.

| Criteria | Current evidence |
| --- | --- |
| AC-01 | Chromium logged in and out as Warehouse, Sales, Planning and an individual operator. |
| AC-02..03 | Chromium posted a Coil receipt. The test reconciled 110 kg in Inventory. |
| AC-04..05 | Chromium created and confirmed MAKE demand and activated a reservation for separate STOCK demand. Physical stock remained 110 kg. |
| AC-06..07 | Chromium created and released a linked order with a selected route. Scoped multi-operation results are covered by PostgreSQL tests. |
| AC-08..13 | Chromium opened customer-scoped station work, started an operation and posted actual consumption, output and completion. |
| AC-14 | PostgreSQL tests verified WIP transfer, final output and material limits. Chromium recovered a lost completion response without duplicate stock posting. |
| AC-15 | PostgreSQL tests verified original actor/time evidence, including empty operation completion. Chromium recorded entry and declaration for Station work. |
| AC-16 | The main Chromium journey uses the normal browser interface from receipt through closure. Synthetic setup and the separate confirmed STOCK order use the test fixture. |
| AC-17 | Build, all 400 unit tests, all 468 PostgreSQL integration tests and the final Chromium rehearsal passed. |
| AC-18 | Repeated Chromium rehearsals passed on the disposable Windows/PostgreSQL fixture. Factory-scale qualification remains open. |

Initial presentation script: initialize only approved synthetic configuration and
individual accounts/grants in an isolated acknowledged test environment; log in
as warehouse and receive material; inspect physical kg; as Sales create demand
and demonstrate reservation on a separate stock branch; as manager create and
route a production order, allocate/issue unreserved material and refer work; as
an individually authorized operator inspect station work, start the order and
operation, record actual input/output and permitted leftovers, complete operations
in the chosen route; as manager inspect attributable receipts and complete/close
the order. Reconcile canonical inventory and state, then repeat from isolated
setup. Perform the core business steps through the UI. Use test setup for accounts,
catalogue and customer data, and the separate confirmed STOCK order.

The Owner retired recurring milestone hook registrations. Standing development
authorization covers this work and the existing APR records remain historical.

The original P5b-r1 design follows for traceability. The implementation evidence
and current authority above govern delivery.

### Goal, users, source trace and boundaries

Let individually authenticated operators find current customer-scoped Station
work, record arrival/declaration, start and complete routed operations with exact
material accounting, and leave attributable evidence visible to the manager.
Dependencies: accepted MAKE/Inventory/IPS/Identity/Sales backend; accepted P5a
route/allocation/issue/referral and browser shell/recovery principles. P5a software
is accepted but uncommitted; P5b implementation must preserve its accepted snapshot
and separately reconcile its own exact authorized paths before any product write.

Authoritative evidence, in precedence order:

- [P5a accepted scope and evidence](P5A_PRODUCTION_PLANNING_DELIVERY.md), APR-057
  D1/D2; reuse its route, material issue, disclosure and uncertainty semantics.
- [APR-025 actual Production policy](../00-governance/approved-baselines/APR-025-production-scope.md),
  [MAKE delivery](SLICE_MAKE_IMPLEMENTATION_STATUS.md), [MAKE plan](SLICE_MAKE_PLAN.md)
  and [ADR-0020](../00-governance/adrs/ADR-0020-atomic-routed-production.md).
- [Factory personal-account/Entry/Referral clarification](../00-governance/team-answers/OQ-003.md),
  2026-09-30, and later 2026-10-09 policy. About ten operators; Station is physical,
  never an account. A person may work at several Stations. No personnel-assignment
  or station-specific grant contract exists. Login does not record arrival.
- [Live OQs](../00-governance/registers/OPEN_QUESTIONS.md): OQ-003/009 remain treating
  only for unrelated skip/reorder, abort/rework/compensation/conversion branches.
  Normal full/partial consumption, WIP/final and disposition are resolved by APR-025.
  OQ-004 catalogue/Order Code details remain first-go-live inputs, not permission
  to create a unique Inventory Unit for every tiny piece or invent a catalogue.
- Actual [Production contracts](../../apps/backend/src/modules/production/contracts.ts),
  [service](../../apps/backend/src/modules/production/production-service.ts),
  [Identity disposition check](../../apps/backend/src/modules/identity/service.ts),
  [Inventory production owner](../../apps/backend/src/modules/inventory/production.ts),
  [P5a read service](../../apps/backend/src/modules/production/browser-reads.ts)
  and [material discovery](../../apps/backend/src/infrastructure/postgresql/inventory-production-discovery-store.ts).
  Sources outrank Graphify edges; local query located owner/service dependencies.

Exclude P5c forward/backward trace navigation, graph rendering, new genealogy
projection or sources; exclude scheduling, personnel assignment, station accounts,
new roles, station access policy, process loss/tolerance, route skips/reorder,
post-post correction, stop/cancel/rework, issued return and warehouse conversion.
No QC, portal ordering, automatic reservation/shipping/Sales closure, notifications
infrastructure, framework/dependency/schema/index additions or factory activation.
Capturing source/result identities during posting is required P5b traceability;
exploring that lineage across receipts/shipments remains P5c.

### Reuse inventory: exact commands and state distinctions

Reuse the existing v1 envelope, targets, empty preconditions and engine validation.
No new business command, combined automatic state transition or permission is
proposed. Seven OP commands plus the remaining PLAN terminal command are:

| Command / target | Current authority and meaning | Proposed operator/manager control |
| --- | --- | --- |
| StartProductionOrder / production-order | OP; RELEASED -> IN_PROGRESS | Separate order-start confirmation; operation start alone does not start the order |
| CompleteOperationPartial / production-order | OP; IN_PROGRESS -> PARTIALLY_COMPLETED with some but not all operations complete | Explicit partial-order progress action; not partial posting of an operation |
| CompleteProductionOrder / production-order | OP or PLAN; IN_PROGRESS/PARTIALLY_COMPLETED -> COMPLETED, all operations complete | Separate terminal confirmation, without automatic Sales closure |
| CloseProductionOrder / production-order | PLAN only; COMPLETED -> CLOSED | Bounded manager terminal action in P5b; does not release original material |
| RecordStationEntry / production-operation | OP; live order and noncompleted current-route operation | Arrival event with system time; no start/post/assignment |
| DeclareStationCompletion / production-operation | OP; live order and noncompleted operation | Nonposting report; no approval or operation completion |
| StartProductionOperation / production-operation | OP; PLANNED -> IN_PROGRESS, all predecessors completed | Show route position and prerequisite reason |
| CompleteProductionOperation / production-operation | OP; IN_PROGRESS -> COMPLETED on a live order | Atomic material/result submission; no second partial completion of the same operation |

The first seven non-Close actions are not all prerequisites for one another.
Entry, declaration and PLAN referral are independent source events, never hidden
posting gates. Current backend permits operation start while order is RELEASED;
order completion still needs IN_PROGRESS/PARTIALLY_COMPLETED. Guide the user with
explicit start/progress controls instead of silently rewriting those semantics.
Declaration currently cannot be recorded after operation completion; label it as a
nonposting report while the operation remains live. Referral stays PLAN in P5a;
no automatic next-Station referral/arrival or forced equality of timestamps.
Repeated Station names are distinguished by operation UUID and route position.
No promise of station assignment, exclusive claim or scheduling priority.

### Functional journey and proposed bounded browser contracts

Personal login -> choose an existing exact-customer OP grant -> Station filter ->
work list -> order/operation -> arrival/start/report or material-completion form ->
explicit review/send -> accepted/rejected/uncertain result -> current readback.
Station is a view filter, not authorization. Recommend all current-customer work
per existing OP permission, never a fabricated "assigned to me" queue. Show
blocked predecessors separately from executable work; terminal order access is
read-only except accepted terminal commands. No queue implies exclusive ownership.

Propose a separate closed adapter namespace `/ui-api/production-execution/v1/`
with POST read routes (under existing UI transport conventions):

| Proposed route | Minimum response and owner |
| --- | --- |
| customers/query | Only currently granted exact-customer OP contexts; Identity owner, no commercial/customer-master browse |
| work/query | Current-route operation ID, order/Sales/item references, Station/position, operation/order states and predecessor status; Production owner |
| work/detail | One coherent order/route/operation snapshot, current permitted controls and bounded activity receipts; Production owner |
| materials/query | For that order only: issued sources and own usable WIP with kind/location, exact current physical kg and remaining authorized consumption; Inventory and Production owner ports |
| activity/query | Paged Entry/declaration/referral and available material source facts with their own system times and source links; current operation state separately; Production owner; OP scope plus minimal existing PLAN manager readback |
| commands | Fixed allowlist above with command-specific current role checks; OP never gets Close/Referral/plan/allocation/issue authority |

These are proposed new browser disclosures, not existing public routes. Manager
readback must expose OP declarations/arrival/completion: P5a referral-only readback
cannot inform the manager of declarations. Reuse the existing manager detail panel
and on-demand refresh after P5b authorization, with no message bus/push service or
claim of active notification. Production has no COMPLETION source-fact kind or
operation completed-at field; an empty-material completion writes no source fact.
Show completed state without inventing a completion timestamp. Material fact times
label those facts only; never infer completion time from the latest fact, arrival
or declaration. The caller's durable command response is its own result receipt,
not a universal Production history event. A new audit/outcome history disclosure
would require an explicit owner-port/design proposal and is not included here.
PLAN can retain existing P5a context selection; no
OP customer-list expansion to unrelated PLAN/commercial grants. Manager controls
expose only CompleteProductionOrder/CloseProductionOrder, never OP-only completion.

Default page 25, maximum 100 plus sentinel; deterministic keyset paging, scoped
filtering BEFORE LIMIT. Work filters: Station enum, order/operation ID, live order
state and operation state. Current-route membership and exact installation,
authority/customer scope apply in every query. Sign cursors to session, current
role/scope, normalized filters and route; reject changed context/filter reuse.
Refresh after competing writes; reads never promise an executable lock/claim.

Reuse read snapshot composition, safe errors, CSRF/Origin/body-size/duplicate-field
checks and final current-authority validation on private errors/success. ACT-OP
cannot call P5a's ACT-PLAN-only reads. Reuse safe parsing/paging/store mechanics
where appropriate, not a wholesale role widening of the Planning service. Publish
narrow owner ports in the accepted dependency direction; host adapters share one
REPEATABLE READ READ ONLY snapshot. Minimize customer/commercial data and actor
identifiers; history exposes only attribution required for operational receipts,
never sessions, private grants, contact data or internal orderBinding.

P5a material browse lists AVAILABLE unissued stock; it cannot supply completion
inputs. Inventory owns physical lifecycle/issue/origin/Ledger evidence; Production
owns allocation, cumulative consumption and WIP/finalization evidence. New read
ports derive per-Unit authorized remaining kg and actual stock coherently, including
shared-source allocations, and offer only usable own-order WIP/finalization.
Never compute a total from a truncated facts/allocation page or equate physical
remainder to allocation capacity. Use exact owner-side aggregation with verified
bounds; overflow/drift/missing evidence makes the whole actionable result
unavailable. Large-history plans must prove bounded work with existing structures;
if that fails, return with an evidence-backed index/design proposal before changes.
No cross-module SQL writes or Balance-driven substitute for Ledger truth.

Outputs currently require a location UUID and descriptive kind. Show bounded labels
from existing authorized context where available, retain isolated UUID fallback
and clear labels when necessary; do not invent a Location master/list, fixed
catalogue, default location, automatic kind mapping or order-code identity. Actual
first-go-live material/location configuration is a pilot prerequisite. The design
can be implemented and verified using approved synthetic fixtures.

### Exact completion, attributable disposition and recovery

The completion form mirrors inputs, outputs, residuals, scraps and finalizeUnitIds.
Each bounded list has at most 32 entries; outputs plus residuals at most 32. Generate
fresh derived Unit UUIDs once in the saved intent, never per retry. Inputs carry
actual unitId/kg; outputs carry kg/kind/locationId and actual sourceUnitIds;
Residual carries a consumed source; Scrap carries kg/source without a stock Unit.
Server generates batch/fact identities. No free-text claimed actor or manager.
Preserve the accepted HTTP command admission limit of 4096 bytes and duplicate/
depth validation, independently of larger internal kernel limits. Preflight the
actual UTF-8 serialized envelope before saving/sending; show actionable size errors
without dropping rows or changing quantities. The 32-entry list maxima do not imply
that 32 inputs plus 32 derived rows fit one public HTTP request. Never split a
single operation into multiple completion postings; one completion closes it.
A larger P5b envelope is excluded unless separately proposed and approved with
resource/security verification if actual workflow evidence requires it.
Tiny pieces may be grouped under the accepted tracking grain, not mandatory
per-piece identities. Display exact kg as strings; no binary-float calculation.

Review consumed = new outputs + new Residual + Scrap exactly. Outputs become WIP
before the last required operation, final at the last; the user cannot override
disposition with a label. Existing intact own WIP may finalize only at that last
operation, without being new kg or a second stock post. Inputs, outputs, residuals
and finalized IDs are disjoint; source-subset lineage capacity remains enforced.
Reject excess cumulative allocation/WIP consumption and stale physical stock.
Show unconsumed original remainder separately; it remains restricted and is not
silently returned, classified or counted in the mass balance. Applicable actual
Coil-to-Sheet measurements use whole kg; do not generalize that to every process.

No-material Station completion is supported by empty arrays when current engine
guards permit it; do not invent quantities. Empty arrays and intact-WIP-only
finalization need dedicated browser/PG scenarios. Distinguish nonposting activity,
material completion, order completion and closure visibly.

Residual/Scrap submission requires ACT-OP plus current same-account/customer
ACT-PLAN productionDisposition=true, including post-lock/replay checks. OP alone
can complete a no-leftover operation. A manager's name, separate browser approval,
role switch or an OP declaration cannot authorize another account's posting.
If actual factory staffing requires an OP to post leftovers based on a DIFFERENT
manager's decision, that is an unsupported workflow requiring a separate Owner
business/contract decision; this plan proposes no two-person approval mechanism.
Existing policy needs no reopening for the same-account workflow.

Persist an encrypted exact intent before send, including all generated identities,
namespace independent of P5a, account/person/role/customer and complete envelope.
Reuse proven recovery behavior via narrowly reviewed code reuse without migrating
P5a ciphertext or a broad refactor. Same-tab interlocks span every workspace;
cross-tab/session fencing plus server authorization/locks/idempotency govern races.
Lost/timeout/uncertain-COMMIT remains unresolved until identical-key recovery under
current authority; readback cannot certify that a particular intent failed.
Retain unresolved intent through navigation and avoid duplicate sends/new UUIDs.

### UI acceptance intent

Keep native HTML/CSS/TypeScript and existing Persian RTL industrial tokens; no new
framework/fonts/services/design system. Large clearly labelled primary controls,
keyboard operation, visible unobscured focus, useful empty/loading/rejection states,
field-linked errors and a focused multi-error summary. Retain exact entered values
on validation failure; distinguish drafts from accepted server evidence. Unit IDs,
kg and system timestamps use isolated LTR rendering without changing values.
Completion review groups actual input, result/WIP, Residual, Scrap and intact-WIP
finalization, with separate declaration and posting explanations. Show customer,
Station/route position and affected material at confirmation. Preserve manager
navigation and P4a-P4d interlocks; check warehouse handoff, Sales order references
and production floor small-screen/keyboard use without expanding their permissions.

Mandatory complete UI skill/governance read; local 75-file verifier PASS. Applicable
quick-reference accessibility, touch, forms and responsive rules reviewed; generic
local error-summary search matched Focusable Error Summary. Existing native stack
has no matching framework-stack preset; no framework recommendation was applied.
These are planning checks; no new UI/browser behavior was implemented or tested.

### Verification proposal, sequence and Definition of Done

After design and exact execution authority, implement in dependency order:

1. Owner read ports and bounded coherent OP work/material/activity DTOs; scoped
   current-role admission and read negatives before UI actions.
2. Fixed command adapter and separately encrypted intent/recovery, then core
   no-leftover single-route journey, arrival/declaration and manager readback.
3. Full partial-consumption, WIP/final, multi-source/split/merge and authorized
   leftover/finalization forms; order progress/terminal controls and error UX.
4. Complete verification, independent reviews/fixes, accurate delivery evidence,
   Owner software acceptance; Git/release/deployment remain separately governed.

DoD requires actual Windows pinned preflight/format/lint/boundaries/typecheck/build,
unit and complete real PostgreSQL integration root gate, actual Chromium and
independent Engineering/API, Database, Security and QA/UX review with all required
findings closed. Hosted CI status must be explicit; no historical proof relabelled
as fresh execution. Check the actual isolated disposable DB, distinct restricted
runtime/owner roles, acknowledged reset and recovery admission before DB-changing
tests; PostgreSQL termination cause remains unresolved environmental risk.

Required observable proof includes:
- Granted/foreign/missing customer/order/operation/Unit and repeated-Station routes;
  revoked session/role/disposition, stale cursors/routes and private-error races;
  no OP access to Planning commercial/material browse or manager commands.
- Arrival/declaration/referral distinct timestamps with no quantity/lifecycle post;
  all predecessor guards, empty-material completion, explicit order start/partial/
  completion/PLAN close; declaration after posting rejected without false success.
- Full/partial allocation consumption, own WIP carry-forward/finalization,
  multi-parent capacity, exact mass balance, source/stock overflow, foreign WIP,
  duplicate derived IDs and no invented loss, second Scrap stock-out or return.
- Real-PG simultaneous same/different-key/principal completions and overlapping
  material, issue/reservation/dispatch competition; current grants rechecked after
  lock waits; audit/outcome/Inventory failures, actual process crash and uncertain
  COMMIT recover the same key with atomic facts/Units/Ledger/Balance/audit/outcome.
- Actual Chromium personal OP and permitted dual-grant disposition journeys,
  manager readback, saved-intent reload/relogin/lost-response and competing-tab
  negatives; keyboard/focus/Tab, RTL timestamps, mobile/desktop 200%/400% reflow,
  accessible field errors and P4a-P5a navigation/interlock regressions.

D2 proposal for approval: reuse P5a's absolute API p95<=2s/p99<=4s and browser
view/full lookup p95<=3s/p99<=6s, zero correctness/isolation failures. Five-minute
writer baseline, five-minute 20-lookups/min normal and 40/min peak, 20 sessions
(19 HTTP + one actual Chromium), 100/200 lookups with 5/10 actual browser journeys
included. Use independent valid stateful fixtures: each of eight proposed commands
once/minute, plus unchanged P5a and Sales/Receiving/reservation/Dispatch writer
classes at their approved baseline rates/budgets; never count rejected impossible
state transitions as successful workload. Retain raw samples/counts/pacing/locks/
plans and distinguish sparse command tails from population estimates.

History/skew: reuse 20000 orders across ten customers and 20000 allocations,
10000 under one selected order, interleaved foreign rows, 1/4/16-operation routes
and repeated Stations; 30 additional lookups. Add the largest valid completion fitting the unchanged 4096-byte HTTP envelope
as success/performance proof, plus list-limit and 32-input/32-derived oversize
rejection cases. Exercise large paged activity/consumption histories with
incomplete/overflow negatives. Verify every completion effect atomically, including high-contention
and permitted no-material paths. Existing indexes first; no silent schema/index,
threshold change, workload reduction or factory-capacity claim. Retain P5a accepted
snapshot/evidence; a changed shared surface requires affected regression plus the
final mandatory gate, not reopening accepted P5a business decisions.

### Only required Owner decisions and current readiness

**D1 — approve this bounded functional/disclosure design:** personal exact-customer
OP Station-filtered work visibility (not station ACL/assigned-person queue), minimal
OP material/WIP/activity reads and PLAN manager readback/terminal controls; unchanged
commands and same-account disposition. This is new browser disclosure approval,
not a claim that a new business policy is required. If station-only access,
personnel assignment, automatic referral enforcement or separate-manager approval
is actually mandatory, identify that requirement before approving this design;
those unsupported branches require their own bounded decision and contract work.

**D2 — approve the verification/workload proposal above.** Then prepare exact P5b
implementation path/command manifest and required matching governance authority;
do not begin runtime/API/SQL/UI/test implementation from discovery permission.
Routine owner-port/DTO/UX implementation choices within approved D1 need no repeated
Owner approval. New schema/index/dependency or changed policy still needs separate
explicit authority if evidence demonstrates it is necessary.

The core slice is technically design-ready on existing business contracts; no
unresolved normal mass-balance/route/disposition business rule was found that
requires guessing. It is NOT implementation-authorized, operationally configured,
software accepted or pilot-ready. Catalogue/location setup and actual people/grants
remain factory preparation; no named personnel are fabricated. Separate immutable
P5a acceptance archival path approval is documented in P5a delivery and does not
block this discovery. Independent planning review and closure: PASS, 2026-11-17.
`p5b_plan_review` independently inspected Engineering/API/Database/Security contracts
and acceptance controls; `p5b_ux_plan_review` independently inspected QA/UX/factory
source trace and verification feasibility. Both rechecked corrected text and closed
all required findings: explicit completion-state versus source-timestamp provenance,
and 4096-byte HTTP success/oversize boundaries with no split posting. These are
static planning reviews, not product/runtime/browser verification or software
acceptance. Local skill verification passed all 75 files; all 880 local file
references in the seven closure/planning pages resolve; git diff --check passed.
Read-only closure rechecked 83 source/compiled hashes and the compact source digest;
protected gate/unlock hashes and retained evidence are unchanged. No product suites,
DB changes, Git writes or optional P5a improvements were performed.


## Current P4d — software accepted; not deployed

**P4d SOFTWARE ACCEPTED; NOT DEPLOYED. Factory UAT / pilot NOT AUTHORIZED.**
The actual Owner issued **OWNER DECISION — P4d SOFTWARE ACCEPTANCE** on 2026-11-16,
limited to the final verified source snapshot within APR-055 D1/D2. The focused
read-only closure check matched all 45 retained source/document entries and both
verification tools before documentation edits; measured source/compiled hashes and
retained passing receipts agree. No expensive suite was rerun.

Formal immutable [APR-056](../00-governance/approved-baselines/APR-056-p4d-owner-software-acceptance.md) records the actual Owner decision.
The separately authorized one-path amendment is applied and validated: **77 paths /
33 unchanged commands; 166/166 admission/denial probes PASS**. The canonical gate
stays byte-identical at APR-055; all prior evidence is preserved. Local commits
remain pending Owner execution. Codex made no Git writes. Manual commands cover
exactly 38 product paths and seven delivery/governance documents plus APR-056.

P4a's migration-wide deployment gate remains **OPEN**; P4b's existing exception is
unchanged; P4c remains accepted and **NOT DEPLOYED**. Historical PostgreSQL shutdown
cause remains **UNKNOWN**. D2 is synthetic local evidence, not demonstrated factory
capacity. Native Codex interception and hosted CI remain unverified. No push,
deployment, factory UAT/data/pilot, P5 implementation, schema/index change or
deployment-gate closure is authorized. Next backlog capability is P5a Planning /
managerial workflow, requiring separate Owner authority; no work on it is started.
Stop at acceptance recording and Owner-executed local commits. Ready to push: **NO**
until commits exist, and no remote push is authorized by this task.

## Earlier P4c software acceptance — 2026-11-15 (historical)

[APR-054](../00-governance/approved-baselines/APR-054-p4c-owner-software-acceptance.md) records the actual decision.

**P4c SOFTWARE ACCEPTED BY OWNER — NOT DEPLOYED.** The actual Owner's
2026-11-15decision accepts product `ef4314123a7c2501c086a4a0aef5dedf597f3463` and
reviewed documentation/control `98e610a2fcacab90f3a5695464c191a8706e8598`, only
within APR-053 D1–D7. The decision retains all irreversible/partial operational
limits and existing evidence, including failed attempts; it does not resolve them.

P1 Purchasing, P2 Receiving, P4a Inventory, P4b Sales and now bounded P4c Reservation
interfaces are Owner software accepted. The accepted backend capabilities remain
unchanged. [Implementation/evidence](P4C_IMPLEMENTATION_STATUS.md) and
[accepted package](P4C_OWNER_ACCEPTANCE_PACKAGE.md) retain verification, limitations
and synthetic-performance scope. This is not whole-ERP operational readiness or a
numeric completion percentage.

P4a's migration-wide writer-overhead deployment gate remains **OPEN**. P4b's
APR-051 documented exception/UNKNOWN cause and APR-052 acceptance remain unchanged.
No push, deployment, factory pilot/UAT, migration/index, product/business-command
change or P4d/P5/other implementation is authorized. P4d discovery/design is only
the next proposed interface, requiring separate authority. Stop after this local
documentation-only closure; no completed test or performance suite is rerun.

## Earlier P4c — implemented and verified; Owner software acceptance pending — 2026-11-15 (historical — before APR-054)

**IMPLEMENTED AND VERIFIED — OWNER SOFTWARE ACCEPTANCE PENDING.**
[APR-053](../00-governance/approved-baselines/APR-053-p4c-reservation-ui-implementation-authorization.md)
authorizes the delivered Sales-only Reservation workspace under D1–D7: bounded
discovery/context/stock/detail, whole-Unit new requests, separate informed
activation and encrypted recovery/interlock. No new backend capability or formal
Owner acceptance is implied. [Implementation evidence](P4C_IMPLEMENTATION_STATUS.md),
[Owner review package](P4C_OWNER_ACCEPTANCE_PACKAGE.md),
[execution plan](P4C_IMPLEMENTATION_PLAN.md) and
[applied gate scope](P4C_GATE_RECONCILIATION_PROPOSAL.md) own the exact boundaries.

Verification is 311 unit/437 complete real-PG and 24 actual Chromium checks, with
overlapping focused/historical evidence retained without adding their counts. D7 approved synthetic
workload/absolute budgets and final engineering/API, database, QA and security
reviews PASS; no required findings remain. Gate evidence retains 81 exact paths,
34 exact commands and 19 passing probes. Final snapshot C differs from full root
verification snapshot A only in four test/tool files; both prior failed D7 attempts
and exact source bindings remain in the implementation record.

Native Purchasing, Receiving, Warehouse Inventory and Sales are Owner accepted in
their bounded P1/P2/P4a/P4b scopes. Reservation is verified and awaits the Owner's
software acceptance decision. Next proposed capability is **P4d Shipping/dispatch
discovery and design**, requiring separate explicit authority; later Production,
personal execution, trace and remaining role-specific interfaces are unfinished.
No numeric whole-ERP completion claim follows. P4a's migration-wide deployment
gate remains OPEN; P4b APR-051's documented relative-writer exception and UNKNOWN
original cause remain unchanged. No migration/index/schema, new business policy,
push/deployment/pilot or next-slice implementation is authorized.

## Earlier P4b software acceptance — 2026-11-08 (historical accepted baseline)

[APR-051](../00-governance/approved-baselines/APR-051-p4b-performance-decision.md) records the actual Owner-approved workload, absolute budgets and
relative-writer-regression exception. The original relative requirement did not
pass; both results and causal uncertainty remain retained. Existing evidence
verifies the absolute budgets at its documented scopes; no more relative-only
investigation is authorized. [Final acceptance package](P4B_OWNER_ACCEPTANCE_PACKAGE.md).
**P4b — SOFTWARE ACCEPTED BY OWNER**, recorded by [APR-052](../00-governance/approved-baselines/APR-052-p4b-owner-software-acceptance.md) at
`7f30a6f26b6e53c6152d6851f90d1f5ed844f69a`, with closure documentation
`e16aab8271a9c3ec0e1b118f63245b767d1f0ca7`. Original relative failures
and UNKNOWN cause remain retained under APR-051. No new product, migration/index,
push, deployment, pilot, P3/P4c/P4d/P5 or other slice is authorized. P4a's
migration-wide writer-cost deployment gate remains OPEN; operational UAT,
environment/security, backup/restore and training prerequisites remain. P4c
Reservation UI is only the next proposed capability, awaiting separate explicit
authorization. Software acceptance is not entire-ERP readiness. Earlier snapshots
below are historical.

## Earlier P4b implementation before APR-051 — 2026-11-08 (historical)

[APR-050](../00-governance/approved-baselines/APR-050-p4b-sales-ui-implementation-authorization.md)
supersedes the earlier design-only boundary below. Operational Sales UI, exact
personally granted customer discovery, six unchanged commands and narrow Inventory
candidate reads are implemented and correctness-verified in the current delivery.
[Implementation evidence and remaining gates](P4B_IMPLEMENTATION_STATUS.md).
P4b is NOT ACCEPTED. Numeric performance budgets require explicit Owner approval;
new indexes/migrations require a separate evidenced grant. No adjacent slice, P3,
push, deployment or pilot is authorized. P4a's migration-wide overhead gate remains.

## Earlier P4a acceptance and proposed workstream — 2026-11-07 (historical)

[APR-049](../00-governance/approved-baselines/APR-049-p4a-owner-acceptance.md)
formally accepts P4a Warehouse Inventory Visibility at exactly
`6c0fbbbed05eeb81ccf7564b2bbd7cfc7caebf10`. The three Inventory read contracts,
native Persian RTL interface and five measured indexes are accepted within
D1–D4. Verification passed 271 unit tests, the complete 398-case PostgreSQL run
and 25 actual Chromium checks. All required review findings are closed.
[Accepted P4a delivery](P4A_IMPLEMENTATION_STATUS.md).

P1, P2 and P4a are accepted software interfaces. The thirteen bounded backend
acceptances retain their scopes. The actual 2026-11-07 Owner directive authorizes
**P4b Sales UI DISCOVERY AND DESIGN ONLY**. The
[capability matrix](P4B_SALES_EXISTING_CAPABILITIES_AND_GAP_MATRIX.md),
[workflow/contracts](P4B_SALES_UI_WORKFLOW_AND_CONTRACT_DESIGN.md),
[OPEN decision sheet](P4B_IMPLEMENTATION_AUTHORIZATION_DECISIONS.md) and
[review/readiness](P4B_DESIGN_REVIEW_AND_READINESS.md) define the proposed increment.
P4b implementation is NOT AUTHORIZED / NOT IMPLEMENTED / NOT ACCEPTED. Stop for
Owner decisions and separate bounded implementation authority. P4a Warehouse
visibility grants no Sales access; P4c/P4d/P5/P3 remain outside this task.

The [reviewed tooling work](UI_UX_SKILL_GOVERNANCE.md) addresses skill reproducibility
before the next frontend implementation stage. Before deployment or
operational performance acceptance, measure representative migration-wide write
overhead against the pre-0019 schema. That performance gate remains open.
The current task permits design/governance Markdown, reviews, validation and one
local documentation-only commit; no product, schema or executable gate changes.

## Prior Owner priority and P2 acceptance — 2026-11-05 (historical)

[APR-047](../00-governance/approved-baselines/APR-047-p2-owner-acceptance-software-first-roadmap.md)
formally accepts bounded P2 at `f6ef316c711474775b158e8d12fea4a885f2f368` after
independent PASS WITH NON-BLOCKING OBSERVATIONS. SEC-P2-01-NAV/WF-P2-01 closed;
historical257trigger UNKNOWN and retained as nonblocking, not diagnosed. P1/I2 and
thirteen backend capabilities retain their accepted scopes. Hosted CI was not run
during the independent local review; acceptance is not factory readiness.

Software-first planning order: P1accepted → P2accepted → **P4a Inventory visibility/
discovery (next proposed)** → P4bSales/fulfillment assessment → P4cReservation →
P4dShipping/dispatch → P5aPlanning/managerial workflow → P5bPersonal execution →
P5cGenealogy/trace → remaining role-specific administration/purchasing/invoice and
other approved interface gaps → **P3controlled factory pilot** after its unchanged
software/infrastructure/UAT/operational prerequisites. See the
[bounded roadmap](ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md#software-first-roadmap--owner-priority-2026-11-05)
and [concise P4a proposal](P4A_INVENTORY_VISIBILITY_SCOPE_PROPOSAL.md).

P4a is PROPOSED / NOT AUTHORIZED / NOT IMPLEMENTED; missing read contracts, role/
origin/state scope and browser admission need explicit separate Owner authority.
No new Inventory write is proposed. P4b–P5c/later interfaces are not complete merely
because backends are accepted. P3 remains pending/NOT AUTHORIZED/NOT COMPLETED/
NOT ACCEPTED. Current scope permits only documentation/proposal/validation and one
local governance commit, no implementation, pilot, push or deployment.

## Earlier reconciliation — 2026-11-04 (historical)

The actual Owner continuation instruction authorizes only SEC-P2-01/WF-P2-01
remediation and then read-only unfinished-work/UI assessment. Corrections are
locally committed at `8554a1e6958cc0d9e2529f7994c9babcdd7ec6bd`; P2 remains
in_review, pending separate independent follow-up PASS and explicit Owner
acceptance. [Prioritized A–F register and13-capability UI matrix](ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md)
are the current execution proposal; [fresh verification](P2_REMEDIATION_REPORT.md)
does not accept the increment. Thirteen backend capabilities and P1 remain accepted.

No demonstrated missing backend has still-applicable implementation authority in
this inventory. UI gaps, operational P3 prerequisites and policy-dependent future
commands are separate. P3 is NOT AUTHORIZED/NOT COMPLETED; P4/P5 before P3 require
an explicit Owner roadmap adjustment, and every bounded product slice requires
its own authority and acceptance. No push or rollout.

Historical scope/OQ/out-of-scope text below is not a current blanket work grant.
In particular: SRC-007/APR-042/043 supersede unresolved I2 decisions and the early
nonunique receipt-code statement; accepted MAKE resolves normal route/completion/
disposition policy but not stop/cancel/rework/warehouse conversion. Sales now has
the accepted RecordFulfillmentMake extension; dispatch consumes reservations but
does not implement Sales closure. Old candidate command names never establish
current implementation or permission. Current phase and exact accepted owner
contracts resolve conflicts; original acceptance records/OQ statuses are preserved.

Current [APR-043](../00-governance/approved-baselines/APR-043-i2-backend-acceptance.md)
formally accepts I2 implementation b585fd795fb0276bc936af254c6d56fd7e3bcbe8 after
focused evidence verification. I1/I2 are accepted; thirteen backend capabilities
remain accepted. [Delivered behavior/results](I2_IMPLEMENTATION_STATUS.md) and
[60-ID executable trace](I2_IMPLEMENTATION_TRACE.md) distinguish retained I1,
implemented I2, executed cross-stage evidence and governed exclusions.

All ten SRC-007 business answers and APR-042 capacity/transaction conditions remain
unchanged. I1/legacy receiving compatibility includes the intentional new duplicate
code guard; unknown technical material types are rejected, never mapped to OTHER.
Rollout historical/catalogue checks do not authorize backfill or data rewriting.

Only acceptance documentation is authorized now. The next appropriate activity is
one consolidated end-to-end purchase-to-receiving backend requirements audit using
accepted I1/I2 and executed evidence; identify it only, do not execute it here.
No new design/gap-analysis cycle, runtime increment, gate/unlock, push, UI/UAT,
production deployment, corrections, Finance, QC or device integration authority.

## Earlier scope/status — APR-040 design-only instruction (historical)


[APR-039 formal Owner acceptance](../00-governance/approved-baselines/APR-039-i1-backend-acceptance-i2-clarification.md)
accepts I1 implementation e3462fcfc4eaebbedb0d3a323bda7e0ae72d59c4 after the focused
read-only evidence check. Twelve capabilities are now Owner accepted; I2 is absent.
[Existing delivery results](I1_IMPLEMENTATION_STATUS.md) and [60-ID trace](I1_IMPLEMENTATION_TRACE.md)
remain the accepted evidence, not a fresh full test execution. No I1 design is reopened.

The next task is only [unresolved I2 business decisions in Persian](I2_BUSINESS_DECISIONS_FA.md):
B02/B03, non-PO B01/B04, changed-W1 B05, exceptions B06, receiving-only B07/B08,
minimum evidence/escalation B09 and business meaning/authority for D10 material
classification. Confirmed facts stay settled. Answers feed a bounded I2 design
and separate implementation approval; no I2 design/code/migration/permission or
gate expansion is authorized now. B10 historical linking remains excluded; no push.

## Earlier delivery status (historical; current acceptance is APR-039)


[APR-038](../00-governance/approved-baselines/APR-038-i1-implementation-authorization.md)
is the actual bounded Owner implementation authority after accepted APR-037 design.
I1 original order/line registration, exact shared catalogues for both PROC/WH and
original-order queries are implemented. [Delivery evidence](I1_IMPLEMENTATION_STATUS.md)
and [60-ID code/test trace](I1_IMPLEMENTATION_TRACE.md) provide actual verification.
No I2 functionality or policy closure, stock writer or new Owner-accepted capability
is implied. The next work requires Owner review and separate I2 scope/policy authority;
no push is authorized. Earlier design-only statuses below are historical.

## Earlier status (historical; effective I1 authority is APR-038)


Current task [APR-037](../00-governance/approved-baselines/APR-037-i1-detailed-design-acceptance.md):
formal Owner acceptance of all14I1 detailed-design decisions with explicit conditions.
R1 Option A CLOSED; exact values/Jalali/catalogues/identity/integrity/capacities are
accepted design. [Implementation DRAFT](I1_PURCHASE_ORDER_IMPLEMENTATION_AUTHORIZATION_DRAFT.md)
is ready for separate bounded Owner authorization; execution and gate/unlock remain
NOT AUTHORIZED/UNCHANGED. No new backend capability or product tests are claimed;
eleven accepted capabilities remain. Actual PG compatibility precedes future code,
and mandatory real-PG/security/concurrency/recovery/regression proof remains future.
No push; prior reviewed commit's remote presence is unverified.

## Earlier task history

APR-036 recorded R1 Option A and prepared the design-acceptance package only;
its pending-design-approval state is superseded by APR-037, not its execution stop.

Earlier task: [APR-035](../00-governance/approved-baselines/APR-035-i1-final-design-review.md),
focused final documentation review/corrections only. [Final dispositions](I1_PURCHASE_ORDER_FINAL_REVIEW.md)
leave reference-equivalence R1 OPEN for Owner decision; factory scope is resolved.
Numeric/UTF8/calendar/PG/resource recommendations are conditional, not accepted.
No new capability/gate or I2 readiness. Stop for Owner review; no remote push.

Earlier task: [APR-034](../00-governance/approved-baselines/APR-034-i1-detailed-design.md),
Step 3 detailed DESIGN of I1 only. [Six proposed specifications](I1_PURCHASE_ORDER_DOMAIN_DESIGN.md)
cover operational orders/lines, shared catalogue add/select by both roles,
factory-wide reference identity, exact values/Jalali, scoped reads, PostgreSQL
atomicity/recovery and 60-ID future acceptance. No executable code/contracts/SQL/
permissions/tests, new capability or gate change. Stop for Owner technical design
acceptance and separate bounded implementation authorization. I2 remains separately
blocked by its actual policy/design dependencies; no push status is assumed.

Previous task: [APR-033](../00-governance/approved-baselines/APR-033-i1-policy-clarification.md),
Step 2 analysis accepted at local b8666b7; push unconfirmed. Focused documentation
and I1 readiness only. [SRC-005 / policy amendment](../02-domain-business-architecture/PURCHASE_RECEIVING_I1_POLICY_AMENDMENT.md)
resolves the specified B01/B07/B08 business portions and adds 12 supplemental
requirements: I1 includes operational orders/lines/lookup PLUS shared extensible
Material Type/Quality/Color add/select by BOTH ACT-PROC and ACT-WH. No third-party
approval or extra register field; catalogue addition is distinct from PO editing,
B06 acceptance and stock. Technical-class separation, exact representation and
catalogue identity/races remain design work, mapping before I2 stock.
I1 is ready for explicit Owner Step 3 authorization with no demonstrated business
blocker; Step 3 and implementation remain unauthorized. No runtime/grant/enum/gate
change or additional backend capability. All I2-only residuals remain scoped open.

Previous task authority: [APR-032](../00-governance/approved-baselines/APR-032-inbound-gap-analysis.md),
Step 1 accepted/push confirmed; Step 2 code-informed gaps and architecture analysis only.
[Accepted baseline/23 fields/trace](../02-domain-business-architecture/PURCHASE_RECEIVING_REQUIREMENTS_BASELINE.md)
and [preliminary reconciliation/F01–F08 reassessment](../02-domain-business-architecture/PURCHASE_RECEIVING_RECONCILIATION.md)
record new confirmed PO/line/multi-arrival/unit/discrepancy/visibility facts and
explicit architecture conflicts. The earlier optional ticket plan is on hold for
reassessment and is not the new workflow's implementation scope. The
[Step 2 package](PURCHASE_RECEIVING_TECHNICAL_GAP_ANALYSIS.md) maps all 48 requirements,
open business/design dependencies and two PROPOSED backend increments: operational
PO/lines/lookup, then coherent receiving/stock/lineage/progress/visibility.
Stop for Owner review before Step 3; no API/SQL/runtime/grant/dependency/product gate
change or new implementation backlog authorization is created. Later visibility/UI,
corrections/restoration, device integration, UAT and production cutover remain tracked.

Historical planning direction: [APR-030](../00-governance/approved-baselines/APR-030-weighbridge-clarification-preparation.md),
Owner acceptance/confirmed push of scope review `8f9920322e295f5a18576a00a7c147f2fb0df017`.
Eleven backend capabilities remain accepted, including Finance-Lite invoice-evidence
`67e3346dc93584123885cefb228c960f8940a7f6`; see [committed progress](FINANCE_LITE_IMPLEMENTATION_STATUS.md#overall-committed-capability-progress).
Finance-Lite remains partial. That earlier task (§10) was final factory clarification and
conditional implementation preparation only: [response form](../00-governance/WEIGHBRIDGE_FACTORY_CLARIFICATION.md),
[plan/contract/DoD](WEIGHBRIDGE_IMPLEMENTATION_PLAN.md). Optional initial atomic ticket
evidence is preferred, not product-authorized. Factory decisions and explicit Owner
product gate/unlock approval remain required before implementation. No unlock
expansion; UAT/deployment and monetary/payment/accounting/correction branches remain separate.

Historical foundation status: the Owner authorized implementation in APR-018 from baseline
e80a04b15ddf93451cc79ccf81722f564912596d. The recorded canonical grant covers
SLICE-ENVELOPE, now accepted; historical false/pending statements below are
the original planning snapshot. Continue dependency-aware scope/design/review
under [DEVELOPMENT_WORKFLOW.md](DEVELOPMENT_WORKFLOW.md), reconcile each next
bounded product grant with current authorization and resolve only inputs used
by that behavior. Windows-only validation is effective; no factory answer or
OQ status changes here.

This is an ordered engineering plan under the Project Owner's trusted-agent
decision of 2026-10-04. It does not authorize implementation, approve a baseline,
close an OQ, or require OS adversarial containment. Native-autonomy installers,
parent ACL hardening and ProgramData enforcement are outside this backlog.
The historical readiness grant was `implementationAuthorized=false`; current bounded implementation authority is recorded above and in CURRENT_PHASE. Backlog prose does not self-authorize a new scope.

SLICE-ENVELOPE remains the first slice. Foundation setup is part of that slice,
not a separate business implementation. Its non-business fixture exercises the
command envelope before production identity, inventory, sales or finance exist.
The accepted Modular Monolith, Node.js/TypeScript and PostgreSQL baseline stays.
No broker, distributed transaction or event-sourcing infrastructure is required.

This document elaborates the sequence summarized in the repository README. The
existing ROADMAP_AND_SLICES, SLICE_HOMES, command catalogue and module ownership
remain the homes for canonical identifiers. Capability headings without a
`SLICE-*` identifier are backlog groupings, not new command or slice identifiers.
Every implementation work item must cite its existing canonical home before
authorization. A listed architecture command is not factory-confirmed procedure.

## Canonical homes and bounded delivery order

The accepted [roadmap](ROADMAP_AND_SLICES.md),
[home register](../00-governance/registers/SLICE_HOMES.md) and
[work-item kinds](WORK_ITEMS.md) control identifiers. The capability order below
is a dependency plan, not renumbered slices. After envelope and identity/IPS,
receipt may precede stock fulfillment to supply inventory; a verified fixture
may instead exercise STOCK before real purchasing. No mandatory PO is invented.
Later details remain bounded plans until their affected policy is available.

| Capability/increment | Existing home | Required ownership/bundle |
| --- | --- | --- |
| Generic envelope and initial audit/test host | SLICE-ENVELOPE | kern-command, host-backend, mod-identity-audit; no Ledger |
| Sole stock kernel and inventory reads | SLICE-IPS | mod-inventory-posting / ACT-IPS |
| Receipt/intake and optional later PO lifecycle | SLICE-PURCHASE | WI-BUNDLE-GR = PostGoodsReceipt + Lot/Unit/Ledger; Procurement orchestrates, IPS posts |
| Sales inquiry/quotation/demand/unfulfilled | SLICE-STOCK commercial prefix | mod-sales; no stock/finance-table writes |
| Reservation / shipment / Finance-Lite | SLICE-STOCK | WI-BUNDLE-RESERVE, WI-BUNDLE-DISPATCH, WI-BUNDLE-PAY remain indivisible |
| Production/allocation/leftover identity | SLICE-MAKE | WI-BUNDLE-COMPLETE-OP contains WI-BUNDLE-RESIDUAL, never a later commit |
| Human receipt ticket / device adapter | SLICE-PURCHASE | ADP-WEIGHBRIDGE commands same WI-BUNDLE-GR |
| Visibility portal / finance export | SLICE-STOCK reads | ADP-PORTAL / ADP-GL-EXPORT; no order-write or statutory GL |
| Reporting/events/print shared foundation | SLICE-ENVELOPE infrastructure home | ADP-REPORT/ADP-LIVE/ADP-PRINT labels do not expand the exact first-slice scope |
| Source-linked reversal | SLICE-REVERSE | New compensation command/new key; original facts retained; SV-013 distinct human on GR reversal |
| Balance / Genealogy reconstruction | SLICE-RESTORE | Ledger versus DATA-GEN-001 source facts are separate rebuild inputs |
| Opening facts | SLICE-CUTOVER | ADP-CUTOVER/OpeningStockImport remain guarded; not PostGoodsReceipt |

Identity is shared mod-identity-audit infrastructure, not a new SLICE identifier.
Queries travel with the owning producer as SLICE_HOMES specifies. Genealogy
projection work reads producer facts; GenealogyRebuild retains its RESTORE home.
A host label is not a separate deployable service. All TASK-IMPL citations
required by WORK_ITEMS must be prepared only after final human authorization.

## Entry and exit rules

A = true implementation-start requirement; B = prerequisite for the affected
later slice; C = UAT evidence; D = cutover/go-live prerequisite; E = safe technical
defer; F = future/outside current MVP. These are timing classifications, not
question answers. The live OPEN_QUESTIONS register controls recorded status.

Before SLICE-ENVELOPE, complete generic durable idempotency and transaction/audit
semantics, its technical freeze, physical design, acceptance-test specification
and relevant independent engineering review. Final human baseline/scope
authorization follows. Factory role mappings, commercial procedures, production
disposition, device protocols and opening-stock source files are B/C/D for their
affected slices; they do not prevent this generic foundation. Abandoned OS
enforcement is not an A prerequisite.

For each later slice: authorize its bounded scope, resolve only B inputs used by
that behavior, preserve `GUARD_OPEN_POLICY` for missing policy, and demonstrate
its acceptance tests before broadening scope. A missing optional branch must
remain inaccessible/rejected; do not implement an invented default. Synthetic
integration fixtures are test evidence, not factory decisions or cutover stock.

All writes use the owning module's public command/port. Orchestrators pass one
application-owned PostgreSQL transaction context across the accepted bundle;
they never write another module's tables. Read projections cannot become write
paths. Every command slice inherits the frozen envelope, current authorization,
durable replay, audit, concurrency and compensating-correction contracts.

## 1. SLICE-ENVELOPE — deterministic foundation and command execution

- **Objective/dependencies:** establish the backend host, frozen package/runtime
  setup, PostgreSQL transaction adapter and generic command/query envelope after
  final human authorization. No business slice is required.
- **Use cases:** non-business test command fixture; accepted and rejected first
  outcomes; identical retry; mismatched command, target, material payload,
  principal or scope; uncertain retry; authenticated query fixture. The fixture
  is not a new factory command and is never enabled as a production business API.
- **Invariants/persistence:** ADR-0011 owns bound request identity, durable outcome
  and audit replay semantics. One accepted transaction contains its fixture fact,
  durable outcome and command audit; rejection cannot commit business effects.
  No Ledger, Balance, reservation, shipment, invoice or production tables.
- **Tests:** crash-before/after commit, lost response, concurrent duplicate,
  distinct-key duplicate fixture fact, key-reuse conflicts, current-access denial,
  cross-principal nondisclosure, durable rejection, audit count and atomicity;
  clean deterministic install, typecheck/build and real PostgreSQL integration.
- **Acceptance:** frozen first-slice spec and all acceptance cases pass from a
  clean checkout; uncertain retry resolves by the same bound key; no duplicate
  fixture fact; no stock/business write path exists. Test-only principal fixture
  cannot authenticate production requests.
- **Out of scope/residuals:** actual login product/person mappings (B), quantities,
  prices, public domain commands, frontend, distributed workers, deployment and
  factory UAT data (C/D). Detailed choices belong to the technical/physical freeze.

## 2. Identity and authorization capability

- **Objective/dependencies:** replace fixture-only request context with the
  selected production identity/session boundary and explicit permission checks;
  depends on envelope and its trusted-principal/scope contract.
- **Use cases:** personal-account login/logout, session validation, revocation,
  module-command access and customer-scoped reads. Canonical command/query names
  are taken from security/application homes; no new `ACT-*` mapping is inferred.
- **Invariants/persistence:** identity owns accounts/session evidence; audit owns
  attribution evidence. Personal accounts only; no shared Station account.
  Login is not Station Entry. Organizational title is not command permission.
  Current access is checked on replay before revealing the stored result.
- **Tests:** revocation, unauthorized command, same-user/different-scope isolation,
  another-principal key conflict without outcome disclosure, personal attribution,
  session expiry and audit redaction. No credentials or secrets in routine logs.
- **Acceptance:** every externally reachable command/query has an explicit policy
  and attributable principal; fixture route disabled; no implicit super-admin.
- **Out of scope/residuals:** OQ-019 domain mappings/delegates (B) must precede
  affected domain permissions; actual operator population is C/D. Future Quality
  roles are F. Authentication product choice is a technical B for this slice.

## 3. SLICE-IPS — inventory posting kernel

- **Objective/dependencies:** enforce stock invariants through the sole writer;
  depends on envelope, domain authorization and the frozen decimal design.
- **Use cases:** implement only canonical IPS ports required by the next bounded
  receipt/reservation flow. Nested `ConsumeUnitPartial`, `ConsumeUnitComplete`,
  `CreateResidualUnit` and `PostScrapMovement` are not standalone user workflows.
- **Invariants/persistence:** `ACT-IPS` owns unit quantity, immutable Ledger and
  rebuildable Balance. kg is the only stock quantity; never negative inventory;
  no direct Balance edit; exact decimal arithmetic; correction adds compensating
  facts linked to originals. Module-owned constraints and locks enforce the rule.
- **Tests:** concurrent depletion, duplicate business fact with a different key,
  rollback across Ledger/Unit/Balance, precision boundaries, projection rebuild
  and bypass-import checks. Rebuild changes no stock facts or audit meaning.
- **Acceptance:** no application/UI/adapter can post via another writer; a failed
  posting leaves quantity and evidence unchanged; owner constraints survive races.
- **Out of scope/residuals:** OQ-001 technical quantity/arithmetic scale is B here;
  conversion factors and automatic weight-difference classification remain B only
  for branches needing them. No production completion, opening stock or warehouse
  Coil-to-Sheet transformation is introduced by this kernel slice.

## 4. SLICE-PURCHASE receipt increment — intake and stock visibility

- **Objective/dependencies:** receive and inspect accepted inventory facts through
  IPS; depends on posting kernel and appropriate identity/authorization.
- **Use cases:** canonical `PostGoodsReceipt` orchestration and inventory reads.
  Intake records Internal Code, Count, Weight and Type. Count is descriptive.
  Receipt does not assume a mandatory Purchase Order. A physical intake screen
  does not write the Ledger itself.
- **Invariants/persistence:** accepted receipt bundle is PostGoodsReceipt + Lot +
  Inventory Unit + Ledger in one PostgreSQL transaction; inventory writes remain
  IPS-owned. Procurement orchestration calls owners. Standalone incoming Sheets
  have no fabricated Coil parent. Normal stock-in yields AVAILABLE under current
  guards after commit; current MVP has no mandatory incoming Quality gate.
- **Tests:** duplicate receipt, partial failure, unauthorized receipt, measured-kg
  handling, standalone-Sheet trace, unit/lot linkage, balance reconstruction and
  rejection when a required receiving policy is missing.
- **Acceptance:** physical receipt evidence and its single stock fact reconcile;
  queries agree with committed Ledger truth; accepted receipt never double-posts.
- **Owner-confirmed normal manual policy:** APR-021 permits personal ACT-WH only,
  no mandatory PO/ticket; Internal Code is nonunique. Stable receipt document UUID
  plus bound command key covers replay; no guessed cross-document deduplication.
- **Out of scope/residuals:** device identity/discrepancy/returns policy is later B;
  OQ-011 automatic scale integration is B for that path, with accepted human
  ticket fallback. OQ-015 opening-stock tooling/cutover is separate B/D. No
  invented procurement tolerance or warehouse transformation command.

## 5. SLICE-STOCK — Sales, reservation and shipment capability

- **Objective/dependencies:** support demand, reservation and stock dispatch with
  explicit domain boundaries; depends on envelope, identity and usable inventory.
  Deliver small increments: demand/confirmation, reservation, then shipment.
- **Use cases:** `ConfirmSalesOrder`, `RequestReservation`, `ActivateReservation`,
  `DispatchShipment`, `CloseSalesOrder`. Amendment/cancel commands such as
  `RequestSalesOrderCancel`, `ConfirmSalesOrderCancel`,
  `RecordUnfulfilledDemand` and `ReopenAsInquiry` remain architecture candidates
  until the affected factory procedure/authority is established. `SalesOrderChange`
  is a required change-record concept in state documentation, not a separately
  enumerated command in APP-CMD-001; do not mint it as a new catalogue command.
- **Invariants/persistence:** Sales owns demand/lifecycle; reservation owner calls
  IPS for reserved state/quantity inside the accepted ActivateReservation bundle.
  Shipping orchestrates DispatchShipment + stock exit atomically through IPS.
  One ACTIVE reservation per Unit; REQUESTED occupies no active slot; no stealing
  or confirmed-SO TTL. Earlier confirmation wins active competition. Reservation,
  allocation, consumption and shipment remain distinct.
- **Tests:** simultaneous reservation, no-steal, dispatch rollback/replay,
  partial fulfillment with default zero tolerance, retained valid remainder,
  cancellation authorization and payment-independent closure. Payment, invoice
  issue and DELIVERED alone must not close the Sales Order.
- **Acceptance:** fulfillment/cancellation/authorized-unfulfilled closure follows
  the accepted rule; shipment posts stock once; Sales writes no finance or stock
  tables; branches with missing authority reject under `GUARD_OPEN_POLICY`.
- **Out of scope/residuals:** prices/tax/currency/rounding (B for commercial
  amounts), normal complete-reserved-Unit shipment policy answered APR-024 (no financial prerequisite); exceptional/delivery procedures deferred, change/cancel
  effects (B), nondefault OQ-006 tolerance (B when introduced), FIND-026 expiry (B
  before expiry). Frontend product and customer ordering portal are not implied.

## 6. SLICE-MAKE — production and genealogy source facts

- **Objective/dependencies:** model the accepted per-order operation lifecycle
  and atomic production completion; depends on inventory and relevant Sales
  demand/identity. Implement only operations whose policy is sufficiently known.
- **Use cases:** `StartProductionOperation`, `CompleteProductionOperation` and
  canonical pre/post-post correction/abort commands only after their home and
  factory stop/cancel semantics are resolved. Entry/Referral are separate events,
  not aliases for Start/Complete; they do not automatically post stock.
- **Invariants/persistence:** Production owns lifecycle and route; owners persist
  consumption/output/Residual/Scrap source facts through their ports in DATA-TX-001.
  Completion consumes/posts output and leftover once through IPS. Residual is a
  human reusability disposition; no numeric cutoff. `PlaceResidualUnit` is not
  a second quantity post; `ScrapUnit` destiny is not another scrap quantity post.
- **Tests:** simultaneous completion, rejection after partial work, lost response,
  consume/output/residual/scrap atomicity, per-order route versions, skipped
  Stations, personal attribution and compensating correction lineage.
- **Acceptance:** one authorized completion commits its entire bundle or none;
  Station screens cannot write Ledger; source-fact links preserve distinct Coil,
  Sheet, Inventory Unit and Order identities; no fabricated per-tiny-piece Unit.
- **Out of scope/residuals:** OQ-003 lifecycle/routing model (B), OQ-009 disposition
  record and consumption semantics (B), output/WIP/process-loss policy (B for
  affected behavior), OQ-004 identity catalogue (B/C/D). Warehouse opened-Coil
  remainder to Sheet conversion is the separately Owner-authorized FACT-03/C-07
  transaction under [ADR-0021](../00-governance/adrs/ADR-0021-internal-coil-conversion.md);
  it is not folded into customer-order completion. Implementation verification is
  recorded in [UAT-16](../uat/UAT-16-COIL-TO-SHEET.md). Current QC stays F.

## 7. Genealogy projection and trace capability

- **Objective/dependencies:** expose reproducible material/order trace; depends on
  the source-fact-producing slices required by each trace, not on Ledger alone.
- **Use cases:** canonical genealogy reads and `GenealogyRebuild`; no
  `EditGenealogy`. Add package/shipment/rework traces only when their source-fact
  producer exists and its workflow is resolved.
- **Invariants/persistence:** projection owner reconstructs Genealogy Link from
  Lot Origin, Consumption, Output, Residual, Scrap, Package, Shipment and Rework
  source-fact families. Source owners retain truth. No direct foreign-table write
  and no universal fabricated Coil ancestor. Order Code is practical order-level
  trace for associated pieces/scrap, not a substitute for Inventory Unit identity.
- **Tests/acceptance:** rebuild after restore matches source facts; correction
  links preserved; duplicate facts not multiplied; standalone Sheet remains
  Coil-independent; authorized customer trace cannot expose another customer.
- **Out of scope/residuals:** new rework entity/workflow, universal part serials,
  editable genealogy, automatic business correction; identity gaps are B.

## 8. SLICE-PURCHASE purchasing increment — procurement where applicable

Owner [APR-027](../00-governance/approved-baselines/APR-027-purchasing-evidence-scope.md)
authorizes the bounded completed-purchase and optional sent-proforma recording
increment. See [actual implementation/evidence](SLICE_PURCHASE_IMPLEMENTATION_STATUS.md).
Organization-scoped ACT-PROC recording fields/authority are answered for this
increment; the candidate PO lifecycle and other residual branches below remain
unconfirmed. No stock/financial effect or supplier master/approval is introduced.

- **Objective/dependencies:** add only confirmed purchasing coordination around
  established intake; depends on receipt, authorization and supplier/policy inputs.
  Its position can precede production if purchasing evidence becomes available.
  Stock receipt must not wait for an invented mandatory Purchase Order workflow.
- **Use cases:** purchases/proformas recorded as factory evidence; canonical
  `ApprovePurchaseOrder` and `SendPurchaseOrder` are architecture candidates,
  not confirmed factory approval roles or lifecycle. Implement candidates only
  after the corresponding B procedure is answered.
- **Invariants/persistence:** Procurement owns purchasing records and orchestrates
  owners for receipt; only IPS writes kg. Proforma is not customer invoice,
  supplier approval, payment approval or inventory post.
- **Tests/acceptance:** approved lifecycle cases, unauthorized approval, duplicate
  receipt orchestration, partial/cancel/correction effects and no foreign table
  writes; accepted procurement records reconcile without a second receiving path.
- **Out of scope/residuals:** supplier master ownership, selection/approval,
  mandatory purchase link, discrepancy/quantity/cancel/return effects and financial
  terms are B. No inferred Procurement Manager or purchasing tolerance.

## 9. Finance-Lite capability

- **Objective/dependencies:** record agreed commercial evidence and payment
  allocation without becoming legal GL; depends on Sales, envelope and identity.
- **Use cases:** canonical invoice/payment recording and `AllocatePayment` only
  after required commercial/payment policies are resolved. Recorded invoice
  issue, record and external-upload responsibilities remain distinct.
- **Invariants/persistence:** Finance-Lite owns invoice/payment/open-balance facts;
  AllocatePayment + invoice open-balance is one accepted transaction. It never
  writes Sales lifecycle or stock. Invoice/payment states do not close orders.
  Exact money arithmetic; corrections add linked compensating facts.
- **Tests/acceptance:** concurrent allocations, duplicate allocation, rollback,
  over/partial allocation according to confirmed policy, customer isolation and
  money precision; allocation balances reconcile and order state is untouched.
- **Out of scope/residuals:** price ownership/version, cutting fee, tax/currency,
  invoice numbering/timing, payment recorder/link/allocation/correction/credit
  policy, deposit/deadline and cheque/note handling are B. No invented values.
  Legal GL/accounting connector is F; unnamed external upload is separate B.

## 10. Weighbridge adapter and human fallback

- **UAT-17 follow-up authorization:** Production Manager declares selected
  production-backed Sales lines complete against actual finished evidence; that
  declaration gates production-backed final weighing and further production.
  Independently measured line weights are allowed. Forward migration 0045 adds
  the immutable Sales per-line supply assignment needed for mixed readiness;
  each line uses exactly one method. Existing orders are not backfilled. See
  [UAT-17](../uat/UAT-17-FINAL-WEIGHING.md) for verification and remaining blockers.
  The Owner accepted the verified scope; unrestricted UAT-17 remains blocked.

- **UAT-17 Owner authorization:** the bounded manual commercial final-weighing
  capability is authorized separately from receiving ticket and device work below.
  It records complete-order actual whole kg independently of stock and production,
  with narrow Warehouse and Sales access; no inferred line allocations, tolerance,
  delivery, invoicing, correction or reweighing authority. Implementation and
  verification status are maintained in [UAT-17](../uat/UAT-17-FINAL-WEIGHING.md).

- **Latest evidence (2026-10-20):** SRC-004 and the [Step 1 baseline](../02-domain-business-architecture/PURCHASE_RECEIVING_REQUIREMENTS_BASELINE.md)
  show broader operational purchasing/receiving dependencies; W1 accepted per-unit
  stock, W2 mandatory waybill consignment and W3 optional destination consignment
  cannot be reduced to an optional printed-ticket extension. [Reassessment](../02-domain-business-architecture/PURCHASE_RECEIVING_RECONCILIATION.md)
  is documentation only. Device/separate ticket capture and all implementation
  remain unauthorized; Step 2 waits for Owner review. Historical bullets below
  describe the earlier conditional scope, not approved current implementation.
- **Current authority/status (2026-10-11):** scope review accepted/pushed by Owner;
  APR-030 authorizes [factory clarification](../00-governance/WEIGHBRIDGE_FACTORY_CLARIFICATION.md)
  and [conditional contract/DoD preparation](WEIGHBRIDGE_IMPLEMENTATION_PLAN.md) only.
  Candidate implementation BLOCKED / NOT AUTHORIZED. Owner prefers optional initial
  atomic Procurement-owned ticket evidence with ordinary receiving unchanged.
  Factory policy remains pending; no twelfth backend capability delivered.
- **Objective/dependencies:** attach attributed weight evidence to accepted
  receiving/commercial flows; depends on the consuming domain command and
  integration authorization. Device work can proceed independently when known.
- **Use cases:** human ticket entry/fallback and later `ADP-WEIGHBRIDGE` adapter
  invoking accepted commands. No direct adapter database posting command.
- **Invariants/persistence:** evidence is owned by the receiving/commercial owner;
  adapter is a commander, never Ledger writer. Final commercial weight is not a
  second stock truth. Measured/expected difference is shown, not automatically
  acceptable, process loss, Residual or Scrap.
- **Tests/acceptance:** repeated/reordered tickets, unavailable device, attribution,
  stale/invalid evidence and authorized fallback according to approved rules;
  envelope retry identity is not physical-ticket identity. Source identity/reuse
  scope and receipt cardinality must be approved before source dedup tests can pass.
- **Out of scope/residuals:** device/model/protocol/location/identity block the
  automatic path, not inherently a human-only branch. Existing APR-021 personal
  ACT-WH normal manual intake is approved without mandatory ticket; exact physical
  ticket operator/custodian, fields, source identity/cardinality, ticket read policy,
  linkage timing and unusable-print handling remain open for this candidate.
  Actual ticket validation is required before delivery/UAT. Automatic difference
  thresholds need separate policy if requested. No fallback elimination, assumed
  protocol, commercial effects, correction/restoration or UI in the first candidate.

## 11. Portal visibility and reporting/audit capability

- **Objective/dependencies:** provide scoped, read-only customer/operational views;
  depends on identity and the relevant committed domain/projection sources.
- **Use cases:** canonical query catalogue reads, approved portal documents,
  trace/report/audit searches. Reporting can be delivered incrementally alongside
  each producer; first envelope audit is not deferred until this stage.
- **Invariants/persistence:** customer/object scope enforced before reads; portal
  never places orders or posts stock; reports do not reinterpret invoice/payment
  as Sales closure. Read projections are reconstructible and not authoritative
  commands. Audit access and logging redact credentials and restricted payloads.
- **Tests/acceptance:** cross-customer access, direct-object-reference denial,
  revoked access, query side effects, audit linkage/replay and report-to-source
  reconciliation; approved views contain only committed permitted facts.
- **Out of scope/residuals:** OQ-010 document list is B; user isolation/UAT C.
  Prices and portal requests/order writes are F; prices are not shown by default
  and internal genealogy is not dumped to customers. No new analytics warehouse is needed for MVP.

## 12. SLICE-REVERSE / SLICE-RESTORE — correction and recovery

- **Objective/dependencies:** exercise source-linked corrections and recoverable
  projections; depends on the domain facts and policies being corrected. Add
  domain correction tests with their producer; this stage integrates recovery.
- **Use cases:** only canonical compensating commands, `BalanceRebuild` and
  `GenealogyRebuild`; no direct Ledger, Balance or genealogy editing.
- **Invariants/persistence:** source owners create compensating facts; Inventory
  posts through IPS. Ledger-to-Balance and source-facts-to-Genealogy rebuilds are
  separate reconstruction paths. Durable outcome/audit/fact state is restored consistently. Because accepted
  recovery allows an RPO window, restore can lose acknowledged outcomes:
  command admission stays fenced until history is reconciled under the envelope
  recovery contract; absence after lossy restore does not justify reposting.
- **Tests/acceptance:** correction chain, repeated correction, interrupted rebuild,
  database restore then rebuild/retry, permissions and audit continuity. Recovery
  meets accepted RPO 60 minutes/RTO 8 hours with daily backup/off-site copy at
  release evidence time; no rebuild manufactures new stock facts.
- **Out of scope/residuals:** affected correction policies are B; backup product,
  retention and live recovery proof are C/D under OQ-016. No Event Sourcing or
  automatic reversal merely because an order changed.

## 13. Integration, UAT, SLICE-CUTOVER and rollout

- **Objective/dependencies:** verify end-to-end operational behavior and migrate
  confirmed opening facts after usable authorized slices exist; go-live approval
  is separate from permission to begin the first implementation slice.
- **Use cases:** intake-to-stock-to-reservation/production-to-shipment and
  commercial allocation journeys; customer visibility; confirmed external upload;
  candidate `OpeningStockImport` only after OQ-015/OQ-019 procedure is resolved.
- **Invariants/persistence:** existing owners and Ledger remain the only truth;
  import uses bounded owner commands and reconcileable source identity. Import
  cannot create a second stock ledger or be assumed identical to PostGoodsReceipt.
  One entity/site remains current scope.
- **Tests/acceptance:** migration dry run, duplicate source retry, opening balance
  reconciliation, signed source totals, business UAT, actual volume/load/security
  checks, restore/fallback drills, operator training and rollback/reconciliation
  runbooks. Cutover proceeds only with confirmed owners, freeze and sign-off.
- **Out of scope/residuals:** OQ-014 real volumes (C/D), OQ-015 source files/codes/
  signers/freeze (B/D), OQ-019 named UAT/cutover people (C/D), OQ-016 retention/
  backup tooling (D), ADR-0008 deployment topology (B before deployment). Future
  Quality, multi-site/legal GL and optional stored-function posting are E/F.

## Canonical reconciliation and review evidence

Reviewed directly on 2026-10-04 after hook retirement: ROADMAP_AND_SLICES,
WORK_ITEMS, SLICE_HOMES, module ownership/dependency map, command catalogue,
invariant/state/transition/side-effect/concurrency catalogues, production posting
kernel and genealogy projection, MVP rules, actor responsibility and customer
isolation, together with README, CURRENT_PHASE, live DECISIONS and complete
OPEN_QUESTIONS factory evidence. [Independent domain review](REVIEW_DOMAIN_BACKLOG.md)
records corrections and B-F residuals. Receipt's earlier erroneous STOCK home
is repaired to PURCHASE; no accepted home or atomic bundle is relocated.

This freezes the ordered capability backlog and its invariant/ownership boundary
under delegated technical authority, not a human-approved implementation baseline
or detailed distant-slice design. Exact first-slice scope and acceptance contract
remain in TECHNICAL_FREEZE and SLICE_ENVELOPE_PHYSICAL_DESIGN; the backlog cannot
expand them. Real factory policy/principal mappings remain B/C/D; Quality and
portal requests/order writes remain F. Production human disposition and separate
mass-balance-policy residuals are explicit, not closed by architectural prose.
No OQ answer/status, gate, approval evidence, unlock or product file was changed.

Current Owner production policy update (2026-10-09): the bounded SLICE-MAKE consumption, WIP/final, exact mass-balance and authenticated managerial disposition prerequisites above are resolved by the actual [Owner decision](../00-governance/approved-baselines/APR-025-production-scope.md). Implementation resumes; earlier pending preparation text is historical. OQ-003/OQ-009 stay treating for unrelated branches.
