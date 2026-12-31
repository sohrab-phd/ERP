---
id: GOV-DECISIONS-001
title: Decision Register
phase: 00-governance
status: in_review
version: 0.9.0
owners: [chief-solution-architect]
depends_on: [GOV-GATES-001, OQ-018]
last_reviewed: 2026-10-04
approval: null
supersedes: null
---

# Decision Register

## UAT-17 — Mixed line supply clarification

The Owner clarified that each Sales line uses one supply method, either stock
or production. Mixed orders therefore require explicit per-line supply evidence;
the system must not infer or distribute it from weights. Existing confirmed
assessments are not silently rewritten. Implementation and verification status
are maintained in [UAT-17](../../uat/UAT-17-FINAL-WEIGHING.md).

## UAT-17 — Production fulfillment declaration

The Owner authorizes a Production Manager to declare selected production-backed
Sales lines fulfilled after all related routes, branches, tasks and required
material postings are complete. The declaration is attributable, immutable and
bound to the actual demand and production evidence. Subsequent production for a
declared line is denied until a separately authorized reopening procedure exists.
Completion is not inferred from weight or one completed Production Order. The
Owner also authorizes independently measured line weights, without deriving them
from an aggregate. Mixed-order weighing requires every line's applicable readiness;
its availability depends on an authoritative per-line supply source. Shipping,
invoice, reopening and post-weighing correction decisions remain separate.
Implementation and verification status are in [UAT-17](../../uat/UAT-17-FINAL-WEIGHING.md).

## UAT-17 — Bounded final weighing authorization

The Owner authorizes complete-order manual final weighing, a forward schema and
the narrow Warehouse Manager disclosure and command exception. Actual net whole
kg is a separate commercial fact; it does not change stock, classify scrap,
authorize shipment or create an invoice. Production and stock eligibility must
be demonstrated by existing physical readiness facts, not reservation alone.
Only independently measured line weights may be recorded. An aggregate scale
reading is never distributed across lines. An exact-scope Sales read is authorized;
Shipping permissions, partial shipments, corrections and reweighing remain outside
this decision. See [UAT-17](../../uat/UAT-17-FINAL-WEIGHING.md) for actual status
and evidence; this authorization is not acceptance.

## UAT-13 — Scoped angle-cutting assessment

The Owner accepts the [UAT-13 assessment](../../uat/UAT-13-ANGLE-CUTTING.md)
within its documented shared-workflow evidence and authorizes UAT-14. Unrestricted
UAT-13 remains blocked; unresolved factory requirements and review limitations
remain open. Carry unverified order-code traceability for cut pieces and associated
scrap to UAT-15 and UAT-22 as applicable. Preserve the station-agnostic architecture
and all earlier UAT limitations.

## UAT-11B — Station identity independent of task behavior

The Owner accepts UAT-11B within the documented verified scope, not as an
unrestricted PASS. Manager browser route creation and complete optional demo
provisioning with migration 0039 subsequently passed the focused deployment
checks recorded in UAT-11B. The Owner directs
station-agnostic production: an administrator can configure
any valid station name without choosing an operation type. The Production
Manager selects configured stations, writes task instructions and explicitly
dispatches successors. PROCESS and TRANSFORM semantics belong to the approved
task instruction, not the station. Historical classifications and references
remain historical facts. The previous statements below permitting fixed
operation types describe earlier decisions and are superseded for current station
configuration. Machine specifications and capacity management remain excluded.
See [UAT-11B](../../uat/UAT-11B-STATION-AGNOSTIC.md) for implementation and limits.

## UAT-12 — Scoped acceptance and machine-capacity boundary

The Owner accepts the verified UAT-12 guillotine workflow within its documented
scope and authorizes proceeding to UAT-13. Unrestricted UAT-12 acceptance remains
blocked by its remaining factory requirements, verification gaps and outstanding
independent review; see [UAT-12](../../uat/UAT-12-GUILLOTINE.md).

