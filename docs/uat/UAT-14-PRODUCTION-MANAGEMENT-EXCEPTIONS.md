# UAT-14 — Production Management and Exceptions

**OWNER ACCEPTED for the scoped stale blocked-report correction; unrestricted UAT-14 remains BLOCKED.** Baseline
`85fda1c968afee394c3954b6254eccc5838e69cf`. This is a focused assessment,
not an unrestricted suite pass or manual UAT. The stale-report correction below
is implemented locally and accepted by the Owner within its verified scope; it
was deployed to the existing development environment as recorded below.

## Stale blocked-report correction

Both manager resolution and correction of an existing released instruction now
require `expectedBlockedEventId`, the decimal-string identity of the specific
immutable blocked event. The server compares it with the latest event under the
existing production-order lock, alongside the instruction revision. A different,
missing or already resolved report is rejected with `GUARD_CONFLICT`. This uses
the existing event identity, transaction, authorization and durable command
envelope; no migration or change to material posting was added. Existing accepted
old-shape requests can replay their stored outcome; new old-shape requests cannot
change a blocked report. Unchanged draft/planned instruction creation continues
without an event identity.

Manager work detail supplies the event identity; planning detail supplies the
current blocked report and identity. The instruction editor shows its reason,
observations and timestamp, binds its draft to that report, and requires a fresh
review if it changes. The resolution form captures the report it displayed.
Both manager workflows provide Persian refresh/review guidance on rejection.

Focused validation on Windows and fresh isolated PostgreSQL 18.6 with separate
owner/runtime roles:

- [Final integration run](../../artifacts/tests/uat14-runs/run-7zEghP/integration.log):
  valid resolution and correction; earlier report versus newer same-revision
  report for each command; already-resolved and missing-token denial; accepted
  and rejected same-key replay; concurrent same-key and different-key
  resolutions; correction racing resolution; and unchanged order, operation,
  instructions, events, custody, source facts and production origins after
  rejected stale requests, with a durable rejected outcome linked to its
  attributed audit event. An accepted historical resolution outcome was
  reconstructed in the isolated database and successfully replayed without a
  token; this is a simulated legacy outcome, not a genuine upgraded installation.
  Manager planning readback returned the new report and identity.
- [Chromium run](../../artifacts/tests/uat14-runs/run-0fTtp3/chromium.log):
  the manager prepared a resolution for one report, a newer report was recorded,
  and the browser sent the original identity, showed Persian stale-state
  guidance and left the newer block and tested material facts unchanged. The
  planning editor was exercised in focused DOM tests, not in this Chromium run.
- The three formerly failing cases passed with real manager-created station
  responsibility and, where required, explicit successor dispatch
  ([log](../../artifacts/tests/uat14-runs/run-wqvXEN/integration.log)). The
  previously unexplained admission denial was missing active responsibility;
  authorization was not weakened. The affected parallel-branch case passed with
  the bound resolution ([log](../../artifacts/tests/uat14-runs/run-7ZPL6d/integration.log)).
- TypeScript compilation and 45 affected planning/execution UI unit tests passed.
  The local UI/UX skill verifier passed. Independent source review found no
  remaining blocking issue in the changed flow; it did not independently run
  the tests or constitute a full system security/database review.

The first new legacy-outcome fixture run failed due to a test SQL parameter type
ambiguity; the fixture was corrected and the final run above passed. Original
investigation failures and evidence are retained below as historical context.

## Development deployment and regression registration — 2026-12-27

The Owner accepted the successful development deployment and verified runner
registration within the scope recorded here. Unrestricted UAT-14 remains blocked.
The standard integration runner registers the committed `uat14-blocked-event`
test once; its mapping to the compiled test was verified after the build. The
successful stale-report regression suite was not repeated.

The supported Windows development launcher stopped and restarted the existing
installation and built the accepted checkout using pinned Node 24.21.0. The
checkout-specific development target was authenticated as PostgreSQL 18.6,
UTF8, on port 56449. All 39 applied migration checksums matched the frozen
inventory and none were pending. The root URL and `/health/ready` returned HTTP
200; readiness returned `{"status":"ready"}`. A local Chromium smoke signed in
as the configured demo Production Manager and observed the rendered workspace;
no business commands were submitted. This smoke does not reverify the stale-event
flow, the planning editor, or the wider UAT-14 assertions. No development data
reset or manual UAT was performed.

## Scope and requirements

Production Managers need visibility of production orders, routes, branches,
tasks and reported problems; operators use personal authentication and report
work they cannot perform. The manager controls dispatch and production stop or
cancel decisions. [OQ-003](../00-governance/team-answers/OQ-003.md) records the
factory's responsibility and the pre/post-post abort distinction, while leaving
abort authority and procedures, reservation release, produced material and
reason codes unresolved. [The backlog](../12-implementation-planning/IMPLEMENTATION_BACKLOG.md)
defers stop/cancel and correction commands until their semantics are resolved.
The older [exception model](../03-state-machines-invariants/EXCEPTION_CORRECTION.md)
describes pause/resume conceptually; it does not establish an implemented or
approved operational procedure. Commercial cancellation and unfulfilled demand
remain in blocked UAT-06–07.

