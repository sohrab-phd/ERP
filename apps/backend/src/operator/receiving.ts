import { commandBody } from './intent.js';
import { attachJalaliPicker, parseJalaliDate } from './jalali-picker.js';

type Row = Record<string, unknown>;
interface Option {
  optionId: string;
  catalogue: string;
  label: string;
}
interface Page {
  items: Row[];
  nextAfterId?: string;
  snapshotAt?: string;
}
interface Order {
  orderId: string;
  orderReference: string;
  lines: Row[];
}
interface Dependencies {
  root: HTMLElement;
  location?: { id: string; label: string };
  api<T>(path: string, body?: object): Promise<T>;
  catalogues(): Option[];
  submit(body: string): Promise<void>;
  render(value: Row): HTMLElement;
  message(text: string): void;
  failure(error: unknown): void;
}
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
};
const names = {
  materialTypeOptionId: 'نوع کالا',
  widthM: 'عرض (متر)',
  thicknessMm: 'ضخامت (میلی‌متر)',
  unitWeightKg: 'وزن واقعی هر واحد (کیلوگرم، W1)',
  colorOptionId: 'رنگ',
  qualityGradeOptionId: 'کیفیت',
  ralColorNumber: 'شماره رئال رنگ',
  lengthM: 'طول (متر)',
};
const kinds: Record<string, string> = {
  materialTypeOptionId: 'MATERIAL_TYPE',
  colorOptionId: 'COLOR',
  qualityGradeOptionId: 'QUALITY_GRADE',
};
const optional = ['colorOptionId', 'qualityGradeOptionId', 'ralColorNumber', 'lengthM'];
const decimal = '(0|[1-9][0-9]{0,19})(\\.[0-9]{1,18})?';
const dimension = new RegExp('^' + decimal + '$(?![\\s\\S])', 'u');
const documentKg = /^[0-9]+(?:\.[0-9]+)?$(?![\s\S])/u;
const wholeKg = /^[1-9][0-9]{0,19}$(?![\s\S])/u;
const validText = (value: string) =>
  /[^\s]/u.test(value) &&
  !/[\p{Cc}\p{Cs}]/u.test(value) &&
  [...value].length <= 128 &&
  new TextEncoder().encode(value).length <= 512;
const stockTypes = new Set([
  'COIL',
  'Coil',
  'coil',
  'رول',
  'کویل',
  'SHEET',
  'Sheet',
  'sheet',
  'ورق',
  'ANGLE',
  'Angle',
  'angle',
  'نبشی',
  'BEAM',
  'Beam',
  'beam',
  'تیرآهن',
]);
const acknowledgement = {
  confirmed: [
    'دریافت فیزیکی این واحد و مقادیر واقعی را تأیید می‌کنم',
    'حضور واحد و درستی مقادیر واقعی را بررسی کنید.',
  ],
  unordered: [
    'کالای بدون خط سفارش بررسی و پذیرفته شد',
    'ثبت این واحد به خط سفارش متصل نیست و پذیرش جداگانه لازم دارد.',
  ],
  changedW1: ['وزن متفاوت W1 بررسی و پذیرفته شد', 'وزن واقعی واحد با وزن خط سفارش متفاوت است.'],
  specificationMismatch: [
    'مغایرت مشخصات بررسی و پذیرفته شد',
    'یک یا چند مشخصهٔ واقعی با خط سفارش متفاوت است.',
  ],
  excess: [
    'مازاد بر سفارش بررسی و پذیرفته شد',
    'این واحد با احتساب دریافت‌های قبلی و همین فرم از تعداد سفارش فراتر می‌رود.',
  ],
} as const;
type Acknowledgement = keyof typeof acknowledgement;
type Control = HTMLInputElement | HTMLSelectElement;
const originalNames: Record<string, string> = {
  materialTypeOptionId: 'materialType',
  colorOptionId: 'color',
  qualityGradeOptionId: 'qualityGrade',
};
function comparable(name: string, value: unknown): unknown {
  if (value && typeof value === 'object') return (value as Row).optionId;
  if (typeof value === 'string' && ['widthM', 'thicknessMm', 'lengthM'].includes(name)) {
    const [integer, fraction = ''] = value.split('.');
    return integer + '.' + fraction.replace(/0+$/u, '');
  }
  return value;
}

