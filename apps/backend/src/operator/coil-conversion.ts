interface Sheet {
  kg: string;
  dimensionsMm: { length: string; width: string; thickness: string };
  cuttingDate: string;
}
interface Instruction {
  id: string;
  coilId: string;
  stationId: string;
  inputKg: string;
  state: 'ISSUED' | 'REPORTED' | 'COMPLETED';
  revision: number;
  report?: { sheets: Sheet[]; remainderKg: string };
}
interface Snapshot {
  coils: { coilId: string; remainingKg: string }[];
  instructions: Instruction[];
  stations: { id: string; label: string }[];
}
interface Outcome {
  status: string;
  result?: { outcome: string; family?: string };
}
interface Pending {
  body: string;
  customerId?: string;
}
interface Dependencies {
  root: HTMLElement;
  role(): 'ACT-PLAN' | 'ACT-OP';
  canUse(): boolean;
  writeBlocked(): boolean;
  recoveryKey(): string;
  recoverySecret(): string | undefined;
  api<T>(path: string, body?: string | object, customerId?: string): Promise<T>;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const whole = /^(0|[1-9][0-9]{0,18})$/u;
const positive = /^[1-9][0-9]{0,18}$/u;
const dimension = /^(?:[1-9][0-9]{0,8}(?:\.[0-9]{1,6})?|0\.[0-9]{0,5}[1-9][0-9]*)$/u;
/** An independent inventory conversion is intentionally outside customer-order selection. */
export function createCoilConversion(deps: Dependencies) {
  const root = deps.root;
  let active = false,
    sending = false,
    generation = 0,
    dirty = false;
  let pending: Pending | undefined;
  let recoveryBlocked = false;
  let snapshot: Snapshot = { coils: [], instructions: [], stations: [] };
  let status: HTMLElement, body: HTMLElement;
  const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const permitted = () => active && deps.canUse();
  function exact(value: string) {
    const isolated = node('bdi', value);
    isolated.dir = 'ltr';
    return isolated;
  }
  function note(text: string, error = false) {
    status.textContent = text;
    status.dataset.kind = error ? 'error' : 'success';
    if (error) status.focus();
  }
  function field(parent: HTMLElement, id: string, label: string, pattern?: RegExp) {
    const wrapper = node('label', label),
      input = node('input');
    input.id = id;
    input.required = true;
    input.dir = 'ltr';
    input.autocomplete = 'off';
    if (pattern) input.pattern = pattern.source.replace(/^\^|\$$/gu, '');
    if (pattern === whole || pattern === positive) input.inputMode = 'numeric';
    wrapper.htmlFor = id;
    wrapper.append(input);
    parent.append(wrapper);
    return input;
  }
  function select(
    parent: HTMLElement,
    id: string,
    label: string,
    values: { id: string; label: string }[],
  ) {
    const wrapper = node('label', label),
      input = node('select');
    wrapper.htmlFor = id;
    input.id = id;
    input.required = true;
    for (const value of [{ id: '', label: 'انتخاب کنید' }, ...values]) {
      const option = node('option', value.label);
      option.value = value.id;
      input.append(option);
    }
    wrapper.append(input);
    parent.append(wrapper);
    return input;
  }
  function form(title: string, id: string) {
    const form = node('form'),
      fields = node('fieldset');
    form.id = id;
    fields.append(node('legend', title));
    fields.disabled = sending || !!pending || recoveryBlocked || deps.writeBlocked();
    form.append(fields);
    form.addEventListener('input', () => {
      dirty = true;
    });
    body.append(form);
    return { form, fields };
  }
  function submit(
    form: HTMLFormElement,
    fields: HTMLFieldSetElement,
    label: string,
    action: () => void,
  ) {
    const button = node('button', label);
    button.type = 'submit';
    fields.append(button);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (
        form.reportValidity() &&
        permitted() &&
        !deps.writeBlocked() &&
        !pending &&
        !sending &&
        !recoveryBlocked
      )
        action();
    });
  }
  async function recoveryCipher() {
    const secret = deps.recoverySecret();
    if (!secret) throw new Error('Recovery unavailable');
    const bytes = Uint8Array.from(atob(secret.replace(/-/gu, '+').replace(/_/gu, '/')), (c) =>
      c.charCodeAt(0),
    );
    return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  const encode = (bytes: Uint8Array) =>
    btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
  const decode = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  async function persist(value: Pending | undefined) {
    const slot = deps.recoveryKey();
    if (value) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(slot) },
        await recoveryCipher(),
        new TextEncoder().encode(JSON.stringify(value)),
      );
      sessionStorage.setItem(
        slot,
        JSON.stringify({ version: 1, iv: encode(iv), ciphertext: encode(new Uint8Array(cipher)) }),
      );
    } else sessionStorage.removeItem(slot);
    pending = value;
  }
  async function send(command: string, id: string, payload: object, customerId?: string) {
    if (sending || pending || recoveryBlocked || !permitted() || deps.writeBlocked()) return;
    const at = generation;
    sending = true;
    try {
      await persist({
        body: JSON.stringify({
          command,
          contract_version: 1,
          idempotency_key: crypto.randomUUID(),
          target: { kind: 'inventory-conversion', id },
          payload,
          preconditions: {},
        }),
        ...(customerId ? { customerId } : {}),
      });
    } catch {
      sending = false;
      note('ثبت امن درخواست ممکن نیست؛ دسترسی ذخیره‌سازی مرورگر را بررسی کنید.', true);
      return;
    }
    sending = false;
    if (!permitted() || generation !== at) return;
    await replay();
  }
  async function replay() {
    if (!pending || sending || !permitted() || deps.writeBlocked()) return;
    const at = generation,
      request = pending;
    sending = true;
    render();
    note('در حال ثبت و بررسی نتیجه…');
    try {
      const result = await deps.api<Outcome>(
        '/production/conversions/commands',
        request.body,
        request.customerId,
      );
      if (!permitted() || at !== generation) return;
      if (
        result.status === 'completed' ||
        result.status === 'admission-denied' ||
        result.status === 'conflict'
      ) {
        await persist(undefined);
        dirty = false;
        if (result.status === 'completed' && result.result?.outcome === 'accepted') {
          const refreshed = await refresh();
          note(
            refreshed
              ? 'درخواست ثبت شد. وضعیت و موجودی بازخوانی شد.'
              : 'درخواست ثبت شد؛ بازخوانی وضعیت انجام نشد. دوباره بازخوانی کنید.',
            !refreshed,
          );
        } else {
          render();
          note('درخواست پذیرفته نشد؛ وضعیت، اختیار و مقادیر را بازخوانی و اصلاح کنید.', true);
        }
      } else {
        render();
        note(
          'نتیجه درخواست هنوز مشخص نیست؛ برای بررسی همان درخواست «بررسی دوباره» را بزنید.',
          true,
        );
      }
    } catch {
      if (permitted() && at === generation) {
        render();
        note(
          'نتیجه ثبت مشخص نیست؛ «بررسی دوباره» همان درخواست را بدون ثبت تکراری پیگیری می‌کند.',
          true,
        );
      }
    } finally {
      sending = false;
      if (permitted() && at === generation) render();
    }
  }
  async function refresh() {
    const at = generation;
    root.setAttribute('aria-busy', 'true');
    try {
      const response = await deps.api<{ data: Snapshot }>('/production/conversions');
      if (!permitted() || generation !== at) return;
      snapshot = response.data;
      dirty = false;
      render();
      return true;
    } catch {
      if (permitted() && generation === at)
        note('اطلاعات تبدیل دریافت نشد؛ دوباره بازخوانی کنید.', true);
      return false;
    } finally {
      if (generation === at) root.setAttribute('aria-busy', 'false');
    }
  }
  function manager() {
    const opening = form('تأیید بازشدن کویل برای سفارش مشتری', 'conversion-opening');
    const grid = node('div');
    grid.className = 'grid';
    opening.fields.append(grid);
    const customer = field(grid, 'conversion-opening-customer', 'شناسه مشتری سفارش', uuid);
    const order = field(grid, 'conversion-opening-order', 'شناسه دستور تولید مشتری', uuid);
    const coil = field(grid, 'conversion-opening-coil', 'شناسه کویل تحویل‌شده به تولید', uuid);
    opening.fields.append(
      node('p', 'فقط بازشدن واقعی را تأیید کنید. مصرف بخشی از وزن به‌تنهایی تأیید بازشدن نیست.'),
    );
    submit(
      opening.form,
      opening.fields,
      'تأیید بازشدن واقعی کویل',
      () =>
        void send(
          'ConfirmCoilOpening',
          coil.value,
          { productionOrderId: order.value },
          customer.value,
        ),
    );
    const issue = form('تبدیل باقیمانده بازشده به موجودی ورق', 'conversion-issue');
    issue.fields.append(node('p', 'این تبدیل به سفارش مشتری یا دستور تولید جدید نیاز ندارد.'));
    const issueGrid = node('div');
    issueGrid.className = 'grid';
    issue.fields.append(issueGrid);
    const source = select(
      issueGrid,
      'conversion-coil',
      'کویل بازشده',
      snapshot.coils.map((item) => ({
        id: item.coilId,
        label: `${item.coilId} — ${item.remainingKg} کیلوگرم`,
      })),
    );
    const station = select(issueGrid, 'conversion-station', 'ایستگاه مسئول', snapshot.stations);
    const kg = field(issueGrid, 'conversion-input-kg', 'وزن مورد تبدیل (کیلوگرم کامل)', positive);
    source.addEventListener('change', () => {
      kg.value = snapshot.coils.find((item) => item.coilId === source.value)?.remainingKg ?? '';
    });
    const location = field(issueGrid, 'conversion-location', 'شناسه محل تحویل ورق', uuid);
    submit(
      issue.form,
      issue.fields,
      'صدور دستور تبدیل',
      () =>
        void send('IssueCoilConversion', crypto.randomUUID(), {
          coilId: source.value,
          stationId: station.value,
          inputKg: kg.value,
          locationId: location.value,
        }),
    );
  }
  function report(instruction: Instruction) {
    const prefix = `conversion-${instruction.id}`;
    const editor = form('اندازه‌گیری هر ورق تولیدشده', `${prefix}-report`);
    editor.fields.append(
      node(
        'p',
        'وزن هر ورق را جداگانه اندازه بگیرید؛ وزن کل بین ورق‌ها تقسیم نمی‌شود. ابعاد بر حسب میلی‌متر است.',
      ),
    );
    const rows = node('div');
    rows.id = `${prefix}-sheet-rows`;
    editor.fields.append(rows);
    let sequence = 0;
    const sheetRows: {
      element: HTMLFieldSetElement;
      kg: HTMLInputElement;
      length: HTMLInputElement;
      width: HTMLInputElement;
      thickness: HTMLInputElement;
      date: HTMLInputElement;
    }[] = [];
    function add() {
      const index = ++sequence,
        row = node('fieldset');
      row.append(node('legend', `اندازه‌گیری ورق ${index}`));
      const grid = node('div');
      grid.className = 'grid';
      row.append(grid);
      const kg = field(grid, `${prefix}-sheet-${index}-kg`, 'وزن واقعی (کیلوگرم کامل)', positive);
      const length = field(grid, `${prefix}-sheet-${index}-length`, 'طول (میلی‌متر)', dimension);
      const width = field(grid, `${prefix}-sheet-${index}-width`, 'عرض (میلی‌متر)', dimension);
      const thickness = field(
        grid,
        `${prefix}-sheet-${index}-thickness`,
        'ضخامت (میلی‌متر)',
        dimension,
      );
      const date = field(grid, `${prefix}-sheet-${index}-date`, 'تاریخ برش (میلادی)');
      date.type = 'date';
      const remove = node('button', 'حذف این اندازه‌گیری');
      remove.type = 'button';
      remove.className = 'secondary';
      const entry = { element: row, kg, length, width, thickness, date };
      remove.addEventListener('click', () => {
        sheetRows.splice(sheetRows.indexOf(entry), 1);
        row.remove();
        dirty = true;
      });
      row.append(remove);
      rows.append(row);
      sheetRows.push(entry);
    }
    add();
    const more = node('button', 'افزودن اندازه‌گیری ورق');
    more.id = `${prefix}-add-sheet`;
    more.type = 'button';
    more.className = 'secondary';
    more.addEventListener('click', () => {
      if (sheetRows.length < 30) {
        add();
        dirty = true;
      }
    });
    editor.fields.append(more);
    const remainder = field(
      editor.fields,
      `${prefix}-remainder`,
      'باقیمانده برای تصمیم مدیر (کیلوگرم کامل)',
      whole,
    );
    submit(editor.form, editor.fields, 'ارسال اندازه‌گیری برای تأیید مدیر', () => {
      if (!sheetRows.length) {
        note('حداقل یک اندازه‌گیری ورق لازم است.', true);
        return;
      }
      const sheets: Sheet[] = sheetRows.map((row) => ({
        kg: row.kg.value,
        dimensionsMm: {
          length: row.length.value,
          width: row.width.value,
          thickness: row.thickness.value,
        },
        cuttingDate: row.date.value,
      }));
      const measured =
        sheets.reduce((sum, sheet) => sum + BigInt(sheet.kg), 0n) + BigInt(remainder.value);
      if (measured !== BigInt(instruction.inputKg)) {
        note('مجموع وزن ورق‌ها و باقیمانده باید دقیقاً با وزن مورد تبدیل برابر باشد.', true);
        return;
      }
      void send('ReportCoilConversion', instruction.id, {
        revision: instruction.revision,
        sheets,
        remainderKg: remainder.value,
      });
    });
  }
  function classify(instruction: Instruction) {
    const prefix = `conversion-${instruction.id}`;
    const editor = form('تصمیم درباره باقیمانده اندازه‌گیری‌شده', `${prefix}-classify`);
    const remainder = instruction.report?.remainderKg ?? '';
    editor.fields.append(
      node(
        'p',
        `باقیمانده گزارش‌شده: ${remainder} کیلوگرم. ثبت موجودی پس از تأیید این تصمیم انجام می‌شود.`,
      ),
    );
    const residual = field(
      editor.fields,
      `${prefix}-residual`,
      'قابل استفاده مجدد (کیلوگرم کامل)',
      whole,
    );
    const scrap = field(editor.fields, `${prefix}-scrap`, 'ضایعات (کیلوگرم کامل)', whole);
    submit(editor.form, editor.fields, 'تأیید دسته‌بندی و ثبت موجودی', () => {
      if (
        !whole.test(remainder) ||
        BigInt(residual.value) + BigInt(scrap.value) !== BigInt(remainder)
      ) {
        note('مجموع قابل استفاده مجدد و ضایعات باید با باقیمانده گزارش‌شده برابر باشد.', true);
        return;
      }
      void send('ClassifyCoilConversion', instruction.id, {
        revision: instruction.revision,
        residualKg: residual.value,
        scrapKg: scrap.value,
      });
    });
  }
  function render() {
    body.replaceChildren();
    if (recoveryBlocked)
      body.append(
        node(
          'p',
          'پیگیری ذخیره‌شده باز نمی‌شود؛ با همان حساب و نقش وارد شوید و پیش از درخواست جدید، نتیجه را بررسی کنید.',
        ),
      );
    if (pending) {
      body.append(
        node(
          'p',
          'یک درخواست در انتظار تعیین نتیجه است. پیش از درخواست جدید، نتیجه آن را بررسی کنید.',
        ),
      );
      const retry = node('button', 'بررسی دوباره');
      retry.id = 'conversion-retry';
      retry.disabled = sending || deps.writeBlocked();
      retry.addEventListener('click', () => void replay());
      body.append(retry);
    }
    if (deps.role() === 'ACT-PLAN') manager();
    const list = node('div');
    body.append(list);
    const states = {
      ISSUED: 'آماده اندازه‌گیری',
      REPORTED: 'در انتظار دسته‌بندی مدیر',
      COMPLETED: 'موجودی ثبت شد',
    };
    if (!snapshot.instructions.length)
      list.append(node('p', 'دستور تبدیلی برای این مسئولیت موجود نیست.'));
    for (const instruction of snapshot.instructions) {
      const section = node('section');
      section.className = 'conversion-instruction';
      section.append(node('h3', states[instruction.state]));
      const facts = node('p');
      facts.append(
        'کویل: ',
        exact(instruction.coilId),
        '؛ وزن: ',
        exact(instruction.inputKg),
        ' کیلوگرم',
      );
      section.append(facts);
      const station = snapshot.stations.find((item) => item.id === instruction.stationId);
      section.append(node('p', `ایستگاه: ${station?.label ?? instruction.stationId}`));
      if (instruction.report)
        for (const [index, sheet] of instruction.report.sheets.entries()) {
          const row = node('p', `ورق ${index + 1}: `);
          row.append(
            exact(sheet.kg),
            ' کیلوگرم؛ ',
            exact(
              `${sheet.dimensionsMm.length} × ${sheet.dimensionsMm.width} × ${sheet.dimensionsMm.thickness}`,
            ),
            ' میلی‌متر؛ تاریخ برش: ',
            exact(sheet.cuttingDate),
          );
          section.append(row);
        }
      list.append(section);
      const oldBody = body;
      body = section;
      if (deps.role() === 'ACT-OP' && instruction.state === 'ISSUED') report(instruction);
      if (deps.role() === 'ACT-PLAN' && instruction.state === 'REPORTED') classify(instruction);
      body = oldBody;
    }
  }
  return {
    async show() {
      active = true;
      generation++;
      root.hidden = false;
      root.replaceChildren(node('h2', 'تبدیل باقیمانده کویل بازشده'));
      const refreshButton = node('button', 'بازخوانی تبدیل‌ها');
      refreshButton.className = 'secondary';
      refreshButton.addEventListener('click', () => {
        if (!dirty && !sending) void refresh();
        else note('پیش از بازخوانی، اندازه‌گیری‌های واردشده را ثبت کنید.', true);
      });
      status = node('p');
      status.id = 'conversion-status';
      status.tabIndex = -1;
      status.setAttribute('role', 'status');
      body = node('div');
      root.append(refreshButton, status, body);
      const at = generation;
      try {
        const saved = sessionStorage.getItem(deps.recoveryKey());
        if (saved) {
          if (saved.length > 50000) throw new Error('Invalid recovery');
          const envelope = JSON.parse(saved) as { version: number; iv: string; ciphertext: string };
          if (
            envelope.version !== 1 ||
            typeof envelope.iv !== 'string' ||
            typeof envelope.ciphertext !== 'string' ||
            decode(envelope.iv).length !== 12
          )
            throw new Error('Invalid recovery');
          const plain = await crypto.subtle.decrypt(
            {
              name: 'AES-GCM',
              iv: decode(envelope.iv),
              additionalData: new TextEncoder().encode(deps.recoveryKey()),
            },
            await recoveryCipher(),
            decode(envelope.ciphertext),
          );
          const value = JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(plain),
          ) as Pending;
          if (
            typeof value.body !== 'string' ||
            (value.customerId !== undefined && !uuid.test(value.customerId))
          )
            throw new Error('Invalid recovery');
          if (!permitted() || generation !== at) return;
          pending = value;
        }
      } catch {
        recoveryBlocked = true;
      }
      if (!permitted() || generation !== at) return;
      render();
      void refresh();
    },
    hide() {
      active = false;
      generation++;
      root.hidden = true;
    },
    clear() {
      active = false;
      generation++;
      root.hidden = true;
      root.replaceChildren();
      snapshot = { coils: [], instructions: [], stations: [] };
      pending = undefined;
      recoveryBlocked = false;
      dirty = false;
    },
    canLeave() {
      if (dirty || sending || pending || recoveryBlocked) {
        note('پیش از خروج، نتیجه درخواست یا اندازه‌گیری واردشده را تعیین کنید.', true);
        return false;
      }
      return true;
    },
  };
}
