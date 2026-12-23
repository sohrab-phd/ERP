# UAT-09 — Production Planning

**Status: BLOCKED; engineering acceptance pending.** Baseline
`f556e9eff73a4ff0374a76e9c227b503f90a2286`. UAT-06–08 remain blocked.
The Owner accepted the implemented dispatch correction within the verified scope;
this is not unrestricted UAT-09 acceptance or a full-suite PASS. Installation
isolation and trusted-runtime authentication checks carry forward to UAT-23.
Maximum-page performance benchmarking is deferred. Upgrade of a genuine
historical installation remains unverified.

Planning supports confirmed MAKE demand discovery, order-specific routes,
station instructions, release, allocation and issue, and referral records.
Individual operators record station entry and execution events. QC is outside
MVP. These capabilities do not establish all approved dispatch requirements.

## Actual verification

The accepted dispatch correction: migration 0036 adds an immutable,
installation/customer/order/route/branch/predecessor/target-bound manager
dispatch record with no backfill of coordination referrals. The command and
operator execution/read paths now check task-specific dispatch; the manager
workspace has a server-paginated pending queue and explicit action. Existing
initial-task behavior remains unchanged. This implementation is not yet
deployed to development. The Owner directed that existing in-progress
successor tasks without authorization require explicit manager resumption
authorization in a newly timestamped recovery record. A focused isolated test
passed for simulated historical in-progress state and explicit recovery. The
queue has a scoped accepted-command timestamp fallback for legacy completions.
A focused isolated PostgreSQL owner-command fixture verified the successor and
exact accepted completion timestamp; production-scale performance remains unverified.

Focused real-PG parallel-branch test passed after the queue route was registered;
it covers separate branches, premature and cross-branch rejection, manager-only
dispatch, same-key concurrent replay, completion/dispatch/arrival ordering,
immutable dispatch records, audit-failure rollback and material custody. Planning
UI unit tests passed 24/24 after the added navigation item was reflected in the
fixture; execution UI/read unit tests passed 18/18 after updating the fixture.
Isolated Chromium checks passed the pre-dispatch wait, manager dispatch and
operator start afterward, and manager resumption plus operator result access for
a simulated existing in-progress successor. The two workflows used disposable
PostgreSQL 18.6, not development data. The independent
database/security source review found no cross-route binding bypass; the legacy
outcome fallback was subsequently tested as above. Runtime INSERT can supply actor fields directly;
the trigger validates route and state but does not independently authenticate
the actor, which remains a trusted-runtime threat-model limitation. Independent
review did not execute tests. Isolated PostgreSQL tests passed 3/3 for parallel
dispatch, an 11-task paginated queue, and simulated historical resumption. A
foreign-installation actor was denied, but a local actor referencing an actual
foreign-installation task was not independently tested. Some negative checks
assert rejection without a specific guard family.
An isolated forward-migration test passed on a reconstructed pre-0036 fixture:
historical referral, production/inventory records and audit/outcome digests were
preserved; prior migration history, 0036 checksum and runtime privileges were
checked; no dispatch was fabricated. Its in-progress state is simulated, not a
genuine old installation. No migration has been applied to development.
After queue order and task details were added, parallel and 11-task pagination
cases passed again and Chromium verified the Sales order number, task descriptions,
manager dispatch and operator start. Order references use the scoped Sales owner
read port. Independent source review found no concrete admission-map or transaction
race. A maximum-size page can require 51 sequential Sales lookups; its deadline
at production scale remains unmeasured. The isolated recovery Chromium flow was
rerun successfully after the Sales owner-port change. UAT-09 remains blocked
pending closure of the remaining verification and engineering acceptance.

Owner clarification: one order may have independent parallel production paths.
Each operator explicitly completes their own task; completed tasks requiring a
successor must appear in an actionable manager queue, and the manager explicitly
dispatches the correct next task only after its relevant prerequisites complete.
Dispatch must be task-, route-, branch- and installation-specific. Independent
branches must not unlock or block one another without an approved dependency.
Initial-task semantics and historical material/genealogy facts must be preserved.

Existing `production-parallel` integration passed on isolated PostgreSQL 18.6:
it covers two branch-local paths and material custody, but does not verify the
new manager dispatch rule. Source inspection found that the current model uses
one same-branch predecessor, not a general multiple-predecessor graph. Existing
referral is coordination-only, admits pre-completion facts, and is unavailable
for branch orders; historical referrals must not become dispatch authority.
Existing operator instruction confirmation is explicit, but its UI currently
implies that completion activates the next task. The manager's paginated order
list is not a complete pending-dispatch task queue.

Proposed correction requires a distinct immutable, route-version-bound dispatch
record and manager command, transactional authorization and duplicate handling,
branch-specific execution/read gates, a bounded actionable task projection and
manager/operator UI updates. A database migration and safe handling of already
in-progress tasks and replans need to be designed and verified; no historical
authorization has been inferred. At that earlier point no dispatch implementation
or parallel-dispatch regression had been completed. UAT-09 remains blocked.

Historical pre-correction dispatch follow-up: two existing targeted cases passed on isolated PostgreSQL
18.6 (`tools/test/uat09-dispatch-reproduction.mjs`). One records a manager
referral while the predecessor is not complete; the other completes successive
station instructions without a manager referral. Together with independent source
review, these reproduce a gap against the approved manager-controlled dispatch
rule. Existing referral is a coordination fact, can predate completion, and is
not a safe historical authorization for dispatch. The execution queue/read APIs,
all entry/start paths, timestamp distinctions, duplicate/concurrent dispatch and
rollback were not directly verified at that point. No dispatch correction
had then been implemented. A coherent correction must preserve historical facts and route
identity while enforcing current manager authorization across reads and commands.
UAT-09 remains blocked; this is not acceptance of the existing behavior.

Pinned Windows Node 24.21.0, isolated PostgreSQL 18.6: the initial four selected
integration cases yielded 2 passed and 2 failed. Route revision/invalid-route
protection and current-route release concurrency passed. The failures were stale
customer-scope expectations under organizational Planning. Test expectations were
updated while retaining wrong-role, resource, CSRF, spoofing and search checks;
both affected cases subsequently passed. The build passed. The existing Planning
workspace Chromium test passed against isolated PostgreSQL. These results are not
a full-suite or factory acceptance claim.

Independent engineering/security/database/QA source review found that
`RecordStationReferral` is a coordination record which can be written before
the current operation completes. The reviewed execution-read and predecessor
paths do not visibly require a referral before subsequent operation execution.
This may conflict with the Owner rule that the manager controls dispatch after
completion; actual queue/command behavior and the intended dispatch boundary
require targeted verification. Do not equate referral timestamps with verified
dispatch. Review was source-only and did not independently execute tests.
Independent re-review found no blocking issue in the final test expectation
changes; it did not establish installation isolation.

Independent installation-isolation, explicit dispatch authorization and premature
handoff, arrival/completion/dispatch timestamp journeys, and full rollback and
concurrency coverage were not completed in this run. Routing does not authorize
invented scheduling, substitution, capacity or cancellation policy. The missing
UAT-06/07 workflows and UAT-08 compatibility/isolation limitations remain open;
independent planning checks do not accept them. No production behavior was
changed. Test expectation corrections and evidence require engineering review;
UAT-09 is not ready for capability acceptance or a capability-completion commit.
