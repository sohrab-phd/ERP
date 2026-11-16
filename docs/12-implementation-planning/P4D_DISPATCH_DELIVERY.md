---
id: PLAN-P4D-DELIVERY-001
title: P4d Dispatch consolidated delivery and verification
phase: 12-implementation-planning
status: in_review
version: 0.3.2
owners: [delivery-lead, chief-solution-architect, security-architect]
depends_on: [APR-056, APR-055, APR-054, APR-024, ADR-0019, IMPL-P4C-001, GOV-CODEX-CONTEXT-001, PLAN-DEV-WORKFLOW-001]
last_reviewed: 2026-11-16
approval: APR-056
---

# P4d Dispatch - Owner software accepted; not deployed

**P4d SOFTWARE ACCEPTED within APR-055 D1/D2; NOT DEPLOYED. Factory UAT / pilot NOT AUTHORIZED.** Actual
Owner directive dated 2026-11-15 authorizes focused discovery/compact design.
Clean local baseline: `371d84086889ca3202d767997df2a4c7d3c4019f`.
P4c is accepted under [APR-054](../00-governance/approved-baselines/APR-054-p4c-owner-software-acceptance.md),
NOT DEPLOYED. This is the single maintained P4d scope/design/decision/evidence
record; implementation and retained acceptance evidence will be added here only
after their respective authority and execution. Actual Owner implementation approval is recorded separately in APR-055.

The design-phase authority/baseline text above is historical; current D1/D2 execution authority is APR-055 plus the separately approved reconciliation and one-path amendment recorded below.

## Verified delivery - software accepted by actual Owner on 2026-11-16

**P4d SOFTWARE ACCEPTED; NOT DEPLOYED.**
Bounded authority is immutable APR-055 at `2f455a5801922c1cc51824269507f1d9861ce698`,
referencing design `90eca1022fd2ed2ff329ff8ad552a5b966edc883`, plus the separately
approved protected reconciliation and one-path amendment. The actual Owner accepted
this final verified snapshot on 2026-11-16. Formal APR-056 is created after its separately authorized one-path amendment.
Local commits remain pending Owner execution; the final handoff is below.

### Delivered behavior and verification

Seven exact-customer Shipping reads and the fixed adapter for eight unchanged
Shipping commands now support the native Persian RTL Dispatch workspace. Whole-Unit
package/shipment selection, exact kg/manifest previews, separate informed confirmations,
owner-verified dispatched readback, Shipping-only session material, encrypted original-key
recovery and cross-workspace write interlocks are implemented. Navigation resumes
canceled scoped reads without stale facts or a stuck busy state; initial read failure
retains an explicit retry. Confirmation identities are labeled separately, timestamps
remain isolated LTR values, and Shipping success feedback names the correct operation.
Existing business commands, atomic owner/IPS bundles, dependencies and schema/indexes
are unchanged.

| Final gate | Actual result | Evidence |
| --- | --- | --- |
| Pinned Windows environment | Node 24.21.0 / npm 11.19.0 / PostgreSQL 18.6; configured disposable database, distinct restricted runtime/owner roles, loopback port 55438, UTF8 and stable existing PID record verified | [Environment history](../../artifacts/tests/p4d-implementation/environment.json); guarded identity output in each successful launcher receipt |
| Build and root verification | PASS: build, preflight, format, lint, boundaries, typecheck, **341 unit / 449 real-PostgreSQL tests**, zero failures/skips | [Final Acceptance receipt](../../artifacts/tests/p4d-implementation/acceptance.json), [complete retained log](../../artifacts/tests/p4d-implementation/acceptance.log) |
| Focused integration/component gate | **122/122 PASS** before final presentation additions; affected presentation/retry tests subsequently passed and are included in the final 341-unit gate | [Focused receipt/log](../../artifacts/tests/p4d-implementation/focused.json) |
| Actual Chromium | **12/12 scenarios PASS**, zero console errors; Edg/157.0.4341.60, dedicated exact temporary profile and automation flags verified; debugger observed listening only on 127.0.0.1:9338; sandbox unchanged | [Chromium receipt](../../artifacts/tests/p4d-implementation/chromium.json), [process/health observations](../../artifacts/tests/p4d-implementation/browser-process.log) |
| D2 workload | Protocol/launcher/complete PASS, zero correctness and absolute-budget failures | [Performance report](../../artifacts/tests/p4d-implementation/performance.json), [raw samples](../../artifacts/tests/p4d-implementation/raw-samples.json), [13 SQL plans](../../artifacts/tests/p4d-implementation/sql-plans.json) |
| Independent final review | Engineering/API, Database, Security and QA/UX PASS; all required findings closed | [Review evidence](../../artifacts/tests/p4d-implementation/reviews.md), [final source binding](../../artifacts/tests/p4d-implementation/source-snapshot.json) |

These are local Windows verification results, including the complete root `npm run verify`
gate, not hosted CI. PostgreSQL tests exercise real transactional, concurrent, rollback,
audit, exact-stock and lost-COMMIT behavior. Chromium covers Shipping-only authorization,
all eight separately confirmed transitions, partial/non-partial/overflow prevention,
encrypted recovery/interlocks, session rotation/revocation/expiry and existing workspace
regressions. Screenshots verify desktop/mobile and equivalent 200%/400% reflow; native
browser zoom is not claimed.

### D2 results and practical limits

The frozen workload used **20 authenticated sessions (19 HTTP and one Chromium)**,
with staggered starts; five-minute writer baseline, normal and peak windows; **100 normal
and 200 peak logical lookup journeys** (20/40 per minute, including 5/10 Chromium
journeys); and a separate **30-journey / 90-second history scenario**. History seeded
20,000 synthetic DRAFT shipment documents across ten exact customers: 10,000 in the
largest scope, 1,112 in the next and 1,111 in each remaining scope. Existing schema,
constraints and indexes were used.

| Metric | Largest reported group sample p95 | Largest reported group sample p99 | Approved p95 / p99 budget |
| --- | ---: | ---: | ---: |
| Server/owner operations, including all Shipping commands | <=271 ms | <=271 ms | 2,000 / 4,000 ms |
| Complete Chromium lookup journey | <=2,038 ms | <=2,038 ms | 3,000 / 6,000 ms |

The displayed upper bounds round the largest group percentiles up to whole
milliseconds; they are not pooled percentiles. The full report preserves each
phase/operation/state group and measurement boundary. Normal
complete-browser lookup n=5 has p95/p99 1,831.89 ms; peak n=10 has 2,037.97 ms.
Small-sample nearest-rank p99 values are observed sample results, **not population
service guarantees or factory capacity claims**. No P4b relative-performance waiver
was used.

Retained evidence contains **2,640 server/owner-command samples, 120 browser component/
journey samples and 16,193 contention observations**. All scheduled starts dispatched;
largest lateness was below 20 ms. Exact post-window checks verify 240 original accepted
audits/outcomes, 90 ledger effects, 15 dispatched shipments, +165 kg on-hand and reserved
deltas, and zero Ledger/Balance drift. Maximum observed HTTP request concurrency was
**2**, distinct from the twenty authenticated workload sessions. No Lock wait was
observed by the observer with a nominal 50 ms delay; shorter waits may be missed,
so absence of contention is not established. The thirteen SELECT execution plans
cover recorded history/scoped owner access paths under selected skew parameters;
baseline/dispatched-history plan guarantees are not claimed.

