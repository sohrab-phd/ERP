# UAT-10 — General Operator

**Status: Owner accepted the station responsibility implementation within its
verified scope; unrestricted UAT-10 remains BLOCKED.** Independent review was
unavailable and development deployment is pending. Baseline
`1331e08b634a2023a5f30b2649ce26c731e4d796`. UAT-06–08 remain blocked;
UAT-09 acceptance is limited to its documented verified scope.

## Owner decision record — station responsibility

Operators authenticate individually; administrator grants define their permitted
stations, while the Production Manager controls persistent operational station
responsibility. Each station and operator may have only one active responsibility.
Tasks stay station-owned. Employee-specific task assignment is explicitly not
required and is removed from unresolved requirements. Completion never automatically
dispatches the successor. Responsibility persists across logout/disconnection;
session presence is observational. Routine reassignment during active execution
is rejected, while revocation and deactivation remain immediate. No specialized
handover, shift scheduling or automatic takeover is authorized.

## Current implementation and verification

### Development preflight — revised Owner data policy

The Owner has declared all current development database contents disposable test
data; the decision and backup-before-destructive-cleanup condition are recorded in
the [decision register](../00-governance/registers/DECISIONS.md#uat-10--disposable-development-database-policy).
The authenticated project cluster helper verified its data path and PostgreSQL
18.6 identity. A read-only query on `navard_demo` at port 56449 found 36 matching
migration checksums through 0036 and only 0037 pending. It found one current-route
IN_PROGRESS PUNCH operation, 15 accounts, five operator role grants and three
station grants. That operation obstructs initial assignment under 0037's
in-progress guard; it does not prevent the DDL from applying. No record was
changed. The project reset workflow also initializes using the current full
migration inventory, so it would apply 0037 contrary to this preflight's explicit
stop condition. A dependency-safe cleanup and readable pre-cleanup backup have not
yet been established. Migration readiness is therefore blocked by that remaining
cleanup/backup work, not by a requirement to preserve disposable history. The
database was stopped after inspection. Independent review remains unavailable;
the Owner's policy does not imply engineering acceptance.

- Production owns persistent `station_responsibility` history. Migration **0037**
  adds installation/authority-qualified keys, account FK, two active uniqueness
  indexes, immutable assignment facts and server timestamps. It creates no
  assignments and rewrites no historical execution or identity records.
- ACT-PLAN `SetStationResponsibility` and `EndStationResponsibility` use the
  existing command envelope, durable outcomes and audit transaction. Assignment
  uses an expected-current-assignment comparison, validates current ACT-OP and
  administrator station eligibility, serializes competing assignments and rejects
  routine changes at stations with in-progress tasks. Execution holds the current
  assignment row lock. Security revocation/deactivation stays immediately effective.
- Both new commands use target `station-assignment`; set payload is
  `{station,operatorAccountId,expectedAssignmentId}`, end payload is `{}`. Their
  browser requests have no customer header. Manager reads use
  `/production/v1/stations/query`; operator discovery uses
  `/production-execution/v1/current-station`. Existing customer/order and dispatch
  relationships remain authoritative for work and materials.
- Manager Station Management shows all ten supported stations, eligible operators,
  persistent responsibility, observed session activity, actual recorded entry time
  (or not recorded), and current-route unfinished-task counts. The workbench has
  a compact aggregate of those counts. A session is explicitly not physical presence.
  The bounded eligible list fails honestly above 200 candidates rather than silently
  omitting people. Operators open their assigned station without a selector and see
  clear manager-contact guidance when no eligible responsibility exists.
- Current responsibility is enforced in command admission **including replay**, in
  execution services and in operational read projections with a fresh assignment
  check. Completion still requires explicit operator action and never auto-dispatches.

Focused Windows verification used Node **24.21.0** and isolated PostgreSQL **18.6**
with separate restricted runtime/owner roles. No development connection or business
fixture was used; UAT-PO-001, credentials and existing data were untouched.

| Check | Actual result |
| --- | --- |
| Station eligibility, operator denial, concurrent station/operator uniqueness, independent stations | 1 PostgreSQL case passed |
| Idle reassignment, stale new commands and stale accepted-command replay, preserved material facts | 1 PostgreSQL case passed |
| Logout/login persistence, in-progress reassignment denial, immediate grant revocation and deactivation | 1 PostgreSQL case passed |
| Personal 110 kg execution/explicit manager dispatch/manager-only closure; cursor/resource/replay revocation | 2 affected PostgreSQL cases passed |
| Two parallel branches, no-assignee station-owned dispatch, explicit assignment before execution, timestamp ordering, replay, rollback, exact material custody | 1 affected PostgreSQL case passed |
| Representative pre-0037 forward upgrade, unchanged pre-existing table digests/history, no fabricated assignments, checksum, runtime SELECT/INSERT/UPDATE without DELETE, repeat migration no-op | 1 isolated PostgreSQL case passed |
| Actual Chromium: manager assigns, operator auto-opens station, browser begins and explicitly completes PROCESS task, manager pending-dispatch queue with zero auto-dispatch, manager ends responsibility, operator no-assignment guidance | Passed; portrait 768×1024 and landscape 1024×768 RTL/no document overflow checked |
| Affected Planning/operator UI unit files | 37/38 passed in the last combined run; the remaining obsolete request-scope assertion passed its targeted rerun. Earlier run 35/37 retained as history; no fresh full-suite claim. Added no-assignment case passed. |
| Build, changed-file ESLint, import boundaries, UI skill integrity, scoped diff whitespace | Passed |

Evidence: [final affected integration run](../../artifacts/tests/man01-verification/1798132800647-integration/integration.log),
[migration and parallel run](../../artifacts/tests/man01-verification/1798132345491-integration/integration.log),
[Chromium handoff](../../artifacts/tests/man01-verification/1798132694671-browser/browser.log),
and [screenshots](../../artifacts/tests/uat10-station-responsibility/run-X5M119/manager-stations.png).
The earlier 3/5 integration result exposed customer-header fixture misuse; the
two affected cases subsequently passed. No failure is represented as a full pass.

Corrections made during delivery: customer-independent station commands initially
entered customer-resource admission; that wiring is corrected. Self-review then
identified that old accepted execution envelopes could replay using only the
administrator station grant; admission now also checks actual responsibility.
The focused reassignment test asserts GUARD_ACTOR and unchanged material facts.
UI fixture expectations now include manager Station Management and the
customer-independent station summary without weakening scoped business reads.

Independent review of the **new responsibility implementation** could not complete:
engineering/security/database/QA reviewers hit the agent usage limit. This is
unavailable coverage, not PASS; earlier source review below does not cover this
architecture. Implementer checks found/fixed the admission, replay, typing and
private-import issues; these checks are not independent review.

Remaining limits and deployment prerequisites:

- **0037 is not applied to development.** Applying it and restarting the current
  application is outside this assignment. Development remains at its existing 0036
  baseline; this implementation is available only in the isolated verification.
- A representative fixture reconstructed the pre-0037 schema; a genuine historical
  installation upgrade was not exercised. Existing in-progress tasks are preserved,
  but their stations receive no fabricated responsibility. Routine assignment at
  such stations is intentionally rejected. The Owner's disposable development-data
  policy removes the need for a historical task recovery mechanism; development
  reset and migration are a separate future task. UAT-09 dispatch resumption records
  remain intact and do not substitute for station responsibility.
- Comprehensive installation isolation/trusted-runtime authentication, security
  and performance remain for UAT-23, alongside the retained UAT-09 limitations.
  Foreign-installation responsibility-command tests, browser disconnect/expiry,
  and exhaustive responsibility-versus-execution races were not executed here.
- Station-specific measured transformation workflows remain for their station UAT
  suites. This browser journey completes PROCESS; existing backend regression
  verifies actual 110 kg transformation and traceability. No new scheduling,
  employee task assignment, inventory posting owner or automatic dispatch is added.

Changed scope: Production persistence/service/contracts and composition, browser
adapters and projections, Planning/operator UI, migration inventory/runtime grants,
disposable fixtures, focused PostgreSQL/UI/Chromium tests and the linked canonical
decision/architecture/backlog/tracker. No dependencies, dev migration, commit or push.
Independent review and remaining verification keep unrestricted UAT-10 acceptance
open. The Owner accepted this implementation within the verified scope. UAT-06–08 remain BLOCKED.

## Historical verification before station responsibility

On isolated PostgreSQL 18.6 / Node 24.21.0, the existing execution integration
run passed the personal execution, duplicate-start denial, explicit manager
dispatch, actual 110 kg result, material traceability and managerial closure
case. Its second case initially failed on an obsolete 403 expectation; the
current organizational access model returns 404 for a mismatched resource.
After correcting that expectation, the affected station-grant revocation,
cursor binding and replay case passed. The full initial run was 1/2, not a
full-suite pass. The first case was updated to assert denial before manager
dispatch and then explicitly dispatch before executing the successor. A focused
rerun passed after strengthening the denial to check GUARD_STATE and unchanged
operation state.

Focused Chromium at 768×1024 passed Persian RTL rendering without document
horizontal overflow, operator pre-dispatch wait, manager queue and explicit
dispatch, and operator start after dispatch. The fixture completes the preceding
task through the backend; browser result submission and landscape/touch behavior
were not verified in this run. Existing UAT-09 evidence covers independent
parallel branches, manager queue, timestamp ordering and material custody;
it was not rerun here. Station-specific workflows remain in their UAT suites.

Independent source review confirmed the role, station and branch dispatch
boundaries and reviewed the test changes; it did not execute tests independently.
The strengthened final denial assertion was not independently re-reviewed. No production defect was
confirmed or fixed in the earlier verification run. Remaining browser result-submission
evidence and station-responsibility implementation verification prevent a complete UAT-10 pass. Broader
security/performance and the UAT-09 installation-isolation/trusted-runtime
limitations remain for UAT-23. Development data and UAT-PO-001 were not used.
