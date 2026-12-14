import { commandBody } from './intent.js';
import { formatBusinessTime } from './business-time.js';
import { attachJalaliPicker } from './jalali-picker.js';

export type PurchaseEvidenceKind = 'purchases' | 'proformas';
interface Attribution {
  id: string;
  issuer: string;
  subject: string;
  recordedAt: string;
}
interface Purchase extends Attribution {
  purchaseDocumentReference: string;
  supplierReference: string;
  purchaseDate: string;
  materialDescription: string;
}
interface Proforma extends Attribution {
  purchaseId: string;
  proformaReference: string;
  sentDate: string;
}
export interface PurchaseEvidenceDependencies {
  root: HTMLElement;
  canUse(): boolean;
  writeBlocked(): boolean;
  api<T>(path: string, signal: AbortSignal): Promise<T>;
  /** Resolve only after accepted completion; the shell owns encrypted same-key recovery. */
  command(path: string, body: string): Promise<void>;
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
function validText(value: string, maximum = 128) {
  return (
    !!value.trim() &&
    !/[\p{Cc}\uD800-\uDFFF]/u.test(value) &&
    new TextEncoder().encode(value).length <= maximum
  );
}
function statusCode(error: unknown) {
  return error !== null && typeof error === 'object' && 'status' in error
    ? error.status
    : undefined;
}

/** Immutable documentary evidence, independent of operational POs and warehouse receiving. */
export function createPurchaseEvidence(d: PurchaseEvidenceDependencies) {
  let active = false,
    generation = 0,
    readSequence = 0,
    reading = false,
    writing = false;
  let controller = new AbortController();
  let purchase: Purchase | undefined;
  let confirmation: HTMLElement | undefined;
  let origin: HTMLElement | undefined;
  let lastRead: { kind: PurchaseEvidenceKind; id: string } | undefined;
  const status = node('p');
  status.id = 'purchase-evidence-status';
  status.tabIndex = -1;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const result = node('div');
  result.id = 'purchase-evidence-result';
  const lookup = node('form'),
    lookupFields = node('fieldset');
  const purchaseForm = node('form'),
    purchaseFields = node('fieldset');
  const proformaForm = node('form'),
    proformaFields = node('fieldset');
  const blocked = node('p');
  blocked.id = 'purchase-evidence-blocked';
  blocked.setAttribute('role', 'status');

  function field(parent: HTMLElement, id: string, title: string, maximum: number, ltr = false) {
    const label = node('label'),
      input = node('input');
    input.id = id;
    input.required = true;
    input.maxLength = maximum;
    input.autocomplete = 'off';
    if (ltr) input.dir = 'ltr';
    else input.dir = 'auto';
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
    parent.append(node('dt', title));
    const cell = node('dd');
    cell.dir = 'auto';
    cell.append(opaque ? identifier(value) : document.createTextNode(value));
    parent.append(cell);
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
    const allowed = active && d.canUse();
    lookupFields.disabled = !allowed || reading || writing;
    purchaseFields.disabled = !allowed || reading || writing || d.writeBlocked();
    proformaFields.disabled = !allowed || !purchase || reading || writing || d.writeBlocked();
    blocked.textContent =
      allowed && d.writeBlocked()
        ? 'عملیات قبلی هنوز تعیین تکلیف نشده است؛ فقط بازیابی اطلاعات مجاز است. از بخش پیگیری، همان درخواست را تعیین تکلیف کنید.'
        : '';
    if (confirmation) {
      for (const control of confirmation.querySelectorAll('button'))
        control.disabled = !allowed || reading || writing || d.writeBlocked();
    }
    d.root.setAttribute('aria-busy', String(reading || writing));
  }
  function textValid(input: HTMLInputElement, maximum = 128) {
    input.setCustomValidity(
      validText(input.value, maximum)
        ? ''
        : `متن غیرخالی، بدون نویسهٔ کنترلی و حداکثر ${maximum} بایت وارد کنید.`,
    );
    return input.reportValidity();
  }
  function dateValid(input: HTMLInputElement) {
    input.setCustomValidity(
      validDate(input.value)
        ? ''
        : 'تاریخ واقعی میلادی را دقیقاً به شکل YYYY-MM-DD با رقم لاتین وارد کنید.',
    );
    return input.reportValidity();
  }
  function recordFacts(kind: PurchaseEvidenceKind, data: Purchase | Proforma) {
    const facts = node('dl');
    addFact(facts, 'شناسهٔ سند ثبت‌شده', data.id, true);
    if (kind === 'purchases') {
      const item = data as Purchase;
      addFact(facts, 'مرجع سند خرید', item.purchaseDocumentReference);
      addFact(facts, 'نام یا مرجع تأمین‌کننده', item.supplierReference);
      addFact(facts, 'تاریخ خرید (میلادی)', item.purchaseDate, true);
      addFact(facts, 'شرح مواد', item.materialDescription);
    } else {
      const item = data as Proforma;
      addFact(facts, 'شناسهٔ خرید مرتبط', item.purchaseId, true);
      addFact(facts, 'مرجع پیش‌فاکتور ارسال‌شده', item.proformaReference);
      addFact(facts, 'تاریخ ارسال (میلادی)', item.sentDate, true);
    }
    return facts;
  }
  function validated(kind: PurchaseEvidenceKind, id: string, value: Purchase | Proforma) {
    if (
      !value ||
      value.id !== id ||
      !uuid.test(value.subject) ||
      typeof value.issuer !== 'string' ||
      !Number.isFinite(Date.parse(value.recordedAt))
    )
      throw new Error('Invalid purchasing evidence');
    if (kind === 'purchases') {
      const item = value as Purchase;
      if (
        !validText(item.purchaseDocumentReference) ||
        !validText(item.supplierReference) ||
        !validText(item.materialDescription, 512) ||
        !validDate(item.purchaseDate)
      )
        throw new Error('Invalid purchase');
    } else {
      const item = value as Proforma;
      if (
        !uuid.test(item.purchaseId) ||
        !validText(item.proformaReference) ||
        !validDate(item.sentDate)
      )
        throw new Error('Invalid proforma');
    }
    return value;
  }
  async function load(kind: PurchaseEvidenceKind, id: string, required = false) {
    if (!active || !d.canUse() || (writing && !required) || !uuid.test(id)) {
      if (required) throw new Error('Purchasing readback unavailable');
      return;
    }
    cancelConfirmation();
    controller.abort();
    controller = new AbortController();
    const observed = generation,
      sequence = ++readSequence;
    reading = true;
    purchase = undefined;
    lastRead = { kind, id };
    lookupKind.value = kind;
    lookupId.value = id;
    result.replaceChildren();
    status.textContent = 'در حال بازیابی سند ثبت‌شده…';
    update();
    try {
      const response = await d.api<{ data: Purchase | Proforma }>(
        `/purchasing/${kind}/${id}`,
        controller.signal,
      );
      if (!current(observed) || sequence !== readSequence) {
        if (required) throw new Error('Purchasing readback superseded');
        return;
      }
      const data = validated(kind, id, response.data);
      if (kind === 'purchases') purchase = data as Purchase;
      const attribution = node('dl');
      addFact(attribution, 'شناسهٔ شخص ثبت‌کننده', data.subject, true);
      addFact(attribution, 'زمان ثبت سامانه (تهران)', formatBusinessTime(data.recordedAt));
      result.append(
        node('h3', kind === 'purchases' ? 'خرید ثبت‌شده' : 'شاهد ارسال پیش‌فاکتور'),
        recordFacts(kind, data),
        attribution,
      );
      if (kind === 'proformas')
        button(result, 'purchase-evidence-related', 'بازیابی خرید مرتبط', () => {
          void load('purchases', (data as Proforma).purchaseId);
        });
      status.textContent = 'سند قطعی از سامانه بازیابی شد. این شاهد، قابل ویرایش یا حذف نیست.';
    } catch (error) {
      if (!current(observed) || sequence !== readSequence) {
        if (required) throw error;
        return;
      }
      status.textContent =
        statusCode(error) === 404
          ? 'سندی با این شناسه در محدودهٔ مجاز یافت نشد. نوع سند و شناسه را بررسی کنید.'
          : 'بازیابی سند کامل نشد. برای دیدن نتیجه، فقط بازیابی را تکرار کنید؛ سند جدید ثبت نکنید.';
      button(result, 'purchase-evidence-retry', 'بازیابی دوبارهٔ همین سند', () => {
        void load(kind, id);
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
  function prepare(kind: PurchaseEvidenceKind, payload: Record<string, string>) {
    if (!active || !d.canUse() || d.writeBlocked() || reading || writing) return;
    cancelConfirmation();
    origin = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const command = kind === 'purchases' ? 'RecordCompletedPurchase' : 'RecordPurchaseProformaSent';
    const body = commandBody(
      command,
      kind === 'purchases' ? 'purchase-record' : 'purchase-proforma',
      payload,
    );
    const target = JSON.parse(body) as { target: { id: string } };
    const box = node('section');
    box.id = 'purchase-evidence-confirmation';
    box.append(
      node(
        'h3',
        kind === 'purchases' ? 'تأیید ثبت شاهد خرید انجام‌شده' : 'تأیید ثبت شاهد ارسال پیش‌فاکتور',
      ),
    );
    box.append(
      recordFacts(kind, { ...payload, id: target.target.id } as unknown as Purchase | Proforma),
    );
    box.append(
      node(
        'p',
        'پس از ثبت، این سند قابل ویرایش یا حذف نیست. این ثبت، موجودی یا پرداخت را تغییر نمی‌دهد و هیچ سندی را ارسال نمی‌کند.',
      ),
    );
    button(box, 'purchase-evidence-confirm', 'تأیید و ثبت همین سند', () => {
      void submit(kind, body);
    });
    button(box, 'purchase-evidence-cancel', 'بازگشت و اصلاح', () => cancelConfirmation(true));
    confirmation = box;
    d.root.append(box);
    box.querySelector('button')!.focus();
  }
  async function submit(kind: PurchaseEvidenceKind, body: string) {
    if (!active || !d.canUse() || d.writeBlocked() || reading || writing) return;
    const observed = generation;
    writing = true;
    cancelConfirmation();
    update();
    status.textContent = 'در حال ثبت و تعیین نتیجهٔ همین درخواست…';
    try {
      await d.command(`/purchasing/${kind}`, body);
      if (!current(observed)) return;
      (kind === 'purchases' ? purchaseForm : proformaForm).reset();
    } catch {
      if (!current(observed)) return;
      status.textContent =
        'ثبت قطعی این سند تأیید نشد. پیام و بخش پیگیری عملیات را بررسی کنید؛ برای نتیجهٔ نامعلوم فقط همان درخواست را پیگیری کنید. ثبت خودکار تکرار نمی‌شود.';
    } finally {
      if (current(observed)) {
        writing = false;
        update();
        status.focus();
      }
    }
  }

  lookupFields.append(node('legend', 'بازیابی سند ثبت‌شده'));
  const kindLabel = node('label'),
    lookupKind = node('select');
  lookupKind.id = 'purchase-evidence-kind';
  for (const [value, title] of [
    ['purchases', 'خرید انجام‌شده'],
    ['proformas', 'پیش‌فاکتور ارسال‌شده'],
  ] as const) {
    const option = node('option', title);
    option.value = value;
    lookupKind.append(option);
  }
  kindLabel.append(node('span', 'نوع سند'), lookupKind);
  lookupFields.append(kindLabel);
  const lookupId = field(lookupFields, 'purchase-evidence-id', 'شناسهٔ سند ثبت‌شده', 36, true);
  lookupId.pattern = uuid.source.slice(1, -1);
  button(lookupFields, 'purchase-evidence-lookup', 'بازیابی سند');
  lookup.append(lookupFields);
  lookup.addEventListener('submit', (event) => {
    event.preventDefault();
    void load(lookupKind.value as PurchaseEvidenceKind, lookupId.value);
  });
  lookupKind.addEventListener('change', () => cancelConfirmation());

  purchaseFields.append(node('legend', 'شاهد خرید انجام‌شده'));
  const documentReference = field(
    purchaseFields,
    'purchase-evidence-document',
    'مرجع سند خرید؛ حداکثر ۱۲۸ بایت',
    128,
  );
  const supplier = field(
    purchaseFields,
    'purchase-evidence-supplier',
    'نام یا مرجع تأمین‌کننده؛ حداکثر ۱۲۸ بایت',
    128,
  );
  const purchaseDate = field(
    purchaseFields,
    'purchase-evidence-date',
    'تاریخ خرید',
    10,
    true,
  );
  attachJalaliPicker(purchaseDate, purchaseDate.parentElement!, { representation: 'gregorian' });
  const material = field(
    purchaseFields,
    'purchase-evidence-material',
    'شرح مواد؛ حداکثر ۵۱۲ بایت',
    512,
  );
  button(purchaseFields, 'purchase-evidence-create', 'بررسی و تأیید شاهد خرید');
  purchaseForm.append(purchaseFields);
  purchaseForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (
      !textValid(documentReference) ||
      !textValid(supplier) ||
      !dateValid(purchaseDate) ||
      !textValid(material, 512)
    )
      return;
    prepare('purchases', {
      purchaseDocumentReference: documentReference.value,
      supplierReference: supplier.value,
      purchaseDate: purchaseDate.value,
      materialDescription: material.value,
    });
  });

  proformaFields.append(node('legend', 'شاهد ارسال پیش‌فاکتور؛ اختیاری'));
  proformaFields.append(
    node(
      'p',
      'ابتدا خرید مرتبط را بازیابی کنید. این بخش فقط شاهد پیش‌فاکتوری را که قبلاً ارسال شده ثبت می‌کند.',
    ),
  );
  const proformaReference = field(
    proformaFields,
    'purchase-evidence-proforma',
    'مرجع پیش‌فاکتور ارسال‌شده؛ حداکثر ۱۲۸ بایت',
    128,
  );
  const sentDate = field(
    proformaFields,
    'purchase-evidence-sent-date',
    'تاریخ ارسال',
    10,
    true,
  );
  attachJalaliPicker(sentDate, sentDate.parentElement!, { representation: 'gregorian' });
  button(proformaFields, 'purchase-evidence-proforma-create', 'بررسی و تأیید شاهد ارسال');
  proformaForm.append(proformaFields);
  proformaForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!purchase || !textValid(proformaReference) || !dateValid(sentDate)) return;
    prepare('proformas', {
      purchaseId: purchase.id,
      proformaReference: proformaReference.value,
      sentDate: sentDate.value,
    });
  });
  function hide() {
    active = false;
    generation++;
    readSequence++;
    controller.abort();
    reading = false;
    writing = false;
    purchase = undefined;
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
    d.root.classList.add('purchase-evidence-panel');
    d.root.replaceChildren(
      node('h2', 'شواهد خرید و ارسال پیش‌فاکتور'),
      node(
        'p',
        'این بخش سند خرید انجام‌شده و شاهد ارسال پیش‌فاکتور را ثبت می‌کند. برای سفارش عملیاتی خرید و دریافت انبار، از بخش‌های مربوط استفاده کنید.',
      ),
      node(
        'p',
        'تاریخ را مطابق سند اصلی از تقویم انتخاب کنید؛ مبلغی خودکار محاسبه نمی‌شود.',
      ),
      status,
      blocked,
      lookup,
      result,
      purchaseForm,
      proformaForm,
    );
    update();
  }
  return {
    show,
    hide,
    update,
    updateControls: update,
    canLeave: () => !writing,
    showRecord(kind: PurchaseEvidenceKind, id: string): Promise<void> {
      if (!active) show();
      return load(kind, id, true);
    },
    refresh() {
      if (lastRead) void load(lastRead.kind, lastRead.id);
    },
    clear() {
      hide();
      lastRead = undefined;
      lookup.reset();
      purchaseForm.reset();
      proformaForm.reset();
    },
  };
}
