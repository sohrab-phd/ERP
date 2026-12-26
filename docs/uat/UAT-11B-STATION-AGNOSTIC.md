# UAT-11B — Station-agnostic production workflow

**OWNER ACCEPTED within the verified scope; unrestricted UAT-11B is not a PASS.**
The Owner accepted the implemented station-agnostic workflow and its documented
evidence and limitations. No deployment, development migration/reset or manual UAT
was performed; the Owner authorized a local implementation commit, not a push.
Baseline: `0e577d544ab15ce73d4cf37c2f5e3a53bb4006b6`.

The administrator configures a named station, optional description and active
status, with stable UUID identity. Existing legacy keys and immutable historical
classification values remain intact. Migration 0039 permits new unclassified
stations and adds description; it is forward-only and must be applied through the
normal migration and runtime-grant procedure before using this code against an
existing installation. It has not been applied to development. Demo provisioning
is optional and creates named stations independently of classification. It was
updated but its complete provisioning workflow was not rerun in this slice.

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
([execution evidence](../../artifacts/tests/uat11b-transform/run-riqfSP/)). The
two-station route was exercised through the application command interface; a browser
route-editor journey was not separately exercised. An isolated fresh initialization
had no accounts or stations; a direct runtime-role database insert created a station
without classification. This did not exercise administrator configuration there. The
prior UAT-11A bootstrap evidence is retained; bootstrap was not repeated here.

## Focused deployment checks carried forward

- Create a production route through the manager's actual browser UI.
- Verify the complete optional demo-provisioning workflow against migration 0039.

Both checks remain outstanding. Retained local evidence, generated artifacts and
local test scripts are outside the accepted implementation commit.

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
