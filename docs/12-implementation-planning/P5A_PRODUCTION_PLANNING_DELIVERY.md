---
id: PLAN-P5A-DELIVERY-001
title: P5a Production Planning delivery
phase: 12-implementation-planning
status: accepted
version: 1.1.0
owners: [delivery-lead, chief-solution-architect]
depends_on: [APR-056, APR-025, ADR-0020, GOV-CODEX-CONTEXT-001, PLAN-DEV-WORKFLOW-001]
last_reviewed: 2026-11-17
approval: Actual Owner formal P5a software acceptance and P5b discovery/planning directive, 2026-11-17
---

# P5a Production Planning delivery

**P5a SOFTWARE ACCEPTED BY OWNER — 2026-11-17. NOT DEPLOYED.**
Earlier acceptance-pending statements below are historical pre-decision evidence.
No agent Git staging/commit/push/release.

## Approved discovery report — P5a-discovery-r1

This section persists the approved chat discovery report without semantic change.
The inspected source baseline is e49313669d13b636d86a4b57d41926ccc401e81b
atop product 91bb059. The tree was clean; local origin/main also equalled HEAD
(0/0); no fetch/push was performed. P4d remains accepted under APR-056 and
NOT DEPLOYED. The discovery performed no product/control writes.

### Reusable contracts and essential gaps

Authority: accepted Production contracts/service, Sales productionDemand/startMake,
Inventory production port, APR-025 and ADR-0020; later accepted decisions and
executable contracts outrank historical SRC-001 proposals. Source register,
live OQ-003/009/019 and roadmap were inspected; unrelated residual branches stay open.

| Existing v1 command | Target / exact payload | Supported effect |
| --- | --- | --- |
| DraftProductionOrder | production-order / {salesOrderId,itemId} | Creates DRAFT from eligible MAKE demand |
| PlanProductionOrder | production-order / {route:[{id,station}]} | DRAFT/PLANNED to PLANNED; immutable route version |
| ReleaseProductionOrder | production-order / {} | PLANNED to RELEASED; Sales MAKE reference and IN_PRODUCTION atomically |
| PlanMaterialAllocation | material-allocation / {productionOrderId,kg} | Positive exact-kg PLANNED intent |
| AssignMaterialAllocation | material-allocation / {unitId} | PLANNED to ASSIGNED after current eligibility |
| IssueAllocatedMaterial | material-allocation / {} | ASSIGNED to ISSUED through Inventory |
| ReleaseMaterialAllocation | material-allocation / {} | Unissued PLANNED/ASSIGNED to RELEASED |
| RecordStationReferral | production-operation / {nextOperationId} | Adjacent-next-route referral evidence |

Retain existing envelope, empty preconditions, UUID targets, durable idempotency,
4096-byte command limit. Referral belongs to accepted P5a managerial roadmap;
it changes neither operation state nor stock. Existing keyed GET APIs alone cannot
discover customers/demand/documents/material, recover allocation lists or read referral facts.

Six new read routes plus fixed commands adapter under /ui-api/production/v1/:

| Read suffix | Minimum disclosure |
| --- | --- |
| customers/query | Current personal exact-customer ACT-PLAN grants; safe existing label or UUID fallback |
| demand/query | CONFIRMED/IN_PRODUCTION Sales orders with current RECORDED MAKE assessment |
| demand/detail | Exact order, existing eight-item maximum, item/type/demanded kg/partial-shipment permission; associated Production references |
| orders/query | Resumable Production documents; exact Production/Sales/item/state filters |
| orders/detail | Current status, ordered route/operation states, paged allocations, bounded latest referral evidence |
| materials/query | Selected authorized Production order; eligible Unit UUID/kind/location UUID/AVAILABLE/exact available kg; optional exact Unit |

Sales owns demand/reference reads; Inventory material eligibility; Production
order/route/allocation/referral reads. Composition wires public owner ports.
No UI cross-module SQL access or alternate stock writer.

### Managerial Persian RTL journey

