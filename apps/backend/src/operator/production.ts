export const productionStations = [
  'HEAVY_ROLL_OPENER',
  'LIGHT_ROLL_HOT',
  'LIGHT_ROLL_COLD_GALVANIZED',
  'GUILLOTINE_6M',
  'GUILLOTINE_3M',
  'GUILLOTINE_2M',
  'GUILLOTINE_1M',
  'ANGLE_SHEAR',
  'PUNCH',
  'PLASMA',
] as const;
export type PlanningStation = (typeof productionStations)[number];
export type PlanningCommand =
  | 'DraftProductionOrder'
  | 'PlanProductionOrder'
  | 'ReleaseProductionOrder'
  | 'PlanMaterialAllocation'
  | 'AssignMaterialAllocation'
  | 'IssueAllocatedMaterial'
  | 'ReleaseMaterialAllocation'
  | 'RecordStationReferral';
const commandTargets: Record<PlanningCommand, string> = {
  DraftProductionOrder: 'production-order',
  PlanProductionOrder: 'production-order',
  ReleaseProductionOrder: 'production-order',
  PlanMaterialAllocation: 'material-allocation',
  AssignMaterialAllocation: 'material-allocation',
  IssueAllocatedMaterial: 'material-allocation',
  ReleaseMaterialAllocation: 'material-allocation',
  RecordStationReferral: 'production-operation',
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const keyUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export function planningKg(value: string): bigint | undefined {
  if (
    typeof value !== 'string' ||
    !/^(0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/u.test(value) ||
    value.endsWith('\n')
  )
    return undefined;
  const [a, b = ''] = value.split('.');
  const amount = BigInt(a!) * 10n ** 18n + BigInt(b.padEnd(18, '0'));
  return amount > 0n ? amount : undefined;
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function fields(value: Record<string, unknown>, expected: string): boolean {
  return Object.keys(value).sort().join(',') === expected;
}
export function validProductionBody(serialized: string): boolean {
  try {
    if (new TextEncoder().encode(serialized).length > 4096) return false;
    const b: unknown = JSON.parse(serialized);
    if (
      !object(b) ||
      JSON.stringify(b) !== serialized ||
      !fields(b, 'command,contract_version,idempotency_key,payload,preconditions,target') ||
      typeof b.command !== 'string' ||
      !Object.hasOwn(commandTargets, b.command) ||
      b.contract_version !== 1 ||
      typeof b.idempotency_key !== 'string' ||
      !keyUuid.test(b.idempotency_key) ||
      !object(b.target) ||
      !fields(b.target, 'id,kind') ||
      typeof b.target.id !== 'string' ||
      !uuid.test(b.target.id) ||
      b.target.kind !== commandTargets[b.command as PlanningCommand] ||
      !object(b.payload) ||
      !object(b.preconditions) ||
      Object.keys(b.preconditions).length
    )
      return false;
    const p = b.payload;
    const ids = (...names: string[]) =>
      names.every((n) => typeof p[n] === 'string' && uuid.test(p[n]));
    if (b.command === 'DraftProductionOrder')
      return fields(p, 'itemId,salesOrderId') && ids('salesOrderId', 'itemId');
    if (b.command === 'PlanMaterialAllocation')
      return (
        fields(p, 'kg,productionOrderId') &&
        ids('productionOrderId') &&
        typeof p.kg === 'string' &&
        planningKg(p.kg) !== undefined
      );
    if (b.command === 'AssignMaterialAllocation') return fields(p, 'unitId') && ids('unitId');
    if (b.command === 'RecordStationReferral')
      return fields(p, 'nextOperationId') && ids('nextOperationId');
    if (b.command === 'PlanProductionOrder') {
      if (
        !fields(p, 'route') ||
        !Array.isArray(p.route) ||
        p.route.length < 1 ||
        p.route.length > 16
      )
        return false;
      return (
        p.route.every(
          (r: unknown) =>
            object(r) &&
            fields(r, 'id,station') &&
            typeof r.id === 'string' &&
            uuid.test(r.id) &&
            productionStations.includes(r.station as PlanningStation),
        ) && new Set(p.route.map((r: { id: string }) => r.id)).size === p.route.length
      );
    }
    return !Object.keys(p).length;
  } catch {
    return false;
  }
}
export function planningRoute(stations: readonly PlanningStation[]) {
  if (
    !stations.length ||
    stations.length > 16 ||
    stations.some((s) => !productionStations.includes(s))
  )
    throw new Error('Invalid route');
  return stations.map((station) => ({ id: crypto.randomUUID(), station }));
}
export function productionCommandBody(
  command: PlanningCommand,
  targetId: string,
  payload: Record<string, unknown> = {},
): string {
  const result = JSON.stringify({
    command,
    contract_version: 1,
    idempotency_key: crypto.randomUUID(),
    target: { kind: commandTargets[command], id: targetId },
    payload,
    preconditions: {},
  });
  if (!validProductionBody(result)) throw new Error('Invalid Production command');
  return result;
}
interface Customer {
  customerId: string;
  displayName?: string;
}
interface Demand {
  orderId: string;
  state?: string;
  confirmedAt: string;
  items: { id: string; type: string; demandedKg: string; allowPartialShipment: boolean }[];
}
interface Order {
  id: string;
  salesOrderId: string;
  itemId: string;
  customerId: string;
  state: string;
  routeVersion: number;
  route: { id: string; station: PlanningStation }[];
}
interface Allocation {
  id: string;
  productionOrderId: string;
  kg: string;
  unitId?: string;
  state: string;
}
interface Material {
  unitId: string;
  kind: string;
  locationId: string;
  state: string;
  kg: string;
}
interface OrderDetail {
  order: Order;
  operations: { id: string; index: number; station: PlanningStation; state: string }[];
  allocations: { items: Allocation[]; nextCursor?: string };
  referrals: {
    id: string;
    operationId: string;
    nextOperationId: string;
    actor: { issuer: string; subject: string; role: string };
    occurredAt: string;
  }[];
}
interface Reply<T> {
  data: T;
  observation: { snapshotAt: string; respondedAt: string; consistency: string };
}
interface Page<T> {
  items: T[];
  nextCursor?: string;
}
export interface ProductionDependencies {
  root: HTMLElement;
  api<T>(
    path: string,
    body: object,
    customerId: string | undefined,
    signal: AbortSignal,
  ): Promise<T>;
  canUse(): boolean;
  writeBlocked(): boolean;
  customerChanged(customerId?: string): boolean | void;
  command(body: string, customerId: string): Promise<'accepted' | 'rejected' | 'uncertain'>;
  error(error: unknown): string;
}
const stationNames: Record<PlanningStation, string> = {
  HEAVY_ROLL_OPENER: 'رول‌بازکن سنگین',
  LIGHT_ROLL_HOT: 'رول‌بازکن سبک — ورق گرم',
  LIGHT_ROLL_COLD_GALVANIZED: 'رول‌بازکن سبک — سرد و گالوانیزه',
  GUILLOTINE_6M: 'گیوتین ۶ متر',
  GUILLOTINE_3M: 'گیوتین ۳ متر',
  GUILLOTINE_2M: 'گیوتین ۲ متر',
  GUILLOTINE_1M: 'گیوتین ۱ متر',
  ANGLE_SHEAR: 'قیچی نبشی‌بر',
  PUNCH: 'پانچ',
  PLASMA: 'برش پلاسما',
};
const stateNames: Record<string, string> = {
  DRAFT: 'پیش‌نویس',
  PLANNED: 'برنامه‌ریزی‌شده',
  RELEASED: 'آزادشده',
  IN_PROGRESS: 'در حال اجرا',
  PARTIALLY_COMPLETED: 'بخشی تکمیل‌شده',
  COMPLETED: 'تکمیل‌شده',
  CLOSED: 'بسته‌شده',
  ASSIGNED: 'متصل به واحد',
  ISSUED: 'تحویل تولید',
  AVAILABLE: 'موجود',
};
const actionNames: Record<PlanningCommand, string> = {
  DraftProductionOrder: 'ساخت پیش‌نویس تولید',
  PlanProductionOrder: 'ثبت مسیر تولید',
  ReleaseProductionOrder: 'آزادسازی سفارش تولید',
  PlanMaterialAllocation: 'ثبت برنامه تخصیص',
  AssignMaterialAllocation: 'اتصال واحد به تخصیص',
  IssueAllocatedMaterial: 'تحویل کل واحد به تولید',
  ReleaseMaterialAllocation: 'آزادکردن تخصیص تحویل‌نشده',
  RecordStationReferral: 'ثبت ارجاع مدیریتی',
};
class Superseded extends Error {}
export function createProduction(deps: ProductionDependencies) {
  const root = deps.root;
  let customer: Customer | undefined,
    demand: Demand | undefined,
    detail: OrderDetail | undefined,
    selectedMaterial: Material | undefined,
    issuePreview: Material | undefined;
  let generation = 0,
    controller = new AbortController(),
    initialized = false,
    sending = false,
    needsRefresh = false;
  let confirmation: { body: string; trigger: HTMLElement } | undefined;
  let editor: PlanningStation[] = [];
  const tickets = new Map<string, number>(),
    writes = new Set<HTMLButtonElement>();
  let status: HTMLElement,
    observed: HTMLElement,
    customers: HTMLElement,
    demands: HTMLElement,
    demandRegion: HTMLElement,
    documents: HTMLElement,
    detailRegion: HTMLElement,
    materialRegion: HTMLElement,
    confirmRegion: HTMLElement;
  function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function exact(value: string) {
    const n = node('bdi', value);
    n.dir = 'ltr';
    n.className = 'exact-value';
    return n;
  }
  function note(text: string, error = false) {
    status.textContent = text;
    status.dataset.kind = error ? 'error' : 'success';
    if (error) status.focus();
  }
  function invalidField(input: HTMLInputElement, inline: HTMLElement, text: string) {
    inline.textContent = text;
    input.setAttribute('aria-invalid', 'true');
    note('اطلاعات فرم نیاز به اصلاح دارد. ', true);
    const link = node('a', text);
    link.href = '#' + input.id;
    link.addEventListener('click', () => input.focus());
    status.append(link);
    status.focus();
  }
  function button(
    text: string,
    action: string,
    work: (b: HTMLButtonElement) => void | Promise<void>,
    write = false,
    enabled = true,
    id?: string,
  ) {
    const b = node('button', text);
    b.type = 'button';
    b.dataset.action = action;
    if (id) b.dataset.id = id;
    b.dataset.enabled = String(enabled);
    if (write) writes.add(b);
    b.disabled = !enabled || (write && deps.writeBlocked());
    b.addEventListener('click', () => {
      if (
        b.disabled ||
        !deps.canUse() ||
        sending ||
        (confirmation && !['p5a-confirm', 'p5a-cancel'].includes(action))
      )
        return;
      void Promise.resolve()
        .then(() => work(b))
        .catch((e) => {
          if (!(e instanceof Superseded) && deps.canUse()) note(deps.error(e), true);
        });
    });
    return b;
  }
  function section(title: string) {
    const s = node('section');
    s.append(node('h3', title));
    root.append(s);
    return s;
  }
  function field(label: string, id: string) {
    const l = node('label', label);
    const i = node('input');
    i.id = id;
    i.dir = 'ltr';
    i.maxLength = 36;
    l.append(i);
    return { label: l, input: i };
  }
  function line(parent: HTMLElement, label: string, value: string) {
    const p = node('p', label + ': ');
    p.append(exact(value));
    parent.append(p);
  }
  async function read<T>(suffix: string, body: object, channel = suffix): Promise<Reply<T>> {
    const g = generation,
      c = customer?.customerId,
      ticket = (tickets.get(channel) ?? 0) + 1;
    tickets.set(channel, ticket);
    note('در حال دریافت اطلاعات مجاز…');
    let reply: Reply<T>;
    try {
      reply = await deps.api<Reply<T>>(
        '/production/v1/' + suffix,
        body,
        suffix === 'customers/query' ? undefined : c,
        controller.signal,
      );
    } catch (error) {
      if (g !== generation || c !== customer?.customerId || !deps.canUse()) throw new Superseded();
      throw error;
    }
    if (
      g !== generation ||
      c !== customer?.customerId ||
      ticket !== tickets.get(channel) ||
      !deps.canUse()
    )
      throw new Superseded();
    observed.replaceChildren(node('span', 'زمان مشاهده: '), exact(reply.observation.snapshotAt));
    note('اطلاعات از سرور دریافت شد. وضعیت انتخاب مواد هنگام ثبت دوباره بررسی می‌شود.');
    return reply;
  }
  function queryControls(
    parent: HTMLElement,
    label: string,
    id: string,
    query: (value: string) => Promise<void>,
  ) {
    const f = field(label, id),
      inline = node('p');
    inline.id = id + '-error';
    f.input.setAttribute('aria-describedby', inline.id);
    parent.append(
      f.label,
      inline,
      button('جست‌وجو / تازه‌سازی', id + '-search', () => {
        if (f.input.value && !uuid.test(f.input.value)) {
          invalidField(f.input, inline, 'شناسه باید UUID معتبر با رقم لاتین باشد.');
          return;
        }
        return query(f.input.value);
      }),
    );
  }
  function optionalId(value: string): string | undefined {
    if (!value) return undefined;
    if (!uuid.test(value)) throw new Error('شناسه باید UUID معتبر با رقم لاتین باشد.');
    return value;
  }
  function mount() {
    root.replaceChildren();
    root.className = 'production-workspace';
    writes.clear();
    root.append(node('h2', 'برنامه‌ریزی تولید'));
    root.append(
      node(
        'p',
        'حساب شخصی مدیر تولید؛ مسیر، آزادسازی، تخصیص مواد و ارجاع. این بخش اجرای اپراتور یا ثبت مصرف و محصول نیست.',
      ),
    );
    status = node('p');
    status.id = 'p5a-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.tabIndex = -1;
    root.append(status);
    observed = node('p');
    observed.dir = 'auto';
    root.append(observed);
    customers = section('۱. مشتری مجاز');
    demands = section('۲. تقاضای ساخت');
    demandRegion = section('قلم سفارش فروش');
    documents = section('۳. سفارش‌های تولید و ادامه کار');
    detailRegion = section('۴. سفارش، مسیر و تخصیص‌ها');
    detailRegion.tabIndex = -1;
    detailRegion.setAttribute('aria-label', 'وضعیت قطعی سفارش تولید و تخصیص‌ها');
    materialRegion = section('۵. انتخاب ماده');
    confirmRegion = section('تأیید مستقل فرمان');
    confirmRegion.hidden = true;
    initialized = true;
  }
  async function loadCustomers(cursor?: string, value?: string) {
    if (confirmation || sending) return;
    const r = await read<Page<Customer>>('customers/query', {
      limit: 25,
      ...(cursor ? { cursor } : {}),
      ...(value ? { filters: { customerId: optionalId(value) } } : {}),
    });
    customers.replaceChildren(node('h3', '۱. مشتری مجاز'));
    queryControls(customers, 'شناسه دقیق مشتری (اختیاری)', 'production-customer-query', (v) =>
      loadCustomers(undefined, v),
    );
    if (!r.data.items.length)
      customers.append(node('p', 'مشتری مجاز پیدا نشد. مجوز دقیق مشتری لازم است.'));
    for (const row of r.data.items) {
      const p = node('p', row.displayName ?? 'مشتری');
      p.append(
        exact(row.customerId),
        button(
          'انتخاب مشتری',
          'p5a-select-customer',
          () => chooseCustomer(row),
          false,
          true,
          row.customerId,
        ),
      );
      customers.append(p);
    }
    if (r.data.nextCursor)
      customers.append(
        button('صفحه بعد مشتریان', 'p5a-more-customers', () =>
          loadCustomers(r.data.nextCursor, value),
        ),
      );
  }
  async function chooseCustomer(value: Customer) {
    if (confirmation || sending || deps.customerChanged(value.customerId) === false) return;
    generation++;
    controller.abort();
    controller = new AbortController();
    customer = value;
    demand = undefined;
    detail = undefined;
    selectedMaterial = undefined;
    editor = [];
    demandRegion.replaceChildren();
    detailRegion.replaceChildren();
    materialRegion.replaceChildren();
    line(demandRegion, 'مشتری انتخاب‌شده', value.customerId);
    await loadDemand();
    await loadOrders();
  }
  async function loadDemand(cursor?: string, value?: string) {
    if (!customer || confirmation || sending) return;
    const r = await read<Page<{ orderId: string; state?: string; confirmedAt: string }>>(
      'demand/query',
      {
        limit: 25,
        ...(cursor ? { cursor } : {}),
        ...(value ? { filters: { orderId: optionalId(value) } } : {}),
      },
    );
    demands.replaceChildren(node('h3', '۲. تقاضای ساخت تأییدشده'));
    queryControls(demands, 'شناسه سفارش فروش (اختیاری)', 'production-demand-order-id', (v) =>
      loadDemand(undefined, v),
    );
    if (!r.data.items.length) demands.append(node('p', 'تقاضای MAKE مجاز و تأییدشده پیدا نشد.'));
    for (const row of r.data.items) {
      const p = node('p');
      p.append(
        exact(row.orderId),
        button(
          'مشاهده تقاضا',
          'p5a-select-demand',
          () => selectDemand(row.orderId),
          false,
          true,
          row.orderId,
        ),
      );
      demands.append(p);
    }
    if (r.data.nextCursor)
      demands.append(
        button('صفحه بعد تقاضا', 'p5a-more-demand', () => loadDemand(r.data.nextCursor, value)),
      );
  }
  async function selectDemand(orderId: string) {
    if (confirmation || sending) return;
    const r = await read<Demand>('demand/detail', { orderId });
    demand = r.data;
    demandRegion.replaceChildren(node('h3', 'قلم سفارش فروش'));
    line(demandRegion, 'سفارش فروش', demand.orderId);
    demandRegion.append(
      node(
        'p',
        'وجود سفارش تولید قبلی مانع ساخت سفارش تازه نیست. مانده تولید محاسبه نمی‌شود؛ وزن تخصیص از تقاضای فروش کم نمی‌شود. سفارش‌های مرتبط را پیش از ساخت بررسی کنید.',
      ),
    );
    for (const item of demand.items) {
      const p = node('p', item.type + ' · تقاضا (kg): ');
      p.append(
        exact(item.demandedKg),
        node('span', item.allowPartialShipment ? ' · ارسال جزئی مجاز' : ' · ارسال جزئی مجاز نیست'),
        exact(item.id),
        button(
          'ساخت پیش‌نویس برای این قلم',
          'p5a-draft',
          (b) =>
            prepare(
              'DraftProductionOrder',
              crypto.randomUUID(),
              { salesOrderId: orderId, itemId: item.id },
              b,
            ),
          true,
          true,
          item.id,
        ),
      );
      demandRegion.append(p);
    }
    await loadOrders(undefined, orderId);
  }
  async function loadOrders(cursor?: string, salesOrderId?: string, exactOrderId?: string) {
    if (!customer || confirmation || sending) return;
    const filters = {
      ...(salesOrderId ? { orderId: salesOrderId } : {}),
      ...(exactOrderId ? { productionOrderId: optionalId(exactOrderId) } : {}),
    };
    const r = await read<Page<Order>>('orders/query', {
      limit: 25,
      ...(cursor ? { cursor } : {}),
      ...(Object.keys(filters).length ? { filters } : {}),
    });
    documents.replaceChildren(node('h3', '۳. سفارش‌های تولید و ادامه کار'));
    queryControls(
      documents,
      'شناسه دقیق سفارش تولید (اختیاری)',
      'production-production-order-id',
      (v) => loadOrders(undefined, undefined, v),
    );
    if (!r.data.items.length) documents.append(node('p', 'سفارش تولید پیدا نشد.'));
    for (const row of r.data.items) {
      const p = node('p', (stateNames[row.state] ?? row.state) + ' · ');
      p.append(
        exact(row.id),
        button(
          'بازکردن سفارش تولید',
          'p5a-select-order',
          () => loadDetail(row.id),
          false,
          true,
          row.id,
        ),
      );
      documents.append(p);
    }
    if (r.data.nextCursor)
      documents.append(
        button('صفحه بعد سفارش تولید', 'p5a-more-orders', () =>
          loadOrders(r.data.nextCursor, salesOrderId, exactOrderId),
        ),
      );
  }
  async function loadDetail(productionOrderId: string, cursor?: string) {
    if (confirmation || sending) return;
    const r = await read<OrderDetail>('orders/detail', {
      productionOrderId,
      limit: 25,
      ...(cursor ? { cursor } : {}),
    });
    const changed = detail?.order.id !== productionOrderId;
    detail = r.data;
    editor = detail.order.route.map((s) => s.station);
    if (changed) {
      selectedMaterial = undefined;
      materialRegion.replaceChildren();
    }
    renderDetail();
  }
  function renderDetail() {
    if (!detail) return;
    const { order, operations, allocations, referrals } = detail;
    detailRegion.replaceChildren(node('h3', '۴. سفارش، مسیر و تخصیص‌ها'));
    line(detailRegion, 'شناسه تولید', order.id);
    line(detailRegion, 'سفارش فروش', order.salesOrderId);
    line(detailRegion, 'قلم فروش', order.itemId);
    detailRegion.append(
      node(
        'p',
        'وضعیت: ' +
          (stateNames[order.state] ?? order.state) +
          ' · نسخه مسیر: ' +
          order.routeVersion,
      ),
    );
    detailRegion.append(
      button('بازخوانی وضعیت قطعی', 'p5a-refresh-order', () => loadDetail(order.id)),
    );
    const route = node('ol');
    route.id = 'p5a-current-route';
    for (const row of order.route) {
      const li = node(
        'li',
        stationNames[row.station] +
          ' · ' +
          (stateNames[operations.find((o) => o.id === row.id)?.state ?? ''] ?? ''),
      );
      li.append(exact(row.id));
      route.append(li);
    }
    if (!order.route.length) detailRegion.append(node('p', 'هنوز مسیر ثبت نشده است.'));
    detailRegion.append(route);
    if (['DRAFT', 'PLANNED'].includes(order.state)) renderEditor();
    if (order.state === 'PLANNED')
      detailRegion.append(
        button(
          'بررسی و آزادسازی',
          'p5a-release-order',
          async (b) => {
            await loadDetail(order.id);
            if (detail?.order.state === 'PLANNED')
              prepare('ReleaseProductionOrder', order.id, {}, b);
          },
          true,
        ),
      );
    detailRegion.append(node('h4', 'تخصیص‌های این صفحه؛ مجموع کل محسوب نمی‌شود'));
    if (!allocations.items.length) detailRegion.append(node('p', 'تخصیصی در این صفحه نیست.'));
    for (const a of allocations.items) {
      const p = node('div');
      p.className = 'production-allocation';
      p.dataset.allocationId = a.id;
      p.append(node('p', 'وضعیت تخصیص: ' + (stateNames[a.state] ?? a.state)));
      line(p, 'تخصیص', a.id);
      line(p, 'وزن برنامه (kg)', a.kg);
      if (a.unitId) line(p, 'واحد', a.unitId);
      if (
        a.state === 'PLANNED' &&
        ['PLANNED', 'RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state)
      )
        p.append(
          button(
            'اتصال واحد انتخاب‌شده',
            'p5a-assign',
            (b) => {
              if (selectedMaterial)
                prepare('AssignMaterialAllocation', a.id, { unitId: selectedMaterial.unitId }, b);
            },
            true,
            !!selectedMaterial &&
              (planningKg(a.kg) ?? 0n) <= (planningKg(selectedMaterial.kg) ?? 0n),
            a.id,
          ),
        );
      if (
        a.state === 'ASSIGNED' &&
        ['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state)
      )
        p.append(
          button(
            'بررسی تحویل کل واحد',
            'p5a-issue',
            async (b) => {
              const r = await read<Page<Material>>(
                'materials/query',
                { productionOrderId: order.id, limit: 10, filters: { unitId: a.unitId } },
                'issue-preview',
              );
              issuePreview = r.data.items.find((m) => m.unitId === a.unitId);
              if (!issuePreview) {
                note(
                  'واحد متصل اکنون واجد شرایط تحویل نیست؛ وضعیت تخصیص و مواد را بازخوانی کنید.',
                  true,
                );
                return;
              }
              prepare('IssueAllocatedMaterial', a.id, {}, b);
            },
            true,
            true,
            a.id,
          ),
        );
      if (['PLANNED', 'ASSIGNED'].includes(a.state))
        p.append(
          button(
            'آزادکردن تخصیص تحویل‌نشده',
            'p5a-release-allocation',
            (b) => prepare('ReleaseMaterialAllocation', a.id, {}, b),
            true,
            true,
            a.id,
          ),
        );
      if (a.state === 'ISSUED')
        p.append(
          node(
            'p',
            'تحویل‌شده؛ آزادسازی این تخصیص پشتیبانی نمی‌شود. مصرف واقعی فقط در تکمیل عملیات ثبت می‌شود.',
          ),
        );
      detailRegion.append(p);
    }
    if (allocations.nextCursor)
      detailRegion.append(
        button('صفحه بعد تخصیص‌ها', 'p5a-more-allocations', () =>
          loadDetail(order.id, allocations.nextCursor),
        ),
      );
    if (['PLANNED', 'RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state))
      detailRegion.append(button('جست‌وجوی مواد مجاز', 'p5a-materials', () => loadMaterials()));
    detailRegion.append(node('h4', 'ارجاع‌های مدیریتی ثبت‌شده'));
    for (const r of referrals) {
      const p = node('p', 'ارجاع: ');
      p.append(
        exact(r.operationId),
        node('span', ' ← '),
        exact(r.nextOperationId),
        node('span', ' · '),
        exact(r.occurredAt),
        node('span', ' · '),
        exact(r.actor.subject),
      );
      detailRegion.append(p);
    }
    if (!referrals.length) detailRegion.append(node('p', 'ارجاع ثبت‌شده‌ای برای مسیر فعلی نیست.'));
    if (['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state)) {
      for (let i = 0; i < order.route.length - 1; i++) {
        const from = order.route[i]!,
          next = order.route[i + 1]!;
        detailRegion.append(
          button(
            'ثبت ارجاع ' + stationNames[from.station] + ' به ' + stationNames[next.station],
            'p5a-referral',
            (b) => prepare('RecordStationReferral', from.id, { nextOperationId: next.id }, b),
            true,
            true,
            from.id,
          ),
        );
      }
    }
    update();
  }
  function renderEditor() {
    const region = node('div');
    region.id = 'p5a-route-editor';
    const render = () => {
      region.replaceChildren(node('h4', 'ویرایش مسیر پیش از آزادسازی'));
      region.append(
        node(
          'p',
          'مسیر ثابت ده‌مرحله‌ای نیست؛ ایستگاه می‌تواند تکرار شود. با ثبت هر نسخه، شناسه‌های عملیات تازه می‌شوند.',
        ),
      );
      const list = node('ol');
      editor.forEach((s, i) => {
        const li = node('li', stationNames[s]);
        li.append(
          button(
            'بالا',
            'p5a-route-up',
            () => {
              [editor[i - 1], editor[i]] = [editor[i]!, editor[i - 1]!];
              render();
            },
            true,
            i > 0,
          ),
          button(
            'پایین',
            'p5a-route-down',
            () => {
              [editor[i + 1], editor[i]] = [editor[i]!, editor[i + 1]!];
              render();
            },
            true,
            i < editor.length - 1,
          ),
          button(
            'حذف',
            'p5a-route-remove',
            () => {
              editor.splice(i, 1);
              render();
            },
            true,
          ),
        );
        list.append(li);
      });
      region.append(list);
      const label = node('label', 'ایستگاه جدید');
      const select = node('select');
      select.id = 'p5a-route-station';
      for (const s of productionStations) {
        const o = node('option', stationNames[s]);
        o.value = s;
        select.append(o);
      }
      select.value = productionStations[0];
      label.append(select);
      region.append(
        label,
        button(
          'افزودن ایستگاه',
          'p5a-add-route',
          () => {
            editor.push(select.value as PlanningStation);
            render();
          },
          true,
          editor.length < 16,
        ),
        button(
          'بررسی و ثبت مسیر',
          'p5a-save-route',
          (b) => {
            if (detail)
              prepare('PlanProductionOrder', detail.order.id, { route: planningRoute(editor) }, b);
          },
          true,
          editor.length > 0,
        ),
      );
      update();
    };
    render();
    detailRegion.append(region);
  }
  async function loadMaterials(cursor?: string, value?: string) {
    if (!detail || confirmation || sending) return;
    const orderId = detail.order.id;
    const r = await read<Page<Material>>('materials/query', {
      productionOrderId: orderId,
      limit: 25,
      ...(cursor ? { cursor } : {}),
      ...(value ? { filters: { unitId: optionalId(value) } } : {}),
    });
    if (detail?.order.id !== orderId) throw new Superseded();
    materialRegion.replaceChildren(node('h3', '۵. مواد مجاز برای سفارش انتخاب‌شده'));
    materialRegion.append(
      node(
        'p',
        'انتخاب و اتصال، رزرو انحصاری نیست. تحویل، کل واحد را محدود می‌کند حتی اگر وزن برنامه کمتر باشد. نوع ماده توصیفی است؛ تطبیق خودکار یا تبدیل ماده انجام نمی‌شود.',
      ),
    );
    queryControls(materialRegion, 'شناسه دقیق واحد (اختیاری)', 'production-material-unit-id', (v) =>
      loadMaterials(undefined, v),
    );
    if (!r.data.items.length)
      materialRegion.append(
        node(
          'p',
          'ماده مجاز و بدون رزرو پیدا نشد. وضعیت را تازه‌سازی کنید؛ جایگزینی خودکار انجام نمی‌شود.',
        ),
      );
    for (const m of r.data.items) {
      const p = node('p', m.kind + ' · موجود (kg): ');
      p.append(
        exact(m.kg),
        exact(m.unitId),
        node('span', ' · محل: '),
        exact(m.locationId),
        button(
          'انتخاب ماده',
          'p5a-select-material',
          () => {
            selectedMaterial = m;
            renderDetail();
            renderAllocationEditor();
          },
          false,
          true,
          m.unitId,
        ),
      );
      materialRegion.append(p);
    }
    if (r.data.nextCursor)
      materialRegion.append(
        button('صفحه بعد مواد', 'p5a-more-materials', () =>
          loadMaterials(r.data.nextCursor, value),
        ),
      );
    renderAllocationEditor();
  }
  function renderAllocationEditor() {
    let region = materialRegion.querySelector<HTMLElement>('#p5a-allocation-editor');
    if (!region) {
      region = node('div');
      region.id = 'p5a-allocation-editor';
      materialRegion.append(region);
    }
    region.replaceChildren();
    if (!selectedMaterial || !detail) return;
    line(region, 'واحد انتخاب‌شده', selectedMaterial.unitId);
    line(region, 'موجودی مشاهده‌شده (kg)', selectedMaterial.kg);
    const kg = field('وزن مثبت دقیق برنامه (kg؛ رقم لاتین و ممیز نقطه)', 'p5a-allocation-kg');
    kg.input.maxLength = 39;
    kg.input.inputMode = 'decimal';
    const error = node('p');
    error.id = 'p5a-kg-error';
    kg.input.setAttribute('aria-describedby', error.id);
    region.append(
      kg.label,
      error,
      button(
        'بررسی برنامه تخصیص',
        'p5a-plan-allocation',
        (b) => {
          const amount = planningKg(kg.input.value),
            available = planningKg(selectedMaterial!.kg);
          if (amount === undefined || available === undefined || amount > available) {
            invalidField(
              kg.input,
              error,
              'وزن باید مثبت، دقیق و حداکثر موجودی مشاهده‌شده باشد؛ هیچ مقداری گرد نمی‌شود.',
            );
            return;
          }
          prepare(
            'PlanMaterialAllocation',
            crypto.randomUUID(),
            { productionOrderId: detail!.order.id, kg: kg.input.value },
            b,
          );
        },
        true,
      ),
    );
  }
  function prepare(
    command: PlanningCommand,
    targetId: string,
    payload: Record<string, unknown>,
    trigger: HTMLElement,
  ) {
    if (sending || confirmation || deps.writeBlocked() || !customer) return;
    const body = productionCommandBody(command, targetId, payload);
    generation++;
    controller.abort();
    controller = new AbortController();
    const returnFocus = root.contains(trigger)
      ? trigger
      : ([...writes].find(
          (b) =>
            root.contains(b) &&
            b.dataset.action === trigger.dataset.action &&
            b.dataset.id === trigger.dataset.id,
        ) ?? status);
    confirmation = { body, trigger: returnFocus };
    confirmRegion.replaceChildren(node('h3', 'تأیید مستقل: ' + actionNames[command]));
    line(confirmRegion, 'مشتری', customer.customerId);
    line(confirmRegion, 'هدف فرمان', targetId);
    if (detail) {
      line(confirmRegion, 'سفارش تولید', detail.order.id);
      line(confirmRegion, 'سفارش فروش', detail.order.salesOrderId);
    }
    if (command === 'PlanProductionOrder') {
      const route = payload.route as { id: string; station: PlanningStation }[];
      const list = node('ol');
      for (const r of route) {
        const li = node('li', stationNames[r.station]);
        li.append(exact(r.id));
        list.append(li);
      }
      confirmRegion.append(list);
    }
    if (command === 'ReleaseProductionOrder' && detail) {
      line(confirmRegion, 'نسخه مشاهده‌شده مسیر', String(detail.order.routeVersion));
      const list = node('ol');
      for (const r of detail.order.route) {
        const li = node('li', stationNames[r.station]);
        li.append(exact(r.id));
        list.append(li);
      }
      confirmRegion.append(list);
    }
    if (command === 'IssueAllocatedMaterial') {
      const allocation = detail?.allocations.items.find((a) => a.id === targetId);
      if (allocation) {
        line(confirmRegion, 'وزن برنامه (kg)', allocation.kg);
        if (allocation.unitId) line(confirmRegion, 'کل واحد تحویلی', allocation.unitId);
        if (issuePreview && issuePreview.unitId === allocation.unitId)
          line(confirmRegion, 'وزن کل واحد مشاهده‌شده (kg)', issuePreview.kg);
      }
    }
    if (command === 'DraftProductionOrder') {
      line(confirmRegion, 'سفارش فروش', String(payload.salesOrderId));
      line(confirmRegion, 'قلم فروش', String(payload.itemId));
    }
    if (command === 'PlanMaterialAllocation')
      line(confirmRegion, 'وزن برنامه (kg)', String(payload.kg));
    if (command === 'AssignMaterialAllocation')
      line(confirmRegion, 'واحد انتخاب‌شده', String(payload.unitId));
    if (command === 'RecordStationReferral')
      line(confirmRegion, 'عملیات مجاور بعدی', String(payload.nextOperationId));
    const warning =
      command === 'ReleaseProductionOrder'
        ? 'مسیر جاری سرور آزاد می‌شود، نه الزاماً نسخه‌ای که قبلاً دیده‌اید؛ تغییر هم‌زمان مسیر ممکن است. پس از آزادسازی ویرایش مسیر، لغو و بازگشت پشتیبانی نمی‌شود. مسیر قطعی را پس از ثبت بازخوانی کنید.'
        : command === 'IssueAllocatedMaterial'
          ? 'کل واحد به تولید تحویل و محدود می‌شود، حتی اگر وزن برنامه کمتر باشد. این اقدام مصرف موجودی نیست. آزادسازی یا برگشت واحد تحویل‌شده پشتیبانی نمی‌شود.'
          : command === 'AssignMaterialAllocation'
            ? 'اتصال واحد، رزرو انحصاری نیست؛ ممکن است تحویل هم‌زمان دیگری زودتر ثبت شود.'
            : command === 'RecordStationReferral'
              ? 'فقط ارجاع به عملیات مجاور ثبت می‌شود؛ وضعیت عملیات، موجودی، تأیید اپراتور یا انتساب فرد تغییر نمی‌کند.'
              : 'هر فرمان مستقل است. فرمان بعدی خودکار اجرا نمی‌شود؛ نتیجه قطعی را بازخوانی کنید.';
    confirmRegion.append(node('p', warning));
    const ack = node('input');
    ack.type = 'checkbox';
    ack.id = 'p5a-confirm-ack';
    const label = node('label', 'اطلاعات و محدودیت این فرمان را بررسی کردم.');
    label.prepend(ack);
    confirmRegion.append(label);
    confirmRegion.append(
      button(
        'تأیید نهایی ' + actionNames[command],
        'p5a-confirm',
        async () => {
          if (!ack.checked) {
            note('ابتدا بررسی اطلاعات و محدودیت را تأیید کنید.', true);
            ack.focus();
            return;
          }
          if (!confirmation || !customer || deps.writeBlocked()) return;
          const original = confirmation,
            focusGeneration = generation,
            focusCustomer = customer.customerId,
            focusOrder = detail?.order.id,
            focused = document.activeElement,
            focusSignal = controller.signal;
          let restoreFocus =
            command === 'ReleaseMaterialAllocation' && !!focused && confirmRegion.contains(focused);
          const stopFocusWatch = () => {
            restoreFocus = false;
            document.removeEventListener('pointerdown', stopFocusWatch, true);
            document.removeEventListener('keydown', stopFocusWatch, true);
            document.removeEventListener('focusin', focusChanged, true);
            focusSignal.removeEventListener('abort', stopFocusWatch);
          };
          const focusChanged = (event: Event) => {
            if (event.target !== focused && event.target !== document.body) stopFocusWatch();
          };
          if (restoreFocus) {
            document.addEventListener('pointerdown', stopFocusWatch, true);
            document.addEventListener('keydown', stopFocusWatch, true);
            document.addEventListener('focusin', focusChanged, true);
            focusSignal.addEventListener('abort', stopFocusWatch, { once: true });
          }
          sending = true;
          update();
          try {
            const outcome = await deps.command(original.body, customer.customerId);
            if (confirmation !== original || !deps.canUse()) return;
            confirmation = undefined;
            confirmRegion.hidden = true;
            if (outcome === 'accepted') {
              note('فرمان قطعی شد؛ در حال بازخوانی وضعیت…');
              sending = false;
              await refreshAfterCommand(original.body);
              if (
                restoreFocus &&
                generation === focusGeneration &&
                customer?.customerId === focusCustomer &&
                detail?.order.id === focusOrder &&
                detail?.allocations.items.some(
                  (a) => a.id === targetId && a.state === 'RELEASED',
                ) &&
                !confirmation &&
                deps.canUse() &&
                document.hasFocus() &&
                (document.activeElement === document.body || document.activeElement === focused) &&
                detailRegion.isConnected &&
                detailRegion.getClientRects().length > 0 &&
                document.defaultView?.getComputedStyle(detailRegion).visibility === 'visible'
              )
                detailRegion.focus();
            } else
              note(
                outcome === 'uncertain'
                  ? 'نتیجه نامشخص است؛ فقط همان درخواست را از پیگیری عملیات قبلی بازیابی کنید.'
                  : 'فرمان رد شد. وضعیت را بازخوانی و اصلاح را جداگانه تأیید کنید.',
                true,
              );
          } finally {
            stopFocusWatch();
            sending = false;
            update();
          }
        },
        true,
      ),
      button('بازگشت بدون ارسال', 'p5a-cancel', () => {
        confirmation = undefined;
        confirmRegion.hidden = true;
        returnFocus.focus();
        update();
      }),
    );
    confirmRegion.hidden = false;
    confirmRegion.tabIndex = -1;
    confirmRegion.focus();
    update();
  }
  async function refreshAfterCommand(body: string) {
    if (!deps.canUse()) return;
    const b = JSON.parse(body) as {
      command: string;
      target: { id: string; kind: string };
      payload: { productionOrderId?: string };
    };
    confirmation = undefined;
    confirmRegion.hidden = true;
    const orderId =
      b.target.kind === 'production-order'
        ? b.target.id
        : (b.payload.productionOrderId ?? detail?.order.id);
    await loadOrders();
    if (orderId) await loadDetail(orderId);
  }
  function update() {
    for (const b of writes)
      b.disabled = b.dataset.enabled === 'false' || sending || deps.writeBlocked();
  }
  function hide() {
    generation++;
    controller.abort();
    controller = new AbortController();
    needsRefresh = true;
  }
  function clear() {
    hide();
    customer = undefined;
    demand = undefined;
    detail = undefined;
    selectedMaterial = undefined;
    issuePreview = undefined;
    confirmation = undefined;
    sending = false;
    initialized = false;
    writes.clear();
    root.replaceChildren();
  }
  function show() {
    if (!deps.canUse()) return;
    if (!initialized) mount();
    root.hidden = false;
    if (needsRefresh) {
      confirmation = undefined;
      confirmRegion.hidden = true;
      selectedMaterial = undefined;
      detail = undefined;
      detailRegion.replaceChildren();
      materialRegion.replaceChildren();
      needsRefresh = false;
    }
    void loadCustomers().catch((e) => {
      if (!(e instanceof Superseded) && deps.canUse()) note(deps.error(e), true);
    });
    if (customer)
      void loadOrders().catch((e) => {
        if (!(e instanceof Superseded) && deps.canUse()) note(deps.error(e), true);
      });
  }
  return {
    show,
    hide,
    clear,
    update,
    canLeave: () => !sending && !confirmation,
    refreshAfterCommand,
    getCustomer: () => customer?.customerId,
  };
}
