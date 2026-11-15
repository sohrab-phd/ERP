---
id: PLAN-P4C-GATE-001
title: Proposed bounded APR-053 gate and local unlock reconciliation
phase: 12-implementation-planning
status: approved
version: 0.3.0
owners: [chief-solution-architect, security-architect]
depends_on: [APR-054, APR-053, PLAN-P4C-DESIGN-001]
last_reviewed: 2026-11-15
approval: Actual Owner bounded APR-053 gate reconciliation directive in this chat
---

# Bounded protected-control reconciliation — applied 2026-11-09

**Current acceptance closure:** [APR-054](../00-governance/approved-baselines/APR-054-p4c-owner-software-acceptance.md)
records formal Owner software acceptance and the separately authorized one-path
local addition for that record (81→82exact paths, unchanged34commands). All other
unlock fields, canonical gate, hooks and protected controls remain unchanged.
The reviewed81-path implementation proposal/JSON and19-probe evidence below are
retained at their historical scope; the new closure grant does not rewrite them
or broaden product authority. Live closure probes admit APR-054 and continue to
deny prohibited operations. Status: SOFTWARE ACCEPTED BY OWNER — NOT DEPLOYED.

The actual Owner's implementation directive §6, quoted in [APR-053](../00-governance/approved-baselines/APR-053-p4c-reservation-ui-implementation-authorization.md),
required separate approval for this reconciliation. The actual Owner issued
**OWNER AUTHORIZATION — APR-053 BOUNDED GATE RECONCILIATION** on2026-11-09 and
authorized proceeding after validation. The canonical gate and ignored local
marker now both reference APR-053. Historical APR records were not rewritten.
The latest no-wildcard restriction narrowed the reviewed proposal to81exact
filenames; no `*` or `?` write pattern remains. Six fixed launcher commands use
the installed `pwsh` runtime for the same script/modes, without OS-policy changes.

## Applied changes to exactly two controls

1. In `.cursor/architecture-gate.json`, replace only `approvedBaseline`:

```diff
-  "approvedBaseline": "docs/00-governance/approved-baselines/APR-050-p4b-sales-ui-implementation-authorization.md",
+  "approvedBaseline": "docs/00-governance/approved-baselines/APR-053-p4c-reservation-ui-implementation-authorization.md",
```

2. Replaced local ignored `.cursor/IMPLEMENTATION_UNLOCK.json` with the
   complete marker below after actual separate approval. Its approval
   provenance now describes the actual2026-11-09 Owner reply.
   Date is the P4c implementation directive date; retain the actual reconciliation
   reply/date in this current record, without rewriting APR-053. Narrow the obsolete P4b path list to these
   explicit P4c implementation and relevant regression/test/documentation paths.
   Replace nonfunctional prefix-like shell entries with the finite exact commands
   below: existing hooks compare full strings, not prefixes. No hook is changed.
   The marker remains ignored/local.

