# UAT-11A — configurable production stations execution plan

Status: **OWNER ACCEPTED FOR THE SCOPED ARCHITECTURAL CHECKPOINT.** This is not
an unrestricted UAT-11A or UAT-11 pass. Baseline:
`272651e6d279329ed9ad9d652f2e28c9f081bffb`.

The Owner accepts the shared instruction-mode operator workspace for this
checkpoint. Evaluate any operation-specific UI requirements in their respective
UAT suites. The evidence and independent-review limitations below remain open.
Fresh initialization without mandatory demo fixtures is an explicit deployment
verification requirement, even though it passed the isolated check recorded here.

## Development deployment and fresh initialization — 2026-12-26

The Owner authorized this deployment separately. The configured project checkout,
local data directory and authenticated PostgreSQL 18.6 cluster were verified as
the development installation (`127.0.0.1:56449`, database `navard_demo`); the web
target is `http://127.0.0.1:56310/`. The web endpoint was already unreachable; the
launcher stop encountered a stale PostgreSQL process record and connection refusal.
The authenticated project cluster helper subsequently started and verified the
intended cluster. No reset or data cleanup was needed.

Before migration, a custom-format backup was created at
[`artifacts/backups/uat11a-pre-migration-2026-12-26T16-30-29-292Z.dump`](../../artifacts/backups/uat11a-pre-migration-2026-12-26T16-30-29-292Z.dump)
(292,125 bytes). Both archive listing and full decoding succeeded; this was not a
restore exercise. The supported migration and runtime-grant workflow applied 0038.
All 38 migration checksums match with no pending migration. Focused checks confirmed
runtime SELECT/INSERT/UPDATE and no DELETE on the station catalog, no migration
ledger SELECT or production schema CREATE, and no superuser, createdb or createrole
privileges. This is not a full privilege audit. The application was rebuilt and
restarted with the development launcher. All 14 demo credential-file entries match
their configuration and enabled account password hashes.

The focused development smoke passed HTTP readiness (200), administrator browser
login, creation of a named PLASMA physical station, operator station grant through
the application identity service, manager responsibility assignment in Chromium,
and automatic operator entry showing the configured name and operation type. The
new disposable station, grant and assignment remain in development. This check
does not replace the earlier isolated workflow tests or constitute manual UAT.

A separate newly initialized Windows PostgreSQL 18.6 cluster, with distinct owner
and runtime roles, applied all 38 migrations and runtime grants without demo
provisioning. Before bootstrap, account, organizational grant, operator station
grant, physical station, responsibility, production order, operation, dispatch
and inventory ledger tables were empty. This does not classify system reference
data or supported operation types as demo fixtures. The documented explicit
owner-operated `tools/identity/provision-admin.mjs` bootstrap succeeded using
protected stdin and refused a second bootstrap. The resulting administrator created
synthetic non-demo operator and manager accounts, assigned ACT-OP and ACT-PLAN
organizational roles, created a PLASMA station in Chromium and granted operator
station permission through the identity service. Real-person identity proofing and
credential custody remain the installing Owner's responsibilities. The isolated
cluster was stopped after verification. Task scripts and browser
artifacts are under `artifacts/uat11a-*.mjs` and
`artifacts/tests/uat11a-fresh-initialization/`; generated passwords were not
intentionally recorded in the verification output.

This deployment does not resolve the scoped independent-review, large-catalog,
cursor/session, wider device or operation-specific UI limitations below. UAT-11A
is not an unrestricted PASS, and UAT-11 remains blocked.

## Execution record

The production-owned catalog stores scoped physical identities, names, immutable
supported operation types, active status and revisions. Migration 0038 retains
referenced historical keys without modifying prior migrations or immutable route
snapshots; fresh initialization creates no accounts or stations. Current grants,
responsibilities, routes, dispatch, execution and replay use physical identities.
Deactivation requires unfinished dependent work to be resolved and an active
responsibility to be ended by the Production Manager. Catalog and route writers
share a transaction lock. Manager station reads use paginated identities.

Administrator configuration uses an ACT-SEC durable audited command; the manager
assigns responsibility, and operators enter their assigned station. The existing
execution UI is instruction-mode based: the configured operation type is shown,
but no separate type-specific business workspace is established by this slice.
Demo provisioning creates its own optional synthetic instances.

