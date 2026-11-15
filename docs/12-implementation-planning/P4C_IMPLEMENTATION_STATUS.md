---
id: IMPL-P4C-001
title: P4c Reservation workspace implementation and verification evidence
phase: 12-implementation-planning
status: approved
version: 1.0.0
owners: [delivery-lead, chief-solution-architect, security-architect]
depends_on: [APR-054, APR-053, PLAN-P4C-IMPLEMENTATION-001, PLAN-P4C-DESIGN-001, PLAN-DEV-WORKFLOW-001]
last_reviewed: 2026-11-15
approval: APR-054
---

# P4c SOFTWARE ACCEPTED BY OWNER — NOT DEPLOYED

[APR-054](../00-governance/approved-baselines/APR-054-p4c-owner-software-acceptance.md)
records the actual Owner's formal2026-11-15acceptance of product
`ef4314123a7c2501c086a4a0aef5dedf597f3463` and reviewed documentation/control
`98e610a2fcacab90f3a5695464c191a8706e8598`, limited to APR-053 D1–D7.
Acceptance retains every operational limitation below and grants no deployment,
factory UAT or subsequent slice. This closure runs documentation/governance/Git
checks only; completed verification and its evidence remain unchanged.

Actual bounded implementation authority is [APR-053](../00-governance/approved-baselines/APR-053-p4c-reservation-ui-implementation-authorization.md)
against design `797e8c03feb3a995085e6ef17c0e1fd0c52336ed`; preparation commit
`bacd64a8bbcd86e45ccf5b5ceedb51b9f1982a1c` records the actual Owner decisions.
The actual2026-11-09 Owner gate directive authorized the
[validated two-control reconciliation](P4C_GATE_RECONCILIATION_PROPOSAL.md).
No historical APR, accepted migration or hook was rewritten. Scope is81exact
file paths/no wildcard write authority,34exact commands and19passing full-hook
admission probes. The local unlock remains ignored. P4a's OPEN migration-wide
writer-overhead deployment gate and P4b APR-051/052 remain unchanged.

Product work resumed2026-11-14 after an execution usage-limit interruption.
Verification completed2026-11-15 before the formal Owner decision now recorded
in APR-054. The accepted implementation and documentation revisions above remain
unchanged. The later one-path local closure grant adds only APR-054 (81→82paths),
retaining34commands and all other fields/protected controls; it grants no product
change. The original implementation-scope81-path/19-probe evidence remains historical.

## Current implemented source and proof

The new Inventory-owned reservation read service/store, narrow Sales confirmed
demand read port, fixed four-read/two-command browser adapter, scoped signed cursor
and composition are implemented. Existing business commands, bearer policies and
migrations are unchanged. The native operator Reservation views, separate informed
request/activation confirmations and encrypted three-workspace recovery interlock
are implemented in source. Read verification remains authoritative server-side;
observed stock is advisory and REQUESTED is not allocation.

| Delivered surface | Source / contract boundary |
| --- | --- |
| Exact-customer list/detail/context/selected-stock reads | [Inventory owner service](../../apps/backend/src/modules/inventory/reservation-reads.ts), [read-only PostgreSQL projection](../../apps/backend/src/infrastructure/postgresql/inventory-reservation-read-store.ts). One repeatable-read snapshot; Ledger/Balance/claim evidence verification; all REQUESTED/ACTIVE/CONSUMED totals; original confirmed STOCK selections only. |
| Fixed browser API | [Adapter](../../apps/backend/src/transport/reservation-browser-http.ts), [cursor binding](../../apps/backend/src/transport/reservation-cursors.ts), [composition](../../apps/backend/src/composition-root.ts). POST `/ui-api/reservations/v1/query`, `/detail`, `/order-context`, `/stock/query`, `/commands`; last four suffixes share the same Reservation prefix. Commands allow only unchanged RequestReservation/ActivateReservation. |
| Personal authorization and minimal disclosures | Exact-customer ACT-SALES, private owner admission and fresh post-snapshot authority for private success/error. No Warehouse browse inheritance, stock codes, competitor/claim owner, raw audit or role/customer spoofing. Five-minute cursor binds route/session/customer/filter; bounded10/25/50 pages and at most16selected Units/eight lines. |
| Native Persian RTL workspace | [Reservation view](../../apps/backend/src/operator/reservation.ts), [existing Sales navigation](../../apps/backend/src/operator/sales.ts), [operator shell](../../apps/backend/src/operator/index.html). Reuses unchanged P4b customer/order/assessment reads; list/filter/page/detail, confirmed demand, eligible stock, separate request and activation acknowledgements/confirmations, lifecycle times and own dispatch reference. |
| Uncertainty and recovery | [Encrypted Reservation intent](../../apps/backend/src/operator/reservation-intent.ts), [application interlocks](../../apps/backend/src/operator/app.ts). Separate AES-GCM namespace, exact original body/key, verified storage before send, no automatic replay/activation, stale-response/session fences and all-workspace write exclusion. |

