import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
const argv = process.argv.slice(2);
if (
  process.platform !== 'win32' ||
  process.arch !== 'x64' ||
  ![4, 5].includes(argv.length) ||
  (argv[4] && !['--candidate', '--stage-only'].includes(argv[4]))
)
  throw new Error(
    'Use: node tools/demo/build.mjs NODE_ZIP PG_ZIP NPM_CACHE LICENSED_VC143_REDIST_DIR [--candidate|--stage-only]',
  );
const [nodeZip, pgZip, cache, vcDir] = argv.slice(0, 4).map((path) => resolve(path));
const stageOnly = argv[4] === '--stage-only';
const candidate = argv[4] === '--candidate' || stageOnly;
const nodeVersion = '24.21.0';
const demoVersion = '0.1.0-demo.1';
const pins = {
  node: {
    version: nodeVersion,
    source: 'https://nodejs.org/dist/v24.21.0/node-v24.21.0-win-x64.zip',
    sha256: '158f7685b44de51f6c0df1d153526cbcd3e1bc739a8dfc607721cef75de9e541',
  },
  postgres: {
    version: '18.6-5',
    source: 'https://get.enterprisedb.com/postgresql/postgresql-18.6-5-windows-x64-binaries.zip',
    sha256: 'e2246ba91d22345bc3d017586c09ede52d9df180b1eeb480f050445f1cad84e2',
  },
  visualCpp: {
    version: '14.44.35112.1',
    source: 'https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files',
    files: {
      'msvcp140.dll': '1e2e2bcb916931f0ee6d0a567212511244e7442da574757c331c1b91087f2a0f',
      'vcruntime140.dll': '60b813f8b87ff4fa344f081c163c1a2234b5e3e41f748721c28fbdecbcfecb8a',
      'vcruntime140_1.dll': 'e30b3f4979b63b50438d061858c9cde962f4494e585c627a11c98b6c5b7b2592',
    },
  },
};
const guides = ['FACTORY_DEMO_INSTALL_FA.md', 'FACTORY_DEMO_RUNBOOK_FA.md'];
const guideDirectory = 'docs/12-implementation-planning';
const sourcePaths = [
  '.node-version',
  '.npmrc',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.base.json',
  'apps/backend',
  'packages/shared-kernel',
  'database/migrations',
  'tools/build',
  'tools/demo',
  'tools/db',
  ...guides.map((file) => guideDirectory + '/' + file),
];
const work = async (command, args, { cwd = root, capture = false, env } = {}) => {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0)
    throw new Error(`${command} failed (${result.error?.code ?? result.status}).`);
  return result.stdout?.trim();
};
async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
async function files(directory, prefix = '') {
  const paths = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) paths.push(...(await files(join(directory, entry.name), path + '/')));
    else if (entry.isFile()) paths.push(path);
    else throw new Error('Unexpected link in package staging: ' + path);
  }
  return paths.sort();
}
async function copy(from, to, path, target = path) {
  const destination = join(to, target);
  await mkdir(dirname(destination), { recursive: true });
  await cp(join(from, path), destination, { recursive: true, errorOnExist: true, force: false });
}
async function removeScratch(scratch) {
  if ((await realpath(scratch)) !== scratch)
    throw new Error('Refusing to remove redirected staging directory.');
  await rm(scratch, { recursive: true, maxRetries: 3, retryDelay: 200 });
}

