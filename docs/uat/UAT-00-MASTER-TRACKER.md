# UAT master tracker

UAT-17 final weighing is **SCOPED OWNER ACCEPTED; unrestricted BLOCKED**: the
implementation adds an explicit Production Manager fulfillment declaration, production-backed
weighing and independently entered line weights to the packed-stock path. A new
Sales-owned per-line supply assignment supports mixed readiness, with focused
PostgreSQL and Sales Chromium evidence. The eight baseline Production unit
failures have been corrected, the directly affected 63-case unit run passes, and
the deterministic mixed weighing/unpack race passes. Two historical boundary
findings were corrected, and the Owner-authorized, source-pinned test-only
exception resolves the third; the boundary check passes. Scoped Owner acceptance
is recorded for the verified scope; the documented business, verification and
earlier UAT limitations remain in force.
See [UAT-17](UAT-17-FINAL-WEIGHING.md) for evidence and limits.
Prior blockers and UAT-22/UAT-23 carry-forwards remain in force.

UAT-16's bounded correction is **OWNER ACCEPTED within the verified scope**.
Forward migration 0042 adds explicit opening custody and independent internal
conversion instructions without fictitious customer Production Orders. Individual
measured sheets, per-coil sequences, classification, sole-IPS atomic posting,
Warehouse/Sales discovery, allocation and parent genealogy passed focused
PostgreSQL and actual manager/operator Chromium verification. The five older
production fixtures were corrected and passed. Full static gates retain the
documented baseline lint/boundary failures; unrestricted acceptance remains blocked.
See [UAT-16 delivery and evidence](UAT-16-COIL-TO-SHEET.md).
The Owner accepts the successful UAT-16 development deployment within its recorded
verification scope. The deployment applied 0042 after a readable backup;
all 42 migration checksums, focused runtime privileges, HTTP readiness and manager,
operator, Inventory and Sales workspace smoke checks passed. The original tested
CRLF file was not retained for independent byte comparison; the committed LF bytes
were verified and exercised in isolated PostgreSQL. See the [deployment record](UAT-16-COIL-TO-SHEET.md#development-deployment--2026-12-28).
Prior UAT-06–08 and unrestricted UAT-09–15 limitations remain in force; carry
broader traceability and security to UAT-22 and UAT-23.

UAT-15 is **OWNER ACCEPTED within the verified scope**, with unrestricted acceptance
**BLOCKED**. The repaired Inventory discovery regression passed 32/32; approved
pre-report discrepancy/correction and paginated manager queue checks passed.
Execution-specific browser synchronization passed normal and delayed-response
runs, and final independent review found no blocking code findings within scope.
Factory order-code identity and accepted-report/posted-stock correction remain
business decisions. See [UAT-15](UAT-15-RESIDUAL-AND-SCRAP.md). UAT-06–08 and
unrestricted UAT-09–14 limitations remain unchanged.

UAT-14 remains **BLOCKED** for unrestricted acceptance. The confirmed stale
blocked-report command defect is corrected locally and verified in focused
isolated PostgreSQL and Chromium tests; the Owner accepted that correction within
its verified scope. The accepted checkout was restarted in development; all 39
migration checksums matched, HTTP readiness and a minimal Chromium Production
Manager workspace smoke passed. The Owner accepted this deployment and the
verified integration-runner registration within their documented scope. The
committed regression is registered once; the successful suite was not repeated.
Production stop/cancel capabilities, factory procedures and the documented
verification limits remain unresolved. See
[UAT-14](UAT-14-PRODUCTION-MANAGEMENT-EXCEPTIONS.md). UAT-06–08 and all prior
limitations remain in force. Carry residual/scrap to UAT-15, coil-to-sheet to
UAT-16, traceability to UAT-22 and comprehensive security/performance to UAT-23.

The Owner accepted the [UAT-13 Angle Cutting assessment](UAT-13-ANGLE-CUTTING.md)
within its documented scope and authorized UAT-14. The station-agnostic workflow evidence is
reused; complete order-code traceability and factory-specific requirements remain
open, and unrestricted UAT-13 remains blocked. Carry traceability of cut pieces
and associated order scrap to UAT-15 and UAT-22 as applicable, without closing
it in UAT-13. Existing UAT and independent-review limitations remain in force.

UAT-11B station-agnostic correction is **OWNER ACCEPTED within its verified scope**;
unrestricted UAT-11B is not a PASS. Development deployment applied migration 0039
and verified all 39 checksums, focused privileges, readiness and role workspaces.
Isolated checks passed complete repeat demo provisioning and the manager browser
route editor; the resulting route also passed the manager queue and explicit
dispatch through the application harness. The backup, evidence and limits are in
the deployment record.
See [UAT-11B](UAT-11B-STATION-AGNOSTIC.md). Its shared workflow evidence may inform
later station suites but does not pass them or remove their outstanding assertions.
All pre-existing UAT limitations below remain in force.

The Owner accepted the verified UAT-12 guillotine workflow within its documented
scope and authorized UAT-13. Unrestricted UAT-12 remains **BLOCKED** by remaining
factory requirements, coverage and independent-review gaps. Machine-capacity
configuration is outside project scope and is not a defect or acceptance blocker;
do not initiate UAT-12A. See [UAT-12](UAT-12-GUILLOTINE.md). UAT-06–08 and the
recorded UAT-09 through UAT-11A limitations remain unchanged.

The Owner accepted the verified UAT-11 Punch workflow within its documented scope
and authorized progression to UAT-12.
Unrestricted UAT-11 remains blocked by the Punch-specific factory requirements,
boundary coverage and independent-review limitations in the [assessment](UAT-11-PUNCH.md#scoped-assessment-after-deployment--2026-12-26).
Carry comprehensive station-catalog performance, cursor/session security and
broader reliability coverage into UAT-23 while retaining suite-level limitations.

UAT-11 remains **BLOCKED** for unrestricted acceptance. The Owner accepted UAT-11A
for its scoped architectural checkpoint, with isolated evidence
for measured completion into the manager queue and explicit dispatch. Development
deployment applied migration 0038, verified all 38 checksums and focused runtime
privileges, and passed the station configuration and assignment smoke. An isolated
fresh initialization without mandatory demo fixtures and the supported initial
administrator bootstrap also passed. Operation-specific UI requirements will be
evaluated in their respective UAT suites. This is not an unrestricted UAT-11A pass. See
[UAT-11](UAT-11-PUNCH.md) and the [UAT-11A execution record](UAT-11A-EXECUTION-PLAN.md).
UAT-06–08 remain blocked and the UAT-09 and UAT-10 limitations are unchanged.

UAT-10 development redeployment on 2026-12-26 completed after correcting the demo
seed's organizational staff grants. The Owner accepted the corrected provisioning
and redeployment within the verified scope. All 37 checksums match; 14 credential-file
entries match their configuration and stored hashes. HTTP readiness and actual
Chromium administrator login, Production Manager PUNCH assignment and automatic
operator entry passed. The development app runs at `http://127.0.0.1:56310/`.
Unrestricted UAT-10 remains **BLOCKED** by the recorded independent-review and
verification limitations. See [deployment evidence](UAT-10-GENERAL-OPERATOR.md#development-redeployment--2026-12-26).

Historical first UAT-10 development redeployment attempt was **BLOCKED**: a readable pre-reset
backup was created and the authorized reset applied all 37 checksum-verified
migrations, but existing demo provisioning failed on the 0035 staff organization
grant constraint. Zero demo accounts were created in that attempt; initialization
was incomplete and the application stopped. Login, station assignment and operator
entry were subsequently verified as described above. The prior in-progress operation was removed. Focused runtime privilege
checks passed. See [UAT-10 deployment results](UAT-10-GENERAL-OPERATOR.md#development-redeployment-attempt--2026-12-26).

Historical UAT-10 deployment preflight: the Owner declared current development database
contents disposable. Read-only inspection found one in-progress PUNCH operation
that prevents initial station responsibility, while migration history through
0036 matched. Backup and cleanup were then outstanding; 0037 was
not applied at that time. See [UAT-10](UAT-10-GENERAL-OPERATOR.md#historical-development-preflight--revised-owner-data-policy).

UAT-10 remains **BLOCKED** for unrestricted acceptance. The Owner accepted the
station responsibility implementation within its verified scope, and focused
isolated verification completed: seven PostgreSQL cases across the
affected runs, UI tests with an affected-case rerun, and actual Chromium completion
to the manager queue without auto-dispatch. Migration 0037 is now applied to the
rebuilt development database and focused deployment verification passed. Independent
engineering/security/database/QA review was unavailable (agent usage limit).
Disposable historical tasks require no recovery mechanism. Employee-specific task
assignment is not required. See [UAT-10](UAT-10-GENERAL-OPERATOR.md) for precise
run results, preserved historical evidence and remaining limits. UAT-06–08 remain blocked.

UAT-09 is **BLOCKED**: focused tests reproduced premature coordination referral
and successive station execution without manager referral; the Owner accepted the
dispatch correction within its verified scope, not unrestricted UAT-09. Remaining isolation
and lifecycle coverage also remains open. Focused Planning tests
and Chromium evidence, including corrected organizational-scope test expectations,
are in [UAT-09](UAT-09-PRODUCTION-PLANNING.md). UAT-06–08 remain blocked.
The Owner confirmed task-specific manager dispatch for independent parallel paths.
Existing parallel material-custody regression passed, but the dispatch gate and
actionable queue correction is accepted within the verified scope; the Owner-approved
manager resumption record is implemented and tested against simulated in-progress
state. An isolated reconstructed pre-0036 upgrade and a legacy owner-command
queue test passed; a genuine old installation upgrade remains unverified.
UAT-23 carries forward installation-isolation and trusted-runtime authentication
checks. Maximum-page performance benchmarking is deferred.

UAT-08 is **BLOCKED**, with partial isolated PostgreSQL evidence: 12 targeted
reservation/allocation cases and one operator/traceability case passed. The Owner
accepted the partial evidence and test-maintenance scope only. Full specification
compatibility and remaining isolation/authorization boundaries
are not established. Follow-up checks passed operator denials, unissued release,
no physical consumption and foreign material reference denials; reservation
isolation past the eligibility guard remains unproven. UAT-06 and UAT-07 dependencies remain blocked. See
[UAT-08](UAT-08-MATERIAL-ALLOCATION.md).

UAT-23 carry-forward: verify reservation installation isolation beyond the
eligibility guard; this gap also remains open in UAT-08.

UAT-07 is **BLOCKED**: commercial order amendment and cancellation are not
implemented and factory authority and downstream effects remain unresolved.
The Owner accepted the corrective test-maintenance scope only.
Focused draft-registration and immutable-history safeguards were checked on
isolated PostgreSQL; an obsolete staff-scope test expectation was corrected and
the affected case passed. See [UAT-07](UAT-07-ORDER-CHANGE-CANCELLATION.md).
UAT-06 remains blocked; unfulfilled-remainder closure depends on that capability.

UAT-06 is **BLOCKED**, not accepted: the unfulfilled-demand lifecycle and
authoritative report are not implemented; related procedure/authority remains
unresolved. The Owner accepted the corrective maintenance scope only. The
corrected Sales authorization case passed in isolated PostgreSQL;
the earlier full run passed 22 and failed 1 during ACT-CUST fixture setup.
The corrected administrator label and projection passed isolated Chromium smoke
verification. Independent database and QA review of the correction found no
blocking issue; the former legacy customer-session denial remains unexercised.
See [UAT-06](UAT-06-UNFULFILLED-DEMAND.md). Historical
statements below that UAT-06 was not started describe earlier checkpoints.

MAN-03.02 is Owner-accepted: 8/8 final manual checks passed. This manual
acceptance is separate from successful isolated Chromium verification;
independent engineering review remains pending. The cause of the original
observed read failure remains unconfirmed, and authoritative whole-order
received/remaining totals remain unavailable. UAT-PO-001 remains reserved.
The Owner confirmed sidebar displacement and clipped order
details were screenshot artifacts; these accepted areas were not retested.
Focused isolated Chromium verification passed metric cards, date isolation,
keyboard tabs, empty history, ordered quantity and stale receiving responses.
Independent review was unavailable due to reviewer usage limits and remains
pending. Whole-order received/remaining totals remain unavailable; UAT-PO-001
and all deferred cross-module verification remain open.

MAN-03.02 lookup follow-up: read failures now have
read-specific feedback; isolated tests cover paginated discrepancy data and
retry. Whole-order receiving totals remain unavailable across separate snapshots.
UAT-PO-001 remains reserved for subsequent cross-module manual UAT.

MAN-03.01A–C is Owner-accepted with 24/24 final manual checks: purchase-order
UI, shared Jalali calendar standard, order-line management and exact ordered-weight
summaries. MAN-02.02E catalogue selection and independent-line behavior were
demonstrated; remaining unverified assertions stay open. Outstanding work includes
MAN-02.02F cross-module catalogue verification, case/whitespace normalization
policy, optional date clearing in applicable evidence forms, and invoice and
procurement business-workflow UAT. Earlier calendar convention blockers were
resolved by the Owner's limited-range MAN-03.01C decision.

MAN-03.01C supersedes the earlier full-range calendar convention question: the
Owner approved restricting UI selections to the verified Jalali 1206–1498
profile while preserving backend ranges and historical values. The five identified
editable fields use the shared picker; focused evidence and limitations are in the
workspace architecture record. Owner acceptance remains pending. MAN-02.02E
remains pending full manual acceptance.

The Owner confirmed MAN-02.02B 13/13, MAN-02.02C 9/9 and MAN-02.02D 6/6.
Catalogue availability was observed for MAN-02.02E; full manual acceptance is
pending. Deferred catalogue issues remain open.

The Owner accepted the MAN-02.02A redesigned shared catalogues UI. Catalogue
business functionality remains subject to manual UAT.

The Owner accepted MAN-02.01A–B with 12/12 final manual UI checks passed.
Procurement business workflows remain subject to manual UAT; outstanding issues
and deferred requirements are unchanged.

## Owner manual administrator round

The Owner confirmed MAN-01.09 internal supervision UI 12/12, MAN-01.10 manual
UI access restrictions 7/7, MAN-01.11 current administrative audit scope 15/15,
MAN-01.12 current functionality 12/12, MAN-01.13 13/13, and MAN-01.14 15/15.
An actual administrator password change was not performed. The current review
round is concluded; operational data and audit verification remain deferred until
the relevant modules have been exercised with test data. Operational backup and
recovery remain deferred. These results do not accept those deferred obligations.

## Owner manual MAN-01.08 acceptance

The Owner confirmed MAN-01.08 accepted with 50/50 manual checks passed
(8 + 16 + 16 + 10). These are Owner-reported manual results. Password recovery
remains operationally deferred to UAT-23.

MAN-01.09A dashboard/sidebar refinements are accepted by the Owner: all 8/8
manual UI checks passed. Separately, isolated Chrome 159 checked desktop and 375px
layouts, five KPI cells, login table, all 18 destinations, active group expansion
and independent desktop sidebar scrolling. Evidence:
`artifacts/tests/man01-verification/1797153539918-browser/browser.log`.

## Owner manual MAN-01.07 acceptance

MAN-01.07 account state management is accepted: 49/49 manual checks passed
(UI 8/8, deactivation/activation 14/14, locking/unlocking 15/15, combined
states and administrator UI protections 12/12). UI protection checks are
distinct from existing server-side verification; see the [acceptance record](manual/MAN-01.07-ACCOUNT-STATE-ACCEPTANCE.md).

## Owner manual MAN-01.06 acceptance

MAN-01.06A–D: accepted by the Owner, 55/55 manual checks (UI 9/9, role
management 14/14, stations 12/12, effective access/revocation/refresh/direct
navigation 20/20). MAN-01-BUG-003 passed Owner retesting and is closed. Automated
verification remains separately documented in the [MAN-01.06 report](manual/MAN-01.06A-SINGLE-ROLE-ARCHITECTURE.md).
The Owner previously confirmed MAN-01.04 manual checks 30/30 and MAN-01.05
profile editing 12/12 and details design; these do not by themselves imply
acceptance of every earlier portal capability. MAN-01-BUG-002, backup ACL audit
and production-grade recovery remain deferred. Production workflow manual UAT
remains outstanding; UAT-06 remains not started. MAN-01.06 development work
was checkpointed in commit `2290ae6`.

Reviewer acceptance is separate from execution status.

MAN-UAT-01 scope extension: [MAN-01-FR-001 Administrator Portal](manual/MAN-01-FR-001-ADMINISTRATOR-PORTAL.md)
is implemented with targeted verification complete; manual acceptance is pending.
Existing UAT-01–05 execution/acceptance evidence below is retained as historical
evidence. UAT-06 remains NOT STARTED.

UAT-23 / production prerequisite: verify operational backup provider, history,
manual/bounded schedule, failure notifications and authorized recovery once approved.
Verify independent custodian designation/provisioning, identity verification,
exclusive single-use expiring code delivery, employee-set passwords and recovery
session revocation before enabling activation/recovery. Both remain explicitly
unavailable in this portal delivery; no test tooling is exposed.

| Suite | Execution | Reviewer acceptance |
| --- | --- | --- |
| 01 Access Management | PASS | ACCEPTED |
| 02 Master Data | PASS | ACCEPTED |
| 03 Procurement | PASS | ACCEPTED |
| 04 Inventory | PASS | ACCEPTED |
| 05 Sales Order | PASS | ACCEPTED (reviewer; no manual UAT acceptance implied) |
| 06 Unfulfilled Demand | BLOCKED | PENDING |
| 07 Order Change and Cancellation | BLOCKED | PENDING |
| 08 Material Allocation | BLOCKED | PENDING |
| 09 Production Planning | BLOCKED | PENDING |
| 10 General Operator | BLOCKED | PENDING |
| 11 Punch | SCOPED OWNER ACCEPTED; unrestricted BLOCKED | SCOPED ACCEPTED |
| 12 Guillotine | SCOPED OWNER ACCEPTED; unrestricted BLOCKED | SCOPED ACCEPTED |
| 13 Angle Cutting | SCOPED OWNER ACCEPTED; unrestricted BLOCKED | SCOPED ACCEPTED |
| 14 Production Management and Exceptions | BLOCKED | SCOPED CORRECTION ACCEPTED; unrestricted PENDING |
| 15 Residual and Scrap | SCOPED OWNER ACCEPTED; unrestricted BLOCKED | SCOPED ACCEPTED |
| 16 Coil to Sheet Conversion | SCOPED OWNER ACCEPTED; unrestricted BLOCKED | SCOPED ACCEPTED |
| 17 Final Weighing | SCOPED OWNER ACCEPTED; unrestricted BLOCKED | SCOPED ACCEPTED |
| 18 Shipping and Delivery | NOT STARTED | PENDING |
| 19 Invoicing | NOT STARTED | PENDING |
| 20 Finance | NOT STARTED | PENDING |
| 21 Reporting and Dashboards | NOT STARTED | PENDING |
| 22 Traceability | NOT STARTED | PENDING |
| 23 Security and Reliability | NOT STARTED | PENDING |
| 24 Full End-to-End Workflow | NOT STARTED | PENDING |

UAT-23 carry-forward: UAT-01 authorization checks covered representative boundaries, not every endpoint, command, or customer-scope combination. Include the remaining system-wide authorization coverage in UAT-23.

UAT-02 carry-forwards: investigate the unresolved catalogue pagination timeout in UAT-23; actual-browser Sales material selection verified in UAT-05 for one synthetic candidate; validate real factory master/opening data before deployment.

UAT-03 carry-forward: investigate the unresolved procurement browser timeout in UAT-23.

UAT-04 carry-forward: assess trusted runtime database Balance DML privileges against the threat model and least privilege in UAT-23.

## UAT-15 development deployment — 2026-12-27

The accepted implementation was deployed to the local development instance with
a readable pre-migration backup, migrations 0040–0041, 41 verified checksums,
focused runtime privilege checks and HTTP readiness. Chromium opened the four
requested role workspaces and the empty manager execution queue; optional demo
provisioning passed in an isolated database. The Inventory workspace has no
separate scrap presentation or SCRAPPED filter, so that requested presentation
smoke remains open. See [deployment evidence and limits](UAT-15-RESIDUAL-AND-SCRAP.md#development-deployment--2026-12-27).
Unrestricted UAT-15 remains **BLOCKED**; all earlier UAT limitations remain in
force. No manual UAT restart, commit or push occurred.

## Scrap Inventory workspace follow-up — 2026-12-28

A separate read-only scrap view has been made available in development, with
focused UI and isolated PostgreSQL/Chromium verification. It shows separately
identified scrap and weights, with source tracing through the existing
customer-scoped genealogy flow. Source, event date and order associations are not
populated automatically in the list because the existing Inventory projection
lacks them; this requested presentation remains incomplete. See the [follow-up
and evidence](UAT-15-RESIDUAL-AND-SCRAP.md#scrap-inventory-workspace-follow-up--2026-12-28).
Unrestricted UAT-15 remains **BLOCKED** and all prior limitations remain in force.

## Scrap projection authorization blocker — follow-up

The existing development scrap view remains available. Automatic source,
registration-date and order-association enrichment is blocked by the approved
organizational Warehouse Inventory disclosure whitelist; customer-scoped genealogy
is a separate permission boundary. Independent source reviews and the proposed
narrow reconciliation are recorded in the [UAT-15 assessment](UAT-15-RESIDUAL-AND-SCRAP.md#scrap-projection-authorization-assessment--follow-up).
No new projection or cross-customer test was performed. Unrestricted UAT-15 and
all prior limitations remain blocked or outstanding as previously recorded.

## Owner scoped acceptance — UAT-15 scrap view

The Owner accepts the implemented scrap Inventory view and its development
deployment within the recorded verification scope. Unrestricted UAT-15 remains
**BLOCKED**. Direct source-material references, registration dates and order
associations remain outstanding; extending Warehouse disclosure requires an
explicit authorization amendment. Factory business order-code identity and
correction procedures for accepted reports and posted inventory remain unresolved.

UAT-22 carries forward source-to-scrap traceability, multiple or missing source
references and permitted order associations. UAT-23 carries forward the disclosure
authorization decision, customer-scope isolation and negative-access verification.
These carry-forwards and all prior limitations remain open. See the [acceptance
record](UAT-15-RESIDUAL-AND-SCRAP.md#owner-scoped-acceptance--scrap-inventory-view).
