# UAT-16 — Coil-to-Sheet Conversion

**OWNER ACCEPTED within the verified scope below.**
Unrestricted acceptance remains blocked by the recorded unresolved requirements.
Baseline: `ef119fb6147e546c0a56ec0262933e165c8187a8`. The Owner subsequently
approved the bounded architecture and forward schema changes in
[ADR-0021](../00-governance/adrs/ADR-0021-internal-coil-conversion.md).
The Owner accepted the implemented correction within this recorded verification
scope. This acceptance does not constitute manual factory UAT or deployment.

## Delivered behavior

Inventory owns separate internal conversion instructions, explicit opening
provenance, immutable conversion facts and individual sheet records. Ordinary
customer Production Orders still require their customer, Sales order and item.
No fictitious order or customer is used for the later conversion.

A current scoped Production Manager explicitly confirms actual opening against a
real customer order's issued coil. Partial consumption does not create an opening
record; there is no historical backfill. Opened material remains in production
custody and cannot become ordinary AVAILABLE, RESERVED or RETURNED rolled-coil
stock. The manager issues a separate instruction against confirmed opened material
and selects an active configured station. One unfinished instruction holds the
coil and station. Existing station responsibility identifies the operator; ordinary
work and conversion work cannot execute at the same station concurrently.

The responsible operator reports individually measured sheets, exact dimensions
in millimetres, ISO cutting dates and unclassified remainder. Whole kilograms
are authoritative. Count and dimensions do not generate or distribute weight.
Each new sheet receives an Inventory UUID and a unique per-coil sequence across
successive conversions. The instruction preserves its immutable operator report
and personal attribution. The manager classifies reusable residual and scrap
against that report and revision, with exact reconciliation and no tolerance or
automatic classification. This internal instruction currently requires manager
finalization even for a zero remainder; it does not claim UAT-15's no-remainder
shortcut.

ACT-IPS posts consumed input and new sheet/residual/scrap stock in the same
transaction as immutable facts, sheet sequence, completed instruction, audit and
durable outcome. Reusable residual inherits the accepted source material kind,
while scrap remains segregated SCRAPPED stock. Full conversion consumes the source
and closes its original active issue. Sheets are global warehouse stock and can
be selected for legitimate Sales STOCK demand or Production allocation.

## Contracts and persistence

The existing manager/operator execution workspace contains the Persian RTL
conversion workbench. Configured stations remain station agnostic. It uses
`/production/conversions` and `/production/conversions/commands`, through the
existing cookie/CSRF browser boundary. Commands use target kind
`inventory-conversion`: `ConfirmCoilOpening`, `IssueCoilConversion`,
`ReportCoilConversion` and `ClassifyCoilConversion`. The existing command executor
supplies current Identity authorization, durable replay and audit. No role grants
were added.

Forward migration [0042](../../database/migrations/0042_internal_coil_conversion.sql)
adds `inventory.opened_coil`, `conversion_instruction`, `conversion_fact` and
`conversion_sheet`, immutable provenance/report guards, state and custody guards,
sequence uniqueness, station exclusion and deferred IPS fact/weight checks.
Historical migrations are unchanged. Runtime grants cover the new Inventory-owned
records; they are database adapter privileges, not operational role grants.
The verified 0042 working copy used CRLF bytes; the staged and canonical checkout
uses LF under the repository attributes. SQL content is unchanged, but migration
checksums cover raw bytes, so the isolated verification did not exercise the exact
LF checksum that a clean checkout will apply. Development had not applied 0042
at that verification checkpoint; see the later deployment record below.

Inventory discovery recognizes `INTERNAL_CONVERSION` using the existing source
projection positions (family, measured initial kg, disposition and weight basis).
It adds no parent-coil, order, customer or instruction references to Warehouse
responses. Sales/Production dimension filters use the measured sheet dimensions.
Customer-scoped genealogy obtains the actual parent through Inventory-owned source
facts, filtered by the opening customer's authorized context. It does not expose
that customer's associations through organizational Warehouse reads. Later sale to
another customer does not automatically grant access to the first customer's
ancestry; wider authorization remains UAT-22/UAT-23.

## Verification

All fresh database runs use Windows, pinned Node 24.21.0, isolated PostgreSQL 18.6,
and separate restricted runtime/DDL owner roles. Development data is not used.

The representative test issues a 5,000 kg coil to a real customer Production
Order, explicitly records opening, consumes 3,200 kg, and retains 1,800 kg in
production custody. Two successive 900 kg independent conversions create four
individually measured sheets totalling 1,750 kg, 30 kg reusable residual and 20 kg
scrap. The browser test uses one 1,800 kg instruction with two measured sheets of
1,000 and 750 kg, followed by manager classification of 30/20 kg. Both forms of
the scenario must reconcile with zero unaccounted weight.

