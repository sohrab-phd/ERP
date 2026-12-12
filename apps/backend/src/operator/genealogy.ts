import { formatInventoryKg } from './inventory.js';

export type TraceRole = 'ACT-WH' | 'ACT-SALES' | 'ACT-SEC';
export const traceKinds = {
  UNIT: 'واحد موجودی',
  LOT: 'لات ماده',
  RECEIPT: 'رسید اولیه',
  RECEIVING_UNIT: 'واحد دریافت‌شده در انبار',
  ORDER: 'دستور تولید',
  OPERATION: 'عملیات تولید',
  FACT: 'رویداد تولید',
  BATCH: 'بچ تولید',
  SALES_ORDER: 'سفارش فروش',
  PACKAGE: 'بسته',
  SHIPMENT: 'محموله ارسال',
} as const;
export type TraceKind = keyof typeof traceKinds;
export interface TraceScope {
  customerId: string;
  label?: string;
}
export interface TraceSeed {
  kind: TraceKind;
  id: string;
  label?: string;
  customerId?: string;
  direction?: 'forward' | 'backward';
}
interface Reference {
  kind: TraceKind;
  id: string;
}
interface Associations {
  factId?: string;
  operationId?: string;
  productionOrderId?: string;
  salesOrderId?: string;
  batchId?: string;
}
interface TraceEvent extends Associations {
  kind:
    | 'CONSUMPTION'
    | 'OUTPUT'
    | 'RESIDUAL'
    | 'SCRAP'
    | 'FINALIZED'
    | 'ENTRY'
    | 'REFERRAL'
    | 'DECLARATION';
  kg?: string;
  occurredAt?: string;
}
export interface TraceNode {
  key: string;
  kind: TraceKind | 'SCRAP';
  id: string;
  state?: string;
  materialKind?: string;
  lotId?: string;
  intake?: {
    internalCode: string;
    type: string;
    count?: string;
    measuredKg?: string;
    acceptedUnitWeightKg?: string;
    productCode?: string;
    originKind?: string;
  };
  dispatchedAt?: string;
  events: TraceEvent[];
  references?: Reference[];
}
export interface TraceEdge extends Associations {
  key: string;
  from: string;
  to: string;
  kind: 'ORIGIN' | 'OUTPUT' | 'RESIDUAL' | 'SCRAP' | 'PACKAGE_CONTENT' | 'DISPATCH';
  kg: string;
  kgMeaning:
    | 'RECEIPT_TOTAL'
    | 'ACCEPTED_UNIT_WEIGHT'
    | 'RESULT_TOTAL'
    | 'SCRAP_TOTAL'
    | 'PACKAGE_CONTENT'
    | 'DISPATCH_CONTENT';
}
export interface TraceResult {
  query: 'TraceForward' | 'TraceBackward';
  root: Reference;
  nodes: TraceNode[];
  edges: TraceEdge[];
}
interface Dependencies {
  root: HTMLElement;
  canUse(): boolean;
  scopes(): readonly TraceScope[];
  hasMoreScopes?(): boolean;
  loadMoreScopes?(afterId: string, signal: AbortSignal): Promise<{ customers: { customerId: string }[]; nextAfterId: string | null }>;
  api<T>(path: string, customerId: string, signal: AbortSignal): Promise<T>;
  onReturn?(): void;
}
type Direction = 'forward' | 'backward';
interface Selection extends TraceSeed {
  customerId: string;
  direction: Direction;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const edgeNames: Record<TraceEdge['kind'], string> = {
  ORIGIN: 'منشأ ماده',
  OUTPUT: 'خروجی تولید',
  RESIDUAL: 'باقیمانده قابل استفاده',
  SCRAP: 'ضایعات ثبت‌شده',
  PACKAGE_CONTENT: 'عضویت در بسته',
  DISPATCH: 'خروج واقعی در ارسال',
};
const eventNames: Record<TraceEvent['kind'], string> = {
  CONSUMPTION: 'مصرف ثبت‌شده',
  OUTPUT: 'خروجی تولید',
  RESIDUAL: 'باقیمانده قابل استفاده',
  SCRAP: 'ضایعات',
  FINALIZED: 'نهایی‌شدن همان واحد کار در جریان',
  ENTRY: 'ورود به ایستگاه',
  REFERRAL: 'ارجاع ایستگاه',
  DECLARATION: 'اعلام تکمیل ایستگاه',
};
const states: Readonly<Record<string, string>> = {
  AVAILABLE: 'آزاد',
  RESERVED: 'رزروشده',
  PACKED: 'بسته‌بندی‌شده',
  ASSIGNED_TO_SHIPMENT: 'اختصاص‌یافته به محموله',
  UNPACKED: 'بازشده از بسته',
  ISSUED_TO_PRODUCTION: 'تحویل تولید',
  PARTIALLY_CONSUMED: 'بخشی مصرف‌شده',
  CONSUMED: 'مصرف‌شده',
  SHIPPED: 'ارسال‌شده',
  DISPATCHED: 'خروج واقعی ثبت‌شده',
  DRAFT: 'پیش‌نویس',
  READY: 'آماده',
  LOADING: 'در حال بارگیری',
};
const materials: Readonly<Record<string, string>> = {
  COIL: 'کلاف',
  SHEET: 'ورق',
  WIP: 'کار در جریان',
  RESIDUAL: 'باقیمانده قابل استفاده',
  SCRAP: 'ضایعات',
  BEAM: 'تیرآهن',
};
const quantityMeanings: Record<TraceEdge['kgMeaning'], string> = {
  RECEIPT_TOTAL: 'وزن اولیه کل رسید؛ موجودی جاری نیست',
  ACCEPTED_UNIT_WEIGHT: 'وزن ثبت‌شده واحد هنگام پذیرش انبار',
  RESULT_TOTAL: 'وزن کامل نتیجه؛ سهم اندازه‌گیری‌شده هر منبع نیست',
  SCRAP_TOTAL: 'وزن ضایعات ثبت‌شده از این منبع',
  PACKAGE_CONTENT: 'وزن ثبت‌شده در محتویات بسته؛ خروج از انبار نیست',
  DISPATCH_CONTENT: 'وزن خروج واقعی ثبت‌شده؛ تحویل به مشتری را اثبات نمی‌کند',
};

export function validTraceReference(value: { kind: string; id: string }): value is Reference {
  return Object.hasOwn(traceKinds, value.kind) && uuid.test(value.id);
}
export function traceQuantity(edge: Pick<TraceEdge, 'kg' | 'kgMeaning'>): string {
  if (!Object.hasOwn(quantityMeanings, edge.kgMeaning))
    throw new Error('Invalid trace quantity basis');
  return `${formatInventoryKg(edge.kg)} کیلوگرم — ${quantityMeanings[edge.kgMeaning]}`;
}
export function traceNodeLabel(node: Pick<TraceNode, 'kind' | 'intake' | 'materialKind'>): string {
  const kind = node.kind === 'SCRAP' ? 'ضایعات ثبت‌شده' : traceKinds[node.kind];
  return [
    kind,
    node.intake?.internalCode,
    node.materialKind ? (materials[node.materialKind] ?? node.materialKind) : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
}
function associations(value: Associations): Reference[] {
  const pairs: [TraceKind, string | undefined][] = [
    ['ORDER', value.productionOrderId],
    ['OPERATION', value.operationId],
    ['SALES_ORDER', value.salesOrderId],
    ['BATCH', value.batchId],
    ['FACT', value.factId],
  ];
  return pairs.flatMap(([kind, id]) =>
    id && validTraceReference({ kind, id }) ? [{ kind, id }] : [],
  );
}
export function traceReferences(data: TraceResult): Reference[] {
  const all = [
    ...data.nodes.flatMap((node) => node.references ?? []),
    ...data.nodes.flatMap((node) => (node.lotId ? [{ kind: 'LOT' as const, id: node.lotId }] : [])),
    ...data.edges.flatMap(associations),
    ...data.nodes.flatMap((node) => node.events.flatMap(associations)),
  ];
  return [
    ...new Map(
      all.filter(validTraceReference).map((ref) => [`${ref.kind}:${ref.id}`, ref]),
    ).values(),
  ];
}
export function traceEvents(data: TraceResult): TraceEvent[] {
  return [
    ...new Map(
      data.nodes.flatMap((node) =>
        node.events.map(
          (event) =>
            [event.factId ?? `${node.key}:${event.kind}:${event.occurredAt ?? ''}`, event] as const,
        ),
      ),
    ).values(),
  ];
}
export function traceEventNodes(data: TraceResult, event: TraceEvent): TraceNode[] {
  return data.nodes.filter(
    (node) =>
      node.kind === 'UNIT' &&
      node.events.some((candidate) =>
        event.factId !== undefined ? candidate.factId === event.factId : candidate === event,
      ),
  );
}
function validated(data: TraceResult, selected: Selection): TraceResult {
  if (
    !data ||
    data.root?.kind !== selected.kind ||
    data.root.id !== selected.id ||
    data.query !== (selected.direction === 'forward' ? 'TraceForward' : 'TraceBackward') ||
    !Array.isArray(data.nodes) ||
    !Array.isArray(data.edges) ||
    data.nodes.length > 256 ||
    data.edges.length > 1024
  )
    throw new Error('Invalid trace result');
  const keys = new Set<string>();
  for (const node of data.nodes) {
    if (
      (!validTraceReference(node) && !(node.kind === 'SCRAP' && uuid.test(node.id))) ||
      node.key !== `${node.kind}:${node.id}` ||
      keys.has(node.key) ||
      !Array.isArray(node.events)
    )
      throw new Error('Invalid trace node');
    keys.add(node.key);
    for (const event of node.events) {
      if (!Object.hasOwn(eventNames, event.kind)) throw new Error('Invalid trace event');
      if (event.kg !== undefined) formatInventoryKg(event.kg);
    }
    if (node.references?.some((ref) => !validTraceReference(ref)))
      throw new Error('Invalid trace reference');
  }
  for (const edge of data.edges) {
    if (!keys.has(edge.from) || !keys.has(edge.to) || !Object.hasOwn(edgeNames, edge.kind))
      throw new Error('Invalid trace edge');
    traceQuantity(edge);
  }
  return data;
}
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};
function isolated(value: string) {
  const node = make('bdi', value);
  node.dir = 'auto';
  return node;
}
function button(text: string, work: () => void, id?: string) {
  const node = make('button', text);
  node.type = 'button';
  if (id) node.id = id;
  node.addEventListener('click', work);
  return node;
}
function time(value: string) {
  const node = make('time');
  node.dateTime = value;
  const date = new Date(value);
  node.textContent = Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Tehran',
      }).format(date)
    : 'زمان معتبر ثبت نشده';
  return node;
}