1. Personal ACT-PLAN opens برنامه‌ریزی تولید and discovers authorized customers.
2. Select exact customer, MAKE Sales order and item. Show associated Production
   documents before an explicit new-order action.
3. Explicitly draft the Production order.
4. Build/review 1-16 operations using the accepted ten Station enum values:
   HEAVY_ROLL_OPENER, LIGHT_ROLL_HOT, LIGHT_ROLL_COLD_GALVANIZED,
   GUILLOTINE_6M, GUILLOTINE_3M, GUILLOTINE_2M, GUILLOTINE_1M,
   ANGLE_SHEAR, PUNCH, PLASMA. Persian labels map exactly to these values.
   Repeated Stations allowed; unique operation UUIDs; fresh UUIDs on revision.
5. Refresh authoritative route, disclose consequences, separately confirm release.
6. Discover eligible material; enter planned kg; separately plan, assign and confirm
   issue. Each command has its own outcome and readback; no automatic chaining.
7. Read authoritative status/route/allocation states and exact quantities; allow
   release of unissued allocations.
8. Managerial referral selects adjacent current-route operations; show recorded
   source/destination/actor/server time. Add no operator-completion prerequisite.

Preserve native HTML/CSS/TypeScript shell, typography and industrial visual language.
Isolate UUID/exact decimals; keyboard route movement buttons; labelled fields;
inline errors plus focused error summary; clear loading/empty/error/disabled reasons.

D1-acknowledged operational limits:
- Release applies server-current route. Empty preconditions provide no expected
  version guard; preview refresh cannot eliminate concurrent replan. Read back
  actual committed immutable route.
- MAKE includes IN_PRODUCTION. No remaining-production-demand producer,
  Production target-kg field or one-order-per-Sales-item constraint. Invent no
  remaining kg, subtraction of allocation kg from demand or uniqueness restriction.
- Assignment is nonexclusive and does not reserve stock. Inventory locks resolve
  competing physical issues.
- Issue restricts whole physical Unit even if planned kg is smaller. No Ledger
  quantity consumption at issue; issued material cannot be released by existing
  ReleaseMaterialAllocation.
- Material kind is descriptive; no invented type-match/conversion/substitution rule.
- Referral evidence is not personnel assignment, approval, completion or work queue.

Expired authority clears private views and blocks actions. Stale demand/material
requires refresh and explicit corrected action. Race loser gets safe rejection,
never automatic Unit substitution. No invented physical-code mapping.

### Authorization, consistency and recovery

Every non-roster route requires exactly one customer UUID and current personal
ACT-PLAN grant. No ACT-OP fallback, organization/wildcard, ACT-SEC, customer role
or inferred disposition authority. Reuse cookie/CSRF closed admission, issued
reader/context, strict DTOs/current replay authorization. Add bounded Planning
availability marker and PLAN-only delivery of existing recovery encryption material.

Scope before paging/lookahead; pages 10/25/50; signed five-minute cursor bound to
session/installation/authority/customer/route/filters. Coherent read-only snapshots
released before fresh authorization on success and private errors. Retain 8 KiB
read body/depth4, 128 KiB responses, 16 active handlers, 7800ms read/30000ms command
deadlines. Unknown fields and duplicate headers/keys reject safely. No polling/export.
Foreign and absent IDs share nondisclosing not-found behavior. Safe text rendering;
no raw binding/audit/Ledger/outcome, commercial or competing ownership disclosure.

Referral readback reads at most 1024 matching current-route facts plus overflow
sentinel, then latest per edge by occurred_at/fact_id; maximum15 receipts with
source/next-operation IDs, whitelisted recorded actor and server time. Overflow,
inconsistency or deadline is unavailable, never partial latest evidence.
Allocation pages do not imply complete totals.

Separately namespaced encrypted exact intent, including command/target/operation
UUIDs/key, must persist and verify before send. Encryption/storage failure blocks
send. Disconnect/timeout/unavailable remains uncertain; identical envelope/key
recovers under current same-account/customer authority. Readback alone never
resolves uncertainty. Epoch/customer/session fences discard stale replies.
Same-tab all-workspace pending interlock; cross-tab session-change fencing, no
inherited cross-tab command mutex. Server locks/current authorization/idempotency
govern competing tabs.