Physical station names and counts are configurable within supported operation
types. The Production Manager determines the appropriate stations and their
sequence for each production order and is responsible for assessing machine
suitability and technical capacity. Machine specifications, capacity configuration,
automated capacity validation and equipment management are outside project scope.
The absence of machine-capacity configuration is neither a product defect nor an
acceptance blocker. Do not initiate the proposed UAT-12A. Existing station grants,
manager-controlled responsibility and explicit dispatch remain in effect.

## UAT-11 — Factory configuration and disposable fixtures

The Owner confirms that current demo accounts, station definitions, master data
and transactions are disposable test fixtures. The final factory installation
must support real user accounts, organizational responsibilities, physical station
definitions and permissions through supported configuration and administration.
Business logic must not depend on demo usernames, fixture identifiers, fixed
station names or demo data. Supported operation types may be fixed when justified
by approved requirements; physical station instances are separately configurable.
The Owner subsequently approved UAT-11A implementation, including a forward
migration, with no development reset, deployment, commit or push. Actual delivery,
evidence and remaining acceptance limits are in the [execution record](../../uat/UAT-11A-EXECUTION-PLAN.md).
The Owner now accepts the architectural checkpoint and its shared instruction-mode
workspace within the verified scope, not unrestricted UAT-11A or UAT-11. Evaluate
operation-specific UI requirements in their respective UAT suites. Verify fresh
initialization without mandatory demo fixtures as a deployment requirement.

## UAT-10 — Disposable development database policy

The Owner revised the development-data policy for the 0037 preflight: all current
development database records, including accounts, grants, master and operational
data and history, are disposable test data and need not be migrated to the factory.
Keep data unchanged when it does not obstruct the approved architecture. Where
cleanup is necessary, use dependency-safe cleanup or a controlled rebuild only if
genuinely necessary, after creating a readable backup. Preserve source, migration
chain, constraints, security controls, documentation and verification evidence;
maintain or recreate necessary demo accounts and development configuration. This
decision does not authorize applying migration 0037 during the preflight.

## UAT-10 — Persistent operational station responsibility

Authority: actual Owner instruction to implement station responsibility during
UAT-10. ACT-SEC defines permitted stations; ACT-PLAN chooses and ends current
operational responsibility from eligible ACT-OP accounts. At most one current
operator per station and one station per operator, persisting across logout and
disconnection. Tasks belong to stations, not employees. Employee-specific task
assignment is not required. Routine changes involving in-progress tasks are
rejected; security revocation and deactivation remain immediate. No shifts,
automatic takeover, presence lease or specialized handover is approved.
Explicit operator completion and task-specific manager dispatch still apply to
independent parallel branches. [UAT-10](../../uat/UAT-10-GENERAL-OPERATOR.md)
records implementation and isolated migration evidence. The Owner accepted the
implementation within its verified scope; independent review remains unavailable.
Migration 0037 was subsequently applied to development as recorded in UAT-10.
Disposable historical tasks do not require a recovery mechanism.

## MAN-01.04 — Initial credentials and username policy

Authority: reviewer-approved assignment and explicit Owner clarification,
2026-12-11. New accounts use server-created immutable person UUIDs and an
administrator-defined initial credential, enabled with mandatory personal change
and no default grants. This supersedes the independent-custodian requirement only
for newly created accounts. Existing pending enrollments and password recovery
are unchanged. The Owner chose to proceed knowing an administrator can use the
initial secret to complete first login; the system cannot independently verify
the handoff. Usernames permit approved Persian/English names, digits and ordinary
punctuation with normalized, case-insensitive uniqueness. Actual delivery and
verification are tracked in [MAN-01.04](../../uat/manual/MAN-01.04-ACCOUNT-CREATION-REFINEMENTS.md).

## MAN-01-FR-001 — Application Administrator scope and operational prerequisites

- Authority: actual Owner assignment and follow-up answers in this chat,
  2026-12-10, during MAN-UAT-01. Implementation/review is authorized; manual
  reviewer acceptance remains separate. No commit/push or UAT-06.
