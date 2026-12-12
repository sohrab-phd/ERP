# MAN-01.04 — Account creation refinements

## MAN-01.04B — Owner manual results and password policy

The Owner subsequently confirmed the MAN-01.04B manual password regression
passed 5/5, completing 30/30 manual checks across MAN-01.04. This is the
Owner-reported result and does not itself accept MAN-01.05A.

The Owner confirmed that the final form design passed, negative validation was
7/7, account creation 8/8 and authentication lifecycle 9/9 under the previous
policy. These are Owner-reported manual results and are retained as historical
evidence, not a claim of acceptance under the revised password policy.

The Owner now approves a six-code-point minimum for initial passwords, mandatory
first-login changes and later personal changes. Existing 128-byte maximum,
scrypt hashing, first-change same-password rejection, session revocation and
authorization gates remain. Six-character passwords have reduced resistance to
guessing; comprehensive security review remains scheduled for UAT-23. Earlier
15-character personal-password statements in this report are historical.

Targeted isolated PostgreSQL verification passed 5/5, covering five/six
character boundaries, existing credentials, first-change same-password denial,
session revocation and the business authorization gate. Isolated Chrome 158
verified five-character rejection and six-character acceptance for mandatory
and subsequent changes, the byte limit, logout and old-password rejection.
Build and focused lint passed; independent scoped review found no blocking
finding. Evidence: `artifacts/tests/man01-verification/1797019464238-integration/integration.log`
and `artifacts/tests/man01-verification/1797019507210-browser/browser.log`.
No migration or existing credential change was made.

## MAN-01.04A development deployment — resumed

The Owner deferred MAN-01-SEC-001, comprehensive backup ACL auditing and
production-grade backup/recovery to UAT-23 and pre-production. No ACLs changed.
After standard shutdown, a fresh cold copy was retained at
`%LOCALAPPDATA%/NavardKaranDemo/man0104-cold-20261211-230415249`; all 1,536
file hashes matched. A separate restored copy matched 47 application-table
fingerprints and inspected schema, role, membership, privilege and migration
history catalogs; it was stopped. Existing inherited backup access remains a
deferred limitation. Sanitized fingerprints are in `artifacts/maintenance/man0104/`.

The supported `upgradeDemoSchema` forward mechanism and runtime-grant helper
applied 0033. All 33 migration checksums match, none are pending, and the ASCII
constraint is valid. Only migration history and the constraints catalog changed;
the other 46 application-table fingerprints and inspected role/privilege catalogs
matched. All 14 demo credentials and database-role credentials remained valid.
The exact standard Start succeeded, with readiness, root document, existing
`demo.access` login/logout and authenticated directory API passing. The portal
is running at http://127.0.0.1:56310/. Creation-page rendering was not observed
in this deployment smoke; prior isolated browser evidence remains historical.
No reset, reseed, commit, push or manual acceptance occurred.

The following earlier deployment-blocker record is historical and was superseded
by the Owner's explicit deferral and the recovery verification above.

## MAN-01.04A development deployment attempt

**Blocked before migration.** Read-only authenticated inspection confirmed the
intended PostgreSQL 18.6 development installation, 32 checksum-matching
migrations through 0032 and 0033 pending. All 14 current accounts satisfy the
ASCII rule; no normalized username collision groups were found. The earlier
verified cold copy predates subsequent activity, so its applicability to all
current data was not established and a fresh snapshot is required.

MAN-01-SEC-001 remains open. The retained copies inherit Modify access for two
local sandbox accounts and an additional SID that did not resolve to a local
user or group; its effective access is unknown. A non-sensitive scratch ACL
prototype succeeded, but automatic approval review rejected changing the actual
retained-copy ACLs, citing the AGENTS.md prohibition on ACL hardening and the
risk of persistent permission changes. No backup ACLs or contents were changed.
No fresh snapshot, restore verification, migration, launcher cycle or browser
review was performed in this attempt. Manual review of the new version is not
ready; the prior running application was not restarted. No data was reset or
reseeded, and no acceptance is claimed.

## MAN-01.04A — username, initial password and form refinement

The Owner revised usernames to trimmed ASCII English letters, digits and
`. _ - ( ) *`, maximum 64, preserving display case with case-insensitive
lookup and uniqueness. The rule applies to create, login, exact lookup and
profile editing; recovery remains blocked and uses the selected account ID.
Directory search continues to support Persian display names separately from
ASCII username matches. Migration `0033_identity_username_ascii.sql` rejects
incompatible records without renaming them. A read-only assessment of the
development installation found 14 accounts, no incompatible usernames and no
case-insensitive collision groups. Migration 0033 was not applied to development
in this assignment; its standard launcher automatically applies pending
migrations on a future start.

