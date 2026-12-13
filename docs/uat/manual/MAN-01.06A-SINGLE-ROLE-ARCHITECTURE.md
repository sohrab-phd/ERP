# MAN-01.06A — Single-role architecture

## Owner final acceptance

The Owner confirmed MAN-01.06 accepted with 55/55 manual checks: UI 9/9,
role assignment/replacement/revocation 14/14, station management 12/12,
and effective access/revocation/refresh/direct navigation 20/20.
MAN-01-BUG-003 passed Owner retesting and is closed. MAN-01.06A–D are completed
for this accepted scope. Earlier automated results below remain separate from
these Owner manual results. Manual production-workflow verification remains
outstanding; MAN-01-BUG-002, backup ACL auditing and production-grade recovery
remain deferred. The MAN-01.06 development checkpoint is commit `2290ae6`.

Historical statements below that manual acceptance or BUG-003 retesting is
pending are superseded by this Owner confirmation; they remain as dated evidence.

## MAN-01.06D — MAN-01-BUG-003 role landing

Owner manual results: UI 9/9, role management 14/14 and station management
12/12 passed. Stage four remains incomplete pending Owner retesting.

Read-only inspection of the deployed employee account confirmed an organizational
ACT-OP grant and one station. The old browser-session marker required a
customer-scoped grant, so it incorrectly reported no production role after 0035.
The four SALES/SHIP/PLAN/OP projection predicates now recognize organizational
grants. A separate missing PROC/WH initial landing was corrected. Roleless,
operator without stations, and operator with stations but no dispatched work now
have distinct feedback. Station and dispatch enforcement remain server-side.
The exact employee's browser login was not repeated because their password was
unavailable; reproduction used their real grant/station data and the old and new
predicates, without changing operational data.

Isolated Chromium verified login and refresh for all eight staff roles, roleless
login, both operator station states, empty dispatched work and revoked-session
denial (`artifacts/tests/man01-verification/1797105591003-browser/browser.log`).
Access UI labels/count/revocation styling and role replacement were checked in
`artifacts/tests/man01-verification/1797105403071-browser/browser.log`. Identity
projection passed 3/3 (`1797105415436-integration`), station revocation/recheck
2/2 (`1797105632087-integration`), and single-role regression 3/3
(`1797105699060-integration`) under `artifacts/tests/man01-verification/`.
Independent scoped source review found no blocking issue. Direct-navigation
behavior was not independently exercised in the final all-role browser run.

Standard development Stop/Start deployed the code at http://127.0.0.1:56310/.
All 35 migration checksums, demo credentials, readiness and demo.access login
passed; no provisioning changes were detected. Before/after 47-table fingerprints
matched except session activity, whose cause was not established; catalog
fingerprints matched. The target's corrected role marker was verified true.
MAN-01-BUG-002 remains deferred. No acceptance, commit or push is claimed.

## MAN-01.06C deployment and final verification

Fresh cold backup `%LOCALAPPDATA%/NavardKaranDemo/man0104-cold-20261212-173357785`
was independently restored and compared; all 1,539 files and 47 table/security
catalog fingerprints matched. The stopped source was rechecked against that
snapshot before migration. Backup ACL auditing remains deferred to UAT-23.
Migration 0035 ran through the supported forward helper. All 35 checksums and
the organizational-grant constraint passed; role grants changed 16 to 15 as
scopes collapsed, affected sessions were revoked, and all other 44 table
fingerprints matched including accounts, stations, audit and operational data.
Fourteen demo credentials and runtime grants passed. The standard launcher
started at http://127.0.0.1:56310/; readiness and demo.access login/logout passed.

Final isolated Chromium role-management and 257-customer trace paging passed
(`artifacts/tests/man01-verification/1797103793574-browser/browser.log`). Final
identity/migration/paging PostgreSQL tests passed 2/2
(`artifacts/tests/man01-verification/1797084418505-integration/integration.log`).
Independent scoped reviews found no blocking issue. This earlier pending status
was superseded by Owner acceptance above and development checkpoint `2290ae6`.

## MAN-01.06C staff-only organizational authorization

