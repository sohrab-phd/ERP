---
id: PLAN-P4D-DELIVERY-001
title: P4d Dispatch consolidated delivery design and Owner decision
phase: 12-implementation-planning
status: in_review
version: 0.1.0
owners: [delivery-lead, chief-solution-architect, security-architect]
depends_on: [APR-054, APR-024, ADR-0019, IMPL-P4C-001, GOV-CODEX-CONTEXT-001, PLAN-DEV-WORKFLOW-001]
last_reviewed: 2026-11-15
approval: null
---

# P4d Dispatch - design only

**IMPLEMENTATION NOT AUTHORIZED; UI NOT IMPLEMENTED; NOT ACCEPTED.** Actual
Owner directive dated 2026-11-15 authorizes focused discovery/compact design.
Clean local baseline: `371d84086889ca3202d767997df2a4c7d3c4019f`.
P4c is accepted under [APR-054](../00-governance/approved-baselines/APR-054-p4c-owner-software-acceptance.md),
NOT DEPLOYED. This is the single maintained P4d scope/design/decision/evidence
record; implementation and retained acceptance evidence will be added here only
after their respective authority and execution. No new approval APR is invented.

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
this is proposed for D2, not borrowed P4c performance approval or a current PASS.

## Consolidated Owner decision request - OPEN

No unresolved factory business-policy blocker was found for **normal dispatch**.
The decisions below authorize the proposed slice and acknowledge its limits;
they do not choose new dispatch rules. No ordinary implementation choice needs
another approval after bounded authorization.

| Decision | Recommended bounded selection | Alternative / practical consequence | Owner status |
| --- | --- | --- | --- |
| D1 Scope/disclosure/operational limits | Authorize the eight-route browser surface, narrow Identity/Sales/Inventory read ports and native Dispatch UI above for personal exact-customer ACT-SHIP, eight unchanged commands, encrypted recovery and interlocks. Acknowledge no detach/cancel/unready/unload/reversal and whole-Unit limits | Defer P4d; or identify a genuinely required unsupported factory workflow for a separately authorized business/backend amendment before UI implementation. Do not silently omit it | OPEN / NULL |
| D2 Verification/performance | Approve the proposed synthetic protocol/absolute targets, all required correctness/browser/regression/independent reviews and existing-index-first boundary. Any insufficient path requires an evidence-backed separate schema/index decision | Supply different explicit workload/budgets before implementation; no inherited performance waiver or fabricated capacity | OPEN / NULL |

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
