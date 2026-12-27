# UAT-11B — Station-agnostic production workflow

**OWNER ACCEPTED within the verified scope; unrestricted UAT-11B is not a PASS.**
The Owner accepted the implemented station-agnostic workflow and its documented
evidence and limitations. Development deployment was subsequently authorized and
performed as recorded below; no manual UAT or push is implied.
Baseline: `0e577d544ab15ce73d4cf37c2f5e3a53bb4006b6`.

The administrator configures a named station, optional description and active
status, with stable UUID identity. Existing legacy keys and immutable historical
classification values remain intact. Migration 0039 permits new unclassified
stations and adds description; it is forward-only and must be applied through the
normal migration and runtime-grant procedure before using this code against an
existing installation. Demo provisioning is optional and creates named stations
independently of classification. Development deployment and its focused follow-up
checks are recorded below.

The manager selects actual configured active stations for routes and responsibility;
administrator grants remain the eligibility boundary and the operator enters the
assigned station. Execution still uses the approved instruction's PROCESS or
TRANSFORM mode. Material consumption, output, residual/scrap, coil-to-sheet kg
validation, inventory posting and genealogy remain in the existing production and
inventory paths. Completion does not dispatch the successor; a manager must do so.
The old station-command payload is admitted only so an existing durable outcome can
be replayed; a new obsolete-shape request is rejected. An operator navigation
button disabled by the post-completion refresh was corrected.

## Focused evidence

Windows Node 24.21.0 and disposable PostgreSQL 18.6 with separate owner/runtime
roles were used. A six-file integration run passed 12 of 14 cases; its two failures
were old integrity fixtures lacking station responsibility. After adding that real
prerequisite, all three cases in that affected file passed. The passing cases in
the first run include two newly configured stations, administrator grants, manager
responsibilities, a manually authored two-station route, TRANSFORM and PROCESS
completion, cross-station denial, replay, no automatic dispatch, manager queue and
explicit dispatch, inventory reconciliation, genealogy, legacy references,
catalog lifecycle/races and independent parallel branches. The reconstructed
pre-0038 migration test applied 0038 and 0039 and preserved route history; it is
not a genuine old installation upgrade. Logs:
[combined run](../../artifacts/tests/man01-verification/1798322318501-integration/integration.log),
[integrity rerun](../../artifacts/tests/man01-verification/1798322546278-integration/integration.log)
and [final catalog rerun](../../artifacts/tests/man01-verification/1798323195598-integration/integration.log)
(7/7, including omitted description and historical replay).

Chromium at 768×1024 created two named stations without types, granted permission
through the administrator interface, assigned manager responsibility and entered
the operator workspace automatically. A definitively rejected pre-upgrade pending
request cleared its browser recovery slot ([station evidence](../../artifacts/tests/uat11b-station-ui/run-By9fAy/)).
Another Chromium scenario displayed instructions, explicitly completed a measured
TRANSFORM, checked rejected invalid results and 110 kg = 100 kg output + 7 kg
residual + 3 kg scrap, and completed the successor PROCESS after explicit dispatch.
The manager queue was read via HTTP and dispatch was sent through the manager command
harness, not the manager browser interface; reconciliation and genealogy were checked
([execution evidence](../../artifacts/tests/uat11b-transform/run-riqfSP/)). At that
checkpoint the two-station route was exercised through the application command
interface; a browser route-editor journey had not separately been exercised. An isolated fresh initialization
had no accounts or stations; a direct runtime-role database insert created a station
without classification. This did not exercise administrator configuration there. The
prior UAT-11A bootstrap evidence is retained; bootstrap was not repeated here.

## Development deployment and focused follow-up — 2026-12-27

The authorized target was verified against the checkout-specific development
configuration and authenticated PostgreSQL 18.6 data directory, localhost port
56449 and `navard_demo` database. The application was already unreachable and
the supported stop encountered a stale PostgreSQL process record. After checking
its recorded directory, port, absent PID and absence of a listener, the stale PID
file was removed and the authenticated project cluster helper started the cluster.
No reset or data cleanup was needed.

Before migration, the custom-format backup
[`uat11b-pre-migration-2026-12-27T10-18-46-489Z.dump`](../../artifacts/backups/uat11b-pre-migration-2026-12-27T10-18-46-489Z.dump)
(301,040 bytes) was created, listed and fully decoded; it was not restored. The
supported migration/runtime-grant workflow applied 0039. All 39 migration
checksums match, with no pending migration. Focused runtime checks confirm station
catalog SELECT/INSERT/UPDATE, no DELETE, no migration-ledger SELECT or production
schema CREATE, and no superuser, createdb or createrole privilege. This is not a
complete privilege audit. The rebuilt development application responds with HTTP
200 at `/health/ready` on `http://127.0.0.1:56310/`. Chromium opened the
administrator station configuration, manager station responsibility and operator
workspaces. All 14 development demo credential entries match configuration and
enabled account password hashes.

The complete optional provisioning workflow was run on a newly initialized,
isolated PostgreSQL 18.6 cluster with migration 0039 and separate owner/runtime
roles. An invalid provisioning input rolled back without creating accounts;
provisioning then succeeded, a repeat preserved the account/grant snapshot, all
14 configured secrets verified against their stored hashes, and the migration
ledger checks passed. The focused local script is
[`uat11b-demo-provisioning-local.mjs`](../../tools/test/uat11b-demo-provisioning-local.mjs).
Additionally, the supported demo launcher performed an install and repeat install
in a separate temporary profile and isolated PostgreSQL 18.6 cluster. All 39
checksums matched and all 14 generated credential-file entries matched the config
and enabled account hashes. The temporary profile was removed after shutdown;
the [launcher verification script](../../tools/test/uat11b-demo-launcher-local.mjs)
retains no credentials. Development was stopped for the test and restarted.

In a separate isolated PostgreSQL 18.6 database, actual Chromium selected a
synthetic eligible production order and saved two arbitrarily named, unclassified
configured stations in sequence. An authoritative order read returned that exact
sequence and the catalog retained null classifications. On that same route,
application commands configured and released PROCESS instructions and material,
completed the first operation, confirmed no automatic dispatch, observed the
successor in the manager queue, and explicitly dispatched it. The route editing
was performed in the manager browser; execution and dispatch were verified via
the application command and HTTP harness, not the manager dispatch browser.
[Passing sanitized browser log](../../artifacts/tests/man01-verification/1798367159529-browser/browser.log);
[focused script](../../tools/test/uat11b-route-browser-local.mjs). Earlier attempts
and diagnostics are retained in the same verification directory. No product fix
was made. Retained local evidence, backups and scripts are outside the accepted
implementation commit.

Affected UI/intent tests passed 43/43, the TypeScript build and module-boundary
check passed, and the vendored UI/UX skill verified. The initial sandboxed database
start failed on Windows restricted-token creation; the same isolated tests ran
outside the sandbox. Intermediate browser attempts exposed and helped correct the
post-completion navigation issue and test timing/expected-finalization assertions;
their logs remain in the artifacts directory. Independent source review identified
the migration inventory and historical replay issues, which were fixed and covered;
its follow-up found no further concrete blocking findings in the reviewed paths.
This is not a full security, database or UX audit.

Shared identity, grant, responsibility, instruction, explicit completion, dispatch,
reconciliation and genealogy evidence can be reused when applicable to later station
suites. It does not establish their factory-specific requirements or pass any suite.
UAT-06–08 remain blocked; the existing UAT-09–12, UAT-23 and other unresolved
requirements, wide-device, catalog performance, cursor/session security, and
independent-review limitations remain open. No factory capacity or deployment
readiness is claimed.
