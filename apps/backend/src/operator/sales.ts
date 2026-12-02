import { workflowStage } from './workflow-progress.js';

export const salesTypes = ['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'] as const;
type SalesType = (typeof salesTypes)[number];
type State = 'DRAFT' | 'SUBMITTED' | 'CONFIRMED' | 'IN_PRODUCTION' | 'DECLINED';
type Command =
  | 'ApproveMakeDemand'
  | 'CreateSalesCustomer'
  | 'DraftSalesOrder'
  | 'SubmitSalesOrder'
  | 'DraftFulfillmentAssessment'
  | 'RecordFulfillmentStock'
  | 'RecordFulfillmentMake'
  | 'DeclineSalesOrder'
  | 'ReferSalesOrder'
  | 'ConfirmSalesOrder';
export const salesReviewCategories = {
  TECHNICAL: 'امکان‌سنجی فنی',
  MATERIAL: 'سازگاری مواد',
  CAPACITY: 'ظرفیت تولید',
} as const;
export const salesReviewDecisions = {
  FEASIBLE: 'قابل انجام',
  NOT_FEASIBLE: 'غیرقابل انجام',
} as const;
export interface SalesReview {
  reviewId: string;
  category: keyof typeof salesReviewCategories;
  reason: string;
  referredAt: string;
  resolution?: { decision: keyof typeof salesReviewDecisions; reason: string; decidedAt: string };
}
export function validSalesReviewReason(value: string) {
  return (
    value === value.trim() &&
    value.length > 0 &&
    [...value].length <= 240 &&
    !/[\p{Cc}\p{Cs}]/u.test(value)
  );
}
interface Customer {
  customerId: string;
  displayName: string;
  customerCode?: string;
}
interface Item {
  id: string;
  type: SalesType;
  description: string;
  demandedKg?: string;
  requestedPieces?: string;
  dimensionsMm?: Partial<Record<Dimension, string>>;
  grade?: string;
  deliveryInstructions?: string;
  allowPartialShipment: boolean;
}
interface Order {
  id: string;
  orderNumber?: string;
  planningRejection?: { reason: string; rejectedAt: string };
  customerId: string;
  customerName: string;
  state: State;
  items: Item[];
  commercialTerms: 'NOT_SUPPLIED';
  confirmedAt?: string;
  confirmedAssessmentId?: string;
  decline?: { reason: string; decidedAt: string };
  review?: SalesReview;
}
interface OrderSummary {
  orderId: string;
  orderNumber?: string;
  planningRejection?: { reason: string; rejectedAt: string };
  customerId: string;
  customerName: string;
  state: State;
  itemCount: number;
  confirmedAt?: string;
}
interface AssessmentSummary {
  assessmentId: string;
  orderId: string;
  state: 'DRAFT' | 'RECORDED';
  mode?: 'STOCK' | 'MAKE';
  observedAt?: string;
}
interface Candidate {
  unitId: string;
  internalCode: string | null;
  kind: string;
  state: string;
  availableKg: string;
  productCode?: string;
  widthM?: string;
  thicknessMm?: string;
  lengthM?: string;
  grade?: string;
  onHandKg?: string;
  reservedKg?: string;
  locationId?: string;
  locationLabel?: string;
}
interface Assessment {
  id: string;
  orderId: string;
  customerId: string;
  state: 'DRAFT' | 'RECORDED';
  mode?: 'STOCK' | 'MAKE';
  observedAt?: string;
  selections?: { itemId: string; unitIds: string[] }[];
  stock?: Omit<Candidate, 'internalCode'>[];
  makeCandidates?: { itemId: string; unitId: string; kind: string; availableKg: string }[];
}
interface Reply<T> {
  data: T;
  observation: { snapshotAt: string; respondedAt: string; consistency: 'PAGE_SNAPSHOT' };
}
interface Page<T> {
  items: T[];
  nextCursor?: string | null;
}
export interface SalesDependencies {
  root: HTMLElement;
  api<T>(
    path: string,
    body: object,
    customerId: string | undefined,
    signal: AbortSignal,
  ): Promise<T>;
  canUse(): boolean;
  writeBlocked(): boolean;
  command(body: string, customerId: string): Promise<'accepted' | 'rejected' | 'uncertain'>;
  pendingApproval(customerId: string): string | undefined;
  customerChanged(customerId?: string): boolean | void;
  reservation?(customer: { customerId: string; displayName: string }, orderId: string): void;
  trace?(seed: {
    kind: 'SALES_ORDER';
    id: string;
    label: string;
    customerId: string;
    customerLabel: string;
  }): void;
}
export interface SalesDraftLine {
  id: string;
  type: string;
  description: string;
  demandedKg: string;
  allowPartialShipment: string;
  productRequest?: { name: string; code: string };
  pieces?: {
    count: string;
    dimensions: Partial<Record<Dimension, string>>;
    grade: string;
    delivery: string;
  };
}
type Dimension = 'thickness' | 'width' | 'length';
const dimensionLabels: Record<Dimension, string> = {
  thickness: 'ضخامت',
  width: 'عرض',
  length: 'طول',
};
function dimensionsFor(type: string): readonly Dimension[] {
  if (type === 'SHEET' || type === 'COIL') return ['thickness', 'width', 'length'];
  return type === 'ANGLE' || type === 'BEAM' ? ['length'] : [];
}
function requiredDimension(type: string, key: Dimension) {
  return type === 'SHEET' || (type === 'COIL' && key !== 'length');
}
function decimalDimension(value: string) {
  return /^(?:0|[1-9]\d{0,9})(?:\.\d{1,6})?$/u.test(value) && /[1-9]/u.test(value);
}
export interface SalesFieldIssue {
  field: string;
  message: string;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const states: Record<State, string> = {
  DRAFT: 'پیش‌نویس ثبت‌شده',
  SUBMITTED: 'ارسال‌شده برای تأیید',
  CONFIRMED: 'تأییدشده؛ بدون تضمین تخصیص',
  IN_PRODUCTION: 'در تولید',
  DECLINED: 'رد تجاری',
};
const kinds: Record<SalesType, string> = {
  COIL: 'کلاف',
  SHEET: 'ورق',
  ANGLE: 'نبشی',
  BEAM: 'تیرآهن',
  OTHER: 'سایر',
};
const steps = ['مشتری و سفارش', 'موجودی و مواد اولیه', 'روش تأمین', 'بازبینی و تأیید'] as const;
const draftBodyBytes = 128 * 1024;
const invalidDescription =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]|\r(?!\n)/u;
function demandDescription(line: SalesDraftLine): string {
  const request = line.productRequest;
  if (!request) return line.description;
  return [
    'درخواست مشخصات غیرکاتالوگی: ' + request.name,
    ...(request.code ? ['کد پیشنهادی: ' + request.code] : []),
    line.description,
  ].join('\n');
}
const persian = (text: string) =>
  text.replace(/[0-9]/gu, (value) => '۰۱۲۳۴۵۶۷۸۹'[value.charCodeAt(0) - 48]!);

/** Locale presentation only: every canonical fractional digit and large integer survives. */
export function formatSalesKg(value: string): string {
  if (!/^(?:0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/u.test(value) || value.endsWith('\n'))
    throw new Error('Invalid exact quantity');
  const [whole, fraction] = value.split('.');
  return persian(
    whole!.replace(/\B(?=(?:[0-9]{3})+(?![0-9]))/gu, '٬') +
      (fraction === undefined ? '' : '٫' + fraction),
  );
}

/** Mirrors accepted lexical admission only; the server owns all business validation. */
export function salesDraftIssues(lines: readonly SalesDraftLine[]): SalesFieldIssue[] {
  const issues: SalesFieldIssue[] = [];
  if (!lines.length || lines.length > 8)
    issues.push({ field: 'sales-lines', message: 'تقاضا باید از ۱ تا ۸ قلم داشته باشد.' });
  const ids = new Set<string>();
  for (const line of lines) {
    const prefix = 'sales-line-' + line.id;
    if (!uuid.test(line.id) || ids.has(line.id))
      issues.push({
        field: 'sales-lines',
        message: 'شناسه اقلام تکراری یا نامعتبر است؛ فرم را دوباره باز کنید.',
      });
    ids.add(line.id);
    if (!salesTypes.includes(line.type as SalesType))
      issues.push({ field: prefix + '-type', message: 'نوع کالا را انتخاب کنید.' });
    if (
      !line.description.trim() ||
      invalidDescription.test(line.description) ||
      [...demandDescription(line)].length > 2000
    )
      issues.push({
        field: prefix + '-description',
        message: 'شرح فنی الزامی است و می‌تواند چندخطی و حداکثر ۲٬۰۰۰ نویسه باشد.',
      });
    if (line.productRequest) {
      const { name, code } = line.productRequest;
      if (!name.trim() || [...name].length > 120 || /[\p{Cc}\p{Cs}]/u.test(name))
        issues.push({
          field: prefix + '-requested-name',
          message: 'نام محصول درخواستی را در یک خط و حداکثر ۱۲۰ نویسه وارد کنید.',
        });
      if ([...code].length > 64 || /[\p{Cc}\p{Cs}]/u.test(code))
        issues.push({
          field: prefix + '-requested-code',
          message: 'کد پیشنهادی می‌تواند حداکثر ۶۴ نویسه باشد.',
        });
    }
    if (line.pieces) {
      const { count, dimensions, grade, delivery } = line.pieces;
      if (!/^[1-9][0-9]{0,19}$/u.test(count) || count.endsWith('\n'))
        issues.push({
          field: prefix + '-pieces',
          message: 'تعداد را با رقم لاتین و به‌صورت عدد صحیح مثبت وارد کنید.',
        });
      for (const key of dimensionsFor(line.type)) {
        const value = dimensions[key] ?? '';
        if ((value || requiredDimension(line.type, key)) && !decimalDimension(value))
          issues.push({
            field: prefix + '-' + key,
            message:
              dimensionLabels[key] + ' را به میلی‌متر، با عدد مثبت و حداکثر ۶ رقم اعشار وارد کنید.',
          });
      }
      if (
        new TextEncoder().encode(grade.trim()).length > 128 ||
        /[\p{Cc}\p{Cs}\u2028\u2029]/u.test(grade)
      )
        issues.push({ field: prefix + '-grade', message: 'گرید را در یک خط و کوتاه وارد کنید.' });
      if ([...delivery].length > 1000 || invalidDescription.test(delivery))
        issues.push({
          field: prefix + '-delivery',
          message: 'شرایط تحویل حداکثر ۱٬۰۰۰ نویسه است.',
        });
    } else if (!/^[1-9][0-9]{0,19}$/u.test(line.demandedKg) || line.demandedKg.endsWith('\n'))
      issues.push({
        field: prefix + '-kg',
        message:
          'وزن تقاضا باید عدد صحیح مثبت با رقم لاتین، بدون جداکننده و کمتر از ۱۰ به توان ۲۰ باشد.',
      });
    if (!['true', 'false'].includes(line.allowPartialShipment))
      issues.push({
        field: prefix + '-partial',
        message: 'مجاز بودن ارسال جزئی را صریحاً انتخاب کنید.',
      });
  }
  return issues;
}

export function salesCommandBody(
  command: Command,
  target: string,
  payload: object,
  key = crypto.randomUUID(),
): string {
  if (
    !uuid.test(target) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)
  )
    throw new Error('Invalid Sales command identity');
  const assessment = [
    'DraftFulfillmentAssessment',
    'RecordFulfillmentStock',
    'RecordFulfillmentMake',
  ].includes(command);
  const body = JSON.stringify({
    command,
    contract_version: 1,
    idempotency_key: key,
    target: {
      kind:
        command === 'CreateSalesCustomer'
          ? 'sales-customer'
          : assessment
            ? 'fulfillment-assessment'
            : 'sales-order',
      id: target,
    },
    payload,
    preconditions: {},
  });
  const limit =
    command === 'DraftSalesOrder' || command === 'ApproveMakeDemand' ? draftBodyBytes : 4096;
  if (new TextEncoder().encode(body).length > limit)
    throw new Error(
      'اندازه کامل درخواست از ' +
        persian(String(limit)) +
        ' بایت بیشتر است. تعداد اقلام یا جزئیات را بازبینی کنید؛ داده‌ها در فرم باقی مانده‌اند.',
    );
  return body;
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
};
function isolate(value: string, direction = 'ltr') {
  const node = make('bdi', value);
  node.dir = direction;
  node.className = 'sales-exact';
  node.dataset.canonical = value;
  return node;
}
function technical(value: string, title = 'شناسهٔ فنی') {
  const details = make('details');
  details.className = 'sales-technical';
  details.append(make('summary', title), isolate(value));
  return details;
}
function quantity(value: string) {
  const cell = make('span', formatSalesKg(value));
  const canonical = make('details');
  canonical.append(make('summary', 'مقدار دقیق برای کپی'), isolate(value));
  cell.append(canonical);
  return cell;
}
function instant(value?: string) {
  if (!value) return make('span', 'ثبت نشده');
  const date = new Date(value);
  const time = make(
    'time',
    new Intl.DateTimeFormat('fa-IR', {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: 'Asia/Tehran',
    }).format(date) + ' (تهران)',
  );
  time.dateTime = value;
  const exact = make('details');
  exact.append(make('summary', 'زمان دقیق UTC'), isolate(value));
  const group = make('span');
  group.append(time, exact);
  return group;
}
class StaleSales extends Error {}