The bounded goal was to check existing exception actions, their authorization,
branch isolation, status, attribution and effects on material. Independent
station identities and responsibility, manager dispatch, PROCESS/TRANSFORM,
inventory ownership and immutable production facts remain constraints. Residual
and scrap, coil-to-sheet, comprehensive traceability, security and performance
remain assigned to UAT-15, UAT-16, UAT-22 and UAT-23 respectively.

## Executed evidence

Windows Node 24.21.0 and isolated PostgreSQL 18.6 were used with separate
nonprivileged runtime and owner roles, a new disposable database and all migrations.
No development database reset was performed. An actual isolated Chromium session
used synthetic personal operator and manager accounts and current station
responsibility. The final focused run is
[here](../../artifacts/tests/uat14-runs/run-tCELgU/chromium.log), with its
[local test](../../artifacts/tests/uat14-exception.mjs) and isolated
[launcher](../../artifacts/tests/uat14-run.mjs).

- The operator reported a blocked instruction through Chromium. The manager
  saw the reported reason and submitted a resolution in Chromium. An operator
  attempt to issue the manager resolution command was denied. A repeated
  identical block command replayed its accepted outcome without another event.
- Source material custody and balance/ledger count remained unchanged and no
  production source facts were posted by the tested exception reports and
  resolutions. Five block/resolution station events retained actor subjects,
  roles and ordered timestamps; five corresponding accepted audit entries had
  subjects and timestamps. This is not a full audit or authorization matrix.
- The independent-branch integration case passed: blocking one active branch
  did not stop the other branch from completing and being explicitly dispatched;
  the blocked branch's issued stock remained in custody, and the order could
  not complete until its branch finished. It also checked branch input isolation
  and same-key completion replay. See the [run](../../artifacts/tests/uat14-runs/run-y7sini/integration.log).
- An initial seven-case run passed four and failed three. Two older MES tests
  failed before their intended exception checks because their fixtures lack
  current station responsibility; the incoming-planning case was denied at
  command admission. The later fixture investigation and passing rerun above
  established the missing responsibility prerequisite. See the original
  [log](../../artifacts/tests/uat14-runs/run-Be4rEE/integration.log).
- The first sandboxed Chromium process exited before the UI journey after GPU
  subprocess failures. The same isolated test completed with normal local
  process permissions and unchanged Chromium security flags. The UI/UX skill
  package verifier passed; that initial assessment made no UI changes.

Prior accepted [UAT-09](UAT-09-PRODUCTION-PLANNING.md),
[UAT-10](UAT-10-GENERAL-OPERATOR.md) and
[UAT-11B](UAT-11B-STATION-AGNOSTIC.md) evidence covers bounded manager route,
queue, explicit dispatch, station configuration and responsibility, personal
operator entry and material workflows. It does not replace the missing UAT-14
exception assertions or close their documented limitations. The tested manager
journey shows a blocked task and reason; it does not establish complete order,
route and branch progress presentation in all states.

## Historical finding — stale blocked-work decisions

**Corrected locally and Owner accepted within the verified scope.** Before the correction, the manager
commands checked instruction revision but did not bind the decision to the
particular blocked event. In the focused real-PG test,
a resolution prepared for the first report was accepted against a different
second report at the same revision, clearing the latter. An instruction
correction prepared for the first report was likewise accepted during a third
distinct report without an intervening instruction revision. This is distinct
from same-key replay, which passed. See the
[service checks](../../apps/backend/src/modules/production/production-service.ts)
and the focused log above. The implementation and limits of its verification
are recorded in the correction section. The later development deployment is recorded below.

## Missing capabilities and decisions

The published Production command set has no operation/order suspension,
production cancellation or general abort command. Blocked work and its manager
resolution are not a complete manager-controlled stop/cancel lifecycle. The
existing `AuthorizeStationTaskResumption` concerns the specifically approved
historical successor-dispatch recovery in UAT-09; it is not a general resume
policy. Route planning is restricted to draft/planned orders; released
instructions have a bounded blocked-work correction path, not general runtime
rerouting. Do not infer rollback, rework, redispatch or disposition rules from
these capabilities.

Factory/Owner decisions remain needed for the detailed stop/cancel authority,
pre/post-post procedure, safe treatment of issued and already produced material,
reservation consequences and the circumstances and authority for resumption,
rework or route changes. Existing ledger and completed facts must not be deleted
or silently rewritten. The approved post-post principle calls for controlled
compensating records, but is not a complete transaction or disposition policy.

An independent engineering/security source review identified the stale-event
boundary and confirmed role gating and draft/planned route restriction. It did
not execute tests or constitute a full database/UX/security review. The manager
activity projection exposes accepted action actor, role and timestamp; station
details expose the latest blocked reason and latest event, not the full history
of earlier exception reasons. Complete exception history presentation, broader
negative and concurrent cases, installation isolation, supported live-state
transitions and production-scale performance remain unverified. Retain all
previous suite and review limitations.

## Readiness

The Owner accepted the correction within the verified scope above; this does
not establish unrestricted UAT-14 acceptance. Obtain the missing factory
procedures before claiming stop/cancel/resume or disposition support, and retain
the other coverage and review limitations above.
No new manual UAT, commit or push was performed during the development deployment.