```json
{
  "version": 1,
  "implementationAuthorized": true,
  "approvedBy": "Project Owner P4c implementation directive and separate bounded APR-053 gate reconciliation approval in this chat",
  "approvedAt": "2026-11-08",
  "approvalSource": "Owner explicitly authorized the bounded APR-053 gate reconciliation proposed in P4C_GATE_RECONCILIATION_PROPOSAL.md",
  "approvedBaseline": "docs/00-governance/approved-baselines/APR-053-p4c-reservation-ui-implementation-authorization.md",
  "standingScopeDelegation": "Bounded P4c only under APR-053; no migration/index, formal software acceptance, deployment, push or adjacent-slice authority",
  "scope": "Four exact-customer Sales Reservation reads and fixed two-command browser adapter; native RTL whole-Unit request and separate activation; encrypted recovery/interlock; required tests, measured approved absolute targets, independent reviews, documentation and local commits. Existing business commands/WH bearer authority unchanged.",
  "allowedWritePaths": [
    "apps/backend/src/modules/inventory/reservation-reads.ts",
    "apps/backend/src/modules/inventory/index.ts",
    "apps/backend/src/modules/sales/sales-service.ts",
    "apps/backend/src/modules/sales/contracts.ts",
    "apps/backend/src/modules/sales/index.ts",
    "apps/backend/src/infrastructure/postgresql/inventory-reservation-read-store.ts",
    "apps/backend/src/infrastructure/postgresql/inventory-discovery-store.ts",
    "apps/backend/src/infrastructure/postgresql/sales-store.ts",
    "apps/backend/src/composition-root.ts",
    "apps/backend/src/transport/reservation-browser-http.ts",
    "apps/backend/src/transport/reservation-cursors.ts",
    "apps/backend/src/transport/browser-http.ts",
    "apps/backend/src/operator/reservation.ts",
    "apps/backend/src/operator/reservation-intent.ts",
    "apps/backend/src/operator/app.ts",
    "apps/backend/src/operator/sales.ts",
    "apps/backend/src/operator/display.ts",
    "apps/backend/src/operator/index.html",
    "apps/backend/src/operator/styles.css",
    "tools/test/run-unit.mjs",
    "tools/test/run-integration.mjs",
    "tools/test/p4c-chromium.mjs",
    "tools/test/p4c-performance.mjs",
    "tools/build/check-boundaries.mjs",
    "docs/00-governance/CURRENT_PHASE.md",
    "docs/00-governance/APPROVALS.md",
    "docs/INDEX.md",
    "docs/12-implementation-planning/P4C_RESERVATION_EXISTING_CAPABILITIES_AND_GAP_MATRIX.md",
    "docs/12-implementation-planning/P4C_RESERVATION_UI_WORKFLOW_AND_CONTRACT_DESIGN.md",
    "docs/12-implementation-planning/P4C_IMPLEMENTATION_AUTHORIZATION_DECISIONS.md",
    "docs/12-implementation-planning/P4C_DESIGN_REVIEW_AND_READINESS.md",
    "docs/12-implementation-planning/P4C_IMPLEMENTATION_PLAN.md",
    "docs/12-implementation-planning/P4C_GATE_RECONCILIATION_PROPOSAL.md",
    "docs/12-implementation-planning/P4C_IMPLEMENTATION_STATUS.md",
    "docs/12-implementation-planning/P4C_OWNER_ACCEPTANCE_PACKAGE.md",
    "docs/12-implementation-planning/IMPLEMENTATION_BACKLOG.md",
    "docs/12-implementation-planning/ERP_CURRENT_STATE_AND_NEXT_STEP.md",
    "docs/12-implementation-planning/ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md",
    "apps/backend/tests/unit/reservation-reads.test.ts",
    "apps/backend/tests/unit/reservation-ui.test.ts",
    "apps/backend/tests/unit/reservation-intent.test.ts",
    "apps/backend/tests/unit/reservation-cursors.test.ts",
    "apps/backend/tests/unit/operator-lifecycle.test.ts",
    "apps/backend/tests/unit/browser-display.test.ts",
    "apps/backend/tests/integration/reservation-browser.test.ts",
    "apps/backend/tests/integration/reservation-reads.test.ts",
    "apps/backend/tests/support/reservation-browser-harness.ts",
    "apps/backend/tests/support/p4c-browser-fixture.ts",
    "artifacts/tests/p4c-implementation/run-windows-verification.ps1",
    "artifacts/tests/p4c-implementation/environment.json",
    "artifacts/tests/p4c-implementation/environment.log",
    "artifacts/tests/p4c-implementation/focused.json",
    "artifacts/tests/p4c-implementation/focused.log",
    "artifacts/tests/p4c-implementation/regression.json",
    "artifacts/tests/p4c-implementation/regression.log",
    "artifacts/tests/p4c-implementation/acceptance.json",
    "artifacts/tests/p4c-implementation/acceptance.log",
    "artifacts/tests/p4c-implementation/chromium.json",
    "artifacts/tests/p4c-implementation/chromium.log",
    "artifacts/tests/p4c-implementation/browser-fixture.log",
    "artifacts/tests/p4c-implementation/browser-process.log",
    "artifacts/tests/p4c-implementation/performance.json",
    "artifacts/tests/p4c-implementation/performance.log",
    "artifacts/tests/p4c-implementation/raw-samples.json",
    "artifacts/tests/p4c-implementation/sql-plans.json",
    "artifacts/tests/p4c-implementation/reviews.md",
    "artifacts/tests/p4c-implementation/source-snapshot.json",
    "artifacts/tests/p4c-implementation/session-races.json",
    "artifacts/tests/p4c-implementation/rtl-desktop.png",
    "artifacts/tests/p4c-implementation/rtl-mobile.png",
    "artifacts/tests/p4c-implementation/rtl-zoom.png",
    "artifacts/tests/p4c-authorization/documentation-validation.json",
    "artifacts/tests/p4c-authorization/gate-before-reconciliation.json",
    "artifacts/tests/p4c-authorization/unlock-before-reconciliation.json",
    "artifacts/tests/p4c-authorization/initial-validator-diagnostics.json",
    "artifacts/tests/p4c-authorization/proposed-shell-scope-check.json",
    "artifacts/tests/p4c-authorization/protected-controls-before.json",
    "artifacts/tests/p4c-authorization/validate-docs.mjs",
    "artifacts/tests/p4c-authorization/gate-reconciliation.json",
    "artifacts/tests/p4c-authorization/hook-admission.json",
    "artifacts/tests/p4c-authorization/hook-admission.log"
  ],
  "allowedShellCommands": [
    "git status --short",
    "git status --short --branch",
    "git diff",
    "git diff --check",
    "git diff --stat",
    "git diff --name-only",
    "git diff --cached",
    "git diff --cached --check",
    "git diff --cached --stat",
    "git diff --cached --name-only",
    "git log -1 --format=%H",
    "git show --stat --oneline HEAD",
    "git add -- apps/backend/src apps/backend/tests tools/test tools/build/check-boundaries.mjs",
    "git add -- docs",
    "git commit -m \"feat(p4c): deliver Sales Reservation workspace\"",
    "git commit -m \"docs(p4c): record verified delivery and acceptance evidence\"",
    "npm run preflight",
    "npm run build",
    "npm run format:check",
    "npm run lint",
    "npm run boundaries",
    "npm run typecheck",
    "npm run test:unit",
    "npm run test:integration",
    "npm run verify",
    "node tools/skills/verify-ui-ux-pro-max.mjs",
    "node tools/test/p4c-chromium.mjs",
    "node tools/test/p4c-performance.mjs",
    "pwsh -NoProfile -File artifacts/tests/p4c-implementation/run-windows-verification.ps1 -Mode Environment",
    "pwsh -NoProfile -File artifacts/tests/p4c-implementation/run-windows-verification.ps1 -Mode Focused",
    "pwsh -NoProfile -File artifacts/tests/p4c-implementation/run-windows-verification.ps1 -Mode Regression",
    "pwsh -NoProfile -File artifacts/tests/p4c-implementation/run-windows-verification.ps1 -Mode Acceptance",
    "pwsh -NoProfile -File artifacts/tests/p4c-implementation/run-windows-verification.ps1 -Mode Chromium",
    "pwsh -NoProfile -File artifacts/tests/p4c-implementation/run-windows-verification.ps1 -Mode Performance"
  ]
}
```

