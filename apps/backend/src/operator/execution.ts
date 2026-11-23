import { planningKg, productionStations, type PlanningStation } from './production.js';

export type ExecutionRole = 'ACT-OP' | 'ACT-PLAN';
export type ExecutionCommand =
  | 'StartProductionOrder'
  | 'CompleteOperationPartial'
  | 'CompleteProductionOrder'
  | 'CloseProductionOrder'
  | 'RecordStationEntry'
  | 'DeclareStationCompletion'
  | 'StartProductionOperation'
  | 'CompleteProductionOperation';
const targets: Record<ExecutionCommand, string> = {
  StartProductionOrder: 'production-order',
  CompleteOperationPartial: 'production-order',
  CompleteProductionOrder: 'production-order',
  CloseProductionOrder: 'production-order',
  RecordStationEntry: 'production-operation',
  DeclareStationCompletion: 'production-operation',
  StartProductionOperation: 'production-operation',
  CompleteProductionOperation: 'production-operation',
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const key = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function fields(v: Record<string, unknown>, names: string) {
  return Object.keys(v).sort().join(',') === names;
}
function ids(v: unknown): v is string[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 32 &&
    v.every((id) => typeof id === 'string' && uuid.test(id)) &&
    new Set(v).size === v.length
  );
}
export function executionRoleAllows(command: ExecutionCommand, role: ExecutionRole): boolean {
  return role === 'ACT-PLAN'
    ? command === 'CompleteProductionOrder' || command === 'CloseProductionOrder'
    : command !== 'CloseProductionOrder';
}
export function validExecutionBody(serialized: string, role?: ExecutionRole): boolean {
  try {
    if (new TextEncoder().encode(serialized).length > 4096) return false;
    const b: unknown = JSON.parse(serialized);
    if (
      !object(b) ||
      JSON.stringify(b) !== serialized ||
      !fields(b, 'command,contract_version,idempotency_key,payload,preconditions,target') ||
      typeof b.command !== 'string' ||
      !Object.hasOwn(targets, b.command) ||
      b.contract_version !== 1 ||
      typeof b.idempotency_key !== 'string' ||
      !key.test(b.idempotency_key) ||
      !object(b.target) ||
      !fields(b.target, 'id,kind') ||
      b.target.kind !== targets[b.command as ExecutionCommand] ||
      typeof b.target.id !== 'string' ||
      !uuid.test(b.target.id) ||
      !object(b.preconditions) ||
      Object.keys(b.preconditions).length ||
      !object(b.payload) ||
      (role !== undefined && !executionRoleAllows(b.command as ExecutionCommand, role))
    )
      return false;
    if (b.command !== 'CompleteProductionOperation') return !Object.keys(b.payload).length;
    const p = b.payload;
    if (
      !fields(p, 'finalizeUnitIds,inputs,outputs,residuals,scraps') ||
      !['inputs', 'outputs', 'residuals', 'scraps', 'finalizeUnitIds'].every(
        (name) => Array.isArray(p[name]) && p[name].length <= 32,
      )
    )
      return false;
    const inputs = p.inputs as unknown[],
      outputs = p.outputs as unknown[],
      residuals = p.residuals as unknown[],
      scraps = p.scraps as unknown[];
    if (outputs.length + residuals.length > 32) return false;
    const positive = (r: Record<string, unknown>) =>
      typeof r.kg === 'string' && planningKg(r.kg) !== undefined;
    if (
      !inputs.every(
        (r) =>
          object(r) &&
          fields(r, 'kg,unitId') &&
          typeof r.unitId === 'string' &&
          uuid.test(r.unitId) &&
          positive(r),
      )
    )
      return false;
    const inputRows = inputs as { unitId: string; kg: string }[],
      inputIds = new Set(inputRows.map((r) => r.unitId));
    if (inputIds.size !== inputRows.length) return false;
    if (
      !outputs.every(
        (r) =>
          object(r) &&
          fields(r, 'kg,kind,locationId,sourceUnitIds,unitId') &&
          typeof r.unitId === 'string' &&
          uuid.test(r.unitId) &&
          typeof r.locationId === 'string' &&
          uuid.test(r.locationId) &&
          typeof r.kind === 'string' &&
          r.kind.trim().length > 0 &&
          !/[\p{Cc}\p{Cs}]/u.test(r.kind) &&
          new TextEncoder().encode(r.kind).length <= 128 &&
          ids(r.sourceUnitIds) &&
          r.sourceUnitIds.every((id) => inputIds.has(id)) &&
          positive(r),
      )
    )
      return false;
    if (
      !residuals.every(
        (r) =>
          object(r) &&
          fields(r, 'kg,kind,locationId,sourceUnitId,unitId') &&
          typeof r.unitId === 'string' &&
          uuid.test(r.unitId) &&
          typeof r.locationId === 'string' &&
          uuid.test(r.locationId) &&
          typeof r.kind === 'string' &&
          r.kind.trim().length > 0 &&
          !/[\p{Cc}\p{Cs}]/u.test(r.kind) &&
          new TextEncoder().encode(r.kind).length <= 128 &&
          typeof r.sourceUnitId === 'string' &&
          inputIds.has(r.sourceUnitId) &&
          positive(r),
      )
    )
      return false;
    if (
      !scraps.every(
        (r) =>
          object(r) &&
          fields(r, 'kg,sourceUnitId') &&
          typeof r.sourceUnitId === 'string' &&
          inputIds.has(r.sourceUnitId) &&
          positive(r),
      )
    )
      return false;
    const derived = [...outputs, ...residuals] as { unitId: string; kg: string }[];
    const finalized = p.finalizeUnitIds as unknown[];
    if (!finalized.every((id) => typeof id === 'string' && uuid.test(id))) return false;
    const allIds = [...inputIds, ...derived.map((r) => r.unitId), ...finalized];
    if (new Set(allIds).size !== allIds.length) return false;
    return (
      inputRows.reduce((sum, r) => sum + planningKg(r.kg)!, 0n) ===
      [...derived, ...(scraps as { kg: string }[])].reduce((sum, r) => sum + planningKg(r.kg)!, 0n)
    );
  } catch {
    return false;
  }
}
export function executionCommandBody(
  command: ExecutionCommand,
  targetId: string,
  payload: Record<string, unknown> = {},
): string {
  const body = JSON.stringify({
    command,
    contract_version: 1,
    idempotency_key: crypto.randomUUID(),
    target: { kind: targets[command], id: targetId },
    payload,
    preconditions: {},
  });
  if (!validExecutionBody(body))
    throw new Error(
      'اطلاعات عملیات معتبر نیست؛ شناسه‌ها، وزن‌ها و تراز مصرف و خروجی را بررسی کنید.',
    );
  return body;
}
export interface ExecutionDependencies {
  root: HTMLElement;
  api<T>(
    path: string,
    body: object,
    customerId: string | undefined,
    signal: AbortSignal,
  ): Promise<T>;
  role(): ExecutionRole;
  canUse(): boolean;
  writeBlocked(): boolean;
  customerChanged(customerId?: string): boolean | void;
  command(body: string, customerId: string): Promise<'accepted' | 'rejected' | 'uncertain'>;
  error(error: unknown): string;
}
interface Customer {
  customerId: string;
  displayName?: string;
}
interface Work {
  operationId: string;
  productionOrderId: string;
  salesOrderId: string;
  itemId: string;
  station: PlanningStation;
  index: number;
  state: string;
  orderState: string;
  predecessorComplete: boolean;
}
interface Operation {
  id: string;
  station: PlanningStation;
  index: number;
  state: string;
  predecessorComplete: boolean;
}
interface Detail {
  order: { id: string; salesOrderId: string; itemId: string; state: string; routeVersion: number };
  operations: Operation[];
}
interface Material {
  unitId: string;
  kind: string;
  locationId: string;
  kg: string;
  remainingAuthorizedKg: string;
  state: string;
  source: 'ISSUED' | 'WIP';
  canFinalize: boolean;
}
interface Activity {
  id: string;
  productionOrderId: string;
  operationId?: string;
  kind: string;
  actor: { issuer: string; subject: string; role: string };
  occurredAt: string;
}
interface Page<T> {
  items: T[];
  nextCursor?: string;
}
interface Reply<T> {
  data: T;
  observation: { snapshotAt: string };
}
const names: Record<string, string> = {
  HEAVY_ROLL_OPENER: 'رول‌بازکن سنگین',
  LIGHT_ROLL_HOT: 'رول‌بازکن سبک — گرم',
  LIGHT_ROLL_COLD_GALVANIZED: 'رول‌بازکن سبک — سرد و گالوانیزه',
  GUILLOTINE_6M: 'گیوتین ۶ متر',
  GUILLOTINE_3M: 'گیوتین ۳ متر',
  GUILLOTINE_2M: 'گیوتین ۲ متر',
  GUILLOTINE_1M: 'گیوتین ۱ متر',
  ANGLE_SHEAR: 'قیچی نبشی‌بر',
  PUNCH: 'پانچ',
  PLASMA: 'پلاسما',
  PLANNED: 'برنامه‌ریزی‌شده',
  RELEASED: 'آزادشده',
  IN_PROGRESS: 'در حال اجرا',
  PARTIALLY_COMPLETED: 'بخشی تکمیل‌شده',
  COMPLETED: 'تکمیل‌شده',
  CLOSED: 'بسته‌شده',
  StartProductionOrder: 'شروع سفارش تولید',
  CompleteOperationPartial: 'ثبت پیشرفت بخشی از سفارش',
  CompleteProductionOrder: 'تکمیل سفارش تولید',
  CloseProductionOrder: 'بستن سفارش تولید',
  RecordStationEntry: 'ثبت ورود به ایستگاه',
  DeclareStationCompletion: 'اعلام انجام کار بدون ثبت مصرف',
  StartProductionOperation: 'شروع عملیات',
  CompleteProductionOperation: 'ثبت مصرف و خروجی و تکمیل عملیات',
  ENTRY: 'ورود',
  DECLARATION: 'اعلام انجام',
  REFERRAL: 'ارجاع',
  CONSUMPTION: 'مصرف',
  OUTPUT: 'خروجی',
  RESIDUAL: 'باقیمانده قابل استفاده',
  SCRAP: 'ضایعات',
  FINALIZED: 'نهایی‌سازی محصول',
};
class Superseded extends Error {}
export function createExecution(deps: ExecutionDependencies) {
  const root = deps.root;
  let customer: Customer | undefined, detail: Detail | undefined, operation: Operation | undefined;
  let materials: Material[] = [],
    materialOrderId: string | undefined,
    generation = 0,
    controller = new AbortController(),
    mounted = false,
    sending = false,
    active = false;
  let station = '',
    dirty = false,
    confirmation: { body: string; trigger: HTMLElement } | undefined;
  const tickets = new Map<string, number>(),
    writes = new Set<HTMLButtonElement>(),
    editors = new Set<HTMLFieldSetElement>();
  let status: HTMLElement,
    observed: HTMLElement,
    customerRegion: HTMLElement,
    workRegion: HTMLElement,
    detailRegion: HTMLElement,
    materialRegion: HTMLElement,
    activityRegion: HTMLElement,
    confirmRegion: HTMLElement;
  function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function isolated(value: string) {
    const n = node('bdi', value);
    n.dir = 'ltr';
    n.className = 'exact-value';
    return n;
  }
  function line(parent: HTMLElement, label: string, value: string) {
    const p = node('p', label + ': ');
    p.append(isolated(value));
    parent.append(p);
  }
  function note(text: string, error = false) {
    status.textContent = text;
    status.dataset.kind = error ? 'error' : 'success';
    if (error) status.focus();
  }
  function permitted() {
    return active && deps.canUse();
  }
  function button(
    text: string,
    id: string,
    work: (b: HTMLButtonElement) => void | Promise<void>,
    write = false,
    enabled = true,
  ) {
    const b = node('button', text);
    b.type = 'button';
    b.id = id;
    if (write) {
      writes.add(b);
      b.dataset.enabled = String(enabled);
    }
    b.disabled = !enabled || (write && (sending || deps.writeBlocked()));
    b.addEventListener('click', () => {
      if (b.disabled || !permitted()) return;
      void Promise.resolve()
        .then(() => work(b))
        .catch((e) => {
          if (!(e instanceof Superseded) && permitted()) note(deps.error(e), true);
        });
    });
    return b;
  }
  function field(label: string, id: string, value = '') {
    const l = node('label', label),
      input = node('input'),
      error = node('p');
    input.id = id;
    input.value = value;
    input.dir = 'ltr';
    input.maxLength = 128;
    error.id = id + '-error';
    input.setAttribute('aria-describedby', error.id);
    l.append(input);
    return { label: l, input, error };
  }
  function fieldError(input: HTMLInputElement | HTMLSelectElement, message: string) {
    input.setAttribute('aria-invalid', 'true');
    const inline = document.getElementById(input.id + '-error');
    if (inline) inline.textContent = message;
    const link = node('a', message);
    link.href = '#' + input.id;
    link.addEventListener('click', () => input.focus());
    status.append(link, node('br'));
  }
  async function read<T>(route: string, body: object, channel = route): Promise<T> {
    const g = generation,
      c = customer?.customerId,
      ticket = (tickets.get(channel) ?? 0) + 1;
    tickets.set(channel, ticket);
    note('در حال دریافت اطلاعات…');
    let reply: Reply<T>;
    try {
      reply = await deps.api<Reply<T>>(
        '/production-execution/v1/' + route,
        body,
        route === 'customers/query' ? undefined : c,
        controller.signal,
      );
    } catch (e) {
      if (g !== generation || c !== customer?.customerId || !permitted()) throw new Superseded();
      throw e;
    }
    if (
      g !== generation ||
      c !== customer?.customerId ||
      ticket !== tickets.get(channel) ||
      !permitted()
    )
      throw new Superseded();
    observed.replaceChildren(node('span', 'زمان مشاهده: '), isolated(reply.observation.snapshotAt));
    note('اطلاعات جاری دریافت شد. مجوز و موجودی هنگام ثبت دوباره بررسی می‌شوند.');
    return reply.data;
  }
  function mount() {
    root.replaceChildren();
    root.className = 'production-workspace';
    writes.clear();
    root.append(
      node('h2', 'اجرای تولید'),
      node(
        'p',
        'با حساب شخصی خود، کارهای مشتری مجاز در ایستگاه انتخابی را مشاهده کنید. انتخاب ایستگاه به معنی تخصیص انحصاری به شخص نیست.',
      ),
    );
    status = node('p');
    status.id = 'p5b-status';
    status.tabIndex = -1;
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    observed = node('p');
    root.append(status, observed);
    const section = (title: string) => {
      const s = node('section');
      s.append(node('h3', title));
      root.append(s);
      return s;
    };
    customerRegion = section('مشتری مجاز');
    const filter = section('کارهای ایستگاه'),
      l = node('label', 'ایستگاه'),
      select = node('select');
    select.id = 'p5b-station';
    const any = node('option', 'همه ایستگاه‌ها');
    any.value = '';
    select.append(any);
    for (const value of productionStations) {
      const o = node('option', names[value]);
      o.value = value;
      select.append(o);
    }
    select.value = station;
    select.addEventListener('change', () => {
      station = select.value;
      void loadWork().catch((e) => {
        if (!(e instanceof Superseded) && permitted()) note(deps.error(e), true);
      });
    });
    l.append(select);
    filter.append(
      l,
      button('تازه‌سازی کارها', 'p5b-refresh-work', () => loadWork()),
    );
    workRegion = node('div');
    filter.append(workRegion);
    detailRegion = section('سفارش و عملیات انتخابی');
    detailRegion.id = 'p5b-detail';
    detailRegion.tabIndex = -1;
    materialRegion = section('مصرف و محصول واقعی');
    activityRegion = section('رویدادهای ثبت‌شده');
    confirmRegion = section('بازبینی پیش از ثبت');
    confirmRegion.id = 'p5b-confirm';
    confirmRegion.hidden = true;
    confirmRegion.tabIndex = -1;
    mounted = true;
  }
  async function loadCustomers(cursor?: string) {
    const result = await read<Page<Customer>>('customers/query', {
      limit: 25,
      ...(cursor ? { cursor } : {}),
    });
    if (!cursor) customerRegion.replaceChildren(node('h3', 'مشتری مجاز'));
    else document.getElementById('p5b-more-customers')?.remove();
    if (!result.items.length && !cursor)
      customerRegion.append(node('p', 'مشتری مجازی برای نقش فعلی وجود ندارد.'));
    for (const row of result.items)
      customerRegion.append(
        button(row.displayName ?? row.customerId, 'p5b-customer-' + row.customerId, async () => {
          if (sending || confirmation || dirty) {
            note('ابتدا فرم باز را ثبت یا با گزینه انصراف از فرم ببندید.', true);
            return;
          }
          if (deps.customerChanged(row.customerId) === false) return;
          generation++;
          controller.abort();
          controller = new AbortController();
          customer = row;
          detail = undefined;
          operation = undefined;
          materials = [];
          materialOrderId = undefined;
          detailRegion.replaceChildren();
          materialRegion.replaceChildren();
          activityRegion.replaceChildren();
          await loadWork();
        }),
      );
    if (result.nextCursor)
      customerRegion.append(
        button('مشتریان بیشتر', 'p5b-more-customers', () => loadCustomers(result.nextCursor)),
      );
  }
  async function loadWork(cursor?: string) {
    if (!customer) {
      note('ابتدا مشتری مجاز را انتخاب کنید.');
      return;
    }
    const result = await read<Page<Work>>('work/query', {
      limit: 25,
      filters: { ...(station ? { station } : {}) },
      ...(cursor ? { cursor } : {}),
    });
    if (!cursor) workRegion.replaceChildren();
    else document.getElementById('p5b-more-work')?.remove();
    if (!result.items.length && !cursor)
      workRegion.append(node('p', 'کاری با این فیلتر موجود نیست.'));
    for (const row of result.items) {
      const card = node('article');
      card.append(node('h4', names[row.station] ?? row.station));
      line(card, 'سفارش تولید', row.productionOrderId);
      line(card, 'ترتیب', String(row.index + 1));
      card.append(
        node(
          'p',
          (names[row.state] ?? row.state) +
            (row.predecessorComplete ? '' : ' — در انتظار تکمیل عملیات قبلی'),
        ),
        button('مشاهده عملیات', 'p5b-work-' + row.operationId, async () => {
          if (sending || confirmation || dirty) {
            note('ابتدا فرم باز را ثبت یا لغو کنید.', true);
            return;
          }
          await loadDetail(row.productionOrderId, row.operationId);
          detailRegion.focus();
        }),
      );
      workRegion.append(card);
    }
    if (result.nextCursor)
      workRegion.append(button('کارهای بیشتر', 'p5b-more-work', () => loadWork(result.nextCursor)));
  }
  async function loadDetail(orderId: string, operationId?: string) {
    detail = undefined;
    operation = undefined;
    materials = [];
    materialOrderId = undefined;
    writes.clear();
    editors.clear();
    detailRegion.replaceChildren(node('p', 'در حال دریافت سفارش و عملیات…'));
    materialRegion.replaceChildren(node('p', 'در انتظار اطلاعات مواد سفارش…'));
    activityRegion.replaceChildren();
    const selected = await read<Detail>('work/detail', { productionOrderId: orderId }, 'detail');
    detail = selected;
    operation =
      selected.operations.find((r) => r.id === operationId) ??
      selected.operations.find((r) => r.state !== 'COMPLETED') ??
      selected.operations[0];
    renderDetail();
    await Promise.all([loadMaterials(orderId), loadActivity(orderId)]);
  }
  function renderDetail() {
    if (!detail) return;
    writes.clear();
    detailRegion.replaceChildren(node('h3', 'سفارش و عملیات انتخابی'));
    line(detailRegion, 'سفارش تولید', detail.order.id);
    line(detailRegion, 'سفارش فروش', detail.order.salesOrderId);
    detailRegion.append(
      node('p', 'وضعیت سفارش: ' + (names[detail.order.state] ?? detail.order.state)),
    );
    const live = ['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(detail.order.state),
      all = detail.operations.every((r) => r.state === 'COMPLETED'),
      some = detail.operations.some((r) => r.state === 'COMPLETED');
    const action = (command: ExecutionCommand, targetId: string, enabled: boolean) =>
      button(
        names[command]!,
        'p5b-' + command,
        (b) => confirm(command, targetId, {}, b),
        true,
        enabled && executionRoleAllows(command, deps.role()),
      );
    if (deps.role() === 'ACT-OP') {
      detailRegion.append(
        action('StartProductionOrder', detail.order.id, detail.order.state === 'RELEASED'),
      );
      detailRegion.append(
        action(
          'CompleteOperationPartial',
          detail.order.id,
          detail.order.state === 'IN_PROGRESS' && some && !all,
        ),
      );
    }
    detailRegion.append(
      action(
        'CompleteProductionOrder',
        detail.order.id,
        ['IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(detail.order.state) && all,
      ),
    );
    if (deps.role() === 'ACT-PLAN')
      detailRegion.append(
        action('CloseProductionOrder', detail.order.id, detail.order.state === 'COMPLETED'),
      );
    for (const op of detail.operations)
      detailRegion.append(
        button(
          (op.id === operation?.id ? 'انتخاب‌شده: ' : '') +
            (names[op.station] ?? op.station) +
            ' — ' +
            String(op.index + 1) +
            ' — ' +
            (names[op.state] ?? op.state),
          'p5b-operation-' + op.id,
          async () => {
            if (sending || confirmation || dirty) {
              note('ابتدا فرم باز را ثبت یا لغو کنید.', true);
              return;
            }
            operation = op;
            renderDetail();
            renderCompletion();
            document.getElementById('p5b-operation-' + op.id)?.focus();
            await loadActivity(detail!.order.id);
          },
        ),
      );
    if (operation) {
      line(detailRegion, 'شناسه عملیات', operation.id);
      detailRegion.append(node('p', 'ایستگاه: ' + (names[operation.station] ?? operation.station)));
      if (!operation.predecessorComplete)
        detailRegion.append(node('p', 'شروع این عملیات پس از تکمیل مراحل پیشین ممکن است.'));
      if (deps.role() === 'ACT-OP') {
        detailRegion.append(
          action('RecordStationEntry', operation.id, live && operation.state !== 'COMPLETED'),
          action('DeclareStationCompletion', operation.id, live && operation.state !== 'COMPLETED'),
          action(
            'StartProductionOperation',
            operation.id,
            live && operation.state === 'PLANNED' && operation.predecessorComplete,
          ),
        );
        detailRegion.append(
          node(
            'p',
            'ورود و اعلام انجام کار، مصرف یا تکمیل عملیات نیستند. شروع و تکمیل سفارش نیز جداگانه ثبت می‌شوند.',
          ),
        );
      }
    }
    update();
  }
  async function loadMaterials(orderId: string, cursor?: string) {
    if (dirty) {
      note('برای دریافت مواد بیشتر ابتدا فرم باز را ثبت یا لغو کنید.', true);
      return;
    }
    const result = await read<Page<Material>>(
      'materials/query',
      { productionOrderId: orderId, limit: 25, ...(cursor ? { cursor } : {}) },
      'materials',
    );
    if (detail?.order.id !== orderId) throw new Superseded();
    if (dirty || confirmation || (sending && cursor)) return;
    materials = cursor ? [...materials, ...result.items] : result.items;
    materialOrderId = orderId;
    renderCompletion();
    if (result.nextCursor)
      materialRegion.append(
        button('مواد بیشتر', 'p5b-more-materials', () => loadMaterials(orderId, result.nextCursor)),
      );
  }
  async function loadActivity(orderId: string, cursor?: string) {
    const result = await read<Page<Activity>>(
      'activity/query',
      { productionOrderId: orderId, limit: 25, ...(cursor ? { cursor } : {}) },
      'activity',
    );
    if (detail?.order.id !== orderId) throw new Superseded();
    if (!cursor) activityRegion.replaceChildren(node('h3', 'رویدادهای ثبت‌شده'));
    else document.getElementById('p5b-more-activity')?.remove();
    if (!result.items.length && !cursor) activityRegion.append(node('p', 'رویدادی ثبت نشده است.'));
    for (const row of result.items) {
      const article = node('article');
      article.append(node('h4', names[row.kind] ?? row.kind));
      line(article, 'کاربر ثبت‌کننده', row.actor.subject);
      line(article, 'نقش', row.actor.role);
      line(article, 'زمان ثبت رویداد', row.occurredAt);
      if (row.operationId) line(article, 'عملیات', row.operationId);
      const station = detail?.operations.find((op) => op.id === row.operationId)?.station;
      if (station) article.append(node('p', 'ایستگاه: ' + (names[station] ?? station)));
      activityRegion.append(article);
    }
    if (result.nextCursor)
      activityRegion.append(
        button('رویدادهای بیشتر', 'p5b-more-activity', () =>
          loadActivity(orderId, result.nextCursor),
        ),
      );
  }
  function renderCompletion() {
    dirty = false;
    editors.clear();
    materialRegion.replaceChildren(node('h3', 'مصرف و محصول واقعی'));
    for (const row of materials) {
      const p = node(
        'p',
        row.kind + ' — ' + (row.source === 'WIP' ? 'محصول بین‌مرحله‌ای' : 'ماده تحویل‌شده') + ': ',
      );
      p.append(
        isolated(row.unitId),
        node('span', ' | موجودی kg: '),
        isolated(row.kg),
        node('span', ' | سقف مصرف مجاز kg: '),
        isolated(row.remainingAuthorizedKg),
      );
      materialRegion.append(p);
    }
    if (
      deps.role() !== 'ACT-OP' ||
      !detail ||
      materialOrderId !== detail.order.id ||
      !operation ||
      operation.state !== 'IN_PROGRESS' ||
      !['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(detail.order.state)
    ) {
      materialRegion.append(node('p', 'فرم تکمیل برای عملیات شروع‌شده و نقش اپراتور فعال است.'));
      return;
    }
    materialRegion.append(
      node(
        'p',
        'مصرف واقعی باید دقیقاً برابر مجموع محصول جدید، باقیمانده قابل استفاده و ضایعات باشد. باقیمانده مصرف‌نشده ماده اصلی، محصول جدید نیست. ثبت ضایعات یا باقیمانده به مجوز مدیریتی همان حساب نیاز دارد.',
      ),
    );
    const formOrder = detail,
      formOperation = operation,
      form = node('div'),
      rows: {
        kind: 'inputs' | 'outputs' | 'residuals' | 'scraps';
        id: string;
        parent: HTMLElement;
        kg: HTMLInputElement;
        unit?: HTMLSelectElement;
        kindInput?: HTMLInputElement;
        location?: HTMLInputElement;
        sources: { id: string; checkbox: HTMLInputElement }[];
      }[] = [];
    for (const [kind, title] of [
      ['inputs', 'مواد مصرفی'],
      ['outputs', 'محصول جدید'],
      ['residuals', 'باقیمانده قابل استفاده'],
      ['scraps', 'ضایعات'],
    ] as const) {
      const group = node('fieldset');
      editors.add(group);
      group.append(node('legend', title));
      form.append(group);
      group.append(
        button('افزودن ' + title, 'p5b-add-' + kind, () => {
          if (rows.filter((r) => r.kind === kind).length >= 32) {
            note('در هر گروه حداکثر ۳۲ ردیف مجاز است.', true);
            return;
          }
          dirty = true;
          const id = crypto.randomUUID(),
            parent = node('fieldset');
          parent.append(node('legend', title));
          const weight = field('وزن واقعی (kg)', 'p5b-kg-' + id);
          weight.input.inputMode = 'decimal';
          weight.input.maxLength = 39;
          const row: (typeof rows)[number] = { kind, id, parent, kg: weight.input, sources: [] };
          if (kind !== 'outputs') {
            const label = node('label', kind === 'inputs' ? 'ماده مصرفی' : 'ماده مبدأ'),
              select = node('select');
            select.id = 'p5b-unit-' + id;
            for (const material of materials) {
              const option = node('option', material.kind + ' — ' + material.unitId);
              option.value = material.unitId;
              select.append(option);
            }
            select.value = materials[0]?.unitId ?? '';
            label.append(select);
            parent.append(label);
            row.unit = select;
          }
          parent.append(weight.label, weight.error);
          if (kind === 'outputs' || kind === 'residuals') {
            const kindField = field('شرح نوع محصول', 'p5b-kind-' + id),
              location = field(
                'شناسه محل نگهداری',
                'p5b-location-' + id,
                materials[0]?.locationId ?? '',
              );
            kindField.input.dir = 'rtl';
            location.input.maxLength = 36;
            parent.append(kindField.label, kindField.error, location.label, location.error);
            row.kindInput = kindField.input;
            row.location = location.input;
          }
          if (kind === 'outputs') {
            const sourceGroup = node('fieldset');
            sourceGroup.append(node('legend', 'مواد مصرفی مبدأ این محصول'));
            for (const material of materials) {
              const label = node('label'),
                checkbox = node('input');
              checkbox.type = 'checkbox';
              checkbox.id = 'p5b-source-' + id + '-' + material.unitId;
              label.append(checkbox, isolated(material.unitId));
              sourceGroup.append(label);
              row.sources.push({ id: material.unitId, checkbox });
            }
            parent.append(sourceGroup);
          }
          parent.append(
            button('حذف ردیف', 'p5b-remove-' + id, () => {
              rows.splice(rows.indexOf(row), 1);
              parent.remove();
            }),
          );
          rows.push(row);
          group.append(parent);
          weight.input.focus();
        }),
      );
    }
    const finalizations: { id: string; checkbox: HTMLInputElement }[] = [];
    if (operation.index === Math.max(...detail.operations.map((r) => r.index))) {
      const group = node('fieldset');
      editors.add(group);
      group.append(node('legend', 'نهایی‌سازی محصول بین‌مرحله‌ای موجود، بدون ثبت دوباره وزن'));
      for (const material of materials.filter((r) => r.canFinalize)) {
        const label = node('label'),
          checkbox = node('input');
        checkbox.type = 'checkbox';
        checkbox.id = 'p5b-finalize-' + material.unitId;
        checkbox.addEventListener('change', () => {
          dirty = true;
        });
        label.append(checkbox, isolated(material.unitId));
        group.append(label);
        finalizations.push({ id: material.unitId, checkbox });
      }
      form.append(group);
    }
    form.append(
      button(
        'بازبینی مصرف و خروجی برای تکمیل عملیات',
        'p5b-review-completion',
        (trigger) => {
          if (
            detail !== formOrder ||
            operation !== formOperation ||
            materialOrderId !== formOrder.order.id
          )
            return;
          note('اطلاعات فرم نیاز به اصلاح دارد.', true);
          let errors = 0;
          const payload: Record<string, unknown[]> = {
            inputs: [],
            outputs: [],
            residuals: [],
            scraps: [],
            finalizeUnitIds: finalizations.filter((r) => r.checkbox.checked).map((r) => r.id),
          };
          for (const row of rows) {
            for (const input of [row.kg, row.location, row.kindInput]) {
              if (!input) continue;
              input.setAttribute('aria-invalid', 'false');
              const inline = document.getElementById(input.id + '-error');
              if (inline) inline.textContent = '';
            }
            if (planningKg(row.kg.value) === undefined) {
              fieldError(row.kg, 'وزن باید عدد مثبت دقیق با رقم لاتین باشد.');
              errors++;
            }
            const material = materials.find((r) => r.unitId === row.unit?.value);
            if (row.kind === 'inputs') {
              if (
                !material ||
                (planningKg(row.kg.value) ?? 0n) >
                  (planningKg(material.remainingAuthorizedKg) ?? 0n)
              ) {
                fieldError(row.kg, 'ماده و سقف مصرف مجاز را بررسی کنید.');
                errors++;
              }
              payload.inputs!.push({ unitId: row.unit?.value, kg: row.kg.value });
            } else if (row.kind === 'scraps')
              payload.scraps!.push({ sourceUnitId: row.unit?.value, kg: row.kg.value });
            else {
              if (!row.kindInput!.value.trim() || !uuid.test(row.location!.value)) {
                fieldError(row.location!, 'شرح محصول و شناسه معتبر محل لازم است.');
                errors++;
              }
              const result = {
                unitId: row.id,
                kg: row.kg.value,
                kind: row.kindInput!.value,
                locationId: row.location!.value,
              };
              if (row.kind === 'outputs')
                payload.outputs!.push({
                  ...result,
                  sourceUnitIds: row.sources.filter((r) => r.checkbox.checked).map((r) => r.id),
                });
              else payload.residuals!.push({ ...result, sourceUnitId: row.unit?.value });
            }
          }
          if (errors) return;
          confirm('CompleteProductionOperation', formOperation.id, payload, trigger);
        },
        true,
      ),
      button('انصراف از فرم مصرف و خروجی', 'p5b-discard-completion', () => {
        if (sending || deps.writeBlocked() || confirmation) return;
        renderCompletion();
        note('فرم ثبت‌نشده پاک شد.');
      }),
    );
    materialRegion.append(form);
    update();
  }
  function confirm(
    command: ExecutionCommand,
    targetId: string,
    payload: Record<string, unknown>,
    trigger: HTMLElement,
  ) {
    if (
      !customer ||
      confirmation ||
      sending ||
      deps.writeBlocked() ||
      !executionRoleAllows(command, deps.role())
    )
      return;
    if (dirty && command !== 'CompleteProductionOperation') {
      note('ابتدا فرم مصرف و خروجی باز را ثبت یا لغو کنید.', true);
      return;
    }
    let body: string;
    try {
      body = executionCommandBody(command, targetId, payload);
    } catch {
      note(
        'ثبت ممکن نیست: تراز دقیق مصرف و خروجی، منابع محصول، شرح، شناسه‌ها و اندازه درخواست را بررسی کنید. هیچ ردیفی خودکار حذف نمی‌شود.',
        true,
      );
      return;
    }
    confirmation = { body, trigger };
    confirmRegion.replaceChildren(node('h3', 'بازبینی پیش از ثبت'), node('p', names[command]));
    line(confirmRegion, 'مشتری', customer.customerId);
    line(confirmRegion, 'شناسه مقصد', targetId);
    if (operation)
      confirmRegion.append(
        node('p', 'ایستگاه: ' + (names[operation.station] ?? operation.station)),
      );
    if (command === 'CompleteProductionOperation') {
      for (const [kind, title] of [
        ['inputs', 'مصرف'],
        ['outputs', 'محصول'],
        ['residuals', 'باقیمانده'],
        ['scraps', 'ضایعات'],
      ] as const) {
        const values = payload[kind] as {
          kg: string;
          unitId?: string;
          sourceUnitId?: string;
          sourceUnitIds?: string[];
          kind?: string;
          locationId?: string;
        }[];
        confirmRegion.append(node('h4', title));
        if (!values.length) confirmRegion.append(node('p', 'بدون ردیف'));
        for (const row of values) {
          line(confirmRegion, 'وزن kg', row.kg);
          if (row.unitId) line(confirmRegion, 'شناسه واحد', row.unitId);
          if (row.kind) line(confirmRegion, 'نوع محصول یا باقیمانده', row.kind);
          if (row.locationId) line(confirmRegion, 'شناسه محل', row.locationId);
          if (row.sourceUnitId) line(confirmRegion, 'شناسه واحد مبدأ', row.sourceUnitId);
          for (const id of row.sourceUnitIds ?? []) line(confirmRegion, 'شناسه واحد مبدأ', id);
        }
      }
      const finalized = payload.finalizeUnitIds as string[];
      for (const id of finalized) line(confirmRegion, 'نهایی‌سازی بدون ثبت وزن جدید', id);
      confirmRegion.append(
        node(
          'p',
          'این ثبت، عملیات را تکمیل می‌کند. مصرف و همه خروجی‌ها در یک تراکنش ثبت می‌شوند؛ برای این عملیات ثبت تکمیلی دوم وجود ندارد.',
        ),
      );
    }
    confirmRegion.append(
      button(
        'تأیید و ثبت',
        'p5b-send',
        async () => {
          const saved = confirmation;
          if (!saved || sending || deps.writeBlocked() || !customer) return;
          sending = true;
          update();
          const g = generation,
            c = customer.customerId;
          try {
            const result = await deps.command(saved.body, c);
            if (g !== generation || customer?.customerId !== c || !permitted()) return;
            if (result === 'accepted') {
              await refreshAfterCommand(saved.body);
            } else
              note(
                result === 'uncertain'
                  ? 'نتیجه نامشخص است؛ فقط همان درخواست را از پیگیری عملیات قبلی بازیابی کنید.'
                  : 'درخواست رد شد. اطلاعات فرم حفظ شده است؛ علت را بررسی و وضعیت را تازه‌سازی کنید.',
                true,
              );
          } finally {
            sending = false;
            update();
          }
        },
        true,
      ),
      button('بازگشت بدون ارسال', 'p5b-cancel', () => {
        confirmation = undefined;
        confirmRegion.hidden = true;
        trigger.focus();
        update();
      }),
    );
    confirmRegion.hidden = false;
    confirmRegion.focus();
    update();
  }
  async function refreshAfterCommand(body: string) {
    if (!permitted()) return;
    const request = JSON.parse(body) as { target: { kind: string; id: string } };
    const orderId =
        request.target.kind === 'production-order' ? request.target.id : detail?.order.id,
      opId = operation?.id;
    confirmation = undefined;
    dirty = false;
    confirmRegion.hidden = true;
    const current = generation;
    detailRegion.focus();
    const reloads = [loadWork()];
    if (orderId) reloads.push(loadDetail(orderId, opId));
    const results = await Promise.allSettled(reloads);
    if (!permitted() || generation !== current) return;
    if (results.some((result) => result.status === 'rejected')) {
      note(
        'عملیات ثبت شد. بازخوانی کامل نشد؛ فهرست کار را تازه‌سازی و سفارش را دوباره باز کنید.',
        true,
      );
      return;
    }
    note('عملیات ثبت شد و اطلاعات جاری بازخوانی شد.');
  }
  function update() {
    for (const b of writes)
      b.disabled = b.dataset.enabled === 'false' || sending || deps.writeBlocked();
    for (const fieldset of editors)
      fieldset.disabled = !!confirmation || sending || deps.writeBlocked();
  }
  function hide() {
    active = false;
    generation++;
    controller.abort();
    controller = new AbortController();
  }
  function clear() {
    hide();
    customer = undefined;
    detail = undefined;
    operation = undefined;
    materials = [];
    materialOrderId = undefined;
    confirmation = undefined;
    dirty = false;
    sending = false;
    mounted = false;
    writes.clear();
    root.replaceChildren();
  }
  function show() {
    if (!deps.canUse()) return;
    active = true;
    if (!mounted) mount();
    root.hidden = false;
    confirmation = undefined;
    confirmRegion.hidden = true;
    void loadCustomers().catch((e) => {
      if (!(e instanceof Superseded) && permitted()) note(deps.error(e), true);
    });
    if (customer)
      void loadWork().catch((e) => {
        if (!(e instanceof Superseded) && permitted()) note(deps.error(e), true);
      });
  }
  return {
    show,
    hide,
    activate: show,
    deactivate: hide,
    clear,
    update,
    canLeave: () => !sending && !confirmation && !dirty,
    refreshAfterCommand,
    getCustomer: () => customer?.customerId,
  };
}
