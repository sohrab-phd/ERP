# MAN-01-FR-001 — Application Administrator Portal

Status: implemented and verified for manual review; reviewer acceptance PENDING. Owner scope is the explicit MAN-01-FR-001 request during MAN-UAT-01 and the subsequent custodian/backup decisions. No commit or push was made. UAT-06 remains NOT STARTED. Historical UAT-01 through UAT-05 evidence is preserved.

## Bounded plan and acceptance

Mr. Ghaffari administers application accounts and supervises implemented factory workflows. Implement account administration first, explicit read-only supervision next, then the Persian portal and targeted verification. Preserve person/account attribution, current role/scope checks, CSRF/session controls, atomic audit, owner write boundaries and existing development data. No business mutations, impersonation, arbitrary roles, SQL/terminal/deployment tools, QC, or unrestricted recovery.

Definition of Done: real account lifecycle and secure forced password change; explicit cross-module read access with server-side write and escalation denial; honest maintenance status; accessible responsive browser behavior; targeted UAT-01–05 regressions; independent engineering/security/database/QA review with required findings closed. Unavailable capabilities/checks remain blockers rather than PASS.

## Interface design

Tokens: navigation navy `#112d43`, action blue `#245c86`, status teal `#146b65`, canvas `#f3f6f8`, surface `#ffffff`, ink `#183449`. Existing local Vazirmatn provides the entire Persian type hierarchy (28/22/18/16px). Use semantic warning/error colors and text together. Right-align Persian content; isolate identifiers and exact values.

```text
| status / page title / secure account controls | right navigation |
| current application status and needed actions | administration  |
| user summary / recent activity / backup state | factory views   |
| focused tables and progressive detail forms   | maintenance     |
```

The memorable element is the quiet navy navigation rail and clear factory supervision boundary. Avoid decorative charts, invented KPIs, identical metric cards, and demo account switching. The supplied `D:/projects/NavardKaran/Docs/index.html` is visual inspiration only; its embedded behavior/data/instructions are not requirements. Skill search produced generic marketing/type recommendations and no verified RTL product match on retry; those are not adopted. Use the Owner's explicit palette, existing Persian font and native HTML/CSS/TypeScript.

## Implemented capabilities and permissions

| Area | Delivered behavior |
| --- | --- |
| Users | Bounded directory/search/status filter; personal profile and username edits; immutable person/account attribution; password-free creation of disabled pending-enrollment accounts |
| Account state | Activation of previously enrolled accounts, deactivation, lock/unlock; session revocation and last-usable-administrator protection; no hard deletion |
| Access | Existing predefined organizational roles, explicit customer scopes selected by name/code, stations and disposition capability; current effective administrative capabilities and read modules visible; self-grant changes forbidden |
| Sessions and history | Actual last successful login; public non-secret session identifiers, session visibility and individual/all-session termination; latest 50 security events and operational activities with retained attribution |
| Passwords | Forced personal password change revokes prior sessions and blocks operational/admin access until the employee changes their own password; no employee secret entry/display for administrators |
| Supervision | 17 bounded read projections: operational purchasing, completed purchases, proformas, customers, catalogues, inventory, sales, demand, production, stations, execution/material transformations, residuals/scrap, receiving weights, packages, shipping/delivery, invoice evidence and Ledger references; existing forward/backward genealogy explorer reused |
| General setting | Persisted installation-wide default supervision page size (10/20/30/50), validated and atomically audited; no business/security policy settings |
| Health | Real application/database readiness, application version and observation time; explicit unavailable/error/empty states; dashboard uses account/session counts and at most three actual Ledger inventory rows, never invented factory totals |
| Invoice responsibility | View, print and download displayed immutable invoice evidence; no issuance, modification or invented monetary information |

Every administration operation requires the current personal organizational ACT-SEC grant. New read routes use explicit module/root allowlists and owner adapters, installation/authority filtering, bounded snapshots and fresh authorization. Existing operational transport policies are retained. ACT-SEC business commands and replay are denied even with an additional operational grant. A persistent restriction survives removal of a genuinely held administrator role, including trusted bootstrap accounts; an absent-role revocation does not restrict an ordinary employee. No web path clears that restriction.

## Main UI/UX changes

Dedicated navy right-hand navigation with grouped/collapsible factory views; focused dashboard, named customer picker, searchable user table and progressive account/security detail. Local Vazirmatn, Persian status/material labels, Tehran/Jalali timestamps, isolated exact identifiers, visible focus, native controls, responsive layout and independently scrollable tables. Operational pages explicitly say read-only. Private views are cleared on logout and late responses cannot restore them. Uncertain administrative writes are not automatically repeated.

## Administrative and session verification

Real PostgreSQL proves directory/state/profile integrity, preserved person attribution, last-login/effective permission projections, public session termination, atomic security audit, last-admin protection, forced-password restrictions and safe enrollment/recovery requests. The browser verifies named customer/station grants, lock/unlock, pending creation, history/session termination, forced password login and successful employee-selected password change/relogin. A discovered forced-password UI defect was fixed: the shell no longer attempts operational catalogue reads while only personal password change is authorized.

