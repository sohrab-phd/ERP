# UAT-11 — Punch station

## Scoped assessment after deployment — 2026-12-26

**The Owner accepts the verified UAT-11 Punch workflow within its documented
scope and authorizes progression to UAT-12.** Unrestricted UAT-11 acceptance
remains blocked, and this decision does not close the limitations below. No new
manual UAT is claimed.

The combined evidence supports configurable physical instances, independent
grants and responsibilities, rename with preserved route identity, operator
entry, and measured Punch completion into the manager's pending queue followed
by explicit successor dispatch. UAT-11A's isolated evidence also reconciles
ledger/balance and forward/backward genealogy; see its [execution record](UAT-11A-EXECUTION-PLAN.md).
The original browser scenario separately verified synthetic instructions, material
identity, measured inputs, validation, attribution and audit. The deployed
application includes the accepted corrections. The shared instruction-mode
workspace is acceptable for this assessment; no approved Punch requirement has
been shown to require a separate workspace.

Remaining Punch-specific limits: the scenario used synthetic instructions and
measurements, so actual factory Punch specifications, dimensions and any additional
required workflow remain to be established with the Owner. Approved quantity
matching and other applicable quantity/weight boundary behavior lack complete
Punch-specific end-to-end coverage. No additional defect is confirmed from the
available evidence; these gaps cannot be closed by assuming factory rules.
Independent engineering/security/database/QA review of the Punch corrections
remains unavailable, and the scoped UAT-11A review is not a full final-diff review.
These are retained limitations, not a review pass.

Carry comprehensive station-catalog performance, cursor tampering and foreign
session reuse, and broader reliability coverage into UAT-23. The specific UAT-11A
catalog and security limitations remain open in that suite, as do wider device and
accessibility coverage and UAT-10's independent review. UAT-06–08 remain blocked;
UAT-09, UAT-10 and UAT-11A limitations are unchanged.

