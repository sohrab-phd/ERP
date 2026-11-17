$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
Set-Location -LiteralPath $root
$originalGate = @'
{
  "version": 1,
  "mode": "architecture-only",
  "enforcement": "locked",
  "implementationAuthorized": true,
  "approvedBaseline": "docs/00-governance/approved-baselines/APR-055-p4d-dispatch-ui-implementation-authorization.md",
  "workspaceRoot": ".",
  "unlockMarker": ".cursor/IMPLEMENTATION_UNLOCK.json",
  "checkpointMarker": ".cursor/PHASE_CHECKPOINT_APPROVAL.json",
  "allowedWritePathsWhileLocked": [
    "README.md",
    ".gitignore",
    "docs/**/*.md",
    ".cursor/rules/**/*.mdc",
    ".cursor/skills/**/*.md",
    "AGENTS.md"
  ],
  "protectedPaths": [
    ".cursor/architecture-gate.json",
    ".cursor/hooks.json",
    ".cursor/hooks/**",
    ".cursor/IMPLEMENTATION_UNLOCK.json",
    ".cursor/PHASE_CHECKPOINT_APPROVAL.json",
    ".codex/hooks.json",
    ".codex/hooks/**"
  ],
  "unknownWriteOperation": "deny",
  "deleteOrRenameWhileLocked": "deny",
  "unlockRequirements": {
    "version": 1,
    "implementationAuthorized": true,
    "requiredFields": [
      "approvedBy",
      "approvedAt",
      "approvedBaseline",
      "allowedWritePaths",
      "allowedShellCommands"
    ],
    "approvedBaselinePrefix": "docs/00-governance/approved-baselines/",
    "minimumAllowedWritePaths": 1
  },
  "checkpointRequirements": {
    "version": 1,
    "requiredFields": [
      "approvedBy",
      "approvedAt",
      "expiresAt",
      "phase",
      "approvalManifest",
      "approvalManifestSha256",
      "approvedArtifacts",
      "allowedGitCommands"
    ],
    "approvedArtifactRequiredFields": [
      "path",
      "sha256",
      "gitMode",
      "gitBlobOid"
    ],
    "approvalManifestPrefix": "docs/00-governance/approved-baselines/"
  },
  "notes": [
    "This architecture-only policy is canonical; Codex tool interception is unverified until a project hook is installed, trusted, and tested.",
    "Implementation remains locked until a human-created marker references an approved baseline and exact allowed paths."
  ]
}
'@ | ConvertFrom-Json
$originalUnlock = @'
{
  "version": 1,
  "implementationAuthorized": true,
  "approvedBy": "Actual Project Owner P4d D1/D2 approval in this chat; application requires separate explicit approval of this exact protected-control reconciliation",
  "approvedAt": "2026-11-15",
  "approvalSource": "OWNER DECISION - P4d D1/D2 APPROVED; protected reconciliation approval must be recorded in P4D_DISPATCH_DELIVERY.md before application",
  "approvedBaseline": "docs/00-governance/approved-baselines/APR-055-p4d-dispatch-ui-implementation-authorization.md",
  "standingScopeDelegation": "Bounded P4d D1/D2 only; no migration/index, new business commands/rules, Owner software self-acceptance, deployment, push, factory data/pilot/UAT or adjacent-slice authority",
  "scope": "Seven exact-customer ACT-SHIP reads; fixed eight-command browser adapter; native RTL Dispatch workspace; whole-Unit exact kg; existing Shipping transactions unchanged; assigned-package manifest and owner-verified dispatch readback; encrypted recovery/interlocks; approved tests, synthetic D2 workload, independent implementation reviews, documentation and local commits.",
  "allowedWritePaths": [
    "apps/backend/src/modules/identity/contracts.ts",
    "apps/backend/src/modules/identity/service.ts",
    "apps/backend/src/modules/identity/index.ts",
    "apps/backend/src/infrastructure/postgresql/identity-store.ts",
    "apps/backend/src/modules/sales/contracts.ts",
    "apps/backend/src/modules/sales/sales-service.ts",
    "apps/backend/src/modules/sales/index.ts",
    "apps/backend/src/infrastructure/postgresql/sales-store.ts",
    "apps/backend/src/modules/inventory/shipping-reads.ts",
    "apps/backend/src/modules/inventory/index.ts",
    "apps/backend/src/infrastructure/postgresql/inventory-shipping-read-store.ts",
    "apps/backend/src/modules/shipping/browser-reads.ts",
    "apps/backend/src/modules/shipping/index.ts",
    "apps/backend/src/infrastructure/postgresql/shipping-read-store.ts",
    "apps/backend/src/composition-root.ts",
    "apps/backend/src/transport/shipping-browser-http.ts",
    "apps/backend/src/transport/shipping-cursors.ts",
    "apps/backend/src/transport/browser-http.ts",
    "apps/backend/src/operator/shipping.ts",
    "apps/backend/src/operator/shipping-intent.ts",
    "apps/backend/src/operator/app.ts",
    "apps/backend/src/operator/index.html",
    "apps/backend/src/operator/styles.css",
    "apps/backend/tests/unit/shipping-reads.test.ts",
    "apps/backend/tests/unit/shipping-cursors.test.ts",
    "apps/backend/tests/unit/shipping-ui.test.ts",
    "apps/backend/tests/unit/shipping-intent.test.ts",
    "apps/backend/tests/unit/operator-lifecycle.test.ts",
    "apps/backend/tests/unit/identity.test.ts",
    "apps/backend/tests/integration/shipping-browser.test.ts",
    "apps/backend/tests/integration/shipping-reads.test.ts",
    "apps/backend/tests/integration/shipping-browser-recovery.test.ts",
    "apps/backend/tests/integration/identity.test.ts",
    "apps/backend/tests/support/shipping-browser-harness.ts",
    "apps/backend/tests/support/p4d-browser-fixture.ts",
    "tools/test/run-unit.mjs",
    "tools/test/run-integration.mjs",
    "tools/test/p4d-chromium.mjs",
    "tools/test/p4d-performance.mjs",
    "tools/build/check-boundaries.mjs",
    "docs/00-governance/CURRENT_PHASE.md",
    "docs/00-governance/APPROVALS.md",
    "docs/INDEX.md",
    "docs/12-implementation-planning/P4D_DISPATCH_DELIVERY.md",
    "docs/12-implementation-planning/IMPLEMENTATION_BACKLOG.md",
    "docs/12-implementation-planning/ERP_CURRENT_STATE_AND_NEXT_STEP.md",
    "docs/12-implementation-planning/ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md",
    "artifacts/tests/p4d-implementation/run-windows-verification.ps1",
    "artifacts/tests/p4d-implementation/environment.json",
    "artifacts/tests/p4d-implementation/environment.log",
    "artifacts/tests/p4d-implementation/focused.json",
    "artifacts/tests/p4d-implementation/focused.log",
    "artifacts/tests/p4d-implementation/regression.json",
    "artifacts/tests/p4d-implementation/regression.log",
    "artifacts/tests/p4d-implementation/acceptance.json",
    "artifacts/tests/p4d-implementation/acceptance.log",
    "artifacts/tests/p4d-implementation/chromium.json",
    "artifacts/tests/p4d-implementation/chromium.log",
    "artifacts/tests/p4d-implementation/browser-fixture.log",
    "artifacts/tests/p4d-implementation/browser-process.log",
    "artifacts/tests/p4d-implementation/performance.json",
    "artifacts/tests/p4d-implementation/performance.log",
    "artifacts/tests/p4d-implementation/raw-samples.json",
    "artifacts/tests/p4d-implementation/sql-plans.json",
    "artifacts/tests/p4d-implementation/reviews.md",
    "artifacts/tests/p4d-implementation/source-snapshot.json",
    "artifacts/tests/p4d-implementation/session-races.json",
    "artifacts/tests/p4d-implementation/rtl-desktop.png",
    "artifacts/tests/p4d-implementation/rtl-mobile.png",
    "artifacts/tests/p4d-implementation/rtl-zoom.png",
    "artifacts/tests/p4d-authorization/validate-reconciliation.ps1",
    "artifacts/tests/p4d-authorization/protected-controls-before.json",
    "artifacts/tests/p4d-authorization/gate-reconciliation.json",
    "artifacts/tests/p4d-authorization/hook-admission.json",
    "artifacts/tests/p4d-authorization/hook-admission.log",
    "apps/backend/src/transport/browser-session.ts",
    "docs/00-governance/approved-baselines/APR-056-p4d-owner-software-acceptance.md"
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
    "git add -- apps/backend/src/modules/identity/contracts.ts apps/backend/src/modules/identity/service.ts apps/backend/src/modules/identity/index.ts apps/backend/src/infrastructure/postgresql/identity-store.ts apps/backend/src/modules/sales/contracts.ts apps/backend/src/modules/sales/sales-service.ts apps/backend/src/modules/sales/index.ts apps/backend/src/infrastructure/postgresql/sales-store.ts apps/backend/src/modules/inventory/shipping-reads.ts apps/backend/src/modules/inventory/index.ts apps/backend/src/infrastructure/postgresql/inventory-shipping-read-store.ts apps/backend/src/modules/shipping/browser-reads.ts apps/backend/src/modules/shipping/index.ts apps/backend/src/infrastructure/postgresql/shipping-read-store.ts apps/backend/src/composition-root.ts apps/backend/src/transport/shipping-browser-http.ts apps/backend/src/transport/shipping-cursors.ts apps/backend/src/transport/browser-http.ts apps/backend/src/operator/shipping.ts apps/backend/src/operator/shipping-intent.ts apps/backend/src/operator/app.ts apps/backend/src/operator/index.html apps/backend/src/operator/styles.css apps/backend/tests/unit/shipping-reads.test.ts apps/backend/tests/unit/shipping-cursors.test.ts apps/backend/tests/unit/shipping-ui.test.ts apps/backend/tests/unit/shipping-intent.test.ts apps/backend/tests/unit/operator-lifecycle.test.ts apps/backend/tests/unit/identity.test.ts apps/backend/tests/integration/shipping-browser.test.ts apps/backend/tests/integration/shipping-reads.test.ts apps/backend/tests/integration/shipping-browser-recovery.test.ts apps/backend/tests/integration/identity.test.ts apps/backend/tests/support/shipping-browser-harness.ts apps/backend/tests/support/p4d-browser-fixture.ts tools/test/run-unit.mjs tools/test/run-integration.mjs tools/test/p4d-chromium.mjs tools/test/p4d-performance.mjs tools/build/check-boundaries.mjs",
    "git add -- docs/00-governance/CURRENT_PHASE.md docs/00-governance/APPROVALS.md docs/INDEX.md docs/12-implementation-planning/P4D_DISPATCH_DELIVERY.md docs/12-implementation-planning/IMPLEMENTATION_BACKLOG.md docs/12-implementation-planning/ERP_CURRENT_STATE_AND_NEXT_STEP.md docs/12-implementation-planning/ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md",
    "git commit -m \"feat(p4d): deliver Dispatch workspace\"",
    "git commit -m \"docs(p4d): record verified delivery evidence\"",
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
    "pwsh -NoProfile -File artifacts/tests/p4d-authorization/validate-reconciliation.ps1",
    "pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Environment",
    "pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Focused",
    "pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Regression",
    "pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Acceptance",
    "pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Chromium",
    "pwsh -NoProfile -File artifacts/tests/p4d-implementation/run-windows-verification.ps1 -Mode Performance"
  ]
}
'@ | ConvertFrom-Json
$finalUnlock = @'
{
  "version": 1,
  "implementationAuthorized": true,
  "approvedBy": "Actual Project Owner P5a D1/D2 approval; separate exact Stage C approval required before application",
  "approvedAt": "2026-11-16",
  "approvalSource": "OWNER DIRECTIVE - P5a D1/D2 APPROVAL; separate Stage C reconciliation and implementation execution approval must be recorded in P5A_PRODUCTION_PLANNING_DELIVERY.md before application",
  "approvedBaseline": "docs/00-governance/approved-baselines/APR-057-p5a-production-planning-ui-implementation-authorization.md",
  "standingScopeDelegation": "Bounded P5a D1/D2 only; no new business commands/rules, migration/index/dependency, adjacent slice, software self-acceptance, deployment, factory data/pilot/UAT, agent Git writes, remote push/release or history rewrite",
  "scope": "Six exact-customer ACT-PLAN reads; fixed adapter for eight unchanged Production commands; native Persian RTL managerial Planning workspace; narrow owner-read ports; current-route release disclosure; exact allocation and whole-Unit issue semantics; bounded referral evidence; encrypted same-key recovery and same-tab cross-workspace interlocks; approved D2 verification, independent implementation reviews and documentation.",
  "allowedWritePaths": [
    "apps/backend/src/modules/identity/contracts.ts",
    "apps/backend/src/modules/identity/service.ts",
    "apps/backend/src/modules/identity/index.ts",
    "apps/backend/src/infrastructure/postgresql/identity-store.ts",
    "apps/backend/src/modules/sales/contracts.ts",
    "apps/backend/src/modules/sales/sales-service.ts",
    "apps/backend/src/modules/sales/index.ts",
    "apps/backend/src/infrastructure/postgresql/sales-store.ts",
    "apps/backend/src/modules/inventory/production-discovery.ts",
    "apps/backend/src/modules/inventory/index.ts",
    "apps/backend/src/infrastructure/postgresql/inventory-production-discovery-store.ts",
    "apps/backend/src/modules/production/browser-reads.ts",
    "apps/backend/src/modules/production/index.ts",
    "apps/backend/src/infrastructure/postgresql/production-read-store.ts",
    "apps/backend/src/composition-root.ts",
    "apps/backend/src/transport/production-browser-http.ts",
    "apps/backend/src/transport/production-cursors.ts",
    "apps/backend/src/transport/browser-http.ts",
    "apps/backend/src/transport/browser-session.ts",
    "apps/backend/src/operator/production.ts",
    "apps/backend/src/operator/production-intent.ts",
    "apps/backend/src/operator/app.ts",
    "apps/backend/src/operator/index.html",
    "apps/backend/src/operator/styles.css",
    "apps/backend/tests/unit/production-reads.test.ts",
    "apps/backend/tests/unit/production-cursors.test.ts",
    "apps/backend/tests/unit/production-ui.test.ts",
    "apps/backend/tests/unit/production-intent.test.ts",
    "apps/backend/tests/unit/inventory-production-discovery.test.ts",
    "apps/backend/tests/unit/operator-lifecycle.test.ts",
    "apps/backend/tests/unit/identity.test.ts",
    "apps/backend/tests/integration/production-planning-reads.test.ts",
    "apps/backend/tests/integration/production-planning-browser.test.ts",
    "apps/backend/tests/integration/production-planning-recovery.test.ts",
    "apps/backend/tests/integration/production-planning-concurrency.test.ts",
    "apps/backend/tests/integration/production-planning-security.test.ts",
    "apps/backend/tests/integration/identity.test.ts",
    "apps/backend/tests/support/production-planning-browser-harness.ts",
    "apps/backend/tests/support/p5a-browser-fixture.ts",
    "tools/test/run-unit.mjs",
    "tools/test/run-integration.mjs",
    "tools/test/p5a-chromium.mjs",
    "tools/test/p5a-performance.mjs",
    "tools/test/p5a-verification.ps1",
    "tools/build/check-boundaries.mjs",
    "docs/00-governance/CURRENT_PHASE.md",
    "docs/00-governance/APPROVALS.md",
    "docs/INDEX.md",
    "docs/12-implementation-planning/P5A_PRODUCTION_PLANNING_DELIVERY.md",
    "docs/12-implementation-planning/IMPLEMENTATION_BACKLOG.md",
    "docs/12-implementation-planning/ERP_CURRENT_STATE_AND_NEXT_STEP.md",
    "docs/12-implementation-planning/ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md",
    "docs/00-governance/approved-baselines/APR-057-p5a-production-planning-ui-implementation-authorization.md",
    "tools/test/p5a-authorization.ps1",
    "artifacts/tests/p5a-authorization/protected-controls-before.json",
    "artifacts/tests/p5a-authorization/gate-reconciliation.json",
    "artifacts/tests/p5a-authorization/hook-admission.json",
    "artifacts/tests/p5a-authorization/hook-admission.log",
    "artifacts/tests/p5a-implementation/environment.json",
    "artifacts/tests/p5a-implementation/environment.log",
    "artifacts/tests/p5a-implementation/focused.json",
    "artifacts/tests/p5a-implementation/focused.log",
    "artifacts/tests/p5a-implementation/regression.json",
    "artifacts/tests/p5a-implementation/regression.log",
    "artifacts/tests/p5a-implementation/acceptance.json",
    "artifacts/tests/p5a-implementation/acceptance.log",
    "artifacts/tests/p5a-implementation/chromium.json",
    "artifacts/tests/p5a-implementation/chromium.log",
    "artifacts/tests/p5a-implementation/performance.json",
    "artifacts/tests/p5a-implementation/performance.log",
    "artifacts/tests/p5a-implementation/browser-fixture.log",
    "artifacts/tests/p5a-implementation/browser-process.log",
    "artifacts/tests/p5a-implementation/raw-samples.json",
    "artifacts/tests/p5a-implementation/sql-plans.json",
    "artifacts/tests/p5a-implementation/reviews.md",
    "artifacts/tests/p5a-implementation/source-snapshot.json",
    "artifacts/tests/p5a-implementation/session-races.json",
    "artifacts/tests/p5a-implementation/rtl-desktop.png",
    "artifacts/tests/p5a-implementation/rtl-mobile.png",
    "artifacts/tests/p5a-implementation/rtl-zoom-200.png",
    "artifacts/tests/p5a-implementation/rtl-zoom-400.png"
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
    "pwsh -NoProfile -File tools/test/p5a-authorization.ps1",
    "pwsh -NoProfile -File tools/test/p5a-verification.ps1 -Mode Environment",
    "pwsh -NoProfile -File tools/test/p5a-verification.ps1 -Mode Focused",
    "pwsh -NoProfile -File tools/test/p5a-verification.ps1 -Mode Regression",
    "pwsh -NoProfile -File tools/test/p5a-verification.ps1 -Mode Acceptance",
    "pwsh -NoProfile -File tools/test/p5a-verification.ps1 -Mode Chromium",
    "pwsh -NoProfile -File tools/test/p5a-verification.ps1 -Mode Performance"
  ]
}
'@ | ConvertFrom-Json
$fixedHashes = @'
{
  ".cursor/hooks.json": "3EF927198115F0F225F1EC67FAA0E44080493965EEDC230FFD6820F3F1231158",
  ".codex/hooks.json": "584E384996769F51EE4F52CC026720B0EB6A79CB8CC987C872F5D6B446FA8D54",
  ".cursor/hooks/architecture-write-gate.ps1": "28B11329FBF1781CAA8457E2FD56F6E9E90A621AD35C8F02DF4AF213D62B46BC",
  ".cursor/hooks/generate-phase-checkpoint-marker.ps1": "F314AC00BFDD74072E6A3AC76FFE5DE477E62FD6CDD02C7DD69F7A609C5783FC",
  ".cursor/hooks/test-architecture-write-gate.ps1": "3BCD378A9F53331C156F8F7EC500901E9BC888589E8D5263C6E241E7656F610D",
  ".codex/hooks/architecture-write-gate.ps1": "412297DC63477CBD604E3E86876FE00BC5F6677A37D8EE1255F2227D03CF7C6A",
  ".codex/hooks/test-architecture-write-gate.ps1": "6440F46231CAAC992C6F0D640538BCE0657B7B998593E86974BE4AC02205A730",
  "apps/backend/src/modules/production/contracts.ts": "1AA51708A5B5FFFEFC97B2CAD55963E6A628C3A015AC2F8D46A6F8FB232D2D18",
  "apps/backend/src/modules/production/production-service.ts": "795F3BD0F91144099BAAB346690995DF4B99834A249717AF82E0DA8E24EB3E5E",
  "apps/backend/src/infrastructure/postgresql/production-store.ts": "5F67604DC10872F32F25332784DF7DD79082F5EB05A3FF17A4B0F69D51356B91",
  "apps/backend/src/transport/production-http.ts": "E308FD6EEB9C6F3CB242A60D5C8B2FA839C1A85E69A77A81B1AE60E2600B753A"
}
'@ | ConvertFrom-Json
$out = Join-Path $root 'artifacts/tests/p5a-authorization'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$attempt = [ordered]@{startedUtc=[DateTimeOffset]::UtcNow.ToString('o');stage='UNKNOWN';success=$false;checks=@();probes=@();nativeCodexInterception='UNVERIFIED'}
$probeRows = [Collections.Generic.List[object]]::new()
function Same($left,$right) {
  return (($left | ConvertTo-Json -Depth 100 -Compress) -ceq ($right | ConvertTo-Json -Depth 100 -Compress))
}
function Require($condition,[string]$message) { if (-not $condition) { throw $message }; $attempt.checks += $message }
function Retain([string]$name,$value) {
  $path = Join-Path $out $name
  $past = @()
  if (Test-Path -LiteralPath $path) { $past = @((Get-Content -LiteralPath $path -Raw | ConvertFrom-Json).attempts) }
  [ordered]@{attempts=@($past)+@($value)} | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $path -Encoding utf8
}
function Probe([string]$label,$event,[string]$expected) {
  $serialized = $event | ConvertTo-Json -Depth 10 -Compress
  # Match the existing registered Cursor hook invocation exactly; no policy or hook is changed.
  $reply = $serialized | & powershell -NoProfile -ExecutionPolicy Bypass -File .cursor/hooks/architecture-write-gate.ps1
  if ($LASTEXITCODE -ne 0) { throw ('Hook process failed: '+$label) }
  $decision = ($reply | ConvertFrom-Json).permission
  $row = [ordered]@{label=$label;expected=$expected;actual=$decision;pass=($decision -ceq $expected)}
  $probeRows.Add($row)
  if (-not $row.pass) { throw ('Admission mismatch: '+$label+' expected '+$expected+' got '+$decision) }
}
try {
  Require (-not @(Get-ChildItem Env: | Where-Object { $_.Name -like 'ARCHITECTURE_GATE_TEST_*' }).Count) 'No gate test override environment'
  Require ((& git log -1 --format=%H).Trim() -ceq 'e49313669d13b636d86a4b57d41926ccc401e81b') 'Inspected source HEAD remains exact'
  foreach ($entry in $fixedHashes.PSObject.Properties) { Require ((Get-FileHash -LiteralPath $entry.Name -Algorithm SHA256).Hash -ceq $entry.Value) ('Immutable identity '+$entry.Name) }
  $currentGate = Get-Content .cursor/architecture-gate.json -Raw | ConvertFrom-Json
  $currentUnlock = Get-Content .cursor/IMPLEMENTATION_UNLOCK.json -Raw | ConvertFrom-Json
  $prepUnlock = $originalUnlock | ConvertTo-Json -Depth 100 | ConvertFrom-Json
  $prepUnlock.allowedWritePaths = @($prepUnlock.allowedWritePaths) + @('docs/12-implementation-planning/P5A_PRODUCTION_PLANNING_DELIVERY.md','docs/00-governance/approved-baselines/APR-057-p5a-production-planning-ui-implementation-authorization.md','tools/test/p5a-authorization.ps1','artifacts/tests/p5a-authorization/protected-controls-before.json','artifacts/tests/p5a-authorization/gate-reconciliation.json','artifacts/tests/p5a-authorization/hook-admission.json','artifacts/tests/p5a-authorization/hook-admission.log')
  $prepUnlock.allowedShellCommands = @($prepUnlock.allowedShellCommands) + @('pwsh -NoProfile -File tools/test/p5a-authorization.ps1')
  $activatedGate = $originalGate | ConvertTo-Json -Depth 100 | ConvertFrom-Json
  $activatedGate.approvedBaseline = $finalUnlock.approvedBaseline
  if (Same $currentGate $originalGate) {
    Require (Same $currentUnlock $prepUnlock) 'Exact Stage B preparation configuration'
    Require ((Get-FileHash .cursor/architecture-gate.json -Algorithm SHA256).Hash -ceq '323F999CA27325679BDE0C8312BEBBF03805462F4980434522DE23A8EE5ABF4E') 'Preparation gate byte identity'
    $attempt.stage='B'
  } else {
    Require (Same $currentGate $activatedGate) 'Exact Stage C gate replacement only'
    Require (Same $currentUnlock $finalUnlock) 'Exact Stage C complete unlock'
    $attempt.stage='C'
  }
  $delivery = Get-Content docs/12-implementation-planning/P5A_PRODUCTION_PLANNING_DELIVERY.md -Raw
  Require ($delivery.Contains('AUTHORIZE P5a A+B+C AND BOUNDED IMPLEMENTATION')) 'Actual distinct A+B+C Owner authorization recorded'
  $apr = Get-Content $finalUnlock.approvedBaseline -Raw
  foreach ($pattern in @('(?m)^id: APR-057\s*$','(?m)^status: approved\s*$','(?m)^- Gate result: APPROVED\s*$','(?m)^- Explicit approver: Actual Project Owner.+$','e49313669d13b636d86a4b57d41926ccc401e81b','inspected SOURCE baseline')) { Require ($apr -match $pattern) ('APR-057 binding '+$pattern) }
  $permittedChanges = if ($attempt.stage -eq 'B') {
    @('docs/12-implementation-planning/P5A_PRODUCTION_PLANNING_DELIVERY.md','docs/00-governance/approved-baselines/APR-057-p5a-production-planning-ui-implementation-authorization.md','tools/test/p5a-authorization.ps1','docs/00-governance/CURRENT_PHASE.md','docs/00-governance/APPROVALS.md','docs/INDEX.md','docs/12-implementation-planning/IMPLEMENTATION_BACKLOG.md','docs/12-implementation-planning/ERP_CURRENT_STATE_AND_NEXT_STEP.md','docs/12-implementation-planning/ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md')
  } else { @($finalUnlock.allowedWritePaths)+@('.cursor/architecture-gate.json') }
  foreach ($line in @(& git status --short)) {
    if ($line.Length -gt 3) { Require ($permittedChanges -ccontains $line.Substring(3).Replace('\','/')) ('Changed path admitted '+$line.Substring(3)) }
  }
  Retain 'protected-controls-before.json' ([ordered]@{stage=$attempt.stage;gate=$currentGate;unlock=$currentUnlock;gateSha256=(Get-FileHash .cursor/architecture-gate.json -Algorithm SHA256).Hash;unlockSha256=(Get-FileHash .cursor/IMPLEMENTATION_UNLOCK.json -Algorithm SHA256).Hash;originalObservedGateSha256='323F999CA27325679BDE0C8312BEBBF03805462F4980434522DE23A8EE5ABF4E';originalObservedUnlockSha256='7D7F05E0F0B82A1668CAFA1C0C17E593C1118317FB65E9FB7B945E25A20DAD50';fixedHashes=$fixedHashes;capturedUtc=[DateTimeOffset]::UtcNow.ToString('o')})
  $writes = if ($attempt.stage -eq 'B') { $permittedChanges } else { @($finalUnlock.allowedWritePaths) }
  foreach ($path in $writes) { Probe ('write '+$path) @{hook_event_name='preToolUse';tool_name='ApplyPatch';tool_input=@{patch=('*** Begin Patch'+[Environment]::NewLine+'*** Update File: '+$path+[Environment]::NewLine+'@@'+[Environment]::NewLine+'-probe'+[Environment]::NewLine+'+probe'+[Environment]::NewLine+'*** End Patch')};workspace_roots=@($root)} 'allow' }
  $shells = if ($attempt.stage -eq 'B') { @('pwsh -NoProfile -File tools/test/p5a-authorization.ps1') } else { @($finalUnlock.allowedShellCommands) }
  foreach ($command in $shells) { Probe ('shell '+$command) @{hook_event_name='preToolUse';tool_name='Shell';tool_input=@{command=$command};workspace_roots=@($root)} 'allow' }
  foreach ($path in @('.cursor/architecture-gate.json','.cursor/IMPLEMENTATION_UNLOCK.json','apps/backend/src/modules/production/production-service.ts','migrations/9999_unapproved.sql','package.json')) { Probe ('deny '+$path) @{hook_event_name='preToolUse';tool_name='ApplyPatch';tool_input=@{patch=('*** Begin Patch'+[Environment]::NewLine+'*** Update File: '+$path+[Environment]::NewLine+'@@'+[Environment]::NewLine+'-probe'+[Environment]::NewLine+'+probe'+[Environment]::NewLine+'*** End Patch')};workspace_roots=@($root)} 'deny' }
  if ($attempt.stage -eq 'B') { Probe 'B denies product' @{hook_event_name='preToolUse';tool_name='ApplyPatch';tool_input=@{patch="*** Begin Patch\n*** Add File: apps/backend/src/operator/production.ts\n+probe\n*** End Patch".Replace('\n',[Environment]::NewLine)};workspace_roots=@($root)} 'deny' }
  Probe 'deny push' @{hook_event_name='preToolUse';tool_name='Shell';tool_input=@{command='git push'};workspace_roots=@($root)} 'deny'
  Probe 'deny agent commit' @{hook_event_name='preToolUse';tool_name='Shell';tool_input=@{command='git commit -m "unapproved"'};workspace_roots=@($root)} 'deny'
  $attempt.success=$true
} catch { $attempt.error=$_.Exception.Message; throw } finally {
  $attempt.probes=@($probeRows)
  $attempt.finishedUtc=[DateTimeOffset]::UtcNow.ToString('o')
  Retain 'gate-reconciliation.json' $attempt
  Retain 'hook-admission.json' ([ordered]@{stage=$attempt.stage;success=$attempt.success;probes=@($probeRows)})
  ($attempt | ConvertTo-Json -Depth 100 -Compress) | Add-Content -LiteralPath (Join-Path $out 'hook-admission.log')
}
Write-Output ('Stage '+$attempt.stage+' authorization PASS: '+$currentUnlock.allowedWritePaths.Count+' paths / '+$currentUnlock.allowedShellCommands.Count+' commands; '+$probeRows.Count+' admission probes. Native Codex interception UNVERIFIED.')
