# Production Execution (MES): development round

## UAT-10 current station responsibility supplement

The [Owner-approved responsibility decision](../00-governance/registers/DECISIONS.md#uat-10--persistent-operational-station-responsibility)
supersedes older station-filter and customer-specific operator descriptions below.
Administrator grants define eligibility; persistent manager responsibility selects
one current station. Tasks stay station-owned. The manager sets/changes/ends
responsibility; operators cannot choose it. Organizational staff authorization,
current role/grants/responsibility, installation boundaries and task-specific
manager dispatch intersect before execution or replay. No automatic successor
dispatch or employee-specific task assignment exists.

Production owns migration 0037 `station_responsibility`; active uniqueness in both
directions and immutable historical rows supplement atomic audited owner commands.
Assignment uses a current-assignment comparison and rejects routine change during
in-progress execution. Logout does not end responsibility; security revocation
does block execution. Read projections distinguish authenticated session activity
from physical presence, and unfinished station tasks persist without an assignee.
The manager's Station Management and summary and operator's automatically selected
station use the established Persian RTL tablet shell without new dependencies.

The [UAT-10 report](../uat/UAT-10-GENERAL-OPERATOR.md) owns actual tests, API shapes,
review limits and deployment prerequisites. Migration 0037 is verified only in
an isolated representative upgrade and **not applied to development**. No
responsibility is backfilled. Under the Owner's disposable development-data policy,
no historical task recovery mechanism is needed; reset and deployment are separate
future work. UAT-09 resumption authorization is preserved. The Owner accepted this
implementation within its verified scope; independent review remains unavailable.

## Targeted Sales registration remediation — 2026-11-28

Authority: the Owner's manual-acceptance corrections for `demo.sales`, from
`c02e21d`. This bounded slice covers Sales, its necessary persistence/read ports
and the shared operational UI requirements below. Existing Planning/MES behavior,
historical Owner orders (including `SO-00000006`) and unrelated hook edits remain
preserved. No release ZIP, deployment, push, full regression or MES rehearsal.

Goal: Sales can initialize a real numbered draft before entering lines, save and
resume partial registration after refresh/logout/browser closure, inspect current
authorized material per line, and complete a three-stage linear workflow without
technical identifiers or assessment-management screens.

Plan: extend the Sales-owned draft compatibly; reuse the existing number sequence
and immutable final order/assessment transitions; implement the guided Sales UI
and authoritative business statuses; verify targeted Windows/PostgreSQL/Chromium
scenarios and read/write error recovery; independently review/fix, document and
commit locally. DoD includes real persistent stage/line/recommendation restoration,
same-order concurrent/idempotent recovery, actual SO search/newest pagination,
unambiguous empty/error Inventory states, truthful completion and Sales-to-Planning
handoff with zero inventory issue/reservation/allocation before their existing gates.

Registration progress is distinct from commercial and Production state. Pending
method delegation uses the existing Sales referral semantics, without implicit
MAKE approval; MAKE with no material recommendations is a separately authorized
choice. Mixed per-line fulfillment and dimensional STOCK are not assumed supported.
The existing explicit partial-shipment decision is retained in advanced delivery
conditions because Shipping consumes it; no default policy is invented.

Read-only diagnosis before changes: the `SO-00000006` customer scope contains
one COIL already `ISSUED_TO_PRODUCTION` and no AVAILABLE units in any category.
Thus empty availability there is legitimate, not evidence of a retrieval defect.
Its protected business-field fingerprint is retained in
`artifacts/tests/sales-remediation/owner-readonly-before.json` for final comparison.
No Owner business data is used as an editable test fixture.

Implementation: Sales initializes an `SO-` draft before line entry and persists
versioned partial lines, per-line recommendations and the current stage. The
three-stage workspace restores the same order, offers scoped automatic Inventory
discovery and records final MAKE approval or a separate technical referral. The
Sales list uses server-side newest-first ordering, business-number search and
authorized Production status projections. Read failures and uncertain writes use
separate feedback and recovery paths.

Targeted verification: 46 relevant unit tests passed before the last UI fixes;
the affected UI/recovery tests then passed 15/15. Isolated PostgreSQL tests passed
7/7 in `artifacts/tests/factory-demo/integrated-verification/run-4xuLbk`; the
initial failed run is retained. Focused Chromium passed with 14 screenshots and
zero JavaScript exceptions in `run-ZXa6Vr`, covering persisted stage resumption,
multiple lines, materials, empty/error states, lost-response recovery and Planning
handoff. No full regression or MES rehearsal was performed.

Limitations: mixed fulfillment methods across one order and direct dimensional
STOCK matching remain unsupported. Partial shipment remains an explicit choice
under delivery conditions. A technical referral requires a later Sales approval
before MAKE production is authorized. Historical orders without authoritative
piece results do not receive an inferred remaining quantity.

### Closure verification and Git reconciliation — 2026-12-03

Existing P5c commit `7b1293a` is preserved without amendment or duplication.
The remaining Sales registration changes form one coherent increment, including
its required Inventory/Production read ports, migrations 0028/0029, shared UI
support and updated demo verification. Independent backend/API/security/database
and frontend/test reviews found no required defects; UI skill integrity passed
all 75 files.

Retained combined gate `run-Eaen0z` passed 443 registered unit tests, 483 real
PostgreSQL tests and all five Chromium runners, including persistent Sales
registration and integrated production closure. Reconciliation matched all 367
recorded source hashes with no changed, missing or additional source files.
Fresh pinned Windows build and six supplemental unit tests passed; these three
supplemental unit files are not registered in the root unit runner and were
executed explicitly. Fresh isolated PostgreSQL `run-J8a2Jf` passed all seven
`sales-registration-targeted` tests, with stable sources and successful cleanup.
The preceding sandbox startup failure `run-xlSkAN` is retained; no tests ran in
that attempt. No fresh full regression or Chromium rerun is claimed.

Only the reviewed Sales increment is selected for local commit. The unrelated
human-owned `.cursor/hooks.json` change remains untouched and excluded. Standing
discipline remains **Implement -> Test -> Review -> Commit -> Continue**: complete
and verify a coherent increment, review its exact staged diff, commit locally
before starting the next module, and preserve incomplete or unrelated work.
Remote synchronization and formal Owner acceptance remain separate; this
reconciliation authorizes neither a push nor new module implementation.

## Targeted Planning correction — 2026-11-27

Authority: the Owner's targeted Planning workbench/incoming review directive in
this chat, from baseline `04b8b946adda591c12f57e7cc7fe15003834e78d`.
Users: Sales and the Production Planning manager. Scope is business references,
the incoming queue, initial review/material choice and initial rejection; existing
execution, parallel branches and unrelated `.cursor/hooks.json` remain preserved.

Plan/DoD: reuse Sales-owned evidence and current grants; add persistent historical
compatible references; unify incoming reads; shorten review through material choice
to route/instructions; prove atomicity, rejection authorization and current UI
with focused Windows/PostgreSQL/Chromium checks; independent review/fix, document
and local commit. The previous full rehearsal/regression is not repeated.

Sales now owns an immutable `SO-` business number backed by PostgreSQL identity,
including historical orders. UUIDs, bindings and genealogy retain their original
meaning. Sequence gaps are valid; numbers convey identity, not chronology or count.
Planning's four categories are سفارش‌های جدید، در حال برنامه‌ریزی، در حال تولید،
سوابق سفارش‌ها. Released/executing orders remain in production, with actual
station block indicators; history distinguishes completed execution from closure.
New demand includes untouched Sales lines and an exact piece remainder proven by
authoritative terminal results after all related production is completed. Active
orders and historical lines without reliable result quantities are not assumed
to be new. Input kg and yield are never used to invent remaining piece demand.

Pending Sales referrals and confirmed MAKE requests share the incoming queue.
Referral evidence remains separate and immutable; a technical response does not
grant Sales authorization. Initial review groups customer/order, specifications,
Sales recommendations/current availability and referral notes. Planning selects
or replaces eligible materials in that same stage, with exact planned kg per unit.
The primary action atomically creates the draft and unissued assignments, then
opens route/instruction authoring. Up to16 distinct units retain the existing
4096-byte command envelope bound; an oversized review asks for a shorter technical
note or subsequent material additions rather than silently dropping selections.
Material availability is rechecked on the command; failure rolls back the draft
and assignment. Inventory issue and operator readiness retain their existing gates.

`RejectPlanningOrder {reason}` is Sales-owned and restricted to current scoped
ACT-PLAN. A required single-line reason (maximum240 Unicode scalars) and timestamp
are immutable and visible to Sales. A shared Sales-order lock serializes rejection
against draft creation; rejection requires no existing Production order. It cannot
cancel a draft, released or executing order. Rejected demand cannot be confirmed,
drafted or released. Original Sales state/history and inventory are preserved.

Verification: **targeted checks passed; ready for Owner manual review**.

- 60/60 relevant unit tests passed (Planning reads/UI/recovery and Sales/UI/recovery);
 the final two UI files were additionally rechecked:30/30 passed.
- 8/8 distinct real PostgreSQL tests passed across
 `planning-incoming-targeted.test.ts` and `production-planning-incoming.test.ts`.
 Evidence includes historical migration across all five Sales states, concurrent
 numbering, immutable references/decisions, scoped authorization and durable replay,
 draft-versus-rejection serialization, multi-material rollback, no early issue/task
 activation, completed/closed exact piece remainder and station block/resolution.
- Focused actual Chromium passed with 11 screenshots and zero JavaScript exceptions:
 unified queue, four categories, recommendation acceptance/replacement, independent
 multiple materials, direct route handoff, required rejection reason/history and
 actual Sales UI visibility. Desktop1366 and mobile375 RTL/reflow checks passed.
- Pinned runtime preflight, TypeScript/build, changed-file ESLint/Prettier, module
 boundaries and final diff whitespace checks passed. No dependency was added.
- Independent engineering/API, database, security and frontend/test reviews have
 no remaining required findings. The generated-column trigger comparison,
 referral authority/date labels, history scope, remaining-piece classification,
 multi-material handling and inline feedback findings were fixed and rechecked.

Evidence lives in ignored `artifacts/tests/factory-demo/integrated-verification/`:
 Sales/migration4/4 in `run-baEtW8`; current Planning4/4 and Chromium in
 `run-WKVgiG/targeted-qualification.json`; `targeted-planning-unit.log` and
 `targeted-planning-ui-final.log` retain unit output. The original WKVgiG aggregate
 remains failed solely because two UI source files changed after its initial
 manifest. Backend/test sources were unchanged; post-build hashes and
 `compiled-ui-proof.json` reconcile the current UI sources exactly with the
 compiled assets served to the fresh browser. This is a qualified targeted pass,
 not a relabeled unchanged-source aggregate pass. Initial setup failures from an
 unregistered migration and intermediate browser harness/concurrent-edit failures
 are retained; final affected checks passed after correction.

The existing local development application was restarted using the established
development script, applying migration0027 additively and retaining its database.
Final staging found that the new migration had been tested/applied with CRLF,
while the repository requires LF. A byte comparison proved newline normalization
was the sole change; the working file now exactly matches staged canonical bytes.
A separately reviewed, guarded local-development reconciliation updated only this
new migration's checksum under the migration advisory lock. All26 prior migration
rows, all applied timestamps and business-table row fingerprints remained unchanged.
The ordinary migration checksum validator then passed with no pending migrations;
its protections were not weakened. The original bytes and before/after receipt are
retained in `artifacts/tests/planning-targeted/migration-normalization/`.
No full regression suite or full end-to-end rehearsal was repeated. Historical
orders without authoritative terminal piece counts do not acquire an inferred
remainder. Unconfirmed referral material selection is advisory and temporary;
Sales authorization and current material eligibility are required before recording
production. Owner manual acceptance and remote push remain outside engineering
verification. The next roadmap capability remains P5c, after Owner demo acceptance;
it has not been started by this correction.

## Integrated workflow completion — verified 2026-11-27

Engineering status: **verified for Owner manual review**. Independent engineering,
security and affected UI/QA review have no unresolved required findings.
This is not Owner software acceptance, factory UAT, deployment or clean-machine
installation qualification. The development application is running at
`http://127.0.0.1:56310`; final `/health/ready` returned `{"status":"ready"}`.

Authority: the Owner's end-to-end workflow completion directive in the current chat.
Baseline: `codex/demo-p5b-integrated-ui`, HEAD `698f8be45467a7d7fd662797fe54a84682fcfeef`.
The pre-existing uncommitted implementation and unrelated `.cursor/hooks.json` edit
are preserved. Earlier verification below is historical, not fresh qualification.

Business goal: Sales, Planning and station operators can carry a synthetic
dimensional order through authorized material issue, measured execution and
managerial closure, with independent parallel branches where supported.
Inventory remains whole-unit custody, ACT-IPS posted, exact kg balanced and
traceable. No implicit material merging, fractional custody, shipment, QC, portal
ordering, factory deployment, remote push or release archive is included.

Execution plan:
1. Assess existing contracts, authorization, workflow and current rendered UI;
   retain an isolated Windows/PostgreSQL regression baseline.
2. Complete bounded independent parallel routes under one production order,
   including demand shares, instruction material isolation and aggregate closure.
3. Improve guided operational stages, shared progress and structured information;
   preserve authoritative restoration and same-request write recovery.
4. Rehearse new sequential and parallel orders through actual Chromium UI;
   record screenshots, actions and independent persisted-state evidence.
5. Run full regression and affected checks, obtain independent reviews, fix
   required findings, update the Persian runbook and report actual readiness.

DoD: the requested sequential and parallel journeys pass with no stock/accounting
or authorization regression, meaningful browser UX evidence, complete test counts,
review findings resolved and truthful limitations. Owner manual acceptance stays
pending. No existing Owner order is a disposable test record.

### Operational UI standard (applies to future ERP work)

Group operational pages into customer/order, product specifications, material
availability/recommendations and the current required action. Use compact
key-value sections, readable tables and concise state summaries. Give the current
stage one dominant action; hide completed forms and future controls. Routine
editable saves act directly; consequential custody, posting and closure retain
short reviews explaining the business consequence. Generic acknowledgement
checkboxes are not permitted. Specific factory evidence/disposition decisions
are business inputs and must not be silently removed.

Use the shared `operator/workflow-progress.ts` state vocabulary: completed,
current, upcoming, blocked and failed. Restore workflow position from server
state; never treat a click count as production progress. Parallel paths render
separately, including interleaved persisted route rows. Distinguish operation
completion from produced piece quantity and managerial closure from shipment.

Keep Persian RTL and the existing local font/design tokens. Isolate Latin codes
and exact quantities. Customer names, business references, material codes and
the next action outrank technical UUIDs. Preserve keyboard focus, labeled
controls, touch targets and desktop/tablet reflow. Inventory failure means
availability is unverified, not zero stock. Successful retrieval clears stale
read errors; uncertain writes retain their original identity for recovery.

The Owner's 2026-11-28 permanent shared requirements supersede earlier operational
technical-disclosure/timestamp guidance. Apply these through existing shared
components when practical, and to future changes across the ERP; this Sales slice
does not redesign unrelated accepted Planning/MES interfaces:

- Operational content shows customer name/code and the persistent business order
  number. Internal UUIDs, technical customer/line/assessment identifiers, copy
  controls and technical disclosures stay out of operational interfaces; backend
  identifiers, evidence and auditability remain intact.
- Remove observation/refresh timestamps and retrieval noise from content. A
  technically necessary observation indicator belongs in an unobtrusive secondary
  location. Business dates use the Persian calendar and Tehran timezone through
  the shared `operator/business-time.ts`, with no Tehran suffix or UTC disclosure.
- Use compact titled containers and structured key-value fields. Remove repeated
  instructions, technical retrieval messages and unnecessary banners. Distinguish
  empty results, unmatched filters, unavailable stock and failed retrieval.
- Registration is linear: only current-stage controls, one primary next action
  and sequential Back; no customer reassignment after initialization or unrelated
  stage shortcuts. Necessary local line/recommendation actions remain available.
- Progress and semantic color/text statuses derive from persisted authoritative
  state. Distinguish registration, Planning, ready/active/blocked production,
  completed execution, final closure and rejection; color never replaces labels.
- Maintain native Persian RTL, exact quantities/isolated codes, consistent shared
  tokens, keyboard/error focus and compact desktop/mobile reflow without clipping,
  horizontal overflow, excessive whitespace or unnecessary scrolling.

The local skill package verified 75 files. A targeted progressive-disclosure
search returned unrelated heading guidance; the narrower retry returned no
verified match. These interaction decisions follow the Owner's explicit
requirements and the skill's built-in priority/reference guidance, not a claimed
catalog match. No design framework, font service or dependency was added.

### Independent parallel paths

`PlanProductionOrder` accepts optional `branches` (2–4 entries with UUID, name,
requestedPieces) and `route[].branchId`. All branches belong to the same
ProductionOrder and Sales line. Their positive exact piece shares must sum to the
approved dimensional demand. Each path is linear and advances independently;
the sequence in the filtered route establishes an acyclic predecessor relation.
Historical routes without branches retain their existing sequential semantics.
The metadata fits existing versioned JSON snapshots; no new migration is needed.

Each parallel instruction using issued material must explicitly name its units.
One physical unit cannot be assigned to independent paths. Whole-unit issue,
existing Inventory owner ports, order locking and atomic posting remain intact.
Branch leaves produce/finalize their own outputs. A terminal PROCESS preserves
its predecessor's measured pieces and cannot create an unmeasured quantity.
Final managerial completion/closure requires all operations and authoritative
results, every branch's actual piece share and resolved issued/WIP custody.
Legacy free-form operation commands cannot bypass branch instructions.

Supported parallelism is independent split demand. Cross-branch assembly,
convergence, arbitrary dependency graphs, fractional custody and parallel splitting
of historical kg-only demand remain unsupported; no business rule is invented
for those cases. Separate physical units must already exist through valid
receiving/transformation before independent custody can be used.

### Initial assessment and remediation trace

| Surface | Initial state and delivered change |
| --- | --- |
| Sales / Inventory | Existing uncommitted dimensional entry, current material codes/weights and line-linked MAKE recommendations were retained. Fresh browser scenarios verify that recommendation/approval do not post stock, allocation or issue. |
| Planning | Existing demand/workbench, material basis, allocations and whole-unit issue were reused. Independent branch editing, exact demand shares, structured customer/product information, authoritative stage restoration and direct routine instruction saves were added. |
| Routing / custody | The initial model gated every operation on all earlier route indices and finalized only the global last operation. Same-branch dependency/handoff and leaf finalization now support independent paths without changing Inventory posting ownership. |
| Operator | Existing station grants, manager-authored instructions, exact measured results and same-request recovery were retained. Primary controls moved next to the current status/material code; shared progress remains visible in result entry/review. |
| Monitoring | Misleading READY text for a planned successor was corrected to waiting for its predecessor/instruction. Independent branch groups handle interleaved persisted rows. Manager detail refresh is controlled at 15 seconds while visible and idle, and pauses during input/actions. It is polling, not push real-time. |
| Recovery / input | A failed detail refresh previously removed the usable snapshot and retry controls. Reads now commit a complete UI snapshot only after all required reads succeed; retry clears the obsolete error. Per-operation/revision instruction drafts survive saving another instruction and same-order Back navigation; explicit discard/scope/session clear removes them. |
| PROCESS / confirmations | Terminal PROCESS instructions can author the approved output without gaining consumption authority. The generic Shipping acknowledgement checkbox was removed; its specific consequence review and explicit final action remain. |

No existing Owner order was used as a disposable workflow record. Browser fixture
preparation creates synthetic customers/accounts/receipts in a fresh isolated
database; Sales, Planning, issue, station results and closure use the actual UI.
New parallel metadata needs no migration. Pre-existing additive migrations
0020–0026 remain part of the candidate and are included in full migration tests.

Independent review covered backend/API/persistence/security and the changed
frontend/QA surfaces. Required findings (terminal PROCESS authoring, branch-only
save enablement, interleaved branch grouping, refresh recovery, missing result
progress, false readiness text and instruction draft loss) were corrected and
given relevant component/browser checks. These are engineering reviews, not
Owner acceptance or factory machine-capability approval.

Full regression exposed stale Genealogy/Inventory-discovery fixture setup using
the now-forbidden free-form operator command. Current security scenarios now use
approved station instructions and retrieve server-generated output identities.
Historical split/merge/read-model scenarios use a narrowly scoped test-only
`historical-production-harness.ts`: real Production/Sales/Inventory owner
services, IPS posting, PostgreSQL constraints, exact mass/lineage validation,
current authenticated identities and durable command/audit kernel. It neither
adds an application flag nor exposes a legacy HTTP/compose bypass. Original
Genealogy authorization/isolation/257-foreign-fact and lineage assertions are
retained. Historical fixture preparation is not presented as a supported current
operator workflow or as the actual end-to-end UI rehearsal.

The final browser audit also distinguished a test-induced uncertain write from
an application failure: the original script observed the PostgreSQL commit and
switched accounts before the browser received its canonical acknowledgement.
Logout correctly preserved the encrypted original intent and blocked new writes
under another account. Diagnostic evidence retained the pending-slot presence,
enabled recovery and disabled new-command controls without exposing ciphertext
or credentials. Normal-success rehearsal now waits for the authoritative UI
state and the original intent's acknowledgement before switching roles; it never
deletes pending storage or silently resubmits. Deliberate lost-response/same-key
recovery remains a separate MES scenario.

### Final end-to-end evidence

The final source-stable Chromium run is
`artifacts/tests/factory-demo/integrated-verification/run-cjXuUm`.
Both complete business journeys used visible UI, authenticated individual roles,
fresh synthetic data and the same product source as the final local build.
Read-only PostgreSQL inspection independently verified the persisted results.
Executable product and visual-asset hashes match the final browser manifest.
The staged whitespace check additionally found one trailing space in the previously
untracked font license; it was removed with identical normalized license wording.
That non-executable cleanup, the exact manifest and coverage calculation are in
[final qualification](../../artifacts/tests/factory-demo/integrated-final/qualification.json).

| Result | A — sequential | B — independent parallel paths |
| --- | --- | --- |
| Customer | مشتری نمونه آذر — تمرین یکپارچه | Same synthetic customer, separate order |
| Sales order | `32b2587c-65bd-4b23-be0b-487738b5bca8` | `57aa44bb-dce2-423a-b55f-830f8438a617` |
| Production order | `e19a1954-dbc0-4b8c-ada0-a5b6dca03b01` | `92e5566a-1e1f-49ca-b908-a941139acbce` |
| Product | SHEET, 2 × 500 × 1200 mm, 10 pieces, requested ST37 | Same product; branch shares 5 + 5 pieces |
| Raw material codes | `A-sequential-SHEET-1-36013bc4`, 110 kg | `B-parallel-SHEET-1-b18e0f1f` and `B-parallel-SHEET-2-a9e82582`, 55 kg each |
| Material choice | Sales recommendation accepted by Planning | Sales continues without recommendation; Planning independently selects both units |
| Route | GUILLOTINE_1M → PUNCH | Two independent GUILLOTINE_1M → PUNCH routes |
| Instructions | Cut requested rectangles, then punch according to the synthetic instruction; record actual-result values | Same station purposes with each branch's material and five-piece instruction |
| Guillotine result | Input 110; output 94.2; reusable 12.8; scrap 3 kg | Per branch: input 55; output 47.1; reusable 6.4; scrap 1.5 kg |
| Punch result | Input 94.2; final output 94; scrap 0.2 kg | Per branch: input 47.1; final output 47; scrap 0.1 kg |
| Final physical balance | **110 = 94 + 12.8 + 3.2 kg**, 10 pieces | **110 = 94 + 12.8 + 3.2 kg**, 5 + 5 pieces |
| Final state / result | **CLOSED / PASS** | **CLOSED / PASS** |

Intermediate WIP is consumed and not double-counted as final production. Final
outputs and reusable residues are AVAILABLE with exact kg and zero reservations;
original raw units and consumed WIP have zero remaining stock. No unresolved
production custody remains. Sales approval/recommendation leaves Inventory and
Production commitments unchanged. The parallel rehearsal visibly starts branch B's
guillotine while branch A's punch is IN_PROGRESS, displays both actual accounts
and start times, then prevents final completion while branch B remains unfinished.
The dedicated PostgreSQL parallel test additionally proves concurrent starts,
blocked-branch independence, cross-station/source denial, replay and closure.

The fixture accounts are `sales.first`, `sales.plan`, `sales.mes-guillotine` and
`sales.mes-punch`. The actual development aliases were separately verified through
fresh Chromium login/read-only requests: `demo.sales`, `demo.planning`,
`demo.guillotine` (GUILLOTINE_1M only), `demo.punch` (PUNCH only) and `demo.angle`
(ANGLE_SHEAR only). That check issued **zero business writes**; see
`artifacts/tests/factory-demo/integrated-development-readonly/accounts.json`.
No passwords are recorded in source or this report.

The two-station sheet route replaces the tentative three-station example because
ANGLE_SHEAR is not used to process the synthetic sheets. The values are synthetic
test measurements, not factory weighing or machine-capacity certification.
Incoming material length/grade, physical condition, actual drawing and equipment
capacity still require the responsible factory manager's real verification.

There are **159 actual screenshots** in the final run's `browser-integrated/`
directory, covering the requested Sales, material availability/recommendation,
approval, Planning, sequential/parallel editor, allocation, issue, station queues,
instructions/results, successor availability, monitoring, review and closure.
Each milestone is captured at 1366×768, 1920×1080 and 1024×768, with RTL and
horizontal-overflow checks. Concurrent branch text/button rectangles are checked
for nonintersection. Main evidence is `browser-integrated/chromium.json` and
`B-parallel-17-concurrent-branches-1366.png`. These local artifacts are ignored by
Git; failed and interrupted exploratory receipts are retained separately.

### Actual interaction measurements

Counts below come from the final browser's recorded interactions. A form entry
is one field-setting interaction, not a keystroke. Navigation, business decisions,
route composition and consequential confirmation are counted separately. Account
switching, screenshots and the deliberate draft-retention probe are separate
measurement phases in the JSON and are excluded from these operational rows.

| Workflow stage | Navigation | Form entries | Business decisions | Route composition | Consequential confirmations |
| --- | ---: | ---: | ---: | ---: | ---: |
| A Sales order entry | 1 | 10 | 2 | 0 | 0 |
| A Sales recommendation and approval path | 1 | 2 | 4 | 0 | 0 |
| A Planning review / input basis | 1 | 2 | 1 | 0 | 0 |
| A route preparation | 0 | 2 | 1 | 2 | 0 |
| A recommendation acceptance / allocation | 3 | 1 | 2 | 0 | 0 |
| B independent selection of two materials | 2 | 0 | 2 | 0 | 0 |
| B allocation of those materials | 1 | 2 | 2 | 0 | 0 |
| A release and whole-unit issue | 0 | 0 | 2 | 0 | 2 |
| A final manager completion and closure | 0 | 0 | 2 | 0 | 2 |

A normal TRANSFORM uses four main actions: Start, Enter Result, Review and Confirm.
The measured A guillotine adds two optional remainder/scrap disclosures (six
actions plus five field entries); the punch adds one scrap disclosure (five
actions plus four field entries). Queue/task selection is counted separately.
Routine generic confirmation checkboxes are absent. No instrumented pre-change
baseline existed, so no numerical before/after reduction is claimed.

### Exact verification results and limits

All execution is local Windows with pinned Node 24.21.0 / npm 11.19.0 and isolated
PostgreSQL 18.6. The browser receipts identify actual Chromium 158.0.8127.37.

| Command / evidence | Tests | Passed | Failed | Skipped | Interpretation |
| --- | ---: | ---: | ---: | ---: | --- |
| Final `npm run test:unit`, `artifacts/tests/factory-demo/integrated-final/test-unit.log` | 418 | 418 | 0 | 0 | Current source |
| Full `npm run verify` PostgreSQL phase, `run-LiTdXg/verify.log` | 480 | 478 | 2 | 0 | One omitted Begin in delayed-issue test setup; nested case and parent each count as a failure |
| Complete corrected P4a file, `run-uDBRCz/integration-inventory-discovery.log` | 32 | 32 | 0 | 0 | Explicit Begin restored; every original assertion retained |
| Focused historical Genealogy, `run-Ew8Iio/integration-genealogy.log` | 6 | 6 | 0 | 0 | Real historical owner services / PostgreSQL |
| Focused Genealogy security, `run-fiCDeI/integration-genealogy-security.log` | 6 | 6 | 0 | 0 | Current approved instruction preparation |
| Focused parallel, `run-ljgk6Z/integration-production-parallel.log` | 1 | 1 | 0 | 0 | Real concurrency, custody, quantities, authorization and closure |

The regression qualification combines **448 unaffected passing PostgreSQL cases
from the full run plus all 32 cases of the corrected P4a file**. Thus all 480
distinct cases have passing applicable evidence. This does **not** claim a single
clean 480/480 invocation: the original full command's exit 1 and both failures
remain in its immutable receipt. No additional full rerun was made solely to
replace that historical exit code. No failed relevant behavior remains unresolved.
No tests were cancelled or skipped in the completed runs above.

Final preflight, formatting, ESLint, TypeScript/build, import/ownership boundaries
(280 files), skill integrity (75 files) and `git diff --check` pass. Final static
and unit logs are under `artifacts/tests/factory-demo/integrated-final/`.
The final browser command is
`node tools/test/integrated-demo-verification.mjs --browser-only --browser=integrated`
under the pinned Node runtime. MES regression passed in `run-YIZdr4`, Sales in
`run-O1Hp2K`, and Planning in `run-kVgRgx`; their failed exploratory attempts are
not counted as passes. The later successful native-waiting/canonical-ack checks
and final complete journeys retain all consequential guards.

The official registered unit/PostgreSQL suite was executed completely. Older
standalone P4a/P4c/P4d Chromium runners were not all rerun in this round; their
registered integration/component cases remain in the full suite. Hosted CI,
clean Windows installation, factory-scale performance and physical factory UAT
were not executed or newly qualified. No dependency was added/upgraded, no remote
push, ZIP, production deployment or Owner acceptance was performed.

```text
SEQUENTIAL_DEMO: PASS
PARALLEL_PRODUCTION: PASS (independent dimensional split-demand paths)
INDUSTRIAL_UX_REVIEW: PASS (affected Sales/Planning/Operator/monitoring workflows)
REGRESSION_VERIFICATION: PASS (full run plus complete corrected-subset verification)
OWNER_MANUAL_ACCEPTANCE: PENDING
CLEAN_WINDOWS_INSTALLATION: PENDING_EXTERNAL_VERIFICATION
```

Remaining functional limits are explicit: at most four independent branches and
16 route operations; no cross-branch convergence/assembly/dependency graph,
fractional custody, automatic original-material return or parallel split of
historical kg-only demand. A clean-machine install and real factory suitability
remain separate from this synthetic software demonstration.

The final local commit groups the coherent integrated candidate and excludes the
unrelated `.cursor/hooks.json` edit; its hash is reported in the delivery response.
The earlier Inventory/Receiving, Sales, Reservation/Dispatch and Planning
capabilities are preserved; this slice completes the integrated station execution
and independent parallel demo. The next roadmap slice is **P5c Genealogy/trace UI**
after Owner review/acceptance of the active demo gate and explicit continuation.
It has not been started. Stop for Owner review and push; no remote push is authorized.

## Prior MES redesign round — historical snapshot

The following record predates the integrated completion work above. Its test counts,
no-commit restriction and evidence describe that earlier round only.

Status: development candidate verified for Owner review; not Owner acceptance or factory rollout.
Authority: the Owner's Production Execution architectural redesign directive, supplied in this chat on 2026-11-26, and the existing iterative development restrictions. No staging, commit, push, ZIP generation or factory deployment in this round.

## Bounded workflow and invariants

Planning records a versioned instruction for each current-route operation. It specifies the work description, PROCESS (no inventory conversion) or TRANSFORM, issued material or the immediate predecessor's valid handoff, an actual-input ceiling for transformation, approved output kind/description/dimensions/pieces, and optional execution notes. Release requires an instruction for every current-route operation. Revising an unreleased route creates new operation identities and requires new instructions. Completed instructions remain immutable. Released instructions can change only as controlled blocked-work corrections, or as the first explicit instruction for an uncompleted historical operation without posted material facts.

Ordinary operators receive only their individual customer's assigned station work. ACT-OP cannot invoke legacy free-form material commands, choose an arbitrary product kind/location/source UUID, start the whole order, complete the whole order, or read the legacy whole-order bearer projection. The administrator can assign/revoke stations through the authenticated native `/identity/operator-stations` endpoint (`accountId`, `station`, `enabled`). This uses the existing ACT-SEC administrator authorization and GRANT_CHANGED audit. Customer grants and station grants are independent intersections; a station assignment grants no other customer access. No public browser administration screen was added.

BeginStationInstruction combines the operational start with the order start where necessary. It does not fabricate another historical arrival event. Repeated starts under a new key are rejected. ConfirmStationInstruction accepts a PROCESS acknowledgment, or measured TRANSFORM inputs/output and optional measured reusable offcut/scrap against the approved instruction. Server-generated output identities and existing Production/Inventory owner ports retain Ledger, exact mass balance, source genealogy, custody and transaction boundaries. A private transaction/actor/exact-request admission permits only instruction-scoped leftover reporting; it does not grant the operator general managerial disposition authority. Replay still rechecks current station and customer access.

A committed station result establishes the next station's eligibility; it does not start or complete that station. PROCESS passes the same physical identities onward. TRANSFORM passes its actual WIP identity onward. Operator-entered planned weights are never automatically posted as actuals. In the synthetic 500 kg/110 kg example, 110 kg measured consumption leaves 390 kg on the original issued coil; 7 kg offcut and 3 kg scrap are separate measured results. The next station consumes the actual 100 kg WIP and produces 96 kg final output plus 4 kg scrap. No fictitious 390 kg return or derived remainder is created.

BlockStationInstruction records a required category/reason without posting stock. After a start it can also preserve bounded observations of work already performed. Planning sees the original report and can record a reasoned resolution. The latest blocked observations remain accessible after resolution. Resolution does not erase history, post quantities, complete the operation or activate a successor. Physically incomplete or uncertain work requires managerial reconciliation before a valid measured result.

Whole-order completion and closure remain explicit ACT-PLAN actions. Current-route operations must be completed; instructed operations require their authoritative RESULT. Genuine pre-MES completed operations retain their canonical archived completion. Active original-material or WIP custody prevents completion/closure. Remaining original material is never silently consumed or returned. Closure does not claim that one production order satisfies an entire Sales line: the accepted model supports production splits, and commercial fulfillment remains separate.

## UI behavior

The native Persian RTL workbench replaces appended generic forms with a task list and a focused instruction. Server filters Ready, Active, Waiting, Blocked and Done before keyset pagination. Text search is labelled as searching the current page. Customer names, demand descriptions, internal material codes, locally formatted original timestamps, instruction specifications and measured results are visible; full UUIDs are secondary technical disclosures. OP-prefixed short references are display references derived from the existing production UUID, not new canonical order numbers.

A PROCESS operation needs Start and Confirm, without repetitive generic review. A TRANSFORM operation has Start, Enter Result, Review measured values and Confirm. Reusable offcut and scrap fields are disclosed only when selected. Exact input/output balance is checked locally and authoritatively on the server. A rejected reviewed result can return to editing without losing values. Drafts are fenced to one operation and cleared only on explicit discard or acceptance. Unsubmitted drafts trigger the browser's refresh/navigation warning. Uncertain writes retain encrypted exact identity and require explicit recovery; reload never automatically replays a command. Recovery refreshes the recovered target, not whichever task was last selected.

Manager monitoring shows all authorized route operations, original performing accounts/times, blocking evidence and measured results. Unresolved custody hides final order actions and explains the prerequisite. Read-request failure is distinct from an uncertain write. No success is displayed before a canonical server acknowledgment.

UI guidance actually applied: vendored UI/UX Pro Max (local integrity verifier) and the pinned Vercel Web Interface Guidelines. Existing offline Persian font/tokens and native HTML/CSS/TypeScript are retained. No framework or new network dependency was introduced.

### Defect findings and visual evidence

Execution previously shared generic command/error paths with supplementary reads, allowing a read or local-input failure to appear as an uncertain command outcome. The station assignment lookup also attempted a locking identity check inside a read-only transaction, causing a real read failure. The lookup now uses read-only authorization; local validation, failed reads and genuinely uncertain writes have separate handling. Canonical acknowledgments resolve pending intent before supplementary reads. Execution uses a bounded 33-second command timeout and explicit same-identity recovery. This does not claim that every historical network interruption had the same cause.

The old arrival/start controls did not consistently reflect canonical lifecycle transitions. Begin now atomically performs only the required start transitions, rejects another start under a different identity, and the workbench replaces obsolete controls after refresh/recovery. Existing historical starts are retained. Planning owns instructions and whole-order completion/closure; station operators own only approved station execution and measured results.

Before evidence: artifacts/tests/factory-demo/before/rtl-desktop.png and rtl-mobile.png. Final evidence in mes-final-browser/browser: 01-punch-instruction-1366.png (instruction), 02-manager-blocked-1366.png (blocking/resolution), 03-exact-result-390.png (measured result and optional leftovers), 04-recover-confirmation-1366.png (recovery), 05-manager-route-monitor-1366.png (route/actual results), 07-manager-closed-1366.png (successful closure). The final measured primary-action counts are PROCESS 2 and TRANSFORM 4. No instrumented baseline action count was retained, so a numerical before/after reduction is not claimed.

## Additive persistence

- 0025_production_work_instructions.sql: append-only instruction revisions and blocked/resolved/result evidence; one RESULT per operation; current-operation foreign keys.
- 0026_operator_station_grants.sql: persistent per-account/per-authority station assignments.
- Runtime grants and isolated test cleanup include these tables. The development launcher applies additive migrations and provisions three new synthetic accounts without resetting existing operational data or existing passwords.

## Local run and Owner rehearsal

```powershell
Set-Location 'D:\projects\NavardKaran\Design-ERP'
.\tools\demo\development.ps1 Stop
.\tools\demo\development.ps1 Start
```

Open http://127.0.0.1:56310. Do not use Reset or Install for an existing development installation. Start recompiles current source; Stop/Start preserves the database. Use the passwords in the installation's private Demo-Accounts.txt, never copy them into source or reports. On this host it is `C:\Users\Cyber Power\AppData\Local\NavardKaranDemo\0d6dbc5040a3a97889971add\Demo-Accounts.txt`.

- demo.planning: Planning and the execution monitor.
- demo.punch: PUNCH only.
- demo.guillotine: GUILLOTINE_1M only.
- demo.angle: ANGLE_SHEAR only.
- Existing demo.operator/disposition accounts are not automatically granted every station.

For a new synthetic rehearsal, create/confirm a demand, draft its production order, save PUNCH → GUILLOTINE_1M → ANGLE_SHEAR, and explicitly author each station's work/material/output instruction. Record allocation separately from whole-unit issue. Begin and confirm the PUNCH instruction using its account; inspect the next account's queue and actual input. Enter only actually measured consumption/output/offcut/scrap. Check manager monitoring and Inventory. Use Block and manager resolution for an actual exception. Closing an order with outstanding issued stock is intentionally unavailable; this round adds no generic return-to-warehouse capability.

The Owner's historical order 62e01aed-5347-4933-a376-a704e66e8194 remains a separate read-only audit target. Initial audit: order/PUNCH IN_PROGRESS, later stations PLANNED, allocation 110 kg ISSUED, original coil 500 kg, exactly one ENTRY and no material facts. Preserve its original start and arrival. The manager must supply the actual intended missing instructions; the agent must not invent them or run this order. Once an explicit instruction exists, an already-started historical PUNCH uses Confirm, without another Begin/arrival.

## Verification record

Current candidate: 414 full unit tests passed; 78 affected real PostgreSQL integration tests passed with no skips, covering production, execution, planning, identity, security, concurrency and recovery. Four additional migration tests passed on isolated PostgreSQL. The recovery subset also passed an independent four-test run with real process-crash and transaction-recovery cases. Independent engineering/security and QA/UX review identified concrete defects; fixes and focused regression cases are included. This is affected-suite evidence, not a claim to have rerun every ERP integration test. Earlier portable-release counts are historical evidence and do not qualify this candidate.

Final lint, formatting, TypeScript/build, module/import boundaries (277 files), skill integrity (75 files) and git diff --check passed. The development Stop/Start rebuilt the final source, returned health ready and preserved existing credentials. The post-restart read-only historical audit matched its original operational fingerprint. Branch remains codex/demo-p5b-integrated-ui, baseline HEAD 698f8be45467a7d7fd662797fe54a84682fcfeef; no files staged, no new commit or push, and the unrelated .cursor/hooks.json edit is preserved.

Actual Chromium passed in a fresh browser profile: three station-specific accounts, pre-start blocking and manager resolution, PROCESS and measured TRANSFORM workflows, exact WIP/offcut/scrap, reply-loss and reload recovery with the same request identity, Planning instruction authoring, held-custody closure prevention, and a second fully measured route with explicit manager completion and closure. Desktop 1920/1366, mobile 390 and zoom/reflow screenshots were captured. PROCESS uses two primary actions; normal TRANSFORM uses four. The Owner's historical order and original 500 kg coil remained unchanged through the audited restart.

Evidence is local and ignored under artifacts/tests/factory-demo: mes-verified/focused-integration.log (78 tests), mes-migration-review, mes-recovery-review, mes-final-browser/browser/chromium.json and screenshots, mes-unit-final.log, and mes-owner-before/after.json. Initial browser harness account-transition failures were corrected before the successful final fresh-profile run; diagnostic failed-attempt logs remain retained. Owner data fingerprints compare only operational records; no receiving/execution commands are issued during the historical audit.

Limits: mixed issued-plus-predecessor material within a single instruction, partial commercial fulfillment policy, independent clean-machine installation, factory-scale performance and factory UAT are not newly qualified by this round. No ZIP was generated. CLEAN_WINDOWS_INSTALLATION: PENDING EXTERNAL VERIFICATION.