Development deployment on 2026-12-26 applied migration 0038 and runtime grants
after a readable backup; all 38 checksums matched. Focused station creation,
operator permission, manager responsibility and automatic entry smoke checks
passed, and isolated demo-free initialization and explicit administrator bootstrap
were verified. See the [deployment record](UAT-11A-EXECUTION-PLAN.md#development-deployment-and-fresh-initialization--2026-12-26)
for evidence and limits. These results do not constitute unrestricted acceptance
of UAT-11 or UAT-11A.

## UAT-11A implementation follow-up

The Owner accepted the UAT-11A physical-station architecture within its scoped
checkpoint; this does not constitute unrestricted UAT-11A or UAT-11 acceptance.
Isolated PostgreSQL evidence now combines measured Punch completion, manager
pending-dispatch visibility and explicit dispatch with inventory and genealogy
checks. A newly configured non-PUNCH station was also exercised without any
PUNCH station in its installation. See the [execution record](UAT-11A-EXECUTION-PLAN.md)
for migration, tests and remaining limitations. The existing execution workspace
is instruction-mode based and accepted for this checkpoint. Operation-specific UI
requirements will be evaluated in their respective UAT suites. Unrestricted
UAT-11 remains blocked pending its other requirements and acceptance.
The descriptions below document the earlier fixed-key baseline and test history.

**Status: BLOCKED; unrestricted UAT-11 acceptance not ready.** The Owner accepts
the two Punch UI corrections within their verified scope: clearing the stale
weight-balance validation message and displaying the actual piece count at
confirmation. This scoped acceptance does not close independent review, the
unrestricted acceptance or the remaining verification and requirements below.
Focused verification and the corrections are recorded below. The earlier physical-station
configuration gap has a scoped Owner-accepted UAT-11A implementation; the complete
Punch workflow, factory-specific requirements and unrestricted acceptance remain open.
UAT-06–08 remain blocked; the documented UAT-09 and UAT-10 limitations remain.
No manual UAT was restarted, development reset performed or remote push made.

## Scope and historical architectural finding

The goal is an individually authenticated operator executing a manager-dispatched,
station-owned Punch task, recording measured actuals and explicitly completing it,
with inventory, traceability and audit preserved. The administrator controls station
eligibility; the Production Manager controls responsibility and successor dispatch.
Parallel paths remain independent. Comprehensive scrap/residual handling, other
station workflows and production exceptions remain outside this focused suite.

The Owner confirms the [fixture/configuration principle](../00-governance/registers/DECISIONS.md#uat-11--factory-configuration-and-disposable-fixtures).
Before UAT-11A, code inspection found a material gap: the `Station` union was ten fixed strings
([contracts](../../apps/backend/src/modules/production/contracts.ts)), route
validation admits only those strings, and route operations store the same key as
the physical station. The manager station projection enumerates that array
([read store](../../apps/backend/src/infrastructure/postgresql/production-read-store.ts));
administrator station grants and manager responsibilities are keyed by the same
fixed value and constrained in migrations
[0026](../../database/migrations/0026_operator_station_grants.sql) and
[0037](../../database/migrations/0037_production_station_responsibility.sql).
Current assignment and work reads use account/role/grant and responsibility
records, not the demo username. The display labels are also code-defined.

Consequently a facility cannot configure its own station names or count, nor give
two physical Punch stations separate identities, grants, responsibilities, queues
and routes. Repeating PUNCH in a route represents repeated operations against the
same key, not separate physical instances. Choosing a fixed supported operation
type is not itself a defect; conflating it with a physical instance is. The
individual historical keys are not proof that each is an approved generic
operation type, and no new operation taxonomy is asserted here. No supported
creation path for another physical station instance was found, so that scenario
could not be exercised.

The simplest proposed correction is a production-owned, installation-scoped
physical station record with stable identity, configurable display name and an
approved supported operation type. Route steps, grants, responsibilities, dispatch
and work queries would reference the instance identity. Preserve current ownership,
explicit dispatch, actor checks and historical trace through a reviewed mapping and
migration; preserve one responsible operator per instance and one station per
operator. Provide bounded supported administration and manager workflows, without
a generic workflow engine. Exact type taxonomy, station lifecycle and migration
design need review before implementation. This report does not authorize or perform
the redesign.

## Isolated verification

Windows, pinned Node 24.21.0, isolated PostgreSQL 18.6 with separate owner/runtime
roles, and actual Chromium at 768 × 1024 were used. The scenario's administrator
was bootstrapped as test infrastructure; the new non-demo operator was created
through the supported identity service, given ACT-OP and a PUNCH grant by that
administrator, completed the mandatory initial password change, and was assigned
by a manager command. Assignment before the station grant was rejected. The
operator then logged in under the new username. No demo account was used to perform
the Punch work. The scenario uses synthetic generic instruction and measurements;
it does not assert factory Punch dimensions or rules.

Final browser run: `node tools/test/man01-verification.mjs --browser
tools/test/uat11-punch-chromium.mjs` using the pinned Node executable. Evidence is
at `artifacts/tests/uat11-punch/run-US8vzN/` and the isolated launcher retains a sanitized
run log under `artifacts/tests/man01-verification/`. The first sandboxed launch
could not start PostgreSQL; an authorized local-process run succeeded. An initial
test fixture authority-scope error was corrected before the successful runs.

- The operator saw the assigned task, synthetic instruction, material identifier
  and physical weight, started it and explicitly confirmed a result. RTL and no
  horizontal overflow were checked at the tablet viewport; a review screenshot
  was visually inspected. This is not a full accessibility or device audit.
- Required input, invalid fractional piece count and unbalanced weight were
  rejected in the browser. The tested coil-to-sheet measured path rejected a
  fractional-kilogram result on the server without creating material facts.
  Approved quantity-matching and other boundary behavior still need Punch-specific
  end-to-end coverage. Whole-kg enforcement inspected in production is specific
  to the coil-to-sheet branch; do not infer a blanket guarantee for other paths.
- The accepted synthetic result consumed 110 kg and recorded output 100 kg,
  residual 7 kg and scrap 3 kg; source balance was 390 kg and output balance
  100 kg. Ledger sums matched both balances. Source facts, operator attribution,
  accepted start/completion audit events and timestamps were checked. Forward and
  backward genealogy both connected the source to the output.
- UAT-10's earlier isolated Chromium evidence covers completion of a process-only
  PUNCH step and its appearance in the manager pending-dispatch queue without
  automatic dispatch. This run used a single-step transform; the subsequent
  UAT-11A evidence covers measured completion into the manager queue and explicit
  successor dispatch.

The earlier UI left a stale balance error on the review screen after a valid
correction, and omitted the entered piece count from confirmation. The bounded
change clears that validation message after successful validation and shows the
actual piece count. The isolated browser scenario checks both. The build and 14
focused execution UI unit tests passed; the correction was subsequently deployed
with the accepted baseline. UI skill integrity verification passed. No independent
engineering/security/database/QA reviewer was available for this change; self
inspection does not replace that review.

## Remaining work

The physical-instance and measured-queue gaps were addressed by UAT-11A as
described above. Establish applicable factory Punch instructions/specifications
and outstanding quantity/weight boundary coverage without inventing measurements.
Complete independent review and any resulting targeted regression before seeking
unrestricted acceptance. No unrestricted UAT or factory installation readiness is
claimed.
