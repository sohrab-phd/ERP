interface Grant {
  actorRole: string;
  customerScope: string;
  productionDisposition?: boolean;
}
interface Account {
  accountId: string;
  personId: string;
  username: string;
  enabled: boolean;
  grants: Grant[];
  operatorStations: string[];
}
interface Dependencies {
  root: HTMLElement;
  canUse(): boolean;
  api<T>(path: string, body: object, signal: AbortSignal): Promise<T>;
  changed(): Promise<void>;
}
const roles: Record<string, string> = {
  'ACT-SEC': 'مدیریت دسترسی',
  'ACT-PROC': 'خرید',
  'ACT-WH': 'انبار',
  'ACT-SALES': 'فروش',
  'ACT-PLAN': 'برنامه‌ریزی تولید',
  'ACT-OP': 'اجرای تولید',
  'ACT-SHIP': 'ارسال',
  'ACT-FIN': 'مالی',
  'ACT-CUST': 'مشتری',
};
const stations: Record<string, string> = {
  HEAVY_ROLL_OPENER: 'رول‌بازکن سنگین',
  LIGHT_ROLL_HOT: 'رول‌بازکن سبک گرم',
  LIGHT_ROLL_COLD_GALVANIZED: 'رول‌بازکن سبک سرد و گالوانیزه',
  GUILLOTINE_6M: 'گیوتین ۶ متر',
  GUILLOTINE_3M: 'گیوتین ۳ متر',
  GUILLOTINE_2M: 'گیوتین ۲ متر',
  GUILLOTINE_1M: 'گیوتین ۱ متر',
  ANGLE_SHEAR: 'نبشی‌بر',
  PUNCH: 'پانچ',
  PLASMA: 'پلاسما',
};
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const element = document.createElement(tag);
  // Keep opaque identifiers/usernames isolated inside Persian sentences.
  for (const part of text.split(/([A-Za-z0-9][A-Za-z0-9._@-]*)/u)) {
    if (/^[A-Za-z0-9]/u.test(part)) {
      const identifier = document.createElement('bdi');
      identifier.dir = 'ltr';
      identifier.textContent = part;
      element.append(identifier);
    } else element.append(document.createTextNode(part));
  }
  return element;
}
function errorStatus(error: unknown): number | undefined {
  return error !== null &&
    typeof error === 'object' &&
    'status' in error &&
    typeof error.status === 'number'
    ? error.status
    : undefined;
}
const uuidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
function validPassword(input: HTMLInputElement): boolean {
  input.setCustomValidity(
    [...input.value].length < 15 || new TextEncoder().encode(input.value).length > 128
      ? 'رمز باید حداقل ۱۵ نویسه و حداکثر ۱۲۸ بایت باشد.'
      : '',
  );
  input.addEventListener('input', () => input.setCustomValidity(''), { once: true });
  return input.reportValidity();
}
export function createPasswordChange(d: {
  root: HTMLDialogElement;
  canUse(): boolean;
  api(path: string, body: object, signal: AbortSignal): Promise<unknown>;
  finished(message: string): void;
}) {
  let busy = false;
  let controller = new AbortController();
  let generation = 0;
  function clear() {
    generation++;
    controller.abort();
    controller = new AbortController();
    busy = false;
    d.root.close();
    d.root.replaceChildren();
  }
  d.root.addEventListener('cancel', (event) => {
    if (busy) event.preventDefault();
    else clear();
  });
  return {
    clear,
    open() {
      if (busy || !d.canUse()) return;
      clear();
      const form = node('form'),
        fields = node('fieldset');
      const current = node('input'),
        next = node('input');
      for (const [input, id, label, autocomplete] of [
        [current, 'password-current', 'رمز فعلی', 'current-password'],
        [next, 'password-new', 'رمز جدید؛ حداقل ۱۵ نویسه', 'new-password'],
      ] as const) {
        input.type = 'password';
        input.id = id;
        input.required = true;
        input.autocomplete = autocomplete;
        input.dir = 'ltr';
        input.maxLength = 128;
        const title = node('label');
        title.append(node('span', label), input);
        fields.append(title);
      }
      const submit = node('button', 'تغییر رمز و خروج از همهٔ نشست‌ها');
      submit.id = 'password-save';
      const cancel = node('button', 'انصراف');
      cancel.type = 'button';
      cancel.addEventListener('click', clear);
      fields.append(submit, cancel);
      form.append(fields);
      const status = node('p');
      status.setAttribute('role', 'status');
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (busy || !d.canUse()) return;
        if (!validPassword(next)) return;
        busy = true;
        fields.disabled = true;
        status.textContent = 'در حال تغییر رمز…';
        const body = { currentPassword: current.value, newPassword: next.value };
        current.value = '';
        next.value = '';
        const attempt = generation;
        void d.api('/identity/password', body, controller.signal).then(
          () => {
            if (attempt !== generation) return;
            clear();
            d.finished('رمز تغییر کرد. با رمز جدید دوباره وارد شوید.');
          },
          (error: unknown) => {
            if (attempt !== generation) return;
            if (errorStatus(error) === 400) {
              busy = false;
              fields.disabled = false;
              status.textContent =
                'رمز پذیرفته نشد. محدودیت‌های رمز را بررسی و هر دو رمز را دوباره وارد کنید.';
              current.focus();
              return;
            }
            clear();
            d.finished(
              'نتیجهٔ تغییر رمز قطعی نیست یا درخواست رد شده است. ابتدا با رمز جدید و در صورت رد شدن با رمز قبلی وارد شوید. درخواست خودکار تکرار نمی‌شود.',
            );
          },
        );
      });
      const title = node('h2', 'تغییر رمز شخصی');
      title.id = 'password-title';
      d.root.replaceChildren(
        title,
        node('p', 'تغییر موفق رمز، همهٔ نشست‌های شما را لغو می‌کند.'),
        form,
        status,
      );
      d.root.showModal();
      current.focus();
    },
  };
}
export function createAdministration(d: Dependencies) {
  let generation = 0,
    busy = false,
    account: Account | undefined;
  let controller = new AbortController();
  let confirmation: HTMLElement | undefined;
  const status = node('p');
  status.id = 'admin-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.tabIndex = -1;
  const result = node('div');
  result.id = 'admin-account';
  const controls = node('fieldset');
  function field(parent: HTMLElement, id: string, title: string, type = 'text', required = true) {
    const label = node('label'),
      input = node('input');
    input.id = id;
    input.type = type;
    input.required = required;
    input.maxLength = type === 'password' ? 128 : 100;
    input.autocomplete = type === 'password' ? 'new-password' : 'off';
    input.dir = 'ltr';
    label.append(node('span', title), input);
    parent.append(label);
    return input;
  }
  function button(parent: HTMLElement, id: string, title: string, action: () => void) {
    const b = node('button', title);
    b.id = id;
    b.type = 'button';
    b.addEventListener('click', action);
    parent.append(b);
    return b;
  }
  function select(parent: HTMLElement, id: string, title: string, options: Record<string, string>) {
    const label = node('label'),
      input = node('select');
    input.id = id;
    for (const [value, text] of Object.entries(options)) {
      const option = node('option', text);
      option.value = value;
      input.append(option);
    }
    label.append(node('span', title), input);
    parent.append(label);
    return input;
  }
  function cancel() {
    confirmation?.remove();
    confirmation = undefined;
  }
  function confirm(summary: string, work: () => Promise<void>) {
    if (busy || !d.canUse()) return;
    cancel();
    const origin = document.activeElement;
    const box = node('div');
    box.append(node('p', summary));
    button(box, 'admin-confirm', 'تأیید عملیات', () => {
      cancel();
      void run(work, true);
    });
    button(box, 'admin-cancel', 'انصراف', () => {
      cancel();
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus();
    });
    confirmation = box;
    controls.append(box);
    box.querySelector('button')!.focus();
  }
  async function run(work: () => Promise<void>, write = false) {
    if (busy || !d.canUse()) return;
    const current = generation;
    busy = true;
    controls.disabled = true;
    status.textContent = 'در حال انجام عملیات…';
    try {
      await work();
    } catch (error) {
      if (current === generation && d.canUse()) {
        const code = errorStatus(error);
        if (code === 400)
          status.textContent =
            'درخواست رد شد. نام کاربری، شناسه‌ها و محدودیت رمز را بررسی کنید؛ برای نقش مشتری، شناسهٔ مشتری الزامی است.';
        else if (code === 409)
          status.textContent =
            'تغییر انجام نشد: نام کاربری یا شناسهٔ شخص تکراری، حساب غیرفعال، پیش‌نیاز مجوز ایستگاه یا حفاظت آخرین مدیر فعال را بررسی کنید.';
        else {
          account = undefined;
          result.replaceChildren();
          status.textContent = write
            ? 'نتیجهٔ عملیات قطعی نیست یا درخواست رد شده است. پیش از هر تغییر دیگر، حساب را بازیابی کنید. درخواست خودکار تکرار نمی‌شود.'
            : 'بازیابی حساب انجام نشد. اتصال و دسترسی را بررسی و دوباره بازیابی کنید.';
        }
      }
    } finally {
      if (current === generation) {
        busy = false;
        controls.disabled = !d.canUse();
        status.focus();
      }
    }
  }
  async function lookup(username: string) {
    const current = generation;
    const value = await d.api<{ account: Account | null }>(
      '/identity/account-query',
      { username },
      controller.signal,
    );
    if (current !== generation || !d.canUse()) return;
    account = value.account ?? undefined;
    render();
    status.textContent = account
      ? 'اطلاعات جاری حساب بازیابی شد.'
      : 'حسابی با این نام کاربری یافت نشد.';
  }
  async function change(path: string, body: object, username: string) {
    const current = generation;
    await d.api(path, body, controller.signal);
    if (current !== generation || !d.canUse()) return;
    status.textContent = 'عملیات انجام شد.';
    await d.changed();
    if (current === generation && d.canUse()) await lookup(username);
  }
  const lookupForm = node('form');
  const username = field(lookupForm, 'admin-username', 'نام کاربری برای بازیابی');
  username.pattern = '[a-z0-9][a-z0-9._\\-]{2,63}';
  username.maxLength = 64;
  const lookupButton = node('button', 'بازیابی حساب');
  lookupButton.id = 'admin-lookup';
  lookupForm.append(lookupButton);
  lookupForm.addEventListener('submit', (event) => {
    event.preventDefault();
    cancel();
    account = undefined;
    result.replaceChildren();
    void run(() => lookup(username.value));
  });
  const createForm = node('form');
  createForm.append(node('h3', 'ایجاد حساب شخصی'));
  const newUsername = field(
    createForm,
    'admin-new-username',
    'نام کاربری جدید؛ ۳ تا ۶۴ حرف لاتین کوچک، رقم، نقطه، خط تیره یا زیرخط',
  );
  newUsername.pattern = username.pattern;
  newUsername.maxLength = 64;
  const person = field(createForm, 'admin-person', 'شناسهٔ شخص (UUID)');
  person.pattern = uuidPattern;
  const password = field(createForm, 'admin-password', 'رمز اولیه؛ حداقل ۱۵ نویسه', 'password');
  const createButton = node('button', 'بررسی ایجاد حساب');
  createButton.id = 'admin-create';
  createForm.append(createButton);
  createForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!validPassword(password)) return;
    const name = newUsername.value,
      personId = person.value;
    confirm(`ایجاد حساب ${name} برای شخص ${personId}؛ بدون مجوز پیش‌فرض.`, async () => {
      // Password is read only at submission and cleared before awaiting the response.
      const secret = password.value;
      password.value = '';
      username.value = name;
      await change('/identity/accounts', { username: name, personId, password: secret }, name);
    });
  });
  function render() {
    cancel();
    result.replaceChildren();
    const target = account;
    if (!target) return;
    const title = node('h3', `حساب: ${target.username}`);
    const identity = node('p', `شناسهٔ شخص: ${target.personId} · شناسهٔ حساب: ${target.accountId}`);
    identity.className = 'identifier';
    result.append(title, identity, node('p', target.enabled ? 'حساب فعال' : 'حساب غیرفعال'));
    const list = node('ul');
    for (const grant of target.grants)
      list.append(
        node(
          'li',
          `${roles[grant.actorRole] ?? grant.actorRole} · ${grant.customerScope || 'سازمانی'}${grant.productionDisposition ? ' · اختیار تعیین تکلیف باقیمانده' : ''}`,
        ),
      );
    if (!target.grants.length) list.append(node('li', 'بدون مجوز'));
    result.append(
      node('h4', 'مجوزهای جاری'),
      list,
      node(
        'p',
        `ایستگاه‌ها: ${target.operatorStations.map((s) => stations[s] ?? s).join('، ') || 'بدون مجوز ایستگاه'}`,
      ),
    );
    const form = node('form');
    const role = select(form, 'admin-grant-role', 'نقش', roles);
    const scope = field(form, 'admin-customer', 'شناسهٔ دقیق مشتری؛ خالی = سازمانی', 'text', false);
    scope.maxLength = 256;
    const enabled = select(form, 'admin-grant-enabled', 'وضعیت مجوز', {
      true: 'اعطا',
      false: 'حذف',
    });
    const disposition = select(
      form,
      'admin-disposition',
      'اختیار تعیین تکلیف باقیمانده (فقط برنامه‌ریزی)',
      { false: 'ندارد', true: 'دارد' },
    );
    disposition.disabled = true;
    role.addEventListener('change', () => {
      disposition.value = 'false';
      disposition.disabled = role.value !== 'ACT-PLAN';
      scope.required = role.value === 'ACT-CUST';
      scope.setCustomValidity('');
    });
    const submit = node('button', 'بررسی تغییر مجوز');
    submit.id = 'admin-grant';
    form.append(submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      scope.setCustomValidity(
        new TextEncoder().encode(scope.value).length > 256
          ? 'شناسهٔ مشتری باید حداکثر ۲۵۶ بایت باشد.'
          : '',
      );
      if (!scope.reportValidity()) return;
      const payload = {
        accountId: target.accountId,
        actorRole: role.value,
        enabled: enabled.value === 'true',
        ...(scope.value ? { customerScope: scope.value } : {}),
        ...(role.value === 'ACT-PLAN'
          ? { productionDisposition: disposition.value === 'true' }
          : {}),
      };
      confirm(
        `${target.username}: ${enabled.selectedOptions[0]!.textContent} نقش ${roles[role.value]} در محدودهٔ ${scope.value || 'سازمانی'}${role.value === 'ACT-PLAN' ? `؛ اختیار باقیمانده: ${disposition.selectedOptions[0]!.textContent}` : ''}؟`,
        () => change('/identity/grants', payload, target.username),
      );
    });
    result.append(form);
    const stationForm = node('form');
    const station = select(stationForm, 'admin-station', 'ایستگاه اجرای تولید', stations);
    const stationEnabled = select(stationForm, 'admin-station-enabled', 'وضعیت دسترسی ایستگاه', {
      true: 'اعطا',
      false: 'حذف',
    });
    stationForm.append(
      node('p', 'اعطای ایستگاه نیازمند حساب فعال و مجوز اجرای تولید برای مشتری است.'),
    );
    const stationSubmit = node('button', 'بررسی دسترسی ایستگاه');
    stationSubmit.id = 'admin-station-save';
    stationForm.append(stationSubmit);
    stationForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const payload = {
        accountId: target.accountId,
        station: station.value,
        enabled: stationEnabled.value === 'true',
      };
      confirm(
        `${target.username}: ${stationEnabled.selectedOptions[0]!.textContent} دسترسی ${stations[station.value]}؟`,
        () => change('/identity/operator-stations', payload, target.username),
      );
    });
    result.append(stationForm);
    button(result, 'admin-revoke', 'لغو همهٔ نشست‌های حساب', () =>
      confirm(`همهٔ نشست‌های ${target.username} لغو شوند؟ کاربر باید دوباره وارد شود.`, () =>
        change('/identity/revoke', { accountId: target.accountId }, target.username),
      ),
    );
    if (target.enabled)
      button(result, 'admin-disable', 'غیرفعال‌کردن حساب', () =>
        confirm(
          `حساب ${target.username} غیرفعال و همهٔ نشست‌های آن لغو شوند؟ فعال‌سازی مجدد در این صفحه ارائه نمی‌شود.`,
          () => change('/identity/disable', { accountId: target.accountId }, target.username),
        ),
      );
  }
  function clear() {
    generation++;
    controller.abort();
    controller = new AbortController();
    busy = false;
    account = undefined;
    cancel();
    password.value = '';
    createForm.reset();
    lookupForm.reset();
    result.replaceChildren();
    status.textContent = '';
    d.root.replaceChildren();
  }
  return {
    show() {
      if (!d.canUse()) return;
      controls.replaceChildren(lookupForm, result, createForm);
      d.root.replaceChildren(
        node('h2', 'مدیریت کاربران و دسترسی'),
        node(
          'p',
          'فقط دسترسی‌های تأییدشدهٔ اشخاص را ثبت کنید. ایجاد حساب هیچ نقشی اعطا نمی‌کند. حذف آخرین مدیر فعال مجاز نیست.',
        ),
        status,
        controls,
      );
    },
    clear,
    canLeave: () => !busy,
  };
}
