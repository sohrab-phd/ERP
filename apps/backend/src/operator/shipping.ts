export type ShippingCommand =
  | 'DraftPackage'
  | 'PackPackage'
  | 'UnpackPackage'
  | 'DraftShipment'
  | 'AssignPackageToShipment'
  | 'MarkShipmentReady'
  | 'StartLoading'
  | 'DispatchShipment';
export interface ShippingEntry {
  packageId: string;
  reservationId: string;
  unitId: string;
  itemId: string;
  kg: string;
}
export interface ShippingDocument {
  packageId?: string;
  shipmentId?: string;
  orderId: string;
  state: string;
  blocked: boolean;
  blocker?: string;
  atLeast?: number;
  totalKg?: string;
  unitCount?: number;
  packageCount?: number;
  manifest?: ShippingEntry[];
  packages?: string[];
  dispatch?: ShippingEntry[];
  postingVerified?: boolean;
  createdAt?: string;
  updatedAt?: string;
  dispatchedAt?: string;
  actorIssuer?: string;
  actorSubject?: string;
  dispatchIssuer?: string;
  dispatchSubject?: string;
}
interface Candidate {
  reservationId: string;
  unitId: string;
  itemId: string;
  kg: string;
  unitState: string;
  eligible: boolean;
  reason?: string;
  packageId?: string;
  shipmentId?: string;
}
export interface ShippingOrderContext {
  orderId: string;
  items: {
    itemId: string;
    demandedKg: string;
    allowPartialShipment: boolean;
    shippedKg: string;
    remainingKg: string;
  }[];
  reservations: Candidate[];
}
interface Customer {
  customerId: string;
  displayName: string;
}
interface Order {
  orderId: string;
  confirmedAt: string;
}
interface Page<T> {
  items: T[];
  nextCursor?: string;
  observedAt?: string;
}
interface Detail<T> {
  data: T;
  nextCursor?: string;
  observedAt?: string;
}
export interface ShippingDependencies {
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
const packageCommands = new Set<ShippingCommand>([
  'DraftPackage',
  'PackPackage',
  'UnpackPackage',
  'AssignPackageToShipment',
]);
const commands = new Set<ShippingCommand>([
  ...packageCommands,
  'DraftShipment',
  'MarkShipmentReady',
  'StartLoading',
  'DispatchShipment',
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export function shippingCommandBody(
  command: ShippingCommand,
  targetId: string,
  payload: Record<string, unknown> = {},
): string {
  if (!commands.has(command) || !uuid.test(targetId)) throw new Error('Invalid Shipping command');
  return JSON.stringify({
    command,
    contract_version: 1,
    idempotency_key: crypto.randomUUID(),
    target: { kind: packageCommands.has(command) ? 'package' : 'shipment', id: targetId },
    payload,
    preconditions: {},
  });
}
export function shippingWholeKg(value: string): bigint | undefined {
  return typeof value === 'string' && /^[1-9][0-9]{0,19}$/u.test(value) && !value.endsWith('\n')
    ? BigInt(value)
    : undefined;
}
const scale = 10n ** 18n;
function quantity(value: string): bigint {
  if (
    typeof value !== 'string' ||
    value.length > 40 ||
    !/^(0|[1-9][0-9]{0,19})(\.[0-9]{1,18})?$/u.test(value) ||
    value.endsWith('\n')
  )
    throw new Error('Invalid exact kg');
  const [a, b = ''] = value.split('.');
  return BigInt(a!) * scale + BigInt(b.padEnd(18, '0'));
}
export function shippingManifestCheck(
  entries: readonly ShippingEntry[],
  context: ShippingOrderContext,
  requireComplete: boolean,
): boolean {
  if (
    entries.length < 1 ||
    entries.length > 32 ||
    new Set(entries.map((e) => e.unitId)).size !== entries.length ||
    new Set(entries.map((e) => e.reservationId)).size !== entries.length
  )
    return false;
  try {
    const totals = new Map<string, bigint>();
    for (const e of entries) {
      if (shippingWholeKg(e.kg) === undefined) return false;
      totals.set(e.itemId, (totals.get(e.itemId) ?? 0n) + quantity(e.kg));
    }
    for (const [id, total] of totals) {
      const line = context.items.find((i) => i.itemId === id);
      if (
        !line ||
        total > quantity(line.remainingKg) ||
        (requireComplete && !line.allowPartialShipment && total !== quantity(line.remainingKg))
      )
        return false;
    }
    return true;
  } catch {
    return false;
  }
}
export function shippingCanAssign(
  pkg: ShippingDocument,
  shipment: ShippingDocument,
  context: ShippingOrderContext,
): boolean {
  return (
    pkg.state === 'PACKED' &&
    shipment.state === 'DRAFT' &&
    !pkg.blocked &&
    !shipment.blocked &&
    pkg.orderId === shipment.orderId &&
    context.orderId === pkg.orderId &&
    (shipment.packages?.length ?? 0) < 32 &&
    !shipment.packages?.includes(pkg.packageId!) &&
    shippingManifestCheck([...(shipment.manifest ?? []), ...(pkg.manifest ?? [])], context, false)
  );
}
const stateNames: Record<string, string> = {
  DRAFT: 'پیش‌نویس',
  PACKED: 'بسته‌شده',
  UNPACKED: 'بازشده؛ سابقه محفوظ',
  ASSIGNED_TO_SHIPMENT: 'متصل به محموله',
  READY: 'آماده بارگیری',
  LOADING: 'در حال بارگیری',
  DISPATCHED: 'ارسال‌شده',
};
const actionNames: Record<ShippingCommand, string> = {
  DraftPackage: 'ساخت بسته',
  PackPackage: 'بستن بسته',
  UnpackPackage: 'بازکردن بسته',
  DraftShipment: 'ساخت محموله',
  AssignPackageToShipment: 'اتصال بسته به محموله',
  MarkShipmentReady: 'آماده‌سازی محموله',
  StartLoading: 'شروع بارگیری',
  DispatchShipment: 'ثبت نهایی خروج و ارسال',
};
const reasonNames: Record<string, string> = {
  NOT_WHOLE_KG: 'وزن رزرو عدد صحیح کیلوگرم نیست',
  PARTIAL_UNIT: 'رزرو، کل واحد موجودی را پوشش نمی‌دهد',
  ALREADY_PACKED: 'واحد قبلاً بسته‌بندی شده است',
  UNIT_STATE: 'وضعیت فعلی واحد مجاز نیست',
  PACKAGE_LIMIT: 'تعداد بسته‌ها بیشتر از ۳۲ است',
  UNIT_LIMIT: 'تعداد واحدها بیشتر از ۳۲ است',
};
class Cancelled extends Error {}
export function createShipping(deps: ShippingDependencies) {
  const root = deps.root;
  let generation = 0,
    detailRequest = 0,
    contextRequest = 0,
    investigationRequest = 0,
    controller = new AbortController(),
    initialized = false,
    resumeRequired = false,
    sending = false;
  let customer: Customer | undefined,
    orderId: string | undefined,
    context: ShippingOrderContext | undefined;
  let packageDetail: ShippingDocument | undefined, shipmentDetail: ShippingDocument | undefined;
  let customerCursor: string | undefined,
    orderCursor: string | undefined,
    reservationCursor: string | undefined;
  const cursors: { package?: string; shipment?: string } = {},
    requests = { package: 0, shipment: 0 };
  const selected = new Map<string, Candidate>(),
    writeButtons = new Set<HTMLButtonElement>();
  let confirmation: { body: string; command: ShippingCommand; trigger: HTMLElement } | undefined;
  let status: HTMLElement,
    observed: HTMLElement,
    customers: HTMLElement,
    orders: HTMLElement,
    contextRegion: HTMLElement,
    packages: HTMLElement,
    shipments: HTMLElement,
    detail: HTMLElement,
    confirmRegion: HTMLElement;
  const filters: { package: string; shipment: string } = { package: '', shipment: '' };
  function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function id(value: string) {
    const e = node('bdi', value);
    e.dir = 'ltr';
    e.className = 'exact-value';
    return e;
  }
  function notice(text: string, error = false) {
    status.textContent = text;
    status.dataset.kind = error ? 'error' : 'success';
    if (error) status.focus();
  }
  function button(
    label: string,
    work: (trigger: HTMLButtonElement) => void | Promise<void>,
    write = false,
    enabled = true,
  ) {
    const b = node('button', label);
    b.type = 'button';
    b.disabled = !enabled;
    b.dataset.blocked = enabled ? '' : '1';
    if (write) {
      writeButtons.add(b);
      b.disabled = !enabled || deps.writeBlocked() || sending;
    }
    b.addEventListener('click', () => {
      if (b.disabled) return;
      void Promise.resolve()
        .then(() => work(b))
        .catch((e) => {
          if (!(e instanceof Cancelled) && deps.canUse()) notice(deps.error(e), true);
        });
    });
    return b;
  }
  function update() {
    for (const b of writeButtons) {
      if (!root.contains(b)) {
        writeButtons.delete(b);
        continue;
      }
      b.disabled = !!b.dataset.blocked || deps.writeBlocked() || sending;
    }
  }
  function section(title: string) {
    const s = node('section');
    s.append(node('h3', title));
    root.append(s);
    return s;
  }
  function resetReads() {
    generation++;
    detailRequest++;
    contextRequest++;
    controller.abort();
    controller = new AbortController();
  }
  async function read<T>(suffix: string, body: object, roster = false): Promise<T> {
    const token = generation;
    if (!deps.canUse()) throw new Cancelled();
    root.setAttribute('aria-busy', 'true');
    try {
      const data = await deps.api<T>(
        '/shipping/v1/' + suffix,
        body,
        roster ? undefined : customer?.customerId,
        controller.signal,
      );
      if (token !== generation || !deps.canUse()) throw new Cancelled();
      const time = (data as { observedAt?: string }).observedAt;
      if (time)
        observed.replaceChildren(
          node('span', 'آخرین مشاهده: '),
          id(time),
          node('span', '؛ مجوز و موجودی هنگام اجرای فرمان دوباره بررسی می‌شود.'),
        );
      return data;
    } finally {
      if (token === generation) root.setAttribute('aria-busy', 'false');
    }
  }
  function initialize() {
    root.replaceChildren();
    root.className = 'shipping-workspace';
    writeButtons.clear();
    root.append(node('h2', 'بسته‌بندی و ارسال'));
    status = node('p');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.tabIndex = -1;
    observed = node('p');
    root.append(status, observed);
    customers = section('۱. مشتری');
    customers.append(button('جست‌وجوی دوباره مشتریان', () => loadCustomers(false)));
    orders = section('۲. سفارش تأییدشده');
    contextRegion = section('رزروهای فعال و تعهد سفارش');
    packages = section('بسته‌ها');
    shipments = section('محموله‌ها');
    detail = section('جزئیات و اقدام بعدی');
    confirmRegion = section('تأیید عملیات');
    confirmRegion.hidden = true;
    initialized = true;
  }
  async function loadCustomers(more = false) {
    const page = await read<Page<Customer>>(
      'customers/query',
      { limit: 25, ...(more && customerCursor ? { cursor: customerCursor } : {}) },
      true,
    );
    customers.replaceChildren(node('h3', '۱. مشتری'));
    customers.append(button('جست‌وجوی دوباره مشتریان', () => loadCustomers(false)));
    if (!page.items.length) customers.append(node('p', 'مشتری مجاز برای نقش ارسال وجود ندارد.'));
    for (const c of page.items) {
      const b = button(c.displayName, () => chooseCustomer(c));
      b.append(node('span', ' · '), id(c.customerId));
      customers.append(b);
    }
    customerCursor = page.nextCursor;
    if (customerCursor) customers.append(button('صفحه بعد مشتریان', () => loadCustomers(true)));
  }
  async function chooseCustomer(value: Customer) {
    if (confirmation || sending || deps.customerChanged(value.customerId) === false) return;
    resetReads();
    customer = value;
    orderId = undefined;
    context = undefined;
    selected.clear();
    packageDetail = undefined;
    shipmentDetail = undefined;
    confirmation = undefined;
    orderCursor = undefined;
    reservationCursor = undefined;
    delete cursors.package;
    delete cursors.shipment;
    observed.textContent = '';
    orders.replaceChildren(node('p', 'در حال دریافت سفارش‌های مشتری انتخاب‌شده…'));
    packages.replaceChildren();
    shipments.replaceChildren();
    detail.replaceChildren();
    confirmRegion.hidden = true;
    contextRegion.replaceChildren(node('p', 'سفارش را انتخاب کنید.'));
    await loadOrders();
    await loadDocuments('package');
    await loadDocuments('shipment');
    update();
  }
  async function loadOrders(more = false) {
    if (!customer) return;
    const page = await read<Page<Order>>('orders/query', {
      limit: 25,
      ...(more && orderCursor ? { cursor: orderCursor } : {}),
    });
    orders.replaceChildren(node('h3', '۲. سفارش تأییدشده'), node('p', customer.displayName));
    orders.append(button('جست‌وجوی دوباره سفارش‌ها', () => loadOrders(false)));
    if (!page.items.length) orders.append(node('p', 'سفارش تأییدشده‌ای وجود ندارد.'));
    for (const o of page.items) {
      const b = button('انتخاب سفارش ', () => chooseOrder(o.orderId));
      b.append(id(o.orderId));
      orders.append(b);
    }
    orderCursor = page.nextCursor;
    if (orderCursor) orders.append(button('صفحه بعد سفارش‌ها', () => loadOrders(true)));
  }
  async function chooseOrder(value: string) {
    if (confirmation || sending) return;
    resetReads();
    orderId = value;
    context = undefined;
    selected.clear();
    packageDetail = undefined;
    shipmentDetail = undefined;
    reservationCursor = undefined;
    delete cursors.package;
    delete cursors.shipment;
    observed.textContent = '';
    detail.replaceChildren();
    contextRegion.replaceChildren(node('p', 'در حال دریافت رزروهای سفارش انتخاب‌شده…'));
    packages.replaceChildren();
    shipments.replaceChildren();
    await loadContext();
    await loadDocuments('package');
    await loadDocuments('shipment');
  }
  async function loadContext(more = false, readback = false) {
    if (!orderId) return;
    if (!readback && (confirmation || sending)) return;
    const selectedOrder = orderId,
      ticket = ++contextRequest;
    const response = await read<Detail<ShippingOrderContext>>('order-context', {
      orderId: selectedOrder,
      limit: 25,
      ...(more && reservationCursor ? { cursor: reservationCursor } : {}),
    });
    if (
      ticket !== contextRequest ||
      orderId !== selectedOrder ||
      (!readback && (confirmation || sending))
    )
      return;
    context = response.data;
    reservationCursor = response.nextCursor;
    renderContext();
  }
  function entries(
    rows: readonly { unitId: string; reservationId: string; itemId: string; kg: string }[],
  ) {
    const wrap = node('div');
    wrap.className = 'table-scroll';
    const table = node('table');
    const head = node('tr');
    for (const label of ['واحد موجودی', 'رزرو', 'قلم سفارش', 'وزن (kg)'])
      head.append(node('th', label));
    table.append(head);
    for (const r of rows) {
      const tr = node('tr');
      for (const v of [r.unitId, r.reservationId, r.itemId, r.kg]) {
        const td = node('td');
        td.append(id(v));
        tr.append(td);
      }
      table.append(tr);
    }
    wrap.append(table);
    return wrap;
  }
  function renderContext() {
    contextRegion.replaceChildren(node('h3', 'رزروهای فعال و تعهد سفارش'));
    if (!context) return;
    contextRegion.append(id(context.orderId));
    const table = node('table'),
      head = node('tr');
    for (const x of ['قلم', 'درخواست (kg)', 'ارسال‌شده (kg)', 'مانده (kg)', 'ارسال جزئی'])
      head.append(node('th', x));
    table.append(head);
    for (const i of context.items) {
      const row = node('tr');
      for (const x of [
        i.itemId,
        i.demandedKg,
        i.shippedKg,
        i.remainingKg,
        i.allowPartialShipment ? 'مجاز' : 'هر بار، تمام مانده این قلم',
      ]) {
        const td = node('td');
        td.append(id(x));
        row.append(td);
      }
      table.append(row);
    }
    const tableWrap = node('div');
    tableWrap.className = 'table-scroll';
    tableWrap.append(table);
    contextRegion.append(tableWrap);
    contextRegion.append(
      button('بازخوانی رزروها و مانده', () => {
        selected.clear();
        return loadContext();
      }),
    );
    if (!context.reservations.length)
      contextRegion.append(node('p', 'رزرو فعال برای این سفارش وجود ندارد.'));
    for (const r of context.reservations) {
      const label = node('label'),
        check = node('input');
      check.type = 'checkbox';
      check.checked = selected.has(r.reservationId);
      check.disabled = !r.eligible || deps.writeBlocked();
      label.append(
        check,
        id(r.unitId),
        node(
          'span',
          ' — ' +
            r.kg +
            ' kg — ' +
            (r.reason ? (reasonNames[r.reason] ?? 'فعلاً قابل ارسال نیست') : 'کل واحد رزروشده'),
        ),
      );
      if (r.packageId)
        label.append(button('مشاهده بسته موجود', () => openDocument('package', r.packageId!)));
      check.addEventListener('change', () => {
        if (confirmation || sending || deps.writeBlocked()) {
          check.checked = selected.has(r.reservationId);
          return;
        }
        if (check.checked && selected.size >= 32) {
          check.checked = false;
          notice('حداکثر ۳۲ واحد در یک بسته مجاز است.', true);
          return;
        }
        if (check.checked) selected.set(r.reservationId, r);
        else selected.delete(r.reservationId);
        renderContext();
      });
      contextRegion.append(label);
    }
    contextRegion.append(node('p', 'واحد انتخاب‌شده: ' + selected.size));
    if (selected.size) contextRegion.append(entries([...selected.values()]));
    contextRegion.append(
      button(
        'ساخت بسته از واحدهای انتخاب‌شده',
        (trigger) =>
          prepare(
            'DraftPackage',
            crypto.randomUUID(),
            { orderId, reservationIds: [...selected.keys()] },
            trigger,
          ),
        true,
        selected.size > 0,
      ),
    );
    contextRegion.append(
      button(
        'ساخت محموله جدید برای این سفارش',
        (trigger) => prepare('DraftShipment', crypto.randomUUID(), { orderId }, trigger),
        true,
      ),
    );
    if (reservationCursor) contextRegion.append(button('صفحه بعد رزروها', () => loadContext(true)));
  }
  async function loadDocuments(kind: 'package' | 'shipment', more = false) {
    if (!customer) return;
    const request = ++requests[kind];
    const page = await read<Page<ShippingDocument>>(
      kind === 'package' ? 'packages/query' : 'shipments/query',
      {
        limit: 25,
        filters: {
          ...(orderId ? { orderId } : {}),
          ...(filters[kind] ? { state: filters[kind] } : {}),
        },
        ...(more && cursors[kind] ? { cursor: cursors[kind] } : {}),
      },
    );
    if (request !== requests[kind]) return;
    const area = kind === 'package' ? packages : shipments;
    area.replaceChildren(node('h3', kind === 'package' ? 'بسته‌ها' : 'محموله‌ها'));
    const label = node('label', 'وضعیت '),
      filter = node('select');
    const choices =
      kind === 'package'
        ? ['', 'DRAFT', 'PACKED', 'ASSIGNED_TO_SHIPMENT', 'UNPACKED']
        : ['', 'DRAFT', 'READY', 'LOADING', 'DISPATCHED'];
    for (const state of choices) {
      const opt = node('option', state ? stateNames[state] : 'همه وضعیت‌ها');
      opt.value = state;
      filter.append(opt);
    }
    filter.value = filters[kind];
    filter.addEventListener('change', () => {
      filters[kind] = filter.value;
    });
    label.append(filter);
    area.append(
      label,
      button('جست‌وجوی ' + (kind === 'package' ? 'بسته‌ها' : 'محموله‌ها'), () =>
        loadDocuments(kind),
      ),
    );
    if (!page.items.length) area.append(node('p', 'سندی با این شرایط وجود ندارد.'));
    for (const d of page.items) {
      const docId = (kind === 'package' ? d.packageId : d.shipmentId)!;
      const b = button((stateNames[d.state] ?? d.state) + ' — ', () => openDocument(kind, docId));
      b.append(id(docId));
      area.append(b);
      area.append(
        node(
          'p',
          d.blocked
            ? (reasonNames[d.blocker ?? ''] ?? 'سند متوقف است') + '؛ حداقل ' + d.atLeast
            : d.totalKg + ' kg — ' + d.unitCount + ' واحد',
        ),
      );
    }
    if (page.nextCursor) cursors[kind] = page.nextCursor;
    else delete cursors[kind];
    if (page.nextCursor)
      area.append(
        button('صفحه بعد ' + (kind === 'package' ? 'بسته‌ها' : 'محموله‌ها'), () =>
          loadDocuments(kind, true),
        ),
      );
  }
  async function openDocument(kind: 'package' | 'shipment', docId: string, readback = false) {
    if (!readback && (confirmation || sending)) return;
    const ticket = ++detailRequest;
    packageDetail = undefined;
    shipmentDetail = undefined;
    detail.replaceChildren(node('p', 'در حال دریافت جزئیات سند…'));
    const response = await read<Detail<ShippingDocument>>(
      kind === 'package' ? 'packages/detail' : 'shipments/detail',
      kind === 'package' ? { packageId: docId } : { shipmentId: docId },
    );
    if (ticket !== detailRequest || (!readback && (confirmation || sending))) return;
    const d = response.data;
    if (orderId !== d.orderId) {
      orderId = d.orderId;
      selected.clear();
      context = undefined;
      contextRegion.replaceChildren();
      await loadContext(false, readback);
      if (ticket !== detailRequest || (!readback && (confirmation || sending))) return;
    }
    packageDetail = kind === 'package' ? d : undefined;
    shipmentDetail = kind === 'shipment' ? d : undefined;
    detail.replaceChildren(
      node('h3', kind === 'package' ? 'جزئیات بسته' : 'جزئیات محموله'),
      id(docId),
      node('p', stateNames[d.state] ?? d.state),
    );
    detail.append(
      button('بازگشت به فهرست', () => {
        if (confirmation || sending) return;
        detailRequest++;
        packageDetail = undefined;
        shipmentDetail = undefined;
        detail.replaceChildren();
      }),
      button('بازخوانی وضعیت فعلی', () => openDocument(kind, docId)),
    );
    if (d.blocked) {
      detail.append(
        node(
          'p',
          (reasonNames[d.blocker ?? ''] ?? 'سند متوقف است') +
            '؛ حداقل ' +
            d.atLeast +
            '. پیش‌نویس نامعتبر خودکار اصلاح نمی‌شود.',
        ),
      );
      if (kind === 'shipment') {
        const region = node('section');
        detail.append(
          button('بسته‌های این محموله', () => investigate(docId, undefined, region)),
          region,
        );
      }
      return;
    }
    detail.append(node('p', 'وزن کل: ' + d.totalKg + ' kg'), entries(d.manifest ?? []));
    for (const [label, value] of [
      ['ایجاد', d.createdAt],
      ['آخرین تغییر', d.updatedAt],
      ['ثبت‌کننده', d.actorSubject],
      ['زمان ارسال', d.dispatchedAt],
      ['ارسال‌کننده', d.dispatchSubject],
    ])
      if (value) {
        const row = node('p', label + ': ');
        row.append(id(value));
        detail.append(row);
      }
    if (d.state === 'DISPATCHED') {
      if (d.postingVerified !== true || !d.dispatch?.length) throw new Error('Unverified dispatch');
      detail.append(
        node(
          'p',
          'خروج موجودی و مصرف رزروها تأیید شد. این وضعیت، تأیید تحویل به مشتری یا بستن سفارش نیست.',
        ),
      );
      return;
    }
    const add = (cmd: ShippingCommand, enabled = true) =>
      detail.append(
        button(actionNames[cmd], (trigger) => prepare(cmd, docId, {}, trigger), true, enabled),
      );
    if (kind === 'package') {
      if (d.state === 'DRAFT') add('PackPackage');
      if (d.state === 'PACKED') {
        add('UnpackPackage');
        const picker = node('section');
        let pickerRequest = 0;
        const current = () =>
          ticket === detailRequest && packageDetail === d && detail.contains(picker);
        const pickPage = async (cursor?: string) => {
          if (confirmation || sending || !current()) return;
          const request = ++pickerRequest;
          const list = await read<Page<ShippingDocument>>('shipments/query', {
            limit: 25,
            filters: { orderId: d.orderId, state: 'DRAFT' },
            ...(cursor ? { cursor } : {}),
          });
          if (!current() || request !== pickerRequest || confirmation || sending) return;
          picker.replaceChildren(node('h4', 'انتخاب محموله پیش‌نویس همین سفارش'));
          if (!list.items.length)
            picker.append(node('p', 'محموله پیش‌نویس قابل انتخاب وجود ندارد.'));
          for (const row of list.items) {
            const target = row.shipmentId!;
            const choose = button(
              'افزودن بسته به ',
              async (trigger) => {
                if (!current() || confirmation || sending) return;
                const shipment = (
                  await read<Detail<ShippingDocument>>('shipments/detail', { shipmentId: target })
                ).data;
                if (!current() || confirmation || sending) return;
                await loadContext();
                if (!current() || confirmation || sending) return;
                if (!context || !shippingCanAssign(d, shipment, context)) {
                  notice(
                    'افزودن بسته به این محموله با وضعیت فعلی مجاز نیست. داده‌ها را بررسی کنید.',
                    true,
                  );
                  return;
                }
                shipmentDetail = shipment;
                prepare('AssignPackageToShipment', docId, { shipmentId: target }, trigger);
              },
              true,
            );
            choose.append(id(target));
            picker.append(choose);
          }
          if (cursor) picker.append(button('صفحه نخست محموله‌ها', () => pickPage()));
          if (list.nextCursor)
            picker.append(
              button('صفحه بعد محموله‌های قابل انتخاب', () => pickPage(list.nextCursor)),
            );
        };
        detail.append(
          button('انتخاب محموله برای افزودن این بسته', () => pickPage(), true),
          picker,
        );
      }
      if (d.shipmentId && d.state === 'ASSIGNED_TO_SHIPMENT')
        detail.append(button('مشاهده محموله متصل', () => openDocument('shipment', d.shipmentId!)));
    } else {
      if (d.state === 'DRAFT')
        add(
          'MarkShipmentReady',
          !!context && shippingManifestCheck(d.manifest ?? [], context, true),
        );
      if (d.state === 'READY') add('StartLoading');
      if (d.state === 'LOADING') add('DispatchShipment');
      if (!d.manifest?.length)
        detail.append(
          node(
            'p',
            'محموله هنوز بسته‌ای ندارد. بسته بسته‌بندی‌شده همین سفارش را انتخاب و متصل کنید.',
          ),
        );
    }
  }
  async function investigate(shipmentId: string, cursor: string | undefined, region: HTMLElement) {
    if (confirmation || sending || !detail.contains(region)) return;
    const ticket = detailRequest,
      request = ++investigationRequest;
    const page = await read<Page<ShippingDocument>>('packages/query', {
      limit: 25,
      filters: { shipmentId },
      ...(cursor ? { cursor } : {}),
    });
    if (
      ticket !== detailRequest ||
      request !== investigationRequest ||
      confirmation ||
      sending ||
      !detail.contains(region)
    )
      return;
    region.replaceChildren();
    for (const p of page.items) {
      const open = button('بازرسی بسته ', () => openDocument('package', p.packageId!));
      open.append(id(p.packageId!));
      region.append(open);
    }
    if (cursor)
      region.append(
        button('صفحه نخست بسته‌های محموله', () => investigate(shipmentId, undefined, region)),
      );
    if (page.nextCursor)
      region.append(
        button('ادامه بررسی بسته‌های محموله', () =>
          investigate(shipmentId, page.nextCursor, region),
        ),
      );
  }
  function prepare(
    command: ShippingCommand,
    targetId: string,
    payload: Record<string, unknown>,
    trigger: HTMLElement,
  ) {
    if (!customer || !context || deps.writeBlocked() || sending) return;
    if (command === 'DraftPackage') {
      const values = [...selected.values()];
      if (
        !values.length ||
        values.length > 32 ||
        values.some((r) => !r.eligible || shippingWholeKg(r.kg) === undefined)
      ) {
        notice('فقط کل واحدهای فعال و مجاز را انتخاب کنید.', true);
        return;
      }
    }
    confirmation = { command, body: shippingCommandBody(command, targetId, payload), trigger };
    confirmRegion.replaceChildren(node('h3', 'تأیید ' + actionNames[command]));
    const customerRow = node('p', 'مشتری: ' + customer.displayName + ' · ');
    customerRow.append(id(customer.customerId));
    confirmRegion.append(customerRow);
    for (const [label, value] of [
      ['سفارش: ', context.orderId],
      [packageCommands.has(command) ? 'بسته هدف: ' : 'محموله هدف: ', targetId],
    ] as const) {
      const row = node('p', label);
      row.append(id(value));
      confirmRegion.append(row);
    }
    const manifest =
      command === 'DraftPackage'
        ? [...selected.values()]
        : command === 'AssignPackageToShipment'
          ? [...(shipmentDetail?.manifest ?? []), ...(packageDetail?.manifest ?? [])]
          : command === 'PackPackage' || command === 'UnpackPackage'
            ? packageDetail?.manifest
            : shipmentDetail?.manifest;
    if (command === 'AssignPackageToShipment') {
      const target = node('p', 'محموله مقصد: ');
      target.append(id(String(payload.shipmentId)));
      confirmRegion.append(target);
    }
    if (manifest?.length) {
      const totals = new Map<string, bigint>();
      let total = 0n;
      for (const row of manifest) {
        const value = shippingWholeKg(row.kg);
        if (value === undefined) throw new Error('Invalid whole-Unit preview');
        total += value;
        totals.set(row.itemId, (totals.get(row.itemId) ?? 0n) + value);
      }
      const counts = node('p', 'تعداد بسته / واحد و مجموع پیشنهادی (kg): ');
      const packageCount =
        command === 'DraftPackage' ? 1 : new Set(manifest.map((row) => row.packageId)).size;
      counts.append(id(packageCount + ' / ' + manifest.length + ' / ' + total.toString()));
      const table = node('table'),
        head = node('tr');
      for (const text of [
        'قلم',
        'تقاضا (kg)',
        'ارسال‌شده (kg)',
        'باقی‌مانده (kg)',
        'پیشنهادی این عملیات (kg)',
        'ارسال جزئی',
      ])
        head.append(node('th', text));
      table.append(head);
      for (const line of context.items) {
        const row = node('tr');
        for (const value of [
          line.itemId,
          line.demandedKg,
          line.shippedKg,
          line.remainingKg,
          (totals.get(line.itemId) ?? 0n).toString(),
          line.allowPartialShipment ? 'مجاز' : 'کل باقی‌مانده در ارسال',
        ]) {
          const cell = node('td');
          cell.append(id(value));
          row.append(cell);
        }
        table.append(row);
      }
      const scroll = node('div');
      scroll.className = 'table-scroll';
      scroll.append(table);
      confirmRegion.append(counts, entries(manifest), scroll);
    }
    const warning =
      command === 'AssignPackageToShipment'
        ? 'پس از اتصال، جداسازی یا بازکردن بسته پشتیبانی نمی‌شود.'
        : command === 'MarkShipmentReady'
          ? 'بازگشت محموله آماده به پیش‌نویس پشتیبانی نمی‌شود.'
          : command === 'StartLoading'
            ? 'شروع بارگیری به معنای خروج موجودی نیست؛ لغو بارگیری یا بازگشت به پیش‌نویس پشتیبانی نمی‌شود.'
            : command === 'DispatchShipment'
              ? 'این اقدام خروج قطعی کل واحدها و مصرف رزروها را ثبت می‌کند؛ برگشت ارسال پشتیبانی نمی‌شود. تأیید تحویل مشتری و بستن سفارش انجام نمی‌شود.'
              : command === 'UnpackPackage'
                ? 'سابقه بسته بازشده حفظ می‌شود؛ برای بسته‌بندی دوباره باید بسته جدید بسازید.'
                : 'اطلاعات را پیش از ارسال فرمان بررسی کنید.';
    confirmRegion.append(node('p', warning));
    const ack = node('input');
    ack.type = 'checkbox';
    const label = node('label', 'اطلاعات و محدودیت این عملیات را بررسی کردم. ');
    label.prepend(ack);
    confirmRegion.append(label);
    const cancel = button('انصراف از تأیید', () => {
      confirmation = undefined;
      confirmRegion.hidden = true;
      trigger.focus();
    });
    const confirm = button(
      'تأیید نهایی ' + actionNames[command],
      async () => {
        if (!ack.checked) {
          notice('ابتدا تأیید بررسی اطلاعات را علامت بزنید.', true);
          ack.focus();
          return;
        }
        const active = confirmation,
          selectedCustomer = customer;
        if (!active || !selectedCustomer || deps.writeBlocked()) return;
        sending = true;
        cancel.disabled = true;
        update();
        try {
          const result = await deps.command(active.body, selectedCustomer.customerId);
          if (confirmation !== active || customer !== selectedCustomer || !deps.canUse()) return;
          confirmation = undefined;
          confirmRegion.hidden = true;
          notice(
            result === 'accepted'
              ? 'فرمان ثبت شد؛ بازخوانی وضعیت فعلی انجام می‌شود.'
              : result === 'uncertain'
                ? 'نتیجه نامشخص است. فقط از بازیابی همین فرمان استفاده کنید؛ فرمان بعدی خودکار اجرا نمی‌شود.'
                : 'فرمان رد شد؛ نتیجه ثبت‌شده را بررسی و وضعیت را بازخوانی کنید.',
            result !== 'accepted',
          );
          if (result === 'accepted') await refreshAfterCommand(active.body);
        } finally {
          sending = false;
          cancel.disabled = false;
          update();
        }
      },
      true,
    );
    confirmRegion.append(confirm, cancel);
    confirmRegion.hidden = false;
    confirm.focus();
  }
  async function refreshAfterCommand(body: string) {
    const parsed = JSON.parse(body) as {
      command: ShippingCommand;
      target: { id: string };
      payload: { orderId?: string };
    };
    selected.clear();
    if (parsed.payload.orderId) orderId = parsed.payload.orderId;
    if (orderId) await loadContext(false, true);
    await loadDocuments('package');
    await loadDocuments('shipment');
    await openDocument(
      packageCommands.has(parsed.command) ? 'package' : 'shipment',
      parsed.target.id,
      true,
    );
  }
  function clear() {
    resetReads();
    customer = undefined;
    orderId = undefined;
    context = undefined;
    confirmation = undefined;
    selected.clear();
    initialized = false;
    resumeRequired = false;
    root.setAttribute('aria-busy', 'false');
    root.replaceChildren();
    writeButtons.clear();
  }
  async function resumeReads() {
    const token = generation;
    await loadCustomers();
    if (token !== generation) throw new Cancelled();
    if (!customer) return;
    await loadOrders();
    if (token !== generation) throw new Cancelled();
    if (orderId) await loadContext();
    if (token !== generation) throw new Cancelled();
    await loadDocuments('package');
    if (token !== generation) throw new Cancelled();
    await loadDocuments('shipment');
  }
  return {
    show() {
      if (!deps.canUse()) return;
      const resume = initialized && resumeRequired;
      resumeRequired = false;
      if (!initialized) {
        initialize();
        void loadCustomers().catch((e) => {
          if (!(e instanceof Cancelled)) notice(deps.error(e), true);
        });
      } else if (resume && !confirmation && !sending) {
        void resumeReads().catch((e) => {
          if (!(e instanceof Cancelled) && deps.canUse()) notice(deps.error(e), true);
        });
      }
      root.hidden = false;
      update();
    },
    hide() {
      resetReads();
      resumeRequired = initialized;
      root.setAttribute('aria-busy', 'false');
    },
    clear,
    update,
    canLeave: () => !confirmation && !sending,
    getCustomer: () => customer?.customerId,
    refreshAfterCommand,
  };
}