The initial password minimum is six characters; the employee's personal
password remains subject to its 15-character minimum. Existing hashing,
mandatory first change, access gate, audit protections and the Owner-accepted
initial-secret handoff limitation remain. Six-character initial passwords have
less resistance to guessing than the former 15-character minimum.

The Persian creation form now uses a constrained two-column desktop grid and
stacked narrow layout, LTR credential inputs, field-specific feedback, separate
accessible inline visibility controls and compact actions. Review, cancel,
unsaved-change protection, secret clearing and post-success actions are retained.
The exact installed frontend-design skill and mandatory local UI/UX skill were
read; the vendored package verifier passed 75 files.

Isolated PostgreSQL 18.6 tests passed 2/2, including username boundaries,
case-insensitive duplicates, direct database constraint enforcement, migration
conflict rollback, six-character initial password and the unchanged personal
password gate. The actual HTTP creation response and security-event audit did
not contain the initial password. Independent backend, migration, security and
frontend source review found no remaining blocking finding. Evidence:
`artifacts/tests/man01-verification/1797002119318-integration/integration.log`.

Isolated Chrome 158 verified desktop and narrow stacking, LTR inputs,
field-level messages, per-field visibility, username rejection, five/six
character boundary, mismatch, cancellation and six-character account creation.
The synthetic secret was absent from review and success screens, response,
audit and captured browser/test-process logs. Application logs were checked at
the test harness's error level only. Browser evidence:
`artifacts/tests/man01-verification/1797002254969-browser/browser.log`; desktop
and mobile screenshots are `artifacts/tests/man0104a-creation/creation-desktop.png`
and `artifacts/tests/man0104a-creation/creation-mobile.png`. Frozen build and
focused lint passed; independent review included the scoped form-validation fix.
The affected earlier MAN-01.04 regressions were updated for the approved policy:
their isolated PostgreSQL suites passed 6/6
(`artifacts/tests/man01-verification/1797002410243-integration/integration.log`),
and both Chrome regression journeys passed
(`artifacts/tests/man01-verification/1797002406638-browser/browser.log` and
`artifacts/tests/man01-verification/1797002435963-browser/browser.log`). Their
prior evidence remains historical.

Affected files include identity `service.ts`, `password.ts`, PostgreSQL
`identity-store.ts`, migration 0033 and migration inventory, operator
`administration.ts`, `app.ts`, `styles.css`, and focused MAN-01.04A tests.
Manual acceptance is not claimed. No development data was reset or reseeded,
and no commit or push was made.

## Verification closure / development preparation — 2026-12-11

**Development preparation resumed:** Owner-provided elevated process inspection
and renewed inspection identified the unrelated PostgreSQL service tree and no
running development cluster. Command-line values were unavailable; the service
tree and service configuration identified its separate data directory. No action
was taken against that service. The development cluster had an unclean shutdown;
its WAL was internal and no external tablespaces or reparse points were found.

A restricted pre-recovery copy was retained under
`%LOCALAPPDATA%/NavardKaranDemo/man0104-unclean-20261211-181452350`; all 1,536
file hashes matched. This is an unclean-state preservation copy, not a verified
recovery backup. Normal PostgreSQL 18.6 crash recovery completed, followed by a
verified clean shutdown. The separate restricted cold backup at
`%LOCALAPPDATA%/NavardKaranDemo/man0104-cold-20261211-181638049` matched all
1,536 source file hashes and file DACL entries. Follow-up checks matched all 28
data-directory DACLs and owners, and owners of 1,535 files still present after
source restart; the remaining file was no longer present for owner comparison.
System audit ACLs were not verified. The inherited backup directory DACL has no
Everyone, Users or Authenticated Users allow rule, but grants Modify to the two
local CodexSandboxUsers and includes an untranslatable SID; that SID's identity
and effective membership remain unknown, so exclusive access is not proved.
An independently started
copy matched all 47 application table counts/content fingerprints and inspected
schema, role, credential, membership and privilege catalogs; it was stopped and
the retained backup's hashes were verified unchanged. The stopped verification
copy is retained. Non-secret fingerprint evidence is under
`artifacts/maintenance/man0104/`; both copies contain sensitive data. No secrets
were recorded in the evidence.