- Decision: expand ACT-SEC to explicit application administration and organization
  supervision queries, with account-level prohibition of all business commands.
  No wildcard administrative permission, impersonation or role switching bypass.
- Identity decision: administrator initiates activation/recovery; independent
  designated and securely provisioned custodian verifies the person and exclusively
  delivers cryptographic, single-use, expiring codes. Employee chooses password;
  recovery revokes sessions. Until this prerequisite exists, creation is pending,
  credential reset/activation is blocked, and request audit has no secrets.
- Maintenance decision: backup/history/manual initiation/bounded scheduling/failure
  notifications and controlled recovery remain approved requirements, unavailable
  until an operational backup provider/procedure is approved. No test-tool or
  privileged web execution path. Carry verification into UAT-23 and require
  operational readiness before deployment.
- General settings contain only the installation's bounded default supervision
  page size (10/20/30/50), with atomic audit; no business/security policy setting.
  No invented financial calculations, QC module or
  source-file invoice download. [Implementation and actual verification](../../uat/manual/MAN-01-FR-001-ADMINISTRATOR-PORTAL.md).

Decisions must state their authority. Explicit user/business approvals and
accepted ADRs retain their recorded provenance. Under ADR-0012, delegated
technical decisions may be recorded with evidence and independent review;
they must not claim human acceptance where it has not occurred. Recommendations
without a recorded decision remain proposals.

APR-002 approved this register's Phase 00 seed version. APR-003 approves the
prior `0.3.0` version as accurate Phase 01 assimilation evidence. This `0.9.0`
revision is in review; ADR-0009 option 2 was explicitly accepted by the
Project Owner on `2026-10-02`. The protected human edits and final hook
protection were applied. Later live probes demonstrate interception for tested
operations, not complete enforcement or trust provenance. Each
ADR retains its own decision status; APR-003 did not accept ADR-0006 through
ADR-0008. OQ-018 team answers recorded `2026-09-15` accept ADR-0006 and
ADR-0007. ADR-0008 remains proposed. ADR-0011/0013 now record delegated binding
technical decisions, distinct from human acceptance of an implementation baseline.

## ADR-0001 — Backend technology family

- Status: accepted
- Decision: Backend implementation will use Node.js + TypeScript rather than
  .NET, ASP.NET Core, or C#.
- Authority: Explicit project instruction
- Consequence: Framework, DI, authentication, real-time, worker, persistence,
  decimal, testing, deployment, and observability choices require Node-compatible
  evaluation.
- Does not decide: NestJS, ORM, package versions, or detailed architecture

## ADR-0002 — Authoritative documentation language

- Status: accepted
- Decision: Architecture documents use English with canonical Persian business
  terms maintained in the Business Glossary.
- Authority: User approval on 2026-09-02

## ADR-0003 — Phase approval cadence

- Status: accepted
- Decision: Every phase stops for explicit user approval.
- Authority: User approval on 2026-09-02
- Current applicability: historical phase approvals remain intact. ADR-0012
  supersedes routine approval stops for delegated pre-implementation work;
  final implementation authorization remains human-only.

## ADR-0004 — Architecture checkpoint mechanism

- Status: accepted
- Decision: Use local Git checkpoints after each approved phase.
- Authority: User approval on 2026-09-02
- Constraint: No checkpoint is created before its phase is approved.
- Current applicability: historical human baseline checkpoints retain their
  original provenance. ADR-0012 permits ordinary delegated GCP evidence;
  a GCP does not approve an implementation baseline or impersonate APR/CHK.

## ADR-0005 — Premature implementation safeguard

- Status: accepted
- Decision: Add an always-on project rule, then prepare, test, and enable a
  documentation-only write-gating hook during Governance Foundation setup.