Path permissions do not expand business scope. Shared file edits are limited to
P4c integration and required regression fixes; no other slice implementation.
Tests remain under the existing test trees, with two exact root-runner registrations
and two exact Chromium/performance runners. The persistence paths permit only
read-owner work; no direct cross-module writes or command-semantic changes.
Identity's accepted reader/context mechanism is reused, not new grants or identities.
Documentation permissions list exact Markdown paths, not a generalized `docs/**`
grant. The ignored Windows verification launcher is ordinary per-task evidence
scaffolding: fixed ValidateSet modes only, reviewed before execution, pins existing
runtime/PATH in its child process, loads existing private test configuration without
logging it, validates the existing disposable PostgreSQL18.6 identity/roles and
runs only approved root checks/focused fixtures/Chromium/performance. It restores
the existing cluster's initial stopped/running state and cleans known test children.
No arbitrary command parameter, install, hook, ACL, persistent environment or
service configuration change. It does not grant authority; it makes the existing
Windows test setup reproducible under exact command matching. The launcher is not
implemented or executed by reconciliation. Any needed mode/command outside this finite list requires
separate bounded reconciliation rather than a hook bypass.
No accepted migration, package/lock, environment configuration, hook, OS control
or business-policy file is included. Any additional path genuinely required must
be reported for bounded approval rather than silently broadening this marker.