The live-target normalized-username assessment found zero collision groups.
Migration 0032 was **already recorded** before this resumed work; all 32 history
checksums matched the frozen inventory. Its normalization check and unique index
and required runtime grants were verified. It was not replayed; its original
application time or cause was not established in this assignment.

Before standard startup, all 14 expected demo accounts and configured credentials
were present and the credential file matched the exact bytes startup writes.
The exact `tools/demo/development.ps1 Start`, `Stop`, and subsequent `Start`
passed, including build, database and HTTP readiness; existing `demo.access` login,
logout and the authenticated account-list API passed. Before smoke login, all
inspected catalog fingerprints and 46 of 47 data-table fingerprints matched;
one existing administrator session's `last_seen_at` changed, with the cause
unconfirmed. Smoke authentication subsequently created and revoked a session.
The unrelated service was not stopped, no account was created, and no existing
data was reset or reseeded. The application is running at
http://127.0.0.1:56310/. The login page was observed in the in-app browser, but
the rendered directory and creation page were not independently observed in
this launcher session; their prior isolated Chromium results remain valid.

Independent final API/security/database source review found no remaining blocking
finding in the reviewed normalization, forced-change and migration-diagnostic
paths. It confirmed the earlier same-password and collision-message fixes. This is
static review, separate from executed database/browser evidence. Existing
first-login known-secret risk remains explicitly accepted by the Owner.

Under the historical MAN-01.04 policy, Persian `ی` versus Arabic `ي`, and
Persian `ک` versus Arabic `ك`, were distinct under NFKC and English ASCII case
folding. MAN-01.04A supersedes that username policy: both variants are rejected
for usernames, while Persian display names remain supported. No account was
silently renamed.

Closure verification on isolated Windows PostgreSQL 18.6 and Chrome 158:

- PostgreSQL: 3/3 passed. A reconstructed pre-0032 ledger was upgraded via the
  actual migration CLI, with checksum and idempotent rerun checked; a pre-existing
  pending account's complete row was preserved and activation/recovery remained
  blocked. Supported punctuation, normalization and distinct Arabic/Persian
  variants were exercised. An assigned warehouse role was denied an actual write
  before the first password change and accepted the same 11 kg write afterward.
- The separate migration CLI collision failure-path test passed 1/1: sanitized
  diagnostic, unchanged account fingerprint and absent migration ledger/index.
- Chromium passed four groups covering keyboard focus and accessible names,
  cancellation and secret clearing, a committed creation whose response was lost
  and reconciliation through directory/detail navigation without resubmission,
  and the employee's actual login, password change, logout, new-password login
  and old-password rejection. Screen-reader speech was not tested.
- Independent final engineering/security/database and test/browser reviews
  found no further blocking source or test-design findings. The Owner-accepted
  administrator-known initial-password limitation still applies.

Evidence: `artifacts/tests/man01-verification/1796999636926-integration/integration.log`,
`artifacts/tests/man01-verification/1796999713031-integration/integration.log`,
and `artifacts/tests/man01-verification/1796999638998-browser/browser.log`.
Test sources: `apps/backend/tests/integration/man0104-completion.test.ts`,
`apps/backend/tests/integration/man0104-migration-cli.test.ts`, and
`tools/test/man0104-completion-chromium.mjs`. Frozen build/typecheck and focused
lint passed. The isolated test launchers reported cleanup; their temporary test
directories were absent and the test browser exited. The MAN-01.04 integration
tests were executed explicitly; they are not in the root test inventory.
These isolated results supersede the corresponding historical gaps listed below.
Development preparation results and the remaining browser observation gap are
recorded above; no manual acceptance is claimed.

Status: implemented; manual acceptance pending and verification remains partial as described below. Scope is the explicit reviewer-approved MAN-01.04 assignment. Existing development data was not reset or reseeded. No commit, push, MAN-01.05 or UAT-06.

## Bounded design and Definition of Done

Personal UUID remains generated internally, immutable and separate from username; existing relationships and audit attribution remain stable. Username normalization and uniqueness must be identical at every identity entry point and enforced under concurrency. Existing password hash, authentication, forced-change and session revocation mechanisms remain owners of credentials. New account receives no grants. Existing account recovery and pending enrollments stay unchanged. Screen fields are limited to name, username, initial password and confirmation; no secret is retained after completion/exit or written to logs/audit/browser persistence. Ambiguous submissions are reconciled by lookup, never automatically repeated.