New UI requests use the full observed positive whole-kg Unit only within exact
remaining request capacity. Fractional, oversized and unavailable stock is explained
without rounding/substitution; identifiers and quantities remain exact text. Detail
distinguishes REQUESTED, ACTIVE and CONSUMED; rejected activation warns that the
existing request persists. Immutable historical receipts do not replace a current
lifecycle read. SQL/evidence caps fail the entire response rather than omit bad rows.

Frozen Windows Node24.21/npm11.19 and PostgreSQL18.6 environment/isolated test-role
identity checks passed; the initially stopped existing test cluster was restored.
The corrected focused run passed117checks with zero failures/skips, including
real PostgreSQL reservation/read/HTTP/shipping-boundary cases, all three new stock
snapshot/evidence probes, UI event-flow corrections and storage/recovery component
regressions. The earlier108-pass run and intervening test-helper TypeScript build
failure remain separately retained; totals overlap and are not additive. This
is focused correctness evidence, not final whole-slice verification. The full
root acceptance invocation subsequently passed frozen-runtime checks, formatting,
lint, ownership boundaries, type checking,311unit/component tests and437real
PostgreSQL integration tests, zero failures/cancellations/skips/todos. All43
registered integration files ran without name filters or exclusions. The cluster
returned to its initial stopped state. Earlier test-only static failures remain
retained; the successful invocation is not presented as an initial all-pass run.
All product and registered integration-test sources remain unchanged after
acceptance. Subsequent changes are confined to four test/tool files: the browser
fixture, optional test-helper station passthrough, browser proof/cleanup and
performance validity instrumentation. Independent QA confirmed that the helper's
default behavior is unchanged; no repeat of437PG tests is warranted for that
pass-through-only setting. Final build, formatting, lint, boundaries and type
checking pass, alongside the already passing311unit/component checks. Full
logs/receipts are local ignored files under `artifacts/tests/p4c-implementation/`.

## Independent review work and required closure

| Discipline | Current finding / disposition |
| --- | --- |
| Security | FINAL PASS: storage-readback publish-order defect CLOSED with independent re-review/executed regressions; no dispatch before exact ciphertext readback. Dropped, altered and unreadable storage block initial/recovery sends and all workspaces. Actual session/account/role/CSRF races and final C diagnostics/binding verified; no required finding remains. |
| Engineering/API | FINAL PASS: approved contracts/ownership, full311/437, expanded24Chrome and raw D7/source binding independently verified; no required finding remains. |
| QA/UX | FINAL PASS: filter/control/result-region and request-versus-activation findings CLOSED with executed tests. Chromium24PASS includes all original21checks plus native Sales confirmation/new Reservation link without allocation, Receiving exact recovery with one stock effect, and Inventory Unit/Lot/Back exact-value/focus navigation. Five actual command/canonical completion proofs avoid read-status timing assumptions. Latest three RTL screenshots and raw D7 reviewed; all required gaps CLOSED. |
| Database | FINAL PASS: concurrent RR/activation, whole-response drift rejection, synthetic9999/10001Ledger cap, full437PG, actual D7 pacing/counts/writers/plans and current68hashes verified. Existing indexes suffice for the approved profile; no required finding remains. |