Tests also exercise unauthorized opening/conversion, missing opening and unrelated
order rejection, rolled-stock return denial, invalid date/fractional/unbalanced
measurements, stale revisions, a second active instruction, concurrent different-key
posting with one winner, accepted replay, injected scrap-posting rollback/retry,
per-coil sequence continuity, ledger/balance reconciliation, sheet allocation,
Sales selection, Warehouse whitelist and parent-coil genealogy. New integration
regression `uat16-coil-conversion` is registered once in the standard runner.

The five older `production` regressions used obsolete fixtures: operator scrap
submission, missing current station responsibility, missing explicit dispatch,
and a public-completion rejection expectation that differed once responsibility
was supplied. Fixtures now use accepted manager classification and dispatch.
Authorization and production business guards were not weakened.

Earlier failed evidence is retained: the initial discovery run's five admission
failures are in `artifacts/tests/man01-verification/1798448380671-integration`.
Subsequent implementation runs exposed an internal-command test-helper mismatch,
a missing Production plan in an allocation fixture, a query using Identity row
locks inside a read-only transaction, and incomplete IPS command allowlists.
These were corrected. A run during migration authoring encountered checksum drift;
its failure is not counted as final evidence. No historical migration was edited.

Final evidence:

- [UAT-16 final PostgreSQL run](../../artifacts/tests/man01-verification/1798470354394-integration/integration.log)
  and [successful receipt](../../artifacts/tests/man01-verification/1798470354394-integration/receipt-integration.json):
  one complete representative regression passed, including Warehouse disclosure,
  actual Sales STOCK selection and Production allocation of individual sheets.
- [Affected regression run](../../artifacts/tests/man01-verification/1798470122615-integration/integration.log):
  32 Inventory discovery tests, four migration tests and all five corrected
  production tests passed. Its UAT-16 case failed at a Warehouse test-client
  login using the wrong fixture password; the final dedicated rerun above fixes
  that fixture and passes. The combined receipt remains a failed historical run.
- [Final Chromium log](../../artifacts/tests/man01-verification/1798470241773-browser/browser.log)
  and [receipt](../../artifacts/tests/uat16-chromium/run-I9O2WW/receipt.json): actual
  manager opening and order-independent instruction, assigned operator sheet
  measurements and manager classification passed, with no browser runtime
  exceptions. Exact LTR identifiers/ISO dates and 768px overflow checks passed;
  [desktop](../../artifacts/tests/uat16-chromium/run-I9O2WW/manager-completed.png)
  and [tablet](../../artifacts/tests/uat16-chromium/run-I9O2WW/manager-tablet.png)
  screenshots were inspected.
- [Affected unit tests](../../artifacts/tests/uat16-final/unit.log): 54 passed,
  none failed or skipped. Pinned TypeScript build and UI/UX skill verification
  passed. New/changed UAT-16 code passed ESLint after the added async UI call
  was explicitly marked and test query types were corrected. `git diff --check`
  passed.
- Whole changed-file ESLint is not green: three unchanged receiving-field
  `no-base-to-string` errors remain in `operator/app.ts`, also reproduced against
  the accepted baseline ([baseline evidence](../../artifacts/tests/uat16-final/baseline-app-lint.log),
  [current evidence](../../artifacts/tests/uat16-final/lint.log)). Full module
  boundaries also report the unchanged historical fixture's two private imports
  and dynamic import ([evidence](../../artifacts/tests/uat16-final/boundaries.log)).
  No new conversion boundary violation remains, and no checker exemption was
  added. These baseline issues remain open; a green whole-project gate is not
  claimed.

Independent engineering/security/database and UI source review identified and
closed missing IPS allowlist entries, mutable provenance, station races, missing
report attribution, duplicate opening handling, source issue closure, read-only
Identity-lock failure, query connection retention, duplicate DOM IDs, plaintext
pending intent and bidi date rendering. A separate reviewer inspected the
discovery correction; it preserves Warehouse disclosure fields. No blocking or
required static finding remains within the reviewed new implementation. The review
does not replace factory acceptance, broad security or crash-at-commit coverage.

Prior UAT-15 accepted classification/atomicity evidence is reused within its
recorded scope rather than treating it as proof of this new independent path.

## Remaining limits

