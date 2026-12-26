---
id: IMPL-FACTORY-DEMO-001
title: Windows factory demonstration
phase: 12-implementation-planning
status: in_review
version: 1.0.0
owners: [delivery-lead]
depends_on: [GOV-CURRENT-001, PLAN-IMPLEMENTATION-BACKLOG-001, TOOL-UIUX-001]
last_reviewed: 2026-11-23
approval: null
---

# Windows factory demonstration

The UAT-10 development redeployment corrected demo provisioning for migration
0035: each synthetic staff account receives one organizational role with an empty
customer scope. The three dedicated station operators retain their explicitly
seeded administrator station permissions. Existing accounts are not rewritten on
repeat provisioning, so changed credentials, grants and account state remain
administrator-controlled. These are demo-only seeds; production initialization
does not create demo accounts. The existing Install operation can resume an
incomplete development initialization without another reset. See
[UAT-10 deployment evidence](../uat/UAT-10-GENERAL-OPERATOR.md#development-redeployment--2026-12-26).

MAN-UAT-01's Owner-approved [MAN-01-FR-001 administrator portal extension](../uat/manual/MAN-01-FR-001-ADMINISTRATOR-PORTAL.md)
adds account supervision/administration and read-only factory views. It preserves
existing demo data/credentials and prior UAT evidence; no new ZIP, commit, push or
UAT-06 is authorized. Activation/recovery and operational backup execution remain
blocked by the Owner-confirmed custodian/provider prerequisites.

UAT-01 corrected repeat demo provisioning: when the exact installation-scoped
COIL catalogue seed already exists, initialization preserves account and grant
changes without requiring the original purchase demo credential. A conflicting
seed fails closed; if the seed is absent, its original authorized command remains
required. See [UAT-01 evidence](../uat/UAT-01-ACCESS-MANAGEMENT.md). This is not a
release or factory acceptance.

The current development MES round is described in
[Production Execution development](P5B_MES_DEVELOPMENT.md). The Owner has paused
ZIP generation during iterative testing. Portable release and clean-machine
qualification evidence below describes the previous immutable demo, not the new
development candidate. No new portable release has been generated in this round.

The Owner authorized the demo finishing and distribution work from the integrated
P5b baseline `175ae8c7e2e2`. The demonstration serves Warehouse, Sales, Planning,
and individual Operators through the existing PostgreSQL application. It also
exposes the bounded Purchasing and Dispatch workspaces. The P5b software
acceptance decision remains with the Owner. P5c, factory UAT, the P4a deployment
gate and production rollout remain separate.

[Persian installation guide](FACTORY_DEMO_INSTALL_FA.md) and
[Persian presentation runbook](FACTORY_DEMO_RUNBOOK_FA.md).

## Local receipt review

Use the existing verified Windows runtime files in
`artifacts/tests/i1-environment`. From the repository root in PowerShell,
run `.\tools\demo\development.ps1 Install` once. It builds the source, creates a
separate synthetic development instance and opens `http://127.0.0.1:56310`.
The installer prints the private `Demo-Accounts.txt` path. Sign in as
`demo.warehouse` and follow the Persian runbook.

For a new working-tree revision, run `.\tools\demo\development.ps1 Stop` and then
`.\tools\demo\development.ps1 Start`. Start rebuilds the frontend assets. For an
empty synthetic ledger, Stop, run `.\tools\demo\development.ps1 Reset` and confirm
`RESET`, then Start. Ports 56310 and 56449 are for the development instance.
The Owner has deferred the next ZIP until explicit release approval.

The form uses the frozen Procurement calendar profile for both the picker and
manual validation. Its local Vazirmatn 33.003 WOFF2 is bundled with the SIL Open
Font License. Conditional fields follow the existing order relationship,
catalogue and quantity rules. [Vazirmatn release](https://github.com/rastikerdar/vazirmatn/releases/tag/v33.003).

## Local Sales review

Use Stop and Start to load this revision. The development launcher applies the
versioned database changes on startup and keeps the existing demo records.

### Scenario 1

Sales enters an editable customer order, reviews material, selects the supply
method and approves after one review. The approval records the order and its
MAKE assessment inside one Sales transaction and one auditable command outcome.
During an uncertain response the browser retains the encrypted request in the
same tab. Reopen Sales with the original account and customer, then use
**پیگیری با همان درخواست**. A definitive rejection keeps the demand available
for correction. A recovered approval reads the authoritative saved order.

Quantity by piece and exact dimensions in millimeters are stored as structured
order-line fields alongside optional grade and delivery instructions. Sheet
requires thickness, width and length. Coil requires thickness and width, with
length optional. Angle and Beam accept a length and the technical description
records the requested section. Other uses the technical description. Existing
weight-based orders retain their stored kilogram quantity. The existing immutable
JSONB records accommodate both shapes without a schema change.

The Sales material view uses inventory-unit identity, source receipt codes and
specifications, current location reference and eligible available kilograms.
The lookup is scoped to authorized Sales and the selected customer. Planning
sees piece requirements and advisory nominations with observed availability.
An approved piece order carries unresolved mass requirements. Planning can
record a separate technical input-weight basis. Piece-based STOCK still has no
piece-to-unit matching policy. Legacy kilogram workflows remain available.

- Sales follows customer selection, demand details, supply review and explicit
  decision. A new customer requires a name and a unique normalized code. The
  creation transaction grants the creator access only to the new customer.
- Sales product categories remain structural. A requested product name, optional
  proposed code and technical specifications are saved in the demand line and
  forwarded with its multiline description. These are customer requirements.
  A shared approved SKU catalogue and its approval workflow are open decisions.
- For MAKE, Sales can look for permitted source units by type and exact UUID.
  The assessment stores the proposed units and observed available kg as
  evidence. Planning sees the customer specification and latest eligibility.
  Inventory quantity, reservations, allocations and issues are changed only by
  their existing commands. Sales inventory details remain bounded by customer
  scope and the authorized Sales projection.
- Sales can record a reason and decline an unconfirmed order commercially.
  Technical, material and capacity referrals go to the customer's Planning queue.
  Planning records a reasoned feasibility result. Sales still owns the approval
  decision, which requires existing assessment evidence and a resolved referral.
  Declined demands and referral evidence are retained. Confirmed orders are
  outside this decline action.

## Local Production Planning review

Planning has customer-scoped workbench views for approved MAKE demand,
technical referrals, unreleased orders, released orders and orders in execution.
The default incoming MAKE view discovers demands from all customers with a
current exact ACT-PLAN grant. Opening a result establishes the exact customer
scope for its detail and commands. The remaining views keep the explicit
customer filter. Released list results include their saved route, and lookup
errors use a read-specific status message.

Open a demand to review customer requirements and Sales proposals. Resume a
related production order if applicable. Initial guided creation checks for an
unfinished order under the Sales-demand lock. Creating a separate order for the
same line is an explicit choice. This view does not calculate remaining split
demand.

The five progress markers sit within three tasks: order and route, materials,
and preparation for operators. Eligible Sales-nominated units are checked in
one scoped lookup and can be selected without a second inventory search.
Unavailable proposals remain visible as historical evidence. Manual inventory
search stays available for unproposed or replacement materials.
Routine creation, route saving and material assignment use direct actions.
The guided client supplies the observed route version when saving or releasing
and the observed unit and whole weight when issuing. These values are checked
under the relevant locks. Consequential confirmations explain the specific
effect. An uncertain request keeps its encrypted payload and idempotency key
for recovery in the same tab and customer scope. The order view reopens only
after current authorization and a fresh read.

Dimensional Sales demand retains its requested pieces and dimensions. Planning
records a separate, exact input weight and a documented technical basis before
creating a production order from that demand. This value is a manual plan.
Density, yields and nesting are outside the current catalogue and are not
inferred. Legacy kilogram demand follows its existing workflow.

`AllocateProductionMaterial` records an allocation and its selected inventory
unit atomically. An attached allocation is a plan. Physical issue exclusively
commits the entire unit to the production order. For example, an allocation of
110 kg can issue a 500 kg Coil. The 390 kg difference is not available inventory.
Consumption, reusable remainder and scrap come from actual production evidence.
The existing operator and disposition workflows retain ownership of those facts.
Release does not require material assignment first and does not start execution.
A released order with a saved, unstarted route and fully issued active
allocations displays readiness for operator handoff once the documented input
basis, when present, is covered. Readiness is derived. The existing operator
queue and predecessor checks are unchanged, and supplementary materials remain
a separate optional action.

### Final Planning remediation evidence

The Released workbench error originated in a successful list response whose
summary omitted the route expected by the renderer. Exact and related lookups
now expose the same saved route. Read failures use retrieval-specific messages.
The previous generic transport message incorrectly described a read or render
failure as a potentially unknown write.

Read-only examination of the Owner's existing released order confirmed a
three-station route, one 110 kg allocation and an active 500 kg whole-unit issue.
Its approved MAKE command had an empty payload, and neither of the other two
draft assessments contained a nomination. This historical demand therefore
has no recorded Sales source proposal to display. The related Sales identifier
also differs from the transposed identifier in the supplied directive.
The original approval and material records were preserved.

Browser verification covered direct nomination, independent selection and
replacement while retaining the original Sales evidence. Measured material
task actions were 1, 5 and 6 respectively. The direct path used the existing
documented input-weight basis without re-entering it. The other two paths each
required one inventory search. All three used one allocation action with no
additional confirmation page. Release and physical issue retained their
individual consequence reviews.

Verification passed 412 unit tests, the 34 affected PostgreSQL tests and a
10-test final Planning/security rerun, plus Planning, Sales and full P5b
Chromium rehearsals. Read-only live Chromium verified the Owner's saved order
through Released list, exact identifier and related demand with zero business
commands. The complete PostgreSQL integration suite was not run in this round.
Evidence is under ignored `artifacts/tests/factory-demo/planning-remediation*`
and `planning-owner-readonly`.

## Distribution and isolation

The ZIP contains the compiled application, migration SQL, lockfile-installed
production dependencies, Node 24.21.0, EDB PostgreSQL 18.6, the application-local
Visual C++ libraries and vendor notices. npm is required while building. The
extracted package uses Windows and its installed browser. Use regular licensed
Visual Studio 2022 Build Tools redistribution inputs for the app-local CRT.
The builder checks the SHA-256 for all runtime inputs. [Microsoft redistribution
terms](https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files).

The installation scripts bind to `127.0.0.1` on ports 56438 and 56300 by
default. State is private to the Windows user under
`%LOCALAPPDATA%\NavardKaranDemo\<installation directory hash>`. Each installation
generates separate cluster administrator, schema owner, application database role,
browser and personal-login secrets. The launcher checks the PostgreSQL port,
version, data path and start record before reuse or stop. It uses frozen migrations
and the restricted application grants. Installation creates two synthetic customers,
a receiving location, personal accounts and one Coil catalogue option. The empty
operational start lets presenters create receipts, orders, reservations and
production outputs through the application. This historical package description
predates the current single-role organizational staff model described above.

From the repository root on Windows, build with Node and the exact runtime archives
and x64 Microsoft redist directory shown here. Use a separate npm cache and
retain the vendor archives by their pinned hashes.

```powershell
node tools/demo/build.mjs NODE_ZIP PG_ZIP NPM_CACHE LICENSED_VC143_REDIST_DIR
```

The default builder exports the checked-out commit into fresh staging and writes the
ZIP and SHA-256 sidecar beneath the ignored `artifacts/tests/factory-demo/release`
directory. The manifest binds the commit, source inventory, runtime input hashes and
payload hashes. `--candidate` packages the current bounded working files and marks
the manifest accordingly. The builder can fetch lockfile entries into its separate
cache. ZIP members are sorted and use fixed timestamps, independent of staging
file metadata. Installation, data reset and operation use local payloads.

After a repository build, run the same-host ZIP rehearsal from the repository
root with `node tools/test/factory-demo-package.mjs PATH_TO_ZIP`. It verifies
the archive and payload digests, extracts to a directory with spaces and uses a
fresh local profile and the bundled executables. It records the browser version,
steps and archive hash in `artifacts/tests/factory-demo/package-proof.json`.

## UI/UX review

The project applied the verified offline UI/UX Pro Max 2.15.0 and Vercel
`web-design-guidelines` 1.1.0, newly installed from revision
`5a37a6329fbad3666c3207392a6a7c0110e92efb`. The bundled guideline SHA-256
matched the published pin. Independent review of the changed shell, execution
and recovery surfaces identified missing skip navigation, wrapping, focus and
committed-readback handling. The shell indicates the active workspace, supports
keyboard skipping of the authenticated navigation, and sizes the login action
consistently. A first visit shows the login form without an expired-session
warning. The operation preview shows exact destination, kind and source IDs.
After an accepted command, work and detail reload independently and failed readback
prompts the operator to refresh the recorded result. Dispatch presents the customer
name and LTR identifier as separate text. Exact quantities and identifiers retain
their application formats.

Chrome 157 ran in a dedicated browser profile against PostgreSQL 18.6.
The browser test passed receipt and Inventory readback, MAKE demand, planning
and material issue, operator station actions, post-commit readback failure,
same-request completion recovery, manager closure, separate STOCK reservation,
same-session form switching, and 96/11/3 kg material disposition. It exercised
keyboard skip navigation and focus, and checked reflow at 1920×1080, 1366×768,
390×844 and a 683 CSS-px viewport representative of 200% zoom at 1366 px.
The evidence directory is `artifacts/tests/factory-demo/after-final`.
Comparable login, receiving, Inventory, Sales and Planning screenshots are in
`artifacts/tests/factory-demo/before-comparable`. The baseline comparison run
ended at a viewport assertion before the Execution captures. Its earlier complete
rehearsal is retained in `artifacts/tests/factory-demo/before`.

## Release qualification

The fresh Windows check passed the isolated lockfile install, Node/npm preflight,
build, formatting, ESLint, import boundaries, TypeScript and 400 unit tests.
All 468 real PostgreSQL integration tests passed with zero failures or skips.
The suite includes P4 and P5 authorization, customer isolation, recovery,
transaction and concurrency regressions. The final browser run used the
checked-in P5b Chromium harness plus disposable PostgreSQL. No hosted CI or
factory performance qualification was executed.

On the development Windows host, a ZIP rehearsal used a separate directory and
local profile, Windows system directories on PATH, and the bundled Node and
PostgreSQL. The test verified extracted payload hashes, port-conflict recovery,
installation, role-scoped browser navigation, 110 kg receipt through manager
closure, exact-once completion recovery, repeated start and stop, ledger retention,
PostgreSQL immediate shutdown and restart, reset, reinstall and uninstall. Browser
HTTPS requests were blocked and the page issued only loopback requests in the
rehearsal. A separate same-host run exercised the extracted five CMD launchers.

**CLEAN_WINDOWS_INSTALLATION: PENDING EXTERNAL VERIFICATION.** The Owner confirmed
that an independent machine has yet to be designated. Hyper-V inventory access
was denied. Windows Sandbox and existing VirtualBox or VMware guests were not
available through the inspected local installations. The Persian installation
guide contains the external offline test steps.

The previously observed PostgreSQL termination cause remains unresolved.
Factory-scale performance, factory UAT and operational rollout remain outside
the synthetic demonstration evidence.