The Owner approved one organizational role per staff account and no manual
customer entitlements. Customer IDs remain operational resource context and
relationships; installation, role action restrictions and OP station/dispatch
checks remain mandatory. The MAN-01.06B proposed entitlement decision is now
superseded by this explicit Owner policy.

A read-only verified development inventory found 15 accounts and 16 role-grant
rows: 5 scoped OP, 1 scoped PLAN, 3 scoped SALES (plus 1 organizational SALES),
1 scoped SHIP, and organizational FIN/PROC/SEC/WH grants. No ACT-CUST grant was
found. Mapping is deterministic: retain each staff role/authority/account while
collapsing its customer scopes to the organizational grant; preserve identities,
credentials, station grants, customer records and operational relationships.
Implementation, verification and deployment status will be recorded below.

Implementation removes scope selection from staff role management and rejects
scoped/CUST staff assignments server-side and in the database. Migration 0035
groups grants by installation/account/authority/role, preserves historical
disposition values and station rows, and revokes sessions for changed scoped
accounts. It stops on existing ACT-CUST records for an Owner decision. Request
customer context remains required for authoritative resource relationships.

Targeted isolated PostgreSQL results: identity/migration 2/2; cross-customer
operations 1/1; production outcomes 5/5; production security/station revocation
8/8. Evidence is under `artifacts/tests/man01-verification/` with run IDs
1797083925654, 1797083947012, 1797084125801 and 1797084074811. Role-management
Chromium passed in run1797084196265. Existing unsupported customer-role test
fixtures were changed to staff roles; obsolete exact-customer staff denials
were revised only where superseded. Resource mismatch and wrong-role denials
remain. Broader unrelated legacy suites were not rerun or claimed as passing.

Eventual checkpoint inventory: identity/service/contracts/store and new0035
migration/inventory; Sales-owned customer reader and composition injection;
Sales/Production execution SQL grant filters; staff-management and genealogy UI;
browser-session projection; focused tests and required shared staff fixtures;
canonical authorization/business documentation. These changes remain interleaved
with the earlier MAN-01 work and require consolidated Owner acceptance and a
reviewed explicit file/hunk inventory before committing. Exclude artifacts,
backups, credentials and the unexplained `.cursor/hooks.json` change. No staging
or commit is authorized before acceptance.

## MAN-01.06B staff role management

The four-tab details view retains authorization enforcement while removing the
effective-authorities panel. It uses compact role actions, confirmation and
disabled no-op selection; non-production accounts omit empty station controls,
while inconsistent existing assignments remain visible. `ACT-CUST` is excluded
from new staff role selection; existing grants remain visible and revocable.
Multiple approved scopes of the same role remain manageable. Customer search
clears stale selections before requesting and displaying new results.

The existing model requires exact customer grants for sales, planning, shipping
and production, including station-authorized ACT-OP; organizational scope is not
a general fallback. Demo fixtures also depend on these boundaries. No authoritative
staff-to-operation entitlement source currently derives those scopes, so manual
customer selection remains pending Owner policy approval; no grants were silently
broadened or converted. A proposed production model is a trusted, audited
employee-to-operation assignment owned by Production, deriving customer from the
validated order and intersecting current role, station and assignment at each
read/write and after locks/replay. Sales, planning and shipping require separately
approved staff entitlements, including assignment authority, revocation and
historical migration rules. Customer isolation must remain explicit throughout.

Isolated Chromium/PG verification passed for role assignment/replacement/revoke,
station gating, ACT-CUST exclusion, no-op prevention, same-role scope handling
and stale customer selection (`artifacts/tests/man01-verification/1797074570217-browser/browser.log`).
Build and the 75-file UI skill verifier passed. Independent scoped security/UX
review identified and re-reviewed the stale-selection fix. No existing records,
authorization policy or development data were changed; no acceptance is claimed.

## Development deployment

The Owner authorized the exact three mappings. Authenticated read-only inspection
confirmed the employee account ID and person ID recorded below, display name
«کاربر آزمایشی شماره یک», current username `uat.employee-01`, and its two
organizational grants; no additional multi-role conflicts existed. A fresh clean
physical backup was retained at
`%LOCALAPPDATA%/NavardKaranDemo/man0104-cold-20261212-142429096`. A separate
restore matched all 1,536 file hashes, 47 application-table fingerprints, and
inspected schema, role, privilege and migration-history catalogs; the clone was
stopped. Backup ACL auditing remains deferred under MAN-01-SEC-001.