### Retained failures, fixes and source binding

The earlier complete-suite attempt remains FAILED in history (175 passed / 247 failed
of 422 reported tests). Its PostgreSQL log records backend exception `0xC000013A`,
recovery and shutdown. The initiating cause remains **UNKNOWN**. The failures did not
reproduce in the fresh complete 449-test PostgreSQL run; that is not a causal explanation
or waiver of the failed evidence.

Earlier timestamp-guard, browser-startup, driver/fixture and source failures also remain
retained. The launcher now checks bounded startup-time consistency rather than incorrectly
equating the PID-file timestamp with PostgreSQL's later start timestamp (observed delta
1,016 ms), while preserving exact database/role/version/loopback/data-directory checks.
Runner observer errors save evidence immediately, cancel remaining scheduled work and
fail through cleanup; late observer/cleanup errors cannot leave success flags true.
Driver waits respect inherited disabled fieldsets and the authenticated no-grant screen;
expiry fixtures satisfy existing constraints. No hook, approval policy, ACL or OS setting
was changed to obtain these results.

Measured source SHA-256:
`7546e0ee83ee3395d1f7ee8cc3cba65303dd5efdd3600fb22e7e1d724c65e83a`.
Compiled source SHA-256:
`4f2c37dd706211fa1171edfd5dbdd87989f8719c9fc363643a6bc80b1a35562a`.
The final source snapshot binds current file hashes to these results. Protected controls
remain byte-identical to their approved post-amendment state: **76 write paths / 33 commands**,
canonical APR-055 gate SHA-256 `323f999ca27325679bde0c8312bebbf03805462f4980434522de23a8ee5abf4e`,
local unlock SHA-256 `2cff3a4c3eaf8250a59d4afc588a758f204ca9d9bfc536105495f5a368ebf88b`.
The retained 164/164 reconciliation probes demonstrate hook-level admission only;
actual native Codex interception is not established.

### Reproduce the local checks

Both Owner-managed prerequisites remained running throughout the successful full
regression and D2 run. The scripts neither restart nor stop those Owner processes.
Use the existing acknowledged disposable test configuration and pinned Windows
binaries; never substitute factory data, a new cluster or broader roles.
The browser uses the exact dedicated profile `%TEMP%\navard-p4d-owner-chromium`,
`--enable-automation`, `--remote-debugging-address=127.0.0.1` and
`--remote-debugging-port=9338`; sandbox-disabling arguments are rejected.

```powershell
$env:P4D_CHROMIUM_DEBUG_PORT = '9338'
pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Environment
pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Focused
pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Chromium
pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Acceptance
pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Performance
```

Evidence and local launcher files reside at
`D:\projects\NavardKaran\Design-ERP\artifacts\tests\p4d-implementation`.
They are local ignored verification artifacts, not credentials to stage. The exact
manual product/document staging lists below exclude environment files, local unlock
and generated evidence.

### Owner decision and preserved boundaries

**P4d SOFTWARE ACCEPTED; NOT DEPLOYED. Factory UAT / pilot NOT AUTHORIZED.**
The actual Owner issued **OWNER DECISION — P4d SOFTWARE ACCEPTANCE** on 2026-11-16,
limited to the final verified source snapshot within APR-055 D1/D2. The focused
read-only closure check matched all 45 retained source/document entries and both
verification tools before documentation edits; measured source/compiled hashes and
retained passing receipts agree. No expensive suite was rerun.

Formal immutable [APR-056](../00-governance/approved-baselines/APR-056-p4d-owner-software-acceptance.md)
records the actual decision. Its separately authorized one-path amendment is
applied and validated: **77 paths / 33 unchanged commands; 166/166 admission/denial
probes PASS**, with prior evidence preserved. Canonical APR-055 gate is byte-identical.
Local commits remain pending Owner execution; Codex made no Git writes.

P4a's migration-wide deployment gate remains **OPEN**; P4b's existing exception is
unchanged; P4c remains accepted and **NOT DEPLOYED**. Historical PostgreSQL shutdown
cause remains **UNKNOWN**. D2 is synthetic local evidence, not demonstrated factory
capacity. Native Codex interception and hosted CI remain unverified. No push,
deployment, factory UAT/data/pilot, P5 implementation, schema/index change or
deployment-gate closure is authorized. Next backlog capability is P5a Planning /
managerial workflow, requiring separate Owner authority; no work on it is started.
Stop at acceptance recording and Owner-executed local commits. Ready to push: **NO**
until commits exist, and no remote push is authorized by this task.

## Goal, source precedence and trace

Give an individually authenticated Shipping operator at the factory's existing
operator workstation a discoverable native Persian RTL journey:
ACTIVE reservation -> package -> pack/unpack -> shipment assignment -> READY ->
LOADING -> separately confirmed dispatch -> current readback. Use existing
commands, whole Units and exact kg; no Sales grant should be required to ship.
Warehouse and Sales users retain their existing workspaces and need an explicit
current ACT-SHIP customer grant to use this one. Named people/UAT remain OQ-019.

Primary sources: SRC-001 original architecture report (read-only paragraph
extraction, not a new factory interview); original clarification documents and
[recorded OQ answers](../00-governance/team-answers/README.md);
[APR-024 actual normal-shipment policy](../00-governance/approved-baselines/APR-024-shipment-increment-scope.md);
[ADR-0019](../00-governance/adrs/ADR-0019-normal-stock-dispatch.md);
[accepted Shipping implementation](SLICE_STOCK_SHIPMENT_IMPLEMENTATION_STATUS.md);
[P4b](P4B_IMPLEMENTATION_STATUS.md)/[P4c](P4C_IMPLEMENTATION_STATUS.md) accepted UI.
Later actual factory/Owner answers and accepted executable contracts control
over original proposals. SRC-004-SRC-007 are purchase/receiving evidence, not
authority for outbound carrier fields or Shipping permissions.

| Factory requirement/source | Approved decision | Workflow/contract | Required test evidence (future unless stated) |
| --- | --- | --- | --- |
| SRC-001 Shipping, customer/order ownership, partial shipments, packing/loading and definitive stock exit | APR-024; ADR-0019; OQ-006 | Eight unchanged commands below; same confirmed order/customer, complete reserved Units, zero tolerance, original line partial permission | Existing Shipping PG tests; new browser happy path, no-partial line and competing dispatch regressions |
| Original clarification/OQ-001: kg authoritative; OQ-008: one active claim, no arbitrary expiry | OQ-001/OQ-008 as bounded by APR-024 | Exact positive whole-kg claims equal full Ledger onHand/reserved and Balance; no splitting, rounding, expiry or override | Partial/fractional/oversized claim disabled and server rejection; Ledger/Balance drift and claim races |
| SRC-001 Packaging/Shipment evidence and audit; independent delivery lifecycle | APR-024; ADR-0019 | Shipment/order/Unit/kg/actor/server-time/posting outcome; IPS stock exit, consumed reservation, durable result | Atomic rollback/crash/uncertain-COMMIT, duplicate effect, readback and replay proofs |
| Original proposals included QC, transport fields and financial/closure conditions | Later OQ-005 current-MVP no QC; OQ-007; APR-024 | No new QC/payment/invoice/carrier prerequisite; DISPATCHED does not assert customer delivery or close Sales | No financial/QC calls or hidden gate; excluded fields/commands rejected; remaining demand preserved |
| Factory individually attributable operations and isolated customer documents | APR-024; accepted Identity and security contracts | Personal current exact-customer ACT-SHIP; proposed narrow discovery authorization below | Role-only/org-only/foreign/temporary/revoked negatives; permission changes during read/replay |