Windows Node 24.21.0 and isolated PostgreSQL 18.6 verification passed for two
same-type physical stations, non-demo administered accounts, cross-instance and
revoked replay denial, rename with preserved route identity, measured completion,
manager pending queue and explicit successor dispatch, ledger/balance reconciliation
and forward/backward genealogy. A non-PUNCH task ran with no PUNCH configured;
fresh initialization had no accounts or stations. Isolated tests also passed
populated 0038 migration history, catalog revision and lifecycle guards, both
deactivation/route interleavings, assignment/deactivation, and pagination beyond
25 stations. See the [workflow evidence](../../artifacts/tests/man01-verification/1798298930531-integration/integration.log),
[migration evidence](../../artifacts/tests/man01-verification/1798298685584-integration/integration.log),
[race evidence](../../artifacts/tests/man01-verification/1798299386939-integration/integration.log),
and [non-PUNCH evidence](../../artifacts/tests/man01-verification/1798299185104-integration/integration.log).
The final combined isolated PostgreSQL run passed 15/15 with no skips; its
[sanitized log](../../artifacts/tests/man01-verification/1798300204683-integration/integration.log)
includes the affected responsibility and parallel-branch regressions. The affected
UI unit tests passed 41/41; changed-file lint, TypeScript build and ownership
boundaries passed. An additional negative ownership test rejects station catalog
mutation outside its production adapter.
The isolated demo provisioning check passed rollback, repeatability and migration
checksums. Earlier failed verification attempts remain in the artifact directory.

Scoped independent security/database review found no confirmed blocking defect in
the paths inspected; this is not a full final-diff review. Chromium exercised
administrator station creation, manager assignment and automatic operator entry at
a 768×1024 RTL viewport; see `artifacts/tests/uat11a-station-ui/run-iJueAq/`.
Operation-specific UI requirements remain to be evaluated in their respective
UAT suites; wider browser/device coverage and unrestricted acceptance remain open.
Station responsibility requests are paginated, but the
browser accumulates pages and the separate catalog endpoint returns the full
catalog; large-catalog responsiveness is not verified. Station-specific cursor
tampering and foreign-session reuse tests remain open.
Migration 0038 and runtime grants were subsequently applied to development as
recorded above. At the earlier verification time no deployment, development reset,
manual UAT, commit or push was performed. Existing UAT-06–08 blocks and unrelated UAT-09–11 limitations
remain in force.

## Goal and boundaries

An administrator configures physical stations and operator eligibility; the
Production Manager assigns responsibility, routes and dispatches work; an
operator enters the assigned station and performs its supported operation.
Station identity survives renaming and historical references. Operation type is
immutable, inactive stations cannot receive new work, and deactivation is
rejected while unfinished tasks depend on the station. A factory may have no
stations of a given type. Demo setup remains optional and separate.

Keep one active responsibility per operator and station, fresh authorization,
explicit successor dispatch, branch independence, stale-command protection,
inventory posting and genealogy. No workflow engine, user-defined scripting,
machine subsystem, scheduling, deployment, development reset or manual UAT.

## Dependency-aware implementation

1. Design a scoped production-owned station catalog and forward migration, with
   immutable identity/type and retained history. Reconcile existing station keys
   in grants, responsibilities, current and historical route/operation JSON,
   route snapshots, audit and durable replay without rewriting immutable history
   unsafely. Preserve original migration checksums and runtime privileges.
2. Coordinate lifecycle, route definition, dispatch and execution using a
   reviewed consistent transaction/lock order. Deactivation and creation of
   dependent unfinished work must not pass concurrent checks independently.
   Keep existing responsibility uniqueness and assignment locking protections.
3. Replace static catalog validation and station-key assumptions throughout
   identity grants, production command admission, read projections and replay.
   Resolve operation behavior by type and authorization by physical identity.
4. Add administrator station configuration and instance-based grant controls;
   update manager responsibility, route and dispatch interfaces; show the
   automatically assigned station and operation-specific workspace to operators.
   Preserve the established Persian RTL interface and error handling.
5. Adapt demo provisioning independently and prove a fresh installation works
   without demo stations or accounts. Update the owning architecture, decision
   register, backlog, UAT-11 report and tracker to describe only verified results.

## Verification and acceptance

Use isolated Windows PostgreSQL 18.6 with separate owner/runtime roles and
targeted Chromium. Prove two same-type stations with independently administered
operators, grants, assignment, routing and execution; cross-instance denial;
rename and history; safe deactivation including concurrent route/work creation;
absence of PUNCH; and a measured Punch result reaching the manager's pending
dispatch queue without automatic dispatch. Verify ledger/balance effects and
forward/backward genealogy, migration and clean initialization, role boundaries,
stale requests/replays, and affected regressions. Record actual commands and
results. Obtain independent engineering, security, database and UI/test review;
close required findings before seeking acceptance. Preserve UAT-06–08 blocks and
other documented limitations unless specific new evidence resolves them.

## Initial impact pointers

- `apps/backend/src/modules/production/contracts.ts` and
  `production-service.ts`: fixed station union, route validation and admission.
- `apps/backend/src/infrastructure/postgresql/production-store.ts`,
  `production-read-store.ts` and `production-execution-read-store.ts`:
  responsibility locking, enumerated stations and work projections.
- Identity service/store and browser/execution reads: static eligibility and
  current-station checks; `database/migrations/0026_operator_station_grants.sql`
  and `0037_production_station_responsibility.sql`: fixed checks and history.
- `apps/backend/src/operator/administration.ts`, `administrator-portal.ts`,
  `production.ts` and `station-execution.ts`: grants, navigation, route and
  operator presentation; `tools/demo/database.mjs`: demo station provisioning.

The implementation and evidence above do not constitute unrestricted UAT or
factory acceptance.