### Verification and approved synthetic D2

| Gate | Mandatory future proof |
| --- | --- |
| Unit/contracts | DTOs/enums/route bounds/fresh revision IDs; exact arithmetic; cursors; safe rendering; encrypted intent/lifecycle fencing |
| Real PostgreSQL | Scoped discovery/coherent readback; competing assignments/issues and reservation competition; deterministic replan/release; post-wait/snapshot revocation; atomic release/issue; audit/outcome failure; lost COMMIT/same-key |
| Actual Chromium | PLAN-only complete journey without Sales/WH; resume/replan/referral/unissued release; absent material/stale demand/race loser; irreversible warnings; lost reply/relogin; same-tab interlocks |
| Security | Foreign objects/cursors/replay, forged contexts/roles, org-only/expired/revoked authority, duplicates, injection/XSS, private errors and storage failures |
| Regression | Relevant P4a/P4b/P4c/P4d navigation/session/recovery/ownership; final complete applicable root gate and build |
| UX | Desktop/375px/200%/400% reflow, keyboard/focus/status, contrast/exact values/reduced motion |

Windows/pinned runtime; actual isolated PostgreSQL18.6, approved restricted runtime
and DDL roles; preserve failed evidence and distinguish local checks from hosted CI.
Independent Engineering/API, Database, Security and QA/UX implementation reviews
and required-finding closure are mandatory. Static design review is not test proof.

Synthetic protocol (engineering assumptions, not factory capacity):
- Five-minute writer-only baseline, then normal/peak five-minute windows,
  20/40 complete read-only lookups/minute.
- 20 authenticated sessions:19HTTP+1actual Chromium;5/10 browser journeys included
  in respective100/200 totals.
- Each window: each of eight managerial commands once/minute; twice/minute each
  Sales, Receiving, reservation request, reservation activation and Dispatch on
  independent valid fixtures.
- Separate history/skew:20000 Production orders across10customers,2000each;
  20000 allocations including10000 under one selected order, deterministic
  distribution and interleaved foreign rows;30 additional lookups;1/4/16-operation
  routes; separate1024/1025-referral boundary fixtures.
- New API read/command p95<=2s,p99<=4s; browser view/full lookup p95<=3s,p99<=6s.
  Background writers retain accepted absolute budgets; zero correctness/isolation
  failures. Retain raw samples/counts/pacing/concurrency/waits/errors/plans,
  classes separately, no pooled history; explain small-sample tails.
- Existing browsing/allocation indexes are limited: LIMIT does not bound scanning.
  Existing structures first; failure needs separate evidence-backed index decision,
  never silent index addition, threshold relaxation or relative waiver.

### Decisions, exclusions and design review

D1 recommended/approved: eight unchanged commands, six scoped reads/native journey
and acknowledged current-route/nonexclusive/whole-Unit/no-issued-reversal/no-remaining
accounting limits. D2 recommended/approved: complete verification, exact synthetic
profile/budgets, existing-index-first and independent reviews.

Existing decisions settle Station vocabulary/variable route/personal authority/
posting/allocation. Paging, minimal DTOs, bounded referral evidence and separate
confirmations are safe technical choices. No new factory answer needed. Expected
route-version release, remaining accounting or issued return requires separately
authorized backend change if later required.

Excluded: P5b execution/completion, P5c genealogy, personnel/shared Station identities,
new commands/rules, correction/rework/conversion, migrations/indexes/dependencies,
deployment/pilot/UAT/production-data operations. P4a deployment gate remains OPEN.

Coordinated independent Engineering/API+Database, Security and QA/UX design review
closed required findings: current-server-route/no CAS disclosure; include managerial
referral plus bounded readback; same-tab interlock rather than claimed cross-tab
mutex; explicit demand-accounting/assignment/whole-Unit limits and sparse/skew plans.
Discovery ran no product/PG/Chromium suites. Vendored UI skill75-file verification
and git diff --check passed. No implementation acceptance inferred.

