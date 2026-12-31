import { workflowStage } from './workflow-progress.js';
import { formatBusinessTime } from './business-time.js';

export const salesTypes = ['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'] as const;
type SalesType = (typeof salesTypes)[number];
type State = 'DRAFT' | 'SUBMITTED' | 'CONFIRMED' | 'IN_PRODUCTION' | 'DECLINED';
type Command =
  | 'InitializeSalesRegistration'
  | 'SaveSalesRegistration'
  | 'FinalizeSalesRegistration'
  | 'DiscardSalesRegistration'
  | 'ApproveMakeDemand'
  | 'CreateSalesCustomer'
  | 'DraftSalesOrder'
  | 'SubmitSalesOrder'
  | 'DraftFulfillmentAssessment'
  | 'RecordFulfillmentStock'
  | 'RecordFulfillmentMake'
  | 'RecordFulfillmentMixed'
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
  customerCode?: string;
  businessStatus?: {
    code: string;
    label: string;
    tone: 'danger' | 'warning' | 'success' | 'info' | 'neutral';
  };
  registration?: Registration;
  supplyMethod?: 'MAKE' | 'STOCK' | 'DELEGATE';
  recommendationMaterials?: RecommendedMaterial[];
  supplyAssessmentId?: string;
  registeredAt?: string;
}
type RegistrationStage = 'SPECIFICATIONS' | 'SUPPLY' | 'REVIEW';
interface RegistrationLine {
  id: string;
  type?: string;
  description?: string;
  requestedPieces?: string;
  dimensionsMm?: Partial<Record<Dimension, string>>;
  grade?: string;
  deliveryInstructions?: string;
  allowPartialShipment?: boolean;
}
interface Registration {
  revision: number;
  stage: RegistrationStage | 'FINALIZED';
  lines: RegistrationLine[];
  recommendations: { itemId: string; unitIds: string[] }[];
  supplyMethod: 'MAKE' | 'DELEGATE' | 'STOCK';
  recommendationMaterials?: RecommendedMaterial[];
}
interface RecommendedMaterial extends Partial<Candidate> {
  itemId: string;
  unitId: string;
  eligible?: boolean;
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
  customerCode?: string;
  businessStatus?: {
    code: string;
    label: string;
    tone: 'danger' | 'warning' | 'success' | 'info' | 'neutral';
  };
  registration?: Pick<Registration, 'stage' | 'revision'>;
}
interface AssessmentSummary {
  assessmentId: string;
  orderId: string;
  state: 'DRAFT' | 'RECORDED';
  mode?: 'STOCK' | 'MAKE' | 'MIXED';
  observedAt?: string;
}
interface Candidate {
  unitId: string;
  internalCode: string | null;
  kind: string;
  state: string;
  availableKg: string;
  materialName?: string;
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
  mode?: 'STOCK' | 'MAKE' | 'MIXED';
  observedAt?: string;
  lineMethods?: { itemId: string; method: 'MAKE' | 'STOCK' }[];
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
  readError?(error: unknown): string;
  reservation?(customer: { customerId: string; displayName: string }, orderId: string): void;
  invoice?(orderId: string, customerId: string): void;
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
const steps = ['مشتری و مشخصات سفارش', 'بررسی موجودی و نحوه تأمین', 'بازبینی و ثبت نهایی'] as const;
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
/** Decimal string shifts preserve all Inventory dimension digits without floating point. */
export function salesMetresToMillimetres(value: string): string {
  if (!/^(0|[1-9][0-9]*)(?:\.[0-9]+)?$/u.test(value) || value.endsWith('\n'))
    throw new RangeError('Invalid inventory dimension');
  const [whole = '0', fraction = ''] = value.split('.');
  const digits = (whole + fraction.padEnd(3, '0').slice(0, 3)).replace(/^0+(?=\d)/u, '');
  const tail = fraction.slice(3).replace(/0+$/u, '');
  return digits + (tail ? '.' + tail : '');
}
function millimetresToMetres(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const padded = whole.padStart(4, '0');
  const integer = padded.slice(0, -3).replace(/^0+(?=\d)/u, '');
  const tail = (padded.slice(-3) + fraction).replace(/0+$/u, '');
  return integer + (tail ? '.' + tail : '');
}

/** Preserve partial input, while absent optional fields stay absent for final domain validation. */
export function serializeSalesRegistrationLine(line: SalesDraftLine): RegistrationLine {
  return {
    id: line.id,
    ...(line.type ? { type: line.type } : {}),
    description: demandDescription(line),
    requestedPieces: line.pieces?.count ?? '',
    dimensionsMm: Object.fromEntries(
      Object.entries(line.pieces?.dimensions ?? {}).filter(([, value]) => value !== ''),
    ),
    ...(line.pieces?.grade ? { grade: line.pieces.grade } : {}),
    ...(line.pieces?.delivery ? { deliveryInstructions: line.pieces.delivery } : {}),
    ...(line.allowPartialShipment === ''
      ? {}
      : { allowPartialShipment: line.allowPartialShipment === 'true' }),
  };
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
        (grade !== '' && !grade.trim()) ||
        new TextEncoder().encode(grade.trim()).length > 128 ||
        /[\p{Cc}\p{Cs}\u2028\u2029]/u.test(grade)
      )
        issues.push({ field: prefix + '-grade', message: 'گرید را در یک خط و کوتاه وارد کنید.' });
      if (
        (delivery !== '' && !delivery.trim()) ||
        [...delivery].length > 1000 ||
        invalidDescription.test(delivery)
      )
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
    'RecordFulfillmentMixed',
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
    command === 'DraftSalesOrder' ||
    command === 'ApproveMakeDemand' ||
    command === 'SaveSalesRegistration'
      ? draftBodyBytes
      : 4096;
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
  // Identifiers remain in request binding and backend evidence, not operational content.
  void value;
  void title;
  return make('span');
}
function quantity(value: string) {
  return make('span', formatSalesKg(value));
}
function instant(value?: string) {
  const time = make('time', formatBusinessTime(value));
  if (value) time.dateTime = value;
  return time;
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
  let filters: { orderNumber?: string; state?: string; itemType?: string } = {};
  let pageLimit = 25;
  let orderCursor: string | undefined;
  let customerCursor: string | undefined;
  let customerQuery = '';
  let rosterProof: string | undefined;
  let returnToDraftAfterCustomer = false;
  let guided = true;
  let guidedOrderId = '';
  let guidedAssessmentId = '';
  let registration: Registration | undefined;
  let registrationSupply: Registration['supplyMethod'] = 'MAKE';
  let autoSaveTimer: ReturnType<typeof setTimeout> | undefined;
  let saveQueue: Promise<boolean> = Promise.resolve(true);
  let lastSavedValues = '';
  let registrationReadbackRequired = false;
  let materialItemId = '';
  const proposed = new Map<string, { itemId: string; material: Candidate }>();
  function resetGuidedSources() {
    proposed.clear();
    guidedOrderId = guidedAssessmentId = materialItemId = '';
  }
  let assessmentCursor: string | undefined;
  const selections = new Map<string, Map<string, Candidate>>();
  const mixedMethods = new Map<string, 'MAKE' | 'STOCK'>();
  let selectedItem = '';
  let stockCursor: string | undefined;
  const makeSelections = new Map<string, Candidate & { itemId: string }>();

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
            : (deps.readError?.(error) ?? 'دریافت اطلاعات کامل نشد. دوباره تلاش کنید.'),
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
    mixedMethods.clear();
    makeSelections.clear();
    selectedItem = '';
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
    const context = make('div');
    context.className = 'sales-business-context';
    if (customer) {
      context.append(make('strong', customer.displayName));
      if (customer.customerCode) context.append(isolate(customer.customerCode));
      if (order?.orderNumber && currentView !== 'orders' && currentView !== 'customers')
        context.append(isolate(order.orderNumber));
    }
    const nav = make('div');
    nav.className = 'actions sales-toolbar';
    if (back) nav.append(button('بازگشت', back, 'sales-back'));
    if (retry) nav.append(button('تازه‌سازی', retry, 'sales-refresh'));
    if (customer && currentView === 'orders')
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
      );
    for (const control of nav.querySelectorAll('button')) control.classList.add('secondary');
    status = make('p');
    status.id = 'sales-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    body = make('div');
    body.className = 'sales-body';
    deps.root.classList.add('sales-workspace');
    deps.root.replaceChildren(
      heading,
      ...(step === undefined ? [] : [workflow(step)]),
      context,
      nav,
      status,
      body,
    );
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
    void reply;
    void target;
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
    selectedItem = '';
    selections.clear();
    mixedMethods.clear();
    makeSelections.clear();
    orderCursor = assessmentCursor = stockCursor = undefined;
    await orders();
  }
  async function customers() {
    currentView = 'customers';
    order = undefined;
    const g = frame('انتخاب مشتری');
    const toolbar = make('form');
    toolbar.className = 'sales-filters sales-toolbar';
    const search = inputControl('sales-customer-search', 'نام یا کد مشتری', customerQuery);
    search.input.type = 'search';
    search.input.maxLength = 128;
    const submit = make('button', 'جست‌وجو');
    submit.type = 'submit';
    submit.className = 'secondary';
    const refresh = button(
      'تازه‌سازی',
      () => {
        customerCursor = undefined;
        return customers();
      },
      'sales-refresh',
    );
    refresh.className = 'secondary';
    toolbar.append(search.group, submit, refresh, pageSize(customers));
    toolbar.addEventListener('submit', (event) => {
      event.preventDefault();
      customerQuery = search.input.value.trim();
      customerCursor = undefined;
      launch(customers);
    });
    body.append(toolbar);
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
    const list = make('ul');
    list.className = 'sales-customers';
    for (const item of reply.data.items) {
      const row = make('li');
      const identity = make('div');
      identity.className = 'sales-customer-identity';
      identity.append(make('strong', item.displayName));
      if (item.customerCode) identity.append(isolate(item.customerCode));
      row.append(
        identity,
        button('انتخاب مشتری', () => choose(item)),
      );
      list.append(row);
    }
    body.append(list);
    if (!reply.data.items.length)
      body.append(
        make('p', customerQuery ? 'مشتری مطابق جست‌وجو یافت نشد.' : 'مشتری مجازی در دسترس نیست.'),
      );
    const actions = make('div');
    actions.className = 'sales-toolbar';
    paging(
      reply.data,
      async (cursor) => {
        customerCursor = cursor;
        await customers();
      },
      actions,
    );
    if (rosterProof) {
      const add = button(
        'افزودن مشتری جدید',
        () => customerForm(false),
        'sales-create-customer',
        true,
      );
      add.className = 'secondary';
      actions.append(add);
    }
    body.append(actions);
    note('');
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
  const statusLabels: Record<string, string> = {
    SPECIFICATIONS: 'در حال ثبت اقلام',
    SUPPLY: 'بررسی موجودی و تأمین',
    REVIEW: 'در انتظار تأیید نهایی',
    WAITING_PLAN: 'در انتظار برنامه‌ریزی',
    WAITING_PLANNING: 'در انتظار برنامه‌ریزی',
    PLANNING: 'در حال برنامه‌ریزی',
    READY: 'آماده تولید',
    PRODUCING: 'در حال تولید',
    BLOCKED: 'تولید متوقف‌شده',
    COMPLETED: 'تکمیل تولید',
    CLOSED: 'تولید خاتمه‌یافته',
    REJECTED: 'ردشده',
    WAITING_REVIEW: 'در انتظار بررسی مدیر تولید',
    WAITING_SALES_APPROVAL: 'در انتظار تأیید ساخت در فروش',
    TECHNICAL_NOT_FEASIBLE: 'نیازمند بازبینی فنی فروش',
  };
  function businessStatus(
    value: Pick<OrderSummary, 'state' | 'registration' | 'planningRejection' | 'businessStatus'>,
  ) {
    const code =
      value.businessStatus?.code ??
      (value.planningRejection || value.state === 'DECLINED'
        ? 'REJECTED'
        : ((value.registration?.stage !== 'FINALIZED' ? value.registration?.stage : undefined) ??
          value.businessStatus?.code ??
          (value.state === 'CONFIRMED'
            ? 'WAITING_PLAN'
            : value.state === 'IN_PRODUCTION'
              ? 'PRODUCING'
              : value.state === 'DRAFT'
                ? 'SPECIFICATIONS'
                : 'REVIEW')));
    const badge = make(
      'span',
      value.businessStatus?.label ?? statusLabels[code] ?? states[value.state],
    );
    badge.className = 'sales-business-status';
    badge.dataset.tone = value.businessStatus
      ? value.businessStatus.tone === 'info'
        ? 'active'
        : value.businessStatus.tone === 'neutral'
          ? 'pending'
          : value.businessStatus.tone
      : code === 'REJECTED'
        ? 'danger'
        : code === 'BLOCKED'
          ? 'warning'
          : ['COMPLETED', 'CLOSED'].includes(code)
            ? 'success'
            : ['READY', 'PRODUCING'].includes(code)
              ? 'active'
              : 'pending';
    return badge;
  }
  async function orders() {
    if (!customer) return customers();
    const pending = deps.pendingApproval(customer.customerId);
    if (pending) return approvalRecovery(pending);
    currentView = 'orders';
    registrationReadbackRequired = false;
    order = undefined;
    registration = undefined;
    const g = frame('سفارش‌های مشتری');
    const toolbar = make('form');
    toolbar.noValidate = true;
    toolbar.className = 'sales-filters sales-toolbar';
    const number = inputControl('sales-order-number', 'شماره سفارش', filters.orderNumber);
    number.input.dir = 'ltr';
    number.input.maxLength = 23;
    const state = selectControl(
      'sales-order-state',
      'وضعیت',
      [['', 'همه وضعیت‌ها'], ...Object.entries(states)],
      filters.state,
    );
    const type = selectControl(
      'sales-order-type',
      'نوع کالا',
      [['', 'همه دسته‌ها'], ...Object.entries(kinds)],
      filters.itemType,
    );
    const submit = make('button', 'جست‌وجو');
    submit.type = 'submit';
    submit.className = 'secondary';
    const refresh = button(
      'تازه‌سازی',
      () => {
        orderCursor = undefined;
        return orders();
      },
      'sales-refresh',
    );
    refresh.className = 'secondary';
    toolbar.append(number.group, state.group, type.group, submit, refresh, pageSize(orders));
    toolbar.addEventListener('submit', (event) => {
      event.preventDefault();
      const exact = number.input.value.trim();
      if (exact && !/^SO-[0-9]{8,20}$/u.test(exact))
        return showIssues(
          [{ field: number.input.id, message: 'شماره سفارش را مانند SO-00000006 وارد کنید.' }],
          toolbar,
        );
      filters = {
        ...(exact ? { orderNumber: exact } : {}),
        ...(state.select.value ? { state: state.select.value } : {}),
        ...(type.select.value ? { itemType: type.select.value } : {}),
      };
      orderCursor = undefined;
      launch(orders);
    });
    body.append(
      button('سفارش جدید', () => draft(), 'sales-new-order', true),
      toolbar,
    );
    const reply = await read<Page<OrderSummary>>(
      'orders/query',
      { filters, limit: pageLimit, ...(orderCursor ? { cursor: orderCursor } : {}) },
      customer.customerId,
      g,
    );
    const rows = table(['شماره سفارش', 'وضعیت', 'تعداد اقلام', 'اقدام'], 'سفارش‌های مشتری');
    for (const item of reply.data.items) {
      const action = button(
        item.registration && item.registration.stage !== 'FINALIZED' ? 'ادامه ثبت' : 'مشاهده سفارش',
        () => openOrder(item.orderId),
      );
      action.dataset.salesOrder = item.orderId;
      action.dataset.orderNumber = item.orderNumber;
      rows.add([
        isolate(item.orderNumber ?? 'شماره ثبت نشده'),
        businessStatus(item),
        persian(String(item.itemCount)),
        action,
      ]);
    }
    if (reply.data.items.length) body.append(rows.grid);
    else body.append(make('p', 'سفارشی با این فیلتر یافت نشد.'));
    const footer = make('div');
    footer.className = 'sales-toolbar';
    paging(
      reply.data,
      async (cursor) => {
        orderCursor = cursor;
        await orders();
      },
      footer,
    );
    const legacy = make('details');
    legacy.append(
      make('summary', 'ثبت سفارش وزنی'),
      button('ثبت سفارش وزنی', () => draft(false), 'sales-new-legacy-order', true),
    );
    footer.append(legacy);
    body.append(footer);
    note('');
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
    const section = businessGroup(caption, target);
    for (const [index, item] of items.entries()) {
      const group = make('section');
      group.className = 'sales-item-summary';
      group.append(make('h4', 'قلم ' + persian(String(index + 1))));
      keyValue(group, 'دسته کالا', kinds[item.type]);
      if (item.requestedPieces) keyValue(group, 'تعداد (عدد)', item.requestedPieces, true);
      else if (item.demandedKg)
        keyValue(group, 'وزن درخواستی (کیلوگرم)', formatSalesKg(item.demandedKg), true);
      for (const dimension of dimensionsFor(item.type))
        if (item.dimensionsMm?.[dimension])
          keyValue(
            group,
            dimensionLabels[dimension] + ' (میلی‌متر)',
            item.dimensionsMm[dimension],
            true,
          );
      if (item.grade) keyValue(group, 'گرید', item.grade);
      if (item.description) {
        const description = make('div');
        description.className = 'sales-description';
        keyValue(description, 'شرح و شرایط تحویل', item.description);
        group.append(description);
      }
      if (item.deliveryInstructions && item.deliveryInstructions !== item.description)
        keyValue(group, 'شرایط تکمیلی تحویل', item.deliveryInstructions);
      section.append(group);
    }
  }
  function invoiceAction(parent: HTMLElement, value: Order) {
    if (!deps.invoice) return;
    const orderId = value.id,
      customerId = value.customerId;
    parent.append(
      button(
        'ثبت سند صورتحساب صادرشده',
        () => deps.invoice?.(orderId, customerId),
        'sales-invoice-evidence',
      ),
    );
  }
  function showCompletedOrder(value: Order, justRegistered = false) {
    if (!customer) return;
    currentView = 'order';
    order = value;
    dirty = false;
    registration = undefined;
    registrationReadbackRequired = false;
    frame(
      justRegistered ? 'سفارش با موفقیت ثبت شد' : 'جزئیات سفارش',
      undefined,
      undefined,
      value.registration?.stage === 'FINALIZED' ||
        ['CONFIRMED', 'IN_PRODUCTION'].includes(value.state)
        ? steps.length
        : undefined,
    );
    const identity = businessGroup('مشتری و سفارش');
    keyValue(identity, 'مشتری', value.customerName ?? customer.displayName);
    if (value.customerCode ?? customer.customerCode)
      keyValue(identity, 'کد مشتری', (value.customerCode ?? customer.customerCode)!, true);
    keyValue(identity, 'شماره سفارش', value.orderNumber ?? 'ثبت نشده', true);
    identity.append(businessStatus(value));
    const date = value.registeredAt ?? value.confirmedAt ?? value.review?.referredAt;
    if (date) {
      const row = make('p', 'زمان ثبت: ');
      row.append(instant(date));
      identity.append(row);
    }
    showItems(value.items);
    const supplyMethod = value.supplyMethod ?? value.registration?.supplyMethod;
    const supply = businessGroup('نحوه تأمین و مسئول پیگیری');
    keyValue(
      supply,
      'نحوه تأمین',
      supplyMethod === 'DELEGATE'
        ? 'واگذاری تصمیم به مدیر تولید'
        : supplyMethod === 'MAKE'
          ? 'ساخت در خط تولید'
          : supplyMethod === 'STOCK'
            ? 'تأمین مستقیم از انبار'
            : 'تصمیم ثبت‌شده در سوابق سفارش',
    );
    if (justRegistered && !value.planningRejection) {
      keyValue(
        supply,
        'بخش مسئول بعدی',
        supplyMethod === 'DELEGATE'
          ? 'مدیر تولید برای بررسی فنی و تصمیم تأمین'
          : supplyMethod === 'MAKE'
            ? 'برنامه‌ریزی تولید'
            : 'فروش برای پیگیری تأمین',
      );
      if (supplyMethod === 'MAKE')
        supply.append(make('p', 'سفارش در کارتابل برنامه‌ریزی تولید در دسترس است.'));
      if (supplyMethod === 'DELEGATE')
        supply.append(
          make(
            'p',
            'درخواست برای بررسی مدیر تولید ارسال شد؛ شروع ساخت به تأیید بعدی فروش نیاز دارد.',
          ),
        );
    }
    const materials = businessGroup(
      supplyMethod === 'STOCK' ? 'مواد انتخاب‌شده برای تأمین' : 'مواد پیشنهادی',
    );
    const candidates =
      value.recommendationMaterials ?? value.registration?.recommendationMaterials ?? [];
    if (!candidates.length)
      materials.append(
        make(
          'p',
          supplyMethod === 'STOCK'
            ? 'جزئیات مواد انتخاب‌شده در این نمایش ارائه نشده است.'
            : 'انتخاب ماده به برنامه‌ریزی واگذار شده است.',
        ),
      );
    for (const row of candidates) {
      const group = make('div');
      group.className = 'sales-summary-material';
      keyValue(
        group,
        'قلم',
        persian(String(value.items.findIndex((item) => item.id === row.itemId) + 1)),
      );
      keyValue(group, 'کد ماده', row.internalCode ?? row.productCode ?? 'در دسترس نیست', true);
      if (row.availableKg)
        keyValue(group, 'موجودی قابل پیشنهاد (کیلوگرم)', formatSalesKg(row.availableKg), true);
      else group.append(make('p', 'موجودی این پیشنهاد اکنون نیازمند بازبینی است.'));
      materials.append(group);
    }
    if (value.planningRejection || value.decline) {
      const rejection = businessGroup('دلیل رد سفارش');
      rejection.append(make('p', value.planningRejection?.reason ?? value.decline!.reason));
    }
    if (value.review) {
      const review = businessGroup('بررسی مدیر تولید');
      keyValue(review, 'موضوع', salesReviewCategories[value.review.category]);
      keyValue(review, 'دلیل ارجاع', value.review.reason);
      if (value.review.resolution) {
        keyValue(review, 'نتیجه', salesReviewDecisions[value.review.resolution.decision]);
        keyValue(review, 'توضیح', value.review.resolution.reason);
      } else review.append(make('p', 'در انتظار بررسی مدیر تولید'));
      if (
        !value.planningRejection &&
        value.state === 'SUBMITTED' &&
        value.review.resolution?.decision === 'FEASIBLE' &&
        value.supplyAssessmentId
      ) {
        body.append(
          button(
            'تأیید ساخت و ارسال به برنامه‌ریزی',
            () =>
              dispatch(
                salesCommandBody('ConfirmSalesOrder', value.id, {
                  assessmentId: value.supplyAssessmentId,
                }),
              ),
            'sales-confirm-reviewed-make',
            true,
          ),
        );
      }
    }
    invoiceAction(body, value);
    body.append(
      button(
        'بازگشت به فهرست سفارش‌ها',
        async () => {
          orderCursor = undefined;
          filters = {};
          await orders();
        },
        'sales-return-orders',
      ),
    );
    note('');
    updateControls();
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
    if (order.registration && order.registration.stage !== 'FINALIZED')
      return resumeRegistration(order);
    if (
      order.registration?.stage === 'FINALIZED' ||
      ['CONFIRMED', 'IN_PRODUCTION', 'DECLINED'].includes(order.state)
    )
      return showCompletedOrder(order);
    const pieceOrder = order.items.some((item) => item.requestedPieces);
    const step =
      pieceOrder && order.state === 'CONFIRMED'
        ? steps.length
        : order.state === 'DRAFT'
          ? 0
          : order.state === 'SUBMITTED' && selected?.orderId !== id
            ? 1
            : 2;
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
    invoiceAction(actions, order);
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
        make(
          'p',
          selected.mode === 'MIXED'
            ? 'تأمین به تفکیک قلم از ساخت و موجودی؛ موجودی هنگام تأیید دوباره بررسی می‌شود.'
            : selected.mode === 'MAKE'
              ? 'نیاز به تولید؛ این اقدام تولید را شروع نمی‌کند.'
              : 'از موجودی مشاهده‌شده؛ موجودی هنگام تأیید دوباره بررسی می‌شود.',
        ),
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
      ['ردیف', 'وضعیت', 'روش ثبت‌شده', 'مشاهده'],
      'همه ارزیابی‌های مجاز این سفارش؛ انتخاب خودکار آخرین ارزیابی انجام نمی‌شود',
    );
    for (const [index, item] of reply.data.items.entries())
      rows.add([
        persian(String(index + 1)),
        item.state === 'DRAFT' ? 'ارزیابی ثبت‌نشده نهایی' : 'ارزیابی ثبت‌شده',
        item.state === 'DRAFT'
          ? 'روش تأمین هنوز ثبت نشده است'
          : item.mode === 'MIXED'
            ? 'ترکیبی به تفکیک قلم'
            : item.mode === 'MAKE'
              ? 'نیاز به تولید'
              : 'از موجودی مشاهده‌شده',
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
      mixedMethods.clear();
      makeSelections.clear();
      selectedItem = '';
      stockCursor = undefined;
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
          assessment.mode === 'MIXED'
            ? 'تأمین ترکیبی به تفکیک قلم؛ شواهد موجودی تاریخی است و ساخت را شروع نمی‌کند.'
            : assessment.mode === 'MAKE'
              ? 'نیاز به تولید؛ این اقدام تولید را شروع نمی‌کند.'
              : 'از موجودی مشاهده‌شده؛ این شواهد تاریخی است و موجودی جاری نیست.',
        ),
      );
      for (const line of assessment.lineMethods ?? []) {
        const number = order.items.findIndex((item) => item.id === line.itemId) + 1;
        body.append(
          make(
            'p',
            'قلم ' +
              persian(String(number)) +
              ' · ' +
              (line.method === 'MAKE' ? 'ساخت در تولید' : 'تأمین از موجودی'),
          ),
        );
      }
      for (const selection of assessment.selections ?? []) {
        const block = make('section');
        block.append(
          make(
            'h3',
            'قلم ' +
              persian(String(order.items.findIndex((line) => line.id === selection.itemId) + 1)),
          ),
        );
        const rows = table(
          ['ردیف ماده', 'دسته ماده', 'وزن ثبت‌شده (کیلوگرم)'],
          'شواهد تاریخی غیرقابل‌ویرایش',
        );
        for (const [index, unitId] of selection.unitIds.entries()) {
          const unit = assessment.stock?.find((item) => item.unitId === unitId);
          rows.add([
            persian(String(index + 1)),
            unit?.kind ?? 'ثبت نشده',
            unit ? quantity(unit.availableKg) : 'ثبت نشده',
          ]);
        }
        block.append(rows.grid);
        body.append(block);
      }
      if (assessment.makeCandidates?.length) {
        const proposed = table(
          ['قلم', 'دسته مواد', 'وزن ثبت‌شده (کیلوگرم)'],
          'مواد اولیهٔ پیشنهادی برای بررسی برنامه‌ریزی',
        );
        for (const row of assessment.makeCandidates) {
          proposed.add([
            persian(String(order.items.findIndex((item) => item.id === row.itemId) + 1)),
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
        if (order.items.length > 1) mixedPicker();
      }
    }
    note('');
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
    const find = make('button', 'جست‌وجوی مواد');
    find.type = 'submit';
    find.id = 'sales-make-find';
    form.append(item.group, kind.group, find);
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
          row.internalCode ?? row.productCode ?? 'کد ارائه نشده',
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
        ['نوع ماده', 'کد ماده', 'قابل پیشنهاد (کیلوگرم)', 'اقدام'],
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
          row.internalCode ?? row.productCode ?? 'کد ارائه نشده',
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
    const form = make('form');
    form.className = 'sales-filters';
    form.noValidate = true;
    form.append(item.group);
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
            row.internalCode ?? row.productCode ?? 'کد ارائه نشده',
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
      const request = ++candidateRequest;
      for (const controller of controllers) controller.abort();
      controllers.clear();
      selectedItem = item.select.value;
      found.replaceChildren(make('p', 'در حال دریافت…'));
      const requestedItem = selectedItem;
      const reply = await read<Page<Candidate>>(
        'stock/query',
        {
          orderId: order.id,
          itemId: selectedItem,
          filters: {},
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
        ['کد ماده', 'نوع ماده', 'قابل تأمین (کیلوگرم)', 'انتخاب'],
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
    item.select.addEventListener('change', () => {
      stockCursor = undefined;
      selectedItem = item.select.value;
      launch(loadCandidates);
    });
    section.append(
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
  function mixedPicker() {
    if (!order || !assessment) return;
    const section = make('section');
    section.id = 'sales-mixed-picker';
    section.append(
      make('h3', 'تأمین ترکیبی به تفکیک قلم'),
      make(
        'p',
        'برای هر قلم یک روش انتخاب کنید. برای اقلام موجودی، وزن سفارش باید به کیلوگرم ثبت شده باشد و واحدهای مناسب را در بخش موجودی بالا انتخاب کنید. اقلام تعدادی فقط با روش ساخت قابل انتخاب‌اند.',
      ),
    );
    for (const [index, line] of order.items.entries()) {
      const choice = selectControl(
        'sales-mixed-method-' + index,
        'قلم ' + persian(String(index + 1)) + ' · ' + kinds[line.type],
        [
          ['', 'انتخاب روش'],
          ['MAKE', 'ساخت در تولید'],
          ['STOCK', 'تأمین از موجودی'],
        ],
        mixedMethods.get(line.id) ?? '',
      );
      choice.select.addEventListener('change', () => {
        if (choice.select.value === 'MAKE' || choice.select.value === 'STOCK')
          mixedMethods.set(line.id, choice.select.value);
        else mixedMethods.delete(line.id);
        dirty = true;
      });
      section.append(choice.group);
    }
    section.append(
      button(
        'بازبینی تأمین ترکیبی',
        () => {
          if (!order || !assessment) return;
          const lineMethods = order.items.map((line) => ({
            itemId: line.id,
            method: mixedMethods.get(line.id),
          }));
          if (
            lineMethods.some((line) => !line.method) ||
            !lineMethods.some((line) => line.method === 'MAKE') ||
            !lineMethods.some((line) => line.method === 'STOCK')
          ) {
            note(
              'برای هر قلم یک روش انتخاب کنید؛ تأمین ترکیبی باید هم قلم ساخت و هم قلم موجودی داشته باشد.',
              true,
            );
            return;
          }
          if (
            order.items.some(
              (line) =>
                mixedMethods.get(line.id) === 'STOCK' && (!line.demandedKg || line.requestedPieces),
            )
          ) {
            note(
              'تأمین از موجودی برای قلم تعدادی ممکن نیست؛ وزن سفارش آن قلم باید مستقل و به کیلوگرم ثبت شده باشد.',
              true,
            );
            return;
          }
          if (
            order.items.some(
              (line) =>
                mixedMethods.get(line.id) === 'MAKE' && (selections.get(line.id)?.size ?? 0) > 0,
            )
          ) {
            note('واحدهای انتخاب‌شده برای قلم ساخت را از بخش موجودی حذف کنید.', true);
            return;
          }
          const chosen = lineMethods
            .filter((line) => line.method === 'STOCK')
            .map((line) => ({
              itemId: line.itemId,
              unitIds: [...(selections.get(line.itemId)?.keys() ?? [])],
            }));
          if (chosen.some((line) => !line.unitIds.length)) {
            note(
              'برای هر قلم موجودی دست‌کم یک واحد مناسب انتخاب کنید؛ کافی بودن وزن در ثبت بررسی می‌شود.',
              true,
            );
            return;
          }
          confirmAction(
            'RecordFulfillmentMixed',
            assessment.id,
            { lineMethods, selections: chosen },
            'روش تأمین هر قلم و واحدهای انتخاب‌شده ثبت شوند؟ شواهد ثبت‌شده قابل ویرایش نیست.',
          );
        },
        'sales-record-mixed',
        true,
      ),
    );
    body.append(section);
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
  async function draft(useGuided = true) {
    if (!customer || deps.writeBlocked() || !canLeave()) return;
    guided = useGuided;
    resetGuidedSources();
    registration = undefined;
    guidedOrderId = crypto.randomUUID();
    guidedAssessmentId = crypto.randomUUID();
    localLines = [];
    dirty = false;
    if (guided) {
      const accepted = await registrationCommand('InitializeSalesRegistration', {
        customerId: customer.customerId,
      });
      if (!accepted) return;
      restoreRegistration(order!);
      renderRegistrationSpecifications();
    } else {
      localLines = [newLine()];
      renderDraft();
    }
  }
  function registrationLines(): RegistrationLine[] {
    return localLines
      .filter(
        (line) =>
          line.type ||
          line.description ||
          line.allowPartialShipment !== '' ||
          line.pieces?.count ||
          line.pieces?.grade ||
          line.pieces?.delivery ||
          Object.values(line.pieces?.dimensions ?? {}).some(Boolean),
      )
      .map(serializeSalesRegistrationLine);
  }
  function registrationValues(stage: RegistrationStage) {
    const grouped = new Map<string, string[]>();
    for (const { itemId, material } of proposed.values()) {
      const units = grouped.get(itemId) ?? [];
      units.push(material.unitId);
      grouped.set(itemId, units);
    }
    return {
      stage,
      lines: registrationLines(),
      recommendations: [...grouped].map(([itemId, unitIds]) => ({ itemId, unitIds })),
      supplyMethod: registrationSupply,
    };
  }
  function restoreRegistration(value: Order) {
    order = value;
    registrationReadbackRequired = false;
    registration = value.registration;
    guidedOrderId = value.id;
    guided = true;
    if (!registration) return;
    registrationSupply = registration.supplyMethod;
    localLines = registration.lines.map((line) => ({
      id: line.id,
      type: line.type ?? '',
      description: line.description ?? '',
      demandedKg: '',
      allowPartialShipment:
        line.allowPartialShipment === undefined ? '' : String(line.allowPartialShipment),
      pieces: {
        count: line.requestedPieces ?? '',
        dimensions: { ...line.dimensionsMm },
        grade: line.grade ?? '',
        delivery: line.deliveryInstructions ?? '',
      },
    }));
    proposed.clear();
    const materials = value.recommendationMaterials ?? registration.recommendationMaterials ?? [];
    for (const recommendation of registration.recommendations)
      for (const unitId of recommendation.unitIds) {
        const found = materials.find(
          (row) => row.unitId === unitId && row.itemId === recommendation.itemId,
        );
        const material = found
          ? ({
              ...found,
              unitId,
              kind: found.kind ?? '',
              internalCode: found.internalCode ?? null,
              availableKg: found.availableKg ?? '',
              state: found.state ?? 'UNKNOWN',
            } as Candidate)
          : undefined;
        proposed.set(recommendation.itemId + ':' + unitId, {
          itemId: recommendation.itemId,
          material: material ?? {
            unitId,
            kind: '',
            state: 'UNKNOWN',
            internalCode: null,
            availableKg: '',
          },
        });
      }
    if (!localLines.length) localLines = [newLine()];
    dirty = false;
    lastSavedValues =
      registration.stage === 'FINALIZED'
        ? ''
        : JSON.stringify(registrationValues(registration.stage));
  }
  async function registrationCommand(command: Command, payload: object) {
    if (!customer || !active || writing || registrationReadbackRequired || deps.writeBlocked())
      return false;
    const g = generation;
    const scope = customer.customerId;
    writing = true;
    updateControls();
    try {
      const serialized = salesCommandBody(command, guidedOrderId, payload);
      const result = await deps.command(serialized, scope);
      if (!owns(g) || customer?.customerId !== scope) throw new StaleSales();
      if (result !== 'accepted') {
        if (result === 'uncertain') approvalRecovery(deps.pendingApproval(scope) ?? serialized);
        else
          note(
            'ذخیره انجام نشد. اطلاعات فرم حفظ شده است؛ نتیجه و شرایط سفارش را بررسی کنید.',
            true,
          );
        return false;
      }
      if (command === 'DiscardSalesRegistration') return true;
      try {
        const reply = await read<Order>('orders/detail', { orderId: guidedOrderId }, scope, g);
        order = reply.data;
        registration = order.registration;
        for (const fresh of order.recommendationMaterials ??
          order.registration?.recommendationMaterials ??
          []) {
          const current = proposed.get(fresh.itemId + ':' + fresh.unitId);
          if (current)
            current.material = {
              ...current.material,
              ...fresh,
              unitId: fresh.unitId,
              kind: fresh.kind ?? current.material.kind,
              state: fresh.state ?? 'UNKNOWN',
              internalCode: fresh.internalCode ?? current.material.internalCode,
              availableKg: fresh.eligible === false ? '' : (fresh.availableKg ?? ''),
            };
        }
        return true;
      } catch (error) {
        if (error instanceof StaleSales) throw error;
        showRegistrationReadback(command, scope);
        return false;
      }
    } finally {
      if (owns(g)) {
        writing = false;
        updateControls();
      }
    }
  }
  function showRegistrationReadback(command: Command, scope: string) {
    registrationReadbackRequired = true;
    note('ثبت انجام شد، اما دریافت وضعیت کامل نشد. وضعیت همین سفارش را دوباره دریافت کنید.', true);
    const retry = button(
      'دریافت وضعیت سفارش',
      async () => {
        retry.disabled = true;
        try {
          const reply = await read<Order>(
            'orders/detail',
            { orderId: guidedOrderId },
            scope,
            generation,
          );
          registrationReadbackRequired = false;
          if (reply.data.registration?.stage === 'FINALIZED')
            showCompletedOrder(reply.data, command === 'FinalizeSalesRegistration');
          else await resumeRegistration(reply.data);
        } catch (error) {
          if (error instanceof StaleSales) return;
          showRegistrationReadback(command, scope);
        }
      },
      'sales-registration-readback',
    );
    retry.className = 'secondary';
    status.append(retry);
    updateControls();
  }
  function saveRegistration(stage: RegistrationStage) {
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    const expectedGeneration = generation;
    const expectedOrder = guidedOrderId;
    const expectedCustomer = customer?.customerId;
    const save = async () => {
      if (
        !registration ||
        !customer ||
        !owns(expectedGeneration) ||
        guidedOrderId !== expectedOrder ||
        customer.customerId !== expectedCustomer ||
        deps.writeBlocked()
      )
        return false;
      const values = registrationValues(stage);
      const fingerprint = JSON.stringify(values);
      if (fingerprint === lastSavedValues && !dirty) return true;
      const accepted = await registrationCommand('SaveSalesRegistration', {
        expectedRevision: registration.revision,
        ...values,
      });
      if (!accepted) return false;
      lastSavedValues = fingerprint;
      dirty = JSON.stringify(registrationValues(stage)) !== fingerprint;
      if (!dirty) note('پیش‌نویس ذخیره شد.');
      return !dirty;
    };
    const pending = saveQueue.catch(() => false).then(save);
    saveQueue = pending;
    return pending;
  }
  function scheduleRegistrationSave(stage: RegistrationStage) {
    dirty = true;
    note('تغییرات در حال ذخیره…');
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = undefined;
      launch(() => saveRegistration(stage).then(() => {}));
    }, 500);
  }
  async function resumeRegistration(value: Order) {
    restoreRegistration(value);
    if (registration?.stage === 'SUPPLY') await guidedMaterials();
    else if (registration?.stage === 'REVIEW') guidedReview();
    else renderRegistrationSpecifications();
  }
  function keyValue(target: HTMLElement, label: string, value: string, exact = false) {
    const row = make('dl');
    row.className = 'sales-key-value';
    const definition = make('dd');
    definition.append(exact ? isolate(value) : value);
    row.append(make('dt', label), definition);
    target.append(row);
  }
  function businessGroup(title: string, target = body) {
    const section = make('section');
    section.className = 'sales-business-card';
    section.append(make('h3', title));
    target.append(section);
    return section;
  }
  function renderRegistrationSpecifications() {
    if (!customer || !registration) return;
    currentView = 'draft';
    frame(
      'مشتری و مشخصات سفارش',
      async () => {
        if (await saveRegistration('SPECIFICATIONS')) {
          if (!registrationLines().length && registration) {
            if (
              !(await registrationCommand('DiscardSalesRegistration', {
                expectedRevision: registration.revision,
              }))
            )
              return;
          }
          dirty = false;
          await orders();
        }
      },
      undefined,
      0,
    );
    const form = make('form');
    form.noValidate = true;
    form.className = 'sales-registration-form';
    localLines.forEach((line, index) => {
      const group = make('fieldset');
      group.append(make('legend', 'قلم ' + persian(String(index + 1))));
      const prefix = 'sales-line-' + line.id;
      const classification = make('div');
      classification.className = 'sales-line-fields';
      const category = inputControl(
        prefix + '-type',
        'دسته کالا',
        kinds[line.type as SalesType] ?? line.type,
      );
      category.input.setAttribute('list', prefix + '-categories');
      category.input.autocomplete = 'off';
      const options = make('datalist');
      options.id = prefix + '-categories';
      for (const label of Object.values(kinds)) {
        const option = make('option');
        option.value = label;
        options.append(option);
      }
      const count = inputControl(prefix + '-pieces', 'تعداد (عدد)', line.pieces!.count);
      count.input.dir = 'ltr';
      count.input.inputMode = 'numeric';
      const dimensions = make('div');
      dimensions.className = 'sales-line-fields';
      const changed = () => scheduleRegistrationSave('SPECIFICATIONS');
      const drawDimensions = () => {
        dimensions.replaceChildren();
        for (const name of dimensionsFor(line.type)) {
          const field = inputControl(
            prefix + '-' + name,
            dimensionLabels[name] +
              ' (میلی‌متر)' +
              (requiredDimension(line.type, name) ? ' *' : ''),
            line.pieces!.dimensions[name],
          );
          field.input.dir = 'ltr';
          field.input.inputMode = 'decimal';
          field.input.addEventListener('input', () => {
            line.pieces!.dimensions[name] = field.input.value;
            changed();
          });
          field.input.addEventListener('blur', () =>
            launch(() => saveRegistration('SPECIFICATIONS').then(() => {})),
          );
          dimensions.append(field.group);
        }
      };
      const setCategory = () => {
        const typed = category.input.value.trim();
        const match = Object.entries(kinds).find(
          ([code, label]) => label === typed || code === typed.toUpperCase(),
        );
        const next = match?.[0] ?? '';
        if (next !== line.type) {
          line.type = next;
          line.pieces!.dimensions = Object.fromEntries(
            Object.entries(line.pieces!.dimensions).filter(([key]) =>
              dimensionsFor(next).includes(key as Dimension),
            ),
          );
          drawDimensions();
        }
        changed();
      };
      category.input.addEventListener('input', setCategory);
      category.input.addEventListener('change', setCategory);
      count.input.addEventListener('input', () => {
        line.pieces!.count = count.input.value;
        changed();
      });
      const grade = inputControl(prefix + '-grade', 'گرید / نوع ماده', line.pieces!.grade);
      grade.input.addEventListener('input', () => {
        line.pieces!.grade = grade.input.value;
        changed();
      });
      const descriptionLabel = make('label', 'شرح فنی، مشخصات تکمیلی و شرایط تحویل');
      descriptionLabel.htmlFor = prefix + '-description';
      const description = make('textarea');
      description.id = prefix + '-description';
      description.rows = 2;
      description.dir = 'auto';
      description.value = line.description;
      description.addEventListener('input', () => {
        line.description = description.value;
        changed();
      });
      descriptionLabel.append(description);
      const delivery = make('details');
      delivery.className = 'sales-delivery-policy';
      delivery.append(make('summary', 'شرایط تحویل'));
      const partial = selectControl(
        prefix + '-partial',
        'نحوه تحویل سفارش',
        [
          ['', 'انتخاب کنید'],
          ['false', 'تحویل یک‌مرحله‌ای'],
          ['true', 'تحویل در چند مرحله مجاز است'],
        ],
        line.allowPartialShipment,
      );
      partial.select.addEventListener('change', () => {
        line.allowPartialShipment = partial.select.value;
        changed();
      });
      delivery.append(partial.group);
      classification.append(category.group, options, count.group, grade.group);
      group.append(classification, dimensions, descriptionLabel, delivery);
      drawDimensions();
      for (const field of [category.input, count.input, grade.input, description, partial.select])
        field.addEventListener('blur', () =>
          launch(() => saveRegistration('SPECIFICATIONS').then(() => {})),
        );
      if (localLines.length > 1) {
        const remove = button('حذف قلم', async () => {
          localLines = localLines.filter((row) => row.id !== line.id);
          for (const [unit, row] of proposed) if (row.itemId === line.id) proposed.delete(unit);
          dirty = true;
          if (await saveRegistration('SPECIFICATIONS')) renderRegistrationSpecifications();
        });
        remove.className = 'secondary';
        group.append(remove);
      }
      form.append(group);
    });
    const actions = make('div');
    actions.className = 'sales-toolbar';
    const add = button(
      'افزودن قلم',
      async () => {
        if (localLines.length >= 8) return;
        localLines.push(newLine());
        dirty = true;
        if (await saveRegistration('SPECIFICATIONS')) renderRegistrationSpecifications();
      },
      'sales-add-line',
    );
    add.className = 'secondary';
    add.disabled = localLines.length >= 8;
    const save = button(
      'ذخیره پیش‌نویس',
      () => saveRegistration('SPECIFICATIONS').then(() => {}),
      'sales-save-registration',
      true,
    );
    save.className = 'secondary';
    const next = make('button', 'بررسی موجودی و نحوه تأمین');
    next.id = 'sales-to-materials';
    next.type = 'submit';
    next.dataset.salesWrite = 'true';
    actions.append(add, save, next);
    const empty = registrationLines().length === 0;
    if (empty) {
      const discard = button(
        'حذف پیش‌نویس خالی',
        async () => {
          if (!registration) return;
          if (
            await registrationCommand('DiscardSalesRegistration', {
              expectedRevision: registration.revision,
            })
          ) {
            dirty = false;
            await orders();
          }
        },
        'sales-discard-registration',
        true,
      );
      discard.className = 'secondary';
      actions.append(discard);
    }
    form.append(actions);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const issues = salesDraftIssues(localLines);
      if (issues.length) {
        for (const panel of form.querySelectorAll<HTMLDetailsElement>('.sales-delivery-policy'))
          panel.open = true;
        showIssues(issues, form);
        return;
      }
      launch(async () => {
        if (await saveRegistration('SUPPLY')) await guidedMaterials();
      });
    });
    body.append(form);
    note('');
    updateControls();
  }
  function renderDraft() {
    if (!customer) return;
    if (guided && registration) return renderRegistrationSpecifications();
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
  async function guidedMaterials() {
    if (!customer || !registration) return;
    currentView = 'draft';
    const scope = customer.customerId;
    const g = frame(
      'بررسی موجودی و نحوه تأمین',
      async () => {
        if (await saveRegistration('SPECIFICATIONS')) renderRegistrationSpecifications();
      },
      undefined,
      1,
    );
    const supply = businessGroup('نحوه تأمین سفارش');
    const method = selectControl(
      'sales-supply-method',
      'نحوه تأمین',
      [
        ['MAKE', 'ساخت در خط تولید'],
        ['DELEGATE', 'واگذاری تصمیم به مدیر تولید'],
        ['STOCK', 'تأمین مستقیم از انبار'],
      ],
      registrationSupply,
    );
    const stock = [...method.select.options].find((option) => option.value === 'STOCK');
    if (stock) stock.disabled = true;
    method.select.addEventListener('change', () => {
      registrationSupply = method.select.value as Registration['supplyMethod'];
      scheduleRegistrationSave('SUPPLY');
    });
    supply.append(
      method.group,
      make('p', 'تأمین مستقیم اقلام تعدادی تا تأیید معیار تطبیق ابعاد و تعداد در دسترس نیست.'),
      make('p', 'روش تأمین برای کل سفارش یکسان است؛ سفارش با روش‌های متفاوت را جدا ثبت کنید.'),
    );
    const toolbar = make('form');
    toolbar.noValidate = true;
    toolbar.className = 'sales-filters sales-toolbar';
    const item = selectControl(
      'sales-material-item',
      'قلم سفارش',
      localLines.map((line, index) => [
        line.id,
        'قلم ' + persian(String(index + 1)) + ' · ' + kinds[line.type as SalesType],
      ]),
      localLines.some((line) => line.id === materialItemId) ? materialItemId : localLines[0]!.id,
    );
    materialItemId = item.select.value;
    const code = inputControl('sales-material-code', 'نام ماده یا کد داخلی', '');
    code.input.dir = 'ltr';
    code.input.type = 'search';
    const find = make('button', 'جست‌وجو');
    find.type = 'submit';
    find.id = 'sales-material-find';
    find.className = 'secondary';
    const advanced = make('details');
    advanced.append(make('summary', 'فیلترهای پیشرفته'));
    const filterFields = make('div');
    filterFields.className = 'sales-line-fields';
    const source = selectControl(
      'sales-material-kind',
      'دسته ماده',
      [['', 'مواد مرتبط با قلم'], ...Object.entries(kinds)],
      '',
    );
    const width = inputControl('sales-material-width', 'عرض (میلی‌متر)');
    const thickness = inputControl('sales-material-thickness', 'ضخامت (میلی‌متر)');
    const length = inputControl('sales-material-length', 'طول (میلی‌متر)');
    const grade = inputControl('sales-material-grade', 'گرید');
    for (const field of [width, thickness, length]) {
      field.input.dir = 'ltr';
      field.input.inputMode = 'decimal';
    }
    filterFields.append(source.group, width.group, thickness.group, length.group, grade.group);
    advanced.append(filterFields);
    toolbar.append(item.group, code.group, find, advanced);
    body.append(toolbar);
    const specifications = businessGroup('مشخصات قلم');
    const results = businessGroup('موجودی قابل پیشنهاد');
    const picked = businessGroup('مواد پیشنهادی این قلم');
    let searchSequence = 0;
    const showPicked = () => {
      picked.replaceChildren(make('h3', 'مواد پیشنهادی این قلم'));
      const rows = [...proposed.values()].filter((row) => row.itemId === materialItemId);
      if (!rows.length)
        picked.append(make('p', 'ماده‌ای پیشنهاد نشده است؛ انتخاب ماده با برنامه‌ریزی خواهد بود.'));
      for (const row of rows) {
        const entry = make('div');
        entry.className = 'sales-picked-material';
        entry.append(
          make('strong', row.material.internalCode ?? row.material.productCode ?? 'ماده ثبت‌شده'),
          make('span', kinds[row.material.kind as SalesType] ?? 'نیازمند بازبینی موجودی'),
        );
        if (row.material.availableKg)
          keyValue(entry, 'موجودی قابل پیشنهاد (کیلوگرم)', formatSalesKg(row.material.availableKg));
        else entry.append(make('p', 'موجودی این پیشنهاد باید دوباره بررسی شود.'));
        const remove = button('حذف پیشنهاد', async () => {
          proposed.delete(row.itemId + ':' + row.material.unitId);
          dirty = true;
          showPicked();
          await saveRegistration('SUPPLY');
        });
        remove.className = 'secondary';
        remove.dataset.removeRecommendation = row.material.unitId;
        entry.append(remove);
        picked.append(entry);
      }
    };
    const showSpecifications = () => {
      const line = localLines.find((line) => line.id === materialItemId)!;
      specifications.replaceChildren(
        make('h3', 'مشخصات قلم ' + persian(String(localLines.indexOf(line) + 1))),
      );
      keyValue(specifications, 'دسته کالا', kinds[line.type as SalesType]);
      keyValue(specifications, 'تعداد (عدد)', line.pieces!.count, true);
      for (const dimension of dimensionsFor(line.type))
        if (line.pieces!.dimensions[dimension])
          keyValue(
            specifications,
            dimensionLabels[dimension] + ' (میلی‌متر)',
            line.pieces!.dimensions[dimension],
            true,
          );
      if (line.pieces!.grade) keyValue(specifications, 'گرید', line.pieces!.grade);
    };
    const search = async (onlyKind?: string, cursor?: string) => {
      const ticket = ++searchSequence;
      const lineId = materialItemId;
      const line = localLines.find((line) => line.id === lineId)!;
      const relevant = source.select.value
        ? [source.select.value]
        : [...new Set([line.type, ...(line.type === 'SHEET' ? ['COIL'] : [])])];
      results.replaceChildren(
        make('h3', 'موجودی قابل پیشنهاد'),
        make('p', 'در حال دریافت موجودی…'),
      );
      try {
        const replies = await Promise.all(
          (onlyKind ? [onlyKind] : relevant).map(async (kind) => {
            const filters: Record<string, string> = { sourceKind: kind };
            if (code.input.value.trim()) filters.search = code.input.value.trim();
            for (const [name, field] of [
              ['widthM', width],
              ['thicknessMm', thickness],
              ['lengthM', length],
              ['grade', grade],
            ] as const) {
              const value = field.input.value.trim();
              if (value)
                filters[name] =
                  name === 'widthM' || name === 'lengthM' ? millimetresToMetres(value) : value;
            }
            return {
              kind,
              reply: await read<Page<Candidate>>(
                'materials/query',
                { filters, limit: 25, ...(cursor ? { cursor } : {}) },
                scope,
                g,
              ),
            };
          }),
        );
        if (!owns(g) || ticket !== searchSequence || lineId !== materialItemId) return;
        results.replaceChildren(make('h3', 'موجودی قابل پیشنهاد'));
        const rows = table(
          [
            'ماده',
            'کد داخلی',
            'دسته',
            'مشخصات (میلی‌متر)',
            'موجودی فعلی',
            'قابل پیشنهاد',
            'واحد',
            'انتخاب',
          ],
          'مواد مرتبط با قلم',
        );
        const seen = new Set<string>();
        for (const { reply } of replies)
          for (const material of reply.data.items) {
            if (seen.has(material.unitId)) continue;
            seen.add(material.unitId);
            const prior = proposed.get(lineId + ':' + material.unitId);
            if (prior) prior.material = material;
            const spec = make('div');
            for (const [label, value] of [
              ['عرض', material.widthM && salesMetresToMillimetres(material.widthM)],
              ['ضخامت', material.thicknessMm],
              ['طول', material.lengthM && salesMetresToMillimetres(material.lengthM)],
              ['گرید', material.grade],
            ])
              if (value) keyValue(spec, label!, value, true);
            const choose = button('پیشنهاد برای این قلم', async () => {
              if (ticket !== searchSequence || materialItemId !== lineId) return;
              const existing = proposed.get(lineId + ':' + material.unitId);
              if (existing) {
                note(
                  existing.itemId === lineId
                    ? 'این ماده در پیشنهادهای همین قلم است.'
                    : 'این ماده برای قلم دیگری پیشنهاد شده است. ابتدا آن پیشنهاد را حذف کنید.',
                  true,
                );
                return;
              }
              if (proposed.size >= 16) {
                note('حداکثر ۱۶ ماده را در هر سفارش پیشنهاد کنید.', true);
                return;
              }
              proposed.set(lineId + ':' + material.unitId, { itemId: lineId, material });
              dirty = true;
              showPicked();
              await saveRegistration('SUPPLY');
            });
            choose.dataset.makeUnit = material.unitId;
            choose.className = 'secondary';
            rows.add([
              material.materialName ??
                material.productCode ??
                kinds[material.kind as SalesType] ??
                'ماده موجودی',
              isolate(material.internalCode ?? 'ثبت نشده'),
              kinds[material.kind as SalesType] ?? material.kind,
              spec,
              quantity(material.onHandKg ?? material.availableKg),
              quantity(material.availableKg),
              'کیلوگرم',
              choose,
            ]);
          }
        if (seen.size) results.append(rows.grid);
        else
          results.append(
            make(
              'p',
              code.input.value.trim() ||
                source.select.value ||
                [width, thickness, length, grade].some((field) => field.input.value.trim())
                ? 'ماده‌ای مطابق فیلترها یافت نشد. فیلترها را تغییر دهید.'
                : 'در دسته‌های مرتبط، موجودی آزاد قابل پیشنهاد وجود ندارد. می‌توانید بدون پیشنهاد ادامه دهید.',
            ),
          );
        results.append(
          make(
            'p',
            'ارتباط دستهٔ ماده به‌معنای تأیید سازگاری فنی نیست؛ انتخاب نهایی و موجودی در برنامه‌ریزی بررسی می‌شوند.',
          ),
        );
        for (const { kind, reply } of replies)
          if (reply.data.nextCursor) {
            const more = button('مواد بیشتر · ' + (kinds[kind as SalesType] ?? kind), () =>
              search(kind, reply.data.nextCursor!),
            );
            more.className = 'secondary';
            results.append(more);
          }
        showPicked();
        note('');
      } catch (error) {
        if (!owns(g) || ticket !== searchSequence || error instanceof StaleSales) return;
        results.replaceChildren(make('h3', 'موجودی قابل پیشنهاد'));
        const failure = make(
          'p',
          deps.readError?.(error) ?? 'دریافت موجودی انجام نشد؛ خالی بودن انبار تأیید نشده است.',
        );
        failure.setAttribute('role', 'alert');
        failure.className = 'sales-error';
        const retry = button('تلاش دوباره', () => search(), 'sales-material-retry');
        retry.className = 'secondary';
        results.append(failure, retry);
      }
    };
    item.select.addEventListener('change', () => {
      materialItemId = item.select.value;
      showSpecifications();
      showPicked();
      launch(() => search());
    });
    toolbar.addEventListener('submit', (event) => {
      event.preventDefault();
      const issues = [width, thickness, length]
        .filter((field) => field.input.value.trim() && !decimalDimension(field.input.value.trim()))
        .map((field) => ({
          field: field.input.id,
          message: 'اندازه مثبت را با رقم لاتین وارد کنید.',
        }));
      if (issues.length) {
        advanced.open = true;
        showIssues(issues, toolbar);
        return;
      }
      launch(() => search());
    });
    const actions = make('div');
    actions.className = 'sales-toolbar';
    const save = button(
      'ذخیره پیش‌نویس',
      () => saveRegistration('SUPPLY').then(() => {}),
      'sales-save-registration',
      true,
    );
    save.className = 'secondary';
    actions.append(
      save,
      button(
        'بازبینی و ثبت نهایی',
        async () => {
          if (await saveRegistration('REVIEW')) guidedReview();
        },
        'sales-to-review',
        true,
      ),
    );
    body.append(actions);
    showSpecifications();
    showPicked();
    updateControls();
    await search();
  }
  function materialSummary(
    target: HTMLElement,
    materials: { itemId: string; material: Candidate }[],
  ) {
    if (!materials.length) {
      target.append(make('p', 'انتخاب مواد به برنامه‌ریزی واگذار شده است.'));
      return;
    }
    for (const row of materials) {
      const group = make('div');
      group.className = 'sales-summary-material';
      keyValue(
        group,
        'قلم',
        persian(String(localLines.findIndex((line) => line.id === row.itemId) + 1)),
      );
      keyValue(
        group,
        'کد ماده',
        row.material.internalCode ?? row.material.productCode ?? 'در دسترس نیست',
        true,
      );
      if (row.material.availableKg)
        keyValue(
          group,
          'موجودی قابل پیشنهاد (کیلوگرم)',
          formatSalesKg(row.material.availableKg),
          true,
        );
      else group.append(make('p', 'موجودی باید دوباره بررسی شود.'));
      target.append(group);
    }
  }
  function guidedReview() {
    if (!customer || !registration) return;
    currentView = 'draft';
    frame(
      'بازبینی و ثبت نهایی',
      async () => {
        if (await saveRegistration('SUPPLY')) await guidedMaterials();
      },
      undefined,
      2,
    );
    const identity = businessGroup('مشتری و سفارش');
    keyValue(identity, 'مشتری', customer.displayName);
    if (customer.customerCode) keyValue(identity, 'کد مشتری', customer.customerCode, true);
    keyValue(identity, 'شماره سفارش', order!.orderNumber!, true);
    showItems(guidedItems());
    const supply = businessGroup('نحوه تأمین');
    keyValue(
      supply,
      'روش',
      registrationSupply === 'DELEGATE'
        ? 'واگذاری تصمیم به مدیر تولید'
        : registrationSupply === 'STOCK'
          ? 'تأمین مستقیم از انبار'
          : 'ساخت در خط تولید',
    );
    const materials = businessGroup('مواد پیشنهادی');
    materialSummary(materials, [...proposed.values()]);
    body.append(
      button(
        registrationSupply === 'DELEGATE'
          ? 'ثبت نهایی و ارسال برای بررسی مدیر تولید'
          : 'ثبت نهایی و ارسال به تولید',
        async () => {
          if (!registration) return;
          guidedAssessmentId ||= crypto.randomUUID();
          if (
            await registrationCommand('FinalizeSalesRegistration', {
              expectedRevision: registration.revision,
              assessmentId: guidedAssessmentId,
            })
          ) {
            dirty = false;
            localLines = [];
            registration = undefined;
            showCompletedOrder(order!, true);
          }
        },
        'sales-approve-order',
        true,
      ),
    );
    note('');
  }
  function approvalRecovery(serialized: string) {
    const input = JSON.parse(serialized) as { target: { id: string }; payload: { items?: Item[] } };
    currentView = 'draft';
    frame('پیگیری ثبت سفارش');
    note('نتیجه این ثبت هنوز قطعی نیست. همان درخواست را از پیگیری عملیات ادامه دهید.', true);
    const recovery = make('a', 'پیگیری همین درخواست');
    recovery.href = '#recover';
    recovery.addEventListener('click', () => document.getElementById('recover')?.focus());
    body.append(recovery);
    if (input.payload.items) showItems(input.payload.items);
  }
  function restoreRejectedApproval(serialized: string) {
    const command = (JSON.parse(serialized) as { command: string }).command;
    if (command.endsWith('SalesRegistration')) {
      const failed = JSON.parse(serialized) as {
        target: { id: string };
        payload: Partial<Registration> & { expectedRevision?: number };
      };
      if (command === 'InitializeSalesRegistration') {
        dirty = false;
        launch(async () => {
          await orders();
          note('شروع ثبت سفارش انجام نشد؛ اطلاعات موجود تغییری نکرده است.', true);
        });
        return;
      }
      launch(async () => {
        if (!customer) return;
        const reply = await read<Order>(
          'orders/detail',
          { orderId: failed.target.id },
          customer.customerId,
          generation,
        );
        const value = reply.data;
        if (value.registration?.stage === 'FINALIZED' || !value.registration) {
          showCompletedOrder(value);
          note('سفارش در وضعیت قطعی نمایش داده می‌شود؛ درخواست قبلی ثبت نشد.', true);
          return;
        }
        if (
          command === 'SaveSalesRegistration' &&
          Array.isArray(failed.payload.lines) &&
          Array.isArray(failed.payload.recommendations) &&
          Number.isSafeInteger(failed.payload.expectedRevision)
        ) {
          // Preserve the rejected input and original revision. In particular a concurrency
          // rejection must not silently rebase old edits onto another writer's newer draft.
          value.registration = {
            ...value.registration,
            lines: failed.payload.lines,
            recommendations: failed.payload.recommendations,
            supplyMethod: failed.payload.supplyMethod ?? value.registration.supplyMethod,
            revision: failed.payload.expectedRevision!,
          };
        }
        await resumeRegistration(value);
        dirty = command === 'SaveSalesRegistration';
        note(
          'ثبت قبلی انجام نشد. اطلاعات واردشده حفظ شده‌اند؛ برای کنارگذاشتن ویرایش‌ها، نسخهٔ ذخیره‌شده را از فهرست دوباره باز کنید.',
          true,
        );
      });
      return;
    }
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
      if (!proposed.has(itemId + ':' + unitId))
        proposed.set(itemId + ':' + unitId, {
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
      input.command === 'DraftSalesOrder' ? 0 : input.command === 'ConfirmSalesOrder' ? 2 : 1,
    );
    if (items) showItems(items);
    else if (order) showItems(order.items);
    body.append(
      make('p', label),
      make('p', 'مشخصات سفارش و تصمیم تأمین را بازبینی کنید.'),
      technical(input.target.id, 'شناسهٔ فنی مقصد'),
    );
    warnings();
    const evidence = input.command === 'ConfirmSalesOrder' ? selected : assessment;
    if (input.command === 'ConfirmSalesOrder' && evidence) {
      body.append(
        make(
          'p',
          evidence.mode === 'MIXED'
            ? 'تأمین ترکیبی به تفکیک قلم؛ موجودی هنگام تأیید دوباره بررسی می‌شود.'
            : evidence.mode === 'MAKE'
              ? 'نیاز به تولید؛ این اقدام تولید را شروع نمی‌کند.'
              : 'از موجودی مشاهده‌شده؛ هنگام تأیید دوباره بررسی می‌شود.',
        ),
      );
      for (const row of evidence.stock ?? []) body.append(quantity(row.availableKg));
    }
    if (input.command === 'RecordFulfillmentMixed') {
      for (const [index, line] of (order?.items ?? []).entries())
        body.append(
          make(
            'p',
            'قلم ' +
              persian(String(index + 1)) +
              ' · ' +
              (mixedMethods.get(line.id) === 'MAKE' ? 'ساخت در تولید' : 'تأمین از موجودی'),
          ),
        );
    }
    if (input.command === 'RecordFulfillmentStock' || input.command === 'RecordFulfillmentMixed')
      for (const [itemId, units] of selections) {
        body.append(
          make(
            'p',
            'قلم ' +
              persian(String((order?.items.findIndex((item) => item.id === itemId) ?? -1) + 1)),
          ),
        );
        for (const unit of units.values())
          body.append(
            unit.internalCode ?? unit.productCode ?? 'کد ارائه نشده',
            quantity(unit.availableKg),
          );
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
      command: Command;
      target: { kind: string; id: string };
      payload: { customerId?: string; customerCode?: string; displayName?: string };
    };
    if (input.command.endsWith('SalesRegistration') && customer) {
      writing = false;
      dirty = false;
      if (input.command === 'DiscardSalesRegistration') return orders();
      const reply = await read<Order>(
        'orders/detail',
        { orderId: input.target.id },
        customer.customerId,
        generation,
      );
      if (input.command === 'FinalizeSalesRegistration')
        return showCompletedOrder(reply.data, true);
      return resumeRegistration(reply.data);
    }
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
      mixedMethods.clear();
      makeSelections.clear();
      writing = false;
      if (!returnToDraftAfterCustomer) guided = true;
      if (!returnToDraftAfterCustomer || !localLines.length) localLines = [newLine()];
      returnToDraftAfterCustomer = false;
      dirty = false;
      await orders();
      note('مشتری جدید ذخیره شد.');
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
    if (currentView === 'draft' && (registration || registrationReadbackRequired))
      for (const field of deps.root.querySelectorAll<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >('input,select,textarea'))
        field.disabled = writing || registrationReadbackRequired || deps.writeBlocked();
    for (const control of deps.root.querySelectorAll<HTMLButtonElement>('[data-sales-write]'))
      control.disabled = writing || registrationReadbackRequired || deps.writeBlocked();
  }
  function clear() {
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = undefined;
    registrationReadbackRequired = false;
    registration = undefined;
    lastSavedValues = '';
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
    mixedMethods.clear();
    makeSelections.clear();
    deps.root.replaceChildren();
  }
  return {
    show() {
      active = true;
      launch(() => (customer ? orders() : customers()));
    },
    hide() {
      if (autoSaveTimer) clearTimeout(autoSaveTimer);
      active = false;
      invalidate();
      deps.root.replaceChildren();
    },
    clear,
    canLeave,
    hasUnsavedDraft: () =>
      active &&
      currentView === 'draft' &&
      (dirty || writing) &&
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
