import { formatSalesKg } from './sales.js';

type ReservationState = 'REQUESTED' | 'ACTIVE' | 'CONSUMED';
interface Customer {
  customerId: string;
  displayName: string;
}
interface Reservation {
  reservationId: string;
  customerId?: string;
  orderId: string;
  itemId: string;
  unitId: string;
  kg: string;
  state: ReservationState;
  confirmedAt?: string;
  requestedAt: string;
  activatedAt?: string;
  consumedAt?: string;
  dispatchId?: string;
}
interface Item {
  itemId: string;
  type: string;
  description: string;
  demandedKg: string;
  allowPartialShipment: boolean;
  selectedUnitIds: string[];
  requestedTotalKg: string;
  remainingRequestKg: string;
}
interface Context {
  orderId: string;
  customerId: string;
  confirmedAssessmentId: string;
  confirmedAt: string;
  items: Item[];
}
export interface ReservationCandidate {
  unitId: string;
  internalCode: null;
  kind?: string;
  availability: 'AVAILABLE' | 'UNAVAILABLE';
  availableKg?: string;
}
interface Page<T> {
  items: T[];
  nextCursor?: string | null;
}
interface Observation {
  observedAt: string;
  respondedAt: string;
}
export interface ReservationDependencies {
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
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const states: Record<ReservationState, string> = {
  REQUESTED: 'درخواست‌شده؛ تخصیص نیافته',
  ACTIVE: 'فعال؛ تخصیص‌یافته',
  CONSUMED: 'مصرف‌شده در ارسال',
};
const kinds: Record<string, string> = {
  COIL: 'کلاف',
  SHEET: 'ورق',
  ANGLE: 'نبشی',
  BEAM: 'تیرآهن',
  OTHER: 'سایر',
};
const irreversible =
  'درخواست پس از ثبت قابل ویرایش، لغو، انتقال یا انقضا نیست. اگر فعال‌سازی رد شود، درخواست باقی می‌ماند و ظرفیت درخواست قلم را مصرف می‌کند.';
const partial =
  'رزرو بخشی از وزن، کل واحد را از رزرو دیگر خارج می‌کند؛ ارسال فعلی فقط برای کل واحد پشتیبانی می‌شود. امکان افزایش، تفکیک، آزادسازی یا تعمیر این درخواست در این محیط وجود ندارد.';

/** Exact lexical comparison only. Fractional kg never becomes a whole-Unit request. */
export function reservationWholeKg(
  candidate: ReservationCandidate,
  capacity: string,
): string | undefined {
  const amount = candidate.availableKg;
  if (
    candidate.availability !== 'AVAILABLE' ||
    typeof amount !== 'string' ||
    !/^[1-9][0-9]{0,19}$/u.test(amount) ||
    amount.endsWith('\n') ||
    !/^(?:0|[1-9][0-9]{0,19})$/u.test(capacity) ||
    capacity.endsWith('\n')
  )
    return undefined;
  return BigInt(amount) <= BigInt(capacity) ? amount : undefined;
}
export function reservationCommandBody(
  command: 'RequestReservation' | 'ActivateReservation',
  target: string,
  payload: Record<string, string>,
  key = crypto.randomUUID(),
): string {
  if (!['RequestReservation', 'ActivateReservation'].includes(command))
    throw new Error('Unknown reservation command');
  if (!uuid.test(target) || !uuid.test(key)) throw new Error('Invalid reservation identity');
  if (
    command === 'ActivateReservation'
      ? Object.keys(payload).length !== 0
      : Object.keys(payload).sort().join(',') !== 'itemId,kg,orderId,unitId' ||
        !['itemId', 'orderId', 'unitId'].every((name) => uuid.test(payload[name] ?? '')) ||
        !/^[1-9][0-9]{0,19}$/u.test(payload.kg ?? '') ||
        payload.kg!.endsWith('\n')
  )
    throw new Error('Invalid reservation material');
  const body = JSON.stringify({
    command,
    contract_version: 1,
    idempotency_key: key,
    target: { kind: 'reservation', id: target },
    payload,
    preconditions: {},
  });
  if (new TextEncoder().encode(body).length > 4096)
    throw new Error('Reservation body exceeds limit');
  return body;
}
function make<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function isolated(text: string) {
  const node = make('bdi', text);
  node.dir = 'ltr';
  node.className = 'exact sales-exact';
  return node;
}
function time(value: string) {
  const group = make('span');
  const stamp = make('time');
  stamp.dateTime = value;
  stamp.textContent = new Intl.DateTimeFormat('fa-IR', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(new Date(value));
  const exact = make('details');
  exact.append(make('summary', 'زمان دقیق UTC'), isolated(value));
  group.append(stamp, exact);
  return group;
}
class StaleReservation extends Error {}

/** Local read/review state only. The shell owns encrypted durable-command recovery. */
export function createReservation(deps: ReservationDependencies) {
  deps.root.classList.add('sales-workspace', 'reservation-workspace');
  let active = false,
    generation = 0,
    viewGeneration = 0,
    writing = false,
    dirty = false;
  let customer: Customer | undefined;
  let context: Context | undefined;
  let status: HTMLElement, body: HTMLElement;
  let cursor: string | undefined,
    customerCursor: string | undefined,
    orderCursor: string | undefined;
  let filterState = '',
    filterOrder = '';
  const previous: (string | undefined)[] = [];
  const controllers = new Set<AbortController>();
  const owns = (g: number) => active && generation === g && deps.canUse();
  function invalidate() {
    generation++;
    writing = false;
    for (const controller of controllers) controller.abort();
    controllers.clear();
  }
  function note(text: string, error = false) {
    if (!active || !status) return;
    status.textContent = text;
    status.setAttribute('role', error ? 'alert' : 'status');
    status.classList.toggle('sales-error', error);
  }
  function launch(work: () => void | Promise<void>) {
    const expected = generation;
    try {
      const promise = work();
      const after = generation;
      void Promise.resolve(promise).catch((error) => {
        if (!owns(after) || error instanceof StaleReservation) return;
        note(
          'دریافت کامل نشد یا داده در این محدوده در دسترس نیست. اطلاعات را تازه‌سازی کنید؛ ثبت نامطمئن را فقط با همان درخواست پیگیری کنید.',
          true,
        );
      });
    } catch (error) {
      if (owns(expected) && !(error instanceof StaleReservation))
        note('ورودی یا دسترسی را بازبینی کنید؛ ثبت تازه‌ای انجام نشد.', true);
    }
  }
  function button(label: string, work: () => void | Promise<void>, id?: string, write = false) {
    const control = make('button', label);
    control.type = 'button';
    if (id) control.id = id;
    const expected = viewGeneration;
    if (write) {
      control.dataset.reservationWrite = 'true';
      control.disabled = writing || deps.writeBlocked();
    }
    control.addEventListener('click', () => {
      if (active && viewGeneration === expected && deps.canUse() && !control.disabled) launch(work);
    });
    return control;
  }
  function frame(
    title: string,
    back?: () => void | Promise<void>,
    retry?: () => void | Promise<void>,
  ) {
    invalidate();
    viewGeneration++;
    const heading = make('h2', title);
    heading.id = 'reservation-title';
    heading.tabIndex = -1;
    const identity = make(
      'p',
      customer ? 'مشتری فعلی: ' + customer.displayName : 'ابتدا مشتری مجاز را انتخاب کنید.',
    );
    if (customer) identity.append(' · ', isolated(customer.customerId));
    const actions = make('div');
    actions.className = 'actions';
    if (back) actions.append(button('بازگشت', back, 'reservation-back'));
    if (retry) actions.append(button('تازه‌سازی', retry, 'reservation-refresh'));
    if (customer)
      actions.append(
        button(
          'تغییر مشتری',
          () => {
            if (canLeave()) {
              customerCursor = undefined;
              return customers();
            }
          },
          'reservation-change-customer',
        ),
      );
    status = make('p', 'در حال دریافت…');
    status.id = 'reservation-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    body = make('div');
    body.id = 'reservation-body';
    deps.root.replaceChildren(heading, identity, actions, status, body);
    heading.focus();
    return generation;
  }
  async function read<T>(
    path: string,
    input: object,
    g: number,
    selected = customer?.customerId,
  ): Promise<T> {
    const controller = new AbortController();
    controllers.add(controller);
    try {
      const result = await deps.api<T>(path, input, selected, controller.signal);
      if (!owns(g) || controller.signal.aborted) throw new StaleReservation();
      return result;
    } catch (error) {
      if (!owns(g) || controller.signal.aborted) throw new StaleReservation();
      throw error;
    } finally {
      controllers.delete(controller);
    }
  }
  function observation(reply: Observation, target = body) {
    const p = make('p', 'زمان مشاهده: ');
    p.className = 'reservation-observation';
    p.append(time(reply.observedAt));
    target.append(
      p,
      make('p', 'هر صفحه مشاهده مستقلی است؛ موجودی مشاهده‌شده تضمین رزرو یا اولویت نیست.'),
    );
  }
  function fields(rows: readonly [string, string, boolean?][]) {
    const list = make('dl');
    for (const [label, value, exact] of rows) {
      const dd = make('dd');
      if (exact) dd.append(isolated(value));
      else dd.textContent = value;
      list.append(make('dt', label), dd);
    }
    return list;
  }
  function table(labels: string[], caption: string, target = body) {
    const grid = make('table');
    grid.className = 'sales-table reservation-table';
    grid.setAttribute('role', 'table');
    grid.append(make('caption', caption));
    const head = make('thead'),
      row = make('tr');
    for (const label of labels) {
      const cell = make('th', label);
      cell.scope = 'col';
      row.append(cell);
    }
    head.append(row);
    grid.append(head);
    const rows = make('tbody');
    grid.append(rows);
    target.append(grid);
    return rows;
  }
  function cell(row: HTMLTableRowElement, label: string, value: string | Node, exact = false) {
    const td = make('td');
    td.dataset.label = label;
    if (typeof value === 'string') {
      if (exact) td.append(isolated(value));
      else td.textContent = value;
    } else td.append(value);
    row.append(td);
  }
  async function customers() {
    customer = undefined;
    context = undefined;
    deps.customerChanged(undefined);
    const g = frame('انتخاب مشتری برای رزرو', undefined, () => {
      customerCursor = undefined;
      return customers();
    });
    const reply = await read<{ data: Page<Customer> }>(
      '/sales/v1/customers/query',
      { limit: 25, ...(customerCursor ? { cursor: customerCursor } : {}) },
      g,
      undefined,
    );
    const list = make('ul');
    list.className = 'sales-customers';
    for (const item of reply.data.items) {
      const row = make('li');
      row.append(
        make('strong', item.displayName),
        isolated(item.customerId),
        button('انتخاب مشتری', () => {
          if (deps.customerChanged(item.customerId) === false) return;
          customer = { ...item };
          cursor = undefined;
          previous.length = 0;
          filterOrder = filterState = '';
          return reservations();
        }),
      );
      list.append(row);
    }
    body.append(list);
    if (reply.data.nextCursor)
      body.append(
        button(
          'صفحهٔ بعد مشتری‌ها',
          () => {
            customerCursor = reply.data.nextCursor ?? undefined;
            return customers();
          },
          'reservation-more-customers',
        ),
      );
    note(
      reply.data.items.length
        ? 'مشتری مجاز را صریحاً انتخاب کنید.'
        : 'مشتری مجاز و پیکربندی‌شده‌ای برای این حساب در دسترس نیست.',
    );
  }
  async function reservations() {
    if (!customer) return customers();
    context = undefined;
    dirty = false;
    const g = frame('رزروهای مشتری', undefined, () => {
      cursor = undefined;
      previous.length = 0;
      return reservations();
    });
    const form = make('form');
    form.noValidate = true;
    form.className = 'sales-filters';
    const orderLabel = make('label', 'شناسه سفارش (اختیاری)'),
      order = make('input');
    order.id = 'reservation-order-filter';
    order.value = filterOrder;
    order.dir = 'ltr';
    order.maxLength = 36;
    orderLabel.append(order);
    const stateLabel = make('label', 'وضعیت'),
      state = make('select');
    state.id = 'reservation-state-filter';
    for (const [value, label] of [['', 'همه وضعیت‌ها'], ...Object.entries(states)]) {
      const option = make('option', label);
      option.value = value ?? '';
      state.append(option);
    }
    state.value = filterState;
    stateLabel.append(state);
    const submit = make('button', 'جست‌وجو');
    submit.type = 'submit';
    const inlineError = make('p');
    inlineError.id = 'reservation-filter-error';
    inlineError.hidden = true;
    const summary = make('div');
    summary.id = 'reservation-filter-summary';
    summary.className = 'sales-error-summary';
    summary.tabIndex = -1;
    summary.hidden = true;
    summary.setAttribute('role', 'alert');
    orderLabel.append(inlineError);
    form.append(summary, orderLabel, stateLabel, submit);
    body.append(form);
    const results = make('div');
    body.append(results);
    for (const control of [order, state])
      control.addEventListener('input', () => {
        invalidate();
        results.replaceChildren();
        note('فیلتر تغییر کرد؛ جست‌وجو را بزنید.');
      });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (order.value && !uuid.test(order.value)) {
        const text = 'شناسه باید UUID معتبر با رقم لاتین و حروف کوچک باشد.';
        inlineError.textContent = text;
        inlineError.hidden = false;
        const link = make('a', text);
        link.href = '#' + order.id;
        summary.replaceChildren(make('h3', 'فیلتر را بازبینی کنید'), link);
        summary.hidden = false;
        order.setAttribute('aria-describedby', inlineError.id);
        order.setAttribute('aria-invalid', 'true');
        summary.focus();
        return;
      }
      summary.hidden = true;
      inlineError.hidden = true;
      inlineError.textContent = '';
      order.removeAttribute('aria-describedby');
      order.removeAttribute('aria-invalid');
      filterOrder = order.value;
      filterState = state.value;
      cursor = undefined;
      previous.length = 0;
      launch(reservations);
    });
    body.append(
      button(
        'انتخاب سفارش برای درخواست رزرو',
        () => {
          orderCursor = undefined;
          return orders();
        },
        'reservation-select-order',
      ),
    );
    const reply = await read<Page<Reservation> & Observation>(
      '/reservations/v1/query',
      {
        limit: 25,
        filters: {
          ...(filterOrder ? { orderId: filterOrder } : {}),
          ...(filterState ? { state: filterState } : {}),
        },
        ...(cursor ? { cursor } : {}),
      },
      g,
    );
    observation(reply, results);
    const rows = table(
      ['شناسه رزرو', 'سفارش و قلم', 'واحد موجودی', 'کیلوگرم', 'وضعیت', 'زمان ثبت چرخه', 'عملیات'],
      'رزروهای همین مشتری؛ ترتیب فنی شناسه، بدون رتبه اولویت',
      results,
    );
    for (const record of reply.items) {
      const row = make('tr');
      cell(row, 'شناسه رزرو', record.reservationId, true);
      const refs = make('span');
      refs.append(isolated(record.orderId), make('br'), isolated(record.itemId));
      cell(row, 'سفارش و قلم', refs);
      cell(row, 'واحد موجودی', record.unitId, true);
      cell(row, 'کیلوگرم', formatSalesKg(record.kg), true);
      cell(row, 'وضعیت', states[record.state]);
      cell(
        row,
        'زمان ثبت چرخه',
        time(record.consumedAt ?? record.activatedAt ?? record.requestedAt),
      );
      cell(
        row,
        'عملیات',
        button('مشاهده جزئیات', () => detail(record.reservationId)),
      );
      rows.append(row);
    }
    if (previous.length)
      results.append(
        button(
          'صفحهٔ قبل',
          () => {
            cursor = previous.pop();
            return reservations();
          },
          'reservation-previous',
        ),
      );
    if (reply.nextCursor)
      results.append(
        button(
          'صفحهٔ بعد',
          () => {
            if (previous.length >= 100) {
              note('برای ادامه، جست‌وجو را از صفحه نخست آغاز کنید.', true);
              return;
            }
            previous.push(cursor);
            cursor = reply.nextCursor ?? undefined;
            return reservations();
          },
          'reservation-next',
        ),
      );
    note(
      reply.items.length ? 'رزروهای این صفحه دریافت شد.' : 'رزروی در محدوده و فیلتر فعلی یافت نشد.',
    );
  }
  async function orders() {
    if (!customer) return customers();
    const g = frame('انتخاب سفارش تأییدشده', reservations, () => {
      orderCursor = undefined;
      return orders();
    });
    const reply = await read<{
      data: Page<{ orderId: string; customerName: string; state: string; itemCount: number }>;
    }>(
      '/sales/v1/orders/query',
      {
        filters: { state: 'CONFIRMED' },
        limit: 25,
        ...(orderCursor ? { cursor: orderCursor } : {}),
      },
      g,
    );
    body.append(
      make(
        'p',
        'تأیید سفارش به معنی رزرو موجودی نیست. تنها تقاضای STOCK با انتخاب اصلی موجودی قابل درخواست است؛ MAKE مجاز نیست.',
      ),
    );
    const list = make('ul');
    list.className = 'sales-customers';
    for (const record of reply.data.items) {
      const row = make('li');
      row.append(
        isolated(record.orderId),
        button('مشاهده تقاضا و ظرفیت درخواست', () => openContext(record.orderId)),
      );
      list.append(row);
    }
    body.append(list);
    if (reply.data.nextCursor)
      body.append(
        button(
          'صفحهٔ بعد سفارش‌ها',
          () => {
            orderCursor = reply.data.nextCursor ?? undefined;
            return orders();
          },
          'reservation-more-orders',
        ),
      );
    note(
      reply.data.items.length
        ? 'سفارش را انتخاب کنید؛ قابلیت STOCK از سرور بررسی می‌شود.'
        : 'سفارش تأییدشده‌ای در این صفحه یافت نشد.',
    );
  }
  async function openContext(orderId: string) {
    if (!customer) return customers();
    dirty = false;
    const g = frame('رزرو برای سفارش', orders, () => openContext(orderId));
    const reply = await read<{ data: Context } & Observation>(
      '/reservations/v1/order-context',
      { orderId },
      g,
    );
    context = reply.data;
    body.append(
      fields([
        ['شناسه سفارش', context.orderId, true],
        ['ارزیابی مبنای تأیید', context.confirmedAssessmentId, true],
      ]),
      make('p', 'تأیید سفارش به معنی رزرو موجودی نیست.'),
      make('p', irreversible),
    );
    observation(reply);
    for (const item of context.items) {
      const section = make('section');
      section.append(
        make('h3', item.description),
        fields([
          ['شناسه قلم', item.itemId, true],
          ['نوع', kinds[item.type] ?? item.type],
          ['تقاضا (کیلوگرم)', formatSalesKg(item.demandedKg), true],
          ['همه درخواست‌های ثبت‌شده (کیلوگرم)', formatSalesKg(item.requestedTotalKg), true],
          ['ظرفیت باقی‌مانده درخواست (کیلوگرم)', formatSalesKg(item.remainingRequestKg), true],
        ]),
        make('p', 'ظرفیت درخواست با تقاضای تحویل‌نشده یا موجودی قابل ارسال یکسان نیست.'),
      );
      const current = context;
      const action = button('انتخاب واحد موجودی', () => stock(current, item));
      action.disabled = item.remainingRequestKg === '0';
      section.append(action);
      body.append(section);
    }
    note('تقاضای STOCK تأییدشده و ظرفیت همه درخواست‌ها دریافت شد.');
  }
  async function stock(order: Context, item: Item) {
    if (!customer) return customers();
    dirty = false;
    const g = frame(
      'انتخاب واحد از موجودی اصلی سفارش',
      () => openContext(order.orderId),
      () => stock(order, item),
    );
    // Capacity is reobserved with stock so a stale context is never presented as current.
    const fresh = await read<{ data: Context } & Observation>(
      '/reservations/v1/order-context',
      { orderId: order.orderId },
      g,
    );
    const line = fresh.data.items.find((value) => value.itemId === item.itemId);
    if (!line) throw new Error('Unavailable line');
    context = fresh.data;
    const reply = await read<Page<ReservationCandidate> & Observation>(
      '/reservations/v1/stock/query',
      { orderId: order.orderId, itemId: item.itemId },
      g,
    );
    body.append(
      make('p', line.description),
      make(
        'p',
        'فقط یک واحد کامل با وزن صحیح و در حد ظرفیت درخواست قابل انتخاب است. وزن کسری، واحد بزرگ‌تر از ظرفیت یا موجودی ناموجود تبدیل یا تفکیک نمی‌شود.',
      ),
      make('p', irreversible),
    );
    observation(reply);
    const rows = table(
      ['واحد موجودی', 'وضعیت مشاهده', 'کیلوگرم مشاهده‌شده', 'انتخاب'],
      'فقط واحدهای انتخاب‌شده در ارزیابی مبنای تأیید',
    );
    let eligible = 0;
    for (const candidate of reply.items) {
      const row = make('tr');
      cell(row, 'واحد موجودی', candidate.unitId, true);
      cell(
        row,
        'وضعیت مشاهده',
        candidate.availability === 'AVAILABLE'
          ? 'موجودی مشاهده‌شده؛ بدون تضمین فعال‌سازی'
          : 'در دسترس نیست',
      );
      cell(
        row,
        'کیلوگرم مشاهده‌شده',
        candidate.availableKg === undefined
          ? 'در دسترس نیست'
          : formatSalesKg(candidate.availableKg),
        candidate.availableKg !== undefined,
      );
      const kg = reservationWholeKg(candidate, line.remainingRequestKg);
      if (kg) {
        eligible++;
        cell(
          row,
          'انتخاب',
          button('بازبینی درخواست', () =>
            requestReview(fresh.data, line, candidate, kg, reply.observedAt),
          ),
        );
      } else cell(row, 'انتخاب', 'واحد کامل واجد شرایط نیست؛ تغییری در سرور انجام نشده است.');
      rows.append(row);
    }
    note(
      eligible
        ? 'واحد کامل را برای بازبینی انتخاب کنید؛ انتخاب هنوز تخصیص نیست.'
        : 'واحد کامل واجد شرایطی در انتخاب اصلی و ظرفیت فعلی مشاهده نشد؛ این به معنی نبود موجودی در کل کارخانه نیست.',
    );
  }
  function requestReview(
    order: Context,
    item: Item,
    unit: ReservationCandidate,
    kg: string,
    observedAt: string,
  ) {
    frame('بازبینی درخواست غیرقابل‌ویرایش', () => stock(order, item));
    dirty = true;
    body.append(
      fields([
        ['سفارش', order.orderId, true],
        ['قلم', item.itemId, true],
        ['واحد موجودی', unit.unitId, true],
        ['تمام وزن واحد (کیلوگرم)', formatSalesKg(kg), true],
      ]),
      make('p', irreversible),
      make('p', 'درخواست، موجودی را تخصیص نمی‌دهد. فعال‌سازی مرحله‌ای جدا با تأیید مستقل است.'),
      make('p', 'مشاهده موجودی تضمین رزرو یا اولویت نیست.'),
      time(observedAt),
    );
    const intent = reservationCommandBody('RequestReservation', crypto.randomUUID(), {
      orderId: order.orderId,
      itemId: item.itemId,
      unitId: unit.unitId,
      kg,
    });
    informed(
      'پیامد درخواست غیرقابل‌ویرایش و احتمال باقی‌ماندن درخواست مسدود را می‌پذیرم.',
      () => send(intent),
      'reservation-confirm-request',
      'ثبت درخواست رزرو',
    );
    note('پیش از ثبت، شناسه‌ها، تمام وزن و پیامد دائمی درخواست را بررسی کنید.');
  }
  function informed(label: string, work: () => Promise<void>, id: string, submitLabel: string) {
    const group = make('fieldset');
    group.append(make('legend', 'تأیید آگاهانه همین اقدام'));
    const wrapper = make('label', label),
      check = make('input');
    check.type = 'checkbox';
    check.id = id + '-ack';
    wrapper.prepend(check);
    const submit = button(submitLabel, work, id, true);
    submit.disabled = true;
    submit.dataset.ack = check.id;
    check.addEventListener('change', () => {
      submit.disabled = !check.checked || writing || deps.writeBlocked();
    });
    group.append(wrapper, submit);
    body.append(group);
  }
  async function detail(reservationId: string) {
    if (!customer) return customers();
    dirty = false;
    const g = frame('جزئیات رزرو', reservations, () => detail(reservationId));
    const reply = await read<{ data: Reservation } & Observation>(
      '/reservations/v1/detail',
      { reservationId },
      g,
    );
    const record = reply.data;
    body.append(
      fields([
        ['شناسه رزرو', record.reservationId, true],
        ['سفارش', record.orderId, true],
        ['قلم', record.itemId, true],
        ['واحد موجودی', record.unitId, true],
        ['کیلوگرم درخواست', formatSalesKg(record.kg), true],
        ['وضعیت فعلی', states[record.state]],
      ]),
      make('p', partial),
    );
    observation(reply);
    for (const [label, value] of [
      ['درخواست‌شده در', record.requestedAt],
      ['فعال‌شده در', record.activatedAt],
      ['مصرف‌شده در', record.consumedAt],
    ] as const)
      if (value) {
        const p = make('p', label + ' ');
        p.append(time(value));
        body.append(p);
      }
    if (record.dispatchId)
      body.append(
        fields([['مرجع ارسال ثبت‌شده', record.dispatchId, true]]),
        make(
          'p',
          'این مرجع به معنی تحویل به مشتری یا بسته‌شدن سفارش نیست؛ عملیات ارسال در این محیط وجود ندارد.',
        ),
      );
    body.append(
      button(
        'مشاهده تقاضا و ظرفیت سفارش',
        () => openContext(record.orderId),
        'reservation-order-context',
      ),
    );
    if (record.state === 'REQUESTED') {
      body.append(
        make('p', irreversible),
        make(
          'p',
          'درخواست ذخیره‌شده باقی است؛ فعال‌سازی ممکن است به دلیل موجودی یا اولویت رد شود.',
        ),
      );
      body.append(
        button(
          'بازبینی فعال‌سازی',
          () => activationReview(record),
          'reservation-review-activate',
          true,
        ),
      );
    }
    note(
      record.state === 'REQUESTED'
        ? 'درخواست ذخیره شده است؛ هیچ موجودی تخصیص نیافته است.'
        : 'وضعیت فعلی از سرور دریافت شد؛ زمان‌های چرخه، فهرست کامل حسابرسی یا نام عامل نیستند.',
    );
    updateControls();
  }
  function activationReview(record: Reservation) {
    frame('بازبینی فعال‌سازی رزرو', () => detail(record.reservationId));
    dirty = true;
    body.append(
      fields([
        ['رزرو', record.reservationId, true],
        ['سفارش', record.orderId, true],
        ['قلم', record.itemId, true],
        ['واحد موجودی', record.unitId, true],
        ['کیلوگرم درخواست', formatSalesKg(record.kg), true],
      ]),
      make(
        'p',
        'فعال‌سازی پس از کنترل موجودی، دسترسی و اولویت در سرور، تخصیص ایجاد می‌کند. نتیجه ممکن است رد یا تا بازیابی نامعلوم باشد.',
      ),
      make('p', partial),
      make('p', irreversible),
    );
    const serialized = reservationCommandBody('ActivateReservation', record.reservationId, {});
    informed(
      'فعال‌سازی همین درخواست و محدودیت ارسال کل واحد را تأیید می‌کنم.',
      () => send(serialized),
      'reservation-confirm-activate',
      'فعال‌سازی رزرو',
    );
    note('این تأیید مستقل از ثبت درخواست است.');
  }
  async function send(serialized: string) {
    if (!customer || writing || deps.writeBlocked()) return;
    const g = generation;
    writing = true;
    dirty = false;
    updateControls();
    try {
      const result = await deps.command(serialized, customer.customerId);
      if (!owns(g)) return;
      if (result === 'accepted') await refreshAfterCommand(serialized);
      else if (result === 'rejected')
        note(
          (JSON.parse(serialized) as { command: string }).command === 'RequestReservation'
            ? 'ایجاد درخواست رد شد؛ درخواست تازه‌ای ایجاد نشد. ظرفیت قلم و موجودی را تازه‌سازی کنید و در صورت نیاز درخواست تازه‌ای را بازبینی کنید.'
            : 'فعال‌سازی رد شد؛ درخواست ذخیره‌شده باقی است و همچنان ظرفیت درخواست را مصرف می‌کند. وضعیت فعلی را تازه‌سازی کنید؛ برای ارزیابی مجدد فعال‌سازی، همان رزرو را با تأیید تازه انتخاب کنید.',
          true,
        );
      else
        note(
          'نتیجه عملیات هنوز قطعی نیست؛ ثبت تازه مسدود است. فقط پیگیری همان درخواست را ادامه دهید.',
          true,
        );
    } finally {
      if (owns(g)) {
        writing = false;
        updateControls();
      }
    }
  }
  async function refreshAfterCommand(serialized: string) {
    if (!active || !customer || !deps.canUse()) return;
    const input = JSON.parse(serialized) as { target: { id: string } };
    try {
      await detail(input.target.id);
    } catch (error) {
      if (error instanceof StaleReservation || !active || !deps.canUse()) return;
      note(
        'نتیجه ثبت شد؛ دریافت جزئیات ناموفق بود. فقط اطلاعات را تازه‌سازی کنید؛ ثبت را تکرار نکنید.',
        true,
      );
    }
  }
  function updateControls() {
    for (const control of deps.root.querySelectorAll<HTMLButtonElement>(
      '[data-reservation-write]',
    )) {
      const ack = control.dataset.ack;
      const checked =
        !ack || deps.root.querySelector<HTMLInputElement>('#' + ack)?.checked === true;
      control.disabled = writing || deps.writeBlocked() || !checked;
    }
  }
  function canLeave() {
    if (!dirty) return true;
    if (!window.confirm('بازبینی محلی هنوز ارسال نشده است. کنارگذاشتن بازبینی و ادامه؟'))
      return false;
    dirty = false;
    return true;
  }
  function clear() {
    invalidate();
    viewGeneration++;
    active = false;
    customer = undefined;
    context = undefined;
    dirty = false;
    cursor = customerCursor = orderCursor = undefined;
    previous.length = 0;
    filterOrder = filterState = '';
    deps.root.replaceChildren();
  }
  return {
    show() {
      active = true;
      launch(() => (customer ? reservations() : customers()));
    },
    showForOrder(selected: Customer, orderId: string) {
      active = true;
      customer = { ...selected };
      if (deps.customerChanged(customer.customerId) === false) {
        clear();
        return;
      }
      launch(() => openContext(orderId));
    },
    hide() {
      invalidate();
      viewGeneration++;
      active = false;
      deps.root.replaceChildren();
    },
    clear,
    canLeave,
    updateControls,
    refreshAfterCommand,
    getCustomer: () => customer?.customerId,
  };
}