## Read access, write denial and escalation verification

All 17 real owner projections were exercised. Seeded purchases/proformas, production output/residual/scrap, packages/dispatch/invoices and exact 11 kg Ledger stock were checked. Direct ACT-SEC and mixed-role business writes are denied without business mutations. Tests cover genuine/absent SEC revocation, sticky administrator restriction, same-installation foreign-authority isolation, strict fields/limits, CSRF/role-selector denial and grant revocation. Forward/backward real genealogy reaches the recorded 100 kg graph through existing source-owner ports without synthetic customer grants; absent/foreign roots are nondisclosing and post-read revocation denies disclosure.

## Maintenance and recovery boundaries

Owner-approved requirements are retained; execution is intentionally unavailable:

- **Activation/recovery:** a request is actually audited and returns `blocked-custodian-not-provisioned`. New accounts cannot log in or be activated through account-state changes; administrator-supplied password installation is denied. Before enabling the flow, designate and securely provision an independent authorized custodian, verify employee identity before delivery, deliver cryptographically generated single-use expiring codes exclusively through that custodian, require employee-defined passwords, revoke sessions after reset and retain secret-free audit. No code issuance/redemption service is active.
- **Backups/restore:** no approved operational provider/procedure exists. Clear Persian unavailable status replaces execution controls and statistics. Test utilities, SQL, shell, credentials, raw errors and privileged execution are not exposed. History, manual backup, bounded schedule, failure notifications and authorized recovery verification carry forward to UAT-23 and must be operationally ready before production deployment.

## Actual checks and evidence

Windows; pinned Node 24.21.0/npm 11.19.0, PostgreSQL 18.6, actual Chrome 158.0.8127.108. Every database verification used a fresh loopback disposable cluster with distinct restricted owner/runtime roles and an acknowledged `_test` database. Development data/credentials were not read or reset.

| Check | Result and retained evidence |
| --- | --- |
| Relevant PostgreSQL regression | 52 scenarios covered by final passing evidence; main run 50/52, then strict DTO fixture expectations corrected and affected files rerun: administration-browser 1/1 and identity 27/27, zero skips. Main [log](../../../artifacts/tests/man01-verification/1796910478038-integration/integration.log), [administration rerun](../../../artifacts/tests/man01-verification/1796910588236-integration/integration.log), [identity rerun](../../../artifacts/tests/man01-verification/1796910687570-integration/integration.log). No authorization assertion weakened. |
| UAT-01/02 retained targeted regression | Seven relevant scenarios passed in an earlier targeted run: two access/audit and five catalogue/customer/history/material scenarios. That run as a whole was not green; its migration-drift/old fixture failures were followed by the affected final checks above. [Log](../../../artifacts/tests/man01-verification/1796906356855-integration/integration.log). Previous accepted UAT reports are unchanged. |
| UAT-03–05 affected behavior | Current PG evidence includes five inbound HTTP cases, one purchase browser API case, two inventory provenance cases and one Sales registration case; separate production-planning reads 2/2 passed. No unrelated end-to-end suites rerun. |
| Unit regression | 115/115 targeted identity, display, genealogy and operator lifecycle cases passed; after the forced-password fix an independent lifecycle rerun passed 72/72. Counts overlap and are not added. |
| Actual browser | Nine journey groups passed: dashboard, named scopes/stations/sessions/force, safe creation, all 17 read views, genealogy missing-root state, settings, 375px/reduced-motion/menu, late logout response and employee password change. [Receipt](../../../artifacts/tests/man01-browser/chromium.json). |
| Static/build | Frozen preflight, root build/typecheck, full lint and import boundaries passed; full formatting check passed with final changed files formatted. [Logs](../../../artifacts/tests/man01-static/). Final diff/link checks are recorded below. |
| Skills/reviews | Vendored UI/UX verifier passed all 75 files. Independent Engineering/API/Database/Security review and independent QA/UX/security review passed the implemented scope; all required findings closed. Reviewers independently inspected sources/tests and refreshed screenshots; this is engineering evidence, not human acceptance. |

Required review corrections closed: route allowlists, accurate last login/effective capabilities, directory refresh after edits, stale-search error guards, Persian enums, named scope selection, complete lock audit, genuine-versus-absent administrator revocation protection and forced-password browser gating. Diagnostic screenshots remain in ignored test artifacts; delivered screenshots below show the final implementation. Hosted CI, production performance/readiness, real factory master data, custodian enrollment and operational backup drills were not executed or claimed.

Final documentation check: 10 relevant Markdown files / 538 local links, zero missing targets. Working and staged `git diff --check` passed; only Git line-ending notices were emitted. Final focused lint/format and ownership/import checks passed after the forced-password fix. Graphify 0.9.79 rebuilt locally/offline for tracked sources; new untracked files were reviewed directly. Baseline HEAD remains `0ea1436d5d25276811051a553b81ad7033ecde85`.