/** One arrival editor. Server remains authoritative for comparisons, progress and IPS effects. */
export function createReceiving(deps: Dependencies) {
  let generation = 0,
    blocked = false,
    reviewed: string | undefined;
  let fields: HTMLFieldSetElement | undefined, review: HTMLElement | undefined;
  let confirm: HTMLButtonElement | undefined;
  let reset: HTMLButtonElement | undefined;
  let errors: HTMLElement | undefined;
  let pendingFocus: Control | undefined;
  let lookupReference: HTMLInputElement | undefined;
  let validating = false;
  const presentation = new Map<Control, { wrapper: HTMLElement; error: HTMLElement }>();
  const orders = new Map<string, Order>();
  const progress = new Map<string, { orderId: string; lineId: string; count: string }>();
  const units: {
    id: string;
    root: HTMLElement;
    controls: Map<string, HTMLInputElement | HTMLSelectElement>;
    refreshLine(): void;
  }[] = [];
  const waybills: { id: string; reference: HTMLInputElement; yellow: HTMLInputElement }[] = [];
  const receipts: { id: string; reference: HTMLInputElement }[] = [];
  const catalogueSelects = new Map<HTMLSelectElement, string>();
  const unitOrderSelects: HTMLSelectElement[] = [];
  const docSelects = new Map<HTMLSelectElement, 'waybill' | 'receipt'>();
  let header: Record<string, HTMLInputElement> = {},
    weightSource: HTMLSelectElement;
  let unitList: HTMLElement, waybillList: HTMLElement, receiptList: HTMLElement;
  const handle = (work: () => Promise<void>) => () => {
    void work().catch((error: unknown) => {
      // The application request wrapper handles lock/expiry; never restore a cleared editor.
      if (fields) deps.failure(error);
    });
  };
  function label(parent: HTMLElement, text: string, control: Control) {
    const wrapper = make('div');
    wrapper.className = 'receive-field';
    const title = make('label');
    title.setAttribute('for', control.id);
    title.append(make('span', text));
    title.append(control);
    const error = make('span');
    error.className = 'receive-field-error';
    error.id = control.id + '-error';
    error.hidden = true;
    control.setAttribute('aria-describedby', error.id);
    wrapper.append(title, error);
    parent.append(wrapper);
    presentation.set(control, { wrapper, error });
    return control;
  }
  function grid(parent: HTMLElement) {
    const element = make('div');
    element.className = 'receive-grid';
    parent.append(element);
    return element;
  }
  function part(parent: HTMLElement, title: string, hint?: string) {
    const element = make('div');
    element.className = 'receive-part';
    element.append(make('h3', title));
    if (hint) element.append(make('p', hint));
    parent.append(element);
    return element;
  }
  function disclose(control: Control, visible: boolean, required = false) {
    presentation.get(control)!.wrapper.hidden = !visible;
    control.disabled = !visible;
    control.required = visible && required;
  }
  function input(
    parent: HTMLElement,
    text: string,
    id: string,
    required = false,
    pattern?: string,
  ) {
    const control = make('input');
    control.id = id;
    control.name = id;
    control.required = required;
    control.dir = 'auto';
    control.setAttribute('autocomplete', 'off');
    control.spellcheck = false;
    if (pattern) {
      control.pattern = pattern;
      control.dir = 'ltr';
      control.inputMode = 'decimal';
    }
    label(parent, text, control);
    return control;
  }
  function select(parent: HTMLElement, text: string, id: string) {
    const control = make('select');
    control.id = id;
    control.name = id;
    label(parent, text, control);
    return control;
  }
  function button(parent: HTMLElement, text: string, work: () => void) {
    const b = make('button', text);
    b.type = 'button';
    b.addEventListener('click', work);
    parent.append(b);
    return b;
  }
  function options(
    control: HTMLSelectElement,
    values: { id: string; label: string }[],
    empty: string,
  ) {
    const selected = control.value;
    const first = make('option', empty);
    first.value = '';
    control.replaceChildren(first);
    for (const value of values) {
      const o = make('option', value.label);
      o.value = value.id;
      control.append(o);
    }
    control.value = selected;
  }
  function refreshCatalogues() {
    for (const [control, kind] of catalogueSelects)
      options(
        control,
        deps
          .catalogues()
          .filter((o) => o.catalogue === kind)
          .map((o) => ({ id: o.optionId, label: o.label })),
        'انتخاب کنید',
      );
  }
  function refreshDocuments() {
    for (const [control, kind] of docSelects) {
      const docs = kind === 'waybill' ? waybills : receipts;
      options(
        control,
        docs.map((doc, index) => ({
          id: doc.id,
          label: `${index + 1} · ${doc.reference.value || 'شماره را وارد کنید'}`,
        })),
        'سند را انتخاب کنید',
      );
      if (!control.value && docs.length === 1) control.value = docs[0]!.id;
    }
  }
  function addWaybill() {
    const id = crypto.randomUUID(),
      box = make('fieldset');
    box.append(make('legend', `بارنامهٔ ${waybills.length + 1}`));
    const row = grid(box);
    const reference = input(row, 'شماره بارنامه (الزامی)', `waybill-${id}`, true);
    const yellow = input(row, 'شماره بارنامه حواله (برگ زرد، اختیاری)', `yellow-${id}`);
    reference.addEventListener('input', refreshDocuments);
    waybills.push({ id, reference, yellow });
    removeDocument(box, waybills, id, [reference, yellow], 'بارنامه', waybillList);
    waybillList.append(box);
    refreshDocuments();
  }
  function addReceipt() {
    const id = crypto.randomUUID(),
      box = make('fieldset');
    box.append(make('legend', `رسید انبار ${receipts.length + 1}`));
    const reference = input(box, 'شماره رسید انبار (الزامی)', `receipt-${id}`, true);
    reference.addEventListener('input', refreshDocuments);
    receipts.push({ id, reference });
    removeDocument(box, receipts, id, [reference], 'رسید انبار', receiptList);
    receiptList.append(box);
    refreshDocuments();
  }
  function removeDocument(
    box: HTMLElement,
    docs: { id: string }[],
    id: string,
    controls: Control[],
    title: string,
    list: HTMLElement,
  ) {
    const remove = button(box, `حذف ${title}`, () => {
      if (docs.length === 1) return;
      if ([...docSelects.keys()].some((control) => control.value === id)) {
        present(
          new Map([
            [
              controls[0]!,
              'برای حذف این سند، ابتدا مرجع وزن و واحدهای متصل را به سند دیگری اختصاص دهید.',
            ],
          ]),
        );
        focusControl(controls[0]!);
        return;
      }
      docs.splice(
        docs.findIndex((doc) => doc.id === id),
        1,
      );
      for (const control of controls) presentation.delete(control);
      box.remove();
      list.querySelectorAll('legend').forEach((legend, index) => {
        legend.textContent = `${title} ${index + 1}`;
      });
      refreshDocuments();
      updateValidation();
    });
    remove.className = 'receive-remove secondary';
  }
  function refreshOrders() {
    for (const control of unitOrderSelects)
      options(
        control,
        [...orders.values()].map((o) => ({ id: o.orderId, label: o.orderReference })),
        'سفارش را انتخاب کنید',
      );
    for (const unit of units) unit.refreshLine();
  }
  function addUnit() {
    const id = crypto.randomUUID(),
      root = make('fieldset'),
      controls = new Map<string, HTMLInputElement | HTMLSelectElement>();
    root.append(make('legend', `واحد فیزیکی ${units.length + 1}`));
    root.className = 'receive-unit';
    const identity = grid(root);
    controls.set(
      'internalSystemCode',
      input(identity, 'شماره سیستم واحد (الزامی)', `system-${id}`, true),
    );
    controls.set('productNumber', input(identity, 'شماره محصول (الزامی)', `product-${id}`, true));
    const association = select(identity, 'ارتباط واحد با سفارش', `association-${id}`);
    for (const [value, text] of [
      ['ORDER_LINE', 'خط سفارش'],
      ['ORDER_ONLY', 'فقط سفارش؛ بدون خط'],
      ['UNLINKED', 'بدون ارتباط با سفارش'],
    ]) {
      const o = make('option', text);
      o.value = value!;
      association.append(o);
    }
    association.value = 'UNLINKED';
    controls.set('kind', association);
    const links = grid(root);
    const order = select(links, 'سفارش این واحد (الزامی)', `unit-order-${id}`);
    controls.set('orderId', order);
    order.required = true;
    unitOrderSelects.push(order);
    const line = select(links, 'خط سفارش این واحد (الزامی)', `unit-line-${id}`);
    controls.set('lineId', line);
    line.required = true;
    const original = make('details');
    original.className = 'original-actual';
    root.append(original);
    function showOriginal() {
      const source = orders.get(order.value)?.lines.find((l) => l.lineId === line.value);
      original.hidden = association.value !== 'ORDER_LINE' || !source;
      copyOriginal.hidden = original.hidden;
      original.replaceChildren(make('summary', 'مشخصات و پیشرفت خط سفارش'));
      if (source) original.append(deps.render(source));
    }
    function updateLines() {
      options(
        line,
        (orders.get(order.value)?.lines ?? []).map((l) => ({
          id: String(l.lineId),
          label: `خط ${String(l.position)} · آیتم ${typeof l.itemNumber === 'string' ? l.itemNumber : 'ثبت نشده'}`,
        })),
        'خط را انتخاب کنید',
      );
      showOriginal();
    }
    order.addEventListener('change', updateLines);
    line.addEventListener('change', showOriginal);
    const updateAssociation = () => {
      disclose(order, association.value !== 'UNLINKED', true);
      disclose(line, association.value === 'ORDER_LINE', true);
      showOriginal();
    };
    association.addEventListener('change', updateAssociation);
    const specifications = grid(root);
    const extra = make('details');
    extra.className = 'receive-optional';
    extra.append(make('summary', 'جزئیات اختیاری واحد'));
    const extraGrid = grid(extra);
    for (const [name, text] of Object.entries(names)) {
      let control: HTMLInputElement | HTMLSelectElement;
      const opt = optional.includes(name);
      const group = opt ? make('div') : specifications;
      if (opt) extraGrid.append(group);
      if (opt) {
        const state = select(group, `وضعیت ${text}`, `state-${name}-${id}`);
        for (const [value, title] of [
          ['NOT_RECORDED', 'ثبت نشده'],
          ['VALUE', 'مقدار بررسی و ثبت شد'],
          ['ABSENT', 'نبود مقدار بررسی و تأیید شد'],
        ]) {
          const o = make('option', title);
          o.value = value!;
          state.append(o);
        }
        state.value = 'NOT_RECORDED';
        controls.set(`${name}State`, state);
        state.addEventListener('change', () => disclose(control, state.value === 'VALUE', true));
      }
      if (kinds[name]) {
        control = select(group, `${text}${opt ? '' : ' واقعی (الزامی)'}`, `${name}-${id}`);
        catalogueSelects.set(control, kinds[name]);
        control.required = !opt;
      } else
        control = input(
          group,
          `${text}${opt ? '' : ' (الزامی)'}`,
          `${name}-${id}`,
          !opt,
          name === 'unitWeightKg'
            ? '[1-9][0-9]{0,19}'
            : ['widthM', 'thicknessMm', 'lengthM'].includes(name)
              ? decimal
              : undefined,
        );
      controls.set(name, control);
      if (opt) disclose(control, false);
    }
    root.append(extra);
    const copyOriginal = button(root, 'مشخصات همین واحد مطابق اصل بررسی شد؛ درج مقادیر', () => {
      const source = orders.get(order.value)?.lines.find((l) => l.lineId === line.value);
      if (!source) {
        deps.message('ابتدا خط اصل سفارش را انتخاب کنید.');
        return;
      }
      for (const name of Object.keys(names)) {
        const sourceName = originalNames[name] ?? name;
        const value = source[sourceName];
        const exact = value && typeof value === 'object' ? String((value as Row).optionId) : value;
        const control = controls.get(name)!;
        if (exact !== undefined && exact !== null) {
          const state = controls.get(`${name}State`);
          if (state) {
            state.value = 'VALUE';
            disclose(control, true, true);
          }
          if (typeof exact === 'string') control.value = exact;
        }
      }
      updateValidation();
    });
    copyOriginal.className = 'secondary';
    const documents = grid(root);
    const waybill = select(documents, 'بارنامهٔ این واحد (الزامی)', `unit-waybill-${id}`);
    waybill.required = true;
    docSelects.set(waybill, 'waybill');
    controls.set('waybillId', waybill);
    const receipt = select(documents, 'رسید انبار این واحد (الزامی)', `unit-receipt-${id}`);
    receipt.required = true;
    docSelects.set(receipt, 'receipt');
    controls.set('receiptId', receipt);
    controls.set(
      'weightEvidenceReference',
      input(extraGrid, 'مرجع شاهد وزن W1 (اختیاری)', `weight-evidence-${id}`),
    );
    const checks = make('div');
    checks.className = 'receive-checks';
    checks.append(make('h4', 'بازبینی و تأییدهای این واحد'));
    root.append(checks);
    for (const [name, [title, hint]] of Object.entries(acknowledgement)) {
      const check = input(
        checks,
        title + ' (الزامی)',
        `accept-${name}-${id}`,
        name === 'confirmed',
      );
      check.type = 'checkbox';
      const { wrapper, error } = presentation.get(check)!;
      wrapper.className =
        name === 'confirmed' ? 'receive-check' : 'receive-check receive-exception';
      const help = make('span', hint);
      help.className = 'receive-check-hint';
      help.id = check.id + '-help';
      wrapper.append(help);
      check.setAttribute('aria-describedby', help.id + ' ' + error.id);
      controls.set(name, check);
    }
    button(root, 'حذف این واحد پیش از تأیید', () => {
      const index = units.findIndex((u) => u.id === id);
      if (index >= 0) units.splice(index, 1);
      root.remove();
      for (const [position, unit] of units.entries())
        unit.root.querySelector('legend')!.textContent = `واحد فیزیکی ${position + 1}`;
      for (const c of controls.values()) {
        presentation.delete(c);
        if (c instanceof HTMLSelectElement) {
          catalogueSelects.delete(c);
          docSelects.delete(c);
        }
      }
      const selectIndex = unitOrderSelects.indexOf(order);
      if (selectIndex >= 0) unitOrderSelects.splice(selectIndex, 1);
      updateValidation();
    });
    units.push({ id, root, controls, refreshLine: updateLines });
    unitList.append(root);
    refreshOrders();
    refreshCatalogues();
    refreshDocuments();
    updateAssociation();
    updateValidation();
  }
  function requiredConfirmations() {
    const count = new Map<string, bigint>();
    return units.map(({ controls }) => {
      const value = (name: string) => controls.get(name)!.value;
      const required = new Set<Acknowledgement>(['confirmed']);
      if (value('kind') !== 'ORDER_LINE') required.add('unordered');
      else {
        const orderId = value('orderId'),
          lineId = value('lineId');
        const original = orders.get(orderId)?.lines.find((line) => line.lineId === lineId);
        if (original) {
          const weight = value('unitWeightKg');
          if (wholeKg.test(weight) && original.unitWeightKg !== weight) required.add('changedW1');
          for (const name of Object.keys(names)) {
            if (name === 'unitWeightKg') continue;
            const state = controls.get(name + 'State')?.value;
            const old = original[originalNames[name] ?? name];
            if (state === 'NOT_RECORDED' || (!state && !value(name))) continue;
            if (
              state === 'ABSENT'
                ? old !== undefined
                : value(name) !== '' && comparable(name, old) !== comparable(name, value(name))
            )
              required.add('specificationMismatch');
          }
          const key = orderId + '/' + lineId;
          const n = (count.get(key) ?? 0n) + 1n;
          count.set(key, n);
          const prior = progress.get(key)?.count;
          if (
            prior !== undefined &&
            typeof original.orderedUnitCount === 'string' &&
            /^\d+$/u.test(prior) &&
            /^\d+$/u.test(original.orderedUnitCount) &&
            BigInt(prior) + n > BigInt(original.orderedUnitCount)
          )
            required.add('excess');
        }
      }
      for (const name of Object.keys(acknowledgement) as Acknowledgement[]) {
        const check = controls.get(name) as HTMLInputElement;
        const applicable = required.has(name);
        if (!applicable) check.checked = false;
        disclose(check, applicable, applicable);
      }
      return required;
    });
  }
  function present(issues: ReadonlyMap<Control, string>, general?: string) {
    for (const [control, { error }] of presentation) {
      const problem = issues.get(control);
      control.setAttribute('aria-invalid', problem ? 'true' : 'false');
      error.textContent = problem ?? '';
      error.hidden = !problem;
    }
    if (!errors) return;
    errors.replaceChildren();
    errors.hidden = !issues.size && !general;
    if (errors.hidden) return;
    errors.append(make('h3', 'موارد نیازمند بررسی'));
    if (general) errors.append(make('p', general));
    const list = make('ul');
    for (const [control, message] of issues) {
      const link = make('a', message);
      link.href = '#' + control.id;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        focusControl(control);
      });
      const li = make('li');
      li.append(link);
      list.append(li);
    }
    if (issues.size) errors.append(list);
  }
  function focusControl(control: Control) {
    for (
      let parent = presentation.get(control)?.wrapper.parentElement;
      parent;
      parent = parent.parentElement
    )
      if (parent.tagName === 'DETAILS') (parent as HTMLDetailsElement).open = true;
    control.focus();
  }
  function updateValidation(focus = false) {
    const confirmations = requiredConfirmations();
    if (!validating && !focus) return true;
    const issues = new Map<Control, string>();
    function text(control: Control, name: string, optional = false) {
      if (optional && control.value === '') return;
      if (!validText(control.value))
        issues.set(control, `${name} را وارد کنید (۱ تا ۱۲۸ نویسه، بدون نویسهٔ کنترلی).`);
    }
    const date = header.arrivalDateJalali!;
    if (!parseJalaliDate(date.value))
      issues.set(
        date,
        'تاریخ معتبر جلالی بین ۱۲۰۶ و ۱۴۹۸ را انتخاب کنید یا با قالب YYYY-MM-DD و رقم لاتین بنویسید.',
      );
    for (const [key, title] of [
      ['originNetKg', 'وزن W2'],
      ['destinationNetKg', 'وزن W3'],
    ] as const) {
      const control = header[key]!;
      if (
        (key === 'originNetKg' || control.value !== '') &&
        (!documentKg.test(control.value) || control.value.length > 65536)
      )
        issues.set(
          control,
          `${title} را با رقم لاتین و در صورت نیاز ممیز نقطه وارد کنید. صفر پذیرفته می‌شود.`,
        );
    }
    text(header.truckNumber!, 'شماره کامیون', true);
    text(header.originatingCompany!, 'نام شرکت مبدأ', true);
    text(header.driverName!, 'نام راننده', true);
    const used = (kind: string, id: string) =>
      units.some(({ controls }) => controls.get(kind)!.value === id);
    for (const [docs, field, title] of [
      [waybills, 'waybillId', 'شماره بارنامه'],
      [receipts, 'receiptId', 'شماره رسید انبار'],
    ] as const) {
      const refs = new Map<string, Control>();
      for (const doc of docs) {
        text(doc.reference, title);
        if ('yellow' in doc) text(doc.yellow, 'شماره برگ زرد', true);
        const prior = refs.get(doc.reference.value);
        if (doc.reference.value && prior) {
          issues.set(prior, `${title} تکراری است.`);
          issues.set(doc.reference, `${title} تکراری است.`);
        }
        refs.set(doc.reference.value, doc.reference);
        if (!issues.has(doc.reference) && units.length && !used(field, doc.id))
          issues.set(doc.reference, `این سند را به دست‌کم یک واحد اختصاص دهید یا آن را حذف کنید.`);
      }
    }
    if (!waybills.some((doc) => doc.id === weightSource.value))
      issues.set(weightSource, 'بارنامهٔ مرجع وزن کل محموله را انتخاب کنید.');
    const codes = new Map<string, Control>();
    for (const [index, { controls }] of units.entries()) {
      const c = (key: string) => controls.get(key)!;
      text(c('internalSystemCode'), 'شماره سیستم واحد');
      const code = c('internalSystemCode'),
        repeated = codes.get(code.value);
      if (code.value && repeated) {
        issues.set(repeated, 'شماره سیستم هر واحد باید در این دریافت یکتا باشد.');
        issues.set(code, 'شماره سیستم هر واحد باید در این دریافت یکتا باشد.');
      }
      codes.set(code.value, code);
      text(c('productNumber'), 'شماره محصول');
      if (c('kind').value !== 'UNLINKED' && !orders.has(c('orderId').value))
        issues.set(
          c('orderId'),
          'ابتدا سفارش را در بخش اصل سفارش بازیابی و سپس آن را انتخاب کنید.',
        );
      if (
        c('kind').value === 'ORDER_LINE' &&
        orders.has(c('orderId').value) &&
        !progress.has(c('orderId').value + '/' + c('lineId').value)
      )
        issues.set(
          c('lineId'),
          'خط سفارش را انتخاب کنید یا اصل سفارش و پیشرفت را دوباره بازیابی کنید.',
        );
      for (const [name, title] of [
        ['waybillId', 'بارنامه'],
        ['receiptId', 'رسید انبار'],
      ] as const)
        if (!c(name).value) issues.set(c(name), `${title} مرتبط با این واحد را انتخاب کنید.`);
      const material = deps
        .catalogues()
        .find(
          (o) => o.optionId === c('materialTypeOptionId').value && o.catalogue === 'MATERIAL_TYPE',
        );
      if (!material || !stockTypes.has(material.label))
        issues.set(
          c('materialTypeOptionId'),
          material
            ? 'این نوع کالا برای ثبت موجودی پشتیبانی نمی‌شود. نوع واقعی پشتیبانی‌شده را انتخاب کنید.'
            : 'نوع کالای واقعی را از کاتالوگ انتخاب کنید.',
        );
      for (const name of ['widthM', 'thicknessMm', 'lengthM'] as const)
        if (
          (name !== 'lengthM' || c('lengthMState').value === 'VALUE') &&
          (!dimension.test(c(name).value) || !/[1-9]/u.test(c(name).value))
        )
          issues.set(
            c(name),
            `${names[name]} را به صورت عدد مثبت با رقم لاتین و ممیز نقطه وارد کنید.`,
          );
      if (!wholeKg.test(c('unitWeightKg').value))
        issues.set(
          c('unitWeightKg'),
          'وزن W1 را با رقم لاتین، به صورت عدد صحیح مثبت تا ۲۰ رقم وارد کنید.',
        );
      for (const name of ['colorOptionId', 'qualityGradeOptionId'] as const)
        if (
          c(name + 'State').value === 'VALUE' &&
          !deps
            .catalogues()
            .some((o) => o.optionId === c(name).value && o.catalogue === kinds[name])
        )
          issues.set(c(name), `${names[name]} را از کاتالوگ مرتبط انتخاب کنید.`);
      if (c('ralColorNumberState').value === 'VALUE') text(c('ralColorNumber'), 'شماره رئال رنگ');
      text(c('weightEvidenceReference'), 'مرجع شاهد وزن W1', true);
      for (const flag of confirmations[index]!)
        if (!(c(flag) as HTMLInputElement).checked)
          issues.set(
            c(flag),
            flag === 'unordered'
              ? 'برای ثبت کالای بدون خط سفارش، ابتدا تأیید «کالای بدون خط سفارش بررسی و پذیرفته شد» را انتخاب کنید.'
              : `تأیید «${acknowledgement[flag][0]}» را انتخاب کنید.`,
          );
    }
    const general = units.length ? undefined : 'دست‌کم یک واحد فیزیکی اضافه کنید.';
    present(issues, general);
    if (focus) {
      const first = issues.keys().next().value;
      if (first) focusControl(first);
      else if (general) errors?.focus();
    }
    return !issues.size && !general;
  }
  function payload() {
    if (!deps.location || !units.length)
      throw new Error('حداقل یک واحد فیزیکی و محل دریافت پیکربندی‌شده لازم است.');
    const linked = new Map<string, Row>();
    const confirmations = requiredConfirmations();
    const values = units.map((unit, index) => {
      const value = (name: string) => unit.controls.get(name)!.value;
      const kind = value('kind'),
        association: Row = { kind };
      if (kind !== 'UNLINKED') association.orderId = value('orderId');
      if (kind === 'ORDER_LINE') {
        association.lineId = value('lineId');
        const p = progress.get(`${String(association.orderId)}/${String(association.lineId)}`);
        if (!p) throw new Error('اصل خط و پیشرفت آن را دوباره بازیابی کنید.');
        linked.set(`${p.orderId}/${p.lineId}`, {
          orderId: p.orderId,
          lineId: p.lineId,
          expectedAcceptedUnitCount: p.count,
        });
      }
      const actual: Row = {};
      for (const name of Object.keys(names)) {
        const state = unit.controls.get(`${name}State`)?.value;
        if (state === 'NOT_RECORDED') continue;
        actual[name] = state === 'ABSENT' ? null : value(name);
      }
      const acceptance: Row = {};
      for (const name of confirmations[index]!)
        if ((unit.controls.get(name) as HTMLInputElement).checked) acceptance[name] = true;
      return {
        receivedUnitId: unit.id,
        internalSystemCode: value('internalSystemCode'),
        productNumber: value('productNumber'),
        association,
        actual,
        acceptance,
        waybillId: value('waybillId'),
        receiptId: value('receiptId'),
        locationId: deps.location!.id,
        ...(value('weightEvidenceReference')
          ? { weightEvidenceReference: value('weightEvidenceReference') }
          : {}),
      };
    });
    return {
      payload: {
        ...Object.fromEntries(
          Object.entries(header)
            .filter(([, c]) => c.value !== '')
            .map(([key, c]) => [key, c.value]),
        ),
        weightSourceWaybillId: weightSource.value,
        waybills: waybills.map((d) => ({
          waybillId: d.id,
          reference: d.reference.value,
          ...(d.yellow.value ? { yellowCopyReference: d.yellow.value } : {}),
        })),
        warehouseReceipts: receipts.map((d) => ({ receiptId: d.id, reference: d.reference.value })),
        units: values,
      },
      preconditions: { lineProgress: [...linked.values()] },
    };
  }
  function clear() {
    generation++;
    reviewed = undefined;
    fields = undefined;
    review = undefined;
    confirm = undefined;
    reset = undefined;
    errors = undefined;
    pendingFocus = undefined;
    lookupReference = undefined;
    validating = false;
    presentation.clear();
    orders.clear();
    progress.clear();
    units.length = waybills.length = receipts.length = unitOrderSelects.length = 0;
    catalogueSelects.clear();
    docSelects.clear();
    header = {};
    deps.root.replaceChildren();
  }
  function setBlocked(value: boolean) {
    blocked = value;
    if (fields) fields.disabled = blocked || reviewed !== undefined;
    if (confirm) confirm.disabled = blocked;
    if (reset) reset.disabled = blocked;
    if (!blocked && pendingFocus) {
      focusControl(pendingFocus);
      pendingFocus = undefined;
    }
  }
  function show() {
    if (fields || deps.root.children.length) return;
    deps.root.className = 'receive-workspace';
    const heading = make('div');
    heading.className = 'receive-heading';
    heading.append(make('h2', 'ثبت دریافت انبار'));
    deps.root.append(heading);
    if (!deps.location) {
      deps.root.append(
        make(
          'p',
          'محل دریافت این ایستگاه پیکربندی نشده است. از مسئول نصب بخواهید نام و شناسهٔ محل واقعی را تنظیم کند؛ ثبت دریافت فعال نیست.',
        ),
      );
      return;
    }
    const context = part(
      deps.root,
      'محل دریافت و سفارش خرید',
      `محل همهٔ واحدها: ${deps.location.label}. اگر محل واقعی متفاوت است، دریافت را تأیید نکنید.`,
    );
    reset = button(heading, 'پاک کردن فرمِ ارسال‌نشده', () => {
      if (blocked) return;
      clear();
      show();
    });
    reset.className = 'secondary receive-reset';
    const lookup = make('form');
    lookup.method = 'post';
    lookup.noValidate = true;
    const lookupFields = make('fieldset');
    lookup.append(lookupFields);
    const lookupDetails = make('details');
    lookupDetails.append(make('summary', 'بازیابی اصل سفارش و پیشرفت قبلی'));
    lookupDetails.append(
      make(
        'p',
        'برای ثبت واحد مرتبط با سفارش، اصل سفارش را بازیابی کنید. ارتباط و خط سفارش را برای هر واحد جداگانه انتخاب کنید.',
      ),
    );
    const lookupGrid = grid(lookupFields);
    const lookupKind = select(lookupGrid, 'روش بازیابی', 'receive-lookup-kind');
    for (const [value, text] of [
      ['reference', 'شماره سفارش'],
      ['id', 'شناسهٔ سفارش'],
    ]) {
      const o = make('option', text);
      o.value = value!;
      lookupKind.append(o);
    }
    const reference = input(
      lookupGrid,
      'شماره یا شناسهٔ سفارش برای دریافت',
      'receive-lookup',
      true,
    );
    lookupReference = reference;
    reference.addEventListener('input', () => {
      const { error } = presentation.get(reference)!;
      if (!error.hidden) {
        present(new Map());
        updateValidation();
      }
    });
    const load = make('button', 'افزودن / تازه‌سازی اصل سفارش');
    load.type = 'submit';
    lookupFields.append(load);
    const loaded = make('div');
    lookupFields.append(loaded);
    lookupDetails.append(lookup);
    context.append(lookupDetails);
    lookup.addEventListener('submit', (event) => {
      event.preventDefault();
      if (blocked || reviewed) return;
      const turn = generation;
      const requested = reference.value;
      if (
        lookupKind.value === 'id' &&
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(requested)
      ) {
        present(new Map([[reference, 'شناسهٔ سفارش را با قالب کامل UUID وارد کنید.']]));
        focusControl(reference);
        return;
      }
      if (!validText(requested)) {
        present(new Map([[reference, 'شماره یا شناسهٔ معتبر سفارش را وارد کنید.']]));
        focusControl(reference);
        return;
      }
      load.disabled = true;
      void (async () => {
        const result = await deps.api<{ data: Order }>(
          lookupKind.value === 'id'
            ? '/purchasing/operational-orders/' + requested
            : '/purchasing/operational-orders/lookup',
          lookupKind.value === 'id' ? undefined : { orderReference: requested },
        );
        const lines: Row[] = [];
        let cursor: string | undefined;
        const pages: HTMLElement[] = [];
        do {
          const p = await deps.api<{ data: Page }>('/purchasing/receiving/orders/query', {
            orderId: result.data.orderId,
            view: 'LINES',
            limit: 20,
            ...(cursor ? { afterId: cursor } : {}),
          });
          if (turn !== generation) return;
          lines.push(...p.data.items.map((line) => ({ ...line, snapshotAt: p.data.snapshotAt })));
          pages.push(
            make(
              'p',
              `اصل ${result.data.orderReference} · زمان صفحه: ${p.data.snapshotAt ?? 'ارائه نشده است'}`,
            ),
          );
          cursor = p.data.nextAfterId;
        } while (cursor);
        if (turn !== generation) return;
        lines.sort((a, b) => (a.position as number) - (b.position as number));
        orders.set(result.data.orderId, { ...result.data, lines });
        for (const line of lines)
          progress.set(`${result.data.orderId}/${String(line.lineId)}`, {
            orderId: result.data.orderId,
            lineId: String(line.lineId),
            count: String(line.acceptedUnitCount),
          });
        loaded.replaceChildren(
          ...pages,
          make(
            'p',
            `سفارش‌های آماده: ${[...orders.values()].map((o) => o.orderReference).join('، ')}`,
          ),
        );
        const canonical = make('details');
        canonical.append(
          make('summary', 'اصل سفارش و خطوط دریافت‌شده از سرور'),
          deps.render({ orderId: result.data.orderId, orderReference: result.data.orderReference }),
          ...lines.map((line) => deps.render(line)),
        );
        loaded.append(canonical);
        refreshOrders();
        updateValidation();
        deps.message('اصل سفارش و تمام صفحات پیشرفت دریافت شد؛ خط هر واحد را انتخاب کنید.');
      })()
        .catch((error: unknown) => {
          if (turn === generation) deps.failure(error);
        })
        .finally(() => {
          if (turn === generation) load.disabled = false;
        });
    });
    const form = make('form');
    form.method = 'post';
    form.noValidate = true;
    errors = make('div');
    errors.id = 'receive-errors';
    errors.className = 'receive-errors';
    errors.tabIndex = -1;
    errors.hidden = true;
    errors.setAttribute('role', 'alert');
    form.append(errors);
    fields = make('fieldset');
    fields.className = 'receive-fields';
    const shipment = part(
      fields,
      'اطلاعات محموله',
      'وزن‌های W2 و W3 برای کل محموله هستند. موجودی با وزن W1 هر واحد فیزیکی ثبت می‌شود.',
    );
    const shipmentGrid = grid(shipment);
    for (const [name, text, required, pattern] of [
      ['arrivalDateJalali', 'تاریخ ورود جلالی (الزامی)', true, '[0-9]{4}-[0-9]{2}-[0-9]{2}'],
      ['originNetKg', 'وزن خالص مبدأ W2 (کیلوگرم، الزامی)', true, '[0-9]+(\\.[0-9]+)?'],
      ['destinationNetKg', 'وزن خالص مقصد W3 (کیلوگرم، اختیاری)', false, '[0-9]+(\\.[0-9]+)?'],
      ['truckNumber', 'شماره کامیون (اختیاری)', false, undefined],
      ['originatingCompany', 'شرکت ارسال کننده (مبدا، اختیاری)', false, undefined],
      ['driverName', 'نام راننده (اختیاری)', false, undefined],
    ] as const)
      header[name] = input(shipmentGrid, text, `receive-${name}`, required, pattern);
    const date = header.arrivalDateJalali!;
    date.inputMode = 'text';
    date.placeholder = 'YYYY-MM-DD';
    attachJalaliPicker(date, presentation.get(date)!.wrapper);
    const docs = part(
      fields,
      'بارنامه‌ها و رسیدهای انبار',
      'برای هر سند شمارهٔ مستقل وارد کنید. سپس سندهای مربوط به هر واحد را در همان واحد انتخاب کنید.',
    );
    const docGrid = grid(docs);
    docGrid.className += ' receive-documents';
    const ways = make('div'),
      warehouse = make('div');
    docGrid.append(ways, warehouse);
    waybillList = make('div');
    receiptList = make('div');
    ways.append(waybillList);
    button(ways, 'افزودن بارنامه به همین ورود', addWaybill).id = 'receive-add-waybill';
    warehouse.append(receiptList);
    button(warehouse, 'افزودن رسید انبار به همین ورود', addReceipt).id = 'receive-add-receipt';
    weightSource = select(docs, 'بارنامهٔ مرجع وزن کل محموله (الزامی)', 'receive-weight-source');
    weightSource.required = true;
    docSelects.set(weightSource, 'waybill');
    unitList = make('div');
    const physical = part(
      fields,
      'واحدهای فیزیکی',
      'برای هر واحد شماره سیستم یکتا، مشخصات واقعی و تأییدهای لازم را وارد کنید.',
    );
    physical.append(unitList);
    button(physical, 'افزودن واحد فیزیکی', addUnit).id = 'receive-add-unit';
    const actions = part(
      fields,
      'بازبینی و ثبت',
      'در مرحلهٔ بعد بارنامه‌ها، وزن‌ها و واحدها را بررسی می‌کنید.',
    );
    const reviewButton = make('button', 'بازبینی دریافت پیش از تأیید');
    reviewButton.id = 'receive-review';
    reviewButton.type = 'submit';
    actions.append(reviewButton);
    form.append(fields);
    deps.root.append(form);
    review = make('div');
    review.className = 'receive-review';
    review.hidden = true;
    deps.root.append(review);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (blocked || reviewed) return;
      const valid = updateValidation(true);
      validating = true;
      if (!valid) return;
      try {
        const intent = payload(),
          command = JSON.parse(
            commandBody('ConfirmPurchaseReceiving', 'inbound-arrival', intent.payload),
          ) as Row;
        command.preconditions = intent.preconditions;
        const body = JSON.stringify(command);
        if (new TextEncoder().encode(body).length > 256 * 1024)
          throw new Error('اندازهٔ اطلاعات از سقف درخواست بیشتر است؛ پیش از ارسال بررسی کنید.');
        reviewed = body;
        fields!.disabled = true;
        review!.replaceChildren(
          make('h3', 'بازبینی نهایی — این تأیید اثر موجودی دارد'),
          make(
            'p',
            `محل: ${deps.location!.label} · ${units.length} واحد فیزیکی مستقل. اصل سفارش تغییر نمی‌کند. برای اصلاح، پیش از تأیید به فرم برگردید.`,
          ),
        );
        const {
          units: enteredUnits,
          waybills: enteredWaybills,
          warehouseReceipts: enteredReceipts,
          ...arrivalHeader
        } = intent.payload;
        review!.append(
          deps.render(arrivalHeader),
          make('h4', 'بارنامه‌های همین ورود'),
          ...enteredWaybills.map((doc) => deps.render(doc)),
          make('h4', 'رسیدهای انبار همین ورود'),
          ...enteredReceipts.map((doc) => deps.render(doc)),
        );
        const compare = make('div');
        for (const unit of units) {
          const pair = make('section');
          const entered = enteredUnits.find((u) => u.receivedUnitId === unit.id)!;
          const originalOrder =
            typeof entered.association.orderId === 'string'
              ? orders.get(entered.association.orderId)
              : undefined;
          const original =
            entered.association.kind === 'ORDER_LINE'
              ? originalOrder?.lines.find((line) => line.lineId === entered.association.lineId)
              : undefined;
          // Omission is not evidence of absence. Show each optional state in review
          // while keeping the frozen command's omitted/null/value payload unchanged.
          const actualPreview: Row = Object.fromEntries(optional.map((name) => [name, undefined]));
          Object.assign(actualPreview, entered.actual);
          for (const name of Object.keys(kinds)) {
            const option = deps.catalogues().find((o) => o.optionId === actualPreview[name]);
            if (option) actualPreview[name] = { optionId: option.optionId, label: option.label };
          }
          pair.append(
            make('h4', `شماره سیستم: ${unit.controls.get('internalSystemCode')!.value}`),
            deps.render({
              internalSystemCode: entered.internalSystemCode,
              productNumber: entered.productNumber,
              acceptance: entered.acceptance,
              weightEvidenceReference: entered.weightEvidenceReference,
              waybill: enteredWaybills.find((doc) => doc.waybillId === entered.waybillId),
              warehouseReceipt: enteredReceipts.find((doc) => doc.receiptId === entered.receiptId),
            }),
          );
          const specifications = make('div');
          specifications.className = 'grid';
          const ordered = make('div'),
            actual = make('div');
          ordered.append(
            make('h4', `اصل سفارش: ${originalOrder?.orderReference ?? 'بدون ارتباط'}`),
            original ? deps.render(original) : make('p', 'ارتباط بدون خط سفارش'),
          );
          actual.append(
            make('h4', 'مقادیر واقعی پیشنهادی'),
            deps.render({ actual: actualPreview }),
          );
          specifications.append(ordered, actual);
          pair.append(specifications);
          compare.append(pair);
        }
        review!.append(compare);
        confirm = button(
          review!,
          'تأیید نهایی دریافت و ثبت موجودی',
          handle(async () => {
            if (blocked || !reviewed) return;
            const frozen = reviewed;
            await deps.submit(frozen);
          }),
        );
        confirm.id = 'confirm-receiving';
        button(review!, 'بازگشت به فرم دریافت', () => {
          if (blocked) return;
          reviewed = undefined;
          review!.hidden = true;
          fields!.disabled = false;
          reviewButton.focus();
        });
        review!.hidden = false;
        confirm.focus();
      } catch (error) {
        present(new Map(), error instanceof Error ? error.message : 'اطلاعات دریافت معتبر نیست.');
        errors?.focus();
      }
    });
    for (const event of ['input', 'change'])
      form.addEventListener(event, () => {
        if (!blocked && !reviewed) updateValidation();
      });
    addWaybill();
    addReceipt();
    addUnit();
    setBlocked(blocked);
  }
  function reject(reason?: string) {
    reviewed = undefined;
    if (review) review.hidden = true;
    const issues = new Map<Control, string>();
    const add = (control: Control | undefined, message: string) => {
      if (control) issues.set(control, message);
    };
    let general: string | undefined;
    switch (reason) {
      case 'I2_DATE_OUTSIDE_PROFILE':
        add(header.arrivalDateJalali, 'تاریخ ورود را در بازهٔ جلالی ۱۲۰۶ تا ۱۴۹۸ انتخاب کنید.');
        break;
      case 'Whole-consignment weight source required':
        add(weightSource, 'بارنامهٔ مرجع وزن کل محموله را دوباره انتخاب کنید.');
        break;
      case 'Receiving progress changed; review current counts':
      case 'Scoped original order required':
      case 'Scoped original line required':
        add(
          lookupReference,
          'اصل سفارش و پیشرفت خط را دوباره بازیابی کنید و مقادیر این دریافت را بازبینی کنید.',
        );
        break;
      case 'Receiving unit code or document already recorded':
        general =
          'یکی از شماره‌های سیستم واحد، بارنامه یا رسید انبار قبلاً ثبت شده است. شماره‌ها را با دریافت ثبت‌شده تطبیق دهید.';
        break;
      case 'Scoped catalogue selection required':
        general =
          'یکی از انتخاب‌های کاتالوگ دیگر معتبر نیست. نوع کالا، رنگ و کیفیت انتخاب‌شده را با کاتالوگ تطبیق دهید.';
        break;
      case 'I2_PROJECTION_LIMIT':
        general =
          'اندازهٔ اطلاعات این دریافت از حد قابل ثبت بیشتر است. تعداد واحدها یا جزئیات همین ورود را بررسی کنید.';
        break;
      default: {
        const unsupported =
          /^Unsupported Material Type option [0-9a-f-]{36} at unit ([1-9][0-9]{0,5})$/u.exec(
            reason ?? '',
          );
        if (unsupported)
          add(
            units[Number(unsupported[1]) - 1]?.controls.get('materialTypeOptionId'),
            'نوع کالای این واحد برای ثبت موجودی قابل استفاده نیست. نوع واقعی را دوباره انتخاب کنید.',
          );
      }
    }
    if (issues.size || general) {
      present(issues, general);
      pendingFocus = issues.keys().next().value;
      if (!pendingFocus) errors?.focus();
    }
    setBlocked(blocked);
    return issues.size > 0 || !!general;
  }
  return { clear, setBlocked, refreshCatalogues, show, reject };
}