Synthetic Ledger cap/history fixtures are schema-valid test data, not genuine
command/audit histories. Actual Chromium24PASS, successful child/profile cleanup
and restored initial stopped cluster are independently verified. Approved D7
measurements and final independent engineering/API, security, database and QA/UX
reviews have all passed with no blocking/required/high/critical finding. Complete
PostgreSQL regression has passed437/437, alongside311unit/component tests. The
[measurement plan](P4C_IMPLEMENTATION_PLAN.md) fixes boundaries/counts before results.

Expanded browser verification snapshot B source SHA256
`0fea40c0dc863558cfb2a1fd17f4081d12c14b4d80522ebb4031b2b1523e3e0c`,
compiled/tool SHA256
`725e3e2d6a82f804d5564256a0230281211dc72fdbb265761150c569d66c5e78`.
Local `source-snapshot.json` records all68individual entries and retains the
earlier full-suite snapshot under `previousSnapshots`; only the four test/tool
paths above differ. Current performance snapshot C source SHA256
`5374644276239041b892ab144ec427213e2f63c3d2fb64e5571cb88797753da7`,
compiled/tool SHA256
`582d8f9a98b23847b277ca0ab2b9e040d9f7b8b31f94b2918fbdfd3e5af15f6b`;
only the performance script differs from B, with A and B both retained.
The first D7 attempt remains invalid/failed: a519.9s progress
gap collapsed overdue writers,60actual-browser measurement errors followed, and
cleanup timed out. Verified task-only cleanup restored the cluster. Guarded
same-protocol repetition was required and is completed below; UNKNOWN cause is not
a performance waiver.
The second attempt retained a valid300.013s writer baseline (45/45starts,
max14.3ms lateness, no reads), then stopped on two browser measurement errors
after observed query400. The source-supported explanation is an expired retained
warmup cursor; its original400body was not recorded, so runtime cause is inferred.
Native Search now resets before the baseline and within every measured list
journey, including both reads/time. TTL/permissions/rates/budgets are unchanged.

## D7 completed measurement and access-path evidence

**PASS:** zero errors/budget failures, valid pacing, complete cleanup and restored
initial stopped cluster. Nineteen HTTP cookie sessions plus one actual Chromium
session ran100normal/200peak logical lookups (95/190HTTP plus5/10Chromium);
history is30separate HTTP lookups. Maximum observed concurrent new reads was1,
not20simultaneous reads. List reopen, native Search, pagination and dependent
reads remain in actual counts and browser elapsed time. All table values are ms,
rounded to three decimals; raw values remain retained.

| Profile | Read suffix | n | p95 | p99 |
| --- | --- | ---: | ---: | ---: |
| normal | query | 125 | 62.522 | 159.246 |
| normal | order-context | 105 | 20.971 | 32.786 |
| normal | stock/query | 100 | 31.175 | 58.817 |
| normal | detail | 100 | 13.081 | 15.500 |
| peak | query | 250 | 42.382 | 55.626 |
| peak | order-context | 210 | 16.198 | 19.913 |
| peak | stock/query | 200 | 24.869 | 27.532 |
| peak | detail | 200 | 11.353 | 12.731 |
| history | query | 30 | 30.761 | 36.244 |
| history | order-context | 30 | 23.800 | 25.738 |
| history | stock/query | 30 | 22.020 | 24.589 |
| history | detail | 30 | 11.820 | 15.320 |

Server read target: p95≤2000ms/p99≤4000ms, actual ingress→finish including
admission/auth/pool/SQL/serialization.

| Browser profile | View/journey | n | p95 | p99 |
| --- | --- | ---: | ---: | ---: |
| normal | query | 5 | 668.884 | 668.884 |
| normal | order-context | 5 | 634.599 | 634.599 |
| normal | stock/query | 5 | 228.874 | 228.874 |
| normal | detail | 5 | 325.701 | 325.701 |
| normal | complete-lookup | 5 | 1858.206 | 1858.206 |
| peak | query | 10 | 330.087 | 330.087 |
| peak | order-context | 10 | 394.015 | 394.015 |
| peak | stock/query | 10 | 135.923 | 135.923 |
| peak | detail | 10 | 315.311 | 315.311 |
| peak | complete-lookup | 10 | 1043.529 | 1043.529 |

Every view/complete journey passes p95≤3000ms/p99≤6000ms, including necessary
existing Sales reads. n5/10 means p99 is observed maximum, not a population SLA.
Think time and separately confirmed commands are excluded.