Historical persistence blocker: valid APR-055 unlock77paths/33commands omitted this
document; original discovery changed no repository/control files. Minimal proposed
design addition77to78 and separate APR-057/final exact reconciliation awaited Owner
approval; that approval was subsequently issued below.

## Actual Owner decisions and sequential execution

1. OWNER DIRECTIVE - P5a D1/D2 APPROVAL: D1 APPROVED, D2 APPROVED; protected
   reconciliation and implementation explicitly remained gated. No controls changed.
2. OWNER DIRECTIVE - AUTHORIZE P5a A+B+C AND BOUNDED IMPLEMENTATION, supplied
   in the pasted attachment2026-11-16: A/B/C explicitly approved sequentially;
   implementation only after successful C validation. No Git writes/deployment/
   self-acceptance. This distinct later decision does not rewrite D1/D2 history.

## Concise execution plan and evidence

A: exact one-path addition and complete configuration validation; preserve APR-055.
B: reviewed APR-057, six path/one-command addition, actual approval records,
stage-aware validator/evidence and six existing canonical status updates.
C: only gate baseline replacement and exact81-path/29-command unlock, validate both
fully before any product write; partial transition admits no product work.
Then owner reads/transport -> native UI/recovery -> complete D2 -> independent
implementation reviews/fixes -> canonical evidence/final diff -> Owner acceptance.

Stage A complete configuration PASS:78 exact paths/33 unchanged commands;
gate byte-identical SHA256323f999ca27325679bde0c8312bebbf03805462f4980434522de23a8ee5abf4e.
Source baseline clean and initial unlock SHA256
7d7f05e0f0b82a1668cafa1c0c17e593c1118317fb65e9fb7b945e25a20dad50 verified.
Stage B full configuration PASS:84 exact paths/34 commands under byte-identical
APR-055 gate;18 admission probes PASS. The earlier failed validator attempt is
retained: it omitted the existing registered hook invocation's process flags and
Windows PowerShell refused the probe. The validator now invokes that registered
command exactly; no hook or execution policy configuration was changed.

The actual Owner's A+B+C directive separately authorizes Stage C and bounded
implementation after successful activation; this is distinct from D1/D2 approval.
Stage C applied and fully validated before product writes:81 exact paths/29 exact
commands;117 hook admission/denial probes PASS. Only canonical gate approvedBaseline
changed to APR-057; complete unlock matches the separately approved manifest.
Hooks, enforcement and immutable Production engine identities match the initial
baseline. Native Codex interception remains UNVERIFIED. Evidence retains Stage B
failure/correction, B PASS and C PASS in artifacts/tests/p5a-authorization/.
**BOUNDED IMPLEMENTATION EXECUTION ACTIVE. SOFTWARE ACCEPTANCE REMAINS WITH OWNER.**

## Implementation and verification — 2026-11-17

Six reads, the fixed eight-command adapter, native Planning workspace and encrypted
recovery are implemented in the authorized paths. Existing Production engine,
stock writers, schema, dependencies and P4d-specific source/evidence are unchanged.
Local verification is complete as recorded below; software acceptance remains
reserved to the Owner.

The Owner manually started the existing isolated PostgreSQL18.6 with explicit
127.0.0.1:55438 options. Independent Environment mode verified the exact existing
cluster PID/data directory/start time, UTF8, acknowledged disposable database,
restricted distinct owner/runtime roles and separate development database before
database-changing tests. No PostgreSQL configuration/service control was performed.
The Owner reported automatic recovery of a previous unclean shutdown; this does
not resolve the historical P4b shutdown cause, which remains UNKNOWN.

Retained failures/corrections: unpinned hostNode24.13 preflight refusal; initial
PG connection refusal; validator invocation corrected to existing registered hook
flags; two UI TypeScript errors; strict lint/type narrowing/query result fixes;
Environment diagnostics moved to JSON because environment.log belongs exclusively
to the live PostgreSQL process. No safeguard, workload or budget was weakened.

