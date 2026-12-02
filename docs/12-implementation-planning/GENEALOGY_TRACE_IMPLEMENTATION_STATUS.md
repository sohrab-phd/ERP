---
id: IMPL-GENEALOGY-001
title: Genealogy Projection and Trace implementation status
status: accepted
last_reviewed: 2026-12-03
---

# Genealogy Projection and Trace

## P5c frontend delivery — 2026-12-02

**P5c FUNCTIONALLY COMPLETE AND VERIFIED; formal Owner acceptance pending.** This
continues `f2477c9` under the Owner's explicit frontend completion instruction.
It does not record formal Owner acceptance, deployment or pilot authorization.

The native Persian RTL shell now exposes read-only traceability for existing
exact customer grants of ACT-WH, ACT-SALES and ACT-SEC. Inventory Unit details
and Sales order details provide contextual entry buttons. The dedicated workspace
supports all eleven accepted source kinds, forward/backward navigation from
material nodes and contextual references, bounded Back history, refresh and return
to the operational workspace. Known internal codes, source types and the invoking
Sales order/customer labels are reused; unavailable business labels are not
fabricated and exact identifiers remain isolated in RTL.

Material edges, source-node details, contextual document associations and recorded
events are separate sections. Consumption events identify their source Units and
link to their fact/operation/order context. Exact kg strings retain each edge's
quantity meaning: multi-parent result totals are never summed or relabeled as
measured parent contributions. Original intake, WIP/final output, residuals and
terminal scrap remain distinct. Package membership is not actual dispatch, and
DISPATCHED is not delivery confirmation. Standalone Sheet ancestry is preserved.

The existing browser Identity session response now includes `browser.traceScopes`
containing only that individual's current exact WH/SALES/SEC customer grants in
the configured authority, bounded at 256 entries. It discloses no new customer
record or organizational wildcard. Trace-only WH and SEC accounts gain no intake,
catalogue or administration interface. Every trace still uses the existing secured
GET endpoint and its server-side current-role/customer checks. The browser does
not confer authority from this discovery metadata.

Requests are aborted and private results removed on scope/input changes,
workspace departure, session/role change and access loss; generation and live-scope
checks reject late responses. No trace data is persisted in browser storage.
Missing/foreign roots share the same absence message. Network errors offer a
read-only retry, and query-limit rejection never displays a partial graph. Native
labels, keyboard controls, status feedback, touch-sized actions and responsive
table/card layout retain the existing design system and local font. No dependency,
framework, schema/index, business command or source-owner write is introduced.

Focused proof: 443/443 registered unit tests, including eight new component tests
and two shell-boundary tests; three real PostgreSQL trace/session tests; actual
Chromium 158 journeys covering all root kinds, current MES lineage, operational
entry links, isolation/revocation, late reads, keyboard/AX and desktop/mobile/reflow.
`run-BGA3Rm` commands passed but aggregate source stability is false solely because
the browser harness gained final accessibility assertions during that run. It is
retained as focused evidence, not the final stable gate. Independent review closed
the consumption-association and RTL identifier findings and found no remaining
required static/API/security/frontend/test issues.

The first stable complete run, `run-1IVUx6`, retained 443/443 unit and 479/483
PostgreSQL results. Three stale expectations (plus their parent failure) were
corrected against the current contracts: exact own trace-scope metadata, the
Owner-directed newest-first Sales ordering and captured material name. No product
semantics or privacy assertions were weakened. Its traceability and Sales
registration Chromium journeys passed; older Planning/MES/integrated scripts
needed the current persistent Sales registration and incoming material-review
prerequisites. Their stock, recovery, mass, route and closure assertions remain.

Actual result-screenshot review found a mobile caption collapsing into a narrow
letter column. The caption/card styling is corrected and the browser harness now
checks readable caption geometry alongside AX table/header semantics. Stable
focused `run-dLom49` passed 16 Sales and six Planning PostgreSQL checks and actual
traceability Chromium, with corrected desktop/mobile material-result screenshots.
Integrated, MES and Planning focused browser journeys subsequently passed in
`run-cRGJO8`, `run-bb8lMN` and stable `run-z7elyz`, respectively; retain aggregate
failure/source-change qualifications of earlier mixed runs.

