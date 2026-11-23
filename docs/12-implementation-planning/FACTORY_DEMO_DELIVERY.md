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

The Owner authorized the demo finishing and distribution work from the integrated
P5b baseline `175ae8c7e2e2`. The demonstration serves Warehouse, Sales, Planning,
and individual Operators through the existing PostgreSQL application. It also
exposes the bounded Purchasing and Dispatch workspaces. The P5b software
acceptance decision remains with the Owner. P5c, factory UAT, the P4a deployment
gate and production rollout remain separate.

[Persian installation guide](FACTORY_DEMO_INSTALL_FA.md) and
[Persian presentation runbook](FACTORY_DEMO_RUNBOOK_FA.md).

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
production outputs through the application. The account used for disposition has
customer-scoped OP and the accepted PLAN disposition grant.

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