SRC-001 extraction inspected Shipping/customer/inventory examples, including
Package/Shipment/Delivery separation and stock exit versus transfer. Original
QC/payment/READY-to-dispatch examples are historical proposals; the accepted
backend requires LOADING and APR-024 supersedes those prerequisites. No factory
delivery confirmation, external order-code mapping, transport fields or new
exception rule is supplied. Current OQ register explicitly reports **no business
blocker for bounded normal dispatch**; delivery/returns/exception/carrier branches,
new tolerances, real staffing/capacity and pilot prerequisites remain separate.

## Reuse and essential gaps

Source authority: [Shipping commands/service](../../apps/backend/src/modules/shipping/shipping-service.ts),
[contracts](../../apps/backend/src/modules/shipping/contracts.ts),
[Shipping store](../../apps/backend/src/infrastructure/postgresql/shipping-store.ts),
[Inventory Shipping port](../../apps/backend/src/modules/inventory/shipping.ts),
[composition](../../apps/backend/src/composition-root.ts),
[bearer adapter](../../apps/backend/src/transport/shipping-http.ts).

| Reusable now | Essential addition proposed for P4d |
| --- | --- |
| Eight accepted v1 business commands, current ACT-SHIP checks, atomic IPS dispatch, immutable audit/outcome | Fixed cookie/CSRF browser adapter to those commands; keep bearer endpoints unchanged and Origin-denying |
| GetPackage/GetShipment keyed reads | Bounded operator discovery and whitelisted coherent detail. Current GetShipment entries are **dispatch facts**, empty before dispatch; derive current manifest from assigned packages, not that empty array |
| Inventory-owned ACTIVE/CONSUMED reservation/claim/Unit/dispatch evidence; Sales confirmed demand port | Narrow read-only owner ports admitted only for the selected Shipping customer/order; do not reuse ACT-SALES-only Reservation endpoints or grant Shipping general inventory/Sales browsing |
| Existing shell, tables/forms, confirmation, exact-string values and encrypted pending-intent handling | One Dispatch workspace, Shipping-only roster/context, separate Shipping encrypted namespace and inclusion in the existing all-workspace write interlock |

Preserve Modular Monolith and published owner directions: composition wires
Identity authorization, Shipping orchestration, Sales demand and Inventory
evidence ports. Shipping does not query/write another module's tables directly.
Read SQL lives with the owning adapter; no new dependency, framework, font,
service, cache, migration/index or maintained projection. Existing customer
reference labels may be resolved through a narrow Sales-owned port only after
Shipping scope admission; missing labels display exact customer UUID, never an
invented name or an omitted authorized customer.

## Proposed fixed browser/read contracts

All routes are POST under `/ui-api/shipping/v1/`. These are **proposed new
disclosures requiring D1 below**, not authority inherited from P4a/P4b/P4c.
Identity supplies an opaque server-issued principal/current authorization and a
bounded roster of its exact ACT-SHIP customer grants; no full grant list leaks.
Every non-roster route requires exactly one UUID `x-customer-id` and matching
current personal grant. No organization/wildcard fallback or client actor/role.

| Suffix | Input and minimal output |
| --- | --- |
| `customers/query` | Bounded paging and optional exact customer UUID; own current Shipping customer UUID and existing safe label or UUID fallback. Authorization/filtering before limit/lookahead; no Sales-role prerequisite |
| `orders/query` | Selected customer, optional exact order UUID and page; confirmed order UUID/time only. Include orders with no eligible claims so absence is explained, not silently hidden |
| `order-context` | Exact order UUID, reservation-page cursor; confirmed line UUID/demanded kg/partial permission/committed shipped kg/remaining kg plus paged own ACTIVE reservation UUID/Unit UUID/item UUID/kg/current Unit state and whole-Unit eligibility reason. Own current packed/assigned document reference where relevant; no other-order owner or claim details |
| `packages/query` | Optional exact order/package/shipment UUID and package-state filter; own package UUID/order/state/shipment link/time/count/exact total kg, paged. Shipment filter supports inspecting a blocked oversized manifest |
| `packages/detail` | Exact package UUID; immutable entries, current state/own shipment link, created/updated time and recorded actor attribution |
| `shipments/query` | Optional exact order/shipment UUID and shipment-state filter; own shipment UUID/order/state/time/package/Unit counts/exact total kg, paged |
| `shipments/detail` | Exact shipment UUID; assigned package links/current manifest, immutable dispatched entries separately, state/timestamps/recorded creator and dispatcher attribution, snapshot observation time. For DISPATCHED, owner-verified consumed claims and committed stock-exit evidence yield a minimal verified-posting status; inconsistency is unavailable, never an unverified success or raw Ledger disclosure |
| `commands` | Unchanged v1 envelope, empty preconditions; allow only the eight commands below, fixed ACT-SHIP derived by server; existing durable outcome and binding semantics |

Reject unknown keys/invalid filters; no free text, exports or automatic polling.
Page sizes 10/25/50 (default 25), stable UUID keyset order, opaque signed cursor
with five-minute TTL bound to session/installation/authority/customer/route/filter;
restart on expiry, no permission caching or cross-customer cursor reuse. Rows
including lookahead are scoped before limits and enrichment. Context returns all
bounded confirmed lines and pages reservations without truncating totals;
aggregates include all relevant committed dispatch facts, not the current page.
Valid manifest detail caps remain 32 packages/32 distinct Units; per-package
entries at most 32. The unchanged assignment command does not check cumulative
capacity/demand; READY/dispatch do. Detect a 33rd package/Unit with bounded
sentinels. An authorized over-limit response retains shipment identity/state and
an explicit capacity blocker (for example, at least 33 packages), but omits the
manifest/total and disables actions. List summaries use the same incomplete
marker, never a truncated/zero total. Own shipment-filtered paged packages remain
inspectable. Do not aggregate an unlimited invalid manifest to invent exact totals.
Other evidence bounds/integrity failures return explicit unavailable, never
partial actionable success. Implement bounded SQL, statement/deadline limits and evidence-cap checks
using accepted read patterns; retain plans and reject overflow rather than scan
or accumulate unlimited history. Read-body cap 8192 bytes/depth 4, max 16 active
handlers, 7800ms read/30000ms command deadlines; command body/envelope retains
the existing 4096-byte bound. Abort/timeout never establishes command failure.