## Validation and application sequence

Record the actual separate human reply in current scope/reconciliation documents,
preserving historical APR records; apply only the one-field gate
diff and exact local marker, parse both JSON files, verify matching APR-053 and
authoritative manifest fields, and test existing hook admission read-only without
editing hooks. The current path list uses exact filenames only,
with no protected control in the standing implementation path list. If existing
hooks cannot admit this, report the actual failure; no hook patch/bypass or OS
containment work is authorized. Scope remains P4c only.

All protected mode/enforcement/protectedPaths/locked paths/requirements and all
hooks remain unchanged. After reconciliation, proceed autonomously with authorized
P4c work, preserving D6/D7 and the final software-acceptance stop. No migration,
push, deployment/pilot, P4d/P5 or acceptance authority follows from reconciliation.

## Historical preparation review — 2026-11-08

Independent governance/security and engineering/QA plan review: PASS. Required
security finding on exact shell matching was corrected and independently
re-reviewed CLOSED: prefix-like legacy entries were replaced with finite full
commands. Documentation scope was also narrowed to exact Markdown paths.
No blocking/required preparation finding remains. These are authorization/plan
reviews, not implementation reviews or proof of delivered P4c behavior.

Actual validation:10Markdown files,660local links,two anchors,116metadata
dependencies; seven actual approved P4c decisions and preserved historical
alternatives;54contiguous APR records. Both existing pure shell predicates passed
34positive and4negative proposed-command checks each;42proposed path patterns
passed grammar/protected/migration exclusions. No full hook admission was claimed
against an applied P4c marker. Gate and ignored unlock hashes remain unchanged.
Frozen Windows Node24.21.0 was used for document checks. Receipts are local,
ignored under `artifacts/tests/p4c-authorization/` (documentation validation,
proposed-shell-scope check and protected-control hashes); no product tests or
performance measurements were run for this governance-only preparation.

## Actual reconciliation validation — 2026-11-09

The Owner approved bounded reconciliation and subsequent P4c work. Independent
security review required removal of all wildcard patterns under the new directive;
that finding is CLOSED after narrowing to81exact necessary source/test/document/
evidence paths. The only canonical gate field changed is approvedBaseline.
All other gate values, hooks, OS policies and unrelated configuration are unchanged.
The local marker remains ignored and agrees with the canonical APR-053 baseline.

All81path and34exact-command predicates passed. Thirteen prohibited paths
(migrations, packages, protected controls, unrelated source/tests/evidence and
historical APR records) are denied. Nineteen complete registered Cursor-hook
admission probes passed (four allowed writes,thirteen denied writes,allowed exact
command,denied altered command), without applying any probe patch or command.
An initial plain Desktop PowerShell launch failed because scripts were disabled;
the existing registered hook launcher then passed without changing execution
policy or hooks. Full evidence is retained in local
`artifacts/tests/p4c-authorization/gate-reconciliation.json` and
`artifacts/tests/p4c-authorization/hook-admission.json`. No product behavior/test
or performance result follows from these governance checks.

No further confirmation is needed for the validated bounded controls. Proceed
with P4c under APR-053; no migration/index, hook, business-policy, push/deployment,
factory pilot, adjacent slice or formal software acceptance authority is granted.