The three approved conflicting role grants were removed in a bounded transaction
with authenticated administrator audit and session revocation. No existing
station grant required removal; all three were preserved. Migration 0034 ran through the supported
forward helper. All 34 checksums and the single-role foreign key passed; no
multi-role accounts remain. Original account/credential rows match when the new
role column is excluded, all 166 previous audit rows remain, and inventory ledger
and operational fingerprints match. The intentional changes include the three
removed grants, new role column, migration history, security audit and sessions.
Standard launcher readiness, existing demo.access authentication/logout, and
directory API passed at http://127.0.0.1:56310/. No manual acceptance is claimed.

The earlier migration-hold record below is historical and was resolved by the
Owner's subsequent immutable-ID verification instruction.

Status: implementation complete; development migration remains held as detailed
below. No manual acceptance is claimed.

Owner-reported manual results: MAN-01.05 redesigned details accepted and profile
editing 12/12 passed; MAN-01.06 role-list review and initial assignment 9/9 passed.
Multi-role manual testing was discontinued following the revised architecture.

A read-only assessment verified the exact development cluster and found three
multi-role accounts: `uat.employee-01` (ACT-SALES/ACT-WH), `demo.other`
(ACT-SALES/ACT-OP), and `demo.disposition` (ACT-OP/ACT-PLAN). No roles were
selected or revoked. Demo provisioning also contains multi-role definitions and
were reconciled for future provisioning to the Owner-approved single-role
mapping. Existing database records were not changed. The Owner selected ACT-WH
for the test employee, ACT-SALES for demo.other, and ACT-OP for demo.disposition,
while reporting that the employee had been renamed to uat.employee-02. The last
verified target still had uat.employee-01 with account ID
72e47096-725d-4f84-8085-f93385497ed8 and person ID
3acbb6fd-ffd7-433e-bf0f-6e3cf774847c; no employee-02 existed. Audit events do not
retain prior usernames. Confirmation of this immutable mapping was requested;
the target database was unavailable at the later read-only check. No destructive
or ambiguous mapping was attempted.

The Owner authorizes ACT-OP factual recording of reusable residuals and scrap,
subject to customer/station authorization and the existing conservation,
transaction and traceability rules. Operators receive no allocation authority.
Current allocation commands use ACT-PLAN; Sales reservations use ACT-SALES.
Any broader manager allocation split requires an explicit business decision.

Migration 0034 preflights existing conflicts and introduces an account role
anchor/foreign key with serialized insertion/deletion. The service supports
atomic explicit replacement with stale-role checks, dependent station cleanup,
session revocation, administrator protection and security audit. Roleless setup
and multiple scopes of one role are supported. The four-tab UI now offers
assign/change/revoke, disables scope until role selection, removes the obsolete
planning control and explains replacement effects. Historical disposition data
is retained for compatibility but no longer grants production authority.

Targeted verification: production unit tests 14/14 and PostgreSQL production
5/5 passed (`artifacts/tests/man01-verification/1797023837273-integration/integration.log`).
Single-role PostgreSQL 3/3 passed, including concurrent insertion/deletion and
replacement (`artifacts/tests/man01-verification/1797072191094-integration/integration.log`).
Catalog regression 1/1 passed
(`artifacts/tests/man01-verification/1797072275552-integration/integration.log`).
Chromium single-role workflow passed with cleanup
(`artifacts/tests/man01-verification/1797072186436-browser/browser.log`).
Independent UI and identity/database/security reviews found no blocking issue.
Production source review confirmed owner admission, conservation, customer and
station safeguards remain; additional security results are recorded below.
The focused production security suite passed 6/6
(`artifacts/tests/man01-verification/1797072398947-integration/integration.log`),
and station revocation/recheck passed 2/2 in the earlier combined run
(`artifacts/tests/man01-verification/1797072275552-integration/integration.log`).
That combined run initially failed an obsolete dual-role fixture; the foreign
planner was separated from the operator, preserving the original foreign-customer
denial assertions, and the affected suite then passed. Independent production
engineering/security/business-rule review found no blocking source issue.
No development migration, reset, reseed, commit or push occurred.