Final complete stable gate `run-Eaen0z` **PASS**, completed 2026-12-02:
**443/443 unit and 483/483 real PostgreSQL integration tests**, zero failures,
cancellations or skips. Root preflight, formatting, lint, dependency boundaries,
typecheck/build and diff checks pass. All five actual Chromium runners pass:
traceability, persistent Sales registration, Planning, MES and integrated
sequential/parallel Sales-to-production closure. The receipt records
`sourceStable:true`, `changedSources:[]` and successful isolated PostgreSQL cleanup.
Thus a single complete passing PostgreSQL invocation now qualifies this candidate;
earlier failed and interrupted evidence is retained, not relabeled.

On 2026-12-03, read-only closure verification matched all 367 recorded source
hashes with zero changed, missing or additional source files. Tests were not
unnecessarily rerun after the pause. Independent engineering/API, Security,
Database and QA/frontend/test reviews closed all required findings, including the
mobile caption and consumption-association fixes. No required finding remains.
Actual Chromium includes 1366px desktop, 390px mobile and 683px reflow, native
keyboard focus, AX table/column-header retention and readable caption geometry.
No hosted CI, factory UAT, deployment or pilot proof is claimed.

This evidence binds the stable **combined working tree**, including preserved
uncommitted Sales/demo work, not a separately exported P5c-only tree. The local
P5c commit is isolated: Sales-dependent newest-first/material-name expectations
and guided Sales integration-script updates remain with that existing work;
only the P5c bootstrap expectation and committed-Planning workflow harness repairs
accompany the frontend. No Owner control, migration or unrelated Sales product
change is included. The final delivery reports the local commit hash.

P5c feature expansion stops here. The next roadmap area is the remaining
role-specific interfaces, followed by controlled P3 pilot preparation. Formal
Owner acceptance, remote push and factory operations remain separate decisions.

## P5c post-demo resumption — 2026-12-02

