import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';

test('historical loader exception fails closed for modified or unrelated imports', () => {
  const fixturePath = 'apps/backend/tests/support/historical-owners.ts';
  const checker = resolve('tools/build/check-boundaries.mjs');
  const original = readFileSync(fixturePath, 'utf8');
  const tempRoot = resolve(tmpdir());
  const root = resolve(mkdtempSync(join(tempRoot, 'navard-boundary-test-')));
  const write = (path, value) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value);
  };
  const check = () =>
    spawnSync(process.execPath, [checker], { cwd: root, encoding: 'utf8', windowsHide: true });
  const rejected = (finding) => {
    const result = check();
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, finding);
  };
  try {
    write('packages/shared-kernel/package.json', '{"exports":{".":"./index.js"}}');
    write('apps/backend/src/modules/production/index.ts', 'export {};\n');
    write('apps/backend/src/modules/production/production-service.ts', 'export {};\n');
    write('apps/backend/src/modules/inventory/index.ts', 'export {};\n');
    write('apps/backend/src/modules/inventory/production.ts', 'export {};\n');
    write(fixturePath, original);
    const accepted = check();
    assert.equal(accepted.status, 0, accepted.stderr);
    write(fixturePath, original.replace(/\r?\n/g, '\n').replace(/\n/g, '\r\n'));
    assert.equal(check().status, 0, 'line endings alone must not change the reviewed source');

    // Preserving the import expression does not authorize a changed loader.
    const changedTarget = original.replace(
      "join(out, relative.replaceAll('/', '-') + '.mjs')",
      "join(out, 'other.mjs')",
    );
    assert.notEqual(changedTarget, original);
    assert.ok(changedTarget.includes('import(pathToFileURL(target).href)'));
    write(fixturePath, changedTarget);
    rejected(/historical-owners\.ts: nonliteral import/);
    const changedBaseline = original.replace(
      '8db827084abb55a84933a91f8ef9cfea29af2da3',
      '0000000000000000000000000000000000000000',
    );
    assert.notEqual(changedBaseline, original);
    write(fixturePath, changedBaseline);
    rejected(/historical-owners\.ts: nonliteral import/);

    // Neither a second nonliteral import in the same fixture nor one elsewhere
    // inherits the exception.
    write(fixturePath, original + '\nasync function extra(x: string) { return import(x); }\n');
    rejected(/historical-owners\.ts: nonliteral import/);
    write(fixturePath, original);
    write(
      'apps/backend/tests/support/probe.ts',
      'async function extra(x: string) { return import(x); }\n',
    );
    rejected(/probe\.ts: nonliteral import/);
    write('apps/backend/tests/support/probe.ts', original);
    rejected(/probe\.ts: nonliteral import/);
    write(
      'apps/backend/tests/support/probe.ts',
      'function extra(target: string) { return require(pathToFileURL(target).href); }\n',
    );
    rejected(/probe\.ts: nonliteral import/);
    write('apps/backend/tests/support/probe.ts', 'export {};\n');
    write(
      'apps/backend/src/modules/production/probe.ts',
      'async function extra(target: string) { return import(target); }\n',
    );
    rejected(/production[\\/]probe\.ts: nonliteral import/);
    write(
      'apps/backend/src/modules/production/probe.ts',
      'function extra(target: string) { return require(target); }\n',
    );
    rejected(/production[\\/]probe\.ts: nonliteral import/);
    write('apps/backend/src/modules/production/probe.ts', "import '../inventory/production.js';\n");
    rejected(/production[\\/]probe\.ts: private module import/);
    write('apps/backend/src/modules/production/probe.ts', 'export {};\n');

    // Existing private module boundaries still apply to normal static imports.
    write(
      'apps/backend/tests/support/probe.ts',
      "import '../../src/modules/production/production-service.js';\n",
    );
    rejected(/probe\.ts: private module import/);
  } finally {
    assert.equal(dirname(root), tempRoot, 'temporary cleanup must stay in the temporary directory');
    assert.match(basename(root), /^navard-boundary-test-[A-Za-z0-9]+$/);
    rmSync(root, { recursive: true, force: true });
  }
});
