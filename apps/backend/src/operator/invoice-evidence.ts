import { commandBody } from './intent.js';
import { formatBusinessTime } from './business-time.js';
import { attachJalaliPicker } from './jalali-picker.js';

interface Evidence {
  id: string;
  invoiceDocumentReference: string;
  issueDate: string;
  salesOrderId: string;
  customerId: string;
  issuer: string;
  subject: string;
  recordedAt: string;
}
export interface InvoiceEvidenceDependencies {
  root: HTMLElement;
  canUse(): boolean;
  canWrite(): boolean;
  writeBlocked(): boolean;
  api<T>(path: string, signal: AbortSignal): Promise<T>;
  /** Shell resolves only after accepted completion and canonical readback. */
  command(body: string): Promise<void>;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}
function identifier(value: string) {
  const result = node('bdi', value);
  result.dir = 'ltr';
  return result;
}
function validDate(value: string) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function validReference(value: string) {
  return (
    !!value.trim() &&
    !/[\p{Cc}\uD800-\uDFFF]/u.test(value) &&
    new TextEncoder().encode(value).length <= 128
  );
}
function statusCode(error: unknown) {
  return error !== null && typeof error === 'object' && 'status' in error
    ? error.status
    : undefined;
}

/** Already-issued documentary evidence; never invoice issuance or a financial state transition. */
export function createInvoiceEvidence(d: InvoiceEvidenceDependencies) {
  let active = false,
    generation = 0,
    readSequence = 0,
    reading = false,
    writing = false;
  let controller = new AbortController();
  let confirmation: HTMLElement | undefined;
  let origin: HTMLElement | undefined;
  let lastRead: string | undefined;
  const status = node('p');
  status.id = 'invoice-evidence-status';
  status.tabIndex = -1;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const blocked = node('p');
  blocked.id = 'invoice-evidence-blocked';
  blocked.setAttribute('role', 'status');
  const result = node('div');
  result.id = 'invoice-evidence-result';
  const lookup = node('form'),
    lookupFields = node('fieldset');
  const entry = node('form'),
    entryFields = node('fieldset');

  function field(parent: HTMLElement, id: string, title: string, maximum: number, ltr = false) {
    const label = node('label'),
      input = node('input');
    input.id = id;
    input.required = true;
    input.maxLength = maximum;
    input.autocomplete = 'off';
    input.dir = ltr ? 'ltr' : 'auto';
    label.append(node('span', title), input);
    parent.append(label);
    input.addEventListener('input', () => {
      input.setCustomValidity('');
      cancelConfirmation();
    });
    return input;
  }
  function button(parent: HTMLElement, id: string, title: string, action?: () => void) {
    const control = node('button', title);
    control.id = id;
    control.type = action ? 'button' : 'submit';
    if (action) control.addEventListener('click', action);
    parent.append(control);
    return control;
  }
  function addFact(parent: HTMLElement, title: string, value: string, opaque = false) {
    const cell = node('dd');
    cell.dir = 'auto';
    cell.append(opaque ? identifier(value) : document.createTextNode(value));
    parent.append(node('dt', title), cell);
  }
  function facts(
    value: Pick<
      Evidence,
      'id' | 'invoiceDocumentReference' | 'issueDate' | 'salesOrderId' | 'customerId'
    >,
  ) {
    const list = node('dl');
    addFact(list, 'شناسهٔ شاهد ثبت‌شده', value.id, true);
    addFact(list, 'مرجع سند صورتحساب صادرشده', value.invoiceDocumentReference);
    addFact(list, 'تاریخ صدور (میلادی)', value.issueDate, true);
    addFact(list, 'شناسهٔ سفارش فروش مرتبط', value.salesOrderId, true);
    addFact(list, 'شناسهٔ مشتری صاحب سفارش', value.customerId, true);
    return list;
  }
  function cancelConfirmation(restore = false) {
    confirmation?.remove();
    confirmation = undefined;
    if (restore && origin?.isConnected) origin.focus();
    origin = undefined;
  }
  function current(observed: number) {
    return active && generation === observed && d.canUse();
  }
  function update() {
    const allowed = active && d.canUse(),
      write = allowed && d.canWrite();
    lookupFields.disabled = !allowed || reading || writing;
    entry.hidden = !write;
    entryFields.disabled = !write || reading || writing || d.writeBlocked();
    blocked.textContent =
      write && d.writeBlocked()
        ? 'عملیات قبلی هنوز تعیین تکلیف نشده است؛ فقط بازیابی اطلاعات مجاز است. از بخش پیگیری، همان درخواست را تعیین تکلیف کنید.'
        : '';
    if (confirmation) {
      if (!write) cancelConfirmation();
      else
        for (const control of confirmation.querySelectorAll('button'))
          control.disabled = reading || writing || d.writeBlocked();
    }
    d.root.setAttribute('aria-busy', String(reading || writing));
  }
  function validated(value: Evidence, id: string) {
    if (
      !value ||
      value.id !== id ||
      !validReference(value.invoiceDocumentReference) ||
      !validDate(value.issueDate) ||
      !uuid.test(value.salesOrderId) ||
      !uuid.test(value.customerId) ||
      !uuid.test(value.subject) ||
      typeof value.issuer !== 'string' ||
      !Number.isFinite(Date.parse(value.recordedAt))
    )
      throw new Error('Invalid invoice evidence');
    return value;
  }
  async function load(id: string, required = false) {
    if (!active || !d.canUse() || (writing && !required) || !uuid.test(id)) {
      if (required) throw new Error('Invoice evidence readback unavailable');
      return;
    }
    cancelConfirmation();
    controller.abort();
    controller = new AbortController();
    const observed = generation,
      sequence = ++readSequence;
    reading = true;
    lastRead = id;
    lookupId.value = id;
    result.replaceChildren();
    status.textContent = 'در حال بازیابی شاهد صورتحساب…';
    update();
    try {
      const response = await d.api<{ data: Evidence }>(
        `/finance/invoice-evidence/${id}`,
        controller.signal,
      );
      if (!current(observed) || sequence !== readSequence) {
        if (required) throw new Error('Invoice evidence readback superseded');
        return;
      }
      const value = validated(response.data, id),
        attribution = node('dl');
      addFact(attribution, 'شناسهٔ شخص ثبت‌کننده', value.subject, true);
      addFact(attribution, 'زمان ثبت سامانه (تهران)', formatBusinessTime(value.recordedAt));
      result.append(node('h3', 'شاهد قطعی صورتحساب صادرشده'), facts(value), attribution);
      if (required) entry.reset();
      status.textContent =
        'شاهد قطعی از سامانه بازیابی شد. این سابقه قابل ویرایش یا حذف نیست و وضعیت مالی سفارش را تعیین نمی‌کند.';
    } catch (error) {
      if (!current(observed) || sequence !== readSequence) {
        if (required) throw error;
        return;
      }
      status.textContent =
        statusCode(error) === 404
          ? 'شاهدی با این شناسه در محدودهٔ مجاز یافت نشد. شناسه را بررسی کنید.'
          : 'بازیابی شاهد کامل نشد. فقط بازیابی را تکرار کنید؛ برای دیدن نتیجه، شاهد جدید نسازید.';
      button(result, 'invoice-evidence-retry', 'بازیابی دوبارهٔ همین شاهد', () => {
        void load(id);
      });
      if (required) throw error;
    } finally {
      if (current(observed) && sequence === readSequence) {
        reading = false;
        update();
        status.focus();
      }
    }
  }
  async function submit(body: string) {
    if (!active || !d.canUse() || !d.canWrite() || d.writeBlocked() || reading || writing) return;
    const observed = generation;
    writing = true;
    cancelConfirmation();
    update();
    status.textContent = 'در حال ثبت و تعیین نتیجهٔ همین درخواست…';
    try {
      await d.command(body);
    } catch {
      if (!current(observed)) return;
      status.textContent =
        'ثبت قطعی شاهد تأیید نشد. پیام و بخش پیگیری عملیات را بررسی کنید؛ برای نتیجهٔ نامعلوم فقط همان درخواست را پیگیری کنید. ثبت خودکار تکرار نمی‌شود.';
    } finally {
      if (current(observed)) {
        writing = false;
        update();
        status.focus();
      }
    }
  }

  lookupFields.append(node('legend', 'بازیابی شاهد صورتحساب'));
  const lookupId = field(lookupFields, 'invoice-evidence-id', 'شناسهٔ شاهد ثبت‌شده', 36, true);
  lookupId.pattern = uuid.source.slice(1, -1);
  button(lookupFields, 'invoice-evidence-lookup', 'بازیابی شاهد');
  lookup.append(lookupFields);
  lookup.addEventListener('submit', (event) => {
    event.preventDefault();
    void load(lookupId.value);
  });

  entryFields.append(node('legend', 'ثبت شاهد صورتحسابی که قبلاً صادر شده است'));
  const reference = field(
    entryFields,
    'invoice-evidence-reference',
    'مرجع سند صورتحساب صادرشده؛ حداکثر ۱۲۸ بایت',
    128,
  );
  const issueDate = field(
    entryFields,
    'invoice-evidence-date',
    'تاریخ صدور',
    10,
    true,
  );
  attachJalaliPicker(issueDate, issueDate.parentElement!, { representation: 'gregorian' });
  const orderId = field(entryFields, 'invoice-evidence-order', 'شناسهٔ سفارش فروش موجود', 36, true);
  const customerId = field(
    entryFields,
    'invoice-evidence-customer',
    'شناسهٔ مشتری صاحب همان سفارش',
    36,
    true,
  );
  orderId.pattern = customerId.pattern = uuid.source.slice(1, -1);
  entryFields.append(
    node(
      'p',
      'شناسه‌های دقیق سفارش و مشتری موجود را وارد کنید. تطابق آن‌ها در سامانه بررسی می‌شود؛ نام یا شمارهٔ سند جایگزین این شناسه‌ها نیست.',
    ),
  );
  button(entryFields, 'invoice-evidence-create', 'بررسی و تأیید ثبت شاهد');
  entry.append(entryFields);
  entry.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!active || !d.canUse() || !d.canWrite() || d.writeBlocked() || reading || writing) return;
    reference.setCustomValidity(
      validReference(reference.value)
        ? ''
        : 'مرجع غیرخالی، بدون نویسهٔ کنترلی و حداکثر ۱۲۸ بایت وارد کنید.',
    );
    if (!reference.reportValidity()) return;
    issueDate.setCustomValidity(
      validDate(issueDate.value)
        ? ''
        : 'تاریخ واقعی میلادی را دقیقاً به شکل YYYY-MM-DD با رقم لاتین وارد کنید.',
    );
    if (!issueDate.reportValidity() || !orderId.reportValidity() || !customerId.reportValidity())
      return;
    cancelConfirmation();
    origin = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const payload = {
      invoiceDocumentReference: reference.value,
      issueDate: issueDate.value,
      salesOrderId: orderId.value,
      customerId: customerId.value,
    };
    const body = commandBody('RecordIssuedInvoiceEvidence', 'invoice-evidence', payload);
    const target = JSON.parse(body) as { target: { id: string } };
    const box = node('section');
    box.id = 'invoice-evidence-confirmation';
    box.append(
      node('h3', 'تأیید ثبت شاهد صورتحساب صادرشده'),
      facts({ ...payload, id: target.target.id }),
      node(
        'p',
        'این ثبت قابل ویرایش یا حذف نیست. فقط شاهد سندی را ثبت کنید که قبلاً صادر شده است؛ این سامانه صورتحساب صادر نمی‌کند و مبلغ، پرداخت یا تسویه‌ای ثبت نمی‌شود.',
      ),
    );
    button(box, 'invoice-evidence-confirm', 'تأیید و ثبت همین شاهد', () => {
      void submit(body);
    });
    button(box, 'invoice-evidence-cancel', 'بازگشت و اصلاح', () => cancelConfirmation(true));
    confirmation = box;
    d.root.append(box);
    box.querySelector('button')!.focus();
  });
  function hide() {
    active = false;
    generation++;
    readSequence++;
    controller.abort();
    reading = false;
    writing = false;
    cancelConfirmation();
    result.replaceChildren();
    status.textContent = '';
    d.root.replaceChildren();
  }
  function show() {
    if (!d.canUse()) {
      hide();
      return;
    }
    cancelConfirmation();
    active = true;
    d.root.classList.add('invoice-evidence-panel');
    d.root.replaceChildren(
      node('h2', 'شواهد صورتحساب صادرشده'),
      node(
        'p',
        'در این بخش فقط مرجع، تاریخ، سفارش و مشتری صورتحسابی که قبلاً صادر شده ثبت و بازیابی می‌شود. هیچ صورتحساب، شماره، مبلغ، پرداخت یا وضعیت تسویه‌ای تولید نمی‌شود.',
      ),
      node(
        'p',
        d.canWrite()
          ? 'ثبت و بازیابی با مجوز سازمانی فروش انجام می‌شود. تاریخ صدور را مطابق سند اصلی از تقویم انتخاب کنید.'
          : 'دسترسی مالی در این بخش فقط برای بازیابی شاهد موجود است؛ ثبت شاهد مجاز نیست.',
      ),
      status,
      blocked,
      lookup,
      result,
      entry,
    );
    update();
  }
  return {
    show,
    hide,
    update,
    updateControls: update,
    canLeave: () => !writing,
    prefill(salesOrderId: string, owningCustomerId: string): boolean {
      if (
        !active ||
        !d.canUse() ||
        !d.canWrite() ||
        reading ||
        writing ||
        !uuid.test(salesOrderId) ||
        !uuid.test(owningCustomerId)
      )
        return false;
      cancelConfirmation();
      if (orderId.value !== salesOrderId || customerId.value !== owningCustomerId) entry.reset();
      orderId.value = salesOrderId;
      customerId.value = owningCustomerId;
      orderId.setCustomValidity('');
      customerId.setCustomValidity('');
      return true;
    },
    showRecord(id: string): Promise<void> {
      if (!active) show();
      return load(id, true);
    },
    refresh() {
      if (lastRead) void load(lastRead);
    },
    clear() {
      hide();
      lastRead = undefined;
      lookup.reset();
      entry.reset();
    },
  };
}
