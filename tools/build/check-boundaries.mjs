import ts from 'typescript';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
const root = process.cwd();
const files = [];
const walk = (p) => {
  for (const e of readdirSync(p, { withFileTypes: true })) {
    if (['dist', 'node_modules'].includes(e.name)) continue;
    const f = resolve(p, e.name);
    if (e.isDirectory()) walk(f);
    else if (f.endsWith('.ts')) files.push(f);
  }
};
walk(resolve('apps/backend'));
walk(resolve('packages/shared-kernel'));
const owner = (f) => (f.startsWith(resolve('packages/shared-kernel') + sep) ? 'kernel' : 'backend');
const edges = new Map();
const issues = [];
// UAT-17 Owner-authorized test-only exception. Pin the entire reviewed loader,
// not just its import expression: changing where `target` comes from must fail
// closed. Line-ending normalization permits the same source on Windows checkout.
const historicalFixture = resolve('apps/backend/tests/support/historical-owners.ts');
const historicalFixtureSha256 = '95cd0361218804322c4938f86d8f0871174f3c696d8c12efb8fc8d7f284637ed';
const historicalImport = (file, source, node) => {
  if (
    file !== historicalFixture ||
    createHash('sha256').update(source.text.replace(/\r\n/g, '\n')).digest('hex') !==
      historicalFixtureSha256 ||
    node.expression.kind !== ts.SyntaxKind.ImportKeyword ||
    node.arguments.length !== 1 ||
    node.arguments[0]?.getText(source) !== 'pathToFileURL(target).href' ||
    !ts.isAsExpression(node.parent) ||
    !ts.isReturnStatement(node.parent.parent)
  )
    return false;
  const block = node.parent.parent.parent;
  if (!ts.isBlock(block) || !ts.isFunctionDeclaration(block.parent)) return false;
  const load = block.parent;
  if (load.name?.text !== 'load' || !ts.isBlock(load.parent)) return false;
  const outer = load.parent.parent;
  return ts.isFunctionDeclaration(outer) && outer.name?.text === 'historicalOwners';
};
// APR-048 adds one Inventory-owned SELECT projection; writer ownership is unchanged.
const discoveryReader = resolve(
  'apps/backend/src/infrastructure/postgresql/inventory-discovery-store.ts',
);
const discoveryRead = (file, text) =>
  file === discoveryReader &&
  /\bSELECT\b/i.test(text) &&
  !/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE|CALL|COPY)\b/i.test(text);
// APR-055 adds exactly two owner SELECT adapters. Inspect their complete source
// so split SQL literals cannot exempt a write; every existing writer rule stays.
const ownerSelectSource = (file, source, name) =>
  file === resolve('apps/backend/src/infrastructure/postgresql', name) &&
  /\bSELECT\b/i.test(source) &&
  !/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE|CALL|COPY)\b/i.test(source);