- Authority: User approval on 2026-09-02
- Limitation: Cursor controls are not an operating-system security boundary.
- Current applicability: ADR-0012 and the Owner's legacy-hook retirement replace
  routine micro-gating with trusted-agent compliance. No replacement hook or OS
  tamper-proofing is required; the canonical implementation lock remains binding.

## ADR-0006 — Architecture style

- Status: accepted
- Decision: Modular Monolith for the initial operational platform: one
  deployable application with bounded modules and the one-writer Inventory
  Ledger model. Kubernetes, Kafka, RabbitMQ, Redis, and service-per-domain
  deployment are not required for MVP unless a later evidence-based
  approval says otherwise.
- Authority: OQ-018 team answer recorded `2026-09-15`
- Consequence: Module ownership stays explicit; uncontrolled cross-module
  table access is rejected.
- Not decided: NestJS or any other framework, deployment units, or future
  split criteria

## ADR-0007 — PostgreSQL data platform

- Status: accepted
- Decision: PostgreSQL is the authoritative transactional data platform and
  system of record, including the Inventory Ledger.
- Authority: OQ-018 team answer recorded `2026-09-15` (OQ-017 uses explicit
  PostgreSQL transactions and locks as the posting style)
- Consequence: Exact decimal, constraints, locks, and rebuilds run against
  PostgreSQL. ORM must not become a second stock writer.
- Not decided: physical schema, ORM product, PostgreSQL version, hosting,
  HA, backup vendor, or stored-function posting (functions need a later
  ADR plus spike)

## ADR-0008 — MVP deployment topology

- Status: proposed
- Candidate: a controlled single-host topology using Ubuntu, Docker Compose,
  Nginx, API, durable Worker, web UI, and the selected data platform
- Rationale to evaluate: modest-scale and small-team assumptions with bounded
  operational complexity
- Alternatives required: evidence-based topology comparison against capacity,
  security, recovery, support, and availability requirements
- Open dependencies: ASM-002, ASM-007, ASM-011, OQ-014 residual counts,
  OQ-016 retention product, OQ-018 (explicitly did not freeze Docker)
- Not decided: container images, network layout, host count, cloud/on-premises
  location, HA, CI/CD, secrets, backup implementation, or deployment tooling

## Decisions deferred to dependent capabilities

- A backend framework for real business HTTP routes if needed; ADR-0013 chooses
  node:http health-only for foundation and freezes its supported Node version
- ORM evaluation only if later evidence warrants replacing ADR-0013 direct pg SQL
- Decimal TypeScript representation (PostgreSQL `NUMERIC` intended)
- Authentication/session/MFA packages
- Frontend architecture and framework (React/Socket.IO remain candidates)
- Durable worker scheduler
- Advanced browser/load tooling and production observability; ADR-0013 already
  fixes the foundation runner, real-PostgreSQL tests and structured logging
- MVP portal document list and later order-write phase (OQ-010 answered
  visibility-only; order write still deferred)
- ADR-0008 Docker/Nginx topology

## ADR-0009 — Codex project-control bootstrap (historical)

Historical accepted temporary-bootstrap decision. ADR-0012 supersedes its
incremental policy and native-enforcement prerequisite. Existing protected
controls are historical. The Owner retired the Codex PreToolUse registration;
after restart on 2026-10-04 repository search and canonical reads succeeded.
No new hook, installer or OS-enforcement prerequisite is introduced.

- Status: accepted as a temporary governance bootstrap; initial human
  protected edits and final hook protection are applied and verified. Trust and
  live verification remain pending.
- Context: Codex is the active agent, but the locked gate and Cursor validator
  previously excluded root `AGENTS.md` and `.codex` project-hook paths;
  the hook files are now protected; root `AGENTS.md` remains allowed. The Cursor
  hook does not intercept Codex tool calls.
- Options: (1) human-authored protected Codex files from the outset;
  (2) a temporary, exact-path governance bootstrap followed by human protection
  and hook trust; (3) policy self-check only.