Coherent per-response repeatable-read, read-only snapshot, released before fresh
session/account/grant checks on **success and private errors**. No stale response
render after logout/customer/role/session change. Fresh roster checks cover every
returned/lookahead customer. Read eligibility is advisory; commands revalidate
with their existing locks. Missing and foreign document IDs share safe not-found
behavior; unauthorized sessions/scopes fail closed. Only whitelisted source
attribution is disclosed; no bindings, raw audit/Ledger/outcomes, commercial
amounts, unrelated documents, private stock codes or competitor facts. List
`observedAt`/detail readback distinguish current state from historical receipt.

## Operator journey, irreversible limits and exceptions

| Operator action | Existing command/payload | Visible result and essential guard |
| --- | --- | --- |
| Select customer/order/complete ACTIVE reservations; review exact entries and total; create package | DraftPackage `{orderId,reservationIds}` | New DRAFT; 1-32 distinct claims; immutable contents. Partial/fractional claims show ineligible, never inflated or split |
| Explicitly pack DRAFT | PackPackage `{}` | PACKED; Inventory RESERVED -> PACKED, no quantity effect |
| Unpack unassigned PACKED | UnpackPackage `{}` | UNPACKED history; Unit back to RESERVED and claim remains ACTIVE. Repacking creates a new package; no edit/delete/reuse of UNPACKED document |
| Create shipment for same order; review and assign selected PACKED package | DraftShipment `{orderId}`; AssignPackageToShipment `{shipmentId}` on package target, each separately confirmed | DRAFT shipment; package ASSIGNED_TO_SHIPMENT. Before confirmation preview combined manifest/counts/per-line kg; block known duplicate/over-32/over-demand additions. Incomplete non-partial lines can still accept the next valid package. No accepted detach/reassign/unpack after assignment; warn before assignment |
| Review complete manifest, per-line demand/shipped/proposed/remaining and partial permission; mark ready | MarkShipmentReady `{}` | READY only with valid complete Units, <= demand and exact remaining amount for each included non-partial line. Failure leaves DRAFT; add other complete packages where supported |
| Begin loading | StartLoading `{}` | LOADING, no stock exit. Explicitly explain no accepted unload/back-to-DRAFT action |
| Separate final confirmation showing customer/order/shipment/Unit/kg and irreversible exit | DispatchShipment `{}` | DISPATCHED only from LOADING; exact atomic stock exit/claim consumption. Never automatically dispatch after loading |
| Read current result and retain receipt | No business command | Shipment/manifest/dispatch time/recorded actor/outcome; own reservation CONSUMED and stock effect verified through owner evidence. State says sent, never customer-delivered or order-closed |

One workspace has customer/order context and Package/Shipment lists with detail,
filters, Back preserving context, and a single primary next action. No raw UUID
entry is necessary to discover records. Preserve native Persian RTL shell and
terminology; IDs use isolated LTR text, quantities stay exact strings with kg,
and totals use exact decimal arithmetic. No JavaScript Number rounding. Visible
labels, inline errors plus focusable summary, keyboard/modal focus restoration,
status announcements, contrast, 375px/200%/400% reflow and reduced motion apply.
Read-only access to Packing/Shipping never enables production or WH writes.

Explain no customer grants/no confirmed orders/no ACTIVE claims/no eligible Units,
loading/unavailable/cursor expiry, stale facts, revoked access, competing pack,
changed demand, invalid partial-line totals, 32-Unit/package limits and DUP/conflict.
Existing DRAFT intents can overlap; only one live package owns a packed Unit.
Do not hide historical UNPACKED or duplicate DRAFT documents. There is no package
edit/cancel, shipment cancel/unready/unload, detach, dispatch reversal or release
command in scope. Pre-assignment checks are advisory UI prevention, not new
backend guards: races or existing bearer clients may still create an invalid
DRAFT. An impossible manifest after irreversible assignment must show the
specific blocker and stop; a new key/refresh is not a business repair. These are
accepted backend limits requiring explicit scope acknowledgement, not new rules.

Before every send, seal and verify ciphertext readback of the original exact
body/key/target/customer/principal in a distinct Shipping namespace. Block every
other business workspace while a write or unknown/corrupt/inaccessible intent
remains unresolved. Storage failure blocks initial send. Timeout/disconnect/lost
reply stays pending; explicit same-key recovery under the same current identity
only, never automatic replay, a replacement key, or automatic next transition.
Session/rotation/tab races retain existing fences; terminal durable rejection
is historical and cannot be converted into success by replay. A genuinely revised
action uses a fresh confirmation/key only after the prior terminal result is
resolved; readback alone never clears an uncertain command. Reuse the accepted
cookie/CSRF/no-store/safe-error boundary, with no tokens or payloads in URLs/logs.

## Security and transaction boundary

Commands remain in the accepted envelope/owner-port transaction: Identity locks
and fresh admission -> confirmed Sales order -> sorted Shipping documents ->
sorted reservation intents -> numerically sorted IPS Unit/claim/effect lock union
and Unit rows. Fresh post-wait checks precede writes/replay disclosure. The same
PG transaction covers Shipping states/source facts, Inventory packing/consumption,
both stable RELEASE/STOCK_OUT effects, Ledger, Balance, Unit SHIPPED, audit and
durable outcome. Business rejection rolls tentative work back to the existing
savepoint; technical failure aborts the bundle. Only ACT-IPS posts. No browser
workflow distributes the dispatch transaction or adds a second stock writer.

## Required verification / Definition of Done after authorization

| Gate | Required retained proof |
| --- | --- |
| Focused development | Unit/component route/DTO/bounds/cursor/exact-values and interaction/recovery tests; affected real-PG tests after changes. No substitute mocks for transactional/security behavior |
| Real PostgreSQL | Isolated restricted runtime/DDL roles on PG18.6; complete Shipping/Inventory/Sales/reservation invariants, scope-before-paging, coherent reads under dispatch/pack, all-or-nothing evidence drift/overflow, revocation after waits/snapshot, duplicate packing/assignment/dispatch races, all dispatch write-window failures, audit failure, lost COMMIT and primary same-key recovery |
| Actual Chromium | Shipping-only user discovers/resumes journey without Sales grant; pack/unpack/new package/assignment/READY/LOADING/separate dispatch/readback; no-partial and permitted partial shipments, multi-package contents before dispatch; pre-assignment known-overflow/overage prevention and preexisting/raced invalid-manifest explanation with paged investigation; irreversible-state warnings, all meaningful empty/error/uncertainty/storage/rotation states, cross-workspace interlocks; RTL/keyboard/reflow/exact values and Sales/Reservation/Warehouse regressions, Production denial |
| Security | Authentication/CSRF/Origin/cookie/session/IDOR, role/customer/installation isolation, org-only/temporary/unrelated actors, revoked outcome/error disclosure, cursor tampering, XSS-safe labels, duplicate/oversized/deep JSON and resource bounds, direct IPS denial. Independent current-source review, not inherited approval |
| Final regression/static/CI | Frozen Windows Node24.21.0/npm11.19.0: applicable root preflight, formatting, lint, boundaries, typecheck, complete unit/real-PG integration, build and actual-browser suite. Retain exact commands/snapshot/logs; hosted CI status only if actually executed, otherwise label local CI-equivalent. No Linux, upgrade or acceptance with failed required checks |
| Access paths/contention | Existing structures/indexes first; real plans and proposed D2 workload below. No schema/index changes without separate decision. Preserve P4a OPEN migration-wide deployment gate and APR-051 original-cause UNKNOWN/accepted P4b exception |
| Closure | Independent Engineering/API, Security, Database and QA/UX review of actual final code/evidence; all blocking/required findings fixed, affected tests/regressions rerun, no high/critical defect. Update this record, review final diff and `git diff --check`; one concise Owner acceptance package and immutable acceptance APR only on actual Owner decision; local coherent commits, stop for Owner push |