Preserve the accepted navy `#112d43`, blue `#245c86`, teal `#146b65`, neutral `#f3f6f8`, white `#ffffff` and local Vazirmatn. Right-aligned Persian directory filter controls align horizontally at desktop and stack on narrow screens. A single constrained creation form uses a subordinate return link, concise field errors and a review step without showing the password. This revises the previous overly vertical filter layout while keeping the existing shell and dashboard intact.

Acceptance requires real isolated PostgreSQL normalization/uniqueness/concurrency, safe migration/collision handling, legacy identity preservation, new password/forced-change lifecycle and negative authorization, actual Chromium desktop/narrow/keyboard/state scenarios, complete relevant independent engineering/database/security/QA/UX reviews and fixes, canonical policy updates and honest evidence. Checks not executed remain OPEN.

## Security policy conflict

An administrator who knows an initial password can authenticate as that employee, change it and exercise any assigned business role; a mandatory first-change gate cannot establish who entered the password. The Owner explicitly chose to proceed and document this limitation on 2026-12-11. No impersonation feature or permanent-password disclosure is introduced, but this workflow cannot technically prove who performed the first change. Existing custodian-blocked password recovery remains unchanged.

## Implemented behavior and compatibility

New creation accepts the four requested fields, displays no person UUID, hashes the administrator-provided initial password using existing scrypt, enables the new account with a mandatory first password change and assigns no grants. The service generates independent person/account UUIDs. The account-creation form provides password matching/visibility, confirmation, cancel/unsaved warning, secret clearing, success actions and blocks automatic replay of ambiguous outcomes. Existing pending enrollments and password recovery code are unchanged. Existing schema enforces one account per person and has no independent Person registry; the former UUID field could not associate a second account with an existing person.

Usernames are trimmed and NFKC-normalized, preserve display case, and use ASCII English case folding for lookup/uniqueness. Supported characters are English letters, Arabic-script letters and digits, ASCII digits/spaces/ordinary punctuation and Persian punctuation `،؛؟٪٫٬`; control/invisible characters and unsupported remaining combining marks are rejected. This bounded character set should be reviewed against actual factory names. PostgreSQL migration `0032_identity_username_normalization.sql` checks for normalized collisions before installing the matching unique expression index. It does not rename records. The migration CLI reports collisions without revealing names. Its verified development status is recorded above.

The directory filters now align horizontally on desktop and stack on narrow viewports; clear is secondary and the displayed count is concise with continuation when applicable. Owner-reported MAN-01.03 manual scenarios remain recorded in that report.

## Actual verification and review

- Windows, frozen Node24.21.0, PostgreSQL18.6, Chrome158. UI skill verifier passed 75 files. TypeScript build, focused ESLint, import boundaries and `git diff --check` passed; existing line-ending notices remain.
- Isolated real-PostgreSQL identity/migration run: 7/7 cases passed, including normalized and case-insensitive lookup, concurrent duplicate creation, deterministic rename/login race, first-login forced change, API unauthorized/malformed denial, audit/response secret checks, collision rollback and migration serialization. After independent security review, a same-password first-change defect was fixed; final identity rerun passed 3/3 including rejection of the same password, preservation of the forced flag, replacement of the initial password and revocation of the old session.
- Actual Chromium with 53 synthetic accounts verified pagination, identical/distinct names, combined account states, RTL, desktop/narrow layout, a Tab transition, loading/empty/injected failure, password mismatch and confirmation secrecy, Persian account creation, forced-change gate, no grants, old-password rejection and local/session storage clearing at logout. Isolated temporary cluster and browser cleanup completed. This browser test calls the service for part of the password lifecycle; it is not a full employee-login browser journey.
- Independent Engineering/API/Database/Security review found and re-reviewed the stale-login/rename race and same-password first-change corrections. Independent QA/UX review exercised the browser cases and reviewed scoped data handling. The Owner accepted the initial-secret handoff limitation above.

Historical verification gaps, subsequently addressed as described above, included real-PG preservation/recovery tests, cancellation and uncertain-response reconciliation, the browser first-login journey, and final independent reviews. Screen-reader speech remains untested. No hosted CI or production readiness is claimed.

Earlier isolated tests left no listener on port 56310. The subsequent standard
launcher and development recovery results are recorded above.

Main files: identity `service.ts`, `contracts.ts`, `identity-store.ts`, `identity-http.ts`; `operator/administration.ts`, `administrator-portal.ts`, `styles.css`; migration0032 and migration inventory/diagnostic; targeted `man0104-identity.test.ts` and `man0104-chromium.mjs`; current-scope, security, decision and MAN-01.03 records. No existing development account, credential, permission or operational data was changed by these isolated checks. No commit or push.