- Decision: option 2, limited to the four exact paths in
  [CODEX_CONTROL_BOOTSTRAP.md](../../10-ai-cursor-development/CODEX_CONTROL_BOOTSTRAP.md).
- Criteria: one canonical gate, no ERP implementation permission, no agent
  write to marker/unlock/gate, testable Codex hook behavior, and final human
  protection/trust of hook definitions.
- Consequences and risks: the temporary Codex files were agent-editable
  during bootstrap while implementation remained locked; Codex
  hook interception is unverified until the final definition is trusted and
  tested. Hook coverage is not an OS security boundary.
- Reopen/change condition: any broader path, implementation authorization,
  duplicate authorization state, or unreviewed hook behavior needs a new review.
- Rollback: if bootstrap validation fails, the Project Owner removes the
  temporary paths from the protected gate/validator; the false implementation
  lock and absent unlock remain unchanged.
- Affected artifacts: canonical gate, protected Cursor validator/tests,
  root `AGENTS.md`, `.codex/hooks.json`, Codex hook script/tests, and agent
  authority/readiness documentation.
- Authority: Explicit Project Owner approval on `2026-10-02` of option 2. The
  protected edits are direct human actions; Codex creation of the four named
  bootstrap files followed verification of those edits; final human
  protection is applied and verified; trust remains pending. ERP implementation
  not authorized; the canonical gate remains `implementationAuthorized: false` and
  `approvedBaseline: null`, and the implementation unlock remains absent.
  Approval of this ADR alone does not change the protected gate or permit
  creation of paths outside its current locked write allowlist.

## ADR-0010 — Native-autonomy operating experiment (superseded)

- Status: superseded by ADR-0012 on 2026-10-04.
- Historical authority: explicit Owner native-autonomy instructions 2026-10-03.
- Disposition: retain failed-preflight and independent-review evidence; the
  experiment is abandoned because adversarial OS-containment exceeded the ERP
  workflow's needs. All installer requests are withdrawn. Do not repair/install
  its ACL, ProgramData, task/pipe/kernel or reparse mechanisms.
- Historical effect: no ERP implementation authorization or installed-state
  success is asserted here.

## ADR-0012 — Trusted-agent ERP pre-implementation governance

- Status: accepted operating decision.
- Authority: explicit Project Owner instruction dated 2026-10-04 terminating
  native/OS transition work and returning to conventional trusted-agent engineering.
- Decision: Codex obeys repository governance and Owner instructions; the lock
  is a governance obligation. Malicious-agent OS tamper resistance is outside
  project objectives and is not an implementation-start prerequisite.
- Delegated work: relevant source review, idempotency/transaction/audit contract,
  SLICE-ENVELOPE technical/physical freeze, developer/CI/test plan, capability
  backlog and independent useful engineering reviews.
- Human-only: implementation authorization, final unlock and human baseline
  approval. No gate/unlock/approval evidence is synthesized by the agent. Tool
  or repository trust is never implementation authorization.
- Preserve: ADR-0001/0006/0007, module-owned writes and single-writer inventory,
  atomic posting bundles and all factory/OQ answers and statuses.
- Retire: native installer/anchor/ACL/task/pipe/kernel work and its readiness
  blockers. No OS ACL changes or administrator action.
- Evidence: [trusted-agent model](../../10-ai-cursor-development/TRUSTED_AGENT_OPERATING_MODEL.md).
- State: implementationAuthorized=false; approvedBaseline=null; unlock absent.

## ADR-0011 — Generic durable command outcomes and replay

- Status: accepted delegated technical decision; not human baseline approval.
- Decision record: [ADR-0011](../adrs/ADR-0011-command-idempotency.md).
- Binding specification: [command idempotency](../../12-implementation-planning/COMMAND_IDEMPOTENCY_SPEC.md); earlier IDEMPOTENCY_DESIGN_DRAFT is superseded historical candidate evidence.
- Scope: bound command/target/payload/principal/scope, accepted/rejected replay,
  key conflicts, distinct-key business duplicates, audit, transaction atomicity,
  crash/uncertain retry and recovery. No factory answers or guard semantics are
  silently replaced. Full scoped UUID key, principal bound separately, accepted
  and rejected durable replay, fresh post-lock READ COMMITTED lookup, terminal-only
  outcome plus atomic original audit, known-rejection savepoint, technical errors
  and unknown COMMIT distinguished, no expiry/reuse, lossy-restore admission fence.