Historical focused snapshotA passed82unit/lifecycle and10realPG. Later complete
root evidence passed374unit and464realPG. These earlier snapshots are preserved;
they are not added to the final counts below.

The final timestamp-corrected candidate passed the complete local root gate on
2026-11-17: pinned preflight, formatting, lint, module boundaries, type checking,
build,374unit and464real-PostgreSQL integration tests; zero failures/skips.
Actual Chromium157 passed all15journeys, including keyboard activation, accepted
allocation-release focus/Tab, exact-customer/session/recovery negatives,
P4a–P4d navigation/interlocks and desktop/mobile/200%/400% reflow.
Focused Production UI18/18 also passed; these overlap the374unit tests.

Owner-approved timestamp corrections use the existing LTR bdi helper without
changing server values or converting time. Actual before/after Chromium captures
confirmed and closed referral and observation timestamp ordering defects. The
observation correction was applied only after the approved visual condition was
proven. Its regression verifies exact value, Persian label and LTR isolation;
the referral assertion is scoped to its own row and retains separator checks.
Independent QA/UX review passed the exact source/test/diagnostic delta and checked
source/screenshot bindings. Engineering/API/Database and Security applicability
reviews passed; prior required findings remain closed. No business/API/database
behavior changed.

Final evidence is retained under
artifacts/tests/p5a-implementation/observation-final-20261117/: immutable Chromium
receipt, before/after images and source copies, independent-review.md, complete
root receipt/log, final-performance.json, final-raw-samples.json,
final-sql-plans.json, final-source-snapshot.json and runtime evidence. Earlier D2
evidence is explicitly pre-timestamp and historical. Complete final-source D2
passed2026-11-17: all three five-minute windows;100normal/200peak lookups including
5/10actual browser journeys;30history lookups;20000orders/20000allocations with
10000selected-order skew;1/4/16-operation routes and1024/1025-referral boundaries.
Zero correctness/errors/isolation/budget failures; protocolValid and complete are
true. All83recorded source/compiled hashes matched the final files. Snapshot SHA256:
2bc11cd0b687fdcf7a0ae97b6012c9ab3413a04fa2d96030da776106b4042b06.
The largest per-class API p95/p99 was199.643ms; native complete-lookup p95/p99 was
1353.913ms normal and1454.629ms peak, within the unchanged approved budgets.
These are synthetic observed sample tails, not factory capacity/population tails.
All execution reported here is local, not hosted CI or factory pilot/UAT.

The approved recovery reached readiness under PostgreSQL12668 at13:29:37 Tehran
time. The required stability observation and authenticated disposable-database/
restricted-role checks passed before changing tests. Chromium22960 uses loopback
port9400 because9339 falls inside the Windows excluded range9293–9392. Both
identities remained unchanged through the final root gate, D2 and the17:16Tehran
post-verification check. Authenticated isolation/endpoint checks passed again;
console evidence shows no post-readiness recovery/worker termination. The unrelated
PostgreSQL4644/5432 was untouched. Earlier0xC000013A initiating cause remains
unconfirmed; successful current qualification is not a permanent root-cause fix.

Independent Engineering/API, Security, Database and QA/UX source reviews PASS with
required source/test-design findings closed; actual runtime evidence is separate.
See artifacts/tests/p5a-implementation/reviews.md. Initial provider usage-limit
interruptions were followed by completion of the same reviews after reset.

Additional technical/operational limits (no business rule change): material
discovery caps per-Unit Ledger evidence at10000 plus sentinel and fails the whole
response unavailable on overflow/drift. It does not return partial sums. After
relogin, an allocation/referral recovery can refresh the order list when its exact
command body lacks parent-order context; manager may reopen the related order for
full route/allocation/referral detail. Same-key outcome remains authoritative.