Proposed D2 profile (engineering assumptions, **not measured factory capacity**):
20 authenticated synthetic sessions (19 HTTP cookie clients plus one actual
Chromium), 20 normal/40 peak staggered lookup journeys per minute for five
minutes each = 100/200 logical lookups; 5/10 are actual-browser lookups, counted
within those totals, with constituent calls reported separately. A lookup is
customer -> confirmed order -> context -> package list/detail -> shipment
list/detail, including dependent reads and fresh Search/cursor handling.
Use real pre-dispatch and dispatched fixtures; report route and view classes
separately. Predeclared unmeasured warmup/setup/human confirmation are excluded.

Same-schema five-minute writer-only baseline then each overlap window schedules
one of **each of the eight Shipping commands/minute**, plus 2 Sales, 2 Receiving,
2 RequestReservation and 2 ActivateReservation/minute on independent valid
fixtures (5 samples per Shipping command/window, 10 per other writer). At least
one explicitly confirmed browser command path is proved separately by E2E;
synthetic writers do not justify automatic product chaining. A bounded separate
20,000-document Shipping history/skew scenario across >=10 customers adds 30
lookups and parameterized plans; no pooled normative/history results.

Proposed absolute budgets: each new server read and each unchanged Shipping
command through its adapter p95 <=2s/p99 <=4s; each browser read/navigation view
and complete lookup p95 <=3s/p99 <=6s; other writer families retain their own
accepted absolute budgets. Measure server ingress to response finish and gesture
to stable authorized render, raw nearest-rank samples/counts/errors/actual pacing,
waits and maximum in-flight operations. Small browser/command samples make p99
the observed maximum with limited tail confidence. Zero correctness failures;
investigate absolute failures or material lock/contention evidence, retain
same-schema comparisons, no new relative-percentage waiver. Fix instrumentation
before reporting; retain failed attempts. Stop once required gates pass. All of
this is approved under APR-055 D2, not borrowed P4c performance approval or a measured PASS.

## Consolidated Owner decisions - APPROVED under APR-055

No unresolved factory business-policy blocker was found for **normal dispatch**.
The decisions below authorize the proposed slice and acknowledge its limits;
they do not choose new dispatch rules. No ordinary implementation choice needs
another approval after bounded authorization.

| Decision | Recommended bounded selection | Alternative / practical consequence | Owner status |
| --- | --- | --- | --- |
| D1 Scope/disclosure/operational limits | Authorize the eight-route browser surface, narrow Identity/Sales/Inventory read ports and native Dispatch UI above for personal exact-customer ACT-SHIP, eight unchanged commands, encrypted recovery and interlocks. Acknowledge no detach/cancel/unready/unload/reversal and whole-Unit limits | Defer P4d; or identify a genuinely required unsupported factory workflow for a separately authorized business/backend amendment before UI implementation. Do not silently omit it | APPROVED - APR-055 |
| D2 Verification/performance | Approve the proposed synthetic protocol/absolute targets, all required correctness/browser/regression/independent reviews and existing-index-first boundary. Any insufficient path requires an evidence-backed separate schema/index decision | Supply different explicit workload/budgets before implementation; no inherited performance waiver or fabricated capacity | APPROVED - APR-055 |

One Owner response can authorize D1/D2 together. Preparing the smallest concrete
P4d file/command allowlist and two-control baseline/unlock diff requires no extra
permission; align that proposal to the approved scope. Applying it remains a
separate explicit protected-control decision on the exact diff, before product
writes. Current controls remain untouched and cannot supply P4d authority.
No push/deployment/pilot/factory data operations,
different-module start, new business rules/dependencies or migration/index are
requested or authorized here.

## Design verification and retained evidence

Vendored UI package verifier PASS (75 files, pinned 2.15.0/revision
`b7d5353e0130feb8c5574ef1251f8a1db1873ccb`). Complete skill and applicable web
quick-reference sections read; isolated offline UX query returned Confirmation
Dialogs/Confirmation Messages, consistent with separate irreversible actions.
No replacement design system/dependency/catalog refresh. Local Graphify query
ShippingService identified service/composition/tests; graph baseline predates
this documentation task, so inspected current source is authoritative.

Combined independent design/Engineering/API, Security, Database and QA/UX review:
**PASS**, no remaining blocking/required or known high/critical design finding.
One medium required improvement was closed in the same iteration: unchanged
assignment can exceed manifest limits, so bounded sentinel/blocker responses,
paged investigation, advisory pre-assignment checks and tests now cover it.
An unnecessary proposal-preparation approval was also removed; actual protected
modification still requires separate authority. Review is design readiness,
not implementation verification or Owner approval.

Documentation validation PASS: four Markdown files, 473 local links, two anchors,
78 metadata dependencies, 55 unchanged existing APR records (APR-000-054), six
accepted ancestor bindings and exactly two OPEN Owner decisions. Source/scope
and working whitespace checks PASS. Independent focused Security/Database/API
re-review also PASS for the explicit minimal owner-verified dispatch readback.
Local staging/commit is **BLOCKED**: this session's filesystem exposes `.git`
read-only; `git add` could not create `.git/index.lock` (Permission denied).
No staged change or commit was created; an empty staged-diff check is not claimed
as validation of these changes. No permission/control workaround was attempted.
Local ignored
receipt: `artifacts/tests/p4d-design/documentation-validation.json`; it is not a
hosted-CI or remotely retained artifact. The design and review disposition above
are retained in this delivery record; commit remains pending the environment's
normal authorized Git write access.
No product suite, actual browser or performance run is claimed for this design
task; historical backend/P4c evidence is linked, not re-executed. After design
review/validation, stop for the consolidated Owner decision above.

## Earlier execution - authorized reconciliation validated (historical)

Actual Owner D1/D2 approval: [APR-055](../00-governance/approved-baselines/APR-055-p4d-dispatch-ui-implementation-authorization.md),
committed at `2f455a5801922c1cc51824269507f1d9861ce698`, following design commit
`90eca1022fd2ed2ff329ff8ad552a5b966edc883`. The subsequent actual Owner directive
explicitly authorized applying the exact two-control proposal. Both prior controls
were verified, accounting only for Stage A's APR-055 path addition. Canonical
baseline is now APR-055; local unlock is exactly 75 paths/33 commands, no other
protected setting/hook/ACL change. The earlier Stage A delivery-page blocker is
resolved by this explicitly approved final scope. Earlier discovery/OPEN and
pending-reconciliation wording above is historical where it conflicts with this
actual authorization; business contracts and the D2 protocol remain binding.

