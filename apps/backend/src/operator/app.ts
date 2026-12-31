import { createExecution, validExecutionBody } from './execution.js';
import { createCoilConversion } from './coil-conversion.js';
import { createDesktopWorkspace } from './desktop-workspace.js';
import { attachJalaliPicker } from './jalali-picker.js';
import {
  openExecutionIntent,
  sealExecutionIntent,
  executionPendingSlot,
  type ExecutionIntent,
} from './execution-intent.js';
import { createProduction, planningActionLabel } from './production.js';
import {
  openProductionIntent,
  sealProductionIntent,
  productionPendingSlot,
  type ProductionIntent,
} from './production-intent.js';
import { createShipping } from './shipping.js';
import {
  openShippingIntent,
  sealShippingIntent,
  shippingPendingSlot,
  type ShippingIntent,
} from './shipping-intent.js';
import {
  commandBody,
  linePayload,
  openIntent,
  pendingSlot,
  sealIntent,
  type Intent,
} from './intent.js';
import { textValue } from './display.js';
import { createReceiving } from './receiving.js';
import { createInventory } from './inventory.js';
import { createFinalWeighing } from './final-weighing.js';
import { createGenealogy, type TraceSeed, type TraceRole } from './genealogy.js';
import { createSales } from './sales.js';
import { createPasswordChange } from './administration.js';
import { createAdministratorPortal } from './administrator-portal.js';
import { createPurchaseEvidence } from './purchase-evidence.js';
import { createInvoiceEvidence } from './invoice-evidence.js';
import { createReservation } from './reservation.js';
import {
  openReservationIntent,
  sealReservationIntent,
  reservationPendingSlot,
  type ReservationIntent,
} from './reservation-intent.js';
import {
  openSalesIntent,
  salesCommandFits,
  sealSalesIntent,
  salesPendingSlot,
  type SalesIntent,
} from './sales-intent.js';

type Role =
  'ACT-PROC' | 'ACT-WH' | 'ACT-SALES' | 'ACT-SHIP' | 'ACT-PLAN' | 'ACT-OP' | 'ACT-SEC' | 'ACT-FIN';
type Kind = 'MATERIAL_TYPE' | 'QUALITY_GRADE' | 'COLOR';
interface Self {
  accountId: string;
  personId: string;
  username: string;
  expiresAt: string;
  passwordChangeRequired?: boolean;
  grants: { actorRole: Role }[];
  browser: {
    csrf: string;
    installationId: string;
    authorityScopeId: string;
    hasCustomerSales?: boolean;
    hasCustomerShipping?: boolean;
    hasCustomerPlanning?: boolean;
    hasCustomerExecution?: boolean;
    executionStations?: readonly string[];
    traceScopes?: readonly { actorRole: TraceRole; customerId: string }[];
    traceScopesHasMore?: boolean;
    recoveryKey?: string;
    receivingLocation?: { id: string; label: string };
  };
}
interface Option {
  optionId: string;
  catalogue: Kind;
  label: string;
}
interface Page {
  items: Record<string, unknown>[];
  nextAfterId?: string;
  snapshotAt?: string;
}
interface Order {
  orderId: string;
  orderReference: string;
  registrationDateJalali: string;
  lines: Record<string, unknown>[];
}
interface Outcome {
  status: string;
  attemptId?: string;
  replayed?: boolean;
  result?: { outcome: string; family?: string; message?: string };
}
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => el<HTMLInputElement>(id).value;
const show = (id: string, visible: boolean) => {
  el(id).hidden = !visible;
  if (id === 'workspace')
    el('skip-link').setAttribute('href', visible ? '#workspace-content' : '#main-content');
};
const kinds: Kind[] = ['MATERIAL_TYPE', 'QUALITY_GRADE', 'COLOR'];
const kindNames = { MATERIAL_TYPE: 'نوع کالا', QUALITY_GRADE: 'کیفیت', COLOR: 'رنگ' };
const catalogues = new Map<Kind, Map<string, Option>>(kinds.map((k) => [k, new Map()]));
const catalogueCursors = new Map<Kind, string>();
let selectedCatalogue: Kind = 'MATERIAL_TYPE';
const catalogueState = new Map<Kind, 'loading' | 'ready' | 'error'>();
let self: Self | undefined,
  role: Role = 'ACT-PROC',
  pending: Intent | undefined,
  lockedPending = false;
let busy = false,
  epoch = 0,
  currentOrder: Order | undefined,
  receivingCursor: string | undefined,
  receivingCount = 0,
  receivingPage = 0;
// Identity renews last_seen_at in session()/context(). Use request START, not receipt
// time: a successful authenticated response proves renewal no earlier than that.
// Pointer/keyboard activity is never evidence of server renewal.
const idleMs = 30 * 60 * 1000;
let idleUntil = 0,
  idleUntilMonotonic = 0,
  // Keep this nonsensitive bound through locks/grant refreshes. Only a successful
  // login proves a new session; an ambiguous replacement may safely lock early.
  absoluteUntilMonotonic = Infinity,
  expiryTimer: ReturnType<typeof setTimeout> | undefined;
let prepared: unknown;
let loggingOut = false;
let logoutController: AbortController | undefined;
const sessionChanges = new BroadcastChannel('navard-p1-session-change');
sessionChanges.onmessage = () => {
  if (self || loggingOut) {
    logoutController?.abort();
    lock('نشست در تب دیگری تغییر کرده است. برای ادامه با حساب خود وارد شوید.');
  }
};
let orderRead = 0,
  receivingRead = 0;
const arrivals = new Set<string>();
let receivingEditor: ReturnType<typeof createReceiving> | undefined;
let inventoryView: ReturnType<typeof createInventory> | undefined;
let finalWeighingView: ReturnType<typeof createFinalWeighing> | undefined;
let genealogyView: ReturnType<typeof createGenealogy> | undefined;
let administrationView: ReturnType<typeof createAdministratorPortal> | undefined;
let passwordView: ReturnType<typeof createPasswordChange> | undefined;
let purchaseEvidenceView: ReturnType<typeof createPurchaseEvidence> | undefined;
let invoiceEvidenceView: ReturnType<typeof createInvoiceEvidence> | undefined;
let genealogySeed: TraceSeed | undefined;
let genealogyReturn = 'inventory-panel';
let genealogyCustomerLabel: { customerId: string; label: string } | undefined;
const genealogyAdditionalCustomers = new Set<string>();
let genealogyCustomerGeneration = 0;
let salesView: ReturnType<typeof createSales> | undefined;
let salesCustomer: string | undefined;
let salesPending: SalesIntent | undefined;
let salesTerminal: { intent: SalesIntent; outcome: 'accepted' | 'rejected' } | undefined;
let lockedSalesPending = false;
let salesWriteOwner: symbol | undefined;
let reservationView: ReturnType<typeof createReservation> | undefined;
let reservationPending: ReservationIntent | undefined;
let reservationTerminal:
  { intent: ReservationIntent; outcome: 'accepted' | 'rejected' } | undefined;