Final checks: root gate, actual Chromium, complete D2, source/runtime bindings,
independent required reviews and diff integrity passed. No known required local
verification blocker remains. The next action is the consolidated Owner acceptance
decision. Hosted CI was not run; no remote operation was authorized or performed.
No agent Git writes, Owner self-acceptance, push, deployment, pilot/UAT or P5b/P5c.


## Formal Owner software acceptance — 2026-11-17

The actual Project Owner issued **OWNER DIRECTIVE — FORMAL P5a SOFTWARE ACCEPTANCE
AND NEXT-PHASE AUTHORIZATION** in this chat: **P5a SOFTWARE ACCEPTED** under approved
D1/D2 and APR-057. This records human acceptance, not agent self-acceptance, UAT,
deployment or a future commit. It applies exclusively to the verified software
scope/source snapshot documented above. Acceptance grants no optional improvements.

Accepted evidence: 374 unit tests, 464 real PostgreSQL integration tests, 15 actual
Chromium journeys; keyboard activation, focus/Tab, RTL timestamps and responsive
reflow; complete final-candidate D2; independent Engineering/API, Database, Security
and QA/UX PASS with all required findings closed; authenticated disposable-database
isolation and final runtime qualification PASS. Hosted CI was not executed.
No required local verification blocker remains in the accepted report.

Accepted manifest: artifacts/tests/p5a-implementation/observation-final-20261117/
final-source-snapshot.json. Its measured source/compiled digest is
`2bc11cd0b687fdcf7a0ae97b6012c9ab3413a04fa2d96030da776106b4042b06`, computed by SHA256
of compact JSON.stringify({source,compiled}) in that order, as in the performance
tool; it is not the hash of the formatted manifest including timestamps/history.
Closure rechecked all 46 source and 37 compiled entries: 83 matched, zero mismatch;
reproduced that digest and the final performance report binding. Raw manifest file
SHA256 is `47cf3f4e421a94ac5bad1c62e4f31a0b67b78ffd8e8ee37b54a43b9e7c4ccfd4`.
Original manifests, raw performance samples/plans, test/runtime receipts, review
reports, screenshots and earlier failed attempts remain unchanged locally. Ignored
artifacts are not carried by a future Git commit/push. No product suite was rerun
for this documentation-only closure. The historical control-event/0xC000013A
termination initiating cause remains unresolved operational/environmental risk;
current runtime qualification is not a root-cause resolution.

No staging, commit, push, release, production activation/deployment, pilot/UAT,
production-data modification, business-rule expansion or protected-control edit is
authorized. P4a deployment gate remains OPEN. No commit hash or ready-to-push claim
is made. APR-057 remains the immutable implementation-authorization history.

### Minimal separate reconciliation for immutable acceptance record

Following the APR-056 precedent, the proposed new immutable record is
`docs/00-governance/approved-baselines/APR-058-p5a-owner-software-acceptance.md`.
It would contain the actual decision, exact snapshot and digest definition,
accepted evidence and boundaries in this section, plus P5b planning-only authority;
it would not expand APR-057 or grant product execution. No APR-058 is claimed to
exist yet. Current exact unlock omits this path. The minimum proposed protected
change is append only that exact path to .cursor/IMPLEMENTATION_UNLOCK.json
allowedWritePaths (81 to 82 paths; 29 commands unchanged), with every other field
unchanged; canonical gate stays at APR-057. Separate explicit Owner authority is
required before applying it and writing the new record. No hook, baseline,
enforcement, checkpoint or Git authority change is proposed. Acceptance is already
recorded in this delivery page and APPROVALS; only standalone immutable archival
record creation remains gated. P5b planning continues within existing paths.

### Next authorized work

P5b operator-facing discovery and detailed planning commence immediately in the
[backlog's maintained P5b plan](IMPLEMENTATION_BACKLOG.md#p5b-personal-operator-execution--discovery-and-detailed-plan).
Implementation requires subsequent design/governance approval; P5c material
trace navigation remains separate. No protected control was changed for closure
or planning and no optional P5a work was initiated.