The initial validator incorrectly expected allow from beforeShellExecution for an
allowlisted confirmation-requiring command (77/78 probes matched before stop).
The separately authorized correction distinguishes four read-only shell commands
returning allow, the other 29 returning ask, preToolUse/Shell returning allow,
and unauthorized operations returning deny. No blanket equivalence or simulated
approval. Complete corrected run: **163/163 PASS** (75 file allows, 66 shell-event
probes, 22 negative probes). Both controls still match the exact approved proposal.
Initial failed receipt/probes remain in previousRuns/runs and the appended log;
new successful run has its own runId. Local ignored evidence:
`artifacts/tests/p4d-authorization/{gate-reconciliation.json,hook-admission.json,hook-admission.log}`.
Registered Cursor hook events were directly exercised; native Codex interception
is NOT demonstrated (Codex PreToolUse registration remains empty). No enforcement
coverage beyond these actual probes is claimed.

Compact execution sequence (one primary implementation effort):
1. Implement narrowly admitted Identity/Sales/Inventory owner reads, Shipping
   projections/cursors and fixed browser adapter; focused unit and real-PG proof.
2. Implement native Dispatch journey, advisory prevention/blocked states, separate
   confirmations and encrypted recovery with existing all-workspace interlocks.
3. Complete actual Chromium critical journeys, security/session/storage negatives
   and relevant accepted-workspace regressions; fix affected behavior.
4. Run the complete required root/static/build/unit/real-PG acceptance gate and
   approved D2 workload/plans/contention verification; retain failed attempts.
5. Independent Engineering/API, Security, Database and QA/UX implementation
   reviews, close all required findings and rerun affected proof/regressions.
6. Update this record/canonical status, final diff/scope checks and exact manual
   staging instructions if Git remains restricted; stop for Owner software acceptance.

No product verification/performance PASS is asserted by reconciliation. No push,
deployment, factory UAT/data operation/pilot, P5 or software self-acceptance.
## Earlier missing-path blocker and amendment proposal (historical; resolved below)

The approved 75-path list omitted `apps/backend/src/transport/browser-session.ts`.
That adapter whitelists browser session fields and issues the existing encryption
key only when the user has a listed organizational grant or hasCustomerSales.
A current exact-customer ACT-SHIP-only user has neither; the approved native
Dispatch recovery journey therefore cannot receive its key. Identity now has
Shipping-specific reader scaffolding, but no working Dispatch UI/API or complete
product capability is delivered. No alternate key-delivery route or fake Sales
permission is used to avoid the missing-file boundary.

Minimal protected amendment proposal, NOT APPLIED: preserve the currently
validated local unlock exactly and append one allowedWritePaths entry. Result:
76 paths, unchanged 33 commands. Canonical gate, baseline, hooks, permissions,
command list and all other fields remain unchanged. This only enables the
approved Shipping role marker/recovery-key behavior through the existing session
adapter; it supplies no broader customer grants or new business rule.

```json
[
  {
    "op": "add",
    "path": "/allowedWritePaths/-",
    "value": "apps/backend/src/transport/browser-session.ts"
  }
]
```

Bind that proposal to current unlock SHA-256
`83013b0f78f48e1baa82ab23da5a6fa2fdcff0e4c38be69188d7ad5424f6d273`.
The canonical gate remains SHA-256
`323f999ca27325679bde0c8312bebbf03805462f4980434522de23a8ee5abf4e`.
No amendment is applied without separate actual Owner authorization. If approved,
Owner manual staging must include this additional exact file; no new agent Git
command is requested while Git writes remain unavailable.

The required Environment run also failed before product tests: pinned Windows
binaries are present, but pg_ctl cannot create its restricted token (error 87;
server start error 3). The direct diagnostic invocation retained the same error.
Normal Owner startup of the existing isolated test cluster was requested; no
ACL/token/sandbox/service or alternate-database workaround. Environment receipt
remains failed, not a PostgreSQL test PASS. No unit/integration/browser/static/
performance completion or implementation review is claimed for this scaffold.

Corrected reconciliation PASS is separate: current successful run has 163 probes
(112 allow, 29 ask, 22 deny) and retains the initial 78-probe failed record.
Only actual registered-hook admission has been demonstrated; native Codex
interception remains unverified. No software self-acceptance, Git write, remote
push, deployment, factory operations/UAT/pilot or P5 work. Stop at these blockers.
## Earlier implementation checkpoint - before full verification resumed

**D1/D2 implementation authority remains effective; NOT VERIFIED / NOT OWNER ACCEPTED / NOT DEPLOYED.** The actual Owner approved the exact one-path amendment after the historical proposal above. The pre-amendment unlock SHA-256 matched `83013b0f78f48e1baa82ab23da5a6fa2fdcff0e4c38be69188d7ad5424f6d273`; the session-adapter path was absent and appended once. Current local unlock is exactly **76 paths / 33 unchanged commands**, SHA-256 `2cff3a4c3eaf8250a59d4afc588a758f204ca9d9bfc536105495f5a368ebf88b`. Canonical gate remains APR-055, SHA-256 `323f999ca27325679bde0c8312bebbf03805462f4980434522de23a8ee5abf4e`. Complete amended reconciliation: **164/164 hook-level probes PASS** (113 allow, 29 ask, 22 deny); prior failed and successful runs retained. Actual native Codex interception is not demonstrated. No further control/hook/permission/command changes.

Prepared source includes seven customer-scoped reads, fixed eight-command cookie adapter, narrow owner-read ports, package-derived pre-dispatch manifests, committed owner-verified post-dispatch readback, native Persian RTL workspace, exact whole-Unit/kg previews and preventive overflow blocking, separate confirmations, encrypted same-key recovery and global write interlocks. Shipping-only sessions receive the existing authorized recovery material without a Sales grant. Existing Shipping business commands, transaction/writer services, dependency baseline and database schema/indexes are unchanged.

| Requirement / approved decision | Implemented contract | Actual evidence / current limit |
| --- | --- | --- |
| APR-024 / ADR-0019 whole-Unit dispatch | Exact scoped owner evidence; assigned-package manifest; explicit READY / LOADING / Dispatch | Shipping read, intent, cursor and UI unit tests PASS; new real-PG browser lifecycle/read tests authored and compiled, **not executed** |
| OQ-001 / OQ-008 exact kg and one active claim | BigInt previews, whole-Unit advisory checks, bounded overflow responses | Unit cases cover fractional/partial rejection, duplicate/overflow blocking and totals beyond Number precision; real stock/concurrency/rollback proofs outstanding |
| APR-055 personal exact-customer ACT-SHIP | Fresh checks before/in/after snapshot, Shipping-only session marker/key | Unit session/key and current source-review closure; authored PG grant/last-grant/revocation/foreign/organization negatives remain unrun |
| APR-055 recovery / interlocks | Exact encrypted intent before send, same-key retry, epoch/session/customer fences | Actual app + WebCrypto unit tests PASS for lost replies, persistence faults, encryption races and late accepted replies; actual Chromium/uncertain-COMMIT proof outstanding |
| Approved operator confirmations | Target and combined manifest/count/total/per-line preview; isolated RTL identifiers | Component tests PASS for later-page assignment and delayed detail/context scope; actual Chromium usability evidence outstanding |

