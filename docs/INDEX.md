---
id: GOV-INDEX-001
title: Architecture Documentation Index
phase: 00-governance
status: in_review
version: 0.44.3
owners: [chief-solution-architect]
depends_on: [APR-057, APR-056, APR-055, APR-054, APR-053, IMPL-P4C-001, APR-052, APR-051, APR-050, TOOL-UIUX-001, APR-049, APR-048, APR-047, APR-046, APR-045, APR-044, APR-043, APR-042, APR-041, APR-040, APR-039, APR-038, APR-037]
last_reviewed: 2026-11-17
approval: null
supersedes: null
---

# Architecture Documentation Index

[Owner-approved role-based workspace UI architecture](12-implementation-planning/ROLE_WORKSPACE_UI_ARCHITECTURE.md)

## MAN-UAT-01 Application Administrator Portal

[MAN-01-FR-001 implementation and verification](uat/manual/MAN-01-FR-001-ADMINISTRATOR-PORTAL.md)
records the Owner-approved scope extension, Persian portal screenshots, targeted
regression evidence and explicit custodian/backup prerequisites. [UAT tracker](uat/UAT-00-MASTER-TRACKER.md)
preserves prior evidence and manual acceptance status. No UAT-06 is started.

## Windows factory demonstration

The [demo delivery record](12-implementation-planning/FACTORY_DEMO_DELIVERY.md)
links the Persian installation and presentation guides, UI/UX changes, package
build and qualification evidence.

## Current revised P5b integrated demo gate — 2026-11-17