let lockedReservationPending = false;
let reservationWriteOwner: symbol | undefined;
let shippingView: ReturnType<typeof createShipping> | undefined;
let shippingCustomer: string | undefined;
let shippingPending: ShippingIntent | undefined;
let shippingTerminal: { intent: ShippingIntent; outcome: 'accepted' | 'rejected' } | undefined;
let lockedShippingPending = false;
let shippingWriteOwner: symbol | undefined;
let productionView: ReturnType<typeof createProduction> | undefined;
let productionCustomer: string | undefined;
let productionPending: ProductionIntent | undefined;
let productionTerminal: { intent: ProductionIntent; outcome: 'accepted' | 'rejected' } | undefined;
let lockedProductionPending = false;
let productionWriteOwner: symbol | undefined;
let executionView: ReturnType<typeof createExecution> | undefined;
let conversionView: ReturnType<typeof createCoilConversion> | undefined;
let executionCustomer: string | undefined;
let executionPending: ExecutionIntent | undefined;
let executionTerminal: { intent: ExecutionIntent; outcome: 'accepted' | 'rejected' } | undefined;
let lockedExecutionPending = false;
let executionWriteOwner: symbol | undefined;
class Stale extends Error {}
class RecoveryStorageError extends Error {}
class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly outcome?: Outcome,
  ) {
    super('Request failed');
  }
}
class DocumentaryReadbackError extends Error {}
function message(text: string, kind = '') {
  el('message').textContent = text;
  el('message').dataset.kind = kind;
}
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  return n;
}
function clearBusiness() {
  finalWeighingView?.clear();
  finalWeighingView = undefined;
  conversionView?.clear();
  conversionView = undefined;
  invoiceEvidenceView?.clear();
  invoiceEvidenceView = undefined;
  purchaseEvidenceView?.clear();
  purchaseEvidenceView = undefined;
  administrationView?.clear();
  administrationView = undefined;
  executionView?.clear();
  executionView = undefined;
  executionCustomer = undefined;
  productionView?.clear();
  productionView = undefined;
  productionCustomer = undefined;
  shippingView?.clear();
  shippingView = undefined;
  shippingCustomer = undefined;
  reservationView?.clear();
  reservationView = undefined;
  salesView?.clear();
  salesView = undefined;
  salesCustomer = undefined;
  inventoryView?.clear();
  inventoryView = undefined;
  genealogyView?.clear();
  genealogyView = undefined;
  genealogySeed = undefined;
  genealogyCustomerLabel = undefined;
  genealogyCustomerGeneration++;
  genealogyAdditionalCustomers.clear();
  genealogyReturn = 'inventory-panel';
  orderRead++;
  receivingRead++;
  el('order-result').replaceChildren();
  el('lookup-summary').replaceChildren();
  show('lookup-summary', false);
  show('order-result', true);
  show('lookup-tabs', false);
  for (const id of ['lookup-tab-details', 'lookup-tab-progress', 'lookup-tab-history'])
    el(id).setAttribute('aria-selected', String(id === 'lookup-tab-details'));
  el('receiving-result').replaceChildren();
  el('arrival-result').replaceChildren();
  show('receiving', false);
  currentOrder = undefined;
  receivingCursor = undefined;
  receivingCount = 0;
  receivingPage = 0;
  arrivals.clear();
}
function lock(text: string) {
  document.body.classList.remove('procurement-workspace');
  show('procurement-rail', false);
  show('procurement-dashboard', false);
  passwordView?.clear();
  show('show-password', false);
  epoch++;
  clearTimeout(expiryTimer);
  idleUntil = idleUntilMonotonic = 0;
  self = undefined;
  salesWriteOwner = undefined;
  reservationWriteOwner = undefined;
  shippingWriteOwner = undefined;
  shippingPending = undefined;
  shippingTerminal = undefined;
  productionWriteOwner = undefined;
  productionPending = undefined;
  productionTerminal = undefined;
  executionWriteOwner = undefined;
  executionPending = undefined;
  executionTerminal = undefined;
  reservationPending = undefined;
  reservationTerminal = undefined;
  pending = undefined;
  salesPending = undefined;
  salesTerminal = undefined;
  prepared = undefined;
  busy = false;
  clearBusiness();
  receivingEditor?.clear();
  receivingEditor = undefined;
  el('receiving-panel').replaceChildren();
  el<HTMLFormElement>('order-form').reset();
  el('lines').replaceChildren();
  for (const cache of catalogues.values()) cache.clear();
  catalogueCursors.clear();
  catalogueState.clear();
  selectedCatalogue = 'MATERIAL_TYPE';
  el('catalogue-options').replaceChildren();
  el<HTMLFormElement>('catalogue-form').reset();
  el<HTMLFormElement>('lookup-form').reset();
  el<HTMLFormElement>('arrival-lookup-form').reset();
  el('recovery-reference').textContent = '';
  el('receiving-status').textContent = '';
  show('workspace', false);
  show('login-panel', true);
  show('logout', false);
  show('order-confirm', false);
  show('discard-confirm', false);
  show('retry-session', false);
  navigate('lookup-panel');
  el('identity').textContent = 'ورود با حساب شخصی';
  message(text, 'error');
}
function checkLocalExpiry(): boolean {
  if (
    self &&
    (Date.now() >= idleUntil ||
      performance.now() >= idleUntilMonotonic ||
      performance.now() >= absoluteUntilMonotonic ||
      Date.now() >= Date.parse(self.expiresAt))
  ) {
    lock('نشست پایان یافته است. برای ادامه و پیگیری عملیات با همان حساب وارد شوید.');
    return true;
  }
  return false;
}
function armExpiry() {
  clearTimeout(expiryTimer);
  if (!self || checkLocalExpiry()) return;
  expiryTimer = setTimeout(
    () => {
      if (!checkLocalExpiry()) armExpiry();
    },
    Math.max(
      0,
      Math.min(
        idleUntil - Date.now(),
        idleUntilMonotonic - performance.now(),
        absoluteUntilMonotonic - performance.now(),
        Date.parse(self.expiresAt) - Date.now(),
      ),
    ),
  );
}
async function api<T>(
  path: string,
  body?: string | object,
  selectedRole: Role = role,
  signal?: AbortSignal,
  selectedCustomer?: string,
): Promise<T> {
  if (checkLocalExpiry()) throw new Stale();
  const generation = epoch;
  const sales = path.startsWith('/sales/v1/') || path.startsWith('/reservations/v1/');
  const shipping = path.startsWith('/shipping/v1/');
  const production = path.startsWith('/production/v1/');
  const execution = path.startsWith('/production-execution/v1/');
  const genealogy = path.startsWith('/genealogy/');
  const administration = path.startsWith('/administration/');
  const traceCurrent = () =>
    !genealogy ||
    (role === selectedRole &&
      selectedCustomer !== undefined &&
      (traceScopes().some((scope) => scope.customerId === selectedCustomer) ||
        genealogyAdditionalCustomers.has(selectedCustomer)));
  if (!traceCurrent()) throw new Stale();
  const customer = execution
    ? executionCustomer
    : production
      ? productionCustomer
      : shipping
        ? shippingCustomer
        : salesCustomer;
  const requestRole = execution
    ? selectedRole
    : production
      ? 'ACT-PLAN'
      : shipping
        ? 'ACT-SHIP'
        : 'ACT-SALES';
  if (
    (sales || shipping || production || execution) &&
    (role !== requestRole ||
      (execution && role !== 'ACT-OP' && role !== 'ACT-PLAN') ||
      (selectedCustomer !== undefined && selectedCustomer !== customer))
  )
    throw new Stale();
  const isStale = () =>
    signal?.aborted ||
    !traceCurrent() ||
    generation !== epoch ||
    ((sales || shipping || production || execution) &&
      (role !== requestRole ||
        (execution
          ? executionCustomer
          : production
            ? productionCustomer
            : shipping
              ? shippingCustomer
              : salesCustomer) !== customer));
  const startedAt = Date.now(),
    startedMonotonic = performance.now();
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(
    () => controller.abort(),
    ['/sales/v1/commands', '/production/v1/commands', '/production-execution/v1/commands'].includes(
      path,
    )
      ? 33000
      : 15000,
  );
  try {
    const response = await fetch('/ui-api' + path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'x-erp-browser': '1',
        ...(sales || shipping || production || execution || administration
          ? {}
          : { 'x-erp-role': selectedRole }),
        ...(execution ? { 'x-erp-execution-role': selectedRole } : {}),
        ...(selectedCustomer === undefined ? {} : { 'x-customer-id': selectedCustomer }),
        ...(self ? { 'x-erp-csrf': self.browser.csrf } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json; charset=utf-8' }),
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    if (isStale() || checkLocalExpiry()) throw new Stale();
    const value = (await response.json()) as T;
    // A superseded Inventory request must not change the shell's session or idle timer.
    if (isStale() || checkLocalExpiry()) throw new Stale();
    if (!response.ok) {
      if ((response.status === 401 || response.status === 403) && path !== '/identity/login') {
        lock(
          response.status === 401
            ? path === '/identity/session' && !self
              ? ''
              : 'نشست پایان یافته است. برای ادامه و پیگیری عملیات با همان حساب وارد شوید.'
            : 'مجوز عملیات معتبر نیست. اطلاعات پنهان شد؛ دسترسی خود را با ورود مجدد بررسی کنید.',
        );
        throw new Stale();
      }
      throw new ApiError(response.status, value as Outcome);
    }
    if (path !== '/identity/login') {
      idleUntil = Math.max(idleUntil, startedAt + idleMs);
      idleUntilMonotonic = Math.max(idleUntilMonotonic, startedMonotonic + idleMs);
      armExpiry();
    }
    return value;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
function errorText(error: unknown): string {
  if (error instanceof DocumentaryReadbackError)
    return 'ثبت سند پذیرفته شد، اما بازیابی سند کامل نشد. از بخش پیگیری، همان درخواست را تعیین تکلیف کنید؛ سند جدید ثبت نکنید.';
  if (error instanceof RecoveryStorageError)
    return 'مرورگر نتوانست پیگیری امن را ذخیره یا باز کند. هیچ درخواست تازه‌ای ارسال نشد؛ تنظیمات ذخیره‌سازی این تب را بررسی کنید.';
  if (!(error instanceof ApiError))
    return 'پاسخ قطعی دریافت نشد. ارتباط را بررسی کنید؛ نتیجهٔ عملیات ثبت ممکن است هنوز نامعلوم باشد.';
  if (error.status === 401)
    return 'نام کاربری یا گذرواژه معتبر نیست؛ ممکن است نشست نیز پایان یافته باشد.';
  if (error.status === 403) return 'اجازهٔ انجام این عملیات را ندارید.';
  if (error.status === 404) return 'سفارش موردنظر یافت نشد.';
  if (error.status === 409)
    return 'هویت این درخواست با اطلاعات قبلی تعارض دارد. نتیجه را با شماره یا شناسه بررسی کنید.';
  if (error.status === 422)
    return error.outcome?.result?.family === 'GUARD_CONFLICT'
      ? 'شماره یا مشخصات با ثبت قبلی تعارض دارد؛ اصل سفارش را بازیابی کنید.'
      : error.outcome?.result?.family === 'GUARD_IDEMPOTENT_DUP'
        ? 'این مورد قبلاً ثبت شده است؛ گزینه یا سفارش موجود را بازیابی کنید.'
        : 'داده پذیرفته نشد. قالب تاریخ جلالی، مقادیر مثبت، انتخاب کاتالوگ و طول فیلدها را بررسی کنید.';
  if (error.status === 400)
    return 'قالب درخواست یا داده معتبر نیست. فیلدها و اندازهٔ سفارش را بررسی کنید.';
  if (error.status === 503)
    return pending
      ? 'سرویس پاسخ قطعی نداده است. ثبت را ناموفق فرض نکنید؛ از پیگیری همان درخواست استفاده کنید.'
      : 'سرویس در دسترس نیست؛ ورود یا بازیابی اطلاعات کامل نشد.';
  return 'پاسخ مورد انتظار دریافت نشد؛ وضعیت را بررسی کنید.';
}
function action(work: () => Promise<void>) {
  return () => {
    void work().catch((e) => {
      if (!(e instanceof Stale)) {
        const correlation =
          e instanceof ApiError && /^[0-9a-f-]{36}$/u.test(e.outcome?.attemptId ?? '')
            ? ` کد پیگیری: ${e.outcome!.attemptId}`
            : '';
        message(errorText(e) + correlation, 'error');
      }
    });
  };
}
function on(id: string, event: string, work: () => Promise<void>) {
  el(id).addEventListener(event, (e) => {
    e.preventDefault();
    action(work)();
  });
}
// Keep native keyboard/form validation, with Persian feedback independent of browser locale.
document.addEventListener(
  'invalid',
  (event) => {
    const control = event.target;
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      // These fields provide specific Persian errors for their password policy checks.
      if (
        control.closest('.admin-create-form, .admin-profile-form, #password-dialog') &&
        control.validity.customError
      )
        return;
      control.setCustomValidity(
        control.validity.valueMissing
          ? 'لطفاً این فیلد را تکمیل کنید.'
          : control.validity.patternMismatch
            ? 'قالب مقدار را مطابق راهنمای فیلد وارد کنید.'
            : 'لطفاً مقدار معتبر وارد کنید.',
      );
    }
  },
  true,
);
for (const event of ['input', 'change'])
  document.addEventListener(event, (e) => {
    const control = e.target;
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement)
      control.setCustomValidity('');
  });
function permissions() {
  const result = new Set(self?.grants.map((g) => g.actorRole) ?? []);
  if (self?.browser.hasCustomerSales) result.add('ACT-SALES');
  if (self?.browser.hasCustomerShipping) result.add('ACT-SHIP');
  if (self?.browser.hasCustomerPlanning) result.add('ACT-PLAN');
  if (self?.browser.hasCustomerExecution) result.add('ACT-OP');
  for (const scope of self?.browser.traceScopes ?? []) result.add(scope.actorRole);
  return result;
}
function traceScopes() {
  return (self?.browser.traceScopes ?? [])
    .filter((scope) => scope.actorRole === role)
    .map((scope) => ({
      customerId: scope.customerId,
      ...(scope.customerId === genealogyCustomerLabel?.customerId
        ? { label: genealogyCustomerLabel.label }
        : {}),
    }));
}
function operationalIntake() {
  return (
    self?.passwordChangeRequired !== true &&
    (role === 'ACT-PROC' || role === 'ACT-WH') &&
    self?.grants.some((grant) => grant.actorRole === role) === true
  );
}
function openTrace(seed: TraceSeed & { customerLabel?: string }, from: string) {
  if (!traceScopes().length) return;
  genealogySeed = seed;
  genealogyReturn = from;
  genealogyCustomerLabel =
    seed.customerId && seed.customerLabel
      ? { customerId: seed.customerId, label: seed.customerLabel }
      : undefined;
  navigate('genealogy-panel', true);
}
function updateControls() {
  const blocked = writeBlocked();
  el<HTMLFieldSetElement>('order-fields').disabled = blocked;
  el<HTMLFieldSetElement>('catalogue-fields').disabled = blocked;
  el<HTMLButtonElement>('recover').disabled =
    busy ||
    (!legacyRecoveryAllowed() &&
      !salesRecoveryAllowed() &&
      !reservationRecoveryAllowed() &&
      !shippingRecoveryAllowed() &&
      !productionRecoveryAllowed() &&
      !executionRecoveryAllowed());
  el<HTMLButtonElement>('discard').disabled =
    busy ||
    (!legacyRecoveryAllowed() &&
      !salesRecoveryAllowed() &&
      !reservationRecoveryAllowed() &&
      !shippingDiscardAllowed() &&
      !productionDiscardAllowed() &&
      !executionDiscardAllowed());
  el<HTMLButtonElement>('role').disabled = busy || prepared !== undefined;
  show('show-register', permissions().has('ACT-PROC') && role === 'ACT-PROC');
  show('show-receive', operationalIntake() && role === 'ACT-WH');
  show('show-inventory', operationalIntake() && role === 'ACT-WH');
  show('show-final-weighing', operationalIntake() && role === 'ACT-WH');
  show('show-genealogy', traceScopes().length > 0);
  show('show-administration', canAdminister());
  show('show-purchase-evidence', operationalIntake() && role === 'ACT-PROC');
  purchaseEvidenceView?.update();
  show('show-invoice-evidence', canInvoiceEvidence());
  invoiceEvidenceView?.update();
  show('show-sales', self?.browser.hasCustomerSales === true && role === 'ACT-SALES');
  show('show-reservation', self?.browser.hasCustomerSales === true && role === 'ACT-SALES');
  show('show-shipping', permissions().has('ACT-SHIP') && role === 'ACT-SHIP');
  executionView?.update();
  show('show-execution', (role === 'ACT-OP' || role === 'ACT-PLAN') && permissions().has(role));
  productionView?.update();
  show('show-production', permissions().has('ACT-PLAN') && role === 'ACT-PLAN');
  shippingView?.update();
  show('show-lookup', operationalIntake());
  show('show-catalogues', operationalIntake());
  show('arrival-lookup-form', operationalIntake() && role === 'ACT-WH');
  receivingEditor?.setBlocked(blocked || role !== 'ACT-WH');
  salesView?.updateControls();
  reservationView?.updateControls();
  show(
    'recovery',
    !!pending ||
      lockedPending ||
      !!salesPending ||
      lockedSalesPending ||
      !!reservationPending ||
      lockedReservationPending ||
      !!shippingPending ||
      lockedShippingPending ||
      !!productionPending ||
      lockedProductionPending ||
      !!executionPending ||
      lockedExecutionPending,
  );
  el('recovery-note').textContent =
    (salesRecoveryAllowed() && salesTerminal?.intent === salesPending) ||
    (reservationRecoveryAllowed() && reservationTerminal?.intent === reservationPending)
      ? 'نتیجهٔ عملیات قطعی است؛ پاک‌کردن پیگیری محلی کامل نشد. پیگیری دوباره فقط پاک‌کردن همان سابقه را امتحان می‌کند و درخواست ثبت را ارسال نمی‌کند.'
      : !legacyRecoveryAllowed() &&
          !salesRecoveryAllowed() &&
          !reservationRecoveryAllowed() &&
          !shippingRecoveryAllowed() &&
          !productionRecoveryAllowed() &&
          !executionRecoveryAllowed()
        ? 'پیگیری رمز‌شده در این تب باقی است؛ ثبت تازه در همهٔ نقش‌ها مسدود است. برای پیگیری یا بستن آگاهانه، با حساب، نقش و مشتری مجازِ همان عملیات وارد شوید. اطلاعات خواندنی مجاز را می‌توانید بررسی کنید.'
        : 'نتیجهٔ عملیات تا دریافت پاسخ قطعی نامعلوم است. اطلاعات ثابت مانده است. پیگیری همان درخواست را تکرار می‌کند و سفارش یا اثر موجودی تازه‌ای نمی‌سازد.';
  if (shippingRecoveryAllowed())
    el('recovery-note').textContent =
      shippingTerminal?.intent === shippingPending
        ? 'نتیجه فرمان مشخص است؛ پاک‌سازی امن سابقه محلی را تکمیل کنید.'
        : 'نتیجه این فرمان نامشخص است. فقط همین فرمان با همان کلید بازیابی می‌شود؛ تا تعیین نتیجه، فرمان جدید در هیچ بخش مجاز نیست.';
  const approvalPending =
    salesPending &&
    [
      'ApproveMakeDemand',
      'InitializeSalesRegistration',
      'SaveSalesRegistration',
      'FinalizeSalesRegistration',
      'DiscardSalesRegistration',
    ].includes((JSON.parse(salesPending.body) as { command: string }).command);
  if (approvalPending && salesRecoveryAllowed() && salesTerminal?.intent !== salesPending)
    el('recovery-note').textContent =
      'نتیجهٔ ثبت تغییرات سفارش هنوز مشخص نیست. همان درخواست را پیگیری کنید.';
  if (approvalPending) el<HTMLButtonElement>('discard').disabled = true;
  if (productionRecoveryAllowed())
    el('recovery-note').textContent =
      productionTerminal?.intent === productionPending
        ? 'نتیجه فرمان مشخص است؛ پاک‌سازی امن سابقه محلی را تکمیل کنید.'
        : 'نتیجهٔ «' +
          planningActionLabel(productionPending!.body) +
          '» نامشخص است. همین درخواست را پیگیری کنید.';
  if (executionRecoveryAllowed())
    el('recovery-note').textContent =
      executionTerminal?.intent === executionPending
        ? 'نتیجه فرمان اجرا مشخص است؛ پاک‌سازی امن سابقه محلی را تکمیل کنید.'
        : 'نتیجه فرمان اجرا نامشخص است. فقط همان فرمان با همان کلید پیگیری می‌شود؛ ثبت تازه در همه بخش‌ها مسدود است.';
  const visible = executionRecoveryAllowed()
    ? executionPending
    : productionRecoveryAllowed()
      ? productionPending
      : shippingRecoveryAllowed()
        ? shippingPending
        : reservationRecoveryAllowed()
          ? reservationPending
          : salesRecoveryAllowed()
            ? salesPending
            : legacyRecoveryAllowed()
              ? pending
              : undefined;
  const command = visible
    ? (JSON.parse(visible.body) as {
        target: { id: string };
        payload: {
          orderReference?: string;
          label?: string;
          purchaseDocumentReference?: string;
          proformaReference?: string;
          invoiceDocumentReference?: string;
          waybills?: { reference: string }[];
        };
      })
    : undefined;
  el('recovery-reference').textContent =
    command && !approvalPending
      ? `${command.payload.orderReference ?? command.payload.label ?? command.payload.purchaseDocumentReference ?? command.payload.proformaReference ?? command.payload.invoiceDocumentReference ?? command.payload.waybills?.[0]?.reference ?? ''} · ${command.target.id}`
      : '';
}
function storedIntentPresent(): boolean {
  try {
    return (
      !!sessionStorage.getItem(pendingSlot) ||
      !!sessionStorage.getItem(salesPendingSlot) ||
      !!sessionStorage.getItem(reservationPendingSlot) ||
      !!sessionStorage.getItem(shippingPendingSlot) ||
      !!sessionStorage.getItem(productionPendingSlot) ||
      !!sessionStorage.getItem(executionPendingSlot)
    );
  } catch {
    return true; // Storage uncertainty fails closed for every new write.
  }
}
function writeBlocked(): boolean {
  return (
    busy ||
    !!pending ||
    lockedPending ||
    !!salesPending ||
    lockedSalesPending ||
    !!reservationPending ||
    lockedReservationPending ||
    !!shippingPending ||
    lockedShippingPending ||
    !!productionPending ||
    lockedProductionPending ||
    !!executionPending ||
    lockedExecutionPending ||
    prepared !== undefined ||
    storedIntentPresent()
  );
}
function legacyRecoveryAllowed(): boolean {
  return (
    !!self &&
    !!pending &&
    pending.accountId === self.accountId &&
    pending.personId === self.personId &&
    role === pending.role &&
    (pending.path !== '/finance/invoice-evidence' || canWriteInvoiceEvidence()) &&
    permissions().has(pending.role)
  );
}
function salesRecoveryAllowed(): boolean {
  return (
    !!self &&
    !!salesPending &&
    role === 'ACT-SALES' &&
    permissions().has('ACT-SALES') &&
    salesCustomer === salesPending.customerId &&
    salesPending.accountId === self.accountId &&
    salesPending.personId === self.personId &&
    salesPending.installationId === self.browser.installationId &&
    salesPending.authorityScopeId === self.browser.authorityScopeId
  );
}
function reservationRecoveryAllowed(): boolean {
  return (
    !!self &&
    !!reservationPending &&
    role === 'ACT-SALES' &&
    permissions().has('ACT-SALES') &&
    salesCustomer === reservationPending.customerId &&
    reservationPending.accountId === self.accountId &&
    reservationPending.personId === self.personId &&
    reservationPending.installationId === self.browser.installationId &&
    reservationPending.authorityScopeId === self.browser.authorityScopeId
  );
}
function shippingRecoveryAllowed(): boolean {
  return (
    !!self &&
    !!shippingPending &&
    role === 'ACT-SHIP' &&
    permissions().has('ACT-SHIP') &&
    shippingCustomer === shippingPending.customerId &&
    shippingPending.accountId === self.accountId &&
    shippingPending.personId === self.personId &&
    shippingPending.installationId === self.browser.installationId &&
    shippingPending.authorityScopeId === self.browser.authorityScopeId
  );
}
function shippingDiscardAllowed(): boolean {
  return shippingRecoveryAllowed() && shippingTerminal?.intent === shippingPending;
}
function productionRecoveryAllowed(): boolean {
  return (
    !!self &&
    !!productionPending &&
    role === 'ACT-PLAN' &&
    permissions().has('ACT-PLAN') &&
    productionCustomer === productionPending.customerId &&
    productionPending.accountId === self.accountId &&
    productionPending.personId === self.personId &&
    productionPending.installationId === self.browser.installationId &&
    productionPending.authorityScopeId === self.browser.authorityScopeId
  );
}
function planningSelectionKey(actor: Self) {
  return 'navard-planning-selection-v1:' + actor.browser.installationId + ':' + actor.accountId;
}
function readPlanningSelection(): { customerId: string; orderId?: string } | undefined {
  if (!self) return undefined;
  const pendingScope = productionPending?.customerId;
  try {
    const raw = sessionStorage.getItem(planningSelectionKey(self));
    const saved = raw
      ? (JSON.parse(raw) as { customerId?: unknown; orderId?: unknown })
      : undefined;
    const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/u;
    if (
      typeof saved?.customerId === 'string' &&
      uuid.test(saved.customerId) &&
      (!pendingScope || pendingScope === saved.customerId)
    ) {
      return {
        customerId: saved.customerId,
        ...(typeof saved.orderId === 'string' && uuid.test(saved.orderId)
          ? { orderId: saved.orderId }
          : {}),
      };
    }
  } catch {
    /* Selection recovery is optional; no new write is allowed through this path. */
  }
  return pendingScope ? { customerId: pendingScope } : undefined;
}
function productionDiscardAllowed(): boolean {
  return productionRecoveryAllowed() && productionTerminal?.intent === productionPending;
}
function executionRecoveryAllowed(): boolean {
  return (
    !!self &&
    !!executionPending &&
    role === executionPending.role &&
    permissions().has(executionPending.role) &&
    executionCustomer === executionPending.customerId &&
    executionPending.accountId === self.accountId &&
    executionPending.personId === self.personId &&
    executionPending.installationId === self.browser.installationId &&
    executionPending.authorityScopeId === self.browser.authorityScopeId
  );
}
function executionDiscardAllowed(): boolean {
  return executionRecoveryAllowed() && executionTerminal?.intent === executionPending;
}
async function restorePending() {
  executionPending = undefined;
  executionTerminal = undefined;
  lockedExecutionPending = false;
  productionPending = undefined;
  productionTerminal = undefined;
  lockedProductionPending = false;
  shippingPending = undefined;
  shippingTerminal = undefined;
  lockedShippingPending = false;
  reservationPending = undefined;
  reservationTerminal = undefined;
  lockedReservationPending = false;
  pending = undefined;
  salesPending = undefined;
  salesTerminal = undefined;
  lockedPending = false;
  lockedSalesPending = false;
  let saved: string | null;
  let savedSales: string | null;
  let savedReservation: string | null;
  let savedShipping: string | null;
  let savedProduction: string | null;
  let savedExecution: string | null;
  try {
    saved = sessionStorage.getItem(pendingSlot);
    savedSales = sessionStorage.getItem(salesPendingSlot);
    savedReservation = sessionStorage.getItem(reservationPendingSlot);
    savedShipping = sessionStorage.getItem(shippingPendingSlot);
    savedProduction = sessionStorage.getItem(productionPendingSlot);
    savedExecution = sessionStorage.getItem(executionPendingSlot);
  } catch {
    lockedPending = true;
    lockedSalesPending = true;
    lockedReservationPending = true;
    lockedShippingPending = true;
    lockedProductionPending = true;
    lockedExecutionPending = true;
    updateControls();
    throw new RecoveryStorageError();
  }
  const actor = self;
  const generation = epoch;
  if (saved)
    try {
      if (!actor?.browser.recoveryKey) throw new Error('No current purchasing grant');
      const intent = await openIntent(saved, actor.browser.recoveryKey);
      if (generation !== epoch || actor !== self || checkLocalExpiry()) throw new Stale();
      if (intent.accountId !== actor.accountId || intent.personId !== actor.personId)
        throw new Error('Different actor');
      pending = intent;
    } catch (e) {
      if (e instanceof Stale) throw e;
      lockedPending = true;
    }
  if (savedSales)
    try {
      if (!actor?.browser.recoveryKey) throw new Error('No current recovery key');
      const intent = await openSalesIntent(savedSales, actor.browser.recoveryKey);
      if (generation !== epoch || actor !== self || checkLocalExpiry()) throw new Stale();
      if (
        intent.accountId !== actor.accountId ||
        intent.personId !== actor.personId ||
        intent.installationId !== actor.browser.installationId ||
        intent.authorityScopeId !== actor.browser.authorityScopeId
      )
        throw new Error('Different actor');
      salesPending = intent; // Customer details remain hidden until its authorized roster selection.
    } catch (error) {
      if (error instanceof Stale) throw error;
      lockedSalesPending = true;
    }
  if (savedReservation)
    try {
      if (!actor?.browser.recoveryKey) throw new Error('No current recovery key');
      const intent = await openReservationIntent(savedReservation, actor.browser.recoveryKey);
      if (generation !== epoch || actor !== self || checkLocalExpiry()) throw new Stale();
      if (
        intent.accountId !== actor.accountId ||
        intent.personId !== actor.personId ||
        intent.installationId !== actor.browser.installationId ||
        intent.authorityScopeId !== actor.browser.authorityScopeId
      )
        throw new Error('Different actor');
      reservationPending = intent; // Customer details remain hidden until its authorized roster selection.
    } catch (error) {
      if (error instanceof Stale) throw error;
      lockedReservationPending = true;
    }
  if (savedShipping)
    try {
      if (!actor?.browser.recoveryKey) throw new Error('No current recovery key');
      const intent = await openShippingIntent(savedShipping, actor.browser.recoveryKey);
      if (generation !== epoch || actor !== self || checkLocalExpiry()) throw new Stale();
      if (
        intent.accountId !== actor.accountId ||
        intent.personId !== actor.personId ||
        intent.installationId !== actor.browser.installationId ||
        intent.authorityScopeId !== actor.browser.authorityScopeId
      )
        throw new Error('Different actor');
      shippingPending = intent; // Customer details remain hidden until its authorized roster selection.
    } catch (error) {
      if (error instanceof Stale) throw error;
      lockedShippingPending = true;
    }
  if (savedProduction)
    try {
      if (!actor?.browser.recoveryKey) throw new Error('No current recovery key');
      const intent = await openProductionIntent(savedProduction, actor.browser.recoveryKey);
      if (generation !== epoch || actor !== self || checkLocalExpiry()) throw new Stale();
      if (
        intent.accountId !== actor.accountId ||
        intent.personId !== actor.personId ||
        intent.installationId !== actor.browser.installationId ||
        intent.authorityScopeId !== actor.browser.authorityScopeId
      )
        throw new Error('Different actor');
      productionPending = intent; // Customer details remain hidden until its authorized roster selection.
    } catch (error) {
      if (error instanceof Stale) throw error;
      lockedProductionPending = true;
    }
  if (savedExecution)
    try {
      if (!actor?.browser.recoveryKey) throw new Error('No current recovery key');
      const intent = await openExecutionIntent(savedExecution, actor.browser.recoveryKey);
      if (generation !== epoch || actor !== self || checkLocalExpiry()) throw new Stale();
      if (
        intent.accountId !== actor.accountId ||
        intent.personId !== actor.personId ||
        intent.installationId !== actor.browser.installationId ||
        intent.authorityScopeId !== actor.browser.authorityScopeId
      )
        throw new Error('Different actor');
      executionPending = intent;
      // Scope restored from the encrypted exact intent is reauthorized by the server.
      executionCustomer = intent.customerId;
    } catch (error) {
      if (error instanceof Stale) throw error;
      lockedExecutionPending = true;
    }
}
async function session() {
  const generation = epoch;
  const observedWall = Date.now(),
    observedMonotonic = performance.now();
  const value = await api<Self>('/identity/session');
  if (generation !== epoch) throw new Stale();
  // Freeze the first observed absolute limit, allowing later observations only
  // to shorten it. Request-start clocks avoid extending it by response latency
  // or by a wall-clock rollback while the request was in flight.
  absoluteUntilMonotonic = Math.min(
    absoluteUntilMonotonic,
    observedMonotonic + Math.max(0, Date.parse(value.expiresAt) - observedWall),
  );
  if (checkLocalExpiry()) throw new Stale();
  const confirmedUntil = idleUntil,
    confirmedMonotonic = idleUntilMonotonic;
  const changed =
    self &&
    (self.accountId !== value.accountId ||
      self.personId !== value.personId ||
      self.browser.csrf !== value.browser.csrf ||
      self.browser.hasCustomerSales !== value.browser.hasCustomerSales ||
      self.browser.hasCustomerShipping !== value.browser.hasCustomerShipping ||
      self.browser.hasCustomerPlanning !== value.browser.hasCustomerPlanning ||
      self.browser.hasCustomerExecution !== value.browser.hasCustomerExecution ||
      JSON.stringify(self.browser.executionStations) !==
        JSON.stringify(value.browser.executionStations) ||
      JSON.stringify(self.browser.traceScopes) !== JSON.stringify(value.browser.traceScopes) ||
      self.browser.traceScopesHasMore !== value.browser.traceScopesHasMore ||
      self.browser.installationId !== value.browser.installationId ||
      self.browser.authorityScopeId !== value.browser.authorityScopeId ||
      JSON.stringify(self.grants) !== JSON.stringify(value.grants));
  // An unchanged refresh must not replace an actor while its intent is being encrypted,
  // or restore a stale ciphertext over a command that just reached a terminal outcome.
  if (self && !changed) {
    armExpiry();
    return;
  }
  if (changed) {
    lock('نشست یا مجوز تغییر کرده است.');
  }
  idleUntil = confirmedUntil;
  idleUntilMonotonic = confirmedMonotonic;
  self = value;
  if (checkLocalExpiry()) throw new Stale();
  armExpiry();
  const roles = [...permissions()];
  if (roles.includes('ACT-SEC')) role = 'ACT-SEC';
  el('role').replaceChildren(
    ...roles.map((r) => {
      const o = node(
        'option',
        r === 'ACT-OP'
          ? 'اجرای تولید'
          : r === 'ACT-PLAN'
            ? 'برنامه‌ریزی تولید'
            : r === 'ACT-SHIP'
              ? 'ارسال'
              : r === 'ACT-PROC'
                ? 'خرید'
                : r === 'ACT-WH'
                  ? 'انبار'
                  : r === 'ACT-SEC'
                    ? 'مدیریت دسترسی و ممیزی'
                    : r === 'ACT-FIN'
                      ? 'مالی'
                      : 'فروش',
      );
      o.value = r;
      return o;
    }),
  );
  if (!roles.includes(role)) role = roles[0] ?? 'ACT-PROC';
  if (!roles.includes('ACT-PROC') || value.passwordChangeRequired) {
    document.body.classList.remove('procurement-workspace');
    show('procurement-rail', false);
    show('procurement-dashboard', false);
  }
  el<HTMLSelectElement>('role').value = role;
  el('identity').textContent =
    `${value.username} · ${roles.map((r) => (r === 'ACT-OP' ? 'اجرای تولید' : r === 'ACT-PLAN' ? 'برنامه‌ریزی تولید' : r === 'ACT-SHIP' ? 'ارسال' : r === 'ACT-PROC' ? 'خرید' : r === 'ACT-WH' ? 'انبار' : r === 'ACT-SEC' ? 'مدیریت دسترسی و ممیزی' : r === 'ACT-FIN' ? 'مالی' : 'فروش')).join(' / ') || 'بدون مجوز عملیاتی'}`;
  show('login-panel', false);
  show('logout', true);
  show('show-password', true);
  if (value.passwordChangeRequired) {
    clearBusiness();
    show('workspace', false);
    message('برای ادامه، رمز شخصی خود را تغییر دهید.');
    el<HTMLButtonElement>('show-password').click();
    return;
  }
  show('workspace', false);
  if (!roles.length) {
    clearBusiness();
    message('برای این حساب نقشی ثبت نشده است. از مسئول دسترسی پیگیری کنید.', 'error');
    return;
  }
  try {
    await restorePending();
  } finally {
    show('workspace', !!self && permissions().size > 0);
  }
  if (!el('lines').children.length) addLine();
  updateControls();
  if (role === 'ACT-SALES')
    navigate(self?.browser.hasCustomerSales ? 'sales-panel' : 'invoice-evidence-panel');
  if (role === 'ACT-FIN') navigate('invoice-evidence-panel');
  if (role === 'ACT-SHIP') navigate('shipping-panel');
  if (role === 'ACT-PLAN') navigate('production-panel');
  if (role === 'ACT-OP') navigate('execution-panel');
  if (canAdminister()) navigate('administration-panel');
  else if (role === 'ACT-SEC' || (role === 'ACT-WH' && !operationalIntake()))
    navigate('genealogy-panel');
  else if (role === 'ACT-PROC') {
    setupProcurementWorkspace();
    navigate('procurement-dashboard');
  } else if (role === 'ACT-WH') navigate('lookup-panel');
}
const procurementPages = [
  { label: 'نمای کلی', panel: 'procurement-dashboard' },
  { label: 'ثبت سفارش خرید', panel: 'register-panel' },
  { label: 'مشاهده و پیگیری سفارش خرید', panel: 'lookup-panel' },
  { label: 'کاتالوگ‌های مشترک', panel: 'catalogue-panel' },
  { label: 'اسناد خرید و پیش‌فاکتور', panel: 'purchase-evidence-panel' },
  { label: 'ردیابی مواد و محصول', panel: 'genealogy-panel' },
] as const;
let procurementNavigation: ReturnType<typeof createDesktopWorkspace> | undefined;
function setupProcurementWorkspace() {
  if (!self || role !== 'ACT-PROC' || !operationalIntake()) return;
  document.body.classList.add('procurement-workspace');
  show('procurement-rail', true);
  const available = procurementPages.filter(
    (p) => p.panel !== 'genealogy-panel' || traceScopes().length > 0,
  );
  procurementNavigation = createDesktopWorkspace(
    el('procurement-rail'),
    'مدیریت خرید',
    available,
    (panel) => navigate(panel, true),
  );
  const shortcuts = el('procurement-shortcuts');
  shortcuts.replaceChildren();
  for (const page of available.slice(1)) {
    const b = node('button', page.label);
    b.type = 'button';
    b.addEventListener('click', () => navigate(page.panel, true));
    shortcuts.append(b);
  }
}
let procurementDashboardRequest = 0;
async function loadProcurementDashboard() {
  const request = ++procurementDashboardRequest;
  const root = el('procurement-dashboard-data');
  root.replaceChildren(node('p', 'در حال دریافت اطلاعات سفارش‌ها…'));
  try {
    const result = await api<{
      data: {
        items: { id: string; reference: string; date: string; lines: number }[];
        total: number;
        totalLines: number;
        nextAfterId?: string;
      };
    }>('/purchasing/receiving/orders/list', {}, 'ACT-PROC');
    if (
      request !== procurementDashboardRequest ||
      role !== 'ACT-PROC' ||
      el('procurement-dashboard').hidden
    )
      return;
    const summary = node('div');
    summary.className = 'procurement-kpis';
    for (const [label, value] of [
      ['کل سفارش‌های ثبت‌شده', result.data.total],
      ['ردیف‌های ثبت‌شده', result.data.totalLines],
    ] as const) {
      const metric = node('div');
      metric.className = 'procurement-kpi';
      metric.append(node('span', label), node('strong', value.toLocaleString('fa-IR')));
      summary.append(metric);
    }
    const recent = node('div');
    recent.className = 'procurement-recent';
    recent.append(node('h3', 'آخرین سفارش‌های خرید'));
    if (!result.data.items.length) recent.append(node('p', 'سفارشی برای نمایش وجود ندارد.'));
    else {
      const wrapper = node('div');
      wrapper.className = 'procurement-table-wrap';
      const grid = node('table');
      grid.className = 'procurement-recent-table';
      const head = node('thead');
      const heading = node('tr');
      for (const label of ['شماره سفارش', 'تاریخ ثبت', 'تعداد ردیف', ''])
        heading.append(node('th', label));
      head.append(heading);
      const rows = node('tbody');
      for (const order of result.data.items) {
        const row = node('tr');
        row.append(
          node('td', order.reference),
          node('td', order.date),
          node('td', Number(order.lines).toLocaleString('fa-IR')),
        );
        const actions = node('td');
        const open = node('button', 'مشاهده');
        open.type = 'button';
        open.addEventListener('click', () => {
          void readOrder('/purchasing/operational-orders/' + order.id).catch(() =>
            message('سفارش دریافت نشد؛ دوباره تلاش کنید.', 'error'),
          );
        });
        actions.append(open);
        row.append(actions);
        rows.append(row);
      }
      grid.append(head, rows);
      wrapper.append(grid);
      recent.append(wrapper);
      if (result.data.nextAfterId)
        recent.append(node('p', 'جدیدترین سفارش‌ها نمایش داده شده‌اند.'));
    }
    root.replaceChildren(summary, recent);
  } catch (error) {
    if (
      error instanceof Stale ||
      request !== procurementDashboardRequest ||
      role !== 'ACT-PROC' ||
      el('procurement-dashboard').hidden
    )
      return;
    const failure = node('p', 'اطلاعات سفارش‌ها دریافت نشد؛ دوباره تلاش کنید.');
    failure.className = 'admin-unavailable';
    root.replaceChildren(failure);
    const retry = node('button', 'تلاش دوباره');
    retry.type = 'button';
    retry.addEventListener('click', () => void loadProcurementDashboard());
    root.append(retry);
  }
}
function ensureReservation() {
  reservationView ??= createReservation({
    root: el('reservation-panel'),
    canUse: () =>
      !!self && role === 'ACT-SALES' && permissions().has('ACT-SALES') && !checkLocalExpiry(),
    writeBlocked,
    api: <T>(path: string, body: object, customerId: string | undefined, signal: AbortSignal) =>
      api<T>(path, body, 'ACT-SALES', signal, customerId),
    customerChanged: (customerId) => {
      epoch++;
      salesCustomer = customerId;
      updateControls();
      return true;
    },
    command: startReservationCommand,
  });
  return reservationView;
}
function canAdminister() {
  return (
    !!self &&
    role === 'ACT-SEC' &&
    self.grants.some((g) => g.actorRole === 'ACT-SEC') &&
    !checkLocalExpiry()
  );
}
function canWriteInvoiceEvidence() {
  return (
    !!self &&
    role === 'ACT-SALES' &&
    self.grants.some((g) => g.actorRole === 'ACT-SALES') &&
    !checkLocalExpiry()
  );
}
function canInvoiceEvidence() {
  return (
    !!self &&
    (role === 'ACT-SALES' || role === 'ACT-FIN') &&
    self.grants.some((g) => g.actorRole === role) &&
    !checkLocalExpiry()
  );
}
function navigate(panel: string, userNavigation = false) {
  if (
    userNavigation &&
    ((administrationView && !administrationView.canLeave()) ||
      (purchaseEvidenceView && !purchaseEvidenceView.canLeave()) ||
      (invoiceEvidenceView && !invoiceEvidenceView.canLeave()) ||
      (salesView && !salesView.canLeave()) ||
      (reservationView && !reservationView.canLeave()) ||
      (shippingView && !shippingView.canLeave()) ||
      (productionView && !productionView.canLeave()) ||
      (executionView && !executionView.canLeave()) ||
      (conversionView && !conversionView.canLeave()))
  )
    return;
  if (panel !== 'shipping-panel') shippingView?.hide();
  if (panel !== 'production-panel') productionView?.hide();
  if (panel !== 'execution-panel') executionView?.hide();
  if (panel !== 'execution-panel') conversionView?.hide();
  inventoryView?.hide();
  if (panel !== 'final-weighing-panel') finalWeighingView?.hide();
  if (panel !== 'genealogy-panel') genealogyView?.hide();
  if (panel !== 'purchase-evidence-panel') purchaseEvidenceView?.hide();
  if (panel !== 'invoice-evidence-panel') invoiceEvidenceView?.hide();
  if (panel !== 'administration-panel') {
    administrationView?.clear();
    administrationView = undefined;
  }
  salesView?.hide();
  reservationView?.hide();
  if (userNavigation) {
    orderRead++;
    receivingRead++;
    el<HTMLButtonElement>('more-receiving').disabled = false;
    el<HTMLButtonElement>('refresh-receiving').disabled = false;
    el<HTMLSelectElement>('receiving-view').disabled = false;
    if (el('receiving-status').textContent === 'در حال دریافت صفحه…')
      el('receiving-status').textContent =
        'نمایش صفحه کامل نشد؛ برای ادامه، دریافت‌ها را تازه‌سازی کنید.';
  }
  if (prepared !== undefined && panel !== 'register-panel') {
    prepared = undefined;
    show('order-confirm', false);
    updateControls();
  }
  for (const id of [
    'procurement-dashboard',
    'register-panel',
    'lookup-panel',
    'catalogue-panel',
    'receiving-panel',
    'arrival-panel',
    'inventory-panel',
    'final-weighing-panel',
    'genealogy-panel',
    'sales-panel',
    'reservation-panel',
    'shipping-panel',
    'production-panel',
    'execution-panel',
    'administration-panel',
    'purchase-evidence-panel',
    'invoice-evidence-panel',
  ])
    show(id, id === panel);
  if (panel === 'procurement-dashboard' && (role !== 'ACT-PROC' || !operationalIntake()))
    show(panel, false);
  else if (panel === 'procurement-dashboard') void loadProcurementDashboard();
  if (role === 'ACT-PROC')
    procurementNavigation?.active(panel === 'arrival-panel' ? 'lookup-panel' : panel);
  if (panel === 'register-panel' && role !== 'ACT-PROC') show(panel, false);
  if ((panel === 'lookup-panel' || panel === 'catalogue-panel') && !operationalIntake())
    show(panel, false);
  if (panel === 'administration-panel') {
    if (!canAdminister()) {
      show(panel, false);
      return;
    }
    administrationView ??= createAdministratorPortal({
      root: el(panel),
      canUse: canAdminister,
      username: () => self?.username ?? '',
      accountId: () => self?.accountId ?? '',
      api: <T>(path: string, body?: object, signal?: AbortSignal) =>
        api<T>(path, body, 'ACT-SEC', signal),
      changed: session,
    });
    administrationView.show();
  }
  if (panel === 'purchase-evidence-panel') {
    if (role !== 'ACT-PROC' || !operationalIntake()) {
      show(panel, false);
      return;
    }
    ensurePurchaseEvidence().show();
  }
  if (panel === 'invoice-evidence-panel') {
    if (!canInvoiceEvidence()) {
      show(panel, false);
      return;
    }
    ensureInvoiceEvidence().show();
  }
  if (panel === 'genealogy-panel') {
    if (!self || !traceScopes().length) {
      show(panel, false);
      return;
    }
    genealogyView ??= createGenealogy({
      root: el('genealogy-panel'),
      canUse: () => !!self && traceScopes().length > 0 && !checkLocalExpiry(),
      scopes: traceScopes,
      hasMoreScopes: () => self?.browser.traceScopesHasMore === true,
      loadMoreScopes: async (afterId, signal) => {
        const current = genealogyCustomerGeneration;
        const page = await api<{ customers: { customerId: string }[]; nextAfterId: string | null }>(
          '/identity/trace-customers',
          { afterId },
          role,
          signal,
        );
        if (current !== genealogyCustomerGeneration || signal.aborted) throw new Stale();
        for (const customer of page.customers)
          genealogyAdditionalCustomers.add(customer.customerId);
        return page;
      },
      api: <T>(path: string, customerId: string, signal: AbortSignal) =>
        api<T>(path, undefined, role, signal, customerId),
      ...(role === 'ACT-SALES' || operationalIntake()
        ? { onReturn: () => navigate(role === 'ACT-SALES' ? 'sales-panel' : genealogyReturn, true) }
        : {}),
    });
    genealogyView.show(genealogySeed);
    genealogySeed = undefined;
  }
  if (panel === 'reservation-panel') {
    if (salesCustomer !== reservationView?.getCustomer()) {
      reservationView?.clear();
      reservationView = undefined;
      salesCustomer = undefined;
      epoch++;
    }
    if (role !== 'ACT-SALES' || !self?.browser.hasCustomerSales) {
      show(panel, false);
      return;
    }
    ensureReservation().show();
  }
  if (panel === 'sales-panel') {
    if (salesCustomer !== salesView?.getCustomer()) {
      salesView?.clear();
      salesView = undefined;
      salesCustomer = undefined;
      epoch++;
    }
    if (role !== 'ACT-SALES' || !self?.browser.hasCustomerSales) {
      show(panel, false);
      return;
    }
    salesView ??= createSales({
      root: el('sales-panel'),
      canUse: () =>
        !!self &&
        role === 'ACT-SALES' &&
        self.browser.hasCustomerSales === true &&
        !checkLocalExpiry(),
      writeBlocked,
      api: <T>(path: string, body: object, customerId: string | undefined, signal: AbortSignal) =>
        api<T>(path, body, 'ACT-SALES', signal, customerId),
      customerChanged: (customerId) => {
        epoch++;
        salesCustomer = customerId;
        updateControls();
        return true;
      },
      command: startSalesCommand,
      pendingApproval: (customerId) =>
        salesPending?.customerId === customerId &&
        [
          'ApproveMakeDemand',
          'InitializeSalesRegistration',
          'SaveSalesRegistration',
          'FinalizeSalesRegistration',
          'DiscardSalesRegistration',
        ].includes((JSON.parse(salesPending.body) as { command: string }).command)
          ? salesPending.body
          : undefined,
      readError: salesReadError,
      ...(canWriteInvoiceEvidence()
        ? {
            invoice: (orderId: string, customerId: string) => {
              if (!canWriteInvoiceEvidence()) return;
              navigate('invoice-evidence-panel', true);
              ensureInvoiceEvidence().prefill(orderId, customerId);
            },
          }
        : {}),
      reservation: (customer, orderId) => {
        navigate('reservation-panel');
        ensureReservation().showForOrder(customer, orderId);
      },
      ...(traceScopes().length
        ? {
            trace: (seed: TraceSeed & { customerLabel?: string }) => openTrace(seed, 'sales-panel'),
          }
        : {}),
    });
    salesView.show();
  }
  if (panel === 'shipping-panel') {
    if (role !== 'ACT-SHIP' || !permissions().has('ACT-SHIP') || !self) {
      show(panel, false);
      return;
    }
    shippingView ??= createShipping({
      root: el('shipping-panel'),
      canUse: () =>
        !!self && role === 'ACT-SHIP' && permissions().has('ACT-SHIP') && !checkLocalExpiry(),
      writeBlocked,
      api: <T>(path: string, body: object, customerId: string | undefined, signal: AbortSignal) =>
        api<T>(path, body, 'ACT-SHIP', signal, customerId),
      customerChanged: (customerId) => {
        if (shippingView && !shippingView.canLeave()) return false;
        epoch++;
        shippingCustomer = customerId;
        updateControls();
        return true;
      },
      command: startShippingCommand,
      error: shippingError,
    });
    shippingView.show();
  }
  if (panel === 'production-panel') {
    if (role !== 'ACT-PLAN' || !permissions().has('ACT-PLAN') || !self) {
      show(panel, false);
      return;
    }
    productionView ??= createProduction({
      root: el('production-panel'),
      canUse: () =>
        !!self && role === 'ACT-PLAN' && permissions().has('ACT-PLAN') && !checkLocalExpiry(),
      writeBlocked,
      api: <T>(path: string, body: object, customerId: string | undefined, signal: AbortSignal) =>
        api<T>(path, body, 'ACT-PLAN', signal, customerId),
      customerChanged: (customerId) => {
        if (
          (productionView && !productionView.canLeave()) ||
          (executionView && !executionView.canLeave())
        )
          return false;
        epoch++;
        productionCustomer = customerId;
        updateControls();
        return true;
      },
      command: startProductionCommand,
      error: productionReadError,
      resume: () => readPlanningSelection(),
      hasPending: () => !!productionPending || lockedProductionPending,
      viewExecution: () => navigate('execution-panel', true),
      forgetSelection: () => {
        if (self) clearPlanningSelection(self);
      },
      remember: (selection) => {
        if (!self) return;
        try {
          sessionStorage.setItem(planningSelectionKey(self), JSON.stringify(selection));
        } catch {
          /* Scoped selection is optional; durable write recovery is separate. */
        }
      },
    });
    productionView.show();
  }
  if (panel === 'execution-panel') {
    if ((role !== 'ACT-OP' && role !== 'ACT-PLAN') || !permissions().has(role) || !self) {
      show(panel, false);
      return;
    }
    executionView ??= createExecution({
      root: el('execution-panel'),
      canUse: () =>
        !!self &&
        (role === 'ACT-OP' || role === 'ACT-PLAN') &&
        permissions().has(role) &&
        !checkLocalExpiry(),
      role: () => (role === 'ACT-PLAN' ? 'ACT-PLAN' : 'ACT-OP'),
      stations: () => self?.browser.executionStations ?? [],
      writeBlocked,
      api: <T>(path: string, body: object, customerId: string | undefined, signal: AbortSignal) =>
        api<T>(path, body, role, signal, customerId),
      customerChanged: (customerId) => {
        if (executionView && !executionView.canLeave()) return false;
        epoch++;
        executionCustomer = customerId;
        updateControls();
        return true;
      },
      command: startExecutionCommand,
      error: (error) =>
        error instanceof ApiError && error.status !== 503
          ? errorText(error)
          : 'اطلاعات اجرا اکنون در دسترس نیست؛ وضعیت را دوباره بازخوانی کنید.',
    });
    executionView.show();
    conversionView ??= createCoilConversion({
      root: el('conversion-workbench'),
      canUse: () =>
        !!self &&
        (role === 'ACT-OP' || role === 'ACT-PLAN') &&
        permissions().has(role) &&
        !checkLocalExpiry(),
      role: () => (role === 'ACT-PLAN' ? 'ACT-PLAN' : 'ACT-OP'),
      writeBlocked,
      recoveryKey: () =>
        `navard-conversion:${self?.browser.installationId}:${self?.accountId}:${role}`,
      recoverySecret: () => self?.browser.recoveryKey,
      api: <T>(path: string, body?: string | object, customerId?: string) =>
        api<T>(path, body, role, undefined, customerId).catch((error: unknown) => {
          if (error instanceof ApiError && [400, 409, 422].includes(error.status))
            return error.outcome as T;
          throw error;
        }),
    });
    void conversionView.show();
  }
  if (panel === 'inventory-panel') {
    if (role !== 'ACT-WH' || !operationalIntake() || !self) {
      show(panel, false);
      return;
    }
    inventoryView ??= createInventory({
      root: el('inventory-panel'),
      ...(self.browser.receivingLocation ? { location: self.browser.receivingLocation } : {}),
      canUse: () => !!self && role === 'ACT-WH' && operationalIntake() && !checkLocalExpiry(),
      api: <T>(path: string, body: object, signal: AbortSignal) =>
        api<T>(path, body, 'ACT-WH', signal),
      ...(traceScopes().length
        ? { trace: (seed: TraceSeed) => openTrace(seed, 'inventory-panel') }
        : {}),
    });
    inventoryView.show();
  }
  if (panel === 'final-weighing-panel') {
    if (role !== 'ACT-WH' || !operationalIntake() || !self) {
      show(panel, false);
      return;
    }
    finalWeighingView ??= createFinalWeighing({
      root: el(panel),
      canUse: () => !!self && role === 'ACT-WH' && operationalIntake() && !checkLocalExpiry(),
      writeBlocked,
      api: <T>(path: string, body: object, signal: AbortSignal) =>
        api<T>(path, body, 'ACT-WH', signal),
      command: (body: string) => startCommand('/weighing/v1/commands', body),
    });
    finalWeighingView.show();
  }
  if (panel === 'receiving-panel') {
    if (role !== 'ACT-WH' || !operationalIntake()) {
      show(panel, false);
      return;
    }
    receivingEditor ??= createReceiving({
      root: el('receiving-panel'),
      ...(self?.browser.receivingLocation ? { location: self.browser.receivingLocation } : {}),
      api: <T>(path: string, body?: object) => api<T>(path, body, 'ACT-WH'),
      catalogues: () => [...catalogues.values()].flatMap((cache) => [...cache.values()]),
      submit: async (body) => {
        await startCommand('/purchasing/receiving/confirm', body);
      },
      render: details,
      message: (text) => message(text),
      failure: (error) =>
        action(() =>
          Promise.reject(error instanceof Error ? error : new Error('Request failed')),
        )(),
    });
    receivingEditor.show();
    updateControls();
  }
  const active = panel === 'arrival-panel' ? 'lookup-panel' : panel;
  for (const button of document.querySelectorAll<HTMLButtonElement>('nav button[aria-controls]')) {
    if (button.getAttribute('aria-controls') === active && !el(panel).hidden)
      button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}
const fieldDefinitions = [
  ['materialTypeOptionId', 'نوع کالا', 'MATERIAL_TYPE'],
  ['qualityGradeOptionId', 'کیفیت (اختیاری)', 'QUALITY_GRADE'],
  ['itemNumber', 'شماره قلم (اختیاری)', 'text'],
  ['widthM', 'عرض (متر)', 'decimal'],
  ['thicknessMm', 'ضخامت (میلی‌متر)', 'decimal'],
  ['colorOptionId', 'رنگ (اختیاری)', 'COLOR'],
  ['ralColorNumber', 'شماره رئال رنگ (اختیاری)', 'text'],
  ['lengthM', 'طول (متر، اختیاری)', 'decimal'],
  ['unitWeightKg', 'وزن هر واحد (کیلوگرم، W1)', 'integer'],
  ['orderedUnitCount', 'تعداد واحد سفارش', 'integer'],
] as const;
function refreshSelects() {
  receivingEditor?.refreshCatalogues();
  document.querySelectorAll<HTMLSelectElement>('select[data-catalogue]').forEach((select) => {
    const selected = select.value;
    const kind = select.dataset.catalogue as Kind;
    const options = [...catalogues.get(kind)!.values()];
    select.replaceChildren(node('option', select.required ? 'انتخاب کنید' : 'ثبت نشده (اختیاری)'));
    select.options[0]!.value = '';
    for (const option of options) {
      const o = node('option', option.label);
      o.value = option.optionId;
      select.append(o);
    }
    select.value = selected;
  });
}
function addLine() {
  if (el('lines').children.length >= 128) {
    message('حداکثر ۱۲۸ خط در هر سفارش پذیرفته می‌شود.', 'error');
    return;
  }
  const fieldset = node('fieldset');
  const legend = node('legend');
  fieldset.append(legend);
  fieldset.className = 'order-item';
  const groups = [
    { title: 'مشخصات کالا', names: ['materialTypeOptionId', 'qualityGradeOptionId', 'itemNumber', 'colorOptionId', 'ralColorNumber'] },
    { title: 'ابعاد', names: ['widthM', 'thicknessMm', 'lengthM'] },
    { title: 'تعداد و وزن سفارش', names: ['unitWeightKg', 'orderedUnitCount'] },
  ];
  const grids = new Map<string, HTMLElement>();
  for (const group of groups) {
    fieldset.append(node('h4', group.title));
    const grid = node('div');
    grid.className = 'grid';
    fieldset.append(grid);
    for (const name of group.names) grids.set(name, grid);
  }
  for (const [name, label, type] of fieldDefinitions) {
    const optional = ['itemNumber', 'colorOptionId', 'ralColorNumber', 'lengthM', 'qualityGradeOptionId'].includes(name);
    const l = node('label', optional ? label : `${label} *`);
    const control = kinds.includes(type as Kind) ? node('select') : node('input');
    control.name = name;
    control.required = !optional;
    if (control instanceof HTMLSelectElement) control.dataset.catalogue = type;
    else {
      control.type = 'text';
      control.dir = type === 'text' ? 'auto' : 'ltr';
      control.maxLength = type === 'integer' ? 20 : type === 'decimal' ? 39 : 256;
      if (type !== 'text') {
        control.inputMode = type === 'integer' ? 'numeric' : 'decimal';
        control.pattern =
          type === 'integer' ? '[1-9][0-9]{0,19}' : '(0|[1-9][0-9]{0,19})(\\.[0-9]{1,18})?';
      }
    }
    l.append(control);
    grids.get(name)!.append(l);
  }
  const lineWeight = node('p');
  lineWeight.className = 'order-line-weight';
  fieldset.append(lineWeight);
  const remove = node('button', 'حذف قلم سفارش');
  remove.type = 'button';
  remove.className = 'secondary order-item-remove';
  remove.addEventListener('click', () => {
    if (el('lines').children.length <= 1) {
      message('سفارش باید دست‌کم یک خط داشته باشد.', 'error');
      return;
    }
    fieldset.remove();
    numberLines();
  });
  legend.append(remove);
  el('lines').append(fieldset);
  numberLines();
  refreshSelects();
}
function numberLines() {
  [...el('lines').children].forEach((f, i) => {
    const legend = f.querySelector('legend')!;
    let title = legend.querySelector('span');
    if (!title) { title = node('span'); legend.prepend(title); }
    title.textContent = `قلم سفارش ${i + 1}`;
    const remove = legend.querySelector<HTMLButtonElement>('button');
    if (remove) remove.hidden = i === 0;
  });
  updateOrderSummary();
}
function updateOrderSummary() {
  const lines = [...el('lines').children];
  const integer = (value: string) => /^[1-9][0-9]{0,19}$/u.test(value) ? BigInt(value) : undefined;
  let totalCount = 0n, totalWeight = 0n, complete = lines.length > 0;
  for (const line of lines) {
    const weight = integer(line.querySelector<HTMLInputElement>('[name="unitWeightKg"]')!.value);
    const count = integer(line.querySelector<HTMLInputElement>('[name="orderedUnitCount"]')!.value);
    const result = line.querySelector<HTMLElement>('.order-line-weight');
    if (result) result.textContent = weight !== undefined && count !== undefined ? `وزن سفارش این قلم: ${(weight * count).toString()} کیلوگرم` : 'وزن سفارش این قلم: اطلاعات کامل نیست';
    if (weight === undefined || count === undefined) complete = false;
    else { totalCount += count; totalWeight += weight * count; }
  }
  const summary = el('order-summary');
  summary.replaceChildren();
  for (const [label, value] of [
    ['تعداد اقلام', String(lines.length)],
    ['تعداد واحد سفارش', complete ? String(totalCount) : 'اطلاعات کامل نیست'],
    ['وزن سفارش (کیلوگرم)', complete ? String(totalWeight) : 'اطلاعات کامل نیست'],
  ]) {
    const item = node('div');
    item.append(node('span', label), node('strong', value));
    summary.append(item);
  }

}
el('lines').addEventListener('input', updateOrderSummary);
async function loadCatalogue(kind: Kind, more = false) {
  if (role === 'ACT-SALES' || role === 'ACT-SHIP' || role === 'ACT-PLAN') return;
  catalogueState.set(kind, 'loading');
  renderCatalogues();
  try {
    const page = await api<{ data: { items: Option[]; nextAfterId?: string } }>(
      '/purchasing/inbound-catalogues/query',
      {
        catalogue: kind,
        limit: 100,
        ...(more && catalogueCursors.get(kind) ? { afterId: catalogueCursors.get(kind) } : {}),
      },
    );
    for (const option of page.data.items) catalogues.get(kind)!.set(option.optionId, option);
    if (page.data.nextAfterId) catalogueCursors.set(kind, page.data.nextAfterId);
    else catalogueCursors.delete(kind);
    catalogueState.set(kind, 'ready');
    refreshSelects();
    renderCatalogues();
  } catch (error) {
    catalogueState.set(kind, 'error');
    renderCatalogues();
    throw error;
  }
}
function renderCatalogues() {
  const tabs = el('catalogue-tabs');
  const focusedTab =
    document.activeElement instanceof HTMLButtonElement &&
    tabs.contains(document.activeElement)
      ? document.activeElement.id
      : undefined;
  tabs.replaceChildren();
  for (const kind of kinds) {
    const tab = node('button', kindNames[kind]);
    tab.type = 'button';
    tab.id = `catalogue-tab-${kind}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(kind === selectedCatalogue));
    tab.setAttribute('aria-controls', 'catalogue-options');
    tab.tabIndex = kind === selectedCatalogue ? 0 : -1;
    tab.addEventListener('click', () => {
      selectedCatalogue = kind;
      renderCatalogues();
    });
    tab.addEventListener('keydown', (event) => {
      if (
        event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight' &&
        event.key !== 'Home' &&
        event.key !== 'End'
      )
        return;
      event.preventDefault();
      const current = kinds.indexOf(kind);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? kinds.length - 1
            : (current + (event.key === 'ArrowLeft' ? 1 : -1) + kinds.length) % kinds.length;
      selectedCatalogue = kinds[next]!;
      renderCatalogues();
      el<HTMLButtonElement>(`catalogue-tab-${selectedCatalogue}`).focus();
    });
    tabs.append(tab);
  }
  if (focusedTab) document.getElementById(focusedTab)?.focus();
  el('catalogue-options').replaceChildren();
  for (const kind of [selectedCatalogue]) {
    const section = node('section');
    el('catalogue-options').setAttribute('aria-labelledby', `catalogue-tab-${kind}`);
    const state = catalogueState.get(kind);
    if (state === 'loading' || !state) section.append(node('p', 'در حال دریافت مقادیر…'));
    if (state === 'error') section.append(node('p', 'دریافت مقادیر انجام نشد؛ دوباره تلاش کنید.'));
    const values = [...catalogues.get(kind)!.values()];
    if (values.length) {
      const table = node('table');
      const head = node('thead'),
        heading = node('tr'),
        th = node('th', 'عنوان');
      th.scope = 'col';
      heading.append(th);
      head.append(heading);
      table.append(head);
      const body = node('tbody');
      for (const value of values) {
        const row = node('tr');
        row.append(node('td', value.label));
        body.append(row);
      }
      table.append(body);
      section.append(table);
    } else if (state === 'ready') section.append(node('p', 'مقداری ثبت نشده است.'));
    if (catalogueCursors.has(kind))
      section.append(node('p', 'مقادیر بیشتری موجود است؛ فهرست کامل نیست.'));
    if (catalogueCursors.has(kind)) {
      const button = node('button', `صفحهٔ بعد ${kindNames[kind]}`);
      button.type = 'button';
      button.disabled = state === 'loading';
      button.addEventListener(
        'click',
        action(async () => {
          button.disabled = true;
          try {
            await loadCatalogue(kind, true);
          } finally {
            button.disabled = false;
          }
        }),
      );
      section.append(button);
    }
    el('catalogue-options').append(section);
  }
  refreshSelects();
}
const labels: Record<string, string> = {
  snapshotAt: 'زمان صفحهٔ بازیابی',
  orderId: 'شناسهٔ سفارش',
  orderReference: 'شماره سفارش',
  registrationDateJalali: 'تاریخ ثبت سفارش (جلالی)',
  lineId: 'شناسهٔ خط',
  position: 'ردیف اصلی',
  itemNumber: 'شماره آیتم',
  materialType: 'نوع کالا',
  materialTypeOptionId: 'نوع کالای واقعی',
  colorOptionId: 'رنگ واقعی',
  qualityGradeOptionId: 'کیفیت واقعی',
  widthM: 'عرض (متر)',
  thicknessMm: 'ضخامت (میلی‌متر)',
  color: 'رنگ',
  ralColorNumber: 'شماره رئال رنگ',
  lengthM: 'طول (متر)',
  qualityGrade: 'کیفیت',
  unitWeightKg: 'وزن سفارش هر واحد (کیلوگرم)',
  orderedUnitCount: 'تعداد سفارش',
  acceptedUnitCount: 'تعداد دریافت‌شده',
  remainingUnitCount: 'تعداد مانده',
  excessUnitCount: 'تعداد مازاد',
  variance: 'اختلاف تعداد (دریافت منهای سفارش)',
  arrivalId: 'شناسهٔ ورود محموله',
  arrivalDateJalali: 'تاریخ ورود (جلالی)',
  originNetKg: 'وزن خالص گزارش مبدأ؛ کل محموله (کیلوگرم، W2)',
  destinationNetKg: 'وزن خالص باسکول مقصد؛ کل محموله (کیلوگرم، W3)',
  weightSourceWaybillId: 'شناسهٔ بارنامهٔ مرجع وزن محموله',
  truckNumber: 'شماره کامیون',
  originatingCompany: 'شرکت ارسال کننده (مبدا)',
  driverName: 'نام راننده',
  recordedAt: 'زمان ثبت سرور',
  receivingActor: 'ثبت‌کنندهٔ دریافت',
  issuer: 'مرجع هویت',
  subject: 'شناسهٔ شخص',
  role: 'نقش',
  receivedUnitId: 'شناسهٔ واحد دریافت‌شده',
  internalSystemCode: 'شماره سیستم',
  productNumber: 'شماره محصول',
  association: 'ارتباط با سفارش',
  kind: 'نوع ارتباط',
  actual: 'مشخصات واقعی دریافت',
  original: 'مشخصات اصل سفارش',
  comparison: 'مقایسه و مغایرت',
  acceptance: 'پذیرش صریح انبار',
  confirmed: 'تأیید دریافت',
  changedW1: 'پذیرش وزن متفاوت',
  specificationMismatch: 'پذیرش مغایرت مشخصات',
  excess: 'پذیرش مازاد',
  unordered: 'پذیرش کالای سفارش‌داده‌نشده',
  locationId: 'شناسهٔ محل',
  weightEvidenceReference: 'مرجع شاهد وزن',
  waybill: 'بارنامه',
  waybillId: 'شناسهٔ بارنامه',
  reference: 'شماره سند',
  yellowCopyReference: 'شماره بارنامه حواله (برگ زرد)',
  warehouseReceipt: 'رسید انبار',
  receiptId: 'شناسهٔ رسید انبار',
  inventory: 'شناسه‌های ثبت موجودی',
  unitId: 'شناسهٔ موجودی واحد',
  lotId: 'شناسهٔ محمولهٔ موجودی',
  materialId: 'شناسهٔ مواد',
  effectId: 'شناسهٔ اثر موجودی',
  optionId: 'شناسهٔ گزینه',
  label: 'عنوان',
  differences: 'تفاوت‌ها',
  ordered: 'سفارش',
  received: 'دریافت',
  status: 'وضعیت',
  state: 'وضعیت مقایسه',
  weightProvenance: 'منشأ وزن',
  calendar: 'تقویم',
  calendarProfile: 'مبنای تقویم',
};
function details(
  data: Record<string, unknown>,
  exclude: string[] = [],
  actual = false,
): HTMLElement {
  const dl = node('dl');
  for (const [name, value] of Object.entries(data)) {
    if (exclude.includes(name)) continue;
    dl.append(node('dt', labels[name] ?? name));
    const dd = node('dd');
    if (value && typeof value === 'object' && !Array.isArray(value))
      dd.append(details(value as Record<string, unknown>, [], name === 'actual'));
    else if (Array.isArray(value)) dd.textContent = value.map((v) => textValue(v, name)).join('، ');
    else {
      dd.textContent = textValue(value, name, actual || name === 'actual');
      dd.dir = 'auto';
    }
    dl.append(dd);
  }
  return dl;
}
function table(rows: Record<string, unknown>[], columns: string[]) {
  const wrap = node('div');
  wrap.className = 'scroll';
  wrap.tabIndex = 0;
  wrap.setAttribute('aria-label', 'جدول؛ برای دیدن تمام ستون‌ها پیمایش کنید');
  const t = node('table');
  const head = node('tr');
  for (const c of columns) {
    const th = node('th', labels[c] ?? c);
    th.scope = 'col';
    head.append(th);
  }
  const thead = node('thead');
  thead.append(head);
  t.append(thead);
  const body = node('tbody');
  for (const row of rows) {
    const tr = node('tr');
    for (const c of columns) {
      const td = node('td', textValue(row[c], c));
      td.dir = 'auto';
      if (
        ['widthM', 'thicknessMm', 'lengthM', 'unitWeightKg', 'orderedUnitCount', 'lineId'].includes(
          c,
        )
      )
        td.className = 'exact';
      tr.append(td);
    }
    body.append(tr);
  }
  t.append(body);
  wrap.append(t);
  return wrap;
}
const originalColumns = [
  'position',
  'itemNumber',
  'materialType',
  'widthM',
  'thicknessMm',
  'color',
  'ralColorNumber',
  'lengthM',
  'qualityGrade',
  'unitWeightKg',
  'orderedUnitCount',
];
async function readOrder(path: string, body?: object) {
  message('در حال بازیابی اصل ثبت‌شده…');
  clearBusiness();
  const read = orderRead;
  const result = await api<{ data: Order }>(path, body);
  if (read !== orderRead) throw new Stale();
  currentOrder = result.data;
  const root = el('order-result');
  root.append(
    node('h3', 'اصل ثبت‌شدهٔ سفارش (فقط خواندنی)'),
    table(result.data.lines, originalColumns),
  );
  const technical = node('details');
  technical.append(node('summary', 'شناسه‌های فنی'), details({ orderId: result.data.orderId }), table(result.data.lines, ['position', 'lineId']));
  root.append(technical);
  const total = result.data.lines.reduce((sum, line) => {
    const value = String(line.orderedUnitCount ?? '');
    return /^\d+$/u.test(value) ? sum + BigInt(value) : sum;
  }, 0n);
  const valid = result.data.lines.every(line => /^\d+$/u.test(String(line.orderedUnitCount ?? '')) && /^\d+$/u.test(String(line.unitWeightKg ?? '')));
  const weight = valid ? result.data.lines.reduce((sum,line)=>sum+BigInt(String(line.orderedUnitCount))*BigInt(String(line.unitWeightKg)),0n) : undefined;
  const summary = el('lookup-summary');
  const heading = node('div');
  heading.className = 'lookup-order-heading';
  const date = node('bdi', String(result.data.registrationDateJalali).replace(/-/gu, '/'));
  date.dir = 'ltr';
  const dateLabel = node('p', 'تاریخ ثبت: ');
  dateLabel.append(date);
  heading.append(node('h3', `سفارش ${result.data.orderReference}`), dateLabel);
  const metrics = node('div');
  metrics.className = 'lookup-metrics';
  for (const [label, value] of [
    ['تعداد اقلام سفارش', result.data.lines.length.toLocaleString('fa-IR')],
    ['تعداد واحد سفارش', valid ? total.toLocaleString('fa-IR') : 'ناموجود'],
    ['وزن کل سفارش', weight === undefined ? 'ناموجود' : `${weight.toLocaleString('fa-IR')} کیلوگرم`],
  ]) {
    const card = node('div');
    card.append(node('span', label), node('strong', value));
    metrics.append(card);
  }
  summary.replaceChildren(heading, metrics, node('p', 'جمع دریافت‌شده و ماندهٔ کل در دسترس نیست؛ صفحه‌ها زمان مشاهدهٔ جداگانه دارند. وزن سفارش با وزن واقعی دریافت و موجودی متفاوت است.'));
  show('lookup-summary', true);
  show('receiving', false);
  show('lookup-tabs', true);
  for (const id of ['lookup-tab-details', 'lookup-tab-progress', 'lookup-tab-history']) {
    el(id).setAttribute('aria-selected', String(id === 'lookup-tab-details'));
    el<HTMLButtonElement>(id).tabIndex = id === 'lookup-tab-details' ? 0 : -1;
  }
  navigate('lookup-panel');
  message('اصل سفارش از سرور بازیابی شد.', 'success');
}
async function loadReceiving(more: boolean) {
  if (!currentOrder) return;
  const read = ++receivingRead;
  const button = el<HTMLButtonElement>('more-receiving');
  const refresh = el<HTMLButtonElement>('refresh-receiving');
  button.disabled = true;
  refresh.disabled = true;
  el<HTMLSelectElement>('receiving-view').disabled = true;
  if (!more) {
    receivingCursor = undefined;
    receivingCount = 0;
    receivingPage = 0;
    arrivals.clear();
    el('receiving-result').replaceChildren();
  }
  el('receiving-status').textContent = 'در حال دریافت صفحه…';
  try {
    const view = input('receiving-view');
    const page = await api<{ data: Page }>('/purchasing/receiving/orders/query', {
      orderId: currentOrder.orderId,
      view,
      limit: 20,
      ...(more && receivingCursor ? { afterId: receivingCursor } : {}),
    });
    if (read !== receivingRead) throw new Stale();
    const section = node('section');
    receivingPage++;
    if (page.data.items.length || page.data.nextAfterId || more) section.append(
      node(
        'h4',
        `${view === 'LINES' ? 'اقلام و ماندهٔ سفارش' : 'واحدهای دریافت‌شده و مغایرت‌ها'} · صفحهٔ ${receivingPage} · ${page.data.snapshotAt ? new Date(page.data.snapshotAt).toLocaleString('fa-IR-u-ca-persian', {timeZone:'Asia/Tehran'}) : 'زمان دریافت ناموجود'}`,
      ),
    );
    else section.append(node('p', `زمان مشاهده: ${page.data.snapshotAt ? new Date(page.data.snapshotAt).toLocaleString('fa-IR-u-ca-persian', {timeZone:'Asia/Tehran'}) : 'ناموجود'}`));
    if (view === 'LINES')
      section.append(
        table(page.data.items, [
          'position', 'itemNumber', 'materialType',
          'orderedUnitCount',
          'acceptedUnitCount',
          'remainingUnitCount',
          'excessUnitCount',
          'variance',
        ]),
      );
    else
      for (const row of page.data.items) {
        const header = row.arrival as Record<string, unknown>;
        if (!arrivals.has(String(header.arrivalId))) {
          arrivals.add(String(header.arrivalId));
          const arrival = node('details');
          arrival.append(
            node('summary', `اطلاعات مشترک کل محموله · ${textValue(header.arrivalDateJalali)}`),
            details(header),
          );
          section.append(arrival);
        }
        const unit = node('details');
        unit.append(
          node(
            'summary',
            `شماره سیستم: ${textValue(row.internalSystemCode)} · شماره محصول: ${textValue(row.productNumber)}`,
          ),
          details(row, ['arrival']),
        );
        section.append(unit);
      }
    el('receiving-result').append(section);
    receivingCount += page.data.items.length;
    receivingCursor = page.data.nextAfterId;
    show('more-receiving', !!receivingCursor);
    el('receiving-status').textContent = receivingCount
      ? `${receivingCount} مورد نمایش داده شد. ${receivingCursor ? 'صفحهٔ بعد موجود است.' : 'پایان نتایج.'} هر صفحه وضعیت زمان بازیابی خود را دارد.`
      : view === 'LINES' ? 'پیشرفتی برای نمایش وجود ندارد.' : 'دریافتی برای این سفارش ثبت نشده است.';
  } catch (error) {
    if (read === receivingRead)
      el('receiving-status').textContent =
        'دریافت صفحه کامل نشد. برای ادامه دوباره همین صفحه را بگیرید.';
    if (error instanceof Stale) return;
    if (read === receivingRead) message('دریافت اطلاعات انجام نشد؛ برای تلاش دوباره تازه‌سازی را انتخاب کنید.', 'error');
  } finally {
    if (read === receivingRead) {
      button.disabled = false;
      refresh.disabled = false;
      el<HTMLSelectElement>('receiving-view').disabled = false;
    }
  }
}
async function readArrival(arrivalId: string, onConfirmed?: () => void) {
  const generation = epoch;
  const read = ++receivingRead;
  const root = el('arrival-result');
  root.replaceChildren();
  navigate('arrival-panel');
  message('در حال بازیابی دریافت قطعی و شناسه‌های اثر موجودی…');
  let cursor: string | undefined,
    pageNumber = 0,
    count = 0;
  const linkedOrders = new Set<string>();
  do {
    const result = await api<{ data: Page & { arrival: Record<string, unknown> } }>(
      '/purchasing/receiving/arrivals/query',
      { arrivalId, limit: 20, ...(cursor ? { afterId: cursor } : {}) },
      'ACT-WH',
    );
    if (generation !== epoch || read !== receivingRead) throw new Stale();
    if (pageNumber === 0)
      root.append(
        node('h3', 'اطلاعات مشترک کل محموله — W2/W3 بین واحدها تقسیم نمی‌شوند'),
        details(result.data.arrival),
      );
    const section = node('section');
    section.append(
      node(
        'h3',
        `واحدهای قطعی · صفحهٔ ${++pageNumber} · زمان این صفحه: ${result.data.snapshotAt ?? 'از سرور ارائه نشده است'}`,
      ),
    );
    for (const row of result.data.items) {
      const unit = node('details');
      unit.open = true;
      unit.append(
        node(
          'summary',
          `شماره سیستم: ${textValue(row.internalSystemCode)} · شماره محصول: ${textValue(row.productNumber)}`,
        ),
        details(row, ['arrival']),
      );
      section.append(unit);
      const association = row.association as { kind: string; orderId?: string };
      if (association.orderId) linkedOrders.add(association.orderId);
    }
    if (!result.data.items.length) section.append(node('p', 'این صفحه واحدی ندارد.'));
    root.append(section);
    count += result.data.items.length;
    cursor = result.data.nextAfterId;
  } while (cursor);
  // Exhausted canonical arrival pages establish receipt independently of the
  // supplementary order-progress reads below. Their failure cannot undo it.
  onConfirmed?.();
  message(
    `دریافت تأییدشده از سرور بازیابی شد: ${count} واحد؛ پایان تمام صفحات. شناسه‌های موجودی شاهد اثر ثبت‌شده‌اند. هر صفحه وضعیت زمان بازیابی خود را دارد.`,
    'success',
  );
  for (const orderId of linkedOrders) {
    const progress = node('section');
    root.append(progress);
    const loadProgress = async () => {
      let afterId: string | undefined,
        page = 0;
      progress.replaceChildren(node('h3', 'پیشرفت و ماندهٔ سفارش مرتبط'));
      try {
        do {
          const result = await api<{ data: Page }>(
            '/purchasing/receiving/orders/query',
            { orderId, view: 'LINES', limit: 20, ...(afterId ? { afterId } : {}) },
            'ACT-WH',
          );
          if (generation !== epoch || read !== receivingRead) throw new Stale();
          progress.append(
            node(
              'h4',
              `صفحهٔ ${++page} · زمان این صفحه: ${result.data.snapshotAt ?? 'از سرور ارائه نشده است'}`,
            ),
            table(result.data.items, [
              ...originalColumns,
              'acceptedUnitCount',
              'remainingUnitCount',
              'excessUnitCount',
              'variance',
            ]),
          );
          afterId = result.data.nextAfterId;
        } while (afterId);
      } catch (error) {
        // api() locks on 401/403 and rejects expired/stale continuations. Never
        // turn those into a warning that could resurrect cleared business data.
        if (generation !== epoch || read !== receivingRead) throw new Stale();
        if (error instanceof Stale) throw error;
        const warning = node(
          'p',
          'دریافت قطعی است؛ بازیابی پیشرفت و ماندهٔ این سفارش کامل نشد. ماندهٔ نمایش‌داده‌شده ممکن است کامل یا تازه نباشد. فقط اطلاعات را دوباره بازیابی کنید؛ ثبت دریافت را تکرار نکنید.',
        );
        warning.setAttribute('role', 'status');
        const refresh = node('button', 'بازیابی دوبارهٔ پیشرفت سفارش');
        refresh.type = 'button';
        refresh.addEventListener(
          'click',
          action(async () => {
            if (generation !== epoch || read !== receivingRead) return;
            await loadProgress();
          }),
        );
        progress.append(warning, refresh);
      }
    };
    await loadProgress();
  }
}
async function dispatchPending() {
  const intent = pending,
    actor = self;
  if (
    !legacyRecoveryAllowed() ||
    !intent ||
    !actor ||
    intent.accountId !== actor.accountId ||
    intent.personId !== actor.personId ||
    !permissions().has(intent.role)
  )
    return;
  const generation = epoch;
  let receivingAccepted = false,
    receivingResolved = false,
    documentaryAccepted = false;
  busy = true;
  updateControls();
  message('در حال ثبت یا پیگیری همان درخواست…');
  try {
    const result = await api<Outcome>(intent.path, intent.body, intent.role);
    if (result.status !== 'completed' || result.result?.outcome !== 'accepted')
      throw new ApiError(503);
    const command = JSON.parse(intent.body) as {
      target: { id: string };
      payload: { catalogue: Kind; label: string };
    };
    if (intent.path === '/purchasing/operational-orders') {
      await readOrder('/purchasing/operational-orders/' + command.target.id);
      el<HTMLFormElement>('order-form').reset();
      el('lines').replaceChildren();
      addLine();
    } else if (intent.path === '/purchasing/purchases' || intent.path === '/purchasing/proformas') {
      documentaryAccepted = true;
      navigate('purchase-evidence-panel');
      try {
        await ensurePurchaseEvidence().showRecord(
          intent.path === '/purchasing/purchases' ? 'purchases' : 'proformas',
          command.target.id,
        );
      } catch (error) {
        if (error instanceof Stale) throw error;
        throw new DocumentaryReadbackError();
      }
    } else if (intent.path === '/finance/invoice-evidence') {
      documentaryAccepted = true;
      navigate('invoice-evidence-panel');
      try {
        await ensureInvoiceEvidence().showRecord(command.target.id);
      } catch (error) {
        if (error instanceof Stale) throw error;
        throw new DocumentaryReadbackError();
      }
    } else if (intent.path === '/purchasing/receiving/confirm') {
      receivingAccepted = true;
      await readArrival(command.target.id, () => {
        if (
          generation !== epoch ||
          self !== actor ||
          pending !== intent ||
          !permissions().has(intent.role) ||
          checkLocalExpiry()
        )
          throw new Stale();
        sessionStorage.removeItem(pendingSlot);
        pending = undefined;
        lockedPending = false;
        receivingResolved = true;
        receivingEditor?.clear();
        busy = false;
        updateControls();
      });
      // Supplementary progress may outlive navigation or a newer command.
      // This exact intent was already terminally resolved at canonical readback.
      return true;
    } else if (intent.path === '/weighing/v1/commands') {
      message('وزن نهایی ثبت شد. فهرست را برای مشاهدهٔ نتیجه تازه‌سازی کنید.', 'success');
    } else {
      // Canonical exact-label lookup, not a local optimistic option or get-or-create.
      const options = await api<{ data: { items: Option[] } }>(
        '/purchasing/inbound-catalogues/query',
        { catalogue: command.payload.catalogue, exactLabel: command.payload.label },
        intent.role,
      );
      for (const option of options.data.items)
        catalogues.get(option.catalogue)!.set(option.optionId, option);
      refreshSelects();
      renderCatalogues();
      message('گزینه مستقل از سفارش ثبت و از سرور بازیابی شد.', 'success');
    }
    sessionStorage.removeItem(pendingSlot);
    pending = undefined;
    lockedPending = false;
    return true;
  } catch (error) {
    if (
      !receivingAccepted &&
      !documentaryAccepted &&
      error instanceof ApiError &&
      [400, 422].includes(error.status)
    ) {
      const command = JSON.parse(intent.body) as { payload: { catalogue: Kind; label: string } };
      const isReceiving = intent.path === '/purchasing/receiving/confirm';
      if (
        intent.path === '/purchasing/inbound-catalogues' &&
        error.status === 422 &&
        error.outcome?.result?.family === 'GUARD_IDEMPOTENT_DUP'
      ) {
        const selected = await api<{ data: { items: Option[] } }>(
          '/purchasing/inbound-catalogues/query',
          { catalogue: command.payload.catalogue, exactLabel: command.payload.label },
          intent.role,
        );
        for (const option of selected.data.items)
          catalogues.get(option.catalogue)!.set(option.optionId, option);
        refreshSelects();
        renderCatalogues();
        message('عنوان دقیق قبلاً ثبت شده است؛ گزینهٔ موجود برای انتخاب بارگذاری شد.', 'success');
      } else if (!isReceiving)
        message(
          ['/purchasing/purchases', '/purchasing/proformas'].includes(intent.path)
            ? purchaseEvidenceError(error)
            : intent.path === '/finance/invoice-evidence'
              ? invoiceEvidenceError(error)
              : errorText(error),
          'error',
        );
      sessionStorage.removeItem(pendingSlot);
      pending = undefined;
      if (isReceiving) {
        const mapped = receivingEditor?.reject(error.outcome?.result?.message);
        message(
          mapped
            ? 'دریافت ثبت نشد. موارد مشخص‌شده در فرم را بررسی کنید.'
            : 'دریافت ثبت نشد. جزئیات این ورود را بررسی کنید. اگر مشکل ادامه دارد، با مسئول سامانه تماس بگیرید.',
          'error',
        );
      }
      return false;
    } else throw error;
  } finally {
    if (!receivingResolved && generation === epoch && (!pending || pending === intent)) {
      busy = false;
      updateControls();
    }
  }
}
async function startCommand(path: string, body: string) {
  if (writeBlocked() || !self?.browser.recoveryKey) return;
  if (role !== 'ACT-PROC' && role !== 'ACT-WH' && role !== 'ACT-SALES') return;
  if (role === 'ACT-SALES' && (path !== '/finance/invoice-evidence' || !canWriteInvoiceEvidence()))
    return;
  if (path === '/finance/invoice-evidence' && role !== 'ACT-SALES') return;
  if (path === '/weighing/v1/commands' && role !== 'ACT-WH') return;
  const actor = self,
    generation = epoch;
  busy = true;
  updateControls();
  try {
    const intent: Intent = Object.freeze({
      accountId: actor.accountId,
      personId: actor.personId,
      role,
      path,
      body,
    });
    const encrypted = await sealIntent(intent, actor.browser.recoveryKey!);
    if (generation !== epoch || self !== actor || checkLocalExpiry()) throw new Stale();
    if (storedIntentPresent()) throw new RecoveryStorageError();
    // Storage denial/quota failure must prevent the very first dispatch.
    sessionStorage.setItem(pendingSlot, encrypted);
    pending = intent;
  } catch (error) {
    if (generation === epoch) {
      busy = false;
      updateControls();
    }
    if (error instanceof Stale) throw error;
    throw new RecoveryStorageError();
  }
  return await dispatchPending();
}
function ensurePurchaseEvidence() {
  purchaseEvidenceView ??= createPurchaseEvidence({
    root: el('purchase-evidence-panel'),
    canUse: () => !!self && role === 'ACT-PROC' && operationalIntake() && !checkLocalExpiry(),
    writeBlocked,
    api: <T>(path: string, signal: AbortSignal) => api<T>(path, undefined, 'ACT-PROC', signal),
    command: async (path, body) => {
      let accepted: boolean | undefined;
      try {
        accepted = await startCommand(path, body);
      } catch (error) {
        if (!(error instanceof Stale)) message(purchaseEvidenceError(error), 'error');
        throw error;
      }
      if (accepted !== true) throw new Error('Purchasing evidence not accepted');
    },
  });
  return purchaseEvidenceView;
}
function purchaseEvidenceError(error: unknown): string {
  if (!(error instanceof ApiError)) return errorText(error);
  if (error.status === 409 || error.outcome?.result?.family === 'GUARD_CONFLICT')
    return 'هویت یا مشخصات سند با ثبت قبلی تعارض دارد. سند قطعی را با همان شناسه بازیابی کنید.';
  if (error.outcome?.result?.family === 'GUARD_IDEMPOTENT_DUP')
    return 'این شناسهٔ سند قبلاً ثبت شده است. سند موجود را بازیابی کنید.';
  if (error.outcome?.result?.family === 'GUARD_STATE')
    return 'خرید مرتبط در محدودهٔ مجاز موجود نیست. شناسهٔ خرید را بازیابی و دوباره بررسی کنید.';
  if (error.status === 400 || error.status === 422)
    return 'ثبت سند پذیرفته نشد. مرجع سند، شرح مواد، طول متن و تاریخ واقعی میلادی YYYY-MM-DD را بررسی کنید.';
  return errorText(error);
}
function invoiceEvidenceError(error: unknown): string {
  if (!(error instanceof ApiError)) return errorText(error);
  if (error.status === 409 || error.outcome?.result?.family === 'GUARD_CONFLICT')
    return 'هویت یا مشخصات این شاهد با ثبت قبلی تعارض دارد. سند قطعی را با همان شناسه بازیابی کنید.';
  if (error.outcome?.result?.family === 'GUARD_IDEMPOTENT_DUP')
    return 'این شناسهٔ شاهد قبلاً ثبت شده است. شاهد موجود را بازیابی کنید.';
  if (error.status === 400 || error.status === 422)
    return 'ثبت شاهد پذیرفته نشد. مرجع صورتحساب، تاریخ میلادی و تطابق شناسهٔ سفارش و مشتری را بررسی کنید.';
  return errorText(error);
}
function ensureInvoiceEvidence() {
  invoiceEvidenceView ??= createInvoiceEvidence({
    root: el('invoice-evidence-panel'),
    canUse: canInvoiceEvidence,
    canWrite: canWriteInvoiceEvidence,
    writeBlocked,
    api: <T>(path: string, signal: AbortSignal) => api<T>(path, undefined, role, signal),
    command: async (body) => {
      let accepted: boolean | undefined;
      try {
        accepted = await startCommand('/finance/invoice-evidence', body);
      } catch (error) {
        if (!(error instanceof Stale)) message(invoiceEvidenceError(error), 'error');
        throw error;
      }
      if (accepted !== true) throw new Error('Invoice evidence not accepted');
    },
  });
  return invoiceEvidenceView;
}
function salesReadError(error: unknown): string {
  if (!(error instanceof ApiError) || error.status >= 500)
    return 'دریافت اطلاعات کامل نشد. ارتباط را بررسی و دریافت اطلاعات را دوباره انجام دهید.';
  if (error.status === 400)
    return 'فیلتر جست‌وجو معتبر نیست. شماره سفارش یا مشخصات جست‌وجو را بررسی کنید.';
  if (error.status === 404) return 'اطلاعات موردنظر در دسترس نیست؛ فهرست را تازه‌سازی کنید.';
  return errorText(error);
}
function salesError(error: unknown): string {
  if (!(error instanceof ApiError)) return errorText(error);
  const family = error.outcome?.result?.family;
  if (family === 'GUARD_STATE')
    return 'وضعیت سفارش یا ارزیابی تغییر کرده است. اطلاعات را تازه‌سازی و اقدام مجاز را دوباره بررسی کنید.';
  if (family === 'GUARD_INVARIANT')
    return 'تقاضا یا انتخاب موجودی پذیرفته نشد. کیلوگرم کامل، مشخصات اقلام و موجودی مشاهده‌شده را بازبینی کنید.';
  if (family === 'GUARD_IDEMPOTENT_DUP')
    return 'این عملیات قبلاً ثبت شده است. نتیجهٔ اصلی را از سرور بازیابی کنید؛ ثبت تازه انجام نشد.';
  if (family === 'GUARD_CONFLICT' || error.status === 409)
    return 'هویت یا مشخصات این درخواست با ثبت قبلی تعارض دارد. اطلاعات قطعی را بازیابی کنید؛ تاریخچه بازنویسی نشد.';
  return error.status === 400 || error.status === 422
    ? 'درخواست فروش پذیرفته نشد. قالب فیلدها، انتخاب مشتری و اندازهٔ کامل درخواست را بررسی کنید.'
    : errorText(error);
}
function finishSalesIntent(intent: SalesIntent, outcome: 'accepted' | 'rejected'): boolean {
  if (salesPending !== intent) return false;
  salesTerminal = { intent, outcome };
  // Resolve this exact intent before any supplementary read can fail or outlive navigation.
  try {
    sessionStorage.removeItem(salesPendingSlot);
    lockedSalesPending = false;
    salesPending = undefined;
    salesTerminal = undefined;
    return true;
  } catch {
    lockedSalesPending = false;
    message(
      'نتیجهٔ ثبت قطعی دریافت شد، اما پاک‌کردن پیگیری محلی کامل نشد. ثبت تازه مسدود است؛ پس از برقراری ذخیره‌سازی، همان نتیجه را پیگیری کنید.',
      'error',
    );
    return false;
  }
}
async function dispatchSalesPending(): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const intent = salesPending;
  if (!intent || !salesRecoveryAllowed() || busy || checkLocalExpiry()) return 'uncertain';
  if (salesTerminal?.intent === intent) {
    const outcome = salesTerminal.outcome;
    finishSalesIntent(intent, outcome);
    updateControls();
    return outcome;
  }
  const generation = epoch;
  const owner = Symbol('sales-dispatch');
  salesWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const result = await api<Outcome>(
      intent.path,
      intent.body,
      'ACT-SALES',
      undefined,
      intent.customerId,
    );
    if (generation !== epoch || salesPending !== intent || !salesRecoveryAllowed())
      throw new Stale();
    if (result.status !== 'completed' || result.result?.outcome !== 'accepted')
      throw new ApiError(503);
    if (finishSalesIntent(intent, 'accepted')) message('');
    return 'accepted';
  } catch (error) {
    if (generation !== epoch || salesPending !== intent || error instanceof Stale)
      return 'uncertain';
    if (error instanceof ApiError && [400, 409, 422].includes(error.status)) {
      if (finishSalesIntent(intent, 'rejected')) message(salesError(error), 'error');
      return 'rejected';
    }
    if ((JSON.parse(intent.body) as { command: string }).command !== 'ApproveMakeDemand')
      message(salesError(error), 'error');
    return 'uncertain';
  } finally {
    if (salesWriteOwner === owner) {
      salesWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
}
async function startSalesCommand(
  body: string,
  customerId: string,
): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const actor = self,
    generation = epoch;
  if (
    !actor?.browser.recoveryKey ||
    role !== 'ACT-SALES' ||
    !permissions().has('ACT-SALES') ||
    customerId !== salesCustomer ||
    writeBlocked() ||
    checkLocalExpiry()
  )
    return 'rejected';
  if (!salesCommandFits(body)) {
    message(
      'اندازهٔ کامل درخواست از حد مجاز بیشتر است. تعداد اقلام یا متن را کاهش دهید؛ هیچ داده‌ای کوتاه یا ارسال نشد.',
      'error',
    );
    return 'rejected';
  }
  const owner = Symbol('sales-encryption');
  salesWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const intent: SalesIntent = Object.freeze({
      installationId: actor.browser.installationId,
      authorityScopeId: actor.browser.authorityScopeId,
      accountId: actor.accountId,
      personId: actor.personId,
      role: 'ACT-SALES',
      customerId,
      path: '/sales/v1/commands',
      body,
    });
    const encrypted = await sealSalesIntent(intent, actor.browser.recoveryKey);
    if (
      generation !== epoch ||
      self !== actor ||
      customerId !== salesCustomer ||
      checkLocalExpiry()
    )
      throw new Stale();
    if (storedIntentPresent()) throw new RecoveryStorageError();
    sessionStorage.setItem(salesPendingSlot, encrypted);
    salesPending = intent;
  } catch (error) {
    if (generation === epoch && !(error instanceof Stale))
      message(errorText(new RecoveryStorageError()), 'error');
    return 'rejected';
  } finally {
    if (salesWriteOwner === owner) {
      salesWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
  return dispatchSalesPending();
}
function reservationError(error: unknown): string {
  if (!(error instanceof ApiError)) return errorText(error);
  if (error.outcome?.result?.family === 'GUARD_CONFLICT')
    return 'فعال‌سازی یا درخواست با وضعیت فعلی سازگار نیست؛ موجودی یا اولویت ممکن است تغییر کرده باشد. درخواست ذخیره‌شده باقی است و قابل تغییر نیست. جزئیات را تازه‌سازی کنید.';
  if (error.outcome?.result?.family === 'GUARD_IDEMPOTENT_DUP')
    return 'این اقدام قبلاً ثبت شده است؛ وضعیت فعلی رزرو را از سرور دریافت کنید. نتیجه قدیمی، تضمین وضعیت فعال کنونی نیست.';
  if (error.outcome?.result?.family === 'GUARD_STATE')
    return 'وضعیت رزرو تغییر کرده است؛ اطلاعات را تازه‌سازی کنید.';
  if (error.outcome?.result?.family === 'GUARD_INVARIANT')
    return 'درخواست با تقاضای تأییدشده، انتخاب اصلی یا ظرفیت قلم سازگار نیست. تغییری به قصد موجود اضافه نکنید.';
  return errorText(error);
}
function finishReservationIntent(
  intent: ReservationIntent,
  outcome: 'accepted' | 'rejected',
): boolean {
  if (reservationPending !== intent) return false;
  reservationTerminal = { intent, outcome };
  // Resolve this exact intent before any supplementary read can fail or outlive navigation.
  try {
    sessionStorage.removeItem(reservationPendingSlot);
    lockedReservationPending = false;
    reservationPending = undefined;
    reservationTerminal = undefined;
    return true;
  } catch {
    lockedReservationPending = false;
    message(
      'نتیجهٔ ثبت قطعی دریافت شد، اما پاک‌کردن پیگیری محلی کامل نشد. ثبت تازه مسدود است؛ پس از برقراری ذخیره‌سازی، همان نتیجه را پیگیری کنید.',
      'error',
    );
    return false;
  }
}
async function dispatchReservationPending(): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const intent = reservationPending;
  if (!intent || !reservationRecoveryAllowed() || busy || checkLocalExpiry()) return 'uncertain';
  if (reservationTerminal?.intent === intent) {
    const outcome = reservationTerminal.outcome;
    finishReservationIntent(intent, outcome);
    updateControls();
    return outcome;
  }
  const generation = epoch;
  const owner = Symbol('reservation-dispatch');
  reservationWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const result = await api<Outcome>(
      intent.path,
      intent.body,
      'ACT-SALES',
      undefined,
      intent.customerId,
    );
    if (generation !== epoch || reservationPending !== intent || !reservationRecoveryAllowed())
      throw new Stale();
    if (result.status !== 'completed' || result.result?.outcome !== 'accepted')
      throw new ApiError(503);
    if (finishReservationIntent(intent, 'accepted'))
      message('عملیات رزرو قطعی شد؛ وضعیت فعلی را از سرور دریافت کنید.', 'success');
    return 'accepted';
  } catch (error) {
    if (generation !== epoch || reservationPending !== intent || error instanceof Stale)
      return 'uncertain';
    if (error instanceof ApiError && [400, 409, 422].includes(error.status)) {
      if (finishReservationIntent(intent, 'rejected')) message(reservationError(error), 'error');
      return 'rejected';
    }
    message(reservationError(error), 'error');
    return 'uncertain';
  } finally {
    if (reservationWriteOwner === owner) {
      reservationWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
}
async function startReservationCommand(
  body: string,
  customerId: string,
): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const actor = self,
    generation = epoch;
  if (
    !actor?.browser.recoveryKey ||
    role !== 'ACT-SALES' ||
    !permissions().has('ACT-SALES') ||
    customerId !== salesCustomer ||
    writeBlocked() ||
    checkLocalExpiry()
  )
    return 'rejected';
  if (new TextEncoder().encode(body).length > 4096) {
    message(
      'اندازهٔ کامل درخواست از ۴۰۹۶ بایت بیشتر است. تعداد اقلام یا متن را کاهش دهید؛ هیچ داده‌ای کوتاه یا ارسال نشد.',
      'error',
    );
    return 'rejected';
  }
  const owner = Symbol('reservation-encryption');
  reservationWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const intent: ReservationIntent = Object.freeze({
      installationId: actor.browser.installationId,
      authorityScopeId: actor.browser.authorityScopeId,
      accountId: actor.accountId,
      personId: actor.personId,
      role: 'ACT-SALES',
      customerId,
      path: '/reservations/v1/commands',
      body,
    });
    const encrypted = await sealReservationIntent(intent, actor.browser.recoveryKey);
    if (
      generation !== epoch ||
      self !== actor ||
      customerId !== salesCustomer ||
      checkLocalExpiry()
    )
      throw new Stale();
    if (storedIntentPresent()) throw new RecoveryStorageError();
    sessionStorage.setItem(reservationPendingSlot, encrypted);
    if (sessionStorage.getItem(reservationPendingSlot) !== encrypted)
      throw new RecoveryStorageError();
    // Publish a dispatchable intent only after exact durable ciphertext readback.
    reservationPending = intent;
  } catch (error) {
    if (generation === epoch && !(error instanceof Stale)) {
      lockedReservationPending = true;
      message(errorText(new RecoveryStorageError()), 'error');
      return 'uncertain';
    }
    return 'rejected';
  } finally {
    if (reservationWriteOwner === owner) {
      reservationWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
  return dispatchReservationPending();
}
function shippingError(error: unknown): string {
  if (error instanceof ApiError && error.outcome?.result?.family === 'GUARD_IDEMPOTENT_DUP')
    return 'این اقدام قبلاً ثبت شده است؛ وضعیت فعلی را بازخوانی کنید.';
  if (error instanceof ApiError && error.status === 422)
    return 'فرمان ارسال رد شد؛ وضعیت بسته، محموله، رزرو و مانده سفارش را بازخوانی کنید. فرمان بعدی خودکار اجرا نمی‌شود.';
  if (error instanceof ApiError && error.status === 503)
    return 'نتیجه فرمان نامشخص است. فقط همان فرمان با همان کلید را از بخش بازیابی پیگیری کنید.';
  return errorText(error);
}
function finishShippingIntent(intent: ShippingIntent, outcome: 'accepted' | 'rejected'): boolean {
  if (shippingPending !== intent) return false;
  shippingTerminal = { intent, outcome };
  // Resolve this exact intent before any supplementary read can fail or outlive navigation.
  try {
    sessionStorage.removeItem(shippingPendingSlot);
    lockedShippingPending = false;
    shippingPending = undefined;
    shippingTerminal = undefined;
    return true;
  } catch {
    lockedShippingPending = false;
    message(
      'نتیجهٔ ثبت قطعی دریافت شد، اما پاک‌کردن پیگیری محلی کامل نشد. ثبت تازه مسدود است؛ پس از برقراری ذخیره‌سازی، همان نتیجه را پیگیری کنید.',
      'error',
    );
    return false;
  }
}
async function dispatchShippingPending(): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const intent = shippingPending;
  if (!intent || !shippingRecoveryAllowed() || busy || checkLocalExpiry()) return 'uncertain';
  if (shippingTerminal?.intent === intent) {
    const outcome = shippingTerminal.outcome;
    finishShippingIntent(intent, outcome);
    updateControls();
    return outcome;
  }
  const generation = epoch;
  const owner = Symbol('shipping-dispatch');
  shippingWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const result = await api<Outcome>(
      intent.path,
      intent.body,
      'ACT-SHIP',
      undefined,
      intent.customerId,
    );
    if (generation !== epoch || shippingPending !== intent || !shippingRecoveryAllowed())
      throw new Stale();
    if (result.status !== 'completed' || result.result?.outcome !== 'accepted')
      throw new ApiError(503);
    if (finishShippingIntent(intent, 'accepted'))
      message('عملیات بسته‌بندی و ارسال قطعی شد؛ وضعیت فعلی را از سرور دریافت کنید.', 'success');
    return 'accepted';
  } catch (error) {
    if (generation !== epoch || shippingPending !== intent || error instanceof Stale)
      return 'uncertain';
    if (error instanceof ApiError && [400, 409, 422].includes(error.status)) {
      if (finishShippingIntent(intent, 'rejected')) message(shippingError(error), 'error');
      return 'rejected';
    }
    message(shippingError(error), 'error');
    return 'uncertain';
  } finally {
    if (shippingWriteOwner === owner) {
      shippingWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
}
async function startShippingCommand(
  body: string,
  customerId: string,
): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const actor = self,
    generation = epoch;
  if (
    !actor?.browser.recoveryKey ||
    role !== 'ACT-SHIP' ||
    !permissions().has('ACT-SHIP') ||
    customerId !== shippingCustomer ||
    writeBlocked() ||
    checkLocalExpiry()
  )
    return 'rejected';
  if (new TextEncoder().encode(body).length > 4096) {
    message(
      'اندازهٔ کامل درخواست از ۴۰۹۶ بایت بیشتر است. تعداد اقلام یا متن را کاهش دهید؛ هیچ داده‌ای کوتاه یا ارسال نشد.',
      'error',
    );
    return 'rejected';
  }
  const owner = Symbol('shipping-encryption');
  shippingWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const intent: ShippingIntent = Object.freeze({
      installationId: actor.browser.installationId,
      authorityScopeId: actor.browser.authorityScopeId,
      accountId: actor.accountId,
      personId: actor.personId,
      role: 'ACT-SHIP',
      customerId,
      path: '/shipping/v1/commands',
      body,
    });
    const encrypted = await sealShippingIntent(intent, actor.browser.recoveryKey);
    if (
      generation !== epoch ||
      self !== actor ||
      customerId !== shippingCustomer ||
      checkLocalExpiry()
    )
      throw new Stale();
    if (storedIntentPresent()) throw new RecoveryStorageError();
    sessionStorage.setItem(shippingPendingSlot, encrypted);
    if (sessionStorage.getItem(shippingPendingSlot) !== encrypted) throw new RecoveryStorageError();
    // Publish a dispatchable intent only after exact durable ciphertext readback.
    shippingPending = intent;
  } catch (error) {
    if (generation === epoch && !(error instanceof Stale)) {
      lockedShippingPending = true;
      message(errorText(new RecoveryStorageError()), 'error');
      return 'uncertain';
    }
    return 'rejected';
  } finally {
    if (shippingWriteOwner === owner) {
      shippingWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
  return dispatchShippingPending();
}
function productionError(error: unknown): string {
  if (error instanceof ApiError && error.outcome?.result?.family === 'GUARD_IDEMPOTENT_DUP')
    return 'این اقدام قبلاً ثبت شده است؛ وضعیت فعلی را بازخوانی کنید.';
  if (error instanceof ApiError && error.status === 422)
    return 'فرمان تولید رد شد؛ وضعیت سفارش، مسیر و تخصیص مواد را بازخوانی کنید. فرمان بعدی خودکار اجرا نمی‌شود.';
  if (error instanceof ApiError && error.status === 503)
    return 'نتیجه فرمان نامشخص است. فقط همان فرمان با همان کلید را از بخش بازیابی پیگیری کنید.';
  return errorText(error);
}
function productionReadError(error: unknown): string {
  if (error instanceof ApiError && error.status === 400)
    return 'فیلتر جست‌وجو معتبر نیست. مقدار را اصلاح و دوباره جست‌وجو کنید.';
  if (error instanceof ApiError && error.status === 404)
    return 'رکورد در محدودهٔ مشتری فعلی یافت نشد.';
  return 'دریافت اطلاعات برنامه‌ریزی کامل نشد. دوباره تلاش کنید.';
}
function clearPlanningSelection(actor: Self) {
  try {
    sessionStorage.removeItem(planningSelectionKey(actor));
  } catch {
    /* The browser may disable storage. */
  }
}
function finishProductionIntent(
  intent: ProductionIntent,
  outcome: 'accepted' | 'rejected',
): boolean {
  if (productionPending !== intent) return false;
  productionTerminal = { intent, outcome };
  // Resolve this exact intent before any supplementary read can fail or outlive navigation.
  try {
    sessionStorage.removeItem(productionPendingSlot);
    lockedProductionPending = false;
    productionPending = undefined;
    productionTerminal = undefined;
    return true;
  } catch {
    lockedProductionPending = false;
    message(
      'نتیجهٔ ثبت قطعی دریافت شد، اما پاک‌کردن پیگیری محلی کامل نشد. ثبت تازه مسدود است؛ پس از برقراری ذخیره‌سازی، همان نتیجه را پیگیری کنید.',
      'error',
    );
    return false;
  }
}
async function dispatchProductionPending(): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const intent = productionPending;
  if (!intent || !productionRecoveryAllowed() || busy || checkLocalExpiry()) return 'uncertain';
  if (productionTerminal?.intent === intent) {
    const outcome = productionTerminal.outcome;
    finishProductionIntent(intent, outcome);
    updateControls();
    return outcome;
  }
  const generation = epoch;
  const owner = Symbol('production-dispatch');
  productionWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const result = await api<Outcome>(
      intent.path,
      intent.body,
      'ACT-PLAN',
      undefined,
      intent.customerId,
    );
    if (generation !== epoch || productionPending !== intent || !productionRecoveryAllowed())
      throw new Stale();
    if (result.status !== 'completed' || result.result?.outcome !== 'accepted')
      throw new ApiError(503);
    if (finishProductionIntent(intent, 'accepted')) message('');
    return 'accepted';
  } catch (error) {
    if (generation !== epoch || productionPending !== intent || error instanceof Stale)
      return 'uncertain';
    if (error instanceof ApiError && [400, 409, 422].includes(error.status)) {
      if (finishProductionIntent(intent, 'rejected')) message(productionError(error), 'error');
      return 'rejected';
    }
    return 'uncertain';
  } finally {
    if (productionWriteOwner === owner) {
      productionWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
}
async function startProductionCommand(
  body: string,
  customerId: string,
): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const actor = self,
    generation = epoch;
  if (
    !actor?.browser.recoveryKey ||
    role !== 'ACT-PLAN' ||
    !permissions().has('ACT-PLAN') ||
    customerId !== productionCustomer ||
    writeBlocked() ||
    checkLocalExpiry()
  )
    return 'rejected';
  if (new TextEncoder().encode(body).length > 4096) {
    message(
      'اندازهٔ کامل درخواست از ۴۰۹۶ بایت بیشتر است. تعداد اقلام یا متن را کاهش دهید؛ هیچ داده‌ای کوتاه یا ارسال نشد.',
      'error',
    );
    return 'rejected';
  }
  const owner = Symbol('production-encryption');
  productionWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const intent: ProductionIntent = Object.freeze({
      installationId: actor.browser.installationId,
      authorityScopeId: actor.browser.authorityScopeId,
      accountId: actor.accountId,
      personId: actor.personId,
      role: 'ACT-PLAN',
      customerId,
      path: '/production/v1/commands',
      body,
    });
    const encrypted = await sealProductionIntent(intent, actor.browser.recoveryKey);
    if (
      generation !== epoch ||
      self !== actor ||
      customerId !== productionCustomer ||
      checkLocalExpiry()
    )
      throw new Stale();
    if (storedIntentPresent()) throw new RecoveryStorageError();
    sessionStorage.setItem(productionPendingSlot, encrypted);
    if (sessionStorage.getItem(productionPendingSlot) !== encrypted)
      throw new RecoveryStorageError();
    // Publish a dispatchable intent only after exact durable ciphertext readback.
    productionPending = intent;
  } catch (error) {
    if (generation === epoch && !(error instanceof Stale)) {
      lockedProductionPending = true;
      message(errorText(new RecoveryStorageError()), 'error');
      return 'uncertain';
    }
    return 'rejected';
  } finally {
    if (productionWriteOwner === owner) {
      productionWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
  return dispatchProductionPending();
}
function executionError(error: unknown): string {
  if (error instanceof ApiError && error.outcome?.result?.family === 'GUARD_IDEMPOTENT_DUP')
    return 'این اقدام قبلاً ثبت شده است؛ وضعیت فعلی را بازخوانی کنید.';
  if (error instanceof ApiError && error.status === 422)
    return 'فرمان تولید رد شد؛ وضعیت سفارش، مسیر و تخصیص مواد را بازخوانی کنید. فرمان بعدی خودکار اجرا نمی‌شود.';
  if (error instanceof ApiError && error.status === 503)
    return 'نتیجه فرمان نامشخص است. فقط همان فرمان با همان کلید را از بخش بازیابی پیگیری کنید.';
  return errorText(error);
}
function finishExecutionIntent(intent: ExecutionIntent, outcome: 'accepted' | 'rejected'): boolean {
  if (executionPending !== intent) return false;
  executionTerminal = { intent, outcome };
  // Resolve this exact intent before any supplementary read can fail or outlive navigation.
  try {
    sessionStorage.removeItem(executionPendingSlot);
    lockedExecutionPending = false;
    executionPending = undefined;
    executionTerminal = undefined;
    return true;
  } catch {
    lockedExecutionPending = false;
    message(
      'نتیجهٔ ثبت قطعی دریافت شد، اما پاک‌کردن پیگیری محلی کامل نشد. ثبت تازه مسدود است؛ پس از برقراری ذخیره‌سازی، همان نتیجه را پیگیری کنید.',
      'error',
    );
    return false;
  }
}
async function dispatchExecutionPending(): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const intent = executionPending;
  if (!intent || !executionRecoveryAllowed() || busy || checkLocalExpiry()) return 'uncertain';
  if (executionTerminal?.intent === intent) {
    const outcome = executionTerminal.outcome;
    finishExecutionIntent(intent, outcome);
    updateControls();
    return outcome;
  }
  const generation = epoch;
  const owner = Symbol('execution-dispatch');
  executionWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const result = await api<Outcome>(
      intent.path,
      intent.body,
      intent.role,
      undefined,
      intent.customerId,
    );
    if (generation !== epoch || executionPending !== intent || !executionRecoveryAllowed())
      throw new Stale();
    if (result.status !== 'completed' || result.result?.outcome !== 'accepted')
      throw new ApiError(503);
    if (finishExecutionIntent(intent, 'accepted'))
      message('فرمان اجرای تولید قطعی شد؛ وضعیت فعلی را از سرور دریافت کنید.', 'success');
    return 'accepted';
  } catch (error) {
    if (generation !== epoch || executionPending !== intent || error instanceof Stale)
      return 'uncertain';
    if (error instanceof ApiError && [400, 409, 422].includes(error.status)) {
      if (finishExecutionIntent(intent, 'rejected')) message(executionError(error), 'error');
      return 'rejected';
    }
    message(executionError(error), 'error');
    return 'uncertain';
  } finally {
    if (executionWriteOwner === owner) {
      executionWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
}
async function startExecutionCommand(
  body: string,
  customerId: string,
): Promise<'accepted' | 'rejected' | 'uncertain'> {
  const actor = self,
    generation = epoch,
    commandRole = role;
  if (
    !actor?.browser.recoveryKey ||
    (role !== 'ACT-OP' && role !== 'ACT-PLAN') ||
    !permissions().has(role) ||
    customerId !== executionCustomer ||
    writeBlocked() ||
    checkLocalExpiry()
  )
    return 'rejected';
  if (!validExecutionBody(body, role)) {
    message('فرمان اجرا یا دادهٔ آن معتبر نیست؛ هیچ درخواست تازه‌ای ارسال نشد.', 'error');
    return 'rejected';
  }
  if (new TextEncoder().encode(body).length > 4096) {
    message(
      'اندازهٔ کامل درخواست از ۴۰۹۶ بایت بیشتر است. تعداد اقلام یا متن را کاهش دهید؛ هیچ داده‌ای کوتاه یا ارسال نشد.',
      'error',
    );
    return 'rejected';
  }
  const owner = Symbol('execution-encryption');
  executionWriteOwner = owner;
  busy = true;
  updateControls();
  try {
    const intent: ExecutionIntent = Object.freeze({
      installationId: actor.browser.installationId,
      authorityScopeId: actor.browser.authorityScopeId,
      accountId: actor.accountId,
      personId: actor.personId,
      role,
      customerId,
      path: '/production-execution/v1/commands',
      body,
    });
    const encrypted = await sealExecutionIntent(intent, actor.browser.recoveryKey);
    if (
      generation !== epoch ||
      self !== actor ||
      role !== commandRole ||
      !permissions().has(commandRole) ||
      customerId !== executionCustomer ||
      checkLocalExpiry()
    )
      throw new Stale();
    if (storedIntentPresent()) throw new RecoveryStorageError();
    sessionStorage.setItem(executionPendingSlot, encrypted);
    if (sessionStorage.getItem(executionPendingSlot) !== encrypted)
      throw new RecoveryStorageError();
    // Publish a dispatchable intent only after exact durable ciphertext readback.
    executionPending = intent;
  } catch (error) {
    if (generation === epoch && !(error instanceof Stale)) {
      lockedExecutionPending = true;
      message(errorText(new RecoveryStorageError()), 'error');
      return 'uncertain';
    }
    return 'rejected';
  } finally {
    if (executionWriteOwner === owner) {
      executionWriteOwner = undefined;
      busy = false;
      updateControls();
    }
  }
  return dispatchExecutionPending();
}
async function recoverCurrent() {
  if (executionRecoveryAllowed()) {
    const intent = executionPending!;
    const result = await dispatchExecutionPending();
    if (result === 'accepted' && role === intent.role && executionCustomer === intent.customerId)
      await executionView?.refreshAfterCommand(intent.body);
  } else if (productionRecoveryAllowed()) {
    const intent = productionPending!;
    const result = await dispatchProductionPending();
    if (result === 'accepted' && role === 'ACT-PLAN' && productionCustomer === intent.customerId)
      await productionView?.refreshAfterCommand(intent.body);
  } else if (shippingRecoveryAllowed()) {
    const intent = shippingPending!;
    const result = await dispatchShippingPending();
    if (result === 'accepted' && role === 'ACT-SHIP' && shippingCustomer === intent.customerId)
      await shippingView?.refreshAfterCommand(intent.body);
  } else if (reservationRecoveryAllowed()) {
    const intent = reservationPending!;
    const result = await dispatchReservationPending();
    if (result === 'accepted' && role === 'ACT-SALES' && salesCustomer === intent.customerId)
      await reservationView?.refreshAfterCommand(intent.body);
  } else if (salesRecoveryAllowed()) {
    const intent = salesPending!;
    const result = await dispatchSalesPending();
    if (result === 'accepted' && role === 'ACT-SALES' && salesCustomer === intent.customerId)
      await salesView?.refreshAfterCommand(intent.body);
    if (
      result === 'rejected' &&
      role === 'ACT-SALES' &&
      salesCustomer === intent.customerId &&
      (JSON.parse(intent.body) as { command: string }).command === 'ApproveMakeDemand'
    )
      salesView?.restoreRejectedApproval(intent.body);
  } else if (legacyRecoveryAllowed()) await dispatchPending();
}
on('login-form', 'submit', async () => {
  if (loggingOut) return;
  const button = el<HTMLFormElement>('login-form').querySelector('button')!;
  button.disabled = true;
  message('در حال ورود…');
  try {
    const generation = epoch;
    await api('/identity/login', { username: input('username'), password: input('password') });
    if (generation !== epoch) throw new Stale();
    absoluteUntilMonotonic = Infinity;
    sessionChanges.postMessage('changed');
    el<HTMLInputElement>('password').value = '';
    epoch++;
    message('');
    await session();
    if (operationalIntake()) await Promise.all(kinds.map((k) => loadCatalogue(k)));
  } finally {
    el<HTMLInputElement>('password').value = '';
    button.disabled = false;
  }
});
on('logout', 'click', async () => {
  loggingOut = true;
  const csrf = self?.browser.csrf;
  if (self && !productionPending && !lockedProductionPending) clearPlanningSelection(self);
  lock('در حال خروج؛ اطلاعات این صفحه پاک شد…');
  sessionChanges.postMessage('changed');
  el<HTMLFieldSetElement>('login-fields').disabled = true;
  const generation = epoch;
  const controller = new AbortController();
  logoutController = controller;
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('/ui-api/identity/logout', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'x-erp-browser': '1',
        'x-erp-csrf': csrf ?? '',
        'content-type': 'application/json',
      },
      body: '{}',
    });
    if (generation !== epoch) return;
    if (response.ok || response.status === 401)
      message('خروج انجام شد. پیگیری رمز‌شدهٔ حل‌نشده فقط برای همان حساب باقی می‌ماند.', 'success');
    else throw new ApiError(response.status);
  } catch {
    if (generation === epoch)
      message(
        'خروج سرور تأیید نشد. پیش از ترک رایانه دوباره وارد شوید و خروج امن را تکرار کنید.',
        'error',
      );
  } finally {
    clearTimeout(timer);
    loggingOut = false;
    logoutController = undefined;
    el<HTMLFieldSetElement>('login-fields').disabled = false;
  }
});
el('show-password').addEventListener('click', () => {
  passwordView ??= createPasswordChange({
    root: el<HTMLDialogElement>('password-dialog'),
    canUse: () => !!self && !checkLocalExpiry(),
    api: (path, body, signal) => api(path, body, role, signal),
    finished: lock,
  });
  passwordView.open();
});
for (const [id, panel] of [
  ['show-register', 'register-panel'],
  ['show-lookup', 'lookup-panel'],
  ['show-catalogues', 'catalogue-panel'],
  ['show-receive', 'receiving-panel'],
  ['show-inventory', 'inventory-panel'],
  ['show-final-weighing', 'final-weighing-panel'],
  ['show-genealogy', 'genealogy-panel'],
  ['show-administration', 'administration-panel'],
  ['show-purchase-evidence', 'purchase-evidence-panel'],
  ['show-invoice-evidence', 'invoice-evidence-panel'],
  ['show-sales', 'sales-panel'],
  ['show-reservation', 'reservation-panel'],
  ['show-shipping', 'shipping-panel'],
  ['show-production', 'production-panel'],
  ['show-execution', 'execution-panel'],
] as const) {
  const button = el(id);
  button.setAttribute('aria-controls', panel);
  button.addEventListener('click', () => navigate(panel, true));
}
el('role').addEventListener('change', () => {
  if (
    (administrationView && !administrationView.canLeave()) ||
    (purchaseEvidenceView && !purchaseEvidenceView.canLeave()) ||
    (invoiceEvidenceView && !invoiceEvidenceView.canLeave()) ||
    (salesView && !salesView.canLeave()) ||
    (reservationView && !reservationView.canLeave()) ||
    (shippingView && !shippingView.canLeave()) ||
    (productionView && !productionView.canLeave()) ||
    (executionView && !executionView.canLeave())
  ) {
    el<HTMLSelectElement>('role').value = role;
    return;
  }
  epoch++;
  role = input('role') as Role;
  clearBusiness();
  document.body.classList.remove('procurement-workspace');
  show('procurement-rail', false);
  if (role === 'ACT-PROC') setupProcurementWorkspace();
  receivingEditor?.clear();
  receivingEditor = undefined;
  navigate(
    canAdminister()
      ? 'administration-panel'
      : role === 'ACT-SEC' || (role === 'ACT-WH' && !operationalIntake())
        ? 'genealogy-panel'
        : role === 'ACT-OP'
          ? 'execution-panel'
          : role === 'ACT-PLAN'
            ? 'production-panel'
            : role === 'ACT-SHIP'
              ? 'shipping-panel'
              : role === 'ACT-SALES'
                ? self?.browser.hasCustomerSales
                  ? 'sales-panel'
                  : 'invoice-evidence-panel'
                : role === 'ACT-FIN'
                  ? 'invoice-evidence-panel'
                  : role === 'ACT-PROC'
                    ? 'procurement-dashboard'
                    : 'lookup-panel',
  );
  updateControls();
  if (operationalIntake())
    action(async () => {
      await Promise.all(kinds.map((k) => loadCatalogue(k)));
    })();
});
el('add-line').addEventListener('click', addLine);
on('refresh-catalogues', 'click', async () => {
  const b = el<HTMLButtonElement>('refresh-catalogues');
  b.disabled = true;
  try {
    await Promise.all(kinds.map((k) => loadCatalogue(k)));
    message('گزینه‌ها تازه شدند.');
  } finally {
    b.disabled = false;
  }
});
const orderDateControl = el<HTMLInputElement>('order-date');
attachJalaliPicker(orderDateControl, orderDateControl.parentElement!);

on('catalogue-form', 'submit', async () => {
  await startCommand(
    '/purchasing/inbound-catalogues',
    commandBody('AddInboundCatalogueOption', 'inbound-catalogue-option', {
      catalogue: selectedCatalogue,
      label: input('catalogue-label'),
    }),
  );
});
on('order-form', 'submit', async () => {
  if (writeBlocked() || role !== 'ACT-PROC') return;
  prepared = {
    orderReference: input('order-reference'),
    registrationDateJalali: input('order-date'),
    lines: [...el('lines').children].map((line) =>
      linePayload(
        Object.fromEntries(
          [...line.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select')].map(
            (c) => [c.name, c.value],
          ),
        ),
      ),
    ),
  };
  el<HTMLFieldSetElement>('order-fields').disabled = true;
  show('order-confirm', true);
  el('confirm-order').focus();
  await Promise.resolve();
});
on('confirm-order', 'click', async () => {
  if (prepared === undefined) return;
  const payload = prepared;
  prepared = undefined;
  show('order-confirm', false);
  await startCommand(
    '/purchasing/operational-orders',
    commandBody('RegisterOperationalPurchaseOrder', 'operational-purchase-order', payload),
  );
});
el('cancel-order').addEventListener('click', () => {
  prepared = undefined;
  show('order-confirm', false);
  updateControls();
});
on('recover', 'click', recoverCurrent);
window.addEventListener('beforeunload', (event) => {
  if (
    salesView?.hasUnsavedDraft() ||
    productionView?.hasUnsavedWork() ||
    executionView?.hasUnsavedWork()
  )
    event.preventDefault();
});
el('discard').addEventListener('click', () => show('discard-confirm', true));
el('cancel-discard').addEventListener('click', () => show('discard-confirm', false));
el('confirm-discard').addEventListener('click', () => {
  if (busy) return;
  if (executionDiscardAllowed()) {
    sessionStorage.removeItem(executionPendingSlot);
    executionPending = undefined;
    executionTerminal = undefined;
    lockedExecutionPending = false;
  } else if (productionDiscardAllowed()) {
    sessionStorage.removeItem(productionPendingSlot);
    productionPending = undefined;
    productionTerminal = undefined;
    lockedProductionPending = false;
  } else if (shippingDiscardAllowed()) {
    sessionStorage.removeItem(shippingPendingSlot);
    shippingPending = undefined;
    shippingTerminal = undefined;
    lockedShippingPending = false;
  } else if (reservationRecoveryAllowed()) {
    sessionStorage.removeItem(reservationPendingSlot);
    reservationPending = undefined;
    reservationTerminal = undefined;
    lockedReservationPending = false;
  } else if (salesRecoveryAllowed()) {
    if ((JSON.parse(salesPending!.body) as { command: string }).command === 'ApproveMakeDemand')
      return;
    sessionStorage.removeItem(salesPendingSlot);
    salesPending = undefined;
    salesTerminal = undefined;
    lockedSalesPending = false;
  } else if (legacyRecoveryAllowed()) {
    sessionStorage.removeItem(pendingSlot);
    pending = undefined;
    lockedPending = false;
  } else return;
  show('discard-confirm', false);
  updateControls();
  message('پیگیری بسته شد؛ این کار هیچ سفارش ثبت‌شده‌ای را لغو نمی‌کند.');
});
for (const [tabId, view] of [['lookup-tab-details', 'DETAILS'], ['lookup-tab-progress', 'LINES'], ['lookup-tab-history', 'RECEIVED_UNITS']] as const) {
  el(tabId).addEventListener('click', () => {
    for (const id of ['lookup-tab-details', 'lookup-tab-progress', 'lookup-tab-history']) {
      el(id).setAttribute('aria-selected', String(id === tabId));
      el<HTMLButtonElement>(id).tabIndex = id === tabId ? 0 : -1;
    }
    show('order-result', view === 'DETAILS');
    show('receiving', view !== 'DETAILS');
    if (view !== 'DETAILS') el('receiving').setAttribute('aria-labelledby', tabId);
    el('receiving-title').textContent = view === 'LINES' ? 'پیشرفت دریافت سفارش' : 'سوابق دریافت سفارش';
    if (view !== 'DETAILS') {
      el<HTMLSelectElement>('receiving-view').value = view;
      void loadReceiving(false).catch(() => {});
    } else {
      receivingRead++;
      el<HTMLButtonElement>('more-receiving').disabled = false;
      el<HTMLButtonElement>('refresh-receiving').disabled = false;
      el<HTMLSelectElement>('receiving-view').disabled = false;
    }
  });
}
el('lookup-tabs').addEventListener('keydown', (event) => {
  const tabs = ['lookup-tab-details', 'lookup-tab-progress', 'lookup-tab-history'];
  const index = tabs.indexOf((event.target as HTMLElement).id);
  if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowLeft' ? 1 : -1) + tabs.length) % tabs.length;
  const target = tabs[next];
  if (!target) return;
  el<HTMLButtonElement>(target).focus();
  el<HTMLButtonElement>(target).click();
});
on('lookup-form', 'submit', async () => {
  const value = input('lookup-value');
  try { if (input('lookup-kind') === 'id') {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value)) {
      message('شناسه باید UUID معتبر با رقم لاتین باشد.', 'error');
      return;
    }
    await readOrder('/purchasing/operational-orders/' + value);
  } else await readOrder('/purchasing/operational-orders/lookup', { orderReference: value });
  } catch (error) { if (!(error instanceof Stale)) message('دریافت سفارش انجام نشد؛ شماره را بررسی و دوباره جست‌وجو کنید.', 'error'); }
});
on('refresh-receiving', 'click', () => loadReceiving(false));
on('arrival-lookup-form', 'submit', () => readArrival(input('arrival-lookup-id')));
on('more-receiving', 'click', () => loadReceiving(true));
on('receiving-view', 'change', () => loadReceiving(false));
// Revalidate on workstation focus/back navigation. A rotated cookie cannot authorize stale intent.
let checking = false;
async function revalidate() {
  if (checkLocalExpiry()) return;
  if (!self || busy || checking) return;
  checking = true;
  try {
    await session();
    // Bootstrap deliberately exposes no customer grant array. Its unchanged
    // Sales marker cannot prove this selected customer's permission still exists.
    if (self && (role === 'ACT-OP' || role === 'ACT-PLAN') && executionCustomer) {
      await api(
        '/production-execution/v1/work/query',
        { limit: 10 },
        role,
        undefined,
        executionCustomer,
      );
    }
    if (self && role === 'ACT-PLAN' && productionCustomer) {
      const customer = productionCustomer;
      await api('/production/v1/orders/query', { limit: 10 }, 'ACT-PLAN', undefined, customer);
    }
    if (self && role === 'ACT-SHIP' && shippingCustomer) {
      const customer = shippingCustomer;
      await api('/shipping/v1/orders/query', { limit: 10 }, 'ACT-SHIP', undefined, customer);
    }
    if (self && role === 'ACT-SALES' && salesCustomer) {
      const customer = salesCustomer;
      await api('/sales/v1/orders/query', { limit: 10 }, 'ACT-SALES', undefined, customer);
    }
  } finally {
    checking = false;
  }
}
window.addEventListener('focus', action(revalidate));
window.addEventListener('pageshow', action(revalidate));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') action(revalidate)();
});
window.addEventListener('pagehide', () => {
  logoutController?.abort();
  lock('برای ادامه وارد شوید.');
});
// Capture before navigation/form handlers, including resumed tabs whose timers were
// throttled. Visibility/focus revalidation also checks expiry synchronously first.
for (const event of ['pointerdown', 'keydown', 'click', 'submit', 'change'])
  document.addEventListener(
    event,
    (e) => {
      if (checkLocalExpiry()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
async function bootstrap() {
  const retry = el<HTMLButtonElement>('retry-session');
  retry.disabled = true;
  try {
    await session();
    if (self?.passwordChangeRequired !== true && (role === 'ACT-PROC' || role === 'ACT-WH'))
      await Promise.all(kinds.map((k) => loadCatalogue(k)));
    show('retry-session', false);
  } catch (e) {
    if (!(e instanceof Stale)) {
      show('retry-session', true);
      throw e;
    }
  } finally {
    retry.disabled = false;
  }
}
on('retry-session', 'click', bootstrap);
action(bootstrap)();
