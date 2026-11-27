param(
  [ValidateSet('Install', 'Start', 'Stop', 'Reset')]
  [string] $Action = 'Start'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$nodeDirectory = Join-Path $root 'artifacts/tests/i1-environment/node/node-v24.21.0-win-x64'
$node = Join-Path $nodeDirectory 'node.exe'
$npm = Join-Path $nodeDirectory 'node_modules/npm/bin/npm-cli.js'
$pg = Join-Path $root 'artifacts/tests/i1-environment/postgres/pgsql/bin/postgres.exe'
foreach ($file in @($node, $npm, $pg)) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Pinned local runtime missing: $file" }
}
$previousPath = $env:Path
Push-Location -LiteralPath $root
try {
  $env:Path = "$nodeDirectory;$previousPath"
  function Invoke-Demo([string[]] $Arguments) {
    & $node @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Demo command failed with exit $LASTEXITCODE." }
  }
  if ($Action -in @('Install', 'Start')) {
    Invoke-Demo @($npm, 'run', 'build')
  }
  if ($Action -eq 'Install') {
    Invoke-Demo @('tools/demo/launch.mjs', 'install', '56449,56310', '--development')
  }
  $operation = if ($Action -eq 'Install') { 'start' } else { $Action.ToLowerInvariant() }
  Invoke-Demo @('tools/demo/launch.mjs', $operation, '--development')
} finally {
  Pop-Location
  $env:Path = $previousPath
}