async function zipFiles(directory, list, destination) {
  const powershell = join(
    process.env.SystemRoot,
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  // Create entries from sorted names and content. Windows tar adds volatile
  // filesystem timestamps to ZIP extra fields even with a fixed modification time.
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stamp = [DateTimeOffset]::new(2026, 1, 1, 12, 0, 0, [TimeSpan]::Zero)
$zip = [IO.Compression.ZipFile]::Open($env:NAVARD_DEMO_ZIP, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($path in [IO.File]::ReadAllLines($env:NAVARD_DEMO_ZIP_LIST)) {
    $entry = $zip.CreateEntry($path, [IO.Compression.CompressionLevel]::Optimal)
    $entry.LastWriteTime = $stamp
    $inputFile = [IO.File]::OpenRead([IO.Path]::Combine($env:NAVARD_DEMO_ZIP_ROOT, $path))
    try {
      $outputFile = $entry.Open()
      try { $inputFile.CopyTo($outputFile) } finally { $outputFile.Dispose() }
    } finally { $inputFile.Dispose() }
  }
} finally { $zip.Dispose() }
`;
  // EncodedCommand preserves the fixed multi-line script through Windows
  // native argument parsing. Paths go through literal .NET file APIs.
  await work(
    powershell,
    [
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64'),
    ],
    {
      env: {
        ...process.env,
        NAVARD_DEMO_ZIP: destination,
        NAVARD_DEMO_ZIP_LIST: list,
        NAVARD_DEMO_ZIP_ROOT: directory,
      },
    },
  );
}

const tar = join(process.env.SystemRoot, 'System32', 'tar.exe');
const commit = await work('git', ['rev-parse', 'HEAD'], { capture: true });
if (!/^[0-9a-f]{40}$/u.test(commit)) throw new Error('Cannot resolve release source commit.');
const [nodeHash, pgHash] = await Promise.all([digest(nodeZip), digest(pgZip)]);
if (nodeHash !== pins.node.sha256 || pgHash !== pins.postgres.sha256)
  throw new Error('Runtime archive checksum differs from the pinned upstream artifact.');
for (const [file, hash] of Object.entries(pins.visualCpp.files))
  if ((await digest(join(vcDir, file))) !== hash)
    throw new Error('Microsoft runtime checksum mismatch: ' + file);

const output = join(root, 'artifacts', 'tests', 'factory-demo', 'release');
await mkdir(output, { recursive: true });
const outputRoot = await realpath(output);
if (!outputRoot.toLowerCase().startsWith(root.toLowerCase() + sep))
  throw new Error('Refusing package staging outside the workspace.');
const scratch = await mkdtemp(join(outputRoot, 'build-'));
const source = join(scratch, 'source');
const packageDir = join(scratch, 'package');
const runtime = join(scratch, 'runtime');
const archiveName = `NavardKaran-${demoVersion}-${commit.slice(0, 12)}${candidate ? '-candidate' : ''}-win-x64.zip`;
try {
  for (const path of [source, packageDir, runtime]) await mkdir(path);
  if (candidate) {
    const manifest = await work(
      'git',
      ['ls-files', '-c', '-o', '--exclude-standard', '--', ...sourcePaths],
      {
        capture: true,
      },
    );
    for (const path of new Set(manifest.split(/\r?\n/u))) await copy(root, source, path);
  } else {
    const sourceZip = join(scratch, 'source.zip');
    await work('git', [
      'archive',
      '--format=zip',
      '--output=' + sourceZip,
      commit,
      '--',
      ...sourcePaths,
    ]);
    await work(tar, ['-xf', sourceZip, '-C', source]);
  }
  const sourceFiles = await files(source);
  const sourceHashes = {};
  for (const path of sourceFiles) sourceHashes[path] = await digest(join(source, path));

  const nodeDirectory = join(runtime, 'node-v' + nodeVersion + '-win-x64');
  await work(tar, ['-xf', nodeZip, '-C', runtime]);
  const node = join(nodeDirectory, 'node.exe');
  const npm = join(nodeDirectory, 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (
    (await work(node, ['--version'], { capture: true })) !== 'v' + nodeVersion ||
    (await work(node, [npm, '--version'], { capture: true })) !== '11.19.0'
  )
    throw new Error('Bundled build toolchain version differs from the freeze.');
  const env = { ...process.env, PATH: nodeDirectory + ';' + process.env.PATH };
  const install = [
    'ci',
    stageOnly ? '--offline' : '--prefer-offline',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--cache',
    cache,
  ];
  await work(node, [npm, ...install], { cwd: source, env });
  await work(node, [npm, 'run', 'preflight'], { cwd: source, env });
  await work(node, [npm, 'run', 'build'], { cwd: source, env });
  await work(node, [npm, ...install, '--omit=dev'], { cwd: source, env });

  for (const path of [
    'package.json',
    'apps/backend/package.json',
    'apps/backend/dist/src',
    'database/migrations',
    'tools/demo/launch.mjs',
    'tools/demo/database.mjs',
    'tools/db/migrate.mjs',
    'tools/db/sql-guard.mjs',
    'tools/db/runtime-grants.mjs',
  ])
    await copy(source, packageDir, path);
  const dependencies = JSON.parse(
    await readFile(join(source, 'package-lock.json'), 'utf8'),
  ).packages;
  for (const [path, meta] of Object.entries(dependencies)) {
    if (!path.startsWith('node_modules/') || meta.dev || meta.link) continue;
    await copy(source, packageDir, path);
  }
  for (const path of ['dist/src', 'package.json'])
    await copy(
      source,
      packageDir,
      'packages/shared-kernel/' + path,
      'node_modules/@navard/shared-kernel/' + path,
    );
  for (const name of ['node.exe', 'LICENSE'])
    await copy(nodeDirectory, packageDir, name, 'runtime/node/' + name);

  const pgEntries = (await work(tar, ['-tf', pgZip], { capture: true })).split(/\r?\n/u);
  const pgFiles = pgEntries.filter((path) =>
    /^pgsql\/(?:bin\/(?:postgres|initdb|pg_ctl|pg_dump|pg_restore)\.exe|bin\/(?!wx|testplug)[^/]+\.dll|lib\/[^/]+\.dll|share\/.+|server_license\.txt|commandlinetools_3rd_party_licenses\.txt)$/u.test(
      path,
    ),
  );
  const pgManifest = join(scratch, 'postgres-files.txt');
  await writeFile(pgManifest, pgFiles.join('\n') + '\n');
  await work(tar, ['-xf', pgZip, '-C', runtime, '-T', pgManifest]);
  await copy(runtime, packageDir, 'pgsql', 'runtime/postgres');
  for (const file of Object.keys(pins.visualCpp.files))
    await copy(vcDir, packageDir, file, 'runtime/postgres/bin/' + file);
  await writeFile(
    join(packageDir, 'runtime/postgres/MICROSOFT-VC-REDIST.txt'),
    'Microsoft Visual C++ Runtime 14.44.35112.1, x64, from Visual Studio 2022 Build Tools VC143 Redist.\n' +
      'Microsoft redistribution terms: https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files\n',
  );
  const postgres = join(packageDir, 'runtime/postgres/bin/postgres.exe');
  if ((await work(postgres, ['--version'], { capture: true })) !== 'postgres (PostgreSQL) 18.6')
    throw new Error('Bundled PostgreSQL version differs from the freeze.');
  for (const name of ['pg_dump', 'pg_restore'])
    if (
      (await work(join(packageDir, 'runtime/postgres/bin', name + '.exe'), ['--version'], {
        capture: true,
      })) !== `${name} (PostgreSQL) 18.6`
    )
      throw new Error('Bundled backup tool version differs from the freeze.');
  for (const file of guides) await copy(source, packageDir, guideDirectory + '/' + file, file);
  for (const [name, action] of Object.entries({
    'Install-Demo': 'install',
    'Start-Demo': 'start',
    'Stop-Demo': 'stop',
    'Reset-Demo-Data': 'reset',
    'Uninstall-Demo': 'uninstall',
  })) {
    await writeFile(
      join(packageDir, name + '.cmd'),
      [
        '@echo off',
        'setlocal DisableDelayedExpansion',
        'set "NODE_OPTIONS="',
        'set "NODE_PATH="',
        'set "NODE_V8_COVERAGE="',
        `"%~dp0runtime\\node\\node.exe" "%~dp0tools\\demo\\launch.mjs" ${action} "%~1"`,
        'set "DEMO_EXIT=%errorlevel%"',
        action === 'install' ? 'pause' : 'if not "%DEMO_EXIT%"=="0" pause',
        'exit /b %DEMO_EXIT%',
        '',
      ].join('\r\n'),
    );
  }
  const payload = {};
  for (const path of await files(packageDir)) payload[path] = await digest(join(packageDir, path));
  const releaseManifest = 'release-manifest.json';
  await writeFile(
    join(packageDir, releaseManifest),
    JSON.stringify(
      {
        version: demoVersion,
        target: 'windows-x64',
        sourceCommit: candidate ? null : commit,
        candidateBase: candidate ? commit : null,
        stagedOnly: stageOnly,
        runtimes: pins,
        source: sourceHashes,
        payload,
      },
      null,
      2,
    ) + '\n',
  );
  if (stageOnly) {
    const staged = join(outputRoot, `stage-${commit.slice(0, 12)}-${basename(scratch).slice(6)}`);
    if ((await realpath(dirname(packageDir))) !== scratch || dirname(staged) !== outputRoot)
      throw new Error('Refusing redirected package staging.');
    await rename(packageDir, staged);
    console.log(`STAGED_ONLY ${staged}\nNo ZIP or release sidecar was generated.`);
  } else {
    const zipPaths = join(scratch, 'package-files.txt');
    await writeFile(zipPaths, (await files(packageDir)).join('\n') + '\n');
    const zip = join(scratch, archiveName);
    await zipFiles(packageDir, zipPaths, zip);
    const hash = await digest(zip);
    const sidecar = archiveName + '.sha256';
    await writeFile(join(scratch, sidecar), `${hash}  ${archiveName}\n`);
    await rename(zip, join(output, archiveName));
    await rename(join(scratch, sidecar), join(output, sidecar));
    console.log(`${join(output, archiveName)}\nSHA-256 ${hash}`);
  }
} finally {
  await removeScratch(scratch);
}