| Writer | n/window | Baseline p95/p99 | Normal p95/p99 | Peak p95/p99 |
| --- | ---: | ---: | ---: | ---: |
| RequestReservation | 10 | 206.433 / 206.433 | 453.537 / 453.537 | 43.250 / 43.250 |
| ActivateReservation | 10 | 163.096 / 163.096 | 107.351 / 107.351 | 69.761 / 69.761 |
| ConfirmSalesOrder | 10 | 61.471 / 61.471 | 62.755 / 62.755 | 64.102 / 64.102 |
| PostGoodsReceipt | 10 | 69.138 / 69.138 | 45.464 / 45.464 | 34.234 / 34.234 |
| DispatchShipment | 5 | 107.068 / 107.068 | 115.892 / 115.892 | 91.336 / 91.336 |

Reservation commands use actual HTTP ingress→finish including transaction/audit/
outcome; all windows pass p95≤2000ms/p99≤4000ms. Other writers report owner-command
duration, identical boundaries/scripts across windows. Normal Request tail was
higher than baseline but within budgets; n10/window has limited confidence, no
causal attribution or relative-percentage pass is claimed. No P4b waiver applies.

Combined overlap (retain individual windows above):

| Command | n | p95 | p99 |
| --- | ---: | ---: | ---: |
| RequestReservation | 20 | 173.004 | 453.537 |
| ActivateReservation | 20 | 96.450 | 107.351 |

| Window | Actual elapsed ms | Scheduled/dispatched | Max start lateness ms |
| --- | ---: | ---: | ---: |
| writer-baseline | 300017.566 | 45/45 | 13.122 |
| normal | 300001.887 | 145/145 | 21.393 |
| peak | 300007.771 | 245/245 | 23.816 |
| history | 90009.744 | 30/30 | 14.585 |

135writers plus1410new-read samples total1545server/owner records:1470actual HTTP
responses completed200 and75owner-command records were accepted.75browser records
describe15actual journeys and four constituent views, not
75independent journeys. No failure/deadline was discarded.50ms sampling observed
no Lock wait; sub-sample waits are not excluded. No material contention signal or
absolute failure required further investigation.

Exactly20000schema-valid synthetic REQUESTED intents were seeded across10customers:
10000selected-customer skew,1112second and1111each other eight. Global20002one-kg
rows include two pre-existing fixtures; this is not the seed count. These are
synthetic existing-schema facts, not genuine command/audit histories. Capacity
validation passed.30lookups alternate the actual10000-intent order and16original
selected Units.

Ten actual intercepted adapter SELECT plans ran as restricted runtime EXPLAIN
ANALYZE BUFFERS with4s timeout. Existing primary-key list path returned26rows
including lookahead; existing reservation_request_demand path aggregated10000
actual rows in5.364ms (1011shared hits). Candidate/Ledger/link plans returned16
Units. Maximum execution was5.364ms; warm-cache plans had0shared reads. No index/
migration/schema change is needed for this approved profile.

Synthetic local loopback/warm-cache evidence does not establish factory capacity,
cold-cache/arbitrary-growth performance, hosted CI, UAT or a population SLA.
P4a OPEN deployment gate and P4b exception remain separate. No further performance
experiment or latency optimization is required after this PASS.

## Operational limits and next work

Persistent REQUESTED intents cannot be edited/canceled/transferred/expired and
consume request capacity even after rejected activation. Partial ACTIVE claims
can exclude further claims on that Unit; current Shipping requires whole current
Unit kg. The Owner acknowledged these bounded backend limits. New UI entry uses
the whole observed Unit only when eligible; legacy partial rows remain visible
and supported activation carries explicit warnings. No repair/split/release/top-up,
Warehouse browse, Shipping/Production action, money or portal ordering is delivered.

The [Owner package](P4C_OWNER_ACCEPTANCE_PACKAGE.md) and APR-054 preserve the
irreversible limits and actual human decision. Stop at **P4c SOFTWARE ACCEPTED BY
OWNER — NOT DEPLOYED**. P4d Shipping UI is only the next proposed interface and
needs separate authorization. No push,
deployment/factory pilot, migration/index or subsequent-slice work is authorized.