for (const file of files) {
  const targets = [];
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const inventoryShippingRead = ownerSelectSource(
    file,
    source.text,
    'inventory-shipping-read-store.ts',
  );
  const shippingDocumentRead = ownerSelectSource(file, source.text, 'shipping-read-store.ts');
  // APR-057 admits only these exact owner SELECT adapters, preserving all writers.
  const inventoryProductionRead = ownerSelectSource(
    file,
    source.text,
    'inventory-production-discovery-store.ts',
  );
  const productionDocumentRead =
    ownerSelectSource(file, source.text, 'production-read-store.ts') ||
    ownerSelectSource(file, source.text, 'production-execution-read-store.ts');
  const inventoryExecutionRead = ownerSelectSource(
    file,
    source.text,
    'inventory-production-execution-read-store.ts',
  );
  const check = (value) => {
    if (!ts.isStringLiteralLike(value)) {
      issues.push(relative(root, file) + ': nonliteral import');
      return;
    }
    const name = value.text;
    if (name.startsWith('.')) {
      const implementation = resolve(dirname(file), name.replace(/\.js$/, '.ts'));
      const declaration = resolve(dirname(file), name.replace(/\.js$/, '.d.ts'));
      const target = existsSync(implementation) ? implementation : declaration;
      if (
        [
          'inventory-store.ts',
          'inventory-receipt-store.ts',
          'receipt-store.ts',
          'purchase-store.ts',
          'inbound-store.ts',
          'receiving-store.ts',
          'inventory-receiving-store.ts',
          'invoice-evidence-store.ts',
          'sales-store.ts',
          'inventory-reservation-store.ts',
          'inventory-reservation-read-store.ts',
          'inventory-shipping-read-store.ts',
          'shipping-read-store.ts',
          'shipping-store.ts',
          'production-store.ts',
          'station-catalog.ts',
          'inventory-production-store.ts',
          'inventory-discovery-store.ts',
          'inventory-production-discovery-store.ts',
          'production-read-store.ts',
          'production-execution-read-store.ts',
          'inventory-production-execution-read-store.ts',
          'production-activity-read-store.ts',
        ].some((name) => target === resolve('apps/backend/src/infrastructure/postgresql', name)) &&
        file.startsWith(resolve('apps/backend/src') + sep) &&
        file !== resolve('apps/backend/src/composition-root.ts')
      )
        issues.push(
          relative(root, file) + ': inventory persistence import bypasses sole posting owner',
        );
      if (
        owner(target) !== owner(file) ||
        !target.startsWith(
          resolve(owner(file) === 'kernel' ? 'packages/shared-kernel' : 'apps/backend') + sep,
        )
      ) {
        issues.push(relative(root, file) + ': cross-owner relative import ' + name);
        return;
      }
      if (!existsSync(target)) issues.push(relative(root, file) + ': unresolved import ' + name);
      else targets.push(target);
      const moduleRoot = resolve('apps/backend/src/modules') + sep;
      const moduleName = (f) =>
        f.startsWith(moduleRoot) ? relative(moduleRoot, f).split(sep)[0] : undefined;
      const from = moduleName(file),
        to = moduleName(target);
      if (from && from !== to)
        issues.push(relative(root, file) + ': module imports outside its public ownership ' + name);
      if (to && to !== from && target !== resolve(moduleRoot, to, 'index.ts'))
        issues.push(relative(root, file) + ': private module import ' + name);
    } else if (name.startsWith('@navard/')) {
      if (owner(file) === 'kernel' || name !== '@navard/shared-kernel')
        issues.push(relative(root, file) + ': nonpublic package import ' + name);
    } else if (
      owner(file) === 'kernel' &&
      (!name.startsWith('node:') || /^node:(http|https|http2)$/.test(name))
    )
      issues.push(relative(root, file) + ': forbidden kernel dependency ' + name);
    else if (
      name === 'pg' &&
      owner(file) === 'backend' &&
      !relative(resolve('apps/backend'), file).startsWith(
        ['src', 'infrastructure', 'postgresql', ''].join(sep),
      ) &&
      !relative(resolve('apps/backend'), file).startsWith('tests' + sep)
    )
      issues.push(relative(root, file) + ': pg outside persistence owner');
  };
  const visit = (node) => {
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\binventory\.(unit|ledger|balance|reservation)\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/inventory-store.ts') &&
      !inventoryShippingRead &&
      !inventoryProductionRead &&
      !inventoryExecutionRead &&
      !discoveryRead(file, node.text) &&
      !(
        file ===
          resolve('apps/backend/src/infrastructure/postgresql/inventory-reservation-store.ts') &&
        /\bSELECT\b/i.test(node.text) &&
        !/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE)\b/i.test(node.text)
      )
    )
      issues.push(relative(root, file) + ': inventory SQL outside sole persistence owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\binventory\.material_lot\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/inventory-receipt-store.ts') &&
      !inventoryProductionRead &&
      !inventoryExecutionRead &&
      !discoveryRead(file, node.text)
    )
      issues.push(relative(root, file) + ': inventory origin SQL outside persistence owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bprocurement\.(operational_purchase_order(?:_line)?|inbound_catalogue_option|po_reference_key_r1_v1)\b/i.test(
        node.text,
      ) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/inbound-store.ts')
    )
      issues.push(relative(root, file) + ': operational inbound SQL outside Procurement owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bprocurement\.(completed_purchase|purchase_proforma_sent)\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/purchase-store.ts')
    )
      issues.push(relative(root, file) + ': purchasing SQL outside Procurement owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bfinance\.invoice_evidence\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/invoice-evidence-store.ts')
    )
      issues.push(relative(root, file) + ': invoice evidence SQL outside Finance owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bprocurement\.goods_receipt\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/receipt-store.ts') &&
      !(
        file === resolve('apps/backend/src/infrastructure/postgresql/receiving-store.ts') &&
        /\bSELECT\b/i.test(node.text) &&
        !/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE)\b/i.test(node.text)
      )
    )
      issues.push(relative(root, file) + ': receipt SQL outside persistence owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bprocurement\.inbound_(arrival|waybill|warehouse_receipt|received_unit|physical_code_claim)\b/i.test(
        node.text,
      ) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/receiving-store.ts')
    )
      issues.push(relative(root, file) + ': receiving source SQL outside Procurement owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\binventory\.inbound_unit_origin\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/inventory-receiving-store.ts') &&
      !inventoryProductionRead &&
      !inventoryExecutionRead &&
      !discoveryRead(file, node.text)
    )
      issues.push(relative(root, file) + ': receiving origin SQL outside Inventory owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bsales\.(customer|sales_order|fulfillment_assessment|make_reference)\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/sales-store.ts')
    )
      issues.push(relative(root, file) + ': Sales SQL outside persistence owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\binventory\.reservation_request\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      !inventoryShippingRead &&
      !inventoryProductionRead &&
      !inventoryExecutionRead &&
      file !==
        resolve('apps/backend/src/infrastructure/postgresql/inventory-reservation-store.ts') &&
      !(
        file ===
          resolve(
            'apps/backend/src/infrastructure/postgresql/inventory-reservation-read-store.ts',
          ) &&
        /\bSELECT\b/i.test(node.text) &&
        !/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE|CALL|COPY)\b/i.test(
          node.text,
        )
      )
    )
      issues.push(relative(root, file) + ': reservation SQL outside Inventory owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bshipping\.(package|shipment|package_content|dispatch)\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      !shippingDocumentRead &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/shipping-store.ts')
    )
      issues.push(relative(root, file) + ': Shipping SQL outside persistence owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bproduction\.station_catalog\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/station-catalog.ts') &&
      !(
        [
          'production-store.ts',
          'production-read-store.ts',
          'production-execution-read-store.ts',
        ].some((name) => file === resolve('apps/backend/src/infrastructure/postgresql', name)) &&
        /^\s*SELECT\b/i.test(node.text) &&
        !/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE|CALL|COPY)\b/i.test(
          node.text,
        )
      )
    )
      issues.push(relative(root, file) + ': station catalog SQL outside production owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bproduction\.(production_order|operation|allocation|source_fact|route_snapshot|product_batch)\b/i.test(
        node.text,
      ) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      !productionDocumentRead &&
      !(
        file === resolve('apps/backend/src/infrastructure/postgresql/station-catalog.ts') &&
        /^\s*SELECT\b/i.test(node.text) &&
        !/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE|CALL|COPY)\b/i.test(
          node.text,
        )
      ) &&
      file !== resolve('apps/backend/src/infrastructure/postgresql/production-store.ts')
    )
      issues.push(relative(root, file) + ': Production SQL outside owner');
    if (
      (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\binventory\.production_(issue|origin)\b/i.test(node.text) &&
      file.startsWith(resolve('apps/backend/src') + sep) &&
      !inventoryProductionRead &&
      !inventoryExecutionRead &&
      file !==
        resolve('apps/backend/src/infrastructure/postgresql/inventory-production-store.ts') &&
      !discoveryRead(file, node.text)
    )
      issues.push(relative(root, file) + ': Production inventory SQL outside Inventory owner');
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier)
      check(node.moduleSpecifier);
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      if (node.arguments.length !== 1 || !node.arguments[0]) issues.push('Invalid dynamic import');
      else if (!historicalImport(file, source, node)) check(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  edges.set(file, targets);
}
const active = new Set(),
  done = new Set();
const visit = (f) => {
  if (active.has(f)) {
    issues.push('Dependency cycle: ' + relative(root, f));
    return;
  }
  if (done.has(f)) return;
  active.add(f);
  for (const to of edges.get(f) ?? []) visit(to);
  active.delete(f);
  done.add(f);
};
for (const file of files) visit(file);
const exports = JSON.parse(readFileSync('packages/shared-kernel/package.json', 'utf8')).exports;
if (Object.keys(exports).join() !== '.') issues.push('Kernel has deep exports');
if (issues.length) throw new Error(issues.join('\n'));
console.log('Module ownership/import graph: PASS (' + files.length + ' files)');
