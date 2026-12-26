import { createAdministration } from './administration.js';
import { formatBusinessTime } from './business-time.js';
import { createGenealogy, type TraceScope } from './genealogy.js';

interface Dependencies {
  root: HTMLElement;
  canUse(): boolean;
  username(): string;
  accountId(): string;
  api<T>(path: string, body?: object, signal?: AbortSignal): Promise<T>;
  changed(): Promise<void>;
}
interface UserRow {
  accountId: string;
  personId: string;
  username: string;
  displayName: string;
  enabled: boolean;
  locked: boolean;
  passwordChangeRequired: boolean;
  enrollmentPending?: boolean;
  lastLoginAt: string | null;
  activeSessions: number;
}
interface UserPage {
  accounts: UserRow[];
  nextAfterId?: string;
  counts?: {
    total: number;
    active: number;
    inactive: number;
    locked: number;
    activeSessions: number;
  };
}
interface SupervisionPage {
  data: {
    module: string;
    title: string;
    columns: { key: string; label: string }[];
    items: Record<string, string | null>[];
    nextAfterId?: string;
  };
  observation: { observedAt: string };
  readOnly: true;
}
interface Status {
  application: { status: string; version: string };
  backup: { status: string; message: string };
  observedAt: string;
}
const modules: Record<string, string> = {
  purchasing: 'خرید و تدارکات',
  'purchase-evidence': 'اسناد خرید تکمیل‌شده',
  proformas: 'پیش‌فاکتورهای ارسال‌شده',
  customers: 'مشتریان',
  catalogues: 'اطلاعات پایه',
  inventory: 'انبار و موجودی',
  sales: 'سفارش‌های فروش',
  demand: 'تقاضای تولید و بررسی تأمین',
  production: 'برنامه‌ریزی تولید',
  stations: 'ایستگاه‌ها',
  execution: 'اجرای تولید',
  residuals: 'باقیمانده و ضایعات',
  weighing: 'توزین دریافت‌ها',
  shipping: 'ارسال و تحویل',
  packages: 'بسته‌بندی',
  invoices: 'اسناد صورتحساب',
  traceability: 'گزارش گردش و ردیابی',
};
const enumLabels: Record<string, string> = {
  AVAILABLE: 'آزاد',
  RESERVED: 'رزروشده',
  PACKED: 'بسته‌بندی‌شده',
  ASSIGNED_TO_SHIPMENT: 'اختصاص‌یافته به محموله',
  ISSUED_TO_PRODUCTION: 'تحویل تولید',
  PARTIALLY_CONSUMED: 'بخشی مصرف‌شده',
  CONSUMED: 'مصرف‌شده',
  SHIPPED: 'ارسال‌شده',
  DISPATCHED: 'خروج ثبت‌شده',
  DRAFT: 'پیش‌نویس',
  SUBMITTED: 'ارسال‌شده برای بررسی',
  CONFIRMED: 'تأییدشده',
  CANCELLED: 'لغوشده',
  READY: 'آماده',
  IN_PROGRESS: 'در حال اجرا',
  COMPLETED: 'تکمیل‌شده',
  PLANNED: 'برنامه‌ریزی‌شده',
  BLOCKED: 'متوقف',
  COIL: 'کلاف',
  SHEET: 'ورق',
  STRIP: 'نوار',
  SCRAP: 'ضایعات',
  RESIDUAL: 'باقیمانده',
  CONSUMPTION: 'مصرف',
  OUTPUT: 'خروجی',
  FINALIZED: 'نهایی‌شده',
  ENTRY: 'ورود ایستگاه',
  REFERRAL: 'ارجاع',
  DECLARATION: 'اعلام تکمیل',
  MATERIAL_TYPE: 'نوع کالا',
  QUALITY_GRADE: 'کیفیت',
  COLOR: 'رنگ',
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
function display(value: string | null | undefined, key: string) {
  if (value == null) return 'ثبت نشده';
  if (['kind', 'state', 'station'].includes(key)) return enumLabels[value] ?? value;
  if (['date', 'dispatchedAt'].includes(key) && value.includes(':'))
    return formatBusinessTime(value);
  return value;
}
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}
function date(value: string | null | undefined) {
  return formatBusinessTime(value ?? undefined);
}
function icon(name: 'home' | 'users' | 'factory' | 'system') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute(
    'd',
    {
      home: 'M3 11 12 3l9 8v10h-6v-7H9v7H3Z',
      users:
        'M16 21v-3a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v3M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8M18 3a4 4 0 0 1 0 8M22 21v-3a4 4 0 0 0-3-4',
      factory: 'M3 21V9l6 3V7l6 4V3h5l1 18ZM6 17h2m4 0h2m4 0h1',
      system:
        'M12 3v4m0 10v4M3 12h4m10 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    }[name],
  );
  svg.append(path);
  return svg;
}
export function createAdministratorPortal(d: Dependencies) {
  let generation = 0,
    active = 'dashboard',
    busy = false;
  let controller = new AbortController();
  let pageSize = 30;
  let directory = {
    search: '',
    state: 'all',
    after: undefined as string | undefined,
    previous: [] as (string | undefined)[],
  };
  let selectedUsername = '';
  let management: ReturnType<typeof createAdministration> | undefined;
  let genealogyView: ReturnType<typeof createGenealogy> | undefined;
  const shell = node('div', '', 'admin-shell'),
    rail = node('aside', '', 'admin-rail'),
    content = node('div', '', 'admin-content');
  const status = node('p', '', 'admin-feedback');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const nav = node('nav');
  nav.setAttribute('aria-label', 'مدیریت سامانه و نظارت کارخانه');
  const heading = node('h2'),
    body = node('div', '', 'admin-page-body');
  const buttons = new Map<string, HTMLButtonElement>();
  function button(parent: HTMLElement, label: string, work: () => void, id?: string) {
    const b = node('button', label);
    b.type = 'button';
    if (id) b.id = id;
    b.addEventListener('click', work);
    parent.append(b);
    return b;
  }
  function navButton(
    parent: HTMLElement,
    key: string,
    label: string,
    symbol?: 'home' | 'users' | 'factory' | 'system',
  ) {
    const b = button(parent, label, () => open(key), `admin-nav-${key}`);
    if (symbol) b.prepend(icon(symbol));
    buttons.set(key, b);
  }
  const brand = node('div', '', 'admin-brand');
  brand.append(icon('factory'), node('strong', 'نوردکاران'), node('span', 'مدیریت سامانه'));
  const toggle = button(
    rail,
    'جمع‌کردن منو',
    () => {
      const collapsed = shell.classList.toggle('admin-menu-collapsed');
      toggle.setAttribute('aria-expanded', String(!collapsed));
      toggle.textContent = collapsed ? 'نمایش منو' : 'جمع‌کردن منو';
    },
    'admin-menu-toggle',
  );
  toggle.setAttribute('aria-expanded', 'true');
  toggle.setAttribute('aria-controls', 'admin-navigation');
  nav.id = 'admin-navigation';
  navButton(nav, 'dashboard', 'نمای کلی', 'home');
  const userGroup = node('details');
  userGroup.open = true;
  const userTitle = node('summary', 'کاربران و دسترسی');
  userTitle.prepend(icon('users'));
  userGroup.append(userTitle);
  navButton(userGroup, 'users', 'فهرست کاربران');
  navButton(userGroup, 'create-user', 'ایجاد حساب کاربری');
  nav.append(userGroup);
  navButton(nav, 'station-config', 'پیکربندی ایستگاه‌های تولید', 'factory');
  const factory = node('details');
  factory.open = true;
  const factoryTitle = node('summary', 'نظارت بر کارخانه');
  factoryTitle.prepend(icon('factory'));
  factory.append(factoryTitle);
  const supervisionGroups: { key: string; label: string; pages: string[] }[] = [
    {
      key: 'procurement',
      label: 'خرید و اطلاعات پایه',
      pages: ['purchasing', 'purchase-evidence', 'proformas', 'customers', 'catalogues'],
    },
    { key: 'warehouse', label: 'انبار و موجودی', pages: ['inventory'] },
    { key: 'sales', label: 'فروش و سفارش‌ها', pages: ['sales', 'demand'] },
    {
      key: 'production',
      label: 'برنامه‌ریزی و تولید',
      pages: ['production', 'stations', 'execution', 'residuals'],
    },
    {
      key: 'shipping',
      label: 'ارسال و اسناد مالی',
      pages: ['weighing', 'shipping', 'packages', 'invoices'],
    },
    { key: 'records', label: 'ردیابی و سوابق', pages: ['traceability', 'genealogy'] },
  ];
  const pageGroups = new Map<string, HTMLDetailsElement>();
  for (const group of supervisionGroups) {
    const section = node('details', '', 'admin-supervision-group');
    section.id = `admin-group-${group.key}`;
    section.append(node('summary', group.label));
    for (const key of group.pages) {
      navButton(section, key, key === 'genealogy' ? 'کاوش ردیابی پیشین و بعدی' : modules[key]!);
      pageGroups.set(key, section);
    }
    factory.append(section);
  }
  nav.append(factory);
  navButton(nav, 'maintenance', 'وضعیت و نگهداری', 'system');
  const account = node('div', '', 'admin-rail-account');
  account.append(node('strong', d.username()), node('small', 'مدیر برنامه · نظارت فقط‌خواندنی'));
  rail.prepend(brand);
  rail.append(nav, account);
  const head = node('div', '', 'admin-page-head');
  const hint = node('p', 'ادارهٔ حساب‌ها و نظارت بر عملیات کارخانه', 'admin-subtitle');
  const titleGroup = node('div');
  titleGroup.append(heading, hint);
  head.append(titleGroup);
  button(head, 'تازه‌سازی', () => open(active), 'admin-refresh');
  content.append(head, status, body);
  shell.append(rail, content);
  async function load(work: () => Promise<void>) {
    const current = generation;
    busy = true;
    status.textContent = 'در حال دریافت اطلاعات…';
    try {
      await work();
      if (current === generation && d.canUse()) status.textContent = '';
    } catch {
      if (current === generation && d.canUse()) {
        body.replaceChildren(
          node(
            'p',
            'اطلاعات دریافت نشد. ارتباط را بررسی و «تازه‌سازی» را انتخاب کنید.',
            'admin-unavailable',
          ),
        );
        status.textContent =
          'نمای فعلی در دسترس نیست؛ اطلاعات قبلی به‌عنوان اطلاعات جاری نمایش داده نمی‌شود.';
      }
    } finally {
      if (current === generation) busy = false;
    }
  }
  function current(attempt: number) {
    return attempt === generation && d.canUse();
  }
  function panel(title: string, description?: string) {
    const section = node('section', '', 'admin-surface');
    section.append(node('h3', title));
    if (description) section.append(node('p', description));
    return section;
  }
  function stamp(value: string) {
    return node(
      'p',
      `زمان دریافت اطلاعات: ${date(value)}؛ برای وضعیت جدید تازه‌سازی کنید.`,
      'admin-stamp',
    );
  }
  async function stationConfiguration() {
    type Station = {
      stationId: string;
      displayName: string;
      description: string | null;
      active: boolean;
      revision: number;
    };
    const attempt = generation;
    const response = await d.api<{ stations: Station[] }>(
      '/identity/station-catalog',
      {},
      controller.signal,
    );
    if (!current(attempt)) return;
    const create = panel('ایجاد ایستگاه تولید');
    const form = node('form');
    const nameLabel = node('label', 'نام ایستگاه');
    const name = node('input');
    name.id = 'admin-new-station-name';
    name.required = true;
    name.maxLength = 120;
    name.dir = 'auto';
    nameLabel.append(name);
    const descriptionLabel = node('label', 'توضیحات (اختیاری)');
    const description = node('input');
    description.id = 'admin-new-station-description';
    description.maxLength = 480;
    description.dir = 'auto';
    descriptionLabel.append(description);
    const createButton = node('button', 'ایجاد ایستگاه');
    createButton.id = 'admin-create-station';
    form.append(nameLabel, descriptionLabel, createButton);
    create.append(form);
    const list = panel(
      'ایستگاه‌های ثبت‌شده',
      'نام را می‌توان تغییر داد؛ سوابق ایستگاه حفظ می‌شود.',
    );
    if (!response.stations.length) list.append(node('p', 'هنوز ایستگاهی ثبت نشده است.'));
    type StationChange = {
      stationId?: string;
      displayName: string;
      description: string | null;
      active: boolean;
      expectedRevision: number | null;
    };
    const slot = 'erp-station-command:' + d.accountId();
    let pending = sessionStorage.getItem(slot);
    const recovery = node('div');
    recovery.append(node('p', 'نتیجهٔ درخواست پیشین قطعی نیست. همان درخواست را پیگیری کنید.'));
    const retry = button(recovery, 'پیگیری همان درخواست', () => void transmit());
    retry.id = 'admin-station-retry';
    function showPending() {
      create.inert = !!pending;
      list.inert = !!pending;
      recovery.hidden = !pending;
      if (pending)
        status.textContent = 'نتیجهٔ درخواست پیشین قطعی نیست. همان درخواست را پیگیری کنید.';
    }
    async function transmit() {
      if (busy || !current(attempt) || !pending) return;
      busy = true;
      retry.disabled = true;
      status.textContent = 'در حال ثبت تغییر…';
      try {
        const reply = await d.api<{ status: string; result?: { outcome: string } }>(
          '/administration/station-commands',
          JSON.parse(pending) as object,
          controller.signal,
        );
        if (!current(attempt)) return;
        if (reply.status !== 'completed' || !reply.result) throw new Error('uncertain');
        if (reply.result.outcome === 'rejected') {
          sessionStorage.removeItem(slot);
          pending = null;
          showPending();
          status.textContent =
            'درخواست رد شد؛ نام، توضیحات، وضعیت و کارهای ناتمام ایستگاه را بررسی کنید.';
          return;
        }
        if (reply.result.outcome !== 'accepted') throw new Error('uncertain');
        sessionStorage.removeItem(slot);
        pending = null;
        busy = false;
        open('station-config');
      } catch (error) {
        const code =
          error && typeof error === 'object' && 'status' in error
            ? (error as { status: number }).status
            : 0;
        if ([400, 409, 422].includes(code)) {
          sessionStorage.removeItem(slot);
          pending = null;
          showPending();
          if (current(attempt))
            status.textContent =
              'درخواست رد شد؛ نام، وضعیت و کارهای ناتمام ایستگاه را بررسی و فهرست را تازه‌سازی کنید.';
        } else if (current(attempt)) {
          status.textContent =
            'نتیجهٔ درخواست قطعی نیست. برای پیگیری، همان درخواست را دوباره بفرستید.';
        }
      } finally {
        if (current(attempt)) {
          busy = false;
          retry.disabled = false;
        }
      }
    }
    async function save(change: StationChange) {
      if (busy || pending || !current(attempt)) return;
      const { stationId = crypto.randomUUID(), ...payload } = change;
      if (
        !payload.displayName ||
        [...payload.displayName].length > 120 ||
        /[\u0000-\u001f\u007f]/u.test(payload.displayName) ||
        new TextEncoder().encode(payload.displayName).length > 480
      ) {
        status.textContent = 'نام ایستگاه باید بین ۱ تا ۱۲۰ نویسه و بدون نویسهٔ کنترلی باشد.';
        return;
      }
      const command = JSON.stringify({
        command: 'SavePhysicalStation',
        contract_version: 1,
        idempotency_key: crypto.randomUUID(),
        target: { kind: 'physical-station', id: stationId },
        payload,
        preconditions: {},
      });
      try {
        sessionStorage.setItem(slot, command);
        pending = command;
      } catch {
        status.textContent = 'ذخیرهٔ پیگیری درخواست در مرورگر ممکن نیست؛ تغییری ارسال نشد.';
        return;
      }
      showPending();
      await transmit();
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const displayName = name.value.trim();
      if (!displayName) {
        name.focus();
        return;
      }
      void save({
        displayName,
        description: description.value.trim() || null,
        active: true,
        expectedRevision: null,
      });
    });
    for (const station of response.stations) {
      const row = node('article', '', 'planning-row');
      row.append(node('h4', station.displayName), node('p', station.active ? 'فعال' : 'غیرفعال'));
      const rename = node('form');
      const renameLabel = node('label', 'نام ایستگاه');
      const input = node('input');
      input.value = station.displayName;
      input.required = true;
      input.maxLength = 120;
      input.dir = 'auto';
      renameLabel.append(input);
      const descriptionEditLabel = node('label', 'توضیحات (اختیاری)');
      const descriptionEdit = node('input');
      descriptionEdit.value = station.description ?? '';
      descriptionEdit.maxLength = 480;
      descriptionEdit.dir = 'auto';
      descriptionEditLabel.append(descriptionEdit);
      const submit = node('button', 'ذخیره تغییرات');
      rename.append(renameLabel, descriptionEditLabel, submit);
      rename.addEventListener('submit', (event) => {
        event.preventDefault();
        const displayName = input.value.trim();
        const description = descriptionEdit.value.trim() || null;
        if (
          displayName &&
          (displayName !== station.displayName || description !== station.description)
        )
          void save({
            stationId: station.stationId,
            displayName,
            description,
            active: station.active,
            expectedRevision: station.revision,
          });
      });
      const toggleStation = button(row, station.active ? 'غیرفعال‌کردن' : 'فعال‌کردن', () => {
        const question = station.active
          ? 'این ایستگاه غیرفعال شود؟ کارهای ناتمام مانع غیرفعال‌سازی می‌شوند.'
          : 'این ایستگاه فعال شود؟';
        if (window.confirm(question))
          void save({
            stationId: station.stationId,
            displayName: station.displayName,
            description: station.description,
            active: !station.active,
            expectedRevision: station.revision,
          });
      });
      toggleStation.className = 'secondary';
      row.prepend(rename);
      list.append(row);
    }
    body.append(recovery, create, list);
    showPending();
  }
  async function dashboard() {
    const attempt = generation;
    const results = await Promise.allSettled([
      d.api<Status>('/administration/status', undefined, controller.signal),
      d.api<UserPage>('/identity/account-list', {}, controller.signal),
      d.api<SupervisionPage>(
        '/administration/supervision',
        { module: 'inventory', limit: 3 },
        controller.signal,
      ),
    ]);
    if (!current(attempt)) return;
    const overview = node('div', '', 'admin-overview');
    const application = panel('وضعیت برنامه');
    const health = results[0].status === 'fulfilled' ? results[0].value : undefined;
    application.append(
      node(
        'p',
        health?.application.status === 'ready'
          ? 'برنامه و ارتباط اطلاعاتی پاسخ می‌دهند'
          : 'وضعیت برنامه قابل تأیید نیست',
        health?.application.status === 'ready' ? 'admin-state-good' : 'admin-unavailable',
      ),
    );
    if (health)
      application.append(
        node('p', `نسخهٔ برنامه: ${health.application.version}`),
        stamp(health.observedAt),
      );
    const boundary = panel(
      'نظارت بر کارخانه',
      'اطلاعات عملیاتی را در تمام بخش‌های پیاده‌سازی‌شده ببینید. ثبت، تأیید و تغییر عملیات در اختیار نقش مسئول آن بخش است.',
    );
    boundary.classList.add('admin-boundary');
    boundary.append(node('span', 'فقط مشاهده', 'admin-readonly'));
    button(boundary, 'مشاهدهٔ موجودی انبار', () => open('inventory'));
    const stock = results[2].status === 'fulfilled' ? results[2].value : undefined;
    if (stock) {
      boundary.append(node('h4', 'مرور موجودی دفتر'));
      const entries = node('ul', '', 'admin-recent');
      for (const row of stock.data.items)
        entries.append(
          node(
            'li',
            `${display(row.kind, 'kind')}؛ ${display(row.state, 'state')}؛ موجودی ${row.onHandKg ?? 'ثبت نشده'} کیلوگرم`,
          ),
        );
      if (!stock.data.items.length)
        entries.append(node('li', 'واحد موجودی برای نمایش وجود ندارد.'));
      boundary.append(
        entries,
        node(
          'p',
          'حداکثر ۳ ردیف نخست فهرست موجودی؛ این اعداد جمع کل کارخانه نیستند.',
          'admin-stamp',
        ),
        stamp(stock.observation.observedAt),
      );
    } else
      boundary.append(
        node('p', 'مرور موجودی دریافت نشد؛ از صفحهٔ موجودی دوباره تلاش کنید.', 'admin-unavailable'),
      );
    const users = panel('حساب‌های کاربران');
    const page = results[1].status === 'fulfilled' ? results[1].value : undefined;
    if (page) {
      const counts = page.counts;
      const list = node('dl', '', 'admin-summary admin-dashboard-metrics');
      for (const [label, value] of counts
        ? ([
            ['کل حساب‌ها', counts.total],
            ['فعال', counts.active],
            ['غیرفعال', counts.inactive],
            ['قفل‌شده', counts.locked],
            ['نشست‌های فعال', counts.activeSessions],
          ] as const)
        : ([['حساب‌های این صفحه', page.accounts.length]] as const)) {
        const cell = node('div');
        cell.append(node('dt', label), node('dd', Number(value).toLocaleString('fa-IR')));
        list.append(cell);
      }
      const metrics = panel('حساب‌ها و نشست‌ها');
      metrics.classList.add('admin-dashboard-kpis');
      metrics.append(list);
      overview.append(metrics);
      const pending = page.accounts.filter((user) => user.enrollmentPending).length;
      if (pending)
        users.append(
          node(
            'p',
            `${pending.toLocaleString('fa-IR')} حساب در فهرست دریافتی منتظر فعال‌سازی مستقل است. تا تعیین و تجهیز متولی امکان ورود ندارند.`,
            'admin-unavailable',
          ),
        );
      const recent = [...page.accounts]
        .filter((u) => u.lastLoginAt)
        .sort((a, b) => b.lastLoginAt!.localeCompare(a.lastLoginAt!))
        .slice(0, 5);
      if (recent.length) {
        users.append(node('h4', 'آخرین ورودها در فهرست دریافتی'));
        const tableWrap = node('div', '', 'admin-dashboard-table-wrap');
        const activity = node('table', '', 'admin-dashboard-activity');
        const header = node('thead');
        const heading = node('tr');
        for (const label of ['کاربر', 'زمان آخرین ورود']) {
          const cell = node('th', label);
          cell.scope = 'col';
          heading.append(cell);
        }
        header.append(heading);
        const rows = node('tbody');
        for (const user of recent) {
          const entry = node('tr'),
            nameCell = node('td'),
            name = node('bdi', user.displayName || user.username);
          name.dir = 'auto';
          nameCell.append(name);
          entry.append(nameCell, node('td', date(user.lastLoginAt)));
          rows.append(entry);
        }
        activity.append(header, rows);
        tableWrap.append(activity);
        users.append(tableWrap);
      }
    } else
      users.append(
        node(
          'p',
          'خلاصهٔ حساب‌ها دریافت نشد. از صفحهٔ کاربران دوباره تلاش کنید.',
          'admin-unavailable',
        ),
      );
    button(users, 'مدیریت کاربران', () => open('users'));
    const backup = panel('پشتیبان‌گیری و توجه‌های لازم');
    backup.append(
      node('p', health?.backup.message ?? 'وضعیت پشتیبان‌گیری دریافت نشد.', 'admin-unavailable'),
    );
    button(backup, 'راهنمای نگهداری', () => open('maintenance'));
    overview.append(application, backup, users, boundary);
    body.replaceChildren(overview);
  }
  async function users() {
    const attempt = generation;
    const filter = node('form', '', 'admin-filters');
    const searchLabel = node('label', 'جست‌وجوی کاربر'),
      search = node('input');
    search.id = 'admin-user-search';
    search.type = 'search';
    search.maxLength = 100;
    search.value = directory.search;
    searchLabel.append(search);
    const stateLabel = node('label', 'وضعیت حساب'),
      state = node('select');
    state.id = 'admin-user-filter';
    for (const [key, label] of Object.entries({
      all: 'همهٔ حساب‌ها',
      active: 'فعال',
      inactive: 'غیرفعال',
      locked: 'قفل‌شده',
    })) {
      const option = node('option', label);
      option.value = key;
      state.append(option);
    }
    stateLabel.append(state);
    state.value = directory.state;
    const submit = node('button', 'جست‌وجو');
    submit.type = 'submit';
    const reset = button(
      filter,
      'پاک کردن فیلترها',
      () => {
        search.value = '';
        state.value = 'all';
        directory = { search: '', state: 'all', after: undefined, previous: [] };
        void fetchPage();
      },
      'admin-filter-reset',
    );
    filter.prepend(searchLabel, stateLabel, submit);
    const list = node('div');
    body.replaceChildren(filter, list);
    let cursor: string | undefined,
      request = 0;
    const fetchPage = async (afterId?: string) => {
      const serial = ++request;
      submit.disabled = true;
      reset.disabled = true;
      list.textContent = 'در حال دریافت کاربران…';
      try {
        const data = await d.api<UserPage>(
          '/identity/account-list',
          { search: search.value, status: state.value, ...(afterId ? { afterId } : {}) },
          controller.signal,
        );
        if (!current(attempt) || serial !== request) return;
        cursor = data.nextAfterId;
        list.replaceChildren();
        list.append(
          node(
            'p',
            `نمایش ${data.accounts.length.toLocaleString('fa-IR')} حساب کاربری${cursor ? '؛ نتایج بیشتری وجود دارد.' : ''}`,
            'admin-stamp',
          ),
        );
        const table = node('table');
        table.className = 'admin-table';
        table.append(node('caption', 'کاربران سامانه — برای جزئیات نام کاربر را انتخاب کنید'));
        const head = node('thead'),
          tr = node('tr');
        for (const title of ['کاربر', 'وضعیت', 'آخرین ورود', 'نشست فعال', 'امنیت ورود', 'جزئیات']) {
          const th = node('th', title);
          th.scope = 'col';
          tr.append(th);
        }
        head.append(tr);
        const rows = node('tbody');
        for (const user of data.accounts) {
          const row = node('tr'),
            name = node('td');
          const userButton = button(name, '', () => {
            selectedUsername = user.username;
            open('user-detail');
          });
          const primary = node('bdi', user.displayName || user.username);
          primary.dir = 'auto';
          userButton.append(primary);
          const identifier = node('bdi', user.username);
          identifier.dir = 'auto';
          if (user.displayName && user.displayName !== user.username) name.append(identifier);
          if (user.accountId === d.accountId()) name.append(node('span', 'حساب شما', 'admin-own'));
          const action = node('td');
          button(action, 'مشاهده جزئیات', () => {
            selectedUsername = user.username;
            open('user-detail');
          });
          const accountState = node('td');
          accountState.append(
            node(
              'span',
              user.enabled ? 'فعال' : 'غیرفعال',
              user.enabled ? 'admin-status-good' : 'admin-status-neutral',
            ),
          );
          if (user.locked) accountState.append(node('span', 'قفل‌شده', 'admin-status-warning'));
          if (user.enrollmentPending)
            accountState.append(node('span', 'در انتظار فعال‌سازی', 'admin-status-warning'));
          row.append(
            name,
            accountState,
            node('td', date(user.lastLoginAt)),
            node('td', user.activeSessions.toLocaleString('fa-IR')),
            node('td', user.passwordChangeRequired ? 'تغییر رمز الزامی' : 'تغییر رمز الزامی نیست'),
            action,
          );
          rows.append(row);
        }
        table.append(head, rows);
        const wrap = node('div', '', 'admin-table-wrap');
        wrap.append(table);
        list.append(wrap);
        if (!data.accounts.length)
          list.append(
            node('p', 'کاربری با این جست‌وجو پیدا نشد. فیلتر را تغییر دهید یا حساب جدید بسازید.'),
          );
        if (directory.previous.length)
          button(list, 'صفحهٔ قبل کاربران', () => {
            directory.after = directory.previous.pop();
            void fetchPage(directory.after);
          });
        if (cursor)
          button(list, 'صفحهٔ بعد کاربران', () => {
            directory.previous.push(directory.after);
            directory.after = cursor;
            void fetchPage(cursor);
          });
      } catch {
        if (current(attempt) && serial === request)
          list.replaceChildren(
            node('p', 'فهرست کاربران دریافت نشد. دوباره جست‌وجو کنید.', 'admin-unavailable'),
          );
      } finally {
        if (current(attempt) && serial === request) {
          submit.disabled = false;
          reset.disabled = false;
        }
      }
    };
    filter.addEventListener('submit', (event) => {
      event.preventDefault();
      directory = { search: search.value, state: state.value, after: undefined, previous: [] };
      void fetchPage();
    });
    await fetchPage(directory.after);
  }
  function userEditor(mode: 'detail' | 'create') {
    const detail = node('div', '', 'admin-user-detail');
    body.replaceChildren(detail);
    management = createAdministration({
      root: detail,
      canUse: () => d.canUse(),
      currentAccountId: () => d.accountId(),
      api: (path, value, signal) => d.api(path, value, signal),
      changed: () => d.changed(),
      back: () => open('users'),
      viewCreated: (username) => {
        selectedUsername = username;
        open('user-detail');
      },
    });
    management.show(mode, selectedUsername);
    return Promise.resolve();
  }
  async function supervision(module: string) {
    const attempt = generation;
    const [preference, catalog] = await Promise.all([
      d.api<{ supervisionPageSize: number }>('/identity/portal-settings', {}, controller.signal),
      ['production', 'stations', 'execution'].includes(module)
        ? d.api<{ stations: { stationId: string; displayName: string }[] }>(
            '/identity/station-catalog',
            {},
            controller.signal,
          )
        : Promise.resolve({ stations: [] }),
    ]);
    if (!current(attempt)) return;
    const stationNames = Object.fromEntries(
      catalog.stations.map((station) => [station.stationId, station.displayName]),
    );
    pageSize = preference.supervisionPageSize;
    let request = 0,
      cursor: string | undefined;
    const notice = node(
      'p',
      'این صفحه فقط برای نظارت است. هیچ عملیات ثبت، تغییر، تأیید یا حذف در دسترس نیست.',
      'admin-readonly',
    );
    const filter = node('form', '', 'admin-filters'),
      label = node('label', 'جست‌وجو در این بخش'),
      search = node('input');
    search.type = 'search';
    search.maxLength = 100;
    label.append(search);
    const submit = node('button', 'جست‌وجو');
    filter.append(label, submit);
    const result = node('div');
    body.replaceChildren(notice, filter, result);
    const fetchPage = async (afterId?: string) => {
      const serial = ++request;
      submit.disabled = true;
      result.textContent = 'در حال دریافت اطلاعات…';
      try {
        const page = await d.api<SupervisionPage>(
          '/administration/supervision',
          { module, search: search.value, limit: pageSize, ...(afterId ? { afterId } : {}) },
          controller.signal,
        );
        if (!current(attempt) || serial !== request) return;
        cursor = page.data.nextAfterId;
        result.replaceChildren(stamp(page.observation.observedAt));
        const table = node('table', '', 'admin-table');
        table.append(node('caption', page.data.title));
        const head = node('thead'),
          titles = node('tr');
        for (const column of page.data.columns) {
          const th = node('th', column.label);
          th.scope = 'col';
          titles.append(th);
        }
        head.append(titles);
        const rows = node('tbody');
        for (const item of page.data.items) {
          const row = node('tr');
          for (const column of page.data.columns) {
            const cell = node('td');
            const raw = item[column.key];
            const value = node(
              'bdi',
              column.key === 'station' && raw
                ? (stationNames[raw] ?? display(raw, column.key))
                : display(raw, column.key),
            );
            value.dir = 'auto';
            cell.append(value);
            row.append(cell);
          }
          rows.append(row);
        }
        table.append(head, rows);
        const wrap = node('div', '', 'admin-table-wrap');
        wrap.append(table);
        result.append(wrap);
        if (!page.data.items.length)
          result.append(node('p', 'رکوردی برای نمایش در این بخش و جست‌وجو وجود ندارد.'));
        if (cursor) button(result, 'صفحهٔ بعد', () => void fetchPage(cursor));
        if (module === 'invoices' && page.data.items.length) {
          result.append(
            node(
              'p',
              'فایل زیر، فهرست شواهد صورتحساب همین صفحه است. فایل اصل صورتحساب در سامانه نگهداری نشده است.',
            ),
          );
          button(result, 'چاپ شواهد این صفحه', () => window.print());
          button(result, 'دریافت شواهد این صفحه', () => {
            const payload = JSON.stringify(
              {
                title: page.data.title,
                observedAt: page.observation.observedAt,
                items: page.data.items,
              },
              null,
              2,
            );
            const url = URL.createObjectURL(
              new Blob([payload], { type: 'application/json;charset=utf-8' }),
            );
            const link = node('a');
            link.href = url;
            link.download = 'invoice-evidence.json';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          });
        }
      } catch {
        if (current(attempt) && serial === request)
          result.replaceChildren(
            node('p', 'اطلاعات این بخش دریافت نشد. دوباره جست‌وجو کنید.', 'admin-unavailable'),
          );
      } finally {
        if (current(attempt) && serial === request) submit.disabled = false;
      }
    };
    filter.addEventListener('submit', (event) => {
      event.preventDefault();
      void fetchPage();
    });
    await fetchPage();
  }
  async function maintenance() {
    const attempt = generation,
      value = await d.api<Status>('/administration/status', undefined, controller.signal);
    if (!current(attempt)) return;
    const application = panel('سلامت و نسخهٔ برنامه');
    application.append(
      node(
        'p',
        value.application.status === 'ready'
          ? 'برنامه و پایگاه اطلاعات پاسخ می‌دهند.'
          : 'سلامت برنامه قابل تأیید نیست.',
      ),
      node('p', `نسخه: ${value.application.version}`),
      stamp(value.observedAt),
    );
    const backup = panel('پشتیبان‌گیری');
    backup.id = 'admin-backup-state';
    backup.append(
      node('p', value.backup.message, 'admin-unavailable'),
      node(
        'p',
        'تاریخچه، اجرای دستی، زمان‌بندی و هشدار خرابی تا اتصال سازوکار ایمن پشتیبان‌گیری در دسترس نیست. وضعیت نامشخص به معنی وجود نسخهٔ پشتیبان معتبر نیست.',
      ),
    );
    const recovery = panel(
      'بازیابی اطلاعات',
      'بازیابی از این صفحه اجرا نمی‌شود. مسئول مجاز باید نسخهٔ معتبر، مقصد بازیابی و مجوز اجرا را در رویهٔ کنترل‌شده تأیید کند. برای پیگیری، زمان مشاهده و بخش آسیب‌دیده را به مسئول پشتیبانی بدهید. رمز یا اطلاعات محرمانه ارسال نکنید.',
    );
    const settings = panel(
      'تنظیمات عمومی',
      'تعداد ردیف پیش‌فرض در صفحات نظارت را برای مدیران سامانه انتخاب کنید. این تنظیم فقط نمایش فهرست را تغییر می‌دهد.',
    );
    const preferences = await d.api<{ supervisionPageSize: number }>(
      '/identity/portal-settings',
      {},
      controller.signal,
    );
    if (!current(attempt)) return;
    const form = node('form'),
      label = node('label', 'تعداد ردیف در هر صفحه'),
      size = node('select');
    size.id = 'admin-page-size';
    for (const count of [10, 20, 30, 50]) {
      const option = node('option', count.toLocaleString('fa-IR'));
      option.value = String(count);
      size.append(option);
    }
    size.value = String(preferences.supervisionPageSize);
    label.append(size);
    const save = node('button', 'ذخیرهٔ تنظیم نمایش');
    save.id = 'admin-settings-save';
    form.append(label, save);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      save.disabled = true;
      void d
        .api<{ supervisionPageSize: number }>(
          '/identity/portal-settings',
          { supervisionPageSize: Number(size.value) },
          controller.signal,
        )
        .then(
          (result) => {
            if (!current(attempt)) return;
            pageSize = result.supervisionPageSize;
            status.textContent =
              'تنظیم نمایش ذخیره شد. در ورود بعدی به فهرست‌های نظارت اعمال می‌شود.';
          },
          () => {
            if (current(attempt))
              status.textContent =
                'ذخیرهٔ تنظیم تأیید نشد. صفحه را تازه‌سازی و مقدار ثبت‌شده را بررسی کنید.';
          },
        )
        .finally(() => {
          if (current(attempt)) save.disabled = false;
        });
    });
    settings.append(form);
    body.replaceChildren(application, backup, recovery, settings);
  }
  async function genealogyPage() {
    const attempt = generation;
    let serial = 0,
      scopes: TraceScope[] = [];
    const notice = node(
      'p',
      'کاوش فقط‌خواندنیِ پیوندهای واقعی مواد، تولید و ارسال؛ ابتدا مشتری را انتخاب کنید.',
      'admin-readonly',
    );
    const searchForm = node('form', '', 'admin-filters'),
      label = node('label', 'جست‌وجوی مشتری با نام یا کد'),
      search = node('input');
    search.type = 'search';
    search.maxLength = 100;
    label.append(search);
    const submit = node('button', 'جست‌وجوی مشتری');
    searchForm.append(label, submit);
    const note = node('p'),
      root = node('div');
    root.id = 'admin-genealogy';
    body.replaceChildren(notice, searchForm, note, root);
    const find = async () => {
      const request = ++serial;
      submit.disabled = true;
      try {
        const page = await d.api<SupervisionPage>(
          '/administration/supervision',
          { module: 'customers', search: search.value, limit: 50 },
          controller.signal,
        );
        if (!current(attempt) || request !== serial) return;
        scopes = page.data.items.map((item) => ({
          customerId: item.id!,
          label: item.name ?? 'مشتری',
        }));
        note.textContent = page.data.nextAfterId
          ? '۵۰ مشتری نخست؛ برای یافتن مشتری، جست‌وجو را دقیق‌تر کنید.'
          : scopes.length
            ? 'مشتری را از فهرست کاوش انتخاب کنید.'
            : 'مشتری‌ای با این جست‌وجو پیدا نشد.';
        genealogyView?.clear();
        genealogyView = createGenealogy({
          root,
          canUse: () => current(attempt),
          scopes: () => scopes,
          api: <T>(path: string, customerId: string, signal: AbortSignal) => {
            const match = /^\/genealogy\/(forward|backward)\/([a-z_]+)\/([0-9a-f-]{36})$/u.exec(
              path,
            );
            if (!match) return Promise.reject(new Error('Invalid trace reference'));
            return d.api<T>(
              '/administration/trace',
              {
                customerId,
                direction: match[1] === 'forward' ? 'TraceForward' : 'TraceBackward',
                kind: match[2]!.toUpperCase(),
                id: match[3],
              },
              signal,
            );
          },
        });
        genealogyView.show();
      } catch {
        if (current(attempt) && request === serial)
          note.textContent = 'فهرست مشتریان دریافت نشد؛ دوباره جست‌وجو کنید.';
      } finally {
        if (current(attempt) && request === serial) submit.disabled = false;
      }
    };
    searchForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void find();
    });
    await find();
  }
  function open(key: string) {
    if (!d.canUse() || (management && !management.requestLeave())) return;
    generation++;
    controller.abort();
    controller = new AbortController();
    management?.clear();
    management = undefined;
    genealogyView?.clear();
    genealogyView = undefined;
    active = key;
    const parentGroup = pageGroups.get(key);
    if (parentGroup) {
      factory.open = true;
      parentGroup.open = true;
    }
    if (key === 'users' || key === 'create-user' || key === 'user-detail') userGroup.open = true;
    for (const [name, b] of buttons)
      b.setAttribute(
        'aria-current',
        String(name === key || (key === 'user-detail' && name === 'users')),
      );
    heading.textContent =
      key === 'dashboard'
        ? 'نمای کلی سامانه'
        : key === 'users'
          ? 'فهرست کاربران'
          : key === 'create-user'
            ? 'ایجاد حساب کاربری'
            : key === 'user-detail'
              ? 'جزئیات کاربر'
              : key === 'station-config'
                ? 'پیکربندی ایستگاه‌های تولید'
                : key === 'maintenance'
                  ? 'وضعیت و نگهداری'
                  : key === 'genealogy'
                    ? 'کاوش ردیابی'
                    : (modules[key] ?? 'نظارت');
    body.replaceChildren();
    heading.tabIndex = -1;
    heading.focus();
    void load(() =>
      key === 'dashboard'
        ? dashboard()
        : key === 'users'
          ? users()
          : key === 'create-user'
            ? userEditor('create')
            : key === 'station-config'
              ? stationConfiguration()
              : key === 'user-detail'
                ? userEditor('detail')
                : key === 'maintenance'
                  ? maintenance()
                  : key === 'genealogy'
                    ? genealogyPage()
                    : supervision(key),
    );
  }
  return {
    show() {
      if (!d.canUse()) return;
      account.querySelector('strong')!.textContent = d.username();
      document.body.classList.add('administrator');
      if (!shell.isConnected) {
        d.root.replaceChildren(shell);
        open(active);
      }
    },
    clear() {
      generation++;
      controller.abort();
      management?.clear();
      management = undefined;
      directory = { search: '', state: 'all', after: undefined, previous: [] };
      selectedUsername = '';
      genealogyView?.clear();
      genealogyView = undefined;
      d.root.replaceChildren();
      document.body.classList.remove('administrator');
    },
    canLeave: () => !busy && (management?.canLeave() ?? true),
  };
}
