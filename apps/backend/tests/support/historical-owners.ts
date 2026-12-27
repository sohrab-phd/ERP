import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';
import type { ProductionService } from '../../src/modules/production/production-service.js';
import type { InventoryProductionService } from '../../src/modules/inventory/production.js';

// Frozen accepted runtime prepares historical facts for read-only compatibility
// assertions. Current command admission and posting rules are never relaxed.
export async function historicalOwners() {
  const baseline = '8db827084abb55a84933a91f8ef9cfea29af2da3';
  const base = resolve('artifacts/tests/historical-read-fixtures');
  await mkdir(base, { recursive: true });
  const out = await mkdtemp(join(base, 'runtime-'));
  const hashes: Record<string, string> = {
    'modules/production/production-service':
      '890665d79bb8e3b72709db2ab4fd71e1d74ac91e758279a84d6ee8e147e33973',
    'modules/inventory/production':
      '45ecfc67dc87f2cbd99e8f8fc5fd7b0782fc830f1ee3f0b6e3567facbce3bd33',
  };
  async function load(relative: string) {
    const source = execFileSync('git', ['show', `${baseline}:apps/backend/src/${relative}.ts`], {
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(
      createHash('sha256').update(source).digest('hex'),
      hashes[relative],
      'Frozen historical fixture source changed',
    );
    const compiled = transpileModule(source, {
      compilerOptions: { module: ModuleKind.ES2022, target: ScriptTarget.ES2022 },
    }).outputText;
    const imports = compiled.replace(
      /from (['"])(\.[^'"]+)\1/g,
      (_match, _quote: string, name: string) =>
        `from '${new URL(name, pathToFileURL(resolve('apps/backend/dist/src', relative + '.js'))).href}'`,
    );
    const target = join(out, relative.replaceAll('/', '-') + '.mjs');
    await writeFile(target, imports);
    return import(pathToFileURL(target).href) as Promise<Record<string, unknown>>;
  }
  const production = await load('modules/production/production-service');
  const inventory = await load('modules/inventory/production');
  return {
    Production: production.ProductionService as typeof ProductionService,
    InventoryProduction: inventory.InventoryProductionService as typeof InventoryProductionService,
  };
}