- Evidence: canonical DB/API/state/identity/audit sources reviewed and reconciled;
  useful independent design reviews in the current readiness package. Product
  acceptance tests execute only after human implementation authorization.
- Authority: ADR-0012 delegated engineering decisions. No human approval evidence,
  final baseline or implementation authorization is manufactured.

## ADR-0013 — Foundation-only SLICE-ENVELOPE technical and physical stack

- Status: accepted delegated technical decision; not human baseline approval.
- Decision record: [ADR-0013](../adrs/ADR-0013-slice-envelope-stack.md).
- Decision: supported pinned Node.js/TypeScript, npm workspaces and one root lock,
  health-only node:http host, direct parameterized pg SQL, authored SQL migrations,
  compiled node:test with real isolated PostgreSQL, ESLint/Prettier and bounded
  structured logging. No framework, ORM, broker, extra deployable or business route.
- Freeze: [technical choices and scripts](../../12-implementation-planning/TECHNICAL_FREEZE.md)
  and [physical tree, persistence, acceptance and DoD](../../12-implementation-planning/SLICE_ENVELOPE_PHYSICAL_DESIGN.md).
- Evidence: current primary support/release/compatibility/publisher metadata;
  canonical layout/import/module/QA contracts reconciled. Logical module homes
  remain intact; physical mapping does not add business capability to first scope.
- Authority: Owner's delegated trusted-agent engineering mandate under ADR-0012.
- Deferred: actual identity provider, domain decimal/arithmetic policy, frontend,
  devices, workers, deployment ADR-0008, backup product/retention and UAT/cutover
  inputs. These do not block the exact nonbusiness foundation.

## ADR-0014 — Local personal identity and transactional authorization

- Status: accepted technical choice within Owner-authorized APR-019 Identity scope.
- [Decision](../adrs/ADR-0014-local-identity-authorization.md): native scrypt,
  PostgreSQL digest-only sessions and scoped human grants, private immutable
  contexts, current target/result policies, account/session locks in command TX,
  append-only atomic security events and explicit owner-only initial provisioning.
- Exact original Node/TypeScript/npm/pg pins remain; no new dependencies/provider,
  QC, station lifecycle, business posting, frontend or infrastructure.
- Real names/ACT assignments and OQ-019 approval policy are not inferred or closed.
  [Implementation evidence](../../12-implementation-planning/IDENTITY_AUTHORIZATION_IMPLEMENTATION_STATUS.md).

## ADR-0015 — Exact kg and application-owned inventory posting kernel

- Status: accepted technical mechanism within explicit Owner APR-020 scope.
- [Decision](../adrs/ADR-0015-inventory-posting-kernel.md): exact bounded BigInt kg,
  nonrounding checked NUMERIC, one supplied transaction, globally ordered scoped
  Unit/effect/claim locks, immutable Ledger provenance and reconstructible Balance.
- Source-effect identity supplements envelope keys; fresh-key production duplicate
  is CONFLICT, other mapped equivalent facts DUP. Current owning policies are
  mandatory; no stock HTTP route, QC, business bundle or second writer introduced.
- OQ-001 technical capacity subdecision is resolved; its factory/business residuals
  and all other OQ statuses remain unchanged. Evidence: [IPS delivery](../../12-implementation-planning/SLICE_IPS_IMPLEMENTATION_STATUS.md).

## ADR-0016 — Atomic manual Goods Receipt