Authority: the Owner's explicit post-demo roadmap resumption in this chat,
recorded in [current scope](../00-governance/CURRENT_PHASE.md#post-demo-roadmap-resumption--2026-12-02).
The accepted backend below remains intact. The following audit records the
starting state before the completed frontend delivery above; it is retained as
historical evidence, not the current frontend status. No Owner acceptance,
deployment or pilot readiness is inferred.

### Repository and milestone status audit

Starting branch `codex/demo-p5b-integrated-ui`, HEAD `c02e21d` (2026-11-27,
Planning incoming review/business order references), preceded by `04b8b94`
(integrated MES/independent branches), `698f8be`/`b84c174` (Windows demo packaging)
and `175ae8c` (MES integration). Existing uncommitted Sales registration, read/UI,
migrations 0028/0029, tests/tools and an unrelated Owner hook edit are preserved.
They are not silently included in P5c delivery or treated as a clean baseline.

| Milestone | Implemented and tested | Owner software acceptance | Deployment / pending |
| --- | --- | --- | --- |
| P1 Purchasing | Delivered; retained verification | Yes | Factory deployment not evidenced |
| P2 Receiving | Delivered; retained verification | Yes, APR-047 | Factory deployment not evidenced |
| P4a Inventory | Delivered; retained verification and corrected regression file | Yes, APR-049 | Migration-wide writer-overhead deployment gate OPEN |
| P4b Sales | Accepted baseline; later registration remediation has targeted proof | Baseline yes, APR-052; later changes do not inherit acceptance | Latest remediation uncommitted; deployment not evidenced |
| P4c Reservation | Delivered; retained verification | Yes, APR-054 | NOT DEPLOYED |
| P4d Dispatch | Delivered; retained verification | Yes, APR-056 | NOT DEPLOYED |
| P5a Planning | Delivered baseline; later demo/incoming-review corrections have targeted proof | Baseline yes, [formal Owner acceptance](P5A_PRODUCTION_PLANNING_DELIVERY.md#formal-owner-software-acceptance--2026-11-17); later changes remain separately qualified | NOT DEPLOYED |
| P5b MES | Implemented; demo, unit, PostgreSQL and Chromium evidence, qualified below | Formal acceptance not recorded; demo completion confirmed by Owner | Demo package is not factory deployment |
| P5c Traceability | Accepted backend projection; secured browser read increment started | Full browser milestone pending | Navigation UI and final verification pending |
| Remaining role interfaces | Remaining administration/purchasing/invoice and other approved UI gaps | Pending by bounded slice | Follow P5c; existing backend functionality is not missing merely because its UI is pending |
| P3 controlled pilot | Not completed or ready | Pilot authorization pending | Software gates, deployment/environment/security, restore/fallback, UAT and training prerequisites remain |

P5b evidence reconciliation: the latest completed full verification is
`artifacts/tests/factory-demo/integrated-verification/run-LiTdXg`, with **418/418
unit and 478/480 PostgreSQL**, exit 1. Its nested delayed-issue P4a scenario omitted
`BeginStationInstruction`; the second failure is its parent. The source now
includes the required Begin and complete corrected P4a run `run-uDBRCz` passed
**32/32** without dropping assertions. The documented qualification is **448
unaffected cases plus 32 corrected cases**, not a single clean 480/480 invocation.
Focused historical genealogy `run-Ew8Iio` and security `run-fiCDeI` each passed
6/6. Those aggregate receipts record `sourceStable:false` because concurrent edits
occurred; their test results must not be presented as a stable final snapshot.
The interrupted `run-jNRd7U` started earlier and has no final suite result.

Later Sales remediation has 7/7 targeted PostgreSQL in `run-4xuLbk` and a successful
stable browser retry in `run-ZXa6Vr`; the first browser failure remains retained.
No complete regression qualifies the current combined dirty baseline. No
demonstrated unresolved PostgreSQL behavior failure remains after the documented
fixture correction. A stable final required suite is still owed before milestone
acceptance. This and outstanding P5b formal acceptance/pilot prerequisites do not
block bounded authorized P5c implementation. Sources:
[P5b delivery evidence](P5B_MES_DEVELOPMENT.md), accepted milestone records linked
from the [backlog](IMPLEMENTATION_BACKLOG.md), and local receipts above.

### Immediate P5c implementation steps

Goal: existing individually authorized Warehouse, Sales and Security users can
follow recorded material origin/impact and order associations without changing
stock, production or commercial state. Reuse INV-009/INV-019, published source
ports, exact kg and the existing read-only snapshot; never infer ancestry from
shared order/consignment membership or treat package membership as dispatch.

1. Connect the existing trace projection to the secured browser boundary with
   exact current role/customer admission and compatibility tests (first increment).
2. Add native Persian RTL entry/navigation from authorized operational context,
   forward/backward paths, origin/results and separate association/event details.
   Keep exact kg meanings, isolated identifiers, useful business labels and
   explicit loading/absence/query-limit/error/retry states. Do not infer new
   ACT-PLAN/OP/SHIP rights or an organizational Warehouse customer wildcard.
3. Verify current MES-produced lineage, isolation/revocation, source immutability,
   standalone Sheets, split/merge/residual/scrap, package versus dispatch and
   critical actual Chromium journeys. Run a stable full mandatory suite at the
   final milestone gate; retain failed attempts and fix real failures.
4. Close independent engineering/API, security, database and QA/UX findings;
   document actual limits and commit the bounded reviewed work locally. Formal
   Owner acceptance, push and pilot/deployment remain distinct.

No migration/index, new role, graph library, persistent projection, editable
genealogy, supplier/certificate fabrication, rework workflow, QC or portal order
entry is introduced. Existing source producers determine available evidence.
DoD for the first increment is secure closed-route delegation to the existing
projection, real current-MES forward/backward reads, exact scope/role/revocation
negatives, no source changes, relevant legacy regressions and independent review.
It does not constitute the complete P5c milestone DoD.

### First increment: secured browser trace reads

GET `/ui-api/genealogy/forward|backward/<kind>/<UUID>` uses the existing cookie,
same-origin, CSRF, no-store/CSP boundary. It requires exactly one `x-erp-role`
(`ACT-WH`, `ACT-SALES` or `ACT-SEC`) and one `x-customer-id` UUID. The selected role
must have that current exact customer grant; no role fallback or organizational
wildcard is added. Browser-only `receiving_unit` exposes the already-supported
WH accepted receiving origin alongside the ten existing root kinds. The existing
bearer contract and its ten root kinds remain unchanged: they do not authenticate
from cookies and reject Origin.

Both adapters invoke the same composition query and source owners. Browser
authority is freshly checked after successful, missing and failed reads. Bounds
remain depth 32, nodes 256, edges 1024, rows 256, calls 1024 and 256 KiB; overload
is rejected, not silently truncated. Each adapter holds at most four admitted
reads (eight across the two adapter instances) until underlying work settles,
including after the ten-second HTTP deadline. Database timeouts are unchanged.
No new screen is claimed by this increment.

First-increment verification on pinned Windows Node 24.21.0/npm 11.19.0 and
PostgreSQL 18.6:

- Stable isolated run `artifacts/tests/factory-demo/integrated-verification/run-gpqriV`
  **PASS**, `sourceStable:true`: new browser 2/2, existing genealogy 6/6, security
  6/6 and shared browser HTTP 8/8 (**22/22**, zero skips/cancellations). Build and
  isolated reset/migrations pass. Current measured MES 110 kg output traces in
  both directions, exact customer/role/revocation denials and unchanged durable
  business-source digests are exercised through the composed cookie host.
  This proof binds the stable combined working tree, including preserved Sales
  changes; a separate export of only the staged P5c commit was not tested.
- Registered unit suite **433/433**; supplemental preexisting Sales tests 6/6.
  After test-only hygiene repairs, affected unit checks pass 15/15. These sets
  overlap and are not added together. Independent pinned transport rerun **10/10**.
- Root preflight, formatting, lint, boundaries, emitted build/typecheck and
  working/staged `git diff --check` pass. Local documentation targets: 179 resolved.
  Logs are in `artifacts/tests/p5c-resumption`; no hosted CI is claimed.
- Independent engineering/API, security and test review: no required findings
  remain for this boundary. Database production code/schema and UI are unchanged;
  their full milestone reviews and actual Chromium proof remain ahead with UI
  delivery. No complete post-demo PostgreSQL regression was rerun or claimed.

Earlier attempts are retained: `run-UQVDwz` could not start PostgreSQL inside the
sandbox (Windows restricted-token error 87); native isolated execution succeeded
after escalation. `run-3BQ7un`/`run-pP21D2` exposed an incorrect fixture assumption
that order release/start already supplied trace source facts; current station
start records execution events, not legacy ENTRY facts. The final test proves
404 before measured confirmation and 200 after real Consumption/Output facts.
`run-N66x7K` then exposed the test's invalid direct grant-column update; it was
replaced with the real Identity `setGrant` revocation API. No product semantics
or assertions were weakened to obtain passing evidence.

Root discovery also found three preexisting Sales test hygiene issues: a private
parser import (replaced with its already-published module export), two redundant
non-null assertions, and formatting. Repairs preserve all assertions and remain
with the existing uncommitted Sales work, separate from the P5c incremental
commit. That existing work and the unrelated hook edit are preserved. At this
first-increment checkpoint the UI remained pending; the frontend delivery above
records its subsequent completion and verification.

The accepted backend results in later sections remain historical evidence.

Baseline: Owner-confirmed accepted/pushed SLICE-MAKE `e5997f506c753bc73426128a88558d9c633e7f88`. [APR-026](../00-governance/approved-baselines/APR-026-genealogy-trace-scope.md) records actual authorization; [plan/DoD](GENEALOGY_TRACE_PLAN.md) and [DATA-GEN-001](../04-database-architecture/GENEALOGY_PROJECTION.md) bind scope. The local delivery commit is reported after acceptance; no self-referential commit hash or new Owner business policy is invented.

## Implemented behavior and ownership

Reporting's `modules/genealogy` reconstructs a deterministic, bounded trace from published Inventory, Production and Shipping source ports. It imports no private foreign module or SQL adapter. The composition root wires these ports and supplies one PostgreSQL REPEATABLE READ READ ONLY transaction per query. Existing command transactions remain READ COMMITTED. This slice adds no migration, persistent graph/cache, dependency, background worker, stock writer or business command.

TraceForward and TraceBackward accept typed UUID roots: UNIT, LOT, RECEIPT, PACKAGE, SHIPMENT, FACT, OPERATION, ORDER, BATCH and SALES_ORDER. Edges derive from actual Lot origins, exact declared Output parent subsets, individual Residual parents, terminal Scrap facts, immutable package content and actual dispatch rows. Consumption annotates actual consumed kg; partial stock stays the original Unit. FINALIZED annotates the same WIP Unit without creating new stock or self ancestry. Association roots/reference metadata do not turn operation/order/batch siblings into material ancestors. Entry/Referral/operator declarations are association-only context events, not quantity movements.

Receipt evidence preserves Internal Code, descriptive Count, measured kg, Type and recorded standalone-Sheet Product Code. Production-derived Units do not receive fake Goods Receipt origins. The projection does not fabricate Supplier/certificate information, Coil ancestry or universal physical codes. Public references use canonical source UUIDs; existing domain queries remain the authority for commercial Order Code/display labels. Multi-parent Output edges carry the complete result kg with `RESULT_TOTAL`, never an invented measured contribution per parent; consumers must not sum it across parent edges. Deduplication retains all explicit split/merge links.

Package history and actual stock exit remain distinct. DRAFT/PACKED/ASSIGNED/UNPACKED membership is evidence, not dispatch. Only immutable dispatch rows yield shipment edges. Forward Unit impact excludes unrelated co-packaged Units/reservations/quantities; backward Shipment includes its actual contents. Shipment remains DISPATCHED, not DELIVERED. Trace neither fulfills nor closes Sales demand.

## Query interface, current authority and limits

GET `/genealogy/forward|backward/<kind>/<UUID>` uses lower-case kinds unit, lot, receipt, package, shipment, fact, operation, order, batch and sales_order. The direct composition API is `genealogyQuery(direction, root, actor)`. Every caller needs an individually authenticated, service-branded current ACT-WH, ACT-SALES or ACT-SEC with an exact selected customer grant. HTTP requires one x-customer-id UUID and Bearer session; there is no role claim, organizational fallback, request body, query options or browser Origin. ACT-CUST/OP/PLAN/SHIP/FIN and copied contexts have no trace authority. Organizational Warehouse intake alone does not broaden customer visibility; existing organizational receipt reads remain unchanged.

Customer-bearing sources are filtered by installation/authority/customer before their cardinality caps. Organizational receipt origins are exact unique installation/authority lookups through their owned table; they carry no customer column and cannot be disclosed directly. Original organizational receipt/Lot/Unit evidence is reachable only through the selected customer's Production or Shipping facts. A trace cannot expose another customer's shared-origin branch. Current authorization is checked before opening the snapshot and freshly after commit/release immediately before disclosure. Reading permission solely inside REPEATABLE READ would miss revocation; checking after release also avoids retaining a connection during the final identity checkout.

Fixed bounds are depth32, nodes256, edges1024, source rows256 per collection (257th sentinel detects overflow), source-port calls1024 and encoded response256KiB. Exhaustion raises `GUARD_INVARIANT`/HTTP422 without a partial result or false not-found. Unknown/foreign roots are absent/HTTP404; actor denial is403 or unauthenticated401, invalid body400, unsupported method405, technical failure503 with safe messages. Responses are no-store/nosniff. HTTP holds at most4 admitted reads and keeps the slot until underlying work settles even after its10-second timeout; database read deadline8seconds, statement4seconds, lock1second. No caller can raise limits.

## Acceptance proof

Pinned Windows runtime: Node24.21.0/npm11.19.0/TypeScript6.0.3/pg8.23.1/PostgreSQL18.6 UTF8. Actual PostgreSQL uses the acknowledged isolated test database, separate developer database and restricted runtime/DDL-owner roles. No Linux, external source/metadata export or dependency upgrade.

| Tests | Material proof |
| --- | --- |
| unit/genealogy.test.ts | Exact directions/parents, split/merge, WIP/final/partial/Residual/Scrap, typed collisions/cycles/diamonds, deterministic order, all bounds, package history/dispatch, same-package isolation and late reachable Unit joining visited package |
| unit/genealogy-http.test.ts | Exact bounded transport, authorization delegation, safe errors, four retained admissions/timeouts |
| integration/genealogy.test.ts | Real posted receipt/production/shipment reconstruction; standalone Sheets; original remainder/finalization; exact parent subsets; association/origin roots; no fabricated origins; source overflow after scoped lookup; exact source/stock/audit/outcome rows unchanged |
| integration/genealogy-security.test.ts | Genuine exact customer grants, foreign/copied/revoked/unsupported access, safe HTTP negatives, shared-origin customer filtering, concurrent posting coherent old/new snapshot, fresh revocation after snapshot release and original SQL still exercised |
| integration/transaction.test.ts | Read snapshot server-enforced REPEATABLE READ READ ONLY, prohibited DML, coherent snapshot despite concurrent commit, unchanged default write mode and technical abort/capability cleanup |
| Previous accepted slice regressions | Envelope replay/crash/audit, Identity, IPS, receipt, Sales, reservation, shipment and production behavior preserved |

Final pinned `npm run verify`: PASS on 2026-10-10 — 159 unit tests and 216 real PostgreSQL integration tests, zero failures/cancellations/skips. All six new genealogy security tests and six material-trace integration tests ran successfully, plus the read-only transaction test and every preceding slice regression. Preflight, formatting, ESLint, unchanged module boundary checker (121 files), emitted build/typecheck and migration guard pass. The standalone pinned `npm run build` also passes. Required checks: root preflight/format/lint/boundaries/typecheck/build/unit/integration, exact migration/lockfile preservation, JSON/local-reference consistency, local Graphify refresh/navigation and git diff --check. Executed repository checks: 13 JSON files parsed, 1822 local Markdown references resolved with zero missing targets, all14 migration files and4 dependency/manifests unchanged byte-for-byte, gate/local unlock match APR-026, working/staged diff checks pass. Graphify0.9.79 refreshed locally with network blocked; targeted query identified projection, composition, transaction and owner source interfaces. Generated graph and logs remain ignored/local. No test is waived or counted from documentation alone.

## Independent engineering/security review

Cross-review excludes each agent's authored behavior: owner-port reviewer reviews projection/HTTP/composition/tests; projection reviewer reviews owner SQL/HTTP/read transaction/composition and root PostgreSQL assertions; HTTP/snapshot reviewer reviews owner readers and projection, while its own tests/transport/read mode are reviewed by the other agents and root. Reviews use the project database/API/test/security skills and actual accepted source contracts. All reviewers conclude PASS with no outstanding blocking/required or known high/critical findings. These are independent static reviews; all runtime acceptance evidence comes from the root's pinned final run, not an agent's unpinned shell.

| Independent reviewer | Non-authored review surface / result |
| --- | --- |
| genealogy_owner_ports | Projection, transport/composition, unit/integration/security tests, documentation and native HTTP fixture: PASS |
| genealogy_projection | Owner SQL including final receipt-reader correction, HTTP/read transaction/composition, root and HTTP-agent PostgreSQL assertions: PASS |
| genealogy_http_snapshot | Owner ports, projection, customer/privacy/snapshot boundaries; identified both initial projection defects subsequently closed by regressions: PASS after corrections/cross-review |


Required findings corrected with regressions: shared-package Unit-forward evidence leak; independent package/shipment row caps; late reachable Unit entering an already visited package; exact zero-mutation fingerprints covering package/shipment state; overflow fixture using a valid operation lifecycle; receipt reader staying inside its SQL owner with composed customer reachability. Nonmaterial context events are preserved only for typed association roots. An existing Windows HTTP unit fixture was repaired to use native HTTP rather than Fetch's forbidden-port list; product HTTP behavior is unchanged.

Mandatory security review is local source review plus executed negative PostgreSQL/HTTP tests. No external/advisory metadata audit was performed or claimed; dependencies and lockfile are unchanged. Browser UI/XSS/CSRF, file uploads, outbound requests/SSRF and new credential storage are inapplicable to this backend-only read capability. Existing Identity/session/RBAC, SQL parameterization, customer isolation, minimized disclosure and resource/transaction bounds are assessed.

## Limits and next work

This is the ninth capability in the delivery sequence: a read projection, not the full ERP, browser genealogy visualization, Supplier/certificate capture or new Production rework/correction producer. A separate reconstruction/restore worker remains SLICE-RESTORE. No generalized graph database, queue, Event Sourcing, QC or analytics infrastructure. Above-limit traces explicitly reject; scale evidence can justify a later bounded pagination design. No Order Code/employee/catalogue policy is invented and no unrelated OQ is closed.

After acceptance/local commit stop for Owner review/push. The next approved backlog area is SLICE-PURCHASE purchasing coordination, using receipt/Identity foundations and only its actual answered supplier/purchasing policies. Naming it does not implement it or invent missing approval/discrepancy/financial rules.