/** Native view owns only local drafts/read generations. The shell owns durable write recovery. */
export function createSales(deps: SalesDependencies) {
  let active = false;
  let generation = 0;
  let customer: Customer | undefined;
  let order: Order | undefined;
  let assessment: Assessment | undefined;
  let selected: Assessment | undefined;
  let localLines: SalesDraftLine[] = [];
  let dirty = false;
  let writing = false;
  let currentView: 'customers' | 'orders' | 'order' | 'assessment' | 'draft' = 'customers';
  const controllers = new Set<AbortController>();
  let status: HTMLElement;
  let body: HTMLElement;
  let filters: { orderId?: string; state?: string; itemType?: string } = {};
  let pageLimit = 25;
  let orderCursor: string | undefined;
  let customerCursor: string | undefined;
  let customerQuery = '';
  let rosterProof: string | undefined;
  let returnToDraftAfterCustomer = false;
  let guided = true;
  let guidedOrderId = '';
  let guidedAssessmentId = '';
  let materialItemId = '';
  const proposed = new Map<string, { itemId: string; material: Candidate }>();
  let materialFilters = {
    sourceKind: 'COIL',
    internalCode: '',
    widthM: '',
    thicknessMm: '',
    lengthM: '',
    grade: '',
  };
  function resetGuidedSources() {
    proposed.clear();
    guidedOrderId = guidedAssessmentId = materialItemId = '';
    materialFilters = {
      sourceKind: 'COIL',
      internalCode: '',
      widthM: '',
      thicknessMm: '',
      lengthM: '',
      grade: '',
    };
  }
  let assessmentCursor: string | undefined;
  const selections = new Map<string, Map<string, Candidate>>();
  let selectedItem = '';
  let stockCursor: string | undefined;
  let stockUnitId = '';
  const makeSelections = new Map<
    string,
    { itemId: string; unitId: string; kind: string; availableKg: string }
  >();

  const owns = (g: number) => active && g === generation && deps.canUse();
  function invalidate() {
    generation++;
    // A new view owns its local state; the shell retains the tab-wide pending
    // interlock until the exact command reaches a definitive outcome.
    writing = false;
    for (const c of controllers) c.abort();
    controllers.clear();
  }
  function note(text: string, error = false) {
    if (!active || !status) return;
    status.textContent = text;
    status.setAttribute('role', error ? 'alert' : 'status');
    status.classList.toggle('sales-error', error);
  }
  function launch(work: () => void | Promise<void>) {
    try {
      const pending = work(),
        expected = generation;
      void Promise.resolve(pending).catch((error: unknown) => {
        if (!owns(expected) || error instanceof StaleSales) return;
        const text = error instanceof Error ? error.message : '';
        note(
          text.startsWith('اندازه کامل')
            ? text
            : 'دریافت یا ثبت کامل نشد. برای اطلاعات، تازه‌سازی را بزنید؛ درخواست ثبت نامطمئن را فقط از پیگیری همان درخواست ادامه دهید.',
          true,
        );
      });
    } catch (error) {
      note(
        error instanceof Error && error.message.startsWith('اندازه کامل')
          ? error.message
          : 'ورودی را بازبینی کنید؛ هیچ ثبت جدیدی انجام نشده است.',
        true,
      );
    }
  }
  function button(text: string, work: () => void | Promise<void>, id?: string, write = false) {
    const control = make('button', text);
    control.type = 'button';
    if (id) control.id = id;
    if (write) {
      control.dataset.salesWrite = 'true';
      control.disabled = writing || deps.writeBlocked();
    }
    control.addEventListener('click', () => launch(work));
    return control;
  }
  function canLeave() {
    if (writing) return false;
    if (customer && deps.pendingApproval(customer.customerId)) return true;
    if (!dirty) return true;
    if (!window.confirm('تغییرات محلی هنوز ثبت نشده است. کنارگذاشتن تغییرات محلی و ادامه؟'))
      return false;
    dirty = false;
    localLines = [];
    proposed.clear();
    selections.clear();
    makeSelections.clear();
    selectedItem = stockUnitId = '';
    stockCursor = undefined;
    return true;
  }
  function frame(
    title: string,
    back?: () => void | Promise<void>,
    retry?: () => Promise<void>,
    step?: number,
  ) {
    invalidate();
    const heading = make('h2', title);
    heading.tabIndex = -1;
    heading.id = 'sales-title';
    const context = make(
      'p',
      customer ? 'مشتری فعلی: ' + customer.displayName : 'ابتدا مشتری مجاز را انتخاب کنید.',
    );
    if (customer?.customerCode) context.append(' · ', isolate(customer.customerCode));
    const nav = make('div');
    nav.className = 'actions sales-toolbar';
    if (back) nav.append(button('بازگشت', back, 'sales-back'));
    if (retry) nav.append(button('تازه‌سازی', retry, 'sales-refresh'));
    if (customer)
      nav.append(
        button(
          'تغییر مشتری',
          async () => {
            if (canLeave()) {
              customerCursor = undefined;
              customerQuery = '';
              await customers();
            }
          },
          'sales-change-customer',
        ),
        technical(customer.customerId, 'شناسهٔ مشتری'),
      );
    for (const control of nav.querySelectorAll('button')) control.classList.add('secondary');
    status = make('p');
    status.id = 'sales-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    body = make('div');
    body.className = 'sales-body';
    deps.root.classList.add('sales-workspace');
    const current = step ?? (currentView === 'assessment' ? 1 : 0);
    deps.root.replaceChildren(heading, workflow(current), context, nav, status, body);
    heading.focus();
    return generation;
  }
  function workflow(current: number) {
    const progress = make('ol');
    progress.className = 'sales-steps';
    progress.setAttribute('aria-label', 'مراحل ثبت تقاضای فروش');
    for (const [index, label] of steps.entries()) {
      const item = make('li', label);
      workflowStage(
        item,
        index < current ? 'completed' : index === current ? 'current' : 'upcoming',
      );
      progress.append(item);
    }
    return progress;
  }
  async function read<T>(
    path: string,
    request: object,
    customerId: string | undefined,
    g: number,
  ): Promise<Reply<T>> {
    const controller = new AbortController();
    controllers.add(controller);
    try {
      const result = await deps.api<Reply<T>>(
        '/sales/v1/' + path,
        request,
        customerId,
        controller.signal,
      );
      if (!owns(g) || controller.signal.aborted) throw new StaleSales();
      return result;
    } catch (error) {
      if (!owns(g) || controller.signal.aborted) throw new StaleSales();
      throw error;
    } finally {
      controllers.delete(controller);
    }
  }
  function observed(reply: Reply<unknown>, target = body) {
    const observation = make('details');
    observation.className = 'sales-observation';
    const time = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(reply.observation.snapshotAt));
    observation.append(
      make('summary', 'آخرین مشاهده · ' + time),
      isolate(reply.observation.snapshotAt),
    );
    target.append(observation);
  }
  function table(headers: string[], caption: string) {
    const grid = make('table');
    grid.className = 'sales-table';
    grid.setAttribute('role', 'table');
    grid.append(make('caption', caption));
    const head = make('thead'),
      row = make('tr'),
      rows = make('tbody');
    head.setAttribute('role', 'rowgroup');
    row.setAttribute('role', 'row');
    rows.setAttribute('role', 'rowgroup');
    for (const label of headers) {
      const cell = make('th', label);
      cell.scope = 'col';
      cell.setAttribute('role', 'columnheader');
      row.append(cell);
    }
    head.append(row);
    grid.append(head, rows);
    function add(values: (string | HTMLElement)[]) {
      const tr = make('tr');
      tr.setAttribute('role', 'row');
      values.forEach((value, index) => {
        const td = make('td');
        td.setAttribute('role', 'cell');
        td.dataset.label = headers[index]!;
        td.append(value);
        tr.append(td);
      });
      rows.append(tr);
    }
    return { grid, add };
  }
  function selectControl(id: string, label: string, values: [string, string][], value = '') {
    const group = make('label', label);
    group.htmlFor = id;
    const select = make('select');
    select.id = id;
    for (const [key, text] of values) {
      const option = make('option', text);
      option.value = key;
      select.append(option);
    }
    select.value = value;
    group.append(select);
    return { group, select };
  }
  function inputControl(id: string, label: string, value = '') {
    const group = make('label', label);
    group.htmlFor = id;
    const input = make('input');
    input.id = id;
    input.value = value;
    group.append(input);
    return { group, input };
  }
  function pageSize(reload: () => Promise<void>) {
    const size = selectControl(
      'sales-page-size',
      'تعداد در هر صفحه',
      [
        ['10', '۱۰'],
        ['25', '۲۵'],
        ['50', '۵۰'],
      ],
      String(pageLimit),
    );
    size.select.addEventListener('change', () => {
      pageLimit = Number(size.select.value);
      orderCursor = customerCursor = assessmentCursor = stockCursor = undefined;
      launch(reload);
    });
    return size.group;
  }
  function paging<T>(page: Page<T>, next: (cursor: string) => Promise<void>, target = body) {
    if (page.nextCursor) {
      const cursor = page.nextCursor;
      target.append(button('صفحه بعد', () => next(cursor), 'sales-next-page'));
    }
  }
  function showIssues(issues: SalesFieldIssue[], target: HTMLElement) {
    for (const old of target.querySelectorAll('.sales-field-error,.sales-error-summary'))
      old.remove();
    for (const field of target.querySelectorAll('[aria-invalid]')) {
      field.removeAttribute('aria-invalid');
      const hints = (field.getAttribute('aria-describedby') ?? '')
        .split(/\s+/u)
        .filter((id) => id && !id.endsWith('-error'));
      if (hints.length) field.setAttribute('aria-describedby', hints.join(' '));
      else field.removeAttribute('aria-describedby');
    }
    const summary = make('div');
    summary.className = 'sales-error-summary';
    summary.tabIndex = -1;
    summary.setAttribute('role', 'alert');
    summary.append(make('h3', 'ورودی‌ها را بازبینی کنید'));
    const list = make('ul');
    for (const issue of issues) {
      const item = make('li'),
        link = make('a', issue.message);
      link.href = '#' + issue.field;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        deps.root.querySelector<HTMLElement>('#' + issue.field)?.focus();
      });
      item.append(link);
      list.append(item);
      const control = deps.root.querySelector<HTMLElement>('#' + issue.field);
      if (control) {
        const inline = make('p', issue.message);
        inline.id = issue.field + '-error';
        inline.className = 'sales-field-error';
        control.setAttribute('aria-invalid', 'true');
        control.setAttribute(
          'aria-describedby',
          [control.getAttribute('aria-describedby'), inline.id].filter(Boolean).join(' '),
        );
        control.after(inline);
      }
    }
    summary.append(list);
    target.prepend(summary);
    summary.focus();
  }
  async function choose(next: Customer) {
    if (!canLeave()) return;
    invalidate();
    if (deps.customerChanged(next.customerId) === false) {
      note('ابتدا پیگیری همان درخواست ثبت را حل یا با آگاهی ببندید.', true);
      return;
    }
    customer = next;
    resetGuidedSources();
    order = undefined;
    assessment = selected = undefined;
    filters = {};
    localLines = [];
    selectedItem = stockUnitId = '';
    selections.clear();
    makeSelections.clear();
    orderCursor = assessmentCursor = stockCursor = undefined;
    await orders();
  }
  async function customers() {
    currentView = 'customers';
    const g = frame('انتخاب مشتری مجاز', undefined, async () => {
      customerCursor = undefined;
      await customers();
    });
    note('در حال دریافت…');
    body.append(pageSize(customers));
    const reply = await read<Page<Customer>>(
      'customers/query',
      {
        limit: pageLimit,
        ...(customerCursor ? { cursor: customerCursor } : {}),
        ...(customerQuery ? { filters: { customerSearch: customerQuery } } : {}),
      },
      undefined,
      g,
    );
    rosterProof = reply.data.items[0]?.customerId ?? rosterProof;
    observed(reply);
    const list = make('ul');
    list.className = 'sales-customers';
    const search = inputControl('sales-customer-search', 'جست‌وجوی نام یا کد مشتری', customerQuery);
    const noMatch = make(
      'p',
      'در این صفحه موردی یافت نشد. برای جست‌وجوی همهٔ مشتریان مجاز، جست‌وجو را بزنید.',
    );
    noMatch.hidden = true;
    noMatch.setAttribute('role', 'status');
    const entries: { item: Customer; row: HTMLElement }[] = [];
    for (const item of reply.data.items) {
      const row = make('li');
      row.append(
        make('strong', item.displayName),
        ...(item.customerCode ? [isolate(item.customerCode)] : []),
        technical(item.customerId),
        button('انتخاب مشتری', () => choose(item)),
      );
      list.append(row);
      entries.push({ item, row });
    }
    search.input.type = 'search';
    search.input.maxLength = 128;
    search.input.addEventListener('input', () => {
      const value = search.input.value.trim().toLocaleLowerCase('fa-IR');
      let visible = false;
      for (const { item, row } of entries) {
        row.hidden = ![item.displayName, item.customerCode ?? ''].some((entry) =>
          entry.toLocaleLowerCase('fa-IR').includes(value),
        );
        if (!row.hidden) visible = true;
      }
      noMatch.hidden = visible || !value;
    });
    const find = make('form');
    find.className = 'sales-filters';
    const submit = make('button', 'جست‌وجو');
    submit.type = 'submit';
    find.append(search.group, submit);
    find.addEventListener('submit', (event) => {
      event.preventDefault();
      customerCursor = undefined;
      customerQuery = search.input.value.trim();
      launch(customers);
    });
    body.append(find, list, noMatch);
    if (rosterProof)
      body.append(
        button('افزودن مشتری جدید', () => customerForm(false), 'sales-create-customer', true),
      );
    paging(reply.data, async (cursor) => {
      customerCursor = cursor;
      await customers();
    });
    note(
      reply.data.items.length
        ? 'مشتری را صریحاً انتخاب کنید.'
        : 'مشتری مجاز و پیکربندی‌شده‌ای برای این حساب در دسترس نیست.',
    );
  }
  function customerForm(fromDraft: boolean) {
    const scope = customer?.customerId ?? rosterProof;
    if (!scope || writing || deps.writeBlocked()) return;
    frame('افزودن مشتری جدید', fromDraft ? renderDraft : customers, undefined, 0);
    const form = make('form');
    form.className = 'sales-customer-form';
    form.noValidate = true;
    const name = inputControl('sales-customer-name', 'نام مشتری');
    const code = inputControl('sales-customer-code', 'کد یکتای مشتری');
    code.input.dir = 'ltr';
    const save = make('button', 'ذخیره و انتخاب مشتری');
    save.type = 'submit';
    save.id = 'sales-save-customer';
    save.dataset.salesWrite = 'true';
    form.append(
      name.group,
      code.group,
      make(
        'p',
        'کد مشتری باید در این سامانه یکتا باشد. پس از ذخیره، مشتری در همین تقاضا انتخاب می‌شود.',
      ),
      save,
    );
    const customerId = crypto.randomUUID();
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (writing || deps.writeBlocked()) return;
      const displayName = name.input.value.trim();
      const rawCode = code.input.value.trim();
      const customerCode = rawCode.toUpperCase();
      const issues: SalesFieldIssue[] = [];
      if (
        !displayName ||
        new TextEncoder().encode(displayName).length > 128 ||
        /[\p{Cc}\p{Cs}]/u.test(displayName)
      )
        issues.push({
          field: name.input.id,
          message: 'نام معتبر مشتری را وارد کنید (حداکثر ۱۲۸ بایت).',
        });
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/u.test(rawCode))
        issues.push({
          field: code.input.id,
          message:
            'کد را با حرف لاتین یا رقم شروع کنید. نقطه، خط تیره و زیرخط مجازند (حداکثر ۳۲ نویسه).',
        });
      if (issues.length) return showIssues(issues, form);
      if (deps.customerChanged(scope) === false) return;
      returnToDraftAfterCustomer = fromDraft;
      launch(() =>
        dispatch(
          salesCommandBody('CreateSalesCustomer', customerId, { displayName, customerCode }),
          scope,
        ),
      );
    });
    body.append(form);
    name.input.focus();
    updateControls();
  }
  async function orders() {
    if (!customer) return customers();
    const pending = deps.pendingApproval(customer.customerId);
    if (pending) return approvalRecovery(pending);
    currentView = 'orders';
    const g = frame('سفارش‌های مشتری', undefined, async () => {
      orderCursor = undefined;
      await orders();
    });
    note('در حال دریافت…');
    const form = make('form');
    form.noValidate = true;
    form.className = 'sales-filters';
    const state = selectControl(
      'sales-order-state',
      'وضعیت',
      [['', 'همه وضعیت‌ها'], ...Object.entries(states)],
      filters.state,
    );
    const type = selectControl(
      'sales-order-type',
      'نوع کالا',
      [['', 'همه نوع‌ها'], ...Object.entries(kinds)],
      filters.itemType,
    );
    const exact = inputControl('sales-order-id', 'شناسه سفارش (اختیاری)', filters.orderId);
    exact.input.dir = 'ltr';
    const submit = make('button', 'جست‌وجو');
    submit.type = 'submit';
    form.append(state.group, type.group, exact.group, submit);
    for (const control of [state.select, type.select, exact.input])
      control.addEventListener('input', () => {
        invalidate();
        note('فیلتر تغییر کرد. برای مشاهده نتیجه جدید، جست‌وجو را بزنید.');
      });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (exact.input.value && !uuid.test(exact.input.value)) {
        showIssues(
          [
            {
              field: exact.input.id,
              message: 'شناسه باید UUID معتبر با رقم لاتین و حروف کوچک باشد.',
            },
          ],
          form,
        );
        return;
      }
      filters = {
        ...(state.select.value ? { state: state.select.value } : {}),
        ...(type.select.value ? { itemType: type.select.value } : {}),
        ...(exact.input.value ? { orderId: exact.input.value } : {}),
      };
      orderCursor = undefined;
      launch(orders);
    });
    form.append(
      button('پاک‌کردن فیلترها', async () => {
        filters = {};
        orderCursor = undefined;
        await orders();
      }),
    );
    const history = make('details');
    history.append(
      make('summary', 'سفارش‌های وزنی'),
      button('ثبت سفارش وزنی', () => draft(false), 'sales-new-legacy-order', true),
    );
    body.append(
      button('سفارش جدید', () => draft(), 'sales-new-order', true),
      form,
      pageSize(orders),
      history,
    );
    const reply = await read<Page<OrderSummary>>(
      'orders/query',
      { filters, limit: pageLimit, ...(orderCursor ? { cursor: orderCursor } : {}) },
      customer.customerId,
      g,
    );
    observed(reply);
    const rows = table(
      ['شماره سفارش', 'مشتری ثبت‌شده', 'وضعیت', 'تعداد اقلام', 'زمان تأیید', 'مشاهده'],
      'سفارش‌های مجاز؛ ترتیب شناسه، بدون ترتیب زمانی یا تعداد کل',
    );
    for (const item of reply.data.items)
      rows.add([
        isolate(item.orderNumber ?? 'در انتظار شماره سفارش'),
        item.customerName,
        item.planningRejection ? 'ردشده توسط برنامه‌ریزی' : states[item.state],
        persian(String(item.itemCount)),
        instant(item.confirmedAt),
        button('مشاهده سفارش', () => openOrder(item.orderId)),
      ]);
    body.append(rows.grid);
    paging(reply.data, async (cursor) => {
      orderCursor = cursor;
      await orders();
    });
    note(
      reply.data.items.length
        ? 'صفحه سفارش‌ها دریافت شد.'
        : 'سفارشی در محدوده و فیلتر فعلی یافت نشد.',
    );
  }
  function showItems(items: readonly Item[], target = body, caption = 'اقلام سفارش') {
    if (
      target === body &&
      order &&
      customer &&
      deps.trace &&
      !deps.root.querySelector('#sales-trace-order')
    ) {
      const source = {
        kind: 'SALES_ORDER' as const,
        id: order.id,
        label: order.orderNumber ?? 'سفارش',
        customerId: customer.customerId,
        customerLabel: customer.displayName,
      };
      body.append(
        button('ردیابی مواد و محصول سفارش', () => deps.trace?.(source), 'sales-trace-order'),
      );
    }
    const rows = table(
      ['قلم', 'نوع کالا', 'مشخصات و تحویل', 'مقدار درخواستی', 'ارسال جزئی'],
      caption,
    );
    for (const [index, item] of items.entries()) {
      const description = isolate(item.description, 'auto');
      description.classList.add('sales-description');
      const specs = make('div');
      const values = Object.entries(item.dimensionsMm ?? {}).map(
        ([k, value]) => dimensionLabels[k as Dimension] + ' ' + value + ' mm',
      );
      if (values.length) specs.append(make('p', values.join(' · ')));
      if (item.grade) specs.append(make('p', 'گرید ' + item.grade));
      specs.append(description);
      if (item.deliveryInstructions) specs.append(make('p', item.deliveryInstructions));
      rows.add([
        technical(item.id, 'قلم ' + persian(String(index + 1))),
        kinds[item.type],
        specs,
        item.requestedPieces
          ? persian(item.requestedPieces) + ' عدد'
          : item.demandedKg
            ? quantity(item.demandedKg)
            : '—',
        item.allowPartialShipment ? 'مجاز' : 'غیرمجاز',
      ]);
    }
    target.append(rows.grid);
  }
  function warnings(target = body) {
    const warning = make('p', 'تأیید سفارش تعهد موجودی ایجاد نمی‌کند.');
    warning.className = 'sales-warning';
    target.append(warning);
  }
  async function openOrder(id: string) {
    if (!customer || !canLeave()) return;
    if (order?.id !== id) {
      selected = undefined;
      assessmentCursor = undefined;
    }
    currentView = 'order';
    const g = frame(
      'جزئیات سفارش',
      orders,
      async () => {
        assessmentCursor = undefined;
        await openOrder(id);
      },
      1,
    );
    note('در حال دریافت…');
    const reply = await read<Order>('orders/detail', { orderId: id }, customer.customerId, g);
    order = reply.data;
    const pieceOrder = order.items.some((item) => item.requestedPieces);
    const step =
      pieceOrder && order.state === 'CONFIRMED'
        ? steps.length
        : order.state === 'DRAFT'
          ? 0
          : order.state === 'SUBMITTED' && selected?.orderId !== id
            ? 1
            : 3;
    deps.root.querySelector('.sales-steps')?.replaceWith(workflow(step));
    if (order.planningRejection)
      workflowState('ردشده توسط برنامه‌ریزی', order.planningRejection.reason);
    else if (pieceOrder && order.state === 'CONFIRMED')
      workflowState('سفارش تأیید شده', 'در برنامه‌ریزی تولید قابل مشاهده است.');
    else workflowState(states[order.state], 'اقدام‌های سفارش در ادامه نمایش داده می‌شوند.');
    body.append(make('p', 'شماره سفارش'), isolate(order.orderNumber ?? 'در انتظار شماره سفارش'));
    observed(reply);
    showItems(order.items);
    warnings();
    if (order.planningRejection) {
      const rejection = make('section');
      rejection.className = 'sales-decisions';
      rejection.append(
        make('h3', 'رد سفارش توسط برنامه‌ریزی'),
        make('p', order.planningRejection.reason),
        instant(order.planningRejection.rejectedAt),
      );
      body.append(rejection);
    }
    if (order.confirmedAt) body.append(make('p', 'زمان تأیید'), instant(order.confirmedAt));
    if (order.confirmedAssessmentId)
      body.append(
        make('p', 'ارزیابی مبنای تأیید'),
        isolate(order.confirmedAssessmentId),
        button('مشاهده ارزیابی مبنا', () => openAssessment(order!.confirmedAssessmentId!)),
      );
    const reviewPending = order.review !== undefined && order.review.resolution === undefined;
    if (order.decline || order.review) {
      const decisions = make('section');
      decisions.className = 'sales-decisions';
      decisions.append(make('h3', 'تصمیم‌های ثبت‌شده'));
      if (order.decline)
        decisions.append(
          make('h4', 'رد تجاری'),
          make('p', order.decline.reason),
          instant(order.decline.decidedAt),
        );
      if (order.review) {
        const { category, reason, referredAt, resolution } = order.review;
        decisions.append(
          make('h4', salesReviewCategories[category]),
          make('p', reason),
          instant(referredAt),
        );
        if (resolution)
          decisions.append(
            make('h4', 'نظر برنامه‌ریزی: ' + salesReviewDecisions[resolution.decision]),
            make('p', resolution.reason),
            instant(resolution.decidedAt),
          );
        else if (order.planningRejection)
          decisions.append(make('p', 'بررسی اولیه با رد سفارش توسط برنامه‌ریزی پایان یافت.'));
        else if (order.state === 'DECLINED')
          decisions.append(make('p', 'بررسی این ارجاع با رد تجاری سفارش پایان یافت.'));
        else
          decisions.append(
            make('p', 'در انتظار پاسخ برنامه‌ریزی. تا ثبت پاسخ، تأیید تقاضا در دسترس نیست.'),
          );
      }
      body.append(decisions);
    }
    const actions = make('div');
    actions.className = 'actions';
    if (deps.reservation && customer && !pieceOrder) {
      const selectedCustomer = { ...customer },
        orderId = order.id;
      actions.append(
        button(
          'مشاهده رزروها',
          () => deps.reservation?.(selectedCustomer, orderId),
          'sales-reservations',
        ),
      );
    }
    if (!order.planningRejection && order.state === 'DRAFT')
      actions.append(
        button(
          'ارسال تقاضا برای بررسی تأمین',
          () =>
            confirmAction(
              'SubmitSalesOrder',
              order!.id,
              {},
              'ارسال این پیش‌نویس غیرقابل‌ویرایش برای تأیید؟',
            ),
          'sales-submit-order',
          true,
        ),
      );
    if (!order.planningRejection && (order.state === 'DRAFT' || order.state === 'SUBMITTED')) {
      actions.append(
        button(
          'شروع بررسی تأمین',
          () =>
            confirmAction(
              'DraftFulfillmentAssessment',
              crypto.randomUUID(),
              { orderId: order!.id },
              'ایجاد ارزیابی مستقل برای این سفارش؟',
            ),
          'sales-new-assessment',
          true,
        ),
      );
      const activeOrderId = order.id;
      actions.append(
        button(
          'رد تجاری تقاضا',
          () => reviewAction(activeOrderId, 'DeclineSalesOrder'),
          'sales-decline-order',
          true,
        ),
      );
      if (!reviewPending)
        actions.append(
          button(
            'ارجاع به برنامه‌ریزی',
            () => reviewAction(activeOrderId, 'ReferSalesOrder'),
            'sales-refer-order',
            true,
          ),
        );
    }
    if (
      !order.planningRejection &&
      order.state === 'SUBMITTED' &&
      !reviewPending &&
      selected?.orderId === order.id &&
      selected.state === 'RECORDED'
    ) {
      body.append(
        make('p', 'ارزیابی صریحاً انتخاب‌شده برای تأیید:'),
        isolate(selected.id),
        make(
          'p',
          selected.mode === 'MAKE'
            ? 'نیاز به تولید؛ این اقدام تولید را شروع نمی‌کند.'
            : 'از موجودی مشاهده‌شده؛ موجودی هنگام تأیید دوباره بررسی می‌شود.',
        ),
        instant(selected.observedAt),
      );
      actions.append(
        button(
          'بازبینی و تأیید تقاضا',
          () =>
            confirmAction(
              'ConfirmSalesOrder',
              order!.id,
              { assessmentId: selected!.id },
              'تأیید همین تقاضا با ارزیابی انتخاب‌شده؟ این اقدام موجودی را رزرو یا تضمین نمی‌کند.',
            ),
          'sales-confirm-order',
          true,
        ),
      );
    }
    body.append(actions);
    const assessments = make('section');
    assessments.append(make('h3', 'ارزیابی‌های تأمین'));
    body.append(assessments);
    await assessmentList(id, assessments, g);
    note('اصل سفارش و شواهد آن دریافت شد.');
    updateControls();
  }
  function reviewAction(orderId: string, action: 'DeclineSalesOrder' | 'ReferSalesOrder') {
    const referral = action === 'ReferSalesOrder';
    frame(
      referral ? 'ارجاع به برنامه‌ریزی تولید' : 'رد تجاری تقاضا',
      () => openOrder(orderId),
      undefined,
      3,
    );
    const form = make('form');
    form.noValidate = true;
    form.append(
      make(
        'p',
        referral
          ? 'پرسش فنی، سازگاری مواد یا ظرفیت تولید را توضیح دهید. برنامه‌ریزی نظر خود را در همین سفارش ثبت می‌کند.'
          : 'دلیل تجاری را ثبت کنید. پس از تأیید این تصمیم، سفارش در سوابق باقی می‌ماند.',
      ),
    );
    const category = selectControl('sales-review-category', 'موضوع ارجاع (الزامی)', [
      ['', 'انتخاب کنید'],
      ...Object.entries(salesReviewCategories),
    ]);
    const reason = inputControl('sales-review-reason', 'دلیل تصمیم (الزامی)');
    const review = make('button', 'بازبینی تصمیم');
    review.type = 'submit';
    review.id = 'sales-review-decision';
    review.dataset.salesWrite = 'true';
    if (referral) form.append(category.group);
    form.append(reason.group, review);
    body.append(form);
    (referral ? category.select : reason.input).focus();
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const issues: SalesFieldIssue[] = [];
      if (referral && !Object.hasOwn(salesReviewCategories, category.select.value))
        issues.push({ field: category.select.id, message: 'موضوع ارجاع را انتخاب کنید.' });
      const value = reason.input.value.trim();
      if (!validSalesReviewReason(value))
        issues.push({
          field: reason.input.id,
          message: 'دلیل را در یک خط و حداکثر ۲۴۰ نویسه وارد کنید.',
        });
      if (issues.length) return showIssues(issues, form);
      confirmAction(
        action,
        orderId,
        { ...(referral ? { category: category.select.value } : {}), reason: value },
        (referral ? 'ارجاع به برنامه‌ریزی با این توضیح؟ ' : 'ثبت رد تجاری با این دلیل؟ ') + value,
      );
    });
    updateControls();
  }
  async function assessmentList(id: string, target: HTMLElement, g: number) {
    if (!customer) return;
    const reply = await read<Page<AssessmentSummary>>(
      'assessments/query',
      { orderId: id, limit: pageLimit, ...(assessmentCursor ? { cursor: assessmentCursor } : {}) },
      customer.customerId,
      g,
    );
    observed(reply, target);
    const rows = table(
      ['شناسه ارزیابی', 'وضعیت', 'روش ثبت‌شده', 'زمان مشاهده', 'مشاهده'],
      'همه ارزیابی‌های مجاز این سفارش؛ انتخاب خودکار آخرین ارزیابی انجام نمی‌شود',
    );
    for (const item of reply.data.items)
      rows.add([
        isolate(item.assessmentId),
        item.state === 'DRAFT' ? 'ارزیابی ثبت‌نشده نهایی' : 'ارزیابی ثبت‌شده',
        item.state === 'DRAFT'
          ? 'روش تأمین هنوز ثبت نشده است'
          : item.mode === 'MAKE'
            ? 'نیاز به تولید'
            : 'از موجودی مشاهده‌شده',
        instant(item.observedAt),
        button('مشاهده ارزیابی', () => openAssessment(item.assessmentId)),
      ]);
    target.append(rows.grid);
    if (!reply.data.items.length) target.append(make('p', 'ارزیابی‌ای برای این سفارش یافت نشد.'));
    paging(
      reply.data,
      async (cursor) => {
        assessmentCursor = cursor;
        await openOrder(id);
      },
      target,
    );
  }
  async function openAssessment(id: string, preserveLocal = false) {
    if (!customer || (!preserveLocal && !canLeave())) return;
    if (assessment?.id !== id) {
      selections.clear();
      makeSelections.clear();
      selectedItem = '';
      stockCursor = undefined;
      stockUnitId = '';
    }
    currentView = 'assessment';
    const g = frame(
      'جزئیات ارزیابی',
      () => (order ? openOrder(order.id) : orders()),
      () => {
        stockCursor = undefined;
        return openAssessment(id);
      },
    );
    note('در حال دریافت…');
    const reply = await read<Assessment>(
      'assessments/detail',
      { assessmentId: id },
      customer.customerId,
      g,
    );
    assessment = reply.data;
    if (order?.id !== assessment.orderId)
      order = (
        await read<Order>('orders/detail', { orderId: assessment.orderId }, customer.customerId, g)
      ).data;
    body.append(
      technical(assessment.id, 'شناسهٔ ارزیابی'),
      technical(assessment.orderId, 'شناسهٔ سفارش'),
    );
    observed(reply);
    showItems(order.items);
    warnings();
    if (assessment.state === 'RECORDED') {
      body.append(
        make('p', 'ارزیابی ثبت‌شده و غیرقابل‌تغییر'),
        make(
          'p',
          assessment.mode === 'MAKE'
            ? 'نیاز به تولید؛ این اقدام تولید را شروع نمی‌کند.'
            : 'از موجودی مشاهده‌شده؛ این شواهد تاریخی است و موجودی جاری نیست.',
        ),
        instant(assessment.observedAt),
      );
      for (const selection of assessment.selections ?? []) {
        const block = make('section');
        block.append(make('h3', 'قلم ارزیابی‌شده'), isolate(selection.itemId));
        const rows = table(
          ['شناسه واحد', 'نوع ثبت‌شده', 'کیلوگرم مشاهده‌شده'],
          'شواهد تاریخی غیرقابل‌ویرایش',
        );
        for (const unitId of selection.unitIds) {
          const unit = assessment.stock?.find((item) => item.unitId === unitId);
          rows.add([
            isolate(unitId),
            unit?.kind ?? 'ثبت نشده',
            unit ? quantity(unit.availableKg) : 'ثبت نشده',
          ]);
        }
        block.append(rows.grid);
        body.append(block);
      }
      if (assessment.makeCandidates?.length) {
        const proposed = table(
          ['قلم', 'شناسه واحد', 'دسته مواد', 'وزن مشاهده‌شده'],
          'مواد اولیهٔ پیشنهادی برای بررسی برنامه‌ریزی',
        );
        for (const row of assessment.makeCandidates) {
          proposed.add([
            persian(String(order.items.findIndex((item) => item.id === row.itemId) + 1)),
            technical(row.unitId, 'شناسهٔ واحد'),
            kinds[row.kind as SalesType] ?? row.kind,
            quantity(row.availableKg),
          ]);
        }
        body.append(proposed.grid);
      }
      if (!order.planningRejection && order.state === 'SUBMITTED')
        body.append(
          button(
            'انتخاب این ارزیابی برای تأیید',
            async () => {
              selected = assessment;
              await openOrder(assessment!.orderId);
            },
            'sales-select-assessment',
          ),
        );
    } else {
      body.append(
        make('p', 'روش تأمین هنوز ثبت نشده است. ثبت روش، شواهد را غیرقابل‌تغییر می‌کند.'),
      );
      if (['DRAFT', 'SUBMITTED'].includes(order.state)) {
        makePicker(g);
        body.append(
          button(
            'ثبت روش ساخت',
            () => {
              const candidates = [...makeSelections.values()].map(({ itemId, unitId, kind }) => ({
                itemId,
                unitId,
                kind,
              }));
              confirmAction(
                'RecordFulfillmentMake',
                assessment!.id,
                candidates.length ? { candidates } : {},
                'نیاز به ساخت ثبت شود؟ مواد پیشنهادی برای برنامه‌ریزی هستند و تعهد موجودی ایجاد نمی‌کنند.',
              );
            },
            'sales-record-make',
            true,
          ),
        );
        await stockPicker(g);
      }
    }
    note('ارزیابی دریافت شد.');
    updateControls();
  }
  function makePicker(g: number) {
    if (!order || !customer) return;
    const currentOrder = order;
    const currentCustomer = customer;
    const section = make('section');
    section.className = 'sales-make-picker';
    section.append(
      make('h3', 'مواد اولیهٔ پیشنهادی برای ساخت'),
      make(
        'p',
        'مواد آزاد مشاهده‌شده را بررسی کنید. برنامه‌ریزی باید سازگاری فنی و ظرفیت را تأیید کند. انتخاب شما رزرو، تخصیص یا صدور مواد ایجاد نمی‌کند.',
      ),
    );
    const form = make('form');
    form.className = 'sales-filters';
    form.noValidate = true;
    const item = selectControl(
      'sales-make-item',
      'قلم تقاضا',
      currentOrder.items.map((row, index) => [
        row.id,
        'قلم ' + persian(String(index + 1)) + ' · ' + kinds[row.type],
      ]),
      currentOrder.items[0]!.id,
    );
    const kind = selectControl(
      'sales-make-source-kind',
      'دستهٔ ماده اولیه',
      Object.entries(kinds),
      'COIL',
    );
    const exact = inputControl('sales-make-unit', 'شناسهٔ دقیق واحد (اختیاری)');
    exact.input.dir = 'ltr';
    const find = make('button', 'جست‌وجوی مواد');
    find.type = 'submit';
    find.id = 'sales-make-find';
    form.append(item.group, kind.group, exact.group, find);
    const found = make('div'),
      picked = make('div');
    let searchVersion = 0;
    function renderPicked() {
      picked.replaceChildren(make('h4', 'پیشنهادهای این ارزیابی'));
      if (!makeSelections.size) picked.append(make('p', 'هنوز ماده‌ای پیشنهاد نشده است.'));
      for (const row of makeSelections.values()) {
        const choice = make('div');
        choice.className = 'actions';
        const position = currentOrder.items.findIndex((line) => line.id === row.itemId) + 1;
        choice.append(
          make(
            'span',
            'قلم ' + persian(String(position)) + ' · ' + (kinds[row.kind as SalesType] ?? row.kind),
          ),
          technical(row.unitId, 'شناسهٔ واحد'),
          quantity(row.availableKg),
          button('حذف پیشنهاد', () => {
            makeSelections.delete(row.unitId);
            dirty = true;
            renderPicked();
          }),
        );
        picked.append(choice);
      }
    }
    async function search(cursor?: string) {
      if (exact.input.value && !uuid.test(exact.input.value)) {
        showIssues(
          [{ field: exact.input.id, message: 'شناسهٔ فنی واحد را کامل وارد کنید.' }],
          form,
        );
        return;
      }
      const version = ++searchVersion;
      const itemId = item.select.value;
      found.replaceChildren(make('p', 'در حال بررسی موجودی…'));
      const reply = await read<Page<Candidate>>(
        'stock/query',
        {
          orderId: currentOrder.id,
          itemId,
          filters: {
            sourceKind: kind.select.value,
            ...(exact.input.value ? { unitId: exact.input.value } : {}),
          },
          limit: pageLimit,
          ...(cursor ? { cursor } : {}),
        },
        currentCustomer.customerId,
        g,
      );
      if (version !== searchVersion) return;
      found.replaceChildren();
      observed(reply, found);
      if (!reply.data.items.length) {
        found.append(
          make(
            'p',
            'واحد آزاد و مجازی در این فیلتر یافت نشد. موجودی یا شرایط بررسی را تغییر دهید.',
          ),
        );
        return;
      }
      const rows = table(
        ['نوع ماده', 'شناسه واحد', 'وزن آزاد مشاهده‌شده', 'اقدام'],
        'مواد مشاهده‌شده برای بررسی ساخت',
      );
      for (const row of reply.data.items) {
        const add = button('پیشنهاد برای این قلم', () => {
          if (version !== searchVersion || deps.writeBlocked()) return;
          if (makeSelections.has(row.unitId) || makeSelections.size >= 16) {
            note('واحد تکراری است یا سقف ۱۶ پیشنهاد پر شده است.', true);
            return;
          }
          makeSelections.set(row.unitId, { ...row, itemId });
          dirty = true;
          renderPicked();
        });
        add.dataset.makeUnit = row.unitId;
        rows.add([
          kinds[row.kind as SalesType] ?? row.kind,
          technical(row.unitId, 'شناسهٔ واحد'),
          quantity(row.availableKg),
          add,
        ]);
      }
      found.append(rows.grid);
      paging(reply.data, search, found);
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      launch(search);
    });
    form.addEventListener('input', () => {
      searchVersion++;
      found.replaceChildren(make('p', 'برای فیلتر تازه، جست‌وجو را بزنید.'));
    });
    renderPicked();
    section.append(form, found, picked);
    body.append(section);
  }
  async function stockPicker(g: number) {
    if (!order || !assessment || !customer) return;
    const section = make('section');
    section.id = 'sales-stock-picker';
    section.append(
      make('h3', 'تأمین مستقیم از موجودی'),
      make(
        'p',
        'نوع کلی کالا به تنهایی اثبات سازگاری مشخصات نیست. مناسب بودن واحد را بازبینی کنید. این انتخاب رزرو یا تضمین موجودی نیست.',
      ),
    );
    const item = selectControl(
      'sales-stock-item',
      'قلم سفارش',
      order.items.map((row, index) => [
        row.id,
        'قلم ' + persian(String(index + 1)) + ' · ' + kinds[row.type],
      ]),
      selectedItem || order.items[0]!.id,
    );
    selectedItem = item.select.value;
    const exact = inputControl('sales-stock-unit', 'شناسه دقیق واحد (اختیاری)', stockUnitId);
    exact.input.dir = 'ltr';
    const form = make('form');
    form.className = 'sales-filters';
    form.noValidate = true;
    form.append(item.group, exact.group);
    const submit = make('button', 'جست‌وجوی واحدها');
    submit.type = 'submit';
    form.append(submit);
    const found = make('div'),
      picked = make('div');
    let candidateRequest = 0;
    function renderSelected() {
      picked.replaceChildren(make('h3', 'واحدهای انتخاب‌شده؛ حداکثر ۱۶ واحد متمایز'));
      for (const [index, line] of order!.items.entries()) {
        const lineBlock = make('div');
        lineBlock.append(
          make('strong', 'قلم ' + persian(String(index + 1)) + ' · ' + kinds[line.type]),
          technical(line.id),
        );
        for (const row of selections.get(line.id)?.values() ?? [])
          lineBlock.append(
            isolate(row.unitId),
            quantity(row.availableKg),
            button('حذف از انتخاب محلی', () => {
              selections.get(line.id)?.delete(row.unitId);
              dirty = true;
              renderSelected();
            }),
          );
        picked.append(lineBlock);
      }
    }
    async function loadCandidates() {
      if (!customer || !order) return;
      if (exact.input.value && !uuid.test(exact.input.value)) {
        showIssues(
          [
            {
              field: exact.input.id,
              message: 'شناسه واحد باید UUID معتبر با رقم لاتین و حروف کوچک باشد.',
            },
          ],
          form,
        );
        return;
      }
      const request = ++candidateRequest;
      for (const controller of controllers) controller.abort();
      controllers.clear();
      selectedItem = item.select.value;
      stockUnitId = exact.input.value;
      found.replaceChildren(make('p', 'در حال دریافت…'));
      const requestedItem = selectedItem;
      const reply = await read<Page<Candidate>>(
        'stock/query',
        {
          orderId: order.id,
          itemId: selectedItem,
          filters: { ...(stockUnitId ? { unitId: stockUnitId } : {}) },
          limit: pageLimit,
          ...(stockCursor ? { cursor: stockCursor } : {}),
        },
        customer.customerId,
        g,
      );
      if (request !== candidateRequest) throw new StaleSales();
      found.replaceChildren();
      observed(reply, found);
      const rows = table(
        ['شناسه واحد', 'کد داخلی قابل افشا', 'نوع ثبت‌شده', 'کیلوگرم مشاهده‌شده', 'انتخاب'],
        'واحدهای واجد شرایط مشاهده‌شده؛ بدون تضمین تخصیص',
      );
      for (const row of reply.data.items) {
        const add = button('انتخاب برای این قلم', () => {
          const all = [...selections.values()].flatMap((values) => [...values.keys()]);
          if (all.includes(row.unitId)) {
            note('این واحد قبلاً برای یک قلم انتخاب شده است.', true);
            return;
          }
          if (all.length >= 16) {
            note('حداکثر ۱۶ واحد متمایز برای کل ارزیابی مجاز است.', true);
            return;
          }
          if (request !== candidateRequest || requestedItem !== item.select.value || !owns(g))
            return;
          const list = selections.get(requestedItem) ?? new Map<string, Candidate>();
          list.set(row.unitId, row);
          selections.set(requestedItem, list);
          dirty = true;
          renderSelected();
          note('انتخاب محلی تغییر کرد؛ هنوز ارزیابی ثبت نشده است.');
        });
        rows.add([
          isolate(row.unitId),
          row.internalCode === null
            ? 'برای فروش ارائه نشده است'
            : isolate(row.internalCode, 'auto'),
          row.kind,
          quantity(row.availableKg),
          add,
        ]);
      }
      found.append(rows.grid);
      if (!reply.data.items.length)
        found.append(
          make(
            'p',
            'واحد واجد شرایطی در مشاهده و فیلتر فعلی یافت نشد؛ این به معنی نبود موجودی در کارخانه نیست.',
          ),
        );
      paging(
        reply.data,
        async (cursor) => {
          stockCursor = cursor;
          await loadCandidates();
        },
        found,
      );
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      stockCursor = undefined;
      launch(loadCandidates);
    });
    exact.input.addEventListener('input', () => {
      candidateRequest++;
      for (const controller of controllers) controller.abort();
      controllers.clear();
      found.replaceChildren(make('p', 'فیلتر تغییر کرد؛ جست‌وجو را دوباره بزنید.'));
    });
    item.select.addEventListener('change', () => {
      stockCursor = undefined;
      selectedItem = item.select.value;
      launch(loadCandidates);
    });
    section.append(
      make(
        'p',
        'کدهای داخلی برای فروش ارائه نمی‌شوند. واحد را از فهرست یا با شناسه دقیق انتخاب کنید.',
      ),
      form,
      found,
      picked,
      button(
        'ثبت ارزیابی STOCK',
        () => {
          if (!order || !assessment) return;
          const chosen = order.items.map((line) => ({
            itemId: line.id,
            unitIds: [...(selections.get(line.id)?.keys() ?? [])],
          }));
          if (chosen.some((line) => !line.unitIds.length)) {
            note(
              'برای هر قلم، دست‌کم یک واحد مناسب انتخاب کنید؛ جمع کافی بودن وزن را سرور بررسی می‌کند.',
              true,
            );
            return;
          }
          confirmAction(
            'RecordFulfillmentStock',
            assessment.id,
            { selections: chosen },
            'همین واحدهای انتخاب‌شده برای همه اقلام ثبت شوند؟ شواهد ثبت‌شده قابل ویرایش نیست.',
          );
        },
        'sales-record-stock',
        true,
      ),
    );
    body.append(section);
    renderSelected();
    await loadCandidates();
  }
  function newLine(): SalesDraftLine {
    return {
      id: crypto.randomUUID(),
      type: '',
      description: '',
      demandedKg: '',
      allowPartialShipment: '',
      ...(guided ? { pieces: { count: '', dimensions: {}, grade: '', delivery: '' } } : {}),
    };
  }
  function draft(useGuided = true) {
    if (!customer || deps.writeBlocked() || !canLeave()) return;
    guided = useGuided;
    resetGuidedSources();
    guidedOrderId = crypto.randomUUID();
    guidedAssessmentId = crypto.randomUUID();
    localLines = [newLine()];
    dirty = false;
    renderDraft();
  }
  function renderDraft() {
    if (!customer) return;
    currentView = 'draft';
    frame(
      guided ? 'مشتری و سفارش' : 'ثبت سفارش وزنی',
      async () => {
        if (canLeave()) await orders();
      },
      undefined,
      0,
    );
    if (guided) workflowState('در حال ثبت', 'مشخصات سفارش را تکمیل کنید.');
    const addCustomer = button(
      'افزودن مشتری و حفظ اقلام این فرم',
      () => customerForm(true),
      'sales-create-customer',
      true,
    );
    addCustomer.classList.add('secondary');
    body.append(addCustomer);
    const form = make('form');
    form.noValidate = true;
    const lines = make('div');
    lines.id = 'sales-lines';
    lines.tabIndex = -1;
    localLines.forEach((line, index) => {
      const group = make('fieldset');
      group.append(make('legend', 'قلم ' + persian(String(index + 1))));
      const prefix = 'sales-line-' + line.id;
      const types: [string, string][] = Object.entries(kinds).map(([key, text]) => [
        key,
        text + ' · ' + key,
      ]);
      const typeSearch = inputControl(prefix + '-type-query', 'جست‌وجوی دسته با نام یا کد');
      typeSearch.input.type = 'search';
      const type = selectControl(
        prefix + '-type',
        'دستهٔ کالا',
        [['', 'انتخاب کنید'], ...types],
        line.type,
      );
      const noType = make(
        'p',
        'دسته‌ای پیدا نشد. برای کالای دسته‌بندی‌نشده بخش «سایر» و مشخصات درخواستی را به‌کار ببرید.',
      );
      noType.hidden = true;
      noType.setAttribute('role', 'status');
      typeSearch.input.addEventListener('input', () => {
        const query = typeSearch.input.value.trim().toLowerCase();
        const matches = types.filter(([, label]) => label.toLowerCase().includes(query));
        noType.hidden = matches.length > 0;
        const visible = types.filter(
          ([value]) => value === line.type || matches.some(([match]) => match === value),
        );
        const options: [string, string][] = [['', 'انتخاب کنید'], ...visible];
        type.select.replaceChildren(
          ...options.map(([value, label]) => {
            const option = make('option', label);
            option.value = value;
            return option;
          }),
        );
        type.select.value = line.type;
      });
      const descriptionLabel = make('label', 'شرح فنی و شرایط تحویل');
      const description = make('textarea');
      description.id = prefix + '-description';
      description.name = description.id;
      description.rows = 5;
      description.dir = 'auto';
      description.value = line.description;
      descriptionLabel.htmlFor = description.id;
      const counter = make('span');
      counter.className = 'sales-character-count';
      counter.id = prefix + '-length';
      description.setAttribute('aria-describedby', counter.id);
      const updateCount = () => {
        counter.textContent =
          persian(String([...demandDescription(line)].length)) + ' از ۲٬۰۰۰ نویسه';
      };
      descriptionLabel.append(description, counter);
      const kg = inputControl(prefix + '-kg', 'وزن تقاضا (کیلوگرم کامل)', line.demandedKg);
      kg.input.dir = 'ltr';
      kg.input.inputMode = 'numeric';
      const hint = make(
        'p',
        'فقط رقم لاتین، عدد صحیح مثبت بدون جداکننده؛ مقدار اعشاری پذیرفته نمی‌شود.',
      );
      hint.id = prefix + '-kg-hint';
      kg.input.setAttribute('aria-describedby', hint.id);
      const partial = selectControl(
        prefix + '-partial',
        'ارسال جزئی مجاز است؟',
        [
          ['', 'صریحاً انتخاب کنید'],
          ['true', 'بله'],
          ['false', 'خیر'],
        ],
        line.allowPartialShipment,
      );
      for (const [control, key] of [
        [type.select, 'type'],
        [description, 'description'],
        [kg.input, 'demandedKg'],
        [partial.select, 'allowPartialShipment'],
      ] as const)
        control.addEventListener('input', () => {
          line[key] = control.value;
          dirty = true;
          updateCount();
        });
      const classification = make('div');
      classification.className = 'sales-line-fields';
      classification.append(typeSearch.group, type.group, noType);
      const delivery = make('div');
      delivery.className = 'sales-line-fields';
      const weight = make('div');
      weight.append(kg.group, hint);
      if (line.pieces) {
        const piece = line.pieces;
        const count = inputControl(prefix + '-pieces', 'تعداد (الزامی)', piece.count);
        count.input.dir = 'ltr';
        count.input.inputMode = 'numeric';
        count.input.addEventListener('input', () => {
          piece.count = count.input.value;
          dirty = true;
        });
        delivery.append(count.group);
        const fields = make('div');
        fields.className = 'sales-line-fields';
        const showDimensions = () => {
          line.type = type.select.value;
          const controls = dimensionsFor(line.type).map((key) => {
            const field = inputControl(
              prefix + '-' + key,
              dimensionLabels[key] +
                ' (میلی‌متر، ' +
                (requiredDimension(line.type, key) ? 'الزامی' : 'اختیاری') +
                ')',
              piece.dimensions[key],
            );
            field.input.dir = 'ltr';
            field.input.inputMode = 'decimal';
            field.input.addEventListener('input', () => {
              piece.dimensions[key] = field.input.value;
              dirty = true;
            });
            return field.group;
          });
          fields.replaceChildren(...controls);
        };
        type.select.addEventListener('input', showDimensions);
        type.select.addEventListener('change', showDimensions);
        showDimensions();
        delivery.append(partial.group);
        group.append(classification, delivery, fields);
        const grade = inputControl(prefix + '-grade', 'گرید و نوع ماده (اختیاری)', piece.grade);
        grade.input.addEventListener('input', () => {
          piece.grade = grade.input.value;
          dirty = true;
        });
        const deliveryLabel = make('label', 'شرایط تحویل (اختیاری)');
        const instructions = make('textarea');
        instructions.id = prefix + '-delivery';
        instructions.name = instructions.id;
        instructions.rows = 2;
        instructions.dir = 'auto';
        instructions.value = piece.delivery;
        instructions.addEventListener('input', () => {
          piece.delivery = instructions.value;
          dirty = true;
        });
        deliveryLabel.htmlFor = instructions.id;
        deliveryLabel.append(instructions);
        group.append(grade.group, deliveryLabel);
      } else {
        delivery.append(weight, partial.group);
        group.append(classification, delivery);
      }
      if (line.productRequest) {
        const request = line.productRequest;
        const identity = make('div');
        identity.className = 'sales-product-request';
        const name = inputControl(prefix + '-requested-name', 'نام محصول درخواستی', request.name);
        const code = inputControl(
          prefix + '-requested-code',
          'کد پیشنهادی (اختیاری)',
          request.code,
        );
        for (const [control, field] of [
          [name.input, 'name'],
          [code.input, 'code'],
        ] as const)
          control.addEventListener('input', () => {
            request[field] = control.value;
            dirty = true;
            updateCount();
          });
        identity.append(
          make('h4', 'درخواست مشخصات غیرکاتالوگی'),
          make(
            'p',
            'این مشخصات در همین تقاضا ثبت می‌شوند و برای تأیید فنی در اختیار برنامه‌ریزی قرار می‌گیرند.',
          ),
          name.group,
          code.group,
          button('حذف مشخصات درخواستی از این قلم', () => {
            if (
              (request.name.trim() || request.code.trim()) &&
              !window.confirm('نام و کد پیشنهادی از این قلم حذف شوند؟')
            )
              return;
            delete line.productRequest;
            dirty = true;
            renderDraft();
            document.getElementById(prefix + '-request-product')?.focus();
          }),
        );
        group.append(identity);
      } else {
        const request = button(
          'افزودن مشخصات محصول درخواستی',
          () => {
            line.productRequest = { name: '', code: '' };
            dirty = true;
            renderDraft();
            document.getElementById(prefix + '-requested-name')?.focus();
          },
          prefix + '-request-product',
        );
        request.className = 'secondary';
        group.append(request);
      }
      group.append(descriptionLabel);
      updateCount();
      if (localLines.length > 1)
        group.append(
          button('حذف قلم محلی', () => {
            localLines = localLines.filter((value) => value !== line);
            dirty = true;
            renderDraft();
          }),
        );
      lines.append(group);
    });
    const review = make('button', guided ? 'بررسی موجودی' : 'بازبینی پیش از ثبت');
    review.type = 'submit';
    if (guided) review.id = 'sales-to-materials';
    const addItem = button('افزودن قلم', () => {
      if (localLines.length < 8) {
        localLines.push(newLine());
        dirty = true;
        renderDraft();
      }
    });
    addItem.className = 'secondary';
    form.append(lines, addItem, review);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const issues = salesDraftIssues(localLines);
      if (issues.length) {
        showIssues(issues, form);
        return;
      }
      if (guided) {
        for (const [unitId, item] of proposed)
          if (!localLines.some((line) => line.id === item.itemId)) proposed.delete(unitId);
        launch(guidedMaterials);
        return;
      }
      const items = localLines.map((line) => ({
        id: line.id,
        type: line.type as SalesType,
        description: demandDescription(line),
        demandedKg: line.demandedKg,
        allowPartialShipment: line.allowPartialShipment === 'true',
      }));
      const payload = { customerId: customer!.customerId, items };
      launch(() => {
        const serialized = salesCommandBody('DraftSalesOrder', crypto.randomUUID(), payload);
        preview(serialized, 'ثبت پیش‌نویس غیرقابل‌ویرایش', () => renderDraft(), items);
      });
    });
    body.append(form);
    updateControls();
  }
  function workflowState(label: string, next: string) {
    const header = make('div');
    header.className = 'sales-flow-status';
    header.append(make('strong', label), make('span', next));
    deps.root.querySelector('#sales-title')?.after(header);
  }
  function guidedItems(): Item[] {
    return localLines.map((line) => {
      const piece = line.pieces!;
      return {
        id: line.id,
        type: line.type as SalesType,
        description: demandDescription(line),
        requestedPieces: piece.count,
        dimensionsMm: Object.fromEntries(
          dimensionsFor(line.type).flatMap((key) =>
            piece.dimensions[key] ? [[key, piece.dimensions[key]]] : [],
          ),
        ),
        ...(piece.grade.trim() ? { grade: piece.grade.trim() } : {}),
        ...(piece.delivery.trim() ? { deliveryInstructions: piece.delivery } : {}),
        allowPartialShipment: line.allowPartialShipment === 'true',
      };
    });
  }
  async function guidedMaterials(load = true) {
    if (!customer) return;
    const scope = customer.customerId;
    const g = frame('موجودی و مواد اولیه', renderDraft, undefined, 1);
    workflowState('در حال بررسی تأمین', 'در صورت نیاز، مواد پیشنهادی را برای هر قلم انتخاب کنید.');
    const form = make('form');
    form.className = 'sales-filters';
    form.noValidate = true;
    const item = selectControl(
      'sales-material-item',
      'قلم سفارش',
      localLines.map((line, index) => [
        line.id,
        'قلم ' + persian(String(index + 1)) + ' · ' + kinds[line.type as SalesType],
      ]),
      localLines.find((line) => line.id === materialItemId)?.id ?? localLines[0]!.id,
    );
    item.select.addEventListener('change', () => {
      materialItemId = item.select.value;
    });
    const kind = selectControl(
      'sales-material-kind',
      'نوع ماده',
      Object.entries(kinds),
      materialFilters.sourceKind,
    );
    const code = inputControl('sales-material-code', 'کد داخلی واحد', materialFilters.internalCode);
    code.input.dir = 'ltr';
    code.input.spellcheck = false;
    const advanced = make('details');
    const advancedFields = make('div');
    advancedFields.className = 'sales-filters';
    advanced.append(make('summary', 'فیلترهای مشخصات'), advancedFields);
    const filters = {
      widthM: inputControl('sales-material-width', 'عرض (متر)', materialFilters.widthM),
      thicknessMm: inputControl(
        'sales-material-thickness',
        'ضخامت (میلی‌متر)',
        materialFilters.thicknessMm,
      ),
      lengthM: inputControl('sales-material-length', 'طول (متر)', materialFilters.lengthM),
      grade: inputControl('sales-material-grade', 'گرید', materialFilters.grade),
    };
    for (const key of ['widthM', 'thicknessMm', 'lengthM'] as const) {
      filters[key].input.dir = 'ltr';
      filters[key].input.inputMode = 'decimal';
    }
    advancedFields.append(...Object.values(filters).map((field) => field.group));
    const find = make('button', 'جست‌وجوی موجودی');
    find.id = 'sales-material-find';
    find.type = 'submit';
    find.className = 'secondary';
    form.append(item.group, kind.group, code.group, find, advanced);
    const results = make('div');
    const picked = make('section');
    let searchSequence = 0;
    const showPicked = () => {
      picked.replaceChildren(make('h3', 'مواد پیشنهادی'));
      if (!proposed.size) picked.append(make('p', 'هنوز واحدی انتخاب نشده است.'));
      for (const [unitId, row] of proposed) {
        const entry = make('div');
        entry.className = 'actions';
        entry.append(
          make(
            'span',
            'قلم ' + persian(String(localLines.findIndex((line) => line.id === row.itemId) + 1)),
          ),
          row.material.internalCode
            ? isolate(row.material.internalCode)
            : technical(row.material.unitId, 'شناسهٔ واحد پیشنهادی'),
          button('حذف پیشنهاد', () => {
            proposed.delete(unitId);
            showPicked();
          }),
        );
        picked.append(entry);
      }
    };
    async function search(cursor?: string) {
      const ticket = ++searchSequence;
      const { sourceKind, ...values } = materialFilters;
      const filter = {
        sourceKind,
        ...Object.fromEntries(Object.entries(values).filter(([, value]) => value)),
      };
      results.replaceChildren(make('p', 'در حال بررسی موجودی…'));
      const reply = await read<Page<Candidate>>(
        'materials/query',
        { filters: filter, limit: 10, ...(cursor ? { cursor } : {}) },
        scope,
        g,
      );
      if (ticket !== searchSequence) return;
      results.replaceChildren();
      observed(reply, results);
      const rows = table(
        ['واحد و محصول', 'مشخصات', 'وزن‌ها (کیلوگرم)', 'انتخاب'],
        'موجودی قابل مشاهده',
      );
      for (const row of reply.data.items) {
        const restored = proposed.get(row.unitId);
        if (restored) restored.material = row;
        const identity = make('div');
        identity.append(
          make('strong', row.internalCode ? undefined : 'کد ثبت نشده'),
          technical(row.unitId, 'شناسهٔ فنی واحد'),
        );
        if (row.internalCode) identity.firstChild?.appendChild(isolate(row.internalCode));
        if (row.productCode) identity.append(isolate(row.productCode));
        const spec = make('div');
        spec.append(
          make('strong', kinds[row.kind as SalesType] ?? row.kind),
          make('p', 'آزاد در زمان مشاهده'),
        );
        for (const [label, value] of [
          ['عرض (m)', row.widthM],
          ['ضخامت (mm)', row.thicknessMm],
          ['طول (m)', row.lengthM],
          ['گرید', row.grade],
        ])
          if (value) spec.append(make('p', label + ' · ' + value));
        if (row.locationLabel) spec.append(make('p', row.locationLabel));
        if (row.locationId) spec.append(technical(row.locationId, 'شناسهٔ محل'));
        const weights = make('div');
        weights.append(make('strong', 'آزاد · ' + formatSalesKg(row.availableKg)));
        if (row.onHandKg) weights.append(make('p', 'فیزیکی · ' + formatSalesKg(row.onHandKg)));
        if (row.reservedKg) weights.append(make('p', 'رزروشده · ' + formatSalesKg(row.reservedKg)));
        const pick = button('پیشنهاد برای قلم', () => {
          if (ticket !== searchSequence) return;
          if (proposed.has(row.unitId)) {
            note('این واحد قبلاً پیشنهاد شده است.');
            return;
          }
          if (proposed.size >= 16) {
            note('حداکثر ۱۶ واحد را انتخاب کنید.', true);
            return;
          }
          proposed.set(row.unitId, {
            itemId: item.select.value || localLines[0]!.id,
            material: row,
          });
          dirty = true;
          showPicked();
          note('ماده به پیشنهادهای این سفارش اضافه شد.');
        });
        pick.dataset.makeUnit = row.unitId;
        pick.className = 'secondary';
        rows.add([identity, spec, weights, pick]);
      }
      if (reply.data.items.length) results.append(rows.grid);
      else results.append(make('p', 'واحد آزادی با این مشخصات یافت نشد.'));
      showPicked();
      paging(reply.data, search, results);
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      materialFilters = {
        sourceKind: kind.select.value,
        internalCode: code.input.value.trim(),
        widthM: filters.widthM.input.value.trim(),
        thicknessMm: filters.thicknessMm.input.value.trim(),
        lengthM: filters.lengthM.input.value.trim(),
        grade: filters.grade.input.value.trim(),
      };
      const issues = (['widthM', 'thicknessMm', 'lengthM'] as const).flatMap((key) =>
        materialFilters[key] && !decimalDimension(materialFilters[key])
          ? [{ field: filters[key].input.id, message: 'مقدار مثبت را با رقم لاتین وارد کنید.' }]
          : [],
      );
      if (issues.length) {
        advanced.open = true;
        showIssues(issues, form);
        return;
      }
      launch(() => search());
    });
    showPicked();
    body.append(form, results, picked, button('انتخاب روش تأمین', guidedSupply, 'sales-to-supply'));
    if (load) await search();
  }
  function guidedSupply() {
    frame('روش تأمین', () => guidedMaterials(), undefined, 2);
    workflowState(
      'در انتظار تصمیم',
      'برای اقلام تعدادی، روش ساخت و بررسی فنی در برنامه‌ریزی در دسترس است.',
    );
    body.append(
      make('p', 'تأمین مستقیم از موجودی برای اقلام تعدادی به معیار تطبیق قطعه نیاز دارد.'),
      button('ساخت و بازبینی سفارش', guidedReview, 'sales-select-make'),
    );
  }
  function guidedReview() {
    if (!customer) return;
    frame('بازبینی و تأیید', guidedSupply, undefined, 3);
    workflowState('آمادهٔ بازبینی', 'پس از تأیید، تقاضا برای برنامه‌ریزی تولید در دسترس است.');
    const items = guidedItems();
    showItems(items, body, 'اقلام برای بازبینی');
    const materials = make('ul');
    for (const { itemId, material } of proposed.values()) {
      const row = make(
        'li',
        'قلم ' + persian(String(items.findIndex((item) => item.id === itemId) + 1)) + ' · ',
      );
      row.append(
        material.internalCode
          ? isolate(material.internalCode)
          : technical(material.unitId, 'شناسهٔ واحد پیشنهادی'),
        material.availableKg
          ? ' · ' + formatSalesKg(material.availableKg) + ' kg'
          : ' · نیازمند بازبینی موجودی',
      );
      materials.append(row);
    }
    body.append(make('h3', 'روش تأمین · ساخت'), make('h4', 'مواد پیشنهادی'));
    body.append(proposed.size ? materials : make('p', 'واحدی پیشنهاد نشده است.'));
    body.append(
      make(
        'p',
        'این پیشنهاد تعهد موجودی ایجاد نمی‌کند. برنامه‌ریزی باید سازگاری و وزن مورد نیاز را بررسی کند.',
      ),
      button(
        'تأیید سفارش',
        () => {
          if (!customer) return;
          guidedOrderId ||= crypto.randomUUID();
          guidedAssessmentId ||= crypto.randomUUID();
          return dispatch(
            salesCommandBody('ApproveMakeDemand', guidedOrderId, {
              customerId: customer.customerId,
              items,
              assessmentId: guidedAssessmentId,
              candidates: [...proposed.values()].map(({ itemId, material }) => ({
                itemId,
                unitId: material.unitId,
                kind: material.kind,
              })),
            }),
          );
        },
        'sales-approve-order',
        true,
      ),
    );
  }
  function approvalRecovery(serialized: string) {
    const input = JSON.parse(serialized) as { target: { id: string }; payload: { items: Item[] } };
    frame('پیگیری تأیید سفارش', undefined, undefined, 3);
    workflowState(
      'نتیجهٔ تأیید نامشخص است',
      'از بخش پیگیری عملیات قبلی، همین تأیید را پیگیری کنید.',
    );
    const recovery = make('a', 'رفتن به پیگیری همین سفارش');
    recovery.href = '#recover';
    recovery.addEventListener('click', () => document.getElementById('recover')?.focus());
    body.append(recovery, technical(input.target.id, 'شناسهٔ فنی سفارش'));
    showItems(input.payload.items);
  }
  function restoreRejectedApproval(serialized: string) {
    const input = JSON.parse(serialized) as {
      target: { id: string };
      payload: {
        assessmentId: string;
        items: Item[];
        candidates: { itemId: string; unitId: string; kind: string }[];
      };
    };
    guided = true;
    guidedOrderId = input.target.id;
    guidedAssessmentId = input.payload.assessmentId;
    for (const { itemId, unitId, kind } of input.payload.candidates)
      if (!proposed.has(unitId))
        proposed.set(unitId, {
          itemId,
          material: { unitId, kind, internalCode: null, availableKg: '', state: 'UNKNOWN' },
        });
    if (!localLines.length) {
      localLines = input.payload.items.map((item) => ({
        id: item.id,
        type: item.type,
        description: item.description,
        demandedKg: '',
        allowPartialShipment: String(item.allowPartialShipment),
        pieces: {
          count: item.requestedPieces ?? '',
          dimensions: item.dimensionsMm ?? {},
          grade: item.grade ?? '',
          delivery: item.deliveryInstructions ?? '',
        },
      }));
    }
    dirty = true;
    renderDraft();
    note('سفارش تأیید نشد. مشخصات حفظ شده‌اند؛ شرایط و دسترسی موجودی را دوباره بررسی کنید.', true);
  }
  function preview(serialized: string, label: string, back: () => void, items?: readonly Item[]) {
    const input = JSON.parse(serialized) as {
      command: Command;
      target: { id: string };
      payload: { assessmentId?: string };
    };
    frame(
      'بازبینی نهایی',
      back,
      undefined,
      input.command === 'DraftSalesOrder' ? 1 : input.command === 'ConfirmSalesOrder' ? 3 : 2,
    );
    if (items) showItems(items);
    else if (order) showItems(order.items);
    body.append(
      make('p', label),
      make(
        'p',
        'مشتری فعلی و شناسه مقصد را بازبینی کنید؛ این ثبت با همان درخواست قابل پیگیری است.',
      ),
      technical(input.target.id, 'شناسهٔ فنی مقصد'),
    );
    warnings();
    const evidence = input.command === 'ConfirmSalesOrder' ? selected : assessment;
    if (evidence && input.command !== 'DraftSalesOrder') {
      body.append(make('p', 'شناسه ارزیابی'), isolate(evidence.id), instant(evidence.observedAt));
    }
    if (input.command === 'ConfirmSalesOrder' && evidence) {
      body.append(
        make(
          'p',
          evidence.mode === 'MAKE'
            ? 'نیاز به تولید؛ این اقدام تولید را شروع نمی‌کند.'
            : 'از موجودی مشاهده‌شده؛ هنگام تأیید دوباره بررسی می‌شود.',
        ),
      );
      for (const row of evidence.stock ?? [])
        body.append(isolate(row.unitId), quantity(row.availableKg));
    }
    if (input.command === 'RecordFulfillmentStock')
      for (const [itemId, units] of selections) {
        body.append(make('p', 'قلم انتخاب‌شده'), isolate(itemId));
        for (const unit of units.values())
          body.append(isolate(unit.unitId), quantity(unit.availableKg));
      }
    if (input.command === 'RecordFulfillmentMake' && makeSelections.size) {
      body.append(make('h3', 'مواد اولیهٔ پیشنهادی'));
      for (const row of makeSelections.values())
        body.append(technical(row.unitId, 'شناسهٔ واحد'), quantity(row.availableKg));
    }
    body.append(button(label, () => dispatch(serialized), 'sales-confirm-action', true));
  }
  function confirmAction(command: Command, target: string, payload: object, label: string) {
    if (!customer || writing || deps.writeBlocked()) return;
    const serialized = salesCommandBody(command, target, payload);
    const from = currentView;
    const id = assessment?.id;
    preview(serialized, label, () =>
      launch(() =>
        from === 'assessment' && id
          ? openAssessment(id, true)
          : order
            ? openOrder(order.id)
            : orders(),
      ),
    );
  }
  async function dispatch(serialized: string, explicitScope?: string) {
    const customerId = explicitScope ?? customer?.customerId;
    if (!customerId || writing || deps.writeBlocked()) return;
    const g = generation,
      oldCustomerId = customer?.customerId;
    writing = true;
    updateControls();
    note('در حال ثبت یا پیگیری همان درخواست…');
    try {
      const result = await deps.command(serialized, customerId);
      if (!owns(g) || customer?.customerId !== oldCustomerId) throw new StaleSales();
      if (result === 'accepted') {
        dirty = false;
        if (!explicitScope) localLines = [];
        await refreshAfterCommand(serialized);
      } else if (result === 'uncertain' && deps.pendingApproval(customerId))
        approvalRecovery(serialized);
      else if (result === 'uncertain')
        note(
          'نتیجه ثبت هنوز قطعی نیست. فقط پیگیری همان درخواست را در بخش بازیابی ادامه دهید؛ کلید جدید نسازید.',
          true,
        );
      // Definitive rejected outcomes are described by the shell's guard-specific message.
    } finally {
      if (owns(g)) {
        writing = false;
        updateControls();
      }
    }
  }
  async function refreshAfterCommand(serialized: string) {
    if (!active || !deps.canUse()) return;
    const input = JSON.parse(serialized) as {
      target: { kind: string; id: string };
      payload: { customerId?: string; customerCode?: string; displayName?: string };
    };
    if (input.target.kind === 'sales-customer' && input.payload.displayName) {
      if (deps.customerChanged(input.target.id) === false) return;
      customer = {
        customerId: input.target.id,
        displayName: input.payload.displayName,
        ...(input.payload.customerCode ? { customerCode: input.payload.customerCode } : {}),
      };
      resetGuidedSources();
      order = undefined;
      assessment = selected = undefined;
      filters = {};
      orderCursor = stockCursor = assessmentCursor = undefined;
      selections.clear();
      makeSelections.clear();
      writing = false;
      if (!returnToDraftAfterCustomer) guided = true;
      if (!returnToDraftAfterCustomer || !localLines.length) localLines = [newLine()];
      returnToDraftAfterCustomer = false;
      dirty = true;
      renderDraft();
      note('مشتری جدید ذخیره و برای تقاضا انتخاب شد.');
      return;
    }
    if (!customer) return;
    if (input.payload.customerId && input.payload.customerId !== customer.customerId) return;
    writing = false;
    dirty = false;
    try {
      if (input.target.kind === 'sales-order') await openOrder(input.target.id);
      else await openAssessment(input.target.id);
    } catch (error) {
      if (error instanceof StaleSales || !active || !deps.canUse()) return;
      note(
        'ثبت قطعی است، اما بازیابی جزئیات کامل نشد. فقط اطلاعات را تازه‌سازی کنید؛ ثبت را تکرار نکنید.',
        true,
      );
    }
  }
  function updateControls() {
    for (const control of deps.root.querySelectorAll<HTMLButtonElement>('[data-sales-write]'))
      control.disabled = writing || deps.writeBlocked();
  }
  function clear() {
    invalidate();
    active = false;
    customer = undefined;
    order = undefined;
    assessment = selected = undefined;
    localLines = [];
    dirty = writing = false;
    filters = {};
    orderCursor = customerCursor = assessmentCursor = stockCursor = undefined;
    rosterProof = undefined;
    customerQuery = '';
    returnToDraftAfterCustomer = false;
    resetGuidedSources();
    selections.clear();
    makeSelections.clear();
    deps.root.replaceChildren();
  }
  return {
    show() {
      active = true;
      launch(() => (customer ? orders() : customers()));
    },
    hide() {
      active = false;
      invalidate();
      deps.root.replaceChildren();
    },
    clear,
    canLeave,
    hasUnsavedDraft: () =>
      active &&
      currentView === 'draft' &&
      dirty &&
      !writing &&
      !!customer &&
      !deps.pendingApproval(customer.customerId),
    getCustomer: () => customer?.customerId,
    updateControls,
    refreshAfterCommand,
    restoreRejectedApproval(serialized: string) {
      if (active && customer && deps.canUse()) restoreRejectedApproval(serialized);
    },
  };
}
