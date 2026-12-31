import { formatBusinessTime } from './business-time.js';
import { formatInventoryKg } from './inventory.js';

interface Product {
  description: string;
  orderedKg?: string;
  referenceKg?: string;
  measuredKg?: string;
  measuredDiscrepancyKg?: string;
  orderedMeasuredDiscrepancyKg?: string;
  evidenceReference?: string;
}
export function finalReferenceLabel(kind: 'PRODUCTION_OUTPUT' | 'PACKED_STOCK' | 'MIXED') {
  return kind === 'PRODUCTION_OUTPUT'
    ? 'وزن خروجی تولید'
    : kind === 'MIXED'
      ? 'مجموع وزن خروجی تولید و کالای بسته‌بندی‌شده'
      : 'وزن کالای بسته‌بندی‌شده';
}
interface Order {
  orderNumber: string;
  products: Product[];
  orderedKg?: string;
  referenceKg?: string;
  referenceKind: 'PRODUCTION_OUTPUT' | 'PACKED_STOCK' | 'MIXED';
  readinessBinding: string;
  status: 'READY' | 'WEIGHED';
  measurement?: {
    measuredKg: string;
    discrepancyKg?: string;
    orderedDiscrepancyKg?: string;
    recordedAt: string;
  };
}
interface Dependencies {
  root: HTMLElement;
  canUse(): boolean;
  writeBlocked(): boolean;
  api<T>(path: string, body: object, signal: AbortSignal): Promise<T>;
  command(body: string): Promise<boolean | undefined>;
}

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  return result;
};
const kg = (value?: string) =>
  value === undefined ? 'ثبت نشده' : `${formatInventoryKg(value)} کیلوگرم`;
const signedKg = (value?: string) =>
  value === undefined
    ? 'مبنای مقایسه موجود نیست'
    : `${value.startsWith('-') ? '−' : ''}${formatInventoryKg(value.replace(/^-/, ''))} کیلوگرم`;