The Owner authorized **DEMO_GATE_P5B_INTEGRATED_UI** under
[standing development authority](00-governance/CURRENT_PHASE.md#standing-development-authorization--latest-owner-directive).
The pre-demo baseline with accepted P5a is `d0e8e604b0af26e647b5d9edc69ba12a4a2b8cec`.

The Owner cancelled the Git Helper proposal and retired the milestone hook
registrations. P5b proceeds under standing development authorization. The
[implementation and rehearsal evidence](12-implementation-planning/IMPLEMENTATION_BACKLOG.md#p5b-implementation-and-rehearsal-evidence--2026-11-22)
records product progress and outstanding validation.

## Current P5a accepted; P5b discovery and detailed planning authorized

**P5a SOFTWARE ACCEPTED BY OWNER on 2026-11-17; NOT DEPLOYED.** The actual
Owner issued **OWNER DIRECTIVE — FORMAL P5a SOFTWARE ACCEPTANCE AND NEXT-PHASE
AUTHORIZATION** after reviewing the final delivery and evidence integrity under
[APR-057](00-governance/approved-baselines/APR-057-p5a-production-planning-ui-implementation-authorization.md).
The [P5a delivery record](12-implementation-planning/P5A_PRODUCTION_PLANNING_DELIVERY.md#formal-owner-software-acceptance--2026-11-17)
records the exact accepted snapshot, evidence, limits and closure procedure.
Accepted local results: 374 unit tests, 464 real PostgreSQL integration tests,
15 actual Chromium journeys, complete final-candidate D2, accessibility/reflow,
and independent Engineering/API, Database, Security and QA/UX reviews with required
findings closed. Closure read-only verification matched all 83 source/compiled
entries and the report's source digest. These are retained results, not fresh test
runs. Hosted CI was not executed. Historical PostgreSQL control-event termination
cause remains unresolved operational/environmental risk.

**P5b discovery and detailed planning ONLY are authorized immediately.** The
[maintained P5b plan](12-implementation-planning/IMPLEMENTATION_BACKLOG.md#p5b-personal-operator-execution--discovery-and-detailed-plan)
reuses accepted Production contracts; implementation awaits design/governance
approval and exact matching controls. P5c implementation is not authorized.
No staging, commit, push, release, deployment, production database changes,
factory pilot/UAT, P5a expansion or optional improvements are authorized.
P4a deployment gate remains OPEN; P4d remains accepted/NOT DEPLOYED.

Current APR-057 gate/unlock and immutable approval baselines remain untouched.
The standalone immutable acceptance record is pending a separate one-path unlock
addition proposed in P5a delivery; the actual Owner acceptance itself is recorded
here and is effective. Existing allowed documentation paths suffice for this
recording and P5b planning. Earlier scope sections retain historical context;
this latest actual Owner decision controls current status.


## Permanent Codex operating policy

- [Project-wide context efficiency policy](00-governance/CODEX_CONTEXT_EFFICIENCY_POLICY.md) — applies across all phases; preserves quality, security, evidence and Owner gates.

## Current P4d — software accepted; not deployed

**P4d SOFTWARE ACCEPTED; NOT DEPLOYED. Factory UAT / pilot NOT AUTHORIZED.**
The actual Owner issued **OWNER DECISION — P4d SOFTWARE ACCEPTANCE** on 2026-11-16,
limited to the final verified source snapshot within APR-055 D1/D2. The focused
read-only closure check matched all 45 retained source/document entries and both
verification tools before documentation edits; measured source/compiled hashes and
retained passing receipts agree. No expensive suite was rerun.

Formal immutable [APR-056](00-governance/approved-baselines/APR-056-p4d-owner-software-acceptance.md) records the actual Owner decision.
The separately authorized one-path amendment is applied and validated: **77 paths /
33 unchanged commands; 166/166 admission/denial probes PASS**. The canonical gate
stays byte-identical at APR-055; all prior evidence is preserved. Local commits
remain pending Owner execution. Codex made no Git writes. Manual commands cover
exactly 38 product paths and seven delivery/governance documents plus APR-056.

P4a's migration-wide deployment gate remains **OPEN**; P4b's existing exception is
unchanged; P4c remains accepted and **NOT DEPLOYED**. Historical PostgreSQL shutdown
cause remains **UNKNOWN**. D2 is synthetic local evidence, not demonstrated factory
capacity. Native Codex interception and hosted CI remain unverified. No push,
deployment, factory UAT/data/pilot, P5 implementation, schema/index change or
deployment-gate closure is authorized. Next backlog capability is P5a Planning /
managerial workflow, requiring separate Owner authority; no work on it is started.
Stop at acceptance recording and Owner-executed local commits. Ready to push: **NO**
until commits exist, and no remote push is authorized by this task.

## Earlier P4d - D1/D2 approved; Stage A only - 2026-11-15 (historical)

- [APR-055 actual D1/D2 approval and bounded implementation authority](00-governance/approved-baselines/APR-055-p4d-dispatch-ui-implementation-authorization.md)
- [Single maintained P4d Dispatch delivery design, review and Owner decisions](12-implementation-planning/P4D_DISPATCH_DELIVERY.md)
- [Current Stage A authorization and exact missing-path blocker](00-governance/CURRENT_PHASE.md)
- [Owner pilot fast-track efficiency supplement](00-governance/CODEX_CONTEXT_EFFICIENCY_POLICY.md)

P4d D1/D2 implementation scope is APPROVED; execution awaits separately approved,
applied and validated final protected reconciliation. Stage A adds only APR-055
to the local unlock (83 exact paths, unchanged 34 commands); canonical gate and
all other control fields remain unchanged. The delivery-page update is blocked
because its path is absent from the current whitelist. Its old OPEN/design-only
wording is superseded by APR-055; do not infer missing Owner approval from it.
Owner commits manually; no product, final P4d control reconciliation,
migration/index, push, deployment, factory UAT/data/pilot or P5 change.
P4c remains accepted under APR-054, NOT DEPLOYED; prior limits remain unchanged.

## Accepted P4c - SOFTWARE ACCEPTED BY OWNER; NOT DEPLOYED - 2026-11-15

- [APR-054 immutable Owner acceptance](00-governance/approved-baselines/APR-054-p4c-owner-software-acceptance.md)
- [Accepted implementation and exact evidence bindings](12-implementation-planning/P4C_IMPLEMENTATION_STATUS.md)
- [Accepted Owner package and operational limits](12-implementation-planning/P4C_OWNER_ACCEPTANCE_PACKAGE.md)
- [Execution plan and completed stop](12-implementation-planning/P4C_IMPLEMENTATION_PLAN.md)
- [Historical implementation reconciliation; current closure note](12-implementation-planning/P4C_GATE_RECONCILIATION_PROPOSAL.md)

**P4c SOFTWARE ACCEPTED BY OWNER — NOT DEPLOYED.** The actual Owner's
2026-11-15decision accepts product `ef4314123a7c2501c086a4a0aef5dedf597f3463` and
reviewed documentation/control `98e610a2fcacab90f3a5695464c191a8706e8598`, only
within APR-053 D1–D7. The decision retains all irreversible/partial operational
limits and existing evidence, including failed attempts; it does not resolve them.

P4a's migration-wide writer-overhead deployment gate remains **OPEN**. P4b's
APR-051 documented exception/UNKNOWN cause and APR-052 acceptance remain unchanged.
No push, deployment, factory pilot/UAT, migration/index, product/business-command
change or P4d/P5/other implementation is authorized. P4d discovery/design is only
the next proposed interface, requiring separate authority. Stop after this local
documentation-only closure; no completed test or performance suite is rerun.

## Earlier P4c — implemented and verified; Owner software acceptance pending — 2026-11-15 (historical — before APR-054)

- [Delivered Reservation workspace, exact source bindings and verification](12-implementation-planning/P4C_IMPLEMENTATION_STATUS.md)
- [P4c Owner software review package — acceptance pending](12-implementation-planning/P4C_OWNER_ACCEPTANCE_PACKAGE.md)
- [APR-053 actual Owner D1–D7 implementation decisions](00-governance/approved-baselines/APR-053-p4c-reservation-ui-implementation-authorization.md)
- [Bounded execution and measurement plan](12-implementation-planning/P4C_IMPLEMENTATION_PLAN.md)
- [Applied scope and 19 admission probes](12-implementation-planning/P4C_GATE_RECONCILIATION_PROPOSAL.md)

**IMPLEMENTED AND VERIFIED — OWNER SOFTWARE ACCEPTANCE PENDING.** Root evidence
is 311 unit/437 complete real-PG and 24 actual Chromium checks, with overlapping focused
and historical evidence kept distinct. Final D7 approved synthetic workload and
absolute targets PASS; engineering/API, database, QA and security reviews PASS
with no required findings. The implementation record preserves both failed D7
attempts, final C/full root verification A bindings and their four test/tool-only deltas.
No new acceptance APR is recorded. P1/P2/P4a/P4b acceptance, P4a's OPEN deployment
gate and P4b's APR-051 exception/UNKNOWN original cause remain unchanged. Next
proposed P4d and all remaining interfaces need separate authority; no push,
deployment or pilot is granted.

## Earlier P4c implementation — controls reconciled 2026-11-09 (historical)

Owner separately authorized the bounded two-control reconciliation and P4c
implementation. [Applied reconciliation and evidence](12-implementation-planning/P4C_GATE_RECONCILIATION_PROPOSAL.md)
records81exact file paths/no wildcards,34exact commands and passing admission
checks. Historical APRs/hooks/OS controls remain unchanged. P4c product work may
proceed; not yet implemented/verified/accepted. No migration/index, WH browse,
push/deployment/pilot or adjacent slice; P4a's deployment gate and APR-051/052 remain.

## Earlier P4c implementation authorization — reconciliation pending (historical)

- [APR-053 actual Owner D1–D7 decisions and numeric targets](00-governance/approved-baselines/APR-053-p4c-reservation-ui-implementation-authorization.md)
- [Bounded implementation and measurement plan](12-implementation-planning/P4C_IMPLEMENTATION_PLAN.md)
- [Exact protected gate/unlock reconciliation proposal — NOT APPLIED](12-implementation-planning/P4C_GATE_RECONCILIATION_PROPOSAL.md)
- [Current scope and separate approval requirement](00-governance/CURRENT_PHASE.md)

Implementation is authorized against design `797e8c03feb3a995085e6ef17c0e1fd0c52336ed`;
not implemented/verified/accepted. Section6 requires separate approval for protected
controls still at APR-050, before product edits. P4a's OPEN deployment gate and
P4b APR-051/052 remain unchanged; no migration/index, push/deployment/pilot.

## Earlier P4c Reservation discovery and design only (2026-11-08, historical)

- [Existing capabilities and gap matrix](12-implementation-planning/P4C_RESERVATION_EXISTING_CAPABILITIES_AND_GAP_MATRIX.md)
- [Persian RTL workflow and proposed contracts](12-implementation-planning/P4C_RESERVATION_UI_WORKFLOW_AND_CONTRACT_DESIGN.md)
- [OPEN Owner implementation decisions](12-implementation-planning/P4C_IMPLEMENTATION_AUTHORIZATION_DECISIONS.md)
- [Independent design review and readiness](12-implementation-planning/P4C_DESIGN_REVIEW_AND_READINESS.md)
- [Current authority and strict boundaries](00-governance/CURRENT_PHASE.md)

Owner authorization covers design, reviews and documentation commits only.
P4c implementation is NOT AUTHORIZED; all D1–D7 selections remain NULL.
P1/P2/P4a/P4b acceptance, P4a's OPEN migration-wide deployment gate and P4b's
documented D7 exception remain unchanged. Stop for explicit implementation authority.

## Earlier P4b Owner software acceptance (2026-11-08, historical accepted baseline)

- [APR-052 formal P4b Owner software acceptance](00-governance/approved-baselines/APR-052-p4b-owner-software-acceptance.md)
- [APR-051 Owner performance decision and documented relative-writer exception](00-governance/approved-baselines/APR-051-p4b-performance-decision.md)
- [P4b final Owner acceptance package and evidence index](12-implementation-planning/P4B_OWNER_ACCEPTANCE_PACKAGE.md)
- [APR-050 actual Owner implementation decisions and boundaries](00-governance/approved-baselines/APR-050-p4b-sales-ui-implementation-authorization.md)
- [P4b delivered behavior, verification and remaining Owner gates](12-implementation-planning/P4B_IMPLEMENTATION_STATUS.md)
- [P4b Owner-bounded20-user workload, both runs, history check and Owner decision](12-implementation-planning/P4B_INTERNAL_WORKLOAD_VERIFICATION.md)

**P4b — SOFTWARE ACCEPTED BY OWNER**, at product revision
`7f30a6f26b6e53c6152d6851f90d1f5ed844f69a`, recorded by APR-052. APR-051
approves workload/absolute budgets and closes D7 with the documented relative-writer
exception. Original failures and UNKNOWN cause remain retained. No new migration,
adjacent slice, push, deployment or pilot is granted; operational gates remain.
Correctness evidence:292unit,420complete real-PG,30Sales and25P4a regression actual
Chromium checks. The delivery record distinguishes product revision, later test
tooling corrections, measured workloads and the recorded Owner performance exception.

## Earlier P4a acceptance and P4b discovery/design only (2026-11-07, historical)

- [APR-049 formal P4a Owner acceptance, exact revision, evidence and limitations](00-governance/approved-baselines/APR-049-p4a-owner-acceptance.md)
- [Accepted P4a implementation and final clean verification](12-implementation-planning/P4A_IMPLEMENTATION_STATUS.md)
- [Current phase and separate P4b authorization boundary](00-governance/CURRENT_PHASE.md)
- [Roadmap and current Inventory/Sales coverage](12-implementation-planning/ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md#software-first-roadmap--owner-priority-2026-11-05)
- [P4b actual Sales capabilities and gap matrix](12-implementation-planning/P4B_SALES_EXISTING_CAPABILITIES_AND_GAP_MATRIX.md)
- [P4b proposed browser contracts and Persian RTL workflow](12-implementation-planning/P4B_SALES_UI_WORKFLOW_AND_CONTRACT_DESIGN.md)
- [P4b OPEN Owner decisions — implementation not authorized](12-implementation-planning/P4B_IMPLEMENTATION_AUTHORIZATION_DECISIONS.md)
- [P4b independent design review and future verification gates](12-implementation-planning/P4B_DESIGN_REVIEW_AND_READINESS.md)

P1, P2 and P4a are accepted within their bounded software scopes. P4b Sales UI
discovery/design is authorized by the actual Owner directive of 2026-11-07;
implementation remains NOT AUTHORIZED, with decisions OPEN and approval NULL.
The representative migration-wide write-overhead measurement remains a
deployment/performance gate. The
[reviewed UI/UX skill configuration](12-implementation-planning/UI_UX_SKILL_GOVERNANCE.md)
addresses the reproducibility gate recorded in APR-049. Current scope is design
documents, independent reviews, validation and one local documentation-only commit.

## Prior P2 acceptance and software-first priority (2026-11-05, historical)

- [APR-047 formal P2 Owner acceptance, retained residual and planning priority](00-governance/approved-baselines/APR-047-p2-owner-acceptance-software-first-roadmap.md)
- [Accepted P2 behavior, exact revision and independent review provenance](12-implementation-planning/P2_IMPLEMENTATION_STATUS.md)
- [Software-first roadmap and remaining UI register](12-implementation-planning/ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md#software-first-roadmap--owner-priority-2026-11-05)
- [P4a initial scope proposal — historical, superseded by APR-048](12-implementation-planning/P4A_INVENTORY_VISIBILITY_SCOPE_PROPOSAL.md)
- [APR-048 — actual Owner P4a D1–D4 implementation authorization, not product acceptance](00-governance/approved-baselines/APR-048-p4a-inventory-visibility-implementation-authorization.md)
- [P4a delivered surfaces, verification and review status](12-implementation-planning/P4A_IMPLEMENTATION_STATUS.md)
- [P4a approved read design and verification contract — APR-048](12-implementation-planning/P4A_INVENTORY_READ_CONTRACT_DESIGN.md)
- [P4a verified source/state/field matrix](12-implementation-planning/P4A_INVENTORY_SOURCE_AND_STATE_MATRIX.md)
- [P4a original decision package — resolved under APR-048](12-implementation-planning/P4A_IMPLEMENTATION_AUTHORIZATION_DECISIONS.md)
- [Current effective Owner scope and stop boundary](00-governance/CURRENT_PHASE.md)

P1/P2 are accepted within their bounded software scopes; thirteen backend
acceptances remain intact. P4a is next PROPOSED / NOT AUTHORIZED / NOT IMPLEMENTED.
P4b–P5c and remaining interfaces precede pending P3 in planning only. P3 retains
all operational gates and is not authorized/completed/accepted. No implementation,
push, pilot or deployment is granted by this documentation task. Earlier review
gates/next-step snapshots below are historical; APR-047 controls current status.

## Prior P2 remediation and acceptance gate (2026-11-04, historical)

- [Final P2 NAV remediation, PostgreSQL diagnosis and current readiness](12-implementation-planning/P2_NAV_REMEDIATION_REPORT.md)
- [Earlier SEC-P2-01/WF-P2-01 remediation evidence](12-implementation-planning/P2_REMEDIATION_REPORT.md)
- [Current unfinished-work register, backend-to-UI matrix and proposed roadmap](12-implementation-planning/ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md)
- [Current bounded authority and independent-review/Owner-acceptance stop](00-governance/CURRENT_PHASE.md)

P2 remains in_review. Its original independent audit returned FAIL; remediation
implementation is not a formal independent follow-up PASS or Owner acceptance.

## Prior P2 bounded implementation (2026-10-26, historical)

- [APR-046 actual bounded P2 Owner authority](00-governance/approved-baselines/APR-046-p2-receiving-ui-authorization.md)
- [P2 Warehouse receiving workflow, evidence and review status](12-implementation-planning/P2_IMPLEMENTATION_STATUS.md)

P2 is authorized for implementation and remains in_review, not accepted.
APR-045 P1 acceptance and thirteen backend capability acceptances remain unchanged.
No P3, push, deployment or factory UAT. Prior stop-boundary text below is historical.

## Prior P1 Owner acceptance and P2 stop boundary (2026-10-26)

- [APR-045 actual Owner acceptance of exact P1 implementation](00-governance/approved-baselines/APR-045-p1-owner-acceptance.md)
- [Accepted P1 behavior, original authority and review/evidence provenance](12-implementation-planning/P1_IMPLEMENTATION_STATUS.md)
- [Current state addendum and proposed P2 receiving UI](12-implementation-planning/ERP_CURRENT_STATE_AND_NEXT_STEP.md)

P1 ACCEPTED; thirteen backend capabilities retain prior acceptance. Implementation
gate/local unlock are closed. **P2 NOT AUTHORIZED**. Only acceptance documentation/
governance validation and a local commit are authorized now; no runtime change,
push, deployment/TLS, external exposure or factory UAT. Earlier current/proposed
headings below are historical navigation snapshots.

## Prior I2 backend acceptance and stop boundary (2026-10-25)

- [APR-043 formal Owner I2 backend acceptance and focused verification](00-governance/approved-baselines/APR-043-i2-backend-acceptance.md)
- [Accepted implementation behavior and executed evidence](12-implementation-planning/I2_IMPLEMENTATION_STATUS.md)
- [Sixty unchanged requirement IDs, I1/I2/exclusions and22executed families](12-implementation-planning/I2_IMPLEMENTATION_TRACE.md)

Thirteen backend capabilities are Owner accepted. Current instruction permits
acceptance documentation only; no runtime, gate/unlock or push. Next activity is
one consolidated purchase-to-receiving backend requirements audit, identified only,
not executed or authorized here. No UI/UAT/production acceptance is inferred.
Earlier current/proposed headings below are historical navigation snapshots.

## Current I2 implementation authority and delivery evidence (2026-10-25)

- [APR-042 final design/capacity acceptance and immediate implementation authority](00-governance/approved-baselines/APR-042-i2-implementation-authorization.md)
- [Implemented I2 behavior, actual checks and reviews](12-implementation-planning/I2_IMPLEMENTATION_STATUS.md)
- [Original60requirements and22I2families to executable code/test trace](12-implementation-planning/I2_IMPLEMENTATION_TRACE.md)
- [Owner-accepted focused design](12-implementation-planning/I2_IMPLEMENTATION_DESIGN.md)

CAP-01/02 are closed. Twelve capabilities remain Owner accepted; I2 delivery
requires separate Owner backend acceptance. No push, UI, factory UAT or deployment.
Earlier conditional/proposed statuses below are historical preparation only.

## Current I2 focused acceptance and narrow open limits (2026-10-24)

- [APR-041 selected architecture and open I2-CAP-01/02](00-governance/approved-baselines/APR-041-i2-focused-design-acceptance.md)
- [Reconciled design: no arbitrary256-unit cap; one atomic arrival](12-implementation-planning/I2_IMPLEMENTATION_DESIGN.md)
- [Updated implementation DRAFT — NOT AUTHORIZED FOR EXECUTION](12-implementation-planning/I2_IMPLEMENTATION_AUTHORIZATION_DRAFT.md)

Unconditional text/calendar capacity sign-off is not recorded. No runtime/gate
change or push; twelve accepted capabilities remain. Earlier proposed statuses
below describe the pre-APR-041 baseline, not new implementation authority.

## Current I2 Owner answers and bounded proposed design (2026-10-24)

- [SRC-007 authoritative subsequent Owner answers](00-governance/team-answers/OWNER_I2_RECEIVING_DECISIONS_2026-10-24.md)
- [APR-040 documentation/design-only task authority](00-governance/approved-baselines/APR-040-i2-business-decisions-design-scope.md)
- [One cohesive I2 implementation design and future acceptance plan](12-implementation-planning/I2_IMPLEMENTATION_DESIGN.md)
- [Bounded implementation-authorization DRAFT — not executable](12-implementation-planning/I2_IMPLEMENTATION_AUTHORIZATION_DRAFT.md)

The [earlier Persian questionnaire](12-implementation-planning/I2_BUSINESS_DECISIONS_FA.md)
is historical/answered. No repeated I1 design or new gap-analysis cycle. Technical
mechanisms remain proposed; I2 runtime is absent and unauthorized, twelve capabilities
remain Owner accepted. Original source/field/requirement identities are preserved.


## I1 formally accepted; current I2 task is business clarification only

- [APR-039 actual Owner backend acceptance and verified evidence](00-governance/approved-baselines/APR-039-i1-backend-acceptance-i2-clarification.md)
- [Concise Persian I2 factory decision sheet — OPEN recommendations](12-implementation-planning/I2_BUSINESS_DECISIONS_FA.md)

Twelve backend capabilities are Owner accepted. I1 implementation is accepted;
I2 is neither implemented nor authorized for implementation. No repeated I1 design,
full test rerun, gate/unlock change or push is part of this documentation task.
Earlier delivery-stage pending-acceptance statements below are historical.


## Current I1 implementation delivery (2026-10-21)

- [APR-038 actual bounded implementation authority](00-governance/approved-baselines/APR-038-i1-implementation-authorization.md)
- [I1 implemented behavior, executable validation and independent review](12-implementation-planning/I1_IMPLEMENTATION_STATUS.md)
- [Sixty original requirement IDs and A01–A28/R1 executable evidence](12-implementation-planning/I1_IMPLEMENTATION_TRACE.md)
- [Full Jalali profile source verification receipt](12-implementation-planning/I1_JALALI_PROFILE_SOURCE_RECEIPT.md)

Implementation is authorized by APR-038; earlier design-only stop statements below
are historical. I1 delivery awaits separate Owner capability acceptance. I2 is not
authorized and eleven existing capabilities remain Owner accepted.


## Owner-accepted I1 detailed design and inactive implementation handoff

- [APR-037 formal Owner design acceptance with all mandatory conditions](00-governance/approved-baselines/APR-037-i1-detailed-design-acceptance.md)

I1-D01–I1-D14 are accepted design; no implementation or product unlock is authorized.
The eleven accepted backend capabilities and all future verification duties remain.


- [SRC-006 Owner-approved R1 Option A](00-governance/team-answers/OWNER_R1_ORDER_REFERENCE_DECISION_2026-10-21.md)
- [APR-036 documentation-only scope](00-governance/approved-baselines/APR-036-r1-design-acceptance-preparation.md)
- [Deterministic raw/reference-key design](12-implementation-planning/I1_PURCHASE_ORDER_REFERENCE_IDENTITY.md)
- [Persian Owner design-acceptance checklist](12-implementation-planning/I1_PURCHASE_ORDER_OWNER_ACCEPTANCE_CHECKLIST.md)
- [Bounded implementation-authorization DRAFT, not effective](12-implementation-planning/I1_PURCHASE_ORDER_IMPLEMENTATION_AUTHORIZATION_DRAFT.md)


## Current purchase/receiving analysis (2026-10-21)

- [Focused I1 final-review-only Owner instruction](00-governance/approved-baselines/APR-035-i1-final-design-review.md)
- [I1 final dispositions and accepted conditions; R1 resolved](12-implementation-planning/I1_PURCHASE_ORDER_FINAL_REVIEW.md)
- [Step 3 I1 detailed-design-only Owner authority](00-governance/approved-baselines/APR-034-i1-detailed-design.md)
- [I1 domain model and exact twelve-field design](12-implementation-planning/I1_PURCHASE_ORDER_DOMAIN_DESIGN.md)
- [I1 accepted command/query/HTTP design, not executable contracts](12-implementation-planning/I1_PURCHASE_ORDER_API_DESIGN.md)
- [I1 accepted PostgreSQL, locks and transaction design](12-implementation-planning/I1_PURCHASE_ORDER_DATABASE_DESIGN.md)
- [I1 security matrix and narrow scoped reads](12-implementation-planning/I1_PURCHASE_ORDER_SECURITY_DESIGN.md)
- [I1 acceptance cases and complete 60-ID scope trace](12-implementation-planning/I1_PURCHASE_ORDER_ACCEPTANCE_PLAN.md)
- [I1 fourteen accepted design decisions, risks and review record](12-implementation-planning/I1_PURCHASE_ORDER_DECISIONS.md)
- [Step 2 acceptance and focused I1 policy-only Owner authority](00-governance/approved-baselines/APR-033-i1-policy-clarification.md)
- [Subsequent Owner clarification, separate from SRC-004](00-governance/team-answers/OWNER_I1_POLICY_CLARIFICATION_2026-10-20.md)
- [Confirmed I1 policy amendment, 12 supplemental requirements and readiness](02-domain-business-architecture/PURCHASE_RECEIVING_I1_POLICY_AMENDMENT.md)
- [Step 1 acceptance and Step 2 analysis-only Owner authority](00-governance/approved-baselines/APR-032-inbound-gap-analysis.md)
- [Step 2 technical gap analysis and code evidence](12-implementation-planning/PURCHASE_RECEIVING_TECHNICAL_GAP_ANALYSIS.md)
- [Exact 48-requirement implementation coverage matrix](12-implementation-planning/PURCHASE_RECEIVING_COVERAGE_MATRIX.md)
- [Proposed architecture impact and transaction options](12-implementation-planning/PURCHASE_RECEIVING_ARCHITECTURE_IMPACT.md)
- [Open business decisions, Q1–Q11 disposition and technical choices](12-implementation-planning/PURCHASE_RECEIVING_DECISION_REGISTER.md)
- [Conditional incremental roadmap and Definition of Done](12-implementation-planning/PURCHASE_RECEIVING_DELIVERY_ROADMAP.md)
- [Step 1 documentation-only Owner authority](00-governance/approved-baselines/APR-031-factory-requirements-step-1.md)
- [Confirmed investigation source and exact original fields](00-governance/team-answers/FACTORY_PURCHASE_RECEIVING_2026-10-20.md)
- [Accepted purchase-to-receiving business requirements baseline](02-domain-business-architecture/PURCHASE_RECEIVING_REQUIREMENTS_BASELINE.md)
- [Exact 23-field Persian/English dictionary](02-domain-business-architecture/PURCHASE_RECEIVING_FIELD_REGISTER.md)
- [Field and workflow requirement traceability](02-domain-business-architecture/PURCHASE_RECEIVING_REQUIREMENTS_TRACE.md)
- [Preliminary impacts, genuine questions and F01–F08 reassessment](02-domain-business-architecture/PURCHASE_RECEIVING_RECONCILIATION.md)

## Earlier capability/planning records (historical, 2026-10-11)

- [Current scope](00-governance/CURRENT_PHASE.md)
- [Owner scope-review acceptance and clarification-preparation authority](00-governance/approved-baselines/APR-030-weighbridge-clarification-preparation.md)
- [Factory weighbridge clarification response form](00-governance/WEIGHBRIDGE_FACTORY_CLARIFICATION.md)
- [Conditional weighbridge implementation contract, blocker map and DoD](12-implementation-planning/WEIGHBRIDGE_IMPLEMENTATION_PLAN.md)
- [Owner Finance-Lite acceptance and Weighbridge planning-only authority](00-governance/approved-baselines/APR-029-weighbridge-scope-review.md)
- [Weighbridge human-ticket/fallback scope review and decision questions](12-implementation-planning/WEIGHBRIDGE_HUMAN_TICKET_SCOPE_REVIEW.md)
- [Owner Purchasing acceptance and Finance-Lite invoice-evidence authority](00-governance/approved-baselines/APR-028-finance-lite-continuation.md)
- [Finance-Lite invoice-evidence plan and DoD](12-implementation-planning/FINANCE_LITE_PLAN.md)
- [Finance-Lite invoice-evidence implementation and validation](12-implementation-planning/FINANCE_LITE_IMPLEMENTATION_STATUS.md)

## Current engineering package (2026-10-04)

These delegated technical artifacts refine historical structure approvals. They
do not authorize ERP implementation or assert a human-approved baseline.

- [Trusted-agent operating model](10-ai-cursor-development/TRUSTED_AGENT_OPERATING_MODEL.md)
- [Live readiness](12-implementation-planning/IMPLEMENTATION_READINESS.md)
- [ADR-0011: durable command outcomes](00-governance/adrs/ADR-0011-command-idempotency.md)
- [ADR-0013: first-slice stack](00-governance/adrs/ADR-0013-slice-envelope-stack.md)
- [ADR-0014: identity and authorization](00-governance/adrs/ADR-0014-local-identity-authorization.md)
- [Identity delivery](12-implementation-planning/IDENTITY_AUTHORIZATION_IMPLEMENTATION_STATUS.md)
- [Binding command contract](12-implementation-planning/COMMAND_IDEMPOTENCY_SPEC.md)
- [Technical freeze and scripts](12-implementation-planning/TECHNICAL_FREEZE.md)
- [Physical design and Definition of Done](12-implementation-planning/SLICE_ENVELOPE_PHYSICAL_DESIGN.md)
- [Capability backlog](12-implementation-planning/IMPLEMENTATION_BACKLOG.md)
- [Independent domain/testing review](12-implementation-planning/REVIEW_INDEPENDENT_DOMAIN_TESTING.md)
- [Final readiness review](12-implementation-planning/REVIEW_FINAL_READINESS.md)

Historical phase self-checks, handoffs and APR/CHK snapshots describe their dates;
live registers and current reconciled contracts control later answers/decisions.

## Governance and canonical records

- [Governance phase](00-governance/README.md)
- [Architecture charter](00-governance/ARCHITECTURE_CHARTER.md)
- [Current phase](00-governance/CURRENT_PHASE.md)
- [Phase gates](00-governance/PHASE_GATES.md)
- [Team question pack](00-governance/TEAM_QUESTION_PACK.md)
- [Team answer sheet](00-governance/TEAM_ANSWER_SHEET.md)
- [Documentation standard](00-governance/DOCUMENTATION_STANDARD.md)
- [Source register](00-governance/SOURCE_REGISTER.md)
- [Approval register](00-governance/APPROVALS.md)
- [CHK-0001 Phase 00 checkpoint](00-governance/approved-baselines/CHK-0001-phase-00.md)
- [CHK-0002 Phase 01 checkpoint](00-governance/approved-baselines/CHK-0002-phase-01.md)
- [CHK-0003 Phase 02 checkpoint](00-governance/approved-baselines/CHK-0003-phase-02.md)
- [CHK-0004 Phase 04 checkpoint](00-governance/approved-baselines/CHK-0004-phase-04.md)
- [CHK-0005 Phase 05 checkpoint](00-governance/approved-baselines/CHK-0005-phase-05.md)
- [CHK-0007 Phase 06 checkpoint](00-governance/approved-baselines/CHK-0007-phase-06.md)
- [CHK-0008 Phase 07 checkpoint](00-governance/approved-baselines/CHK-0008-phase-07.md)
- [CHK-0013 Phase 12 checkpoint](00-governance/approved-baselines/CHK-0013-phase-12.md)
- [CHK-0012 Phase 11 checkpoint](00-governance/approved-baselines/CHK-0012-phase-11.md)
- [CHK-0011 Phase 10 checkpoint](00-governance/approved-baselines/CHK-0011-phase-10.md)
- [CHK-0010 Phase 09 checkpoint](00-governance/approved-baselines/CHK-0010-phase-09.md)
- [CHK-0009 Phase 08 checkpoint](00-governance/approved-baselines/CHK-0009-phase-08.md)
- [APR-014 Implementation Planning approval](00-governance/approved-baselines/APR-014-implementation-planning.md)
- [APR-013 Architecture Validation approval](00-governance/approved-baselines/APR-013-architecture-validation.md)
- [APR-012 AI/Cursor Development approval](00-governance/approved-baselines/APR-012-ai-cursor-development.md)
- [APR-011 Repository and Documentation approval](00-governance/approved-baselines/APR-011-repository-documentation.md)
- [APR-010 Integration and Deployment approval](00-governance/approved-baselines/APR-010-integration-deployment.md)
- [APR-009 Testing and Quality Architecture approval](00-governance/approved-baselines/APR-009-testing-quality-architecture.md)
- [APR-008 Security RBAC and Audit approval](00-governance/approved-baselines/APR-008-security-rbac-audit.md)
- [APR-007 Application and API Architecture approval](00-governance/approved-baselines/APR-007-application-api-architecture.md)
- [APR-006 Database Architecture approval](00-governance/approved-baselines/APR-006-database-architecture.md)
  - [CHK-0006 Phase 03 checkpoint](00-governance/approved-baselines/CHK-0006-phase-03.md)
- [APR-005 State Machines and Invariants approval](00-governance/approved-baselines/APR-005-state-machines-invariants.md)
  - [APR-004 Domain and Business Architecture approval](00-governance/approved-baselines/APR-004-domain-business-architecture.md)
- [APR-003 Project Assimilation approval](00-governance/approved-baselines/APR-003-project-assimilation.md)
- [APR-002 renewed corrected Governance Foundation approval](00-governance/approved-baselines/APR-002-governance.md)
- [APR-001 superseded corrected Governance Foundation approval](00-governance/approved-baselines/APR-001-governance.md)
- [APR-000 superseded Governance Foundation approval](00-governance/approved-baselines/APR-000-governance.md)
- [Architecture write-gate validation](00-governance/HOOK_VALIDATION.md)
- [Governance self-check](00-governance/SELF_CHECK.md)
- [Independent review](00-governance/INDEPENDENT_REVIEW.md)
- [Governance reconciliation](00-governance/RECONCILIATION.md)
- [Governance gate checklist](00-governance/GATE_CHECKLIST.md)
- [APR-002 checkpoint procedure](00-governance/CHECKPOINT_APR-002.md)
- [APR-001 superseded checkpoint procedure](00-governance/CHECKPOINT_APR-001.md)
- [Canonical registers](00-governance/registers/README.md)
- [Slice homes](00-governance/registers/SLICE_HOMES.md)
- [Templates](00-governance/templates/README.md)

## Architecture phases

- [01 — Project Assimilation](01-project-assimilation/README.md)
  - [Architecture Assimilation Report](01-project-assimilation/ARCHITECTURE_ASSIMILATION_REPORT.md)
  - [Source Bibliography](01-project-assimilation/SOURCE_BIBLIOGRAPHY.md)
  - [Provenance and Claim Classification](01-project-assimilation/PROVENANCE_CLASSIFICATION.md)
  - [Multi-Agent Architecture Analysis Method](01-project-assimilation/MULTI_AGENT_METHOD.md)
  - [Initial Discovery and Validation Workshop Agenda](01-project-assimilation/WORKSHOP_AGENDA.md)
  - [Cross-source Reconciliation](01-project-assimilation/RECONCILIATION.md)
  - [Phase 01 Self-Check](01-project-assimilation/SELF_CHECK.md)
  - [Phase 01 Independent Review](01-project-assimilation/INDEPENDENT_REVIEW.md)
  - [Phase 01 Gate Checklist](01-project-assimilation/GATE_CHECKLIST.md)
  - [APR-003 Checkpoint Procedure](01-project-assimilation/CHECKPOINT_APR-003.md)
- [02 — Domain & Business Architecture](02-domain-business-architecture/README.md)
  - [Phase 02 workshop named participant roster](02-domain-business-architecture/WORKSHOP_ROSTER.md)
  - [Capability and bounded-context map](02-domain-business-architecture/CAPABILITY_BOUNDED_CONTEXT_MAP.md)
  - [As-Is and To-Be process maps](02-domain-business-architecture/PROCESS_MAPS_AS_IS_TO_BE.md)
  - [Actor and responsibility catalogue](02-domain-business-architecture/ACTOR_RESPONSIBILITY_CATALOGUE.md)
  - [Module capability and data-ownership matrix](02-domain-business-architecture/MODULE_OWNERSHIP_MATRIX.md)
  - [MVP scope and business-rule catalogue](02-domain-business-architecture/MVP_SCOPE_AND_BUSINESS_RULES.md)
  - [Phase 02 Self-Check](02-domain-business-architecture/SELF_CHECK.md)
  - [Phase 02 Independent Review](02-domain-business-architecture/INDEPENDENT_REVIEW.md)
  - [Phase 02 Reconciliation](02-domain-business-architecture/RECONCILIATION.md)
  - [Phase 02 Gate Checklist](02-domain-business-architecture/GATE_CHECKLIST.md)
  - [Workshop collection map](02-domain-business-architecture/WORKSHOP_COLLECTION_MAP.md)
  - [Phase 03 handoff](02-domain-business-architecture/PHASE03_HANDOFF.md)
  - [APR-004 Checkpoint Procedure](02-domain-business-architecture/CHECKPOINT_APR-004.md)
- [03 — State Machines & Invariants](03-state-machines-invariants/README.md)
  - [Invariant catalogue](03-state-machines-invariants/INVARIANT_CATALOGUE.md)
  - [State machine catalogue](03-state-machines-invariants/STATE_MACHINE_CATALOGUE.md)
  - [Cross-state side-effect matrix](03-state-machines-invariants/SIDE_EFFECT_MATRIX.md)
  - [Exception and correction workflows](03-state-machines-invariants/EXCEPTION_CORRECTION.md)
  - [Transition tables](03-state-machines-invariants/TRANSITION_TABLES.md)
  - [Event and rejection catalogue](03-state-machines-invariants/EVENT_AND_REJECTION.md)
  - [Phase 03 Self-Check](03-state-machines-invariants/SELF_CHECK.md)
  - [Phase 03 Independent Review](03-state-machines-invariants/INDEPENDENT_REVIEW.md)
  - [Phase 03 Reconciliation](03-state-machines-invariants/RECONCILIATION.md)
  - [Phase 03 Gate Checklist](03-state-machines-invariants/GATE_CHECKLIST.md)
  - [Phase 04 handoff](03-state-machines-invariants/PHASE04_HANDOFF.md)
  - [Cross-machine sequences](03-state-machines-invariants/CROSS_MACHINE_SEQUENCES.md)
  - [Concurrency and interlock](03-state-machines-invariants/CONCURRENCY_AND_INTERLOCK.md)
  - [Authorization and separation of duties](03-state-machines-invariants/AUTHORIZATION_SOD.md)
  - [APR-005 Checkpoint Procedure](03-state-machines-invariants/CHECKPOINT_APR-005.md)
- [04 — Database Architecture](04-database-architecture/README.md)
  - [Logical model](04-database-architecture/LOGICAL_MODEL.md)
  - [Posting kernel and alternatives](04-database-architecture/POSTING_KERNEL.md)
  - [Transaction and idempotency](04-database-architecture/TRANSACTION_AND_IDEMPOTENCY.md)
  - [Genealogy projection](04-database-architecture/GENEALOGY_PROJECTION.md)
  - [Logical attribute catalogue](04-database-architecture/LOGICAL_ATTRIBUTE_CATALOGUE.md)
  - [Retention, migration, and opening stock](04-database-architecture/RETENTION_MIGRATION_OPENING_STOCK.md)
  - [Invariant enforcement assignment](04-database-architecture/ENFORCEMENT_ASSIGNMENT.md)
  - [Phase 04 Self-Check](04-database-architecture/SELF_CHECK.md)
  - [Phase 04 Independent Review](04-database-architecture/INDEPENDENT_REVIEW.md)
  - [Phase 04 Reconciliation](04-database-architecture/RECONCILIATION.md)
  - [Phase 04 Gate Checklist](04-database-architecture/GATE_CHECKLIST.md)
  - [Phase 05 handoff](04-database-architecture/PHASE05_HANDOFF.md)
  - [APR-006 Checkpoint Procedure](04-database-architecture/CHECKPOINT_APR-006.md)
- [05 — Application & API Architecture](05-application-api-architecture/README.md)
  - [Command catalogue](05-application-api-architecture/COMMAND_CATALOGUE.md)
  - [Query catalogue](05-application-api-architecture/QUERY_CATALOGUE.md)
  - [Module dependency map](05-application-api-architecture/MODULE_DEPENDENCY_MAP.md)
  - [Orchestration and idempotency](05-application-api-architecture/ORCHESTRATION.md)
  - [API envelope and error-shape sketch](05-application-api-architecture/API_ENVELOPE.md)
  - [Background work and real-time labels](05-application-api-architecture/BACKGROUND_AND_REALTIME.md)
  - [Phase 05 Self-Check](05-application-api-architecture/SELF_CHECK.md)
  - [Phase 05 Independent Review](05-application-api-architecture/INDEPENDENT_REVIEW.md)
  - [Phase 05 Reconciliation](05-application-api-architecture/RECONCILIATION.md)
  - [Phase 05 Gate Checklist](05-application-api-architecture/GATE_CHECKLIST.md)
  - [Phase 06 handoff](05-application-api-architecture/PHASE06_HANDOFF.md)
  - [APR-007 Checkpoint Procedure](05-application-api-architecture/CHECKPOINT_APR-007.md)
- [06 — Security, RBAC & Audit](06-security-rbac-audit/README.md)
  - [Threat model and trust boundaries](06-security-rbac-audit/THREAT_MODEL.md)
  - [Role permission and scope matrix](06-security-rbac-audit/ROLE_PERMISSION_MATRIX.md)
  - [Customer isolation policy](06-security-rbac-audit/CUSTOMER_ISOLATION.md)
  - [Session and identity policy labels](06-security-rbac-audit/SESSION_AND_IDENTITY.md)
  - [Audit and evidence taxonomy](06-security-rbac-audit/AUDIT_TAXONOMY.md)
  - [Security verification catalogue](06-security-rbac-audit/SECURITY_VERIFICATION.md)
  - [Phase 06 Self-Check](06-security-rbac-audit/SELF_CHECK.md)
  - [Phase 06 Independent Review](06-security-rbac-audit/INDEPENDENT_REVIEW.md)
  - [Phase 06 Reconciliation](06-security-rbac-audit/RECONCILIATION.md)
  - [Phase 06 Gate Checklist](06-security-rbac-audit/GATE_CHECKLIST.md)
  - [Phase 07 handoff](06-security-rbac-audit/PHASE07_HANDOFF.md)
  - [APR-008 Checkpoint Procedure](06-security-rbac-audit/CHECKPOINT_APR-008.md)
- [07 — Testing & Quality Architecture](07-testing-quality-architecture/README.md)
  - [Test strategy and levels](07-testing-quality-architecture/TEST_STRATEGY.md)
  - [Verification trace](07-testing-quality-architecture/VERIFICATION_TRACE.md)
  - [Scenario catalogue](07-testing-quality-architecture/SCENARIO_CATALOGUE.md)
  - [Property and kernel intents](07-testing-quality-architecture/PROPERTY_AND_KERNEL_INTENTS.md)
  - [NFR, recovery, and UAT intents](07-testing-quality-architecture/NFR_AND_UAT.md)
  - [Quality gates and evidence](07-testing-quality-architecture/QUALITY_GATES.md)
  - [Phase 07 Self-Check](07-testing-quality-architecture/SELF_CHECK.md)
  - [Phase 07 Independent Review](07-testing-quality-architecture/INDEPENDENT_REVIEW.md)
  - [Phase 07 Reconciliation](07-testing-quality-architecture/RECONCILIATION.md)
  - [Phase 07 Gate Checklist](07-testing-quality-architecture/GATE_CHECKLIST.md)
  - [Phase 08 handoff](07-testing-quality-architecture/PHASE08_HANDOFF.md)
  - [APR-009 Checkpoint Procedure](07-testing-quality-architecture/CHECKPOINT_APR-009.md)
- [08 — Integration & Deployment](08-integration-deployment/README.md)
  - [Integration catalogue and adapter contracts](08-integration-deployment/INTEGRATION_CATALOGUE.md)
  - [External system boundaries](08-integration-deployment/EXTERNAL_BOUNDARIES.md)
  - [Deployment topology and environment labels](08-integration-deployment/DEPLOYMENT_TOPOLOGY.md)
  - [Observability kinds](08-integration-deployment/OBSERVABILITY.md)
  - [Backup, restore, and recovery labels](08-integration-deployment/BACKUP_AND_RECOVERY.md)
  - [Operational runbook catalogue](08-integration-deployment/RUNBOOK_CATALOGUE.md)
  - [Phase 08 Self-Check](08-integration-deployment/SELF_CHECK.md)
  - [Phase 08 Independent Review](08-integration-deployment/INDEPENDENT_REVIEW.md)
  - [Phase 08 Reconciliation](08-integration-deployment/RECONCILIATION.md)
  - [Phase 08 Gate Checklist](08-integration-deployment/GATE_CHECKLIST.md)
  - [Phase 09 handoff](08-integration-deployment/PHASE09_HANDOFF.md)
  - [APR-010 Checkpoint Procedure](08-integration-deployment/CHECKPOINT_APR-010.md)
- [09 — Repository & Documentation](09-repository-documentation/README.md)
  - [Future repository layout](09-repository-documentation/REPOSITORY_LAYOUT.md)
  - [Dependency and import rules](09-repository-documentation/DEPENDENCY_AND_IMPORT_RULES.md)
  - [Branching, review, and release labels](09-repository-documentation/BRANCHING_AND_RELEASE.md)
  - [Documentation ownership](09-repository-documentation/DOCUMENTATION_OWNERSHIP.md)
  - [Generated versus authored artifacts](09-repository-documentation/GENERATED_VS_AUTHORED.md)
  - [Architecture conformance-check labels](09-repository-documentation/CONFORMANCE_CHECKS.md)
  - [Phase 10 handoff](09-repository-documentation/PHASE10_HANDOFF.md)
  - [Phase 09 Self-Check](09-repository-documentation/SELF_CHECK.md)
  - [Phase 09 Independent Review](09-repository-documentation/INDEPENDENT_REVIEW.md)
  - [Phase 09 Reconciliation](09-repository-documentation/RECONCILIATION.md)
  - [Phase 09 Gate Checklist](09-repository-documentation/GATE_CHECKLIST.md)
  - [APR-011 Checkpoint Procedure](09-repository-documentation/CHECKPOINT_APR-011.md)
- [10 — AI/Cursor Development Architecture](10-ai-cursor-development/README.md)
  - [Agent authority and escalation](10-ai-cursor-development/AGENT_AUTHORITY.md)
  - [Rule and skill catalogue](10-ai-cursor-development/RULE_AND_SKILL_CATALOGUE.md)
  - [Implementation-prompt standards](10-ai-cursor-development/IMPLEMENTATION_PROMPT_STANDARDS.md)
  - [Human and independent review](10-ai-cursor-development/HUMAN_AND_INDEPENDENT_REVIEW.md)
  - [Tool, MCP, hook, and safety labels](10-ai-cursor-development/TOOL_MCP_HOOK_SAFETY.md)
  - [Generated-code acceptance](10-ai-cursor-development/GENERATED_CODE_ACCEPTANCE.md)
  - [Phase 10 Self-Check](10-ai-cursor-development/SELF_CHECK.md)
  - [Phase 10 Independent Review](10-ai-cursor-development/INDEPENDENT_REVIEW.md)
  - [Phase 10 Reconciliation](10-ai-cursor-development/RECONCILIATION.md)
  - [Phase 10 Gate Checklist](10-ai-cursor-development/GATE_CHECKLIST.md)
  - [Phase 11 handoff](10-ai-cursor-development/PHASE11_HANDOFF.md)
  - [APR-012 Checkpoint Procedure](10-ai-cursor-development/CHECKPOINT_APR-012.md)
- [11 — Architecture Validation](11-architecture-validation/README.md)
  - [Independent integrated review](11-architecture-validation/INTEGRATED_REVIEW.md)
  - [Requirements and traceability coverage](11-architecture-validation/TRACEABILITY_COVERAGE.md)
  - [End-to-end and exceptional-flow walkthroughs](11-architecture-validation/WALKTHROUGHS.md)
  - [Cross-domain contradiction and dependency analysis](11-architecture-validation/CROSS_DOMAIN.md)
  - [Risk, operability, security, and small-team feasibility](11-architecture-validation/RISK_OPERABILITY.md)
  - [Corrective-action and reapproval record](11-architecture-validation/CORRECTIVE_ACTIONS.md)
  - [Phase 11 Self-Check](11-architecture-validation/SELF_CHECK.md)
  - [Phase 11 Independent Review](11-architecture-validation/INDEPENDENT_REVIEW.md)
  - [Phase 11 Reconciliation](11-architecture-validation/RECONCILIATION.md)
  - [Phase 11 Gate Checklist](11-architecture-validation/GATE_CHECKLIST.md)
  - [Phase 12 handoff](11-architecture-validation/PHASE12_HANDOFF.md)
  - [APR-013 Checkpoint Procedure](11-architecture-validation/CHECKPOINT_APR-013.md)
- [12 — Implementation Planning](12-implementation-planning/README.md)
  - [ERP current state and next-step assessment — 2026-10-25](12-implementation-planning/ERP_CURRENT_STATE_AND_NEXT_STEP.md)
  - [Implementation readiness checklist](12-implementation-planning/IMPLEMENTATION_READINESS.md)
  - [Professional capability development workflow](12-implementation-planning/DEVELOPMENT_WORKFLOW.md)
  - [SLICE-ENVELOPE implementation and executed acceptance](12-implementation-planning/SLICE_ENVELOPE_IMPLEMENTATION_REPORT.md)
  - [Roadmap and vertical slices](12-implementation-planning/ROADMAP_AND_SLICES.md)
  - [Work items linked to approved IDs](12-implementation-planning/WORK_ITEMS.md)
  - [Authorized spike kinds and acceptance labels](12-implementation-planning/SPIKES_AND_ACCEPTANCE.md)
  - [Cutover, training, rollout, and support labels](12-implementation-planning/CUTOVER_TRAINING_ROLLOUT.md)
  - [Implementation-authorization record (labels only)](12-implementation-planning/AUTHORIZATION_RECORD.md)
  - [Phase 12 Self-Check](12-implementation-planning/SELF_CHECK.md)
  - [Phase 12 Independent Review](12-implementation-planning/INDEPENDENT_REVIEW.md)
  - [Phase 12 Reconciliation](12-implementation-planning/RECONCILIATION.md)
  - [Phase 12 Gate Checklist](12-implementation-planning/GATE_CHECKLIST.md)
  - [APR-014 Checkpoint Procedure](12-implementation-planning/CHECKPOINT_APR-014.md)

## Status policy

This index links artifacts but does not redefine their content or status.
Artifact frontmatter and [CURRENT_PHASE.md](00-governance/CURRENT_PHASE.md) are
authoritative.

APR-002 approved the seed index. APR-003 approved the Phase 01 navigation
additions. APR-004 approved Phase 02. CHK-0003 records the checkpoint at
`ec3c210a83a0d8f163bbbb6fadc1e4a28b8bf8db`. APR-005 approved Phase 03.
CHK-0006 records the freeze at
`bef6b6464baaf62ac8d3db9f9b7fa835ad04ec6c`. APR-006 approved Phase 04 at `2026-09-06T19:42:00+03:30`, including
ASM-017. CHK-0004 records the checkpoint at
`87f9f10442d58fbd224dce09f46c862eb8707e8f`. APR-007 approved Phase 05
at `2026-09-06T20:31:00+03:30`, including ASM-018. CHK-0005 records the
checkpoint at `00b30a3064027fd0584c35c5f479b04d087614a6`. APR-008
approved Phase 06 at `2026-09-06T22:59:00+03:30`, including ASM-019.
CHK-0007 records the checkpoint at
`167353573840ef22d23049b864636d7383c61911`. APR-009 approved Phase 07
at `2026-09-06T23:44:00+03:30`, including ASM-020. CHK-0008 records the
checkpoint at `29921d69e10bf6704966a08ff927d9e6ae9c0bd3`. APR-010 approved
Phase 08 at `2026-09-07T01:28:00+03:30`, including ASM-021. CHK-0009
records the checkpoint at `751035d2359abb5bd99a1b8a254715b2a5c937ae`.
APR-011 approved Phase 09 at `2026-09-07T21:17:00+03:30`, including
ASM-022. CHK-0010 records the checkpoint at
`81aef0e7bc217cf5172b1f64edf13848b6242bb2`. APR-012 approved Phase 10 at `2026-09-07T21:52:00+03:30`, including
ASM-023. CHK-0011 records the checkpoint at
`1d581c4357a784f3170bd42349a47c1b38bde1e6`. APR-013 approved Phase 11 at `2026-09-07T22:19:00+03:30`, including
ASM-024. CHK-0012 records the checkpoint at
`57062e96c91b6eff52f233aaf3a0df65a81e9da4`. APR-014 approved Phase 12 at `2026-09-07T23:16:00+03:30`, including
ASM-025. CHK-0013 records the checkpoint at
`a6b893095af7c9d14f342371fb6e4ef9c6d833df`. There is no Phase 13.
Phase 12 approval is not an implementation unlock. Team answers were
recorded `2026-09-15`. Workshop execution remains blocked by OQ-019
names. These are historical structure-checkpoint statements.

Historical IPS Owner decision: [APR-020](00-governance/approved-baselines/APR-020-ips-scope.md)
authorizes SLICE-IPS after accepted foundation and Identity. Approved architecture
baseline remains APR-018/e80a04b15ddf93451cc79ccf81722f564912596d; then-current
gate/local unlock matched APR-020. See [kernel plan](12-implementation-planning/SLICE_IPS_IMPLEMENTATION_PLAN.md),
[delivery](12-implementation-planning/SLICE_IPS_IMPLEMENTATION_STATUS.md) and
[ADR-0015](00-governance/adrs/ADR-0015-inventory-posting-kernel.md).
No next slice, remote push or deployment is begun.

## Accepted receipt increment — 2026-10-08

- [Owner manual-receiving policy/scope](00-governance/approved-baselines/APR-021-receipt-increment-scope.md)
- [ADR-0016 atomic manual receipt](00-governance/adrs/ADR-0016-manual-goods-receipt.md)
- [Receipt bounded plan](12-implementation-planning/SLICE_PURCHASE_RECEIPT_PLAN.md)
- [Actual receipt implementation](12-implementation-planning/SLICE_PURCHASE_RECEIPT_IMPLEMENTATION_STATUS.md)
- [Independent receipt review closure](12-implementation-planning/SLICE_PURCHASE_RECEIPT_REVIEW.md)

## Accepted Sales demand/confirmation increment — 2026-10-08

Receipt a7bf877a85ea9705a506695283c9d77f89a01608 is accepted/pushed; current
scope follows the Owner's standing backlog delegation. No new business policy implied.

- [Current scoped authority](00-governance/approved-baselines/APR-022-sales-demand-scope.md)
- [ADR-0017 non-monetary demand/confirmation](00-governance/adrs/ADR-0017-sales-demand-confirmation.md)
- [Sales bounded plan/DoD](12-implementation-planning/SLICE_STOCK_DEMAND_PLAN.md)
- [Actual Sales implementation](12-implementation-planning/SLICE_STOCK_DEMAND_IMPLEMENTATION_STATUS.md)
- [Independent review closure](12-implementation-planning/SLICE_STOCK_DEMAND_REVIEW.md)

This demand increment alone did not reserve/ship stock or introduce commercial amounts. See current reservation increment below.

## Delivered reservation increment — 2026-10-08

Owner confirms Sales280aa8b4918e05cf091daff4b7b06306b6f7ebc6 pushed and explicitly authorizes reservation.

- [APR-023 authority](00-governance/approved-baselines/APR-023-reservation-increment-scope.md)
- [ADR-0018 request/activation](00-governance/adrs/ADR-0018-inventory-reservation-activation.md)
- [Plan/DoD](12-implementation-planning/SLICE_STOCK_RESERVATION_PLAN.md)
- [Actual implementation](12-implementation-planning/SLICE_STOCK_RESERVATION_IMPLEMENTATION_STATUS.md)
- [Independent review](12-implementation-planning/SLICE_STOCK_RESERVATION_REVIEW.md)

That reservation increment did not ship/consume stock or implement commercial amounts. The separately authorized shipment increment below extends the consumed lifecycle.

## Current shipment increment — 2026-10-09

- [Owner normal-shipment policy/scope](00-governance/approved-baselines/APR-024-shipment-increment-scope.md)
- [ADR-0019 normal stock dispatch](00-governance/adrs/ADR-0019-normal-stock-dispatch.md)
- [Bounded shipment plan](12-implementation-planning/SLICE_STOCK_SHIPMENT_PLAN.md)
- [Shipment implementation](12-implementation-planning/SLICE_STOCK_SHIPMENT_IMPLEMENTATION_STATUS.md)
- [Independent shipment review](12-implementation-planning/SLICE_STOCK_SHIPMENT_REVIEW.md)

## Current production scope — 2026-10-09

Owner confirms accepted shipment40630e02 pushed and authorizes SLICE-MAKE.

- [Actual scope authority](00-governance/approved-baselines/APR-025-production-scope.md)
- [Bounded production plan, prerequisites and DoD](12-implementation-planning/SLICE_MAKE_PLAN.md)

These planning records grant no acceptance by themselves. Actual Owner policy resolves bounded prerequisites; implemented code, limitations and executed evidence are recorded in the production delivery page below.

Current Owner production policy update (2026-10-09): the bounded SLICE-MAKE consumption, WIP/final, exact mass-balance and authenticated managerial disposition prerequisites above are resolved by the actual [Owner decision](00-governance/approved-baselines/APR-025-production-scope.md). SLICE-MAKE final e5997f506c753bc73426128a88558d9c633e7f88 is Owner-accepted and confirmed pushed. Earlier pending preparation text is historical. OQ-003/OQ-009 stay treating for unrelated branches.

SLICE-MAKE actual delivery: [implementation status](12-implementation-planning/SLICE_MAKE_IMPLEMENTATION_STATUS.md), [ADR-0020](00-governance/adrs/ADR-0020-atomic-routed-production.md). Owner policy: APR-025; unrelated OQs remain open.

## Current Genealogy Projection and Trace — 2026-10-10

- [Owner scope](00-governance/approved-baselines/APR-026-genealogy-trace-scope.md)
- [Plan/Definition of Done](12-implementation-planning/GENEALOGY_TRACE_PLAN.md)
- [Actual implementation and acceptance](12-implementation-planning/GENEALOGY_TRACE_IMPLEMENTATION_STATUS.md)

## Current purchasing record-and-evidence increment — 2026-10-10

- [Owner scope](00-governance/approved-baselines/APR-027-purchasing-evidence-scope.md)
- [Plan/Definition of Done](12-implementation-planning/SLICE_PURCHASE_PLAN.md)
- [Actual implementation and acceptance](12-implementation-planning/SLICE_PURCHASE_IMPLEMENTATION_STATUS.md)