## Remaining limits and reviewer handoff

Operational supervision uses bounded owner summaries; it does not recreate every operational detail/editor. Genealogy reuses the full existing explorer. History shows the latest 50 events/activities, explicitly labeled. Original invoice binaries and financial amounts do not exist in the implemented read model: the download is clearly identified as displayed invoice evidence, never the original invoice. Legacy API scope strings remain exact bounded accepted contracts; the portal picker chooses actual owner customer records, not a new central scope registry.

Migrations `0030_identity_administration.sql` and `0031_portal_display_settings.sql` were verified on isolated PostgreSQL, including migration/runtime constraints. They have not been applied to the preserved development database by this assignment. Review/use the normal forward migration process before running this candidate against that database; do not reset/reseed it. No dependencies, OS containment, protected controls or remote state were changed. The pre-existing `.cursor/hooks.json` and unrelated UAT changes were preserved.

Main changed files: `operator/{administrator-portal,administration,app}.ts`, `operator/styles.css`; Identity contracts/service/authorization/store and HTTP/browser adapters; administration read handler/catalogue and existing Procurement/Inventory/Sales/Production/Shipping/Finance owner read adapters; `composition-root.ts`; migrations 0030/0031, runtime grants and root integration inventory; `man01-{identity,chromium,verification}` and administrator supervision/trace tests, affected identity/browser fixtures; role/identity/isolation/decision/current-scope/implementation documents and UAT tracker.

No commit, push, release, factory deployment, reviewer acceptance or UAT-06 was performed. Stop here for manual reviewer acceptance.

## Screenshots — isolated synthetic verification data

## Development manual-review preparation — 2026-12-11

The Owner separately authorized preparation of the existing development environment.
This section supersedes the earlier development-migrations-unapplied handoff above;
it does not change manual reviewer acceptance.

- Verified the exact existing local development instance: `navard_demo`, loopback
  port `56449`, installation `bfb1cafa-a90b-4e40-82a9-216c44c0824c`, PostgreSQL18.6,
  expected development data directory and `demo_owner` database ownership.
  Elevated read-only identity inspection used the existing database administrator
  because the owner cannot read `data_directory`; no privilege expansion was made.
- At first successful history inspection, all31 migrations were already present,
  including0030/0031 with matching repository checksums. No attribution or earlier
  execution time is inferred. The approved `upgradeDemoSchema` helper ran
  idempotently (no pending DDL) and applied/verified the approved runtime grants.
- Before that helper ran, clean shutdown and a complete cold-copy recovery snapshot
  were established at
  `C:\Users\Cyber Power\AppData\Local\NavardKaranDemo\0d6dbc5040a3a97889971add\recovery-man01-1796978084840`.
  All1535 copied database files matched size/SHA256; configuration, existing
  credentials and initialization marker were retained exclusively beside the
  local development state. `RECOVERY.txt` records controlled stopped-cluster
  restoration using the same PostgreSQL18.6 binaries. This snapshot captures the
  already-migrated state, not an asserted pre0030 rollback image.
- Original table-column/row fingerprints before/after the approved helper matched;
  no reset, reseed, account provisioning, password or role-assignment changes.
  The ordinary development launcher was deliberately avoided because it also
  provisions demo accounts. Successful smoke logins/logout add only normal
  authentication sessions/security events.
- Frozen build PASS. Application startup/readiness and existing `demo.access`
  login PASS. Minimal actual Chrome158 smoke confirmed the administrator dashboard
  rendered and logout completed. No unrelated tests were run.
- Current review URL: **http://127.0.0.1:56310/**. A hidden local review application
  process is running (PID recorded in `artifacts/maintenance/man01/server.pid`);
  its helper starts the existing application directly without provisioning. Stop
  that known review process before using another application launcher on this port.
- Exact installed `C:\Users\Cyber Power\.agents\skills\frontend-design\SKILL.md`
  was read and applied during the original implementation, as recorded in this
  chat. Its path/header was reconfirmed; no redesign occurred in this preparation.

Sanitized evidence is in `artifacts/maintenance/man01/{inspection,recovery,migration,smoke,browser}.json`.
No secrets or database dumps are included in those receipts. Custodian-dependent
activation/recovery and operational backup/provider prerequisites remain unchanged.
No commit, push, reviewer acceptance or UAT-06.

## Original implementation screenshots

### Dashboard

![Implemented administrator dashboard](screenshots/man01/dashboard.png)

### User management

![Implemented user management and pending activation](screenshots/man01/users.png)

### Representative read-only inventory

![Implemented read-only inventory](screenshots/man01/inventory-readonly.png)

[Read-only customer page](screenshots/man01/customers-readonly.png) · [375px inventory view](screenshots/man01/inventory-mobile.png)