Actual non-database root results: **334 unit tests PASS, 0 failures, 0 skipped**; preflight, format:check, lint, boundaries (231 files), typecheck and build all PASS. These are local checks, **not hosted CI and not a complete CI-equivalent PASS** because mandatory PostgreSQL checks have not run. Earlier failed unit/fixture/lint attempts remain in the regression evidence history/log. Independent Engineering/API + Database, Security and QA/UX **source** findings were corrected and focused re-reviews reported no remaining source findings. Final implementation reviews must include the outstanding real-system evidence.

Retained local evidence (ignored artifacts; never stage credentials/environment files):

- [Reconciliation and retained run history](../../artifacts/tests/p4d-authorization/gate-reconciliation.json), [hook probes](../../artifacts/tests/p4d-authorization/hook-admission.json).
- [Environment receipts and retained startup failures](../../artifacts/tests/p4d-implementation/environment.json).
- [Focused app/component results](../../artifacts/tests/p4d-implementation/focused.json), [regression/static results and failed raw runs](../../artifacts/tests/p4d-implementation/regression.json), [complete current regression log](../../artifacts/tests/p4d-implementation/regression.log).
- [Independent source-review findings and closure](../../artifacts/tests/p4d-implementation/reviews.md), [exact current source scope/hashes](../../artifacts/tests/p4d-implementation/source-snapshot.json).

### Database prerequisite — Owner normal PowerShell

The approved existing isolated PostgreSQL cluster still returns **no response** on `127.0.0.1:55438`. No startup/ACL/token/sandbox workaround was attempted after the Owner-controlled-startup directive. From `D:\projects\NavardKaran\Design-ERP` in normal Owner PowerShell:

```powershell
& .\artifacts\tests\i1-environment\postgres\pgsql\bin\pg_ctl.exe `
  -D .\artifacts\tests\i1-environment\pgdata `
  -l .\artifacts\tests\p4d-implementation\environment.log `
  -o '-h 127.0.0.1 -p 55438' -w -t 30 start
& .\artifacts\tests\i1-environment\postgres\pgsql\bin\pg_isready.exe `
  -h 127.0.0.1 -p 55438 -t 3
```

Expected readiness: exit 0, `accepting connections`. On continuation, validate the configured existing isolated database and restricted runtime/owner identities using the existing guarded validator before tests. Do not create/replace a cluster or change schema/indexes to evade the prerequisite.

Remaining work: run/fix the new real-PG reads/browser/recovery tests and required existing transaction, audit, concurrency, exact-stock, rollback and lost-COMMIT regressions; complete the actual Chromium full-stack fixture/scenarios and D2 runners (not yet authored/executed), including all approved workload windows/history/skew/raw plans/contention evidence; then run the full applicable final root gate and evidence-based independent implementation review/closure. No required real-system suite is represented as passing. Retain P4a's OPEN deployment gate, P4b's confined exception and P4c/APR-054 accepted/NOT DEPLOYED state. No push/deploy/UAT/data/pilot/P5/software self-acceptance.

## Formal acceptance recording completed — 2026-11-16

[Immutable APR-056](../00-governance/approved-baselines/APR-056-p4d-owner-software-acceptance.md)
records the actual Owner decision and accepted 38-path SHA-256 manifest. It does
not invent a product commit hash. The manifest identifies the accepted working
snapshot independently of the later Owner-executed commits; APR-056 need not be
rewritten when those commits are created. The commands below verify and print the
actual product/acceptance hashes and their parentage.

The Owner separately approved adding exactly this path to local `allowedWritePaths`:
`docs/00-governance/approved-baselines/APR-056-p4d-owner-software-acceptance.md`.
Preconditions passed: 76 paths / 33 commands; path absent; canonical gate APR-055
byte-identical. Only that single insertion was applied: **77 paths / unchanged 33
commands**, with every other field and existing entry unchanged. Unlock SHA-256:
`2cff3a4c3eaf8250a59d4afc588a758f204ca9d9bfc536105495f5a368ebf88b` →
`7d7f05e0f0b82a1668cafa1c0c17e593c1118317fb65e9fb7b945e25a20dad50`.
Canonical gate SHA-256 remains
`323f999ca27325679bde0c8312bebbf03805462f4980434522de23a8ee5abf4e`.

The live pre-amendment APR write probe denied admission. Post-amendment **166/166
nonmutating probes PASS**, covering all 77 paths, both shell forms for all 33
commands, protected controls/historical APRs and out-of-scope product/P5/migration/
dependency/write/shell negatives. Installed `pwsh -NoProfile -File` loaded the actual
hook without an execution-policy override. The earlier Windows PowerShell block
occurred before hook loading, not a failed admission test. Prior receipts remain
preserved in the existing authorization JSON/log history. No hook, ACL, canonical
gate or other permission was changed. Native Codex interception remains unverified.

The retained verification snapshot remains byte-identical, including historical
acceptance-pending fields. All 45 snapshot entries and both verification tools
matched before documentation closure; all 38 accepted product files remain unchanged.
Measured source/compiled hashes match retained valid D2. Complete passing receipts
and historical failures are retained, with UNKNOWN shutdown cause unchanged.
No expensive suites, product changes, Git writes, deployment or next phase occurred.

### Final focused closure validation

PASS: exact **46 changed paths = 38 verified product + seven mutable documents +
APR-056**; staging empty; HEAD remains the APR-055 baseline. APR-000–055, hooks and
all other protected controls are unchanged. The only local unlock delta reconstructs
the exact pre-amendment SHA-256 when removed; every other byte is preserved.

PASS: immutable APR-056 SHA-256
`6d8557dda0de521d0039875f20536acd3a2b04e9e621aef2ebb9bc4ce936b863`;
all 38 manifest/source hashes and both verification tools match the retained
snapshot; source/compiled measurement hashes reproduce. **57 contiguous APRs
(000–056), 171 metadata dependencies and 885 local Markdown links** validate.
Working/staged whitespace checks PASS. All seven PowerShell blocks parse; all five
final handoff commands are physically single-line. Only read-only initialization
was executed: exact 38/7/8 lists, pinned APR, working hashes and empty stage PASS.
No staging/commit command was executed by Codex.

Focused independent governance/security review by `/root/acceptance_closure_review`:
**PASS; no required findings remain**. It independently confirmed the exact
amendment, receipts, accepted manifest, current boundaries and guarded handoff.
The single-line formatting finding was corrected and independently confirmed closed.
No completed expensive product suite was rerun; existing passing evidence and its
known limitations are preserved. Local commit hashes remain pending Owner execution.

### Exact manual local commits — single-line PowerShell handoff