/** Dedicated Warehouse projection; identifiers stay in closures and command bodies. */
export function createFinalWeighing(deps: Dependencies) {
  let active = false,
    generation = 0,
    selected: Order | undefined;
  let controller: AbortController | undefined;
  let orders: Order[] = [];
  let page: string | undefined, next: string | undefined;
  let previous: (string | undefined)[] = [];
  let status: HTMLElement, body: HTMLElement;
  const allowed = () => active && deps.canUse();
  function notice(value: string, error = false) {
    status.textContent = value;
    status.dataset.kind = error ? 'error' : 'success';
  }
  function row(parent: HTMLElement, label: string, value: string) {
    const term = element('dt', label),
      definition = element('dd');
    const suffix = ' کیلوگرم';
    if (value.endsWith(suffix)) {
      const number = element('bdi', value.slice(0, -suffix.length));
      number.dir = 'ltr';
      definition.append(number, suffix);
    } else definition.textContent = value;
    parent.append(term, definition);
  }
  function render() {
    body.replaceChildren();
    if (!selected) {
      if (!orders.length) {
        body.append(element('p', 'سفارشی برای نمایش موجود نیست.'));
      }
      const list = element('ul');
      list.className = 'final-weighing-orders';
      for (const order of orders) {
        const item = element('li'),
          button = element('button');
        button.type = 'button';
        const number = element('bdi', order.orderNumber);
        number.dir = 'auto';
        button.append(
          element('span', 'سفارش '),
          number,
          element('span', order.status === 'READY' ? ' — آمادهٔ توزین' : ' — توزین ثبت شده'),
        );
        button.addEventListener('click', () => {
          selected = order;
          render();
        });
        item.append(button);
        list.append(item);
      }
      body.append(list);
      if (previous.length) {
        const back = element('button', 'صفحهٔ قبل');
        back.type = 'button';
        back.addEventListener('click', () => void load(previous.pop()));
        body.append(back);
      }
      if (next) {
        const more = element('button', 'صفحهٔ بعد');
        more.type = 'button';
        more.addEventListener('click', () => {
          previous.push(page);
          void load(next);
        });
        body.append(more);
      }
      return;
    }
    const order = selected;
    const back = element('button', 'بازگشت به سفارش‌ها');
    back.type = 'button';
    back.addEventListener('click', () => {
      selected = undefined;
      render();
    });
    const title = element('h3');
    const number = element('bdi', order.orderNumber);
    number.dir = 'auto';
    title.append('سفارش ', number);
    body.append(back, title);
    const products = element('ul');
    products.className = 'final-weighing-products';
    for (const [index, product] of order.products.entries()) {
      const item = element('li');
      item.append(element('strong', `قلم ${index + 1}: ${product.description}`));
      const facts = element('dl');
      row(facts, 'وزن سفارش', kg(product.orderedKg));
      row(facts, 'وزن مرجع ثبت‌شده', kg(product.referenceKg));
      if (product.measuredKg !== undefined) {
        row(facts, 'وزن مستقل اندازه‌گیری‌شده', kg(product.measuredKg));
        row(facts, 'اختلاف با وزن مرجع قلم', signedKg(product.measuredDiscrepancyKg));
        row(facts, 'اختلاف با وزن سفارش قلم', signedKg(product.orderedMeasuredDiscrepancyKg));
        if (product.evidenceReference) row(facts, 'مرجع شاهد توزین قلم', product.evidenceReference);
      }
      item.append(facts);
      products.append(item);
    }
    body.append(products);
    const facts = element('dl');
    row(facts, 'وزن کل سفارش', kg(order.orderedKg));
    const referenceLabel = finalReferenceLabel(order.referenceKind);
    row(facts, referenceLabel, kg(order.referenceKg));
    if (order.measurement) {
      row(facts, 'وزن نهایی اندازه‌گیری‌شده', kg(order.measurement.measuredKg));
      row(facts, `اختلاف با ${referenceLabel}`, signedKg(order.measurement.discrepancyKg));
      row(facts, 'اختلاف با وزن سفارش', signedKg(order.measurement.orderedDiscrepancyKg));
      row(facts, 'زمان ثبت', formatBusinessTime(order.measurement.recordedAt));
      body.append(facts, element('p', 'وزن نهایی این سفارش ثبت شده است.'));
      return;
    }
    body.append(facts);
    const explanation = element(
      'p',
      'وزن خالص واقعی کل سفارش را وارد کنید. این ثبت به‌تنهایی مجوز تحویل یا صدور صورتحساب نیست.',
    );
    const form = element('form'),
      fieldset = element('fieldset');
    form.id = 'final-weighing-form';
    fieldset.disabled = deps.writeBlocked();
    const legend = element('legend', 'ثبت وزن نهایی'),
      weightLabel = element('label', 'وزن خالص کل (کیلوگرم کامل)'),
      weight = element('input');
    weight.id = 'final-weighing-kg';
    weightLabel.htmlFor = weight.id;
    weight.required = true;
    weight.inputMode = 'numeric';
    weight.dir = 'ltr';
    weight.pattern = '[1-9][0-9]{0,19}';
    weight.autocomplete = 'off';
    weightLabel.append(weight);
    const evidenceLabel = element('label', 'مرجع شاهد توزین (اختیاری)'),
      reference = element('input');
    reference.id = 'final-weighing-evidence';
    evidenceLabel.htmlFor = reference.id;
    reference.maxLength = 128;
    reference.autocomplete = 'off';
    evidenceLabel.append(reference);
    const individual = element('fieldset');
    individual.append(
      element('legend', 'وزن مستقل قلم‌ها (اختیاری)'),
      element(
        'p',
        'فقط برای قلمی وزن وارد کنید که جداگانه اندازه‌گیری شده است. وزن کل بین قلم‌ها تقسیم نمی‌شود.',
      ),
    );
    const lineInputs = order.products.map((product, index) => {
      const line = element('div');
      const label = element('label', `وزن مستقل قلم ${index + 1}: ${product.description}`);
      const input = element('input');
      input.id = `final-weighing-line-${index + 1}`;
      label.htmlFor = input.id;
      input.inputMode = 'numeric';
      input.dir = 'ltr';
      input.pattern = '[1-9][0-9]{0,19}';
      input.autocomplete = 'off';
      const error = element('p');
      error.id = `final-weighing-line-error-${index + 1}`;
      error.setAttribute('role', 'alert');
      input.setAttribute('aria-describedby', error.id);
      input.addEventListener('invalid', () => {
        error.textContent = 'وزن مستقل را به کیلوگرم کامل و با رقم لاتین وارد کنید.';
      });
      label.append(input);
      const evidence = element('label', `مرجع شاهد قلم ${index + 1} (اختیاری)`);
      const evidenceInput = element('input');
      evidenceInput.id = `final-weighing-line-evidence-${index + 1}`;
      evidence.htmlFor = evidenceInput.id;
      evidenceInput.maxLength = 128;
      evidenceInput.autocomplete = 'off';
      evidenceInput.setAttribute('aria-describedby', error.id);
      input.addEventListener('input', () => {
        evidenceInput.setCustomValidity('');
        error.textContent = '';
      });
      evidenceInput.addEventListener('input', () => {
        evidenceInput.setCustomValidity('');
        error.textContent = '';
      });
      evidenceInput.addEventListener('invalid', () => {
        error.textContent = evidenceInput.validationMessage;
      });
      evidence.append(evidenceInput);
      line.append(label, evidence, error);
      individual.append(line);
      return { input, evidenceInput };
    });
    const submit = element('button', 'ثبت وزن نهایی');
    submit.type = 'submit';
    fieldset.append(legend, weightLabel, evidenceLabel, individual, submit);
    form.append(fieldset);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      for (const { input, evidenceInput } of lineInputs) {
        evidenceInput.setCustomValidity(
          evidenceInput.value && !input.value ? 'ابتدا وزن مستقل این قلم را وارد کنید.' : '',
        );
      }
      if (!form.reportValidity() || !allowed() || deps.writeBlocked()) return;
      fieldset.disabled = true;
      notice('در حال ثبت و بررسی نتیجه…');
      const payload = {
        measuredKg: weight.value,
        readinessBinding: order.readinessBinding,
        ...(reference.value ? { evidenceReference: reference.value } : {}),
        ...(() => {
          const lineMeasurements = lineInputs.flatMap(({ input, evidenceInput }, index) =>
            input.value
              ? [
                  {
                    lineNumber: index + 1,
                    measuredKg: input.value,
                    ...(evidenceInput.value ? { evidenceReference: evidenceInput.value } : {}),
                  },
                ]
              : [],
          );
          return lineMeasurements.length ? { lineMeasurements } : {};
        })(),
      };
      const command = JSON.stringify({
        command: 'RecordFinalWeight',
        contract_version: 1,
        idempotency_key: crypto.randomUUID(),
        target: { kind: 'sales-order-number', id: order.orderNumber },
        payload,
        preconditions: {},
      });
      void deps
        .command(command)
        .then(async (accepted) => {
          if (!allowed()) return;
          if (accepted) {
            selected = undefined;
            await load(page);
            notice('وزن نهایی ثبت شد.');
          } else {
            fieldset.disabled = deps.writeBlocked();
            notice('ثبت پذیرفته نشد؛ وضعیت سفارش را تازه‌سازی و بررسی کنید.', true);
          }
        })
        .catch(() => {
          if (!allowed()) return;
          fieldset.disabled = true;
          notice('پاسخ قطعی دریافت نشد؛ از پیگیری همان درخواست استفاده کنید.', true);
        });
    });
    body.append(explanation, form);
  }
  async function load(after?: string) {
    const current = ++generation;
    controller?.abort();
    controller = new AbortController();
    deps.root.setAttribute('aria-busy', 'true');
    notice('در حال دریافت سفارش‌ها…');
    try {
      const result = await deps.api<{ data: { orders: Order[]; nextCursor?: string } }>(
        '/weighing/v1/orders/query',
        after ? { cursor: after } : {},
        controller.signal,
      );
      if (!allowed() || current !== generation) return;
      orders = result.data.orders.filter((order) => !!order.orderNumber);
      page = after;
      next = result.data.nextCursor;
      selected = undefined;
      render();
      notice('فهرست به‌روز شد.');
    } catch {
      if (!allowed() || current !== generation) return;
      orders = [];
      selected = undefined;
      render();
      notice('دریافت سفارش‌ها انجام نشد؛ دوباره تلاش کنید.', true);
    } finally {
      if (allowed() && current === generation) deps.root.setAttribute('aria-busy', 'false');
    }
  }
  return {
    show() {
      active = true;
      previous = [];
      page = undefined;
      next = undefined;
      const title = element('h2', 'توزین نهایی سفارش');
      title.id = 'final-weighing-title';
      const refresh = element('button', 'تازه‌سازی فهرست');
      refresh.type = 'button';
      refresh.id = 'final-weighing-refresh';
      refresh.addEventListener('click', () => {
        previous = [];
        void load();
      });
      status = element('p');
      status.id = 'final-weighing-status';
      status.setAttribute('role', 'status');
      body = element('div');
      body.id = 'final-weighing-result';
      deps.root.replaceChildren(title, refresh, status, body);
      void load();
    },
    hide() {
      active = false;
      generation++;
      controller?.abort();
    },
    clear() {
      active = false;
      generation++;
      controller?.abort();
      orders = [];
      selected = undefined;
      previous = [];
      page = undefined;
      next = undefined;
      deps.root.replaceChildren();
    },
  };
}