The new independent-conversion path produces individual sheet identities. Existing
ordinary customer station result contracts retain their accepted aggregate-output
semantics; historical outputs are not split or supplied invented measurements.
Queries are bounded to 50 coils/instructions with unfinished instructions first;
full pagination and large-volume performance acceptance are not claimed. A command
accepts at most 30 individually measured sheets as a technical request bound;
successive instructions preserve the source sequence. Physical handling, scheduling
and unspecified cancellation procedures remain undefined.

Factory order-code identity and authorized correction/withdrawal of accepted
reports or posted inventory remain open. Internal UUIDs and Sales numbers are not
relabeled as factory codes. UAT-06–08 and unrestricted UAT-09–15 limitations remain
in force. Carry wider traceability to UAT-22 and security/isolation/performance to
UAT-23 without closing outstanding requirements. At that checkpoint no deployment,
development reset, manual UAT restart, commit or push had been performed.

## Development deployment — 2026-12-28

The Owner accepts the successful UAT-16 development deployment within the
verification scope recorded here. This scoped acceptance does not resolve the
remaining requirements or constitute unrestricted UAT-16 acceptance.

The Owner authorized deployment to the checkout-specific development installation.
Its configuration root matched this checkout, with PostgreSQL on loopback port
56449 and HTTP on port 56310. The supported Stop completed. The cluster helper
authenticated the configured data directory and PostgreSQL 18.6 identity. No reset,
cleanup, historical opening backfill or fabricated inventory conversion was performed.

The committed 0042 blob and launcher working file were byte-identical: 12,744 bytes,
127 LF line endings, no CRLF, and SHA-256
`3771c0ac9185faae6989bf3f6d87e1e41bdf9d6e5e87a3b05be17a5c8c183d2e`.
Converting that LF file to CRLF and back reproduces the committed bytes; the
reconstructed CRLF SHA-256 is
`c4d9217d5e27946066d3bf4a70dbd7e1cc4e1e588b4906e625fa954d0fa9d4a8`.
The earlier verification record states that its tested CRLF SQL content was
unchanged. Its exact original CRLF bytes or hash were not found in retained evidence,
so independent comparison to that original file is not claimed. The launcher reads
the verified working file directly through the supported migration loader.

An isolated PostgreSQL 18.6 run used the committed LF file through the normal
provisioning/migration workflow: all 42 ledger checksums matched; failed provisioning
rolled back, repeat provisioning succeeded and all 14 configured credentials matched
their stored hashes. PostgreSQL startup inside the execution sandbox failed with
Windows restricted-token error 87; the isolated check succeeded outside that sandbox.
The prior UAT-16 write and Chromium suites were not repeated.

Before development migration, the runner checked all 41 existing checksums and
reported only 0042 pending. The custom-format [backup](../../artifacts/backups/uat16-pre-migration-2026-12-28T22-41-19.324Z.dump)
is 304,928 bytes; `pg_restore -l` and full decoding succeeded. It was not restored.
The normal migration and runtime-grant workflow applied 0042. A subsequent runner
check found no pending migrations and verified **all 42 checksums** against the
loaded files; the 0042 ledger checksum is the LF SHA-256 above. Existing development
records were retained.

Focused runtime privilege checks found SELECT/INSERT/UPDATE and no DELETE on
`inventory.opened_coil` and `inventory.conversion_instruction`; SELECT/INSERT and
no UPDATE/DELETE on `inventory.conversion_fact` and `inventory.conversion_sheet`.
The runtime role cannot SELECT the migration ledger or CREATE in the Inventory
schema and has no superuser, createdb or createrole attribute. This is not a full
privilege audit. The [deployment verification script](../../artifacts/tests/uat16-deploy-local.mjs)
contains the exact checks.

The supported development launcher rebuilt and restarted the application at
`http://127.0.0.1:56310/`; `/health/ready` returned HTTP 200. Headless Chromium
opened the Production Manager and operator conversion workspaces and the Inventory
and Sales workspaces using existing demo accounts. Four conversion HTTP responses
were 200 and no browser runtime exception was observed. The [smoke script](../../artifacts/tests/uat16-deploy-browser.mjs)
used no operational fixtures; availability on empty screens does not repeat the
isolated write scenarios or prove arbitrary historical-data compatibility.

Unrestricted UAT-16 acceptance remains **BLOCKED**. The previously documented
baseline lint and module-boundary failures, unresolved factory order-code and
correction decisions, UAT-06–15 carry-forwards and verification limitations remain
open. Deployment is not manual factory UAT or unrestricted acceptance. No manual
UAT restart or push occurred; the deployment evidence was subsequently committed.