Use **normal Owner PowerShell**, in order, one line at a time. Stop on any error.
Each line is a separate copy/paste command. Lines 2 and 4 stage and display the exact
reviewable diff; inspect it before the following commit line. The first line pins
the immutable APR bytes and loads exactly its 38 product manifest rows. It does
not discover staging paths from the working tree. The seven mutable documents and
APR-056 form the exact eight-path second commit. No ignored unlock, environment,
credentials or generated evidence are included; no force-add or broad staging.

1. Initialize pinned manifest, exact lists and verification helpers.

```powershell
Set-Location -LiteralPath 'D:/projects/NavardKaran/Design-ERP'; $ErrorActionPreference='Stop'; $p4dApr='docs/00-governance/approved-baselines/APR-056-p4d-owner-software-acceptance.md'; $p4dAprHash='6d8557dda0de521d0039875f20536acd3a2b04e9e621aef2ebb9bc4ce936b863'; function Invoke-P4dGit { & git @args; if ($LASTEXITCODE -ne 0) { throw 'Git failed; stop.' } }; function Assert-P4dEmptyStage { if (@(Invoke-P4dGit diff --cached --name-only).Count) { throw 'Staging is not empty; stop without resetting.' } }; function Assert-P4dPaths($expected,$actual) { if (@($expected).Count -ne @($actual).Count -or @(Compare-Object @($expected | Sort-Object) @($actual | Sort-Object)).Count) { throw 'Unexpected Git path set.' } }; function Assert-P4dApr { if ((Get-FileHash -LiteralPath $p4dApr -Algorithm SHA256).Hash.ToLowerInvariant() -ne $p4dAprHash) { throw 'Immutable APR changed.' } }; Assert-P4dApr; $p4dManifest=@([regex]::Matches((Get-Content -LiteralPath $p4dApr -Raw),'(?m)^\| `([^`]+)` \| `([0-9a-f]{64})` \|\r?$') | ForEach-Object { [pscustomobject]@{path=$_.Groups[1].Value;sha256=$_.Groups[2].Value} }); if ($p4dManifest.Count -ne 38) { throw 'Expected 38 manifest rows.' }; $p4dProductPaths=@($p4dManifest.path); $p4dDocumentationPaths=@('docs/00-governance/APPROVALS.md','docs/00-governance/CURRENT_PHASE.md','docs/12-implementation-planning/ERP_CURRENT_STATE_AND_NEXT_STEP.md','docs/12-implementation-planning/ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md','docs/12-implementation-planning/IMPLEMENTATION_BACKLOG.md','docs/12-implementation-planning/P4D_DISPATCH_DELIVERY.md','docs/INDEX.md'); $p4dClosurePaths=@($p4dDocumentationPaths)+@($p4dApr); function Assert-P4dSource { foreach ($e in $p4dManifest) { if ((Get-FileHash -LiteralPath $e.path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $e.sha256) { throw ('Verified file changed: '+$e.path) } } }; function Assert-P4dStage($paths) { Assert-P4dPaths $paths @(Invoke-P4dGit diff --cached --name-only); Invoke-P4dGit diff --cached --check; Invoke-P4dGit diff --quiet -- $paths; Invoke-P4dGit diff --cached --stat; Invoke-P4dGit --no-pager diff --cached }; function Assert-P4dProductCommit { if ((Invoke-P4dGit rev-parse ($p4dProductCommit+'^')) -ne '2f455a5801922c1cc51824269507f1d9861ce698') { throw 'Unexpected product parent.' }; Assert-P4dPaths $p4dProductPaths @(Invoke-P4dGit diff-tree --no-commit-id --name-only -r $p4dProductCommit); Assert-P4dSource; foreach ($e in $p4dManifest) { $expectedBlob=Invoke-P4dGit hash-object ('--path='+$e.path) -- $e.path; $actualBlob=Invoke-P4dGit rev-parse ($p4dProductCommit+':'+$e.path); if ($expectedBlob -ne $actualBlob) { throw ('Committed blob mismatch: '+$e.path) } } }; Assert-P4dEmptyStage; Assert-P4dSource
```

2. Verify starting source; stage and inspect only the 38 product paths.

```powershell
Assert-P4dEmptyStage; Assert-P4dApr; Assert-P4dSource; if ((Invoke-P4dGit rev-parse HEAD) -ne '2f455a5801922c1cc51824269507f1d9861ce698') { throw 'Unexpected starting HEAD.' }; Invoke-P4dGit add -- $p4dProductPaths; Assert-P4dStage $p4dProductPaths
```

3. Commit product and verify parent, exact changed paths, working hashes and Git blobs.

```powershell
Invoke-P4dGit commit -m 'feat(p4d): deliver Dispatch workspace'; $p4dProductCommit=Invoke-P4dGit rev-parse HEAD; Assert-P4dProductCommit; Assert-P4dEmptyStage; Write-Output ('Verified P4d product commit: '+$p4dProductCommit)
```

4. Stage and inspect only seven documents plus immutable APR-056.

```powershell
Assert-P4dEmptyStage; Assert-P4dApr; Assert-P4dProductCommit; if ((Invoke-P4dGit rev-parse HEAD) -ne $p4dProductCommit) { throw 'HEAD changed after product commit.' }; Invoke-P4dGit add -- $p4dDocumentationPaths $p4dApr; Assert-P4dStage $p4dClosurePaths
```

5. Commit acceptance/docs; verify both commits, clean status and final history.

```powershell
Invoke-P4dGit commit -m 'docs(p4d): record Owner software acceptance'; $p4dAcceptanceCommit=Invoke-P4dGit rev-parse HEAD; if ((Invoke-P4dGit rev-parse ($p4dAcceptanceCommit+'^')) -ne $p4dProductCommit) { throw 'Unexpected acceptance parent.' }; Assert-P4dPaths $p4dClosurePaths @(Invoke-P4dGit diff-tree --no-commit-id --name-only -r $p4dAcceptanceCommit); Assert-P4dApr; Assert-P4dProductCommit; Assert-P4dEmptyStage; $p4dRemaining=@(Invoke-P4dGit status --porcelain=v1 --untracked-files=all); if ($p4dRemaining.Count) { $p4dRemaining; throw 'Unexpected remaining changes; leave untouched and report.' }; Invoke-P4dGit log -2 --format='%H %s'; Write-Output ('Product: '+$p4dProductCommit); Write-Output ('Acceptance/documents: '+$p4dAcceptanceCommit); Write-Output 'Local working tree and staging are clean. No remote action performed.'
```

`git hash-object --path` performs a read-only hash using the same Git normalization
as staging; no `-w` is used. Working bytes are separately checked against the exact
accepted SHA-256 manifest. This accounts for repository line-ending normalization
without changing source. No actual product commit reference is required inside the
immutable APR because its manifest is the accepted identity; the verified actual
commit hashes are returned by lines 3 and 5. No placeholder hash is substituted.

No remote push follows these commands. Commit hashes, final clean-state result and
ready-to-push status remain pending actual Owner execution. Stop after local commits;
no deployment, factory UAT/pilot/data, schema/index change or P5 work is authorized.