/** Read-only navigation. Private data is discarded on scope changes, failure and departure. */
export function createGenealogy(deps: Dependencies) {
  let active = false;
  let generation = 0;
  let controller: AbortController | undefined;
  let selection: Selection | undefined;
  let history: Selection[] = [];
  let customer: HTMLSelectElement;
  let kind: HTMLSelectElement;
  let id: HTMLInputElement;
  let status: HTMLElement;
  let results: HTMLElement;
  let validation: HTMLElement;
  let back: HTMLButtonElement;
  let refresh: HTMLButtonElement;
  let retry: HTMLButtonElement;
  let extraScopes: TraceScope[] = [];
  let nextScope: string | null | undefined;
  const scopeList = () =>
    deps.canUse() ? [...deps.scopes(), ...extraScopes].filter((scope) => uuid.test(scope.customerId)) : [];
  const allowed = (customerId: string) =>
    deps.canUse() && scopeList().some((scope) => scope.customerId === customerId);
  function invalidate() {
    generation++;
    controller?.abort();
    controller = undefined;
    results?.replaceChildren();
    results?.setAttribute('aria-busy', 'false');
    if (retry) retry.hidden = true;
  }
  function sync() {
    back.disabled = history.length === 0;
    refresh.disabled = !selection;
  }
  function lostAccess() {
    invalidate();
    selection = undefined;
    history = [];
    customer.value = '';
    id.value = '';
    status.textContent =
      'دسترسی ردیابی تغییر کرده است. اطلاعات پنهان شد؛ با ورود مجدد دسترسی خود را بررسی کنید.';
    sync();
  }
  function problem(message: string, control?: HTMLElement) {
    validation.textContent = message;
    validation.hidden = false;
    if (control) {
      control.setAttribute('aria-invalid', 'true');
      control.focus();
    } else validation.focus();
  }
  function formSelection(direction: Direction): Selection | undefined {
    validation.hidden = true;
    customer.removeAttribute('aria-invalid');
    id.removeAttribute('aria-invalid');
    if (!allowed(customer.value)) {
      problem('یک محدوده مشتری از دسترسی‌های فعلی خود انتخاب کنید.', customer);
      return;
    }
    const ref = { kind: kind.value, id: id.value };
    if (!validTraceReference(ref)) {
      problem(
        'شناسه ثبت‌شده را با رقم لاتین و حروف کوچک وارد کنید؛ کد داخلی را به جای شناسه وارد نکنید.',
        id,
      );
      return;
    }
    return { ...ref, direction, customerId: customer.value };
  }
  function follow(ref: Reference, direction: Direction, label?: string) {
    if (!selection || !allowed(selection.customerId)) return;
    void load(
      { ...ref, customerId: selection.customerId, direction, ...(label ? { label } : {}) },
      true,
    );
  }
  function referenceLinks(ref: Reference, label: string) {
    const controls = make('div');
    controls.className = 'genealogy-reference-actions';
    for (const direction of ['forward', 'backward'] as const) {
      const control = button(
        direction === 'forward' ? 'ردیابی رو به جلو' : 'ردیابی رو به عقب',
        () => follow(ref, direction, label),
      );
      control.className = 'genealogy-reference-' + direction;
      control.dataset.referenceKind = ref.kind;
      control.dataset.referenceId = ref.id;
      control.setAttribute('aria-label', `${control.textContent}؛ ${label}؛ ${ref.id}`);
      controls.append(control);
    }
    return controls;
  }
  function nodeSummary(node: TraceNode) {
    const summary = make('div');
    summary.append(
      make('strong', node.kind === 'SCRAP' ? 'ضایعات ثبت‌شده' : traceKinds[node.kind]),
    );
    if (node.intake?.internalCode) summary.append(make('br'), isolated(node.intake.internalCode));
    if (node.materialKind)
      summary.append(make('p', materials[node.materialKind] ?? node.materialKind));
    summary.append(make('br'), isolated(node.id));
    return summary;
  }
  function render(data: TraceResult) {
    const map = new Map(data.nodes.map((node) => [node.key, node]));
    const material = make('section');
    material.className = 'genealogy-material';
    material.append(make('h3', 'روابط واقعی ماده و ارسال'));
    material.append(
      make(
        'p',
        'هر ردیف یک رابطه ثبت‌شده است. وزن کامل خروجی در رابطه‌های چند منبع تکرار می‌شود؛ ردیف‌ها را با هم جمع نکنید. عضویت در بسته با خروج واقعی محموله متفاوت است.',
      ),
    );
    if (!data.edges.length)
      material.append(
        make(
          'p',
          'برای این نقطه، رابطه مادی یا ارسال ثبت‌شده قابل نمایش نیست. ارتباط‌های سند و رویدادها را در بخش‌های بعد بررسی کنید.',
        ),
      );
    else {
      const table = make('table');
      table.className = 'genealogy-edges';
      table.append(
        make(
          'caption',
          'مسیر از منبع ثبت‌شده به نتیجه؛ جهت جست‌وجو، جهت واقعی رابطه را تغییر نمی‌دهد',
        ),
      );
      const head = make('thead');
      const row = make('tr');
      for (const title of ['منبع', 'رابطه', 'نتیجه', 'وزن و مبنای آن']) {
        const cell = make('th', title);
        cell.scope = 'col';
        row.append(cell);
      }
      head.append(row);
      const body = make('tbody');
      for (const edge of data.edges) {
        const row = make('tr');
        row.dataset.edgeKind = edge.kind;
        const from = make('td'),
          relation = make('td', edgeNames[edge.kind]),
          to = make('td'),
          quantity = make('td', traceQuantity(edge));
        from.append(nodeSummary(map.get(edge.from)!));
        to.append(nodeSummary(map.get(edge.to)!));
        from.dataset.label = 'منبع';
        relation.dataset.label = 'رابطه';
        to.dataset.label = 'نتیجه';
        quantity.dataset.label = 'وزن و مبنا';
        row.append(from, relation, to, quantity);
        body.append(row);
      }
      table.append(head, body);
      material.append(table);
    }
    const nodes = make('section');
    nodes.className = 'genealogy-nodes';
    nodes.append(make('h3', 'نقاط این مسیر'));
    for (const node of data.nodes) {
      const card = make('article');
      card.className = 'genealogy-node';
      card.dataset.nodeId = node.id;
      card.dataset.nodeKind = node.kind;
      card.append(nodeSummary(node));
      if (node.state)
        card.append(make('p', 'وضعیت ثبت‌شده: ' + (states[node.state] ?? node.state)));
      if (node.intake) {
        const intake = node.intake;
        if (intake.type)
          card.append(make('p', 'نوع ماده: ' + (materials[intake.type] ?? intake.type)));
        if (intake.productCode) card.append(make('p', 'کد محصول: '), isolated(intake.productCode));
        if (intake.count) card.append(make('p', 'تعداد توصیفی در مبدأ: '), isolated(intake.count));
        if (intake.measuredKg)
          card.append(
            make(
              'p',
              `وزن اولیه رسید: ${formatInventoryKg(intake.measuredKg)} کیلوگرم؛ موجودی جاری نیست.`,
            ),
          );
        if (intake.acceptedUnitWeightKg)
          card.append(
            make(
              'p',
              `وزن واحد هنگام پذیرش انبار: ${formatInventoryKg(intake.acceptedUnitWeightKg)} کیلوگرم؛ وزن اعلام‌شده پذیرفته‌شده، نه وزن‌کشی هر واحد.`,
            ),
          );
      }
      if (node.dispatchedAt) {
        const stamp = make('p', 'زمان خروج واقعی: ');
        stamp.append(time(node.dispatchedAt));
        card.append(stamp);
      }
      if (node.kind === 'PACKAGE')
        card.append(
          make('p', 'این نقطه سابقه محتویات بسته است؛ بسته‌بندی به تنهایی خروج از انبار نیست.'),
        );
      if (node.kind === 'SHIPMENT')
        card.append(
          make(
            'p',
            'فقط روابط خروج واقعی، سند ارسال‌اند؛ این نما تحویل به مشتری را اعلام نمی‌کند.',
          ),
        );
      if (node.kind === 'SCRAP')
        card.append(
          make(
            'p',
            'ضایعات، نتیجه ثبت‌شده این مسیر است؛ ردیابی مستقل موجودی برای آن ایجاد نمی‌شود.',
          ),
        );
      else {
        const controls = referenceLinks({ kind: node.kind, id: node.id }, traceNodeLabel(node));
        for (const [index, control] of [...controls.children].entries())
          control.className = 'genealogy-node-' + (index === 0 ? 'forward' : 'backward');
        card.append(controls);
      }
      nodes.append(card);
    }
    const context = make('section');
    context.className = 'genealogy-context';
    context.append(make('h3', 'ارتباط با اسناد و عملیات؛ جدا از تبار ماده'));
    context.append(
      make(
        'p',
        'اشتراک سفارش، عملیات یا بچ به معنی رابطه والد و فرزند میان تمام مواد آن نیست. انتخاب این موارد، ارتباط‌های ثبت‌شده همان سند را باز می‌کند.',
      ),
    );
    const refs = traceReferences(data);
    if (!refs.length) context.append(make('p', 'ارتباط سند دیگری در نتیجه فعلی ثبت نشده است.'));
    const list = make('ul');
    for (const ref of refs) {
      const item = make('li');
      item.className = 'genealogy-reference';
      item.append(
        make('strong', traceKinds[ref.kind]),
        make('br'),
        isolated(ref.id),
        referenceLinks(ref, traceKinds[ref.kind]),
      );
      list.append(item);
    }
    context.append(list);
    const events = make('section');
    events.className = 'genealogy-events';
    events.append(make('h3', 'مصرف و رویدادهای ثبت‌شده'));
    events.append(
      make(
        'p',
        'مصرف، مقدار واقعی مصرف‌شده را نشان می‌دهد. ورود، ارجاع و اعلام تکمیل ایستگاه فقط زمینه عملیاتی‌اند و جابه‌جایی ماده محسوب نمی‌شوند.',
      ),
    );
    const records = traceEvents(data);
    if (!records.length)
      events.append(make('p', 'رویداد قابل نمایش دیگری در نتیجه فعلی وجود ندارد.'));
    const eventList = make('ul');
    for (const event of records) {
      const item = make('li');
      item.dataset.eventKind = event.kind;
      item.append(make('strong', eventNames[event.kind]));
      if (event.kg !== undefined)
        item.append(
          make(
            'p',
            `${formatInventoryKg(event.kg)} کیلوگرم؛ مقدار همان رویداد، بدون جمع با روابط ماده`,
          ),
        );
      if (event.occurredAt) item.append(time(event.occurredAt));
      if (event.factId) item.append(make('br'), isolated(event.factId));
      const related = traceEventNodes(data, event);
      if (related.length) {
        item.append(
          make(
            'p',
            event.kind === 'CONSUMPTION'
              ? 'واحدهای ثبت‌شده برای این مصرف:'
              : 'واحدهای دارای همین رویداد:',
          ),
        );
        for (const node of related) item.append(nodeSummary(node));
      }
      const refs = associations(event);
      if (refs.length) {
        const links = make('ul');
        for (const ref of refs) {
          const entry = make('li');
          entry.append(
            make('strong', traceKinds[ref.kind]),
            make('br'),
            isolated(ref.id),
            referenceLinks(ref, traceKinds[ref.kind]),
          );
          links.append(entry);
        }
        item.append(links);
      }
      eventList.append(item);
    }
    events.append(eventList);
    results.replaceChildren(material, nodes, context, events);
  }
  async function load(next: Selection, remember = false) {
    if (!active) return;
    if (!allowed(next.customerId)) {
      lostAccess();
      return;
    }
    if (!validTraceReference(next)) return;
    if (
      remember &&
      selection &&
      (selection.id !== next.id ||
        selection.kind !== next.kind ||
        selection.direction !== next.direction)
    )
      history = [...history, { ...selection }].slice(-32);
    invalidate();
    selection = next;
    customer.value = next.customerId;
    kind.value = next.kind;
    id.value = next.id;
    validation.hidden = true;
    sync();
    const ownGeneration = generation;
    const ownController = new AbortController();
    controller = ownController;
    results.setAttribute('aria-busy', 'true');
    status.textContent = 'در حال دریافت ردیابی ثبت‌شده…';
    const current = () => {
      if (!active || generation !== ownGeneration || ownController.signal.aborted) return false;
      if (!allowed(next.customerId)) {
        lostAccess();
        return false;
      }
      return true;
    };
    try {
      const response = await deps.api<{ data: TraceResult }>(
        `/genealogy/${next.direction}/${next.kind.toLowerCase()}/${next.id}`,
        next.customerId,
        ownController.signal,
      );
      if (!current()) return;
      const data = validated(response.data, next);
      render(data);
      status.replaceChildren(
        make('span', `${next.direction === 'forward' ? 'ردیابی رو به جلو' : 'ردیابی رو به عقب'}؛ `),
        isolated(next.label ?? traceKinds[next.kind]),
        make('span', ' — فقط اطلاعات ثبت‌شده و مجاز نمایش داده شد.'),
      );
      results.focus();
    } catch (error) {
      if (!current()) return;
      results.replaceChildren();
      const code =
        error && typeof error === 'object' && 'status' in error ? error.status : undefined;
      if (code === 401 || code === 403) lostAccess();
      status.textContent =
        code === 404
          ? 'سابقه ردیابی قابل مشاهده‌ای برای این مورد وجود ندارد. شناسه و محدوده مشتری را بررسی کنید.'
          : code === 422
            ? 'اندازه این مسیر از حد قابل نمایش بیشتر است. یک واحد، عملیات یا بسته مشخص‌تر را انتخاب کنید؛ نتیجه ناقص نمایش داده نشد.'
            : code === 401 || code === 403
              ? 'نشست یا دسترسی ردیابی معتبر نیست. اطلاعات پنهان شد؛ دسترسی خود را با ورود مجدد بررسی کنید.'
              : 'دریافت ردیابی کامل نشد. ارتباط را بررسی کنید و دریافت را دوباره انجام دهید؛ هیچ عملیات ثبتی ارسال نشده است.';
      retry.hidden = code === 401 || code === 403;
      status.focus();
    } finally {
      if (current()) results.setAttribute('aria-busy', 'false');
    }
  }
  function frame() {
    const heading = make('h2', 'ردیابی ماده و تولید');
    heading.id = 'genealogy-title';
    heading.tabIndex = -1;
    const introduction = make(
      'p',
      'مبدأ ماده یا اثر مصرف و تولید آن را در محدوده مشتری مجاز دنبال کنید. این نما فقط خواندنی است و موجودی یا وضعیت سفارش را تغییر نمی‌دهد.',
    );
    const form = make('form');
    form.id = 'genealogy-form';
    form.noValidate = true;
    form.className = 'genealogy-form';
    customer = make('select');
    customer.id = 'genealogy-customer';
    customer.required = true;
    const placeholder = make('option', 'انتخاب محدوده مشتری');
    placeholder.value = '';
    customer.append(placeholder);
    const scopes = scopeList();
    for (const scope of scopes) {
      const option = make(
        'option',
        scope.label ?? 'مشتری با شناسه \u2066' + scope.customerId + '\u2069',
      );
      option.value = scope.customerId;
      customer.append(option);
    }
    kind = make('select');
    kind.id = 'genealogy-kind';
    for (const [key, title] of Object.entries(traceKinds)) {
      const option = make('option', title);
      option.value = key;
      kind.append(option);
    }
    kind.value = 'UNIT';
    id = make('input');
    id.id = 'genealogy-id';
    id.type = 'text';
    id.dir = 'ltr';
    id.required = true;
    id.maxLength = 36;
    id.autocomplete = 'off';
    id.spellcheck = false;
    for (const [control, title] of [
      [customer, 'محدوده مشتری مجاز'],
      [kind, 'نوع نقطه شروع'],
      [id, 'شناسه ثبت‌شده نقطه شروع'],
    ] as const) {
      const label = make('label', title);
      label.htmlFor = control.id;
      label.append(control);
      form.append(label);
      control.setAttribute('aria-describedby', 'genealogy-validation');
      const changed = () => {
        invalidate();
        selection = undefined;
        history = [];
        sync();
        status.textContent = 'نقطه شروع تغییر کرده است؛ جهت ردیابی را انتخاب کنید.';
        validation.hidden = true;
        control.removeAttribute('aria-invalid');
      };
      control.addEventListener('change', changed);
      if (control === id) control.addEventListener('input', changed);
    }
    if (deps.hasMoreScopes?.() && deps.loadMoreScopes) {
      if (nextScope === undefined) nextScope = scopes.at(-1)?.customerId ?? null;
      const more = button('نمایش مشتریان بیشتر', () => {
        if (!nextScope || !deps.loadMoreScopes) return;
        const current = generation;
        const request = new AbortController();
        more.disabled = true;
        void deps.loadMoreScopes(nextScope, request.signal).then((page) => {
          if (!active || current !== generation || !deps.canUse()) return;
          for (const entry of page.customers) {
            if (!uuid.test(entry.customerId) || scopeList().some((scope) => scope.customerId === entry.customerId)) continue;
            extraScopes.push({ customerId: entry.customerId });
            const option = make('option', 'مشتری با شناسه \u2066' + entry.customerId + '\u2069');
            option.value = entry.customerId;
            customer.append(option);
          }
          nextScope = page.nextAfterId;
          more.hidden = !nextScope;
          status.textContent = 'مشتریان بیشتر دریافت شدند.';
        }).catch(() => {
          if (active && current === generation) status.textContent = 'دریافت مشتریان بیشتر ممکن نشد؛ دوباره تلاش کنید.';
        }).finally(() => { more.disabled = false; });
      }, 'genealogy-more-customers');
      more.hidden = !nextScope;
      form.append(more);
    }
    const helper = make(
      'p',
      'از دکمه ردیابی در جزئیات موجودی یا سفارش نیز می‌توانید شروع کنید. شناسه فنی ثبت‌شده با کد داخلی یا شماره سفارش متفاوت است.',
    );
    helper.className = 'hint';
    validation = make('p');
    validation.id = 'genealogy-validation';
    validation.hidden = true;
    validation.tabIndex = -1;
    validation.setAttribute('role', 'alert');
    const actions = make('div');
    actions.className = 'genealogy-actions';
    for (const direction of ['forward', 'backward'] as const)
      actions.append(
        button(
          direction === 'forward' ? 'ردیابی رو به جلو' : 'ردیابی رو به عقب',
          () => {
            const next = formSelection(direction);
            if (next) void load(next, true);
          },
          'genealogy-' + direction,
        ),
      );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const next = formSelection('forward');
      if (next) void load(next, true);
    });
    form.append(helper, validation, actions);
    const navigation = make('div');
    navigation.className = 'genealogy-actions';
    back = button(
      'بازگشت به نقطه قبلی',
      () => {
        const previous = history.pop();
        if (previous) void load(previous);
      },
      'genealogy-back',
    );
    refresh = button(
      'تازه‌سازی همین ردیابی',
      () => {
        if (selection) void load({ ...selection });
      },
      'genealogy-refresh',
    );
    navigation.append(back, refresh);
    if (deps.onReturn)
      navigation.append(button('بازگشت به کار قبلی', () => deps.onReturn?.(), 'genealogy-return'));
    status = make(
      'p',
      scopes.length
        ? 'نقطه شروع و جهت ردیابی را انتخاب کنید.'
        : 'برای نقش فعلی، دسترسی ردیابی به هیچ مشتری ثبت نشده است. از مسئول دسترسی پیگیری کنید.',
    );
    status.id = 'genealogy-status';
    status.tabIndex = -1;
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    retry = button(
      'دریافت دوباره',
      () => {
        if (selection) void load({ ...selection });
      },
      'genealogy-retry',
    );
    retry.hidden = true;
    results = make('div');
    results.id = 'genealogy-results';
    results.tabIndex = -1;
    results.setAttribute('aria-label', 'نتیجه ردیابی');
    results.setAttribute('aria-busy', 'false');
    deps.root.replaceChildren(heading, introduction, form, navigation, status, retry, results);
    deps.root.classList.add('genealogy-panel');
    if (selection && allowed(selection.customerId)) {
      customer.value = selection.customerId;
      kind.value = selection.kind;
      id.value = selection.id;
    } else if (scopes.length === 1) customer.value = scopes[0]!.customerId;
    sync();
    return heading;
  }
  return {
    show(seed?: TraceSeed) {
      invalidate();
      active = true;
      if (seed) {
        history = [];
        const scopes = scopeList();
        const customerId =
          seed.customerId ?? (scopes.length === 1 ? scopes[0]!.customerId : undefined);
        selection =
          customerId && allowed(customerId) && validTraceReference(seed)
            ? { ...seed, customerId, direction: seed.direction ?? 'forward' }
            : undefined;
      }
      const heading = frame();
      if (!deps.canUse()) {
        status.textContent = 'دسترسی ردیابی معتبر نیست.';
        return;
      }
      if (seed && !selection) {
        kind.value = seed.kind;
        id.value = seed.id;
        if (seed.customerId) customer.value = '';
        status.textContent =
          'محدوده مشتری این نقطه در دسترسی ردیابی فعلی نیست؛ یک محدوده مجاز را آگاهانه انتخاب کنید.';
      }
      if (selection) void load({ ...selection });
      else heading.focus();
    },
    hide() {
      active = false;
      invalidate();
      deps.root.replaceChildren();
    },
    clear() {
      active = false;
      extraScopes = [];
      nextScope = undefined;
      invalidate();
      selection = undefined;
      history = [];
      deps.root.replaceChildren();
    },
  };
}
