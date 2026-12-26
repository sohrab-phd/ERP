import { formatBusinessTime } from './business-time.js';

interface Grant {
  actorRole: string;
}
interface Account {
  accountId: string;
  personId: string;
  username: string;
  enabled: boolean;
  displayName?: string;
  locked?: boolean;
  passwordChangeRequired?: boolean;
  enrollmentPending?: boolean;
  lastLoginAt?: string | null;
  effectivePermissions?: {
    businessCommandsDenied: boolean;
    administrationEndpoints: string[];
    supervisionModules: string[];
  };
  grants: Grant[];
  operatorStations: string[];
}
interface Dependencies {
  root: HTMLElement;
  canUse(): boolean;
  currentAccountId?(): string;
  api<T>(path: string, body: object, signal: AbortSignal): Promise<T>;
  changed(): Promise<void>;
  back?(): void;
  viewCreated?(username: string): void;
}
interface AssignmentCatalog {
  roles: {
    role: string;
    label: string;
  }[];
  stations: { station: string; label: string }[];
}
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
function validPassword(input: HTMLInputElement): boolean {
  input.setCustomValidity(
    [...input.value].length < 6 || new TextEncoder().encode(input.value).length > 128
      ? 'رمز باید حداقل ۶ کاراکتر و حداکثر ۱۲۸ بایت باشد.'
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
      if (busy || d.root.open || !d.canUse()) return;
      clear();
      const form = node('form'),
        fields = node('fieldset');
      const current = node('input'),
        next = node('input');
      for (const [input, id, label, autocomplete] of [
        [current, 'password-current', 'رمز فعلی', 'current-password'],
        [next, 'password-new', 'رمز جدید؛ حداقل ۶ کاراکتر', 'new-password'],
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
  let creating = false,
    dirty = false,
    uncertain = false;
  let profileDirty = false;
  let activeTab = 'profile';
  let catalog: AssignmentCatalog | undefined;
  let roles: Record<string, string> = {};
  let stations: Record<string, string> = {};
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
  function confirm(summary: string, work: () => Promise<void>, onCancel?: () => void) {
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
      onCancel?.();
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
          status.textContent = 'درخواست رد شد. نام کاربری، شناسه‌ها و محدودیت رمز را بررسی کنید.';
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
    catalog = undefined;
    roles = {};
    stations = {};
    if (account) {
      try {
        catalog = await d.api<AssignmentCatalog>(
          '/identity/assignment-catalog',
          {},
          controller.signal,
        );
        roles = Object.fromEntries(catalog.roles.map((entry) => [entry.role, entry.label]));
        stations = Object.fromEntries(
          catalog.stations.map((entry) => [entry.station, entry.label]),
        );
        try {
          const configured = await d.api<{
            stations: { stationId: string; displayName: string }[];
          }>('/identity/station-catalog', {}, controller.signal);
          for (const station of configured.stations)
            stations[station.stationId] = station.displayName;
        } catch {
          // Active grant choices remain authoritative if historical labels are unavailable.
        }
      } catch {
        // Existing assignments remain visible even if the authoritative catalog is unavailable.
      }
    }
    if (current !== generation || !d.canUse()) return;
    render();
    status.textContent = account
      ? catalog
        ? ''
        : 'فهرست نقش‌ها و ایستگاه‌ها در دسترس نیست؛ تغییر دسترسی موقتاً غیرفعال است.'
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
  username.maxLength = 64;
  const lookupButton = node('button', 'بازیابی حساب');
  lookupButton.id = 'admin-lookup';
  lookupForm.append(lookupButton);
  lookupForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (profileDirty && !window.confirm('تغییرات ذخیره‌نشده کنار گذاشته شود؟')) return;
    profileDirty = false;
    cancel();
    account = undefined;
    result.replaceChildren();
    void run(() => lookup(username.value));
  });
  const createForm = node('form');
  createForm.className = 'admin-create-form';
  const createGrid = node('div');
  createGrid.className = 'admin-create-grid';
  createForm.append(createGrid);
  const displayName = field(createGrid, 'admin-display-name', 'نام و نام خانوادگی (الزامی)');
  displayName.dir = 'auto';
  const newUsername = field(createGrid, 'admin-new-username', 'نام کاربری (الزامی)');
  // Allow surrounding whitespace to be trimmed before the 64-character check.
  newUsername.maxLength = 128;
  newUsername.dir = 'ltr';
  const guidance = node(
    'p',
    'فقط حروف انگلیسی، اعداد و علائم . _ - ( ) * مجاز است. مثال: ali.rezaei',
  );
  guidance.id = 'admin-username-guidance';
  newUsername.parentElement!.append(guidance);
  newUsername.setAttribute('aria-describedby', guidance.id);
  for (const [input, text] of [
    [displayName, 'نام و نام خانوادگی را وارد کنید.'],
    [newUsername, 'نام کاربری را مطابق راهنمای زیر وارد کنید.'],
  ] as const) {
    const feedback = node('span');
    feedback.id = input.id + '-error';
    feedback.setAttribute('role', 'alert');
    input.parentElement!.append(feedback);
    input.setAttribute(
      'aria-describedby',
      [input.getAttribute('aria-describedby'), feedback.id].filter(Boolean).join(' '),
    );
    input.addEventListener('invalid', () => {
      feedback.textContent = text;
      input.setAttribute('aria-invalid', 'true');
    });
    input.addEventListener('input', () => {
      feedback.textContent = '';
      input.removeAttribute('aria-invalid');
    });
  }
  const initialPassword = field(
    createGrid,
    'admin-initial-password',
    'رمز عبور اولیه (الزامی)',
    'password',
  );
  const repeatPassword = field(
    createGrid,
    'admin-password-confirm',
    'تکرار رمز عبور اولیه (الزامی)',
    'password',
  );
  const passwordHint = node('p', 'حداقل ۶ کاراکتر');
  passwordHint.id = 'admin-initial-password-hint';
  initialPassword.parentElement!.append(passwordHint);
  initialPassword.setAttribute('aria-describedby', passwordHint.id);
  const passwordError = node('span');
  passwordError.id = 'admin-initial-password-error';
  passwordError.setAttribute('role', 'alert');
  initialPassword.parentElement!.append(passwordError);
  initialPassword.setAttribute('aria-describedby', `${passwordHint.id} ${passwordError.id}`);
  initialPassword.addEventListener('invalid', () => {
    passwordError.textContent = initialPassword.validationMessage || 'رمز اولیه را وارد کنید.';
    initialPassword.setAttribute('aria-invalid', 'true');
  });
  initialPassword.addEventListener('input', () => {
    passwordError.textContent = '';
    initialPassword.removeAttribute('aria-invalid');
  });
  const mismatch = node('p');
  mismatch.id = 'admin-password-mismatch';
  mismatch.setAttribute('role', 'alert');
  repeatPassword.parentElement!.append(mismatch);
  repeatPassword.setAttribute('aria-describedby', mismatch.id);
  repeatPassword.addEventListener('invalid', () => {
    mismatch.textContent = repeatPassword.validationMessage || 'تکرار رمز را وارد کنید.';
    repeatPassword.setAttribute('aria-invalid', 'true');
  });
  function passwordVisibility(input: HTMLInputElement, id: string, label: string) {
    const fieldLabel = input.parentElement!;
    const wrapper = node('div');
    wrapper.className = 'admin-password-field';
    fieldLabel.replaceWith(wrapper);
    wrapper.append(fieldLabel);
    const toggle = button(wrapper, id, 'نمایش', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'پنهان' : 'نمایش';
      toggle.setAttribute('aria-pressed', String(show));
    });
    toggle.className = 'admin-password-toggle';
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('aria-controls', input.id);
    toggle.setAttribute('aria-pressed', 'false');
    return toggle;
  }
  const passwordToggle = passwordVisibility(
    initialPassword,
    'admin-initial-password-toggle',
    'نمایش رمز عبور اولیه',
  );
  const repeatToggle = passwordVisibility(
    repeatPassword,
    'admin-confirm-password-toggle',
    'نمایش تکرار رمز عبور اولیه',
  );
  const clearSecrets = () => {
    initialPassword.value = '';
    repeatPassword.value = '';
    initialPassword.type = 'password';
    repeatPassword.type = 'password';
    for (const toggle of [passwordToggle, repeatToggle]) {
      toggle.textContent = 'نمایش';
      toggle.setAttribute('aria-pressed', 'false');
    }
    mismatch.textContent = '';
    repeatPassword.setCustomValidity('');
  };
  for (const input of [initialPassword, repeatPassword])
    input.addEventListener('input', () => {
      mismatch.textContent = '';
      repeatPassword.setCustomValidity('');
      repeatPassword.removeAttribute('aria-invalid');
    });
  createForm.append(node('p', 'کارمند در اولین ورود باید رمز عبور خود را تغییر دهد.'));
  createForm.addEventListener('input', () => {
    dirty = true;
  });
  const createButton = node('button', 'بررسی و تأیید');
  createButton.id = 'admin-create';
  const actions = node('div');
  actions.className = 'admin-create-actions';
  button(actions, 'admin-create-cancel', 'انصراف', () => {
    if (requestLeave()) d.back?.();
  });
  actions.append(createButton);
  createForm.append(actions);
  const success = node('div');
  success.id = 'admin-create-success';
  createForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (uncertain) {
      status.textContent = 'ابتدا نتیجهٔ درخواست قبلی را در فهرست کاربران بررسی کنید.';
      return;
    }
    const name = newUsername.value.trim();
    if (!/^[A-Za-z0-9._()\-*]{1,64}$/u.test(name)) {
      newUsername.setCustomValidity('نام کاربری را مطابق راهنما وارد کنید.');
      newUsername.reportValidity();
      newUsername.addEventListener('input', () => newUsername.setCustomValidity(''), {
        once: true,
      });
      return;
    }
    if (!validPassword(initialPassword)) return;
    if (initialPassword.value !== repeatPassword.value) {
      repeatPassword.setCustomValidity('دو رمز یکسان نیستند.');
      mismatch.textContent = 'دو رمز یکسان نیستند.';
      repeatPassword.reportValidity();
      return;
    }
    confirm(
      `حساب ${displayName.value} با نام کاربری ${name} ایجاد شود؟ کارمند در اولین ورود باید رمز خود را تغییر دهد.`,
      async () => {
        const current = generation;
        createForm.inert = false;
        const secret = initialPassword.value,
          label = displayName.value;
        clearSecrets();
        try {
          await d.api(
            '/identity/accounts',
            { username: name, displayName: label, password: secret },
            controller.signal,
          );
        } catch (error) {
          if (errorStatus(error) === 409) {
            const feedback = document.getElementById('admin-new-username-error');
            if (feedback) feedback.textContent = 'این نام کاربری در دسترس نیست.';
            newUsername.setAttribute('aria-invalid', 'true');
          }
          if (errorStatus(error) !== 400 && errorStatus(error) !== 409) {
            uncertain = true;
            createButton.disabled = true;
          }
          throw error;
        }
        if (current !== generation || !d.canUse()) return;
        createForm.reset();
        clearSecrets();
        dirty = false;
        success.replaceChildren(
          node('p', 'حساب ایجاد شد. کارمند باید در اولین ورود رمز خود را تغییر دهد.'),
        );
        button(success, 'admin-created-view', 'مشاهده حساب ایجادشده', () => d.viewCreated?.(name));
        button(success, 'admin-create-another', 'ایجاد حساب دیگر', () => {
          success.replaceChildren();
          createForm.hidden = false;
          status.textContent = '';
          displayName.focus();
        });
        createForm.hidden = true;
        controls.append(success);
        status.textContent = 'حساب ایجاد شد.';
      },
      () => {
        createForm.inert = false;
        clearSecrets();
      },
    );
    createForm.inert = true;
  });
  function render() {
    cancel();
    profileDirty = false;
    result.replaceChildren();
    const target = account;
    if (!target) return;
    const assignedRoles = [...new Set(target.grants.map((grant) => grant.actorRole))];
    const conflictingRoles = assignedRoles.length > 1;
    const assignedRole = assignedRoles.length === 1 ? assignedRoles[0] : undefined;
    const summary = node('section');
    summary.className = 'admin-account-summary';
    summary.append(
      node('h3', target.displayName || target.username),
      node('p', `نام کاربری: ${target.username}`),
      node(
        'p',
        target.enrollmentPending
          ? 'در انتظار فعال‌سازی'
          : target.enabled
            ? 'حساب فعال'
            : 'حساب غیرفعال',
      ),
      node('p', target.locked ? 'ورود قفل است' : 'ورود قفل نیست'),
      node(
        'p',
        `نقش: ${assignedRoles.map((role) => roles[role] ?? role).join('، ') || 'بدون نقش'}`,
      ),
      node(
        'p',
        `آخرین ورود: ${target.lastLoginAt ? formatBusinessTime(target.lastLoginAt) : 'ورود موفق ثبت نشده'}`,
      ),
    );
    result.append(summary);
    const tabs = node('div');
    tabs.className = 'admin-detail-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'بخش‌های حساب کاربر');
    const panels: Record<string, HTMLElement> = {};
    const tabButtons: HTMLButtonElement[] = [];
    const names: Record<string, string> = {
      profile: 'مشخصات',
      access: 'دسترسی‌ها',
      security: 'امنیت حساب',
      activity: 'نشست‌ها و فعالیت',
    };
    const activate = (key: string, focus = false) => {
      if (
        key !== activeTab &&
        profileDirty &&
        !window.confirm('تغییرات ذخیره‌نشده کنار گذاشته شود؟')
      )
        return;
      if (key !== activeTab && profileDirty) {
        profileDirty = false;
        profile.hidden = true;
        profileView.hidden = false;
      }
      activeTab = key;
      for (const [name, panel] of Object.entries(panels)) {
        const selected = name === key;
        panel.hidden = !selected;
        const tab = tabButtons.find((entry) => entry.id === `admin-tab-${name}`)!;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        if (selected && focus) tab.focus();
      }
    };
    for (const [key, label] of Object.entries(names)) {
      const tab = button(tabs, `admin-tab-${key}`, label, () => activate(key));
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', `admin-panel-${key}`);
      tabButtons.push(tab);
      const panel = node('section');
      panel.id = `admin-panel-${key}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      panels[key] = panel;
    }
    tabs.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const index = tabButtons.findIndex((tab) => tab.id === `admin-tab-${activeTab}`);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? tabButtons.length - 1
            : (index + (event.key === 'ArrowLeft' ? 1 : -1) + tabButtons.length) %
              tabButtons.length;
      activate(tabButtons[next]!.id.replace('admin-tab-', ''), true);
    });
    result.append(tabs, ...Object.values(panels));
    activate(activeTab);
    const profilePanel = panels.profile!,
      accessPanel = panels.access!,
      securityPanel = panels.security!,
      activityPanel = panels.activity!;
    const profileView = node('div');
    profileView.className = 'admin-profile-view';
    profileView.append(
      node('p', `نام و نام خانوادگی: ${target.displayName || 'ثبت نشده'}`),
      node('p', `نام کاربری: ${target.username}`),
    );
    const profile = node('form');
    profile.className = 'admin-profile-form';
    profile.hidden = true;
    const profileName = field(profile, 'admin-profile-name', 'نام و نام خانوادگی');
    profileName.dir = 'auto';
    profileName.value = target.displayName ?? '';
    const profileUsername = field(profile, 'admin-profile-username', 'نام کاربری');
    profileUsername.maxLength = 128;
    profileUsername.value = target.username;
    const profileHelp = node('p', 'فقط حروف انگلیسی، اعداد و علائم . _ - ( ) * مجاز است.');
    profileHelp.id = 'admin-profile-username-help';
    profileUsername.parentElement!.append(profileHelp);
    profileUsername.setAttribute('aria-describedby', profileHelp.id);
    profileUsername.addEventListener('input', () => profileUsername.setCustomValidity(''));
    const profileActions = node('div');
    profileActions.className = 'admin-detail-actions';
    button(profileActions, 'admin-profile-cancel', 'انصراف', () => {
      if (profileDirty && !window.confirm('تغییرات ذخیره‌نشده کنار گذاشته شود؟')) return;
      profileDirty = false;
      profile.hidden = true;
      profileView.hidden = false;
      document.getElementById('admin-profile-edit')?.focus();
    });
    const profileSave = node('button', 'بررسی و ذخیره');
    profileSave.type = 'submit';
    profileSave.id = 'admin-profile-save';
    profileActions.append(profileSave);
    profile.append(profileActions);
    profile.addEventListener('input', () => {
      profileDirty = true;
    });
    profile.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = profileUsername.value.trim(),
        label = profileName.value;
      if (!/^[A-Za-z0-9._()\-*]{1,64}$/u.test(name)) {
        profileUsername.setCustomValidity('نام کاربری را مطابق راهنما وارد کنید.');
        profileUsername.reportValidity();
        return;
      }
      confirm(
        `مشخصات ${target.username} با نام کاربری ${name} ذخیره شود؟ سابقهٔ شخص حفظ می‌شود.`,
        () =>
          change(
            '/identity/account-update',
            { accountId: target.accountId, username: name, displayName: label },
            name,
          ),
      );
    });
    button(profileView, 'admin-profile-edit', 'ویرایش مشخصات', () => {
      profileName.value = target.displayName ?? '';
      profileUsername.value = target.username;
      profileUsername.setCustomValidity('');
      profileView.hidden = true;
      profile.hidden = false;
      profileName.focus();
    });
    profilePanel.append(profileView, profile);
    if (conflictingRoles)
      accessPanel.append(
        node(
          'p',
          'چند نقش متفاوت برای این حساب ثبت شده است. پیش از تغییر نقش، تصمیم مسئول سامانه لازم است؛ هیچ نقشی خودکار حذف نمی‌شود.',
        ),
      );
    const executionRole = (grant: Grant) => grant.actorRole === 'ACT-OP';
    const roleSummary = node('div');
    roleSummary.className = 'admin-role-summary';
    roleSummary.append(
      node('h4', 'نقش فعلی'),
      node(
        'p',
        assignedRole
          ? (roles[assignedRole] ?? assignedRole)
          : conflictingRoles
            ? 'نقش‌ها نیاز به بررسی دارند.'
            : 'نقشی اختصاص داده نشده است.',
      ),
    );
    if (conflictingRoles) {
      const historicalRoles = node('ul');
      for (const existingRole of assignedRoles)
        historicalRoles.append(node('li', roles[existingRole] ?? existingRole));
      roleSummary.append(historicalRoles);
    }
    if (assignedRole && target.accountId !== d.currentAccountId?.()) {
      button(roleSummary, '', 'لغو نقش', () =>
        confirm(
          `نقش ${roles[assignedRole] ?? assignedRole} از ${target.username} حذف شود؟ نشست‌های جاری پایان می‌یابند و دسترسی‌های ایستگاهی ناسازگار حذف می‌شوند.`,
          () =>
            change(
              '/identity/grants',
              { accountId: target.accountId, actorRole: assignedRole, enabled: false },
              target.username,
            ),
        ),
      ).className = 'secondary admin-grant-revoke admin-revoke-action';
    }
    accessPanel.append(roleSummary);
    const form = node('form');
    const assignableRoles = Object.fromEntries(
      Object.entries(roles).filter(([key]) => key !== 'ACT-CUST' && key !== assignedRole),
    );
    const role = select(form, 'admin-grant-role', 'نقش', {
      '': 'نقش را انتخاب کنید',
      ...assignableRoles,
    });
    role.required = true;
    const submit = node('button', assignedRole ? 'بررسی تغییر نقش' : 'بررسی اختصاص نقش');
    submit.id = 'admin-grant';
    submit.disabled = true;
    role.addEventListener('change', () => {
      submit.disabled = !role.value || role.value === assignedRole;
    });
    form.append(submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!role.value || role.value === assignedRole) return;
      const payload = {
        accountId: target.accountId,
        actorRole: role.value,
        enabled: true,
        ...(assignedRole ? { replaceRole: true, expectedRole: assignedRole } : {}),
      };
      confirm(
        assignedRole
          ? `${target.username}: نقش ${roles[assignedRole] ?? assignedRole} با ${roles[role.value]} جایگزین شود؟ دسترسی‌های ایستگاهی ناسازگار حذف و نشست‌های جاری پایان می‌یابند.`
          : `${target.username}: نقش ${roles[role.value]} ثبت شود؟ نشست‌های جاری پایان می‌یابند.`,
        () => change('/identity/grants', payload, target.username),
      );
    });
    const permissions = node('details');
    permissions.append(node('summary', assignedRole ? 'تغییر نقش' : 'اختصاص نقش'), form);
    accessPanel.append(permissions);
    if (!catalog) {
      form.inert = true;
      permissions.append(
        node('p', 'فهرست نقش‌ها در دسترس نیست. پس از بررسی اتصال دوباره باز کنید.'),
      );
    }
    if (conflictingRoles) {
      form.inert = true;
      permissions.append(node('p', 'تغییر نقش تا تعیین تکلیف نقش‌های فعلی در دسترس نیست.'));
    }
    if (target.accountId === d.currentAccountId?.()) {
      permissions.hidden = true;
      accessPanel.append(node('p', 'تغییر نقش حساب خودتان مجاز نیست.'));
    }
    const stationList = node('ul');
    for (const assigned of target.operatorStations) {
      const row = node(
        'li',
        stations[assigned] ?? `${assigned} (ایستگاه ثبت‌شده در فهرست جاری نیست)`,
      );
      button(row, '', 'حذف دسترسی این ایستگاه', () =>
        confirm(`دسترسی ${stations[assigned] ?? assigned} برای ${target.username} حذف شود؟`, () =>
          change(
            '/identity/operator-stations',
            { accountId: target.accountId, station: assigned, enabled: false },
            target.username,
          ),
        ),
      ).className = 'secondary admin-station-revoke admin-revoke-action';
      stationList.append(row);
    }
    const hasExecutionRole = target.grants.some(executionRole);
    if (assignedRole === 'ACT-OP' || target.operatorStations.length) {
      if (!target.operatorStations.length)
        stationList.append(node('li', 'دسترسی ایستگاهی ثبت نشده است.'));
      accessPanel.append(
        node('h4', `ایستگاه‌های مجاز (${target.operatorStations.length.toLocaleString('fa-IR')})`),
        stationList,
      );
    }
    if (!hasExecutionRole && target.operatorStations.length)
      accessPanel.append(
        node(
          'p',
          'این دسترسی‌های ایستگاهی بدون نقش اجرای تولید ثبت شده‌اند؛ بررسی و در صورت نیاز حذف کنید.',
        ),
      );
    const stationForm = node('form');
    const station = select(stationForm, 'admin-station', 'ایستگاه اجرای تولید', {
      '': 'ایستگاه را انتخاب کنید',
      ...stations,
    });
    station.required = true;
    stationForm.append(node('p', 'اعطای ایستگاه نیازمند حساب فعال و نقش اجرای تولید است.'));
    const stationSubmit = node('button', 'بررسی دسترسی ایستگاه');
    stationSubmit.id = 'admin-station-save';
    stationForm.append(stationSubmit);
    stationForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const payload = {
        accountId: target.accountId,
        station: station.value,
        enabled: true,
      };
      confirm(`${target.username}: دسترسی ${stations[station.value]} اعطا شود؟`, () =>
        change('/identity/operator-stations', payload, target.username),
      );
    });
    const stationDetails = node('details');
    stationDetails.append(node('summary', 'افزودن ایستگاه مجاز'), stationForm);
    if (hasExecutionRole) {
      accessPanel.append(stationDetails);
      if (conflictingRoles) {
        stationForm.inert = true;
        stationDetails.append(
          node('p', 'تا تعیین تکلیف نقش‌های فعلی، افزودن ایستگاه در دسترس نیست.'),
        );
      } else if (!catalog) {
        stationForm.inert = true;
        stationDetails.append(node('p', 'فهرست ایستگاه‌ها در دسترس نیست.'));
      }
    }
    activityPanel.append(node('p', 'پایان نشست، کاربر را در همان نشست خارج می‌کند.'));
    button(activityPanel, 'admin-revoke', 'پایان همهٔ نشست‌ها', () =>
      confirm(`همهٔ نشست‌های ${target.username} لغو شوند؟ کاربر باید دوباره وارد شود.`, () =>
        change('/identity/revoke', { accountId: target.accountId }, target.username),
      ),
    );
    const sensitive = node('section');
    sensitive.className = 'admin-sensitive-actions';
    sensitive.append(
      node('h4', 'وضعیت و دسترسی ورود'),
      node('p', 'غیرفعال‌سازی یا قفل‌کردن می‌تواند نشست‌های جاری کاربر را پایان دهد.'),
    );
    if (target.enabled)
      button(sensitive, 'admin-disable', 'غیرفعال‌کردن حساب', () =>
        confirm(
          `حساب ${target.username} غیرفعال و همهٔ نشست‌های آن لغو شوند؟ سابقهٔ فعالیت حفظ می‌شود.`,
          () => change('/identity/disable', { accountId: target.accountId }, target.username),
        ),
      );
    else if (!target.enrollmentPending)
      button(sensitive, 'admin-enable', 'فعال‌کردن حساب', () =>
        confirm(`حساب ${target.username} فعال شود؟`, () =>
          change(
            '/identity/account-state',
            { accountId: target.accountId, enabled: true, locked: !!target.locked },
            target.username,
          ),
        ),
      );
    button(sensitive, 'admin-lock', target.locked ? 'بازکردن قفل حساب' : 'قفل‌کردن حساب', () =>
      confirm(`${target.locked ? 'قفل حساب باز' : 'حساب قفل'} شود؟`, () =>
        change(
          '/identity/account-state',
          { accountId: target.accountId, enabled: target.enabled, locked: !target.locked },
          target.username,
        ),
      ),
    );
    const security = node('details');
    security.append(node('summary', 'رمز و امنیت ورود'));
    security.append(
      node(
        'p',
        'فعال‌سازی و بازیابی رمز تا تعیین و تجهیز امن متولی مستقل در دسترس نیست. درخواست شما در سابقهٔ امنیتی ثبت می‌شود؛ هیچ رمز یا کدی به مدیر تحویل داده نمی‌شود.',
      ),
    );
    const requestProcedure = async (activation: boolean) => {
      await d.api(
        activation ? '/identity/activation-request' : '/identity/password-recovery-request',
        { accountId: target.accountId },
        controller.signal,
      );
      status.textContent =
        'درخواست در سابقه ثبت شد. اجرا تا تعیین و تجهیز امن متولی مستقل مسدود است.';
    };
    if (target.enrollmentPending) {
      securityPanel.append(node('p', 'این حساب در انتظار فعال‌سازی مستقل است و امکان ورود ندارد.'));
      button(security, 'admin-activation-request', 'ثبت درخواست فعال‌سازی مستقل', () =>
        confirm(`درخواست فعال‌سازی ${target.username} ثبت شود؟ اجرای آن فعلاً مسدود است.`, () =>
          requestProcedure(true),
        ),
      );
    } else
      button(security, 'admin-recovery-request', 'ثبت درخواست بازیابی رمز', () =>
        confirm(`درخواست بازیابی ${target.username} ثبت شود؟ اجرای آن فعلاً مسدود است.`, () =>
          requestProcedure(false),
        ),
      );
    button(security, 'admin-force-password', 'الزام تغییر رمز در ورود بعد', () =>
      confirm(`تغییر رمز ${target.username} الزامی شود؟`, () =>
        change('/identity/password-force', { accountId: target.accountId }, target.username),
      ),
    );
    securityPanel.append(security, sensitive);
    const history = node('details');
    history.append(node('summary', 'نشست‌ها و سابقهٔ فعالیت'));
    const historyResult = node('div');
    button(
      history,
      'admin-history',
      'دریافت سابقه و نشست‌ها',
      () =>
        void run(async () => {
          const current = generation;
          const data = await d.api<{
            sessions: {
              sessionId: string;
              createdAt: string;
              lastSeenAt: string;
              expiresAt: string;
            }[];
            events: {
              event: string;
              occurredAt: string;
              actorPersonId: string;
              targetPersonId: string;
            }[];
            activity?: { event?: string; occurredAt?: string; action?: string; command?: string }[];
          }>('/identity/account-history', { accountId: target.accountId }, controller.signal);
          if (current !== generation || !d.canUse()) return;
          historyResult.replaceChildren(node('h4', 'نشست‌های جاری'));
          if (!data.sessions.length) historyResult.append(node('p', 'نشست فعالی وجود ندارد.'));
          for (const session of data.sessions) {
            const row = node(
              'div',
              `آخرین فعالیت: ${formatBusinessTime(session.lastSeenAt)}؛ پایان اعتبار: ${formatBusinessTime(session.expiresAt)}`,
            );
            button(row, '', 'پایان این نشست', () =>
              confirm(`این نشست ${target.username} پایان یابد؟`, () =>
                change(
                  '/identity/session-revoke',
                  { accountId: target.accountId, sessionId: session.sessionId },
                  target.username,
                ),
              ),
            ).className = 'admin-session-end';
            historyResult.append(row);
          }
          const labels: Record<string, string> = {
            LOGIN_ACCEPTED: 'ورود موفق',
            LOGIN_DENIED: 'ورود ردشده',
            LOGOUT: 'خروج',
            SESSION_REVOKED: 'پایان نشست',
            ACCOUNT_CREATED: 'ایجاد حساب',
            ACCOUNT_DISABLED: 'غیرفعال‌سازی',
            GRANT_CHANGED: 'تغییر دسترسی',
            PASSWORD_CHANGED: 'تغییر رمز',
            ACCOUNT_UPDATED: 'تغییر مشخصات',
            ACCOUNT_STATE_CHANGED: 'تغییر وضعیت حساب',
            PASSWORD_RESET: 'بازنشانی رمز',
            PASSWORD_CHANGE_REQUIRED: 'الزام تغییر رمز',
            ACCOUNT_ACTIVATION_REQUESTED: 'درخواست فعال‌سازی مستقل',
            PASSWORD_RECOVERY_REQUESTED: 'درخواست بازیابی رمز',
            APPLICATION_SETTINGS_CHANGED: 'تغییر تنظیم نمایش فهرست‌ها',
          };
          historyResult.append(node('h4', 'تاریخچهٔ حساب'));
          const events = node('ul');
          for (const event of data.events)
            events.append(
              node(
                'li',
                `${labels[event.event] ?? 'رویداد امنیتی'} — ${formatBusinessTime(event.occurredAt)}`,
              ),
            );
          if (!data.events.length) events.append(node('li', 'رویدادی برای نمایش وجود ندارد.'));
          historyResult.append(events);
          historyResult.append(node('h4', 'فعالیت عملیاتی ثبت‌شده'));
          const activity = node('ul');
          const commands: Record<string, string> = {
            PostGoodsReceipt: 'ثبت رسید کالا',
            RegisterOperationalPurchaseOrder: 'ثبت سفارش خرید',
            ConfirmPurchaseReceiving: 'تأیید دریافت انبار',
            RecordPurchase: 'ثبت سند خرید',
            RecordProforma: 'ثبت پیش‌فاکتور',
            RecordInvoiceEvidence: 'ثبت سند صورتحساب',
            RegisterSalesOrder: 'ثبت سفارش فروش',
            SubmitSalesOrder: 'ارسال سفارش برای بررسی',
            ConfirmSalesOrder: 'تأیید سفارش فروش',
            CreateReservation: 'رزرو موجودی',
            ReleaseReservation: 'آزادسازی رزرو',
            CreateProductionOrder: 'ایجاد دستور تولید',
            StartProductionOperation: 'شروع عملیات تولید',
            CompleteProductionOperation: 'تکمیل عملیات تولید',
            DispatchShipment: 'خروج محموله',
            CreateShipment: 'ایجاد محموله',
            CreatePackage: 'ایجاد بسته',
          };
          for (const event of data.activity ?? [])
            activity.append(
              node(
                'li',
                `${commands[event.command ?? ''] ?? 'فعالیت عملیاتی'}${event.event === 'COMMAND_DENIED' ? ' — دسترسی رد شد' : ''} — ${formatBusinessTime(event.occurredAt)}`,
              ),
            );
          if (!data.activity?.length)
            activity.append(node('li', 'فعالیت عملیاتی برای نمایش وجود ندارد.'));
          historyResult.append(
            activity,
            node('p', 'حداکثر ۵۰ رویداد و فعالیت اخیر نمایش داده می‌شود.'),
          );
          status.textContent = 'سابقه و نشست‌های جاری دریافت شد.';
        }),
    );
    history.append(historyResult);
    activityPanel.append(history);
  }
  function clear() {
    generation++;
    controller.abort();
    controller = new AbortController();
    busy = false;
    account = undefined;
    cancel();
    clearSecrets();
    createForm.reset();
    createForm.inert = false;
    dirty = false;
    profileDirty = false;
    activeTab = 'profile';
    uncertain = false;
    creating = false;
    createForm.hidden = false;
    createButton.disabled = false;
    success.replaceChildren();
    lookupForm.reset();
    result.replaceChildren();
    status.textContent = '';
    d.root.replaceChildren();
  }
  function requestLeave() {
    if (busy) return false;
    if (
      ((creating && dirty) || profileDirty) &&
      !window.confirm('اطلاعات واردشده کنار گذاشته شود؟')
    )
      return false;
    clearSecrets();
    dirty = false;
    profileDirty = false;
    return true;
  }
  return {
    show(mode: 'detail' | 'create' = 'detail', selectedUsername?: string) {
      if (!d.canUse()) return;
      creating = mode === 'create';
      controls.replaceChildren(...(mode === 'create' ? [createForm] : [result]));
      const back = node('button', 'بازگشت به فهرست کاربران');
      back.type = 'button';
      back.id = 'admin-back-to-users';
      back.addEventListener('click', () => {
        if (requestLeave()) d.back?.();
      });
      back.className = 'secondary admin-back';
      d.root.replaceChildren(back, status, controls);
      if (mode === 'detail' && selectedUsername) {
        username.value = selectedUsername;
        void run(() => lookup(selectedUsername));
      }
    },
    clear,
    canLeave: () => !busy,
    requestLeave,
  };
}
