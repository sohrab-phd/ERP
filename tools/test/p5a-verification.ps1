param([Parameter(Mandatory=$true)][ValidateSet('Environment','Focused','Regression','Acceptance','Chromium','Performance')][string]$Mode)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
Set-Location -LiteralPath $root
$out = Join-Path $root 'artifacts/tests/p5a-implementation'
[IO.Directory]::CreateDirectory($out) | Out-Null
$nodeDirectory = Join-Path $root 'artifacts/tests/i1-environment/node/node-v24.21.0-win-x64'
$node = Join-Path $nodeDirectory 'node.exe'
$npm = Join-Path $nodeDirectory 'node_modules/npm/bin/npm-cli.js'
$pgDirectory = Join-Path $root 'artifacts/tests/i1-environment/postgres/pgsql/bin'
$env:PATH = $nodeDirectory + ';' + $pgDirectory + ';' + $env:PATH
$env:NODE_ENV = 'test'
$receipt = Join-Path $out ($Mode.ToLowerInvariant()+'.json')
$log = Join-Path $out ($Mode.ToLowerInvariant()+'.log')
$prior = if (Test-Path -LiteralPath $receipt) { Get-Content -Raw -LiteralPath $receipt | ConvertFrom-Json } else { $null }
$started = [DateTimeOffset]::UtcNow
$success = $false
$commands = [Collections.Generic.List[string]]::new()
$diagnostics = [Collections.Generic.List[string]]::new()
function Run-Node([string[]]$Arguments) {
  $safeCommand = if ($Arguments -contains '-e') { 'node --env-file=.env.local [fixed guarded disposable-database probe]' } else { 'node '+($Arguments -join ' ') }
  $commands.Add($safeCommand)
  $diagnostics.Add($safeCommand)
  if ($Mode -ne 'Environment') { Add-Content -LiteralPath $log -Value $safeCommand }
  & $node @Arguments 2>&1 | ForEach-Object {
    $diagnostics.Add("$_")
    # Environment.log belongs exclusively to the Owner-started PostgreSQL process.
    if ($Mode -ne 'Environment') { Add-Content -LiteralPath $log -Value "$_" }
    Write-Host "$_"
  }
  if ($LASTEXITCODE -ne 0) { throw "Verification failed (exit $LASTEXITCODE): $safeCommand" }
}
function Run-Npm([string]$Name) { Run-Node @('--env-file=.env.local',$npm,'run',$Name) }
function Format-P5aFiles {
  $marker = Get-Content -Raw -LiteralPath '.cursor/IMPLEMENTATION_UNLOCK.json' | ConvertFrom-Json
  if ($marker.approvedBaseline -ne 'docs/00-governance/approved-baselines/APR-057-p5a-production-planning-ui-implementation-authorization.md') { throw 'P5a exact marker mismatch' }
  $paths = @($marker.allowedWritePaths | Where-Object { $_ -match '^(apps/backend/|tools/)' -and $_ -match '\.(ts|mjs|html|css)$' })
  if ($paths.Count -ne 44) { throw 'P5a supported formatter manifest must contain exactly44 paths' }
  $present = @($paths | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
  if ($present.Count) { Run-Node (@('node_modules/prettier/bin/prettier.cjs','--write')+$present) }
}
try {
  if (-not (Test-Path -LiteralPath $node) -or -not (Test-Path -LiteralPath '.env.local')) { throw 'Pinned Windows runtime or approved environment file unavailable' }
  if ((& $node --version) -ne 'v24.21.0') { throw 'Pinned Node mismatch' }
  if ((& $node $npm --version) -ne '11.19.0') { throw 'Pinned npm mismatch' }
  if ((& (Join-Path $pgDirectory 'pg_ctl.exe') --version) -ne 'pg_ctl (PostgreSQL) 18.6') { throw 'Pinned PostgreSQL mismatch' }
  $probe = @'
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {Pool} from 'pg';
import {validateTestDatabase} from './tools/db/reset-test.mjs';
assert.equal(process.platform,'win32');assert.equal(process.versions.node,'24.21.0');
assert.equal(JSON.parse(readFileSync('node_modules/prettier/package.json','utf8')).version,'3.9.9');
try {
  const endpoint=await fetch('http://127.0.0.1:9400/json/version',{signal:AbortSignal.timeout(1500),redirect:'manual'});
  const browser=await endpoint.json();
  console.log(JSON.stringify({dedicatedP5aChromium:{available:endpoint.ok,browser:browser.Browser,port:9400}}));
} catch(error) {
  console.log(JSON.stringify({dedicatedP5aChromium:{available:false,error:error.cause?.code??error.name,port:9400}}));
}
const identity=await validateTestDatabase();
assert.equal(new URL(identity.runtimeUrl).host,'127.0.0.1:55438');
const pidPath='artifacts/tests/i1-environment/pgdata/postmaster.pid';
assert.ok(existsSync(pidPath),'Owner-started isolated PostgreSQL PID record unavailable');
const before=readFileSync(pidPath,'utf8').trim().split(/\r?\n/u);
assert.equal(resolve(before[1]).toLowerCase(),resolve('artifacts/tests/i1-environment/pgdata').toLowerCase());assert.equal(Number(before[3]),55438);
const pool=new Pool({connectionString:identity.runtimeUrl,max:1,connectionTimeoutMillis:5000});pool.on('error',()=>undefined);
const activity = await pool.query("SELECT state,wait_event_type,wait_event,count(*)::int sessions,max(extract(epoch FROM(clock_timestamp()-query_start)))::float8 longest_seconds FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user AND pid<>pg_backend_pid() AND state<>'idle' GROUP BY state,wait_event_type,wait_event");
console.log(JSON.stringify({disposableRuntimeActivity:activity.rows}));
try {const {rows:[r]}=await pool.query("SELECT host(inet_server_addr()) address,inet_server_port() port,pg_postmaster_start_time() started,current_setting('server_encoding') encoding");assert.equal(r.address,'127.0.0.1');assert.equal(r.port,55438);assert.equal(r.encoding,'UTF8');const delta=new Date(r.started).getTime()-Number(before[2])*1000;assert.ok(delta>=0&&delta<=30000);assert.equal(readFileSync(pidPath,'utf8').trim().split(/\r?\n/u).slice(0,4).join('\n'),before.slice(0,4).join('\n'));console.log(JSON.stringify({node:process.versions.node,postgresql:'18.6',encoding:r.encoding,isolatedRoles:true,acknowledgedDisposableDatabase:true,clusterStartupDeltaMs:delta,chromiumAvailable:['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe'].some(existsSync)}));} finally {await pool.end();}
'@
  if ($Mode -ne 'Environment') {
    Format-P5aFiles
    Run-Npm 'build'
  }
  if ($Mode -eq 'Focused') {
    $unitNames = @('production-reads','production-cursors','production-ui','production-intent','inventory-production-discovery','operator-lifecycle','identity')
    $unitTests = @($unitNames | ForEach-Object { 'apps/backend/dist/tests/unit/'+$_+'.test.js' })
    foreach ($path in $unitTests) { if (-not (Test-Path -LiteralPath $path)) { throw "Required unit proof absent: $path" } }
    Run-Node (@('--env-file=.env.local','--test','--test-concurrency=1')+$unitTests)
  }
  if ($Mode -eq 'Acceptance') {
    # These gates do not require a database and must remain observable when an
    # external prerequisite is unavailable. The full root verify still runs below
    # only after the unchanged isolated-database guard succeeds.
    foreach ($name in @('preflight','format:check','lint','boundaries','typecheck')) { Run-Npm $name }
  }
  Run-Node @('--env-file=.env.local','--input-type=module','-e',$probe)
  switch ($Mode) {
    'Focused' {
      $names = @('integration/production-planning-reads','integration/production-planning-browser','integration/production-planning-recovery','integration/production-planning-concurrency','integration/production-planning-security','integration/identity')
      $tests = @($names | ForEach-Object { 'apps/backend/dist/tests/'+$_+'.test.js' })
      foreach ($path in $tests) { if (-not (Test-Path -LiteralPath $path)) { throw "Required proof absent: $path" } }
      Run-Node (@('--env-file=.env.local','--test','--test-concurrency=1')+$tests)
    }
    'Regression' { Run-Npm 'test:unit'; Run-Npm 'test:integration' }
    'Acceptance' { Run-Npm 'verify' }
    'Chromium' { Run-Node @('--env-file=.env.local','tools/test/p5a-chromium.mjs') }
    'Performance' { $env:P5A_PERF_RUN='1'; Run-Node @('--env-file=.env.local','tools/test/p5a-performance.mjs') }
  }
  $success = $true
} finally {
  $run = [pscustomobject]@{mode=$Mode;startedUtc=$started.ToString('o');finishedUtc=[DateTimeOffset]::UtcNow.ToString('o');success=$success;node='24.21.0';npm='11.19.0';postgresql='18.6';startedOrStoppedDatabaseProcesses=$false;commands=@($commands);diagnostics=@($diagnostics);log=[IO.Path]::GetFileName($log)}
  if ($Mode -in @('Chromium','Performance')) {
    $proof = if (Test-Path -LiteralPath $receipt) { Get-Content -Raw -LiteralPath $receipt | ConvertFrom-Json } else { [pscustomobject]@{complete=$false} }
    $launchers = @($prior.launcherRuns | Where-Object { $null -ne $_ })+@($run)
    $proof | Add-Member -NotePropertyName launcherRuns -NotePropertyValue $launchers -Force
    $proof | Add-Member -NotePropertyName latestLauncherSucceeded -NotePropertyValue $success -Force
    $proof | ConvertTo-Json -Depth 70 | Set-Content -LiteralPath $receipt -Encoding utf8
  } else {
    $history = if ($prior) { @($prior.previousRuns | Where-Object { $null -ne $_ })+@($prior | Select-Object * -ExcludeProperty previousRuns) } else { @() }
    $run | Add-Member -NotePropertyName previousRuns -NotePropertyValue $history
    $run | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $receipt -Encoding utf8
  }
}
if (-not $success) { exit 1 }