Accepted engineering decision in actual APR-021 Owner scope/policy:
[ADR-0016](../adrs/ADR-0016-manual-goods-receipt.md). WH-only personal manual
admission; receipt document/key identity distinct from nonunique Internal Code;
Procurement lifecycle and Inventory origin through sole IPS in one envelope
transaction; whole kg, scoped Sheet code, authenticated stock reads and default
recovery admission fence. No new business policy/PO/QC/ticket is inferred.

## ADR-0017 — Non-monetary Sales demand and STOCK confirmation

Accepted engineering mechanism within APR-022 backlog progression:
[ADR-0017](../adrs/ADR-0017-sales-demand-confirmation.md). Customer-scoped personal
ACT-SALES, immutable demand/specification snapshot with NOT_SUPPLIED monetary terms,
recorded Ledger-backed STOCK evidence and confirmation without allocation/reservation.
Sales owns its records; Inventory remains sole quantity owner. One envelope transaction
preserves state/audit/outcome and current replay disclosure. No commercial policy is
invented. [Actual delivery](../../12-implementation-planning/SLICE_STOCK_DEMAND_IMPLEMENTATION_STATUS.md).

## ADR-0018 — Inventory request and atomic reservation activation

[Accepted engineering mechanism](../adrs/ADR-0018-inventory-reservation-activation.md) within APR-023 Owner scope: immutable no-quantity REQUESTED intent, sole IPS activation, exact confirmation precedence with real ACTIVE coverage, individual/scoped command/query policies and durable atomic audit/outcome. No TTL, steal, cancellation/consumption, shipment or new OQ answer.

## ADR-0019 — Normal reserved-stock dispatch

[Accepted engineering mechanism](../adrs/ADR-0019-normal-stock-dispatch.md) within APR-024: Shipping-owned package/dispatch evidence through Inventory owner ports and sole IPS, complete reserved Units, atomic consumed intent/Ledger/Balance/audit/outcome, instance-bound admission and retained outbound allocation coverage. No financial prerequisite, physical split, customer delivery or automatic Sales fulfillment/closure. Actual107 unit/173 PostgreSQL tests and independent engineering/security source review pass; bounded delivery is documented.

## UAT-15 Owner direction — material classification and scrap stock

The Owner directs operator factual reporting followed by Production Manager
classification for material remaining after a transformation. Inventory maintains
separate logical, non-allocatable scrap units with individual identities; this
adds scrap stock-in without a second source stock-out. Whole measured kilograms,
exact reconciliation, immutable report binding, atomic posting and existing owner
boundaries remain required. This supersedes the earlier operator-independent
posting behavior and the fact-only scrap representation for new results, but does
not authorize historical backfill, a new scrap module, valuation or sale. The
identity of the factory order code remains unresolved under OQ-004. Implementation
and its verification limitations are recorded in [UAT-15](../../uat/UAT-15-RESIDUAL-AND-SCRAP.md).

## ADR-0021 — Internal opened-coil conversion

The Owner authorizes the separate order-independent conversion transaction,
explicit opening custody, individual measured sheets and forward migrations under
[ADR-0021](../adrs/ADR-0021-internal-coil-conversion.md). Ordinary customer
Production Orders remain customer-bound. No role grants, Warehouse disclosure
expansion, historical opening inference or correction policy is authorized.
Actual verification remains recorded in [UAT-16](../../uat/UAT-16-COIL-TO-SHEET.md).

## ADR-0020 — Atomic routed production

[Engineering mechanism](../adrs/ADR-0020-atomic-routed-production.md) within actual APR-025 Owner policies: per-order immutable route, real ProductBatch/source identities, current authenticated disposition, private owner admissions and sole IPS atomic full/partial consumption/new output. Classified Scrap is included once in full actual consumed-input stock-out, with immutable source evidence; no double subtraction. Exact bounded lineage capacity, WIP restrictions and no-quantity finalization preserve accepted domain rules. Acceptance evidence: [actual delivery](../../12-implementation-planning/SLICE_MAKE_IMPLEMENTATION_STATUS.md); unrelated OQ branches remain open.
