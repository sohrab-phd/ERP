import {
  executionCommandBody,
  ExecutionInputError,
  validExecutionBody,
  type ExecutionCommand,
  type ExecutionDependencies,
} from './execution-command.js';
import { planningKg } from './production.js';
import { workflowProgress, workflowStage } from './workflow-progress.js';
import {
  stationReasonNames,
  type StationInstruction,
  type StationBlock,
} from './work-instruction.js';

interface Work {
  operationId: string;
  productionOrderId: string;
  customerId: string;
  customerName?: string;
  description?: string;
  station: string;
  state: string;
  orderState: string;
  predecessorComplete: boolean;
  dispatchAuthorized: boolean;
  instruction?: StationInstruction;
  block?: StationBlock;
  blocked?: boolean;
  inputReady?: boolean;
  pendingClassification?: boolean;
}
interface Operation {
  lastBlocked?: { data: { reason?: string; observations?: string }; occurredAt: string };
  id: string;
  station: string;
  index: number;
  branchId?: string;
  state: string;
  predecessorComplete: boolean;
  dispatchAuthorized: boolean;
  instruction?: StationInstruction;
  block?: StationBlock;
  blocked?: boolean;
  latestEvent?: {
    eventId?: string;
    kind: string;
    data: {
      reason?: string;
      reasonCode?: keyof typeof stationReasonNames;
      started?: boolean;
      observations?: string;
      actuals?: {
        output?: { kg: string; pieces?: string };
        inputs?: { unitId: string; kg: string }[];
        remainder?: { sourceUnitId: string; kg: string }[];
        scrap?: { kg: string }[];
      };
    };
    occurredAt: string;
    operator?: string;
  };
  performer?: { subject: string; displayName?: string };
  startedAt?: string;
  completedAt?: string;
}
interface Detail {
  closure?: { ready: boolean; unresolvedCustody: boolean; missingResults: boolean };
  order: {
    id: string;
    state: string;
    customerId?: string;
    customerName?: string;
    description?: string;
    requestedPieces?: string;
    demandedKg?: string;
    dimensionsMm?: { thickness?: string; width?: string; length?: string };
    branches?: { id: string; name: string; requestedPieces: string }[];
  };
  operations: Operation[];
}
interface Material {
  unitId: string;
  kind: string;
  kg: string;
  remainingAuthorizedKg: string;
  internalCode?: string;
  productCode?: string;
}
interface Activity {
  operationId?: string;
  kind: string;
  occurredAt: string;
  actor: { subject: string; role: string; displayName?: string };
  data?: { reason?: string };
}
interface Page<T> {
  items: T[];
  nextCursor?: string;
}
const defaultLabels: Record<string, string> = {
  PUNCH: 'پانچ',
  GUILLOTINE_1M: 'گیوتین ۱ متر',
  GUILLOTINE_2M: 'گیوتین ۲ متر',
  GUILLOTINE_3M: 'گیوتین ۳ متر',
  GUILLOTINE_6M: 'گیوتین ۶ متر',
  ANGLE_SHEAR: 'قیچی نبشی‌بر',
  PLASMA: 'پلاسما',
  HEAVY_ROLL_OPENER: 'رول‌بازکن سنگین',
  LIGHT_ROLL_HOT: 'رول‌بازکن گرم',
  LIGHT_ROLL_COLD_GALVANIZED: 'رول‌بازکن سرد و گالوانیزه',
  PLANNED: 'آماده انجام',
  IN_PROGRESS: 'در حال انجام',
  COMPLETED: 'انجام‌شده',
  RELEASED: 'آزادشده',
  CLOSED: 'بسته‌شده',
  ENTRY: 'دریافت دستور',
  BEGIN: 'شروع کار',
  CONSUMPTION: 'مصرف واقعی',
  OUTPUT: 'خروجی واقعی',
  RESIDUAL: 'باقیمانده قابل استفاده',
  SCRAP: 'ضایعات',
  BLOCKED: 'گزارش مشکل',
  RESOLVED: 'رفع مانع',
};
const actionNames: Partial<Record<ExecutionCommand, string>> = {
  BeginStationInstruction: 'شروع انجام دستور',
  ConfirmStationInstruction: 'ثبت نتیجه دستور',
  ClassifyStationMaterial: 'تعیین تکلیف مواد',
  BlockStationInstruction: 'ثبت مشکل',
  ResolveStationInstruction: 'رفع مانع',
  CompleteProductionOrder: 'تکمیل سفارش',
  CloseProductionOrder: 'بستن سفارش',
};
class Superseded extends Error {}
export function createExecution(deps: ExecutionDependencies) {
  const root = deps.root;
  const labels: Record<string, string> = { ...defaultLabels };
  let active = false,
    mounted = false,
    sending = false,
    loadingDetail = false,
    dirty = false,
    generation = 0;
  let controller = new AbortController(),
    customerId: string | undefined;
  let selected: Work | undefined, detail: Detail | undefined, operation: Operation | undefined;
  let materials: Material[] = [],
    activity: Activity[] = [];
  let category = 'ready',
    search = '';
  let station = '';
  let heading: HTMLElement, status: HTMLElement, meta: HTMLElement, body: HTMLElement;
  const writes = new Set<HTMLButtonElement>();
  let monitorTimer: number | undefined;
  let passiveRefresh = false;
  function stopMonitor() {
    if (monitorTimer !== undefined) window.clearInterval(monitorTimer);
    monitorTimer = undefined;
  }
  function startMonitor() {
    stopMonitor();
    if (typeof window.setInterval !== 'function') return;
    monitorTimer = window.setInterval(() => {
      if (
        !permitted() ||
        deps.role() !== 'ACT-PLAN' ||
        document.visibilityState !== 'visible' ||
        !detail ||
        !operation ||
        sending ||
        loadingDetail ||
        dirty ||
        passiveRefresh ||
        deps.writeBlocked() ||
        !body.querySelector('#p5b-refresh-detail') ||
        (document.activeElement &&
          root.contains(document.activeElement) &&
          document.activeElement.matches('input,textarea,select,button,summary'))
      )
        return;
      const orderId = detail.order.id,
        operationId = operation.id;
      passiveRefresh = true;
      void loadDetail(orderId, operationId)
        .catch(failed)
        .finally(() => {
          passiveRefresh = false;
        });
    }, 15000);
  }
  const drafts = new Map<string, { input: string; remainder: string }>();
  let outputKg = '',
    outputPieces = '';
  let draftOperationId: string | undefined;
  function resetDraft() {
    drafts.clear();
    outputKg = '';
    outputPieces = '';
    draftOperationId = undefined;
  }
  function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
  }
  const permitted = () => active && deps.canUse();
  function note(text: string, error = false) {
    status.textContent = text;
    status.dataset.kind = error ? 'error' : 'success';
    if (error) status.focus();
  }
  function failed(error: unknown) {
    if (!(error instanceof Superseded) && permitted())
      note(error instanceof ExecutionInputError ? error.message : deps.error(error), true);
  }
  function exact(value: string) {
    const el = node('bdi', value);
    el.dir = 'ltr';
    return el;
  }
  function time(value: string) {
    return new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  }
  function technical(title: string, value: string) {
    const d = node('details');
    d.className = 'mes-technical';
    d.append(node('summary', title), exact(value));
    return d;
  }
  function line(parent: HTMLElement, title: string, value: string) {
    const p = node('p', title + ' · ');
    p.append(exact(value));
    parent.append(p);
  }
  function operationStatus(
    row: Pick<
      Work,
      | 'state'
      | 'block'
      | 'blocked'
      | 'instruction'
      | 'predecessorComplete'
      | 'inputReady'
      | 'pendingClassification'
      | 'dispatchAuthorized'
    >,
  ) {
    if (row.pendingClassification) return 'در انتظار تفکیک مدیر تولید';
    if (row.blocked || row.block) return 'نیازمند بررسی';
    if (row.state === 'IN_PROGRESS' && !row.dispatchAuthorized)
      return 'در انتظار اجازه ادامه مدیر تولید';
    if (row.state === 'PLANNED') {
      if (!row.instruction) return 'در انتظار دستور کار';
      if (!row.predecessorComplete) return 'در انتظار ایستگاه پیشین';
      if (!row.dispatchAuthorized) return 'در انتظار اعزام مدیر تولید';
      if (row.inputReady === false) return 'در انتظار مادهٔ مجاز';
      return 'در انتظار شروع';
    }
    return labels[row.state] ?? row.state;
  }
  function button(text: string, id: string, work: () => void | Promise<void>, write = false) {
    const el = node('button', text);
    el.id = id;
    el.type = 'button';
    el.dataset.write = String(write);
    if (write) writes.add(el);
    // Read/navigation controls created during the post-command refresh must
    // remain usable after the refresh; their handler already fences sending.
    el.disabled = write && (sending || deps.writeBlocked());
    el.addEventListener('click', () => {
      if (root.contains(el) && !el.disabled && permitted() && !sending && !loadingDetail)
        void Promise.resolve().then(work).catch(failed);
    });
    return el;
  }
  function fence() {
    generation++;
    loadingDetail = false;
    controller.abort();
    controller = new AbortController();
  }
  function leave() {
    if (sending) return false;
    if (dirty && !window.confirm('اطلاعات ثبت‌نشده کنار گذاشته شوند؟')) return false;
    dirty = false;
    resetDraft();
    return true;
  }
  function mount() {
    mounted = true;
    root.className = 'execution-workspace mes-workspace';
    root.replaceChildren();
    heading = node('h2');
    heading.tabIndex = -1;
    status = node('p');
    status.id = 'p5b-status';
    status.tabIndex = -1;
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    meta = node('details');
    meta.className = 'mes-observed';
    body = node('div');
    body.id = 'p5b-workspace';
    root.append(heading, status, meta, body);
  }
  async function read<T>(route: string, request: object, scope = customerId): Promise<T> {
    const stamp = generation;
    if (!passiveRefresh) note('در حال دریافت اطلاعات…');
    let reply: { data: T; observation: { snapshotAt: string } };
    try {
      reply = await deps.api<{ data: T; observation: { snapshotAt: string } }>(
        '/production-execution/v1/' + route,
        request,
        route === 'work/query' || route === 'current-station' ? undefined : scope,
        controller.signal,
      );
    } catch (error) {
      if (!permitted() || stamp !== generation) throw new Superseded();
      throw error;
    }
    if (!permitted() || stamp !== generation) throw new Superseded();
    meta.replaceChildren(
      node('summary', 'آخرین مشاهده · ' + time(reply.observation.snapshotAt)),
      exact(reply.observation.snapshotAt),
    );
    if (status.textContent === 'در حال دریافت اطلاعات…') note('');
    return reply.data;
  }
  function frame(title: string) {
    heading.textContent = title;
    body.replaceChildren();
    const back = button('بازگشت به کارتابل', 'p5b-back', () => queue());
    back.className = 'secondary';
    body.append(back);
    if (!passiveRefresh) heading.focus();
  }
  async function queue(cursor?: string) {
    if (!cursor) {
      if (!leave()) return;
      fence();
      selected = undefined;
      operation = undefined;
      detail = undefined;
    }
    heading.textContent =
      deps.role() === 'ACT-PLAN' ? 'پایش اجرای تولید' : 'کارتابل عملیات ایستگاه';
    body.replaceChildren();
    const catalogGeneration = generation;
    const catalog = await deps.api<{
      stations: { stationId: string; displayName: string; active: boolean }[];
    }>('/identity/station-catalog', {}, undefined, controller.signal);
    if (!permitted() || catalogGeneration !== generation) throw new Superseded();
    for (const row of catalog.stations) labels[row.stationId] = row.displayName;
    if (deps.role() === 'ACT-OP') {
      const current = await read<{
        station?: string;
        displayName?: string;
      }>('current-station', {}, undefined);
      station = current.station ?? '';
      if (!station) {
        body.append(node('p', 'ایستگاه کاری برای شما تعیین نشده است. با مدیر تولید تماس بگیرید.'));
        body.append(button('تازه‌سازی ایستگاه کاری', 'p5b-refresh-assignment', () => queue()));
        return;
      }
      body.append(
        node('strong', 'ایستگاه کاری: ' + (current.displayName ?? labels[station] ?? station)),
      );
    }
    const tabs = node('nav');
    tabs.className = 'actions mes-tabs';
    for (const [id, text] of [
      ['ready', 'آماده انجام'],
      ['active', 'در حال انجام'],
      ['blocked', 'نیازمند بررسی'],
      ['waiting', 'منتظر مواد یا پیش‌نیاز'],
      ['done', 'انجام‌شده'],
    ]) {
      const tab = button(text!, 'p5b-tab-' + id, () => {
        category = id!;
        return queue();
      });
      if (category === id) tab.setAttribute('aria-current', 'page');
      else tab.className = 'secondary';
      tabs.append(tab);
    }
    const form = node('form');
    form.className = 'mes-filters';
    const label = node('label', 'جست‌وجو در همین صفحه');
    const query = node('input');
    query.type = 'search';
    query.id = 'p5b-search';
    query.value = search;
    label.append(query);
    const refresh = node('button', 'تازه‌سازی');
    refresh.type = 'submit';
    refresh.id = 'p5b-refresh-work';
    refresh.className = 'secondary';
    form.append(label, refresh);
    const assigned = catalog.stations.filter((row) => row.active).map((row) => row.stationId);
    if (deps.role() === 'ACT-PLAN' && station && !assigned.includes(station)) station = '';
    if (deps.role() === 'ACT-PLAN' && assigned.length > 1) {
      const filterLabel = node('label', 'ایستگاه مجاز'),
        filter = node('select');
      filter.id = 'p5b-station-filter';
      const all = node('option', 'همهٔ ایستگاه‌های مجاز');
      all.value = '';
      filter.append(all);
      for (const key of assigned) {
        const option = node('option', labels[key] ?? key);
        option.value = key;
        filter.append(option);
      }
      filter.value = station;
      filterLabel.append(filter);
      form.prepend(filterLabel);
      filter.addEventListener('change', () => {
        station = filter.value;
        void queue().catch(failed);
      });
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      search = query.value.trim();
      void queue().catch(failed);
    });
    body.append(tabs, form);
    const result = await read<Page<Work>>(
      'work/query',
      {
        limit: 25,
        filters: { view: category.toUpperCase(), ...(station ? { station } : {}) },
        ...(cursor ? { cursor } : {}),
      },
      undefined,
    );
    const rows = result.items.filter((row) => {
      if (
        search &&
        !(
          (row.customerName ?? '') +
          ' ' +
          (row.instruction?.description ?? '') +
          ' ' +
          (labels[row.station] ?? row.station)
        ).includes(search)
      )
        return false;
      if (category === 'done') return row.state === 'COMPLETED';
      if (category === 'blocked') return !!row.block || row.blocked;
      if (category === 'waiting')
        return (
          !row.instruction ||
          !row.predecessorComplete ||
          !row.dispatchAuthorized ||
          row.inputReady === false
        );
      if (category === 'active')
        return row.state === 'IN_PROGRESS' && row.dispatchAuthorized && !row.block && !row.blocked;
      return (
        row.state === 'PLANNED' &&
        !!row.instruction &&
        !row.block &&
        !row.blocked &&
        row.predecessorComplete &&
        row.dispatchAuthorized &&
        row.inputReady !== false
      );
    });
    if (!rows.length) body.append(node('p', 'دستوری در این صفحه و وضعیت یافت نشد.'));
    for (const row of rows) {
      const card = node('article');
      card.className = 'mes-task';
      card.append(
        node(
          'h3',
          (labels[row.station] ?? row.station) + ' · ' + (row.customerName ?? 'سفارش مشتری'),
        ),
        node('p', row.instruction?.description ?? 'اطلاعات دستور باید در برنامه‌ریزی تکمیل شود.'),
        node('p', row.description ?? ''),
        exact('OP-' + row.productionOrderId.slice(0, 8).toUpperCase()),
        node('span', operationStatus(row)),
        button('مشاهده دستور', 'p5b-work-' + row.operationId, async () => {
          if (!leave()) return;
          fence();
          if (deps.customerChanged(row.customerId) === false) return;
          customerId = row.customerId;
          selected = row;
          await loadDetail(row.productionOrderId, row.operationId);
        }),
      );
      body.append(card);
    }
    if (result.nextCursor)
      body.append(button('صفحهٔ بعد', 'p5b-more-work', () => queue(result.nextCursor)));
  }
  async function loadDetail(orderId: string, opId?: string) {
    fence();
    const stamp = generation;
    loadingDetail = true;
    update();
    try {
      const query = { productionOrderId: orderId, ...(opId ? { operationId: opId } : {}) };
      const nextDetail = await read<Detail>('work/detail', query);
      const nextOperation =
        nextDetail.operations.find((row) => row.id === opId) ?? nextDetail.operations[0];
      if (!nextOperation) throw new Error('Operation unavailable');
      for (const op of nextDetail.operations)
        if (op.blocked && op.latestEvent?.data.reason && op.latestEvent.data.reasonCode)
          op.block = {
            reason: op.latestEvent.data.reason,
            reasonCode: op.latestEvent.data.reasonCode,
            started: op.latestEvent.data.started ?? false,
            occurredAt: op.latestEvent.occurredAt,
            actor: { issuer: '', subject: op.latestEvent.operator ?? '', role: 'ACT-OP' },
          };
      const [sources, history] = await Promise.all([
        read<Page<Material>>('materials/query', { ...query, limit: 25 }),
        read<Page<Activity>>(
          'activity/query',
          deps.role() === 'ACT-PLAN'
            ? { productionOrderId: orderId, limit: 100 }
            : { ...query, limit: 25 },
        ),
      ]);
      detail = nextDetail;
      operation = nextOperation;
      materials = sources.items;
      activity = history.items;
      renderDetail();
      note('');
    } finally {
      if (stamp === generation) loadingDetail = false;
      update();
    }
  }
  function renderDetail() {
    if (!detail || !operation) return;
    const op = operation,
      instruction = op.instruction;
    frame(
      deps.role() === 'ACT-PLAN'
        ? 'پایش دستور ایستگاه'
        : 'دستور ' + (labels[op.station] ?? op.station),
    );
    const summary = node('div');
    summary.id = 'p5b-detail';
    summary.tabIndex = -1;
    summary.className = 'mes-status';
    summary.append(
      node(
        'strong',
        op.latestEvent?.kind === 'RESULT_REPORTED'
          ? 'در انتظار تعیین تکلیف مدیر تولید'
          : operationStatus(op),
      ),
      node('span', detail.order.customerName ?? selected?.customerName ?? 'سفارش مشتری'),
      technical('ارجاع فنی دستور', op.id),
    );
    body.append(summary);
    const operatorActions = node('div');
    operatorActions.className = 'mes-actions';
    if (deps.role() === 'ACT-OP') {
      const complete = op.state === 'COMPLETED';
      body.append(
        workflowProgress('مراحل انجام دستور ایستگاه', [
          {
            label: 'دستور',
            state:
              complete || op.state === 'IN_PROGRESS'
                ? 'completed'
                : op.block
                  ? 'blocked'
                  : 'current',
          },
          {
            label: 'اجرا',
            state: complete
              ? 'completed'
              : op.state === 'IN_PROGRESS'
                ? op.block
                  ? 'blocked'
                  : 'current'
                : 'upcoming',
          },
          { label: 'ثبت نتیجه', state: complete ? 'completed' : 'upcoming' },
          { label: 'تکمیل', state: complete ? 'completed' : 'upcoming' },
        ]),
      );
      if (materials.length)
        line(
          summary,
          'مادهٔ تعیین‌شده',
          materials.map((row) => row.internalCode ?? row.kind).join('، '),
        );
      body.append(operatorActions);
    }
    if (deps.role() === 'ACT-PLAN')
      summary.append(
        node('span', 'وضعیت سفارش · ' + (labels[detail.order.state] ?? detail.order.state)),
      );
    if (detail.order.description) body.append(node('p', detail.order.description));
    line(summary, 'پیگیری تولید', 'OP-' + detail.order.id.slice(0, 8).toUpperCase());
    if (detail.order.requestedPieces) line(summary, 'تعداد سفارش', detail.order.requestedPieces);
    else if (detail.order.demandedKg)
      line(summary, 'وزن درخواست مشتری (کیلوگرم)', detail.order.demandedKg);
    if (!instruction)
      body.append(
        node(
          'p',
          op.state === 'COMPLETED'
            ? 'این عملیات در نسخهٔ قبلی تکمیل شده است؛ سابقهٔ معتبر آن حفظ می‌شود و دستور جدیدی برای آن ساخته نمی‌شود.'
            : 'دستور این سابقه هنوز توسط برنامه‌ریزی تکمیل نشده است. تاریخچهٔ اجرا حفظ شده است.',
        ),
      );
    else {
      const info = node('details');
      info.open = deps.role() === 'ACT-OP';
      info.className = 'mes-instruction';
      info.append(node('summary', instruction.description));
      const specs = node('div');
      specs.className = 'mes-specs';
      info.append(specs);
      if (instruction.notes) specs.append(node('p', instruction.notes));
      if (instruction.output) {
        const out = instruction.output;
        specs.append(
          node('h4', 'نتیجهٔ مورد انتظار'),
          node('p', out.description),
          node('p', out.kind),
        );
        if (out.pieces) line(specs, 'تعداد', out.pieces);
        for (const [label, value] of [
          ['ضخامت (mm)', out.dimensionsMm?.thickness],
          ['عرض (mm)', out.dimensionsMm?.width],
          ['طول (mm)', out.dimensionsMm?.length],
        ])
          if (value) line(specs, label!, value);
      } else specs.append(node('p', 'این دستور هویت ماده را تغییر نمی‌دهد.'));
      if (instruction.maxInputKg) line(specs, 'سقف مصرف مجاز (kg)', instruction.maxInputKg);
      specs.append(node('small', 'نسخهٔ دستور ' + instruction.revision));
      body.append(info);
    }
    const input = node('section');
    input.className = 'mes-materials';
    input.append(node('h3', deps.role() === 'ACT-PLAN' ? 'مواد در گردش سفارش' : 'مواد تعیین‌شده'));
    for (const material of materials) {
      const row = node('article');
      row.append(
        node('strong', material.internalCode ?? material.kind),
        technical('ارجاع فنی ماده', material.unitId),
      );
      if (material.productCode) line(row, 'کد محصول', material.productCode);
      line(row, 'وزن فیزیکی (kg)', material.kg);
      if (instruction?.mode === 'TRANSFORM')
        line(row, 'حد قابل مصرف (kg)', material.remainingAuthorizedKg);
      input.append(row);
    }
    if (!materials.length)
      input.append(
        node(
          'p',
          op.state === 'COMPLETED'
            ? 'مواد در گردش این عملیات تعیین‌تکلیف شده است.'
            : 'مادهٔ مجاز این دستور هنوز در دسترس نیست.',
        ),
      );
    body.append(input);
    if (op.block)
      body.append(node('h3', stationReasonNames[op.block.reasonCode]), node('p', op.block.reason));
    if (op.latestEvent?.kind === 'RESOLVED' && op.latestEvent.data.reason)
      body.append(node('p', op.latestEvent.data.reason));
    if (op.latestEvent?.data.observations)
      body.append(node('h4', 'مشاهدات کار انجام‌شده'), node('p', op.latestEvent.data.observations));
    if (op.lastBlocked && op.latestEvent?.kind !== 'BLOCKED') {
      const previous = node('details');
      previous.className = 'mes-history';
      previous.append(node('summary', 'آخرین گزارش توقف · ' + time(op.lastBlocked.occurredAt)));
      if (op.lastBlocked.data.reason) previous.append(node('p', op.lastBlocked.data.reason));
      if (op.lastBlocked.data.observations)
        previous.append(node('p', op.lastBlocked.data.observations));
      body.append(previous);
    }
    if (op.latestEvent?.kind === 'RESULT' || op.latestEvent?.kind === 'RESULT_REPORTED') {
      const actual = op.latestEvent.data.actuals;
      if (actual?.output) {
        const result = node('section');
        result.className = 'mes-instruction';
        result.append(node('h3', 'نتیجهٔ ثبت‌شده'));
        line(result, 'خروجی واقعی (کیلوگرم)', actual.output.kg);
        if (actual.output.pieces) line(result, 'تعداد قطعات واقعی', actual.output.pieces);
        for (const [key, title] of [
          ['inputs', 'مصرف واقعی'],
          [
            'remainder',
            op.latestEvent.kind === 'RESULT_REPORTED' ? 'باقیمانده تفکیک‌نشده' : 'باقیمانده جداشده',
          ],
          ['scrap', 'ضایعات'],
        ] as const)
          for (const row of actual[key] ?? []) line(result, title + ' (کیلوگرم)', row.kg);
        body.append(result);
      }
      if (op.latestEvent.kind === 'RESULT_REPORTED') {
        if (deps.role() === 'ACT-PLAN') classificationForm(op);
        else body.append(node('p', 'نتیجه ثبت شد و در انتظار تعیین تکلیف مدیر تولید است.'));
      }
    }
    if (deps.role() === 'ACT-OP') {
      const enabled =
        instruction &&
        !op.block &&
        op.predecessorComplete &&
        op.dispatchAuthorized &&
        materials.length > 0 &&
        ['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(detail.order.state);
      if (!op.predecessorComplete) body.append(node('p', 'تکمیل معتبر ایستگاه پیشین لازم است.'));
      else if (!op.dispatchAuthorized)
        body.append(node('p', 'اعزام مدیر تولید برای این کار لازم است.'));
      if (op.state === 'PLANNED' && enabled)
        operatorActions.append(
          button(
            'شروع انجام دستور',
            'p5b-begin',
            () => send('BeginStationInstruction', { revision: instruction.revision }),
            true,
          ),
        );
      if (op.state === 'IN_PROGRESS' && enabled && op.latestEvent?.kind !== 'RESULT_REPORTED')
        operatorActions.append(
          button(
            instruction.mode === 'PROCESS' ? 'تأیید انجام دستور' : 'ثبت نتیجه دستور',
            'p5b-result',
            () =>
              instruction.mode === 'PROCESS'
                ? send('ConfirmStationInstruction', { revision: instruction.revision })
                : resultForm(),
            true,
          ),
        );
      if (
        instruction &&
        op.state !== 'COMPLETED' &&
        !op.block &&
        op.dispatchAuthorized &&
        op.latestEvent?.kind !== 'RESULT_REPORTED'
      ) {
        const reject = button(
          op.state === 'PLANNED' ? 'رد دستور' : 'اعلام عدم امکان تکمیل',
          'p5b-block',
          () => blockForm(),
          true,
        );
        reject.className = 'secondary';
        operatorActions.append(reject);
      }
      if (op.state === 'COMPLETED')
        operatorActions.append(
          node(
            'p',
            'تکمیل کار به مدیر تولید گزارش شد. کار بعدی پس از اعزام مدیر و بررسی پیش‌نیازها در دسترس خواهد بود.',
          ),
        );
    } else {
      if (op.block && instruction) resolutionForm();
      body.append(
        node(
          'p',
          'ایستگاه‌های تکمیل‌شده ' +
            detail.operations.filter((row) => row.state === 'COMPLETED').length +
            ' از ' +
            detail.operations.length,
        ),
      );
      const route = node('ol');
      route.className = 'mes-route-monitor';
      const branchLists = new Map<string, HTMLElement>();
      for (const row of detail.operations) {
        const branch = detail.order.branches?.find((branch) => branch.id === row.branchId);
        if (branch && !branchLists.has(branch.id)) {
          const group = node('li');
          group.className = 'production-branch';
          group.append(node('h3', branch.name + ' · ' + branch.requestedPieces + ' قطعه'));
          const branchRoute = node('ol');
          branchRoute.className = 'mes-branch-route';
          group.append(branchRoute);
          route.append(group);
          branchLists.set(branch.id, branchRoute);
        }
        const events = activity.filter((event) => event.operationId === row.id);
        const begin = events.find((event) =>
          ['BeginStationInstruction', 'StartProductionOperation'].includes(event.kind),
        );
        const completed = events.find((event) =>
          ['ConfirmStationInstruction', 'CompleteProductionOperation'].includes(event.kind),
        );
        const li = node('li', (labels[row.station] ?? row.station) + ' · ' + operationStatus(row));
        workflowStage(
          li,
          row.state === 'COMPLETED'
            ? 'completed'
            : row.blocked
              ? 'blocked'
              : row.state === 'IN_PROGRESS' || (row.predecessorComplete && row.dispatchAuthorized)
                ? 'current'
                : 'upcoming',
        );
        if (row.performer?.displayName) li.append(node('p', row.performer.displayName));
        else if (row.performer?.subject)
          li.append(technical('کاربر اجراکننده', row.performer.subject));
        if (row.startedAt) li.append(node('small', time(row.startedAt)));
        if (row.completedAt) li.append(node('small', time(row.completedAt)));
        if (begin)
          li.append(
            node(
              'p',
              'شروع · ' +
                time(begin.occurredAt) +
                ' · ' +
                (begin.actor.displayName ?? 'کاربر مجاز'),
            ),
          );
        if (completed)
          li.append(
            node(
              'p',
              'انجام‌دهنده · ' +
                (completed.actor.displayName ?? 'کاربر مجاز') +
                ' · ' +
                time(completed.occurredAt),
            ),
          );
        else if (row.latestEvent?.kind === 'RESULT')
          li.append(
            node(
              'p',
              'انجام‌دهنده · ' +
                (row.latestEvent.operator ?? 'کاربر مجاز') +
                ' · ' +
                time(row.latestEvent.occurredAt),
            ),
          );
        li.append(
          button('مشاهده ایستگاه', 'p5b-operation-' + row.id, () =>
            loadDetail(detail!.order.id, row.id),
          ),
        );
        (branch ? branchLists.get(branch.id)! : route).append(li);
      }
      body.append(route);
      if (materials.some((row) => planningKg(row.kg)))
        body.append(
          node(
            'p',
            'مواد در گردش هنوز در اختیار تولید است. تکمیل و بستن سفارش پس از تعیین تکلیف مواد و نتیجهٔ نهایی امکان‌پذیر است.',
          ),
        );
      if (detail.order.state === 'COMPLETED' && detail.closure?.ready)
        body.append(
          button(
            'بازبینی بستن سفارش',
            'p5b-close',
            () => review('CloseProductionOrder', detail!.order.id, {}),
            true,
          ),
        );
      else if (
        detail.closure?.ready &&
        ['IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(detail.order.state) &&
        detail.operations.length &&
        detail.operations.every((row) => row.state === 'COMPLETED')
      )
        body.append(
          button(
            'بازبینی تکمیل سفارش',
            'p5b-complete-order',
            () => review('CompleteProductionOrder', detail!.order.id, {}),
            true,
          ),
        );
    }
    const refresh = button('تازه‌سازی وضعیت', 'p5b-refresh-detail', () => {
      if (!leave()) return;
      return loadDetail(detail!.order.id, op.id);
    });
    refresh.className = 'secondary';
    body.append(refresh);
    const history = node('details');
    history.className = 'mes-history';
    history.append(node('summary', 'سابقهٔ دستور'));
    const list = node('ol');
    for (const event of activity) {
      const li = node(
        'li',
        (labels[event.kind] ?? 'رویداد عملیاتی') + ' · ' + time(event.occurredAt),
      );
      if (event.data?.reason) li.append(node('p', event.data.reason));
      if (deps.role() === 'ACT-PLAN') li.append(technical('کاربر ثبت‌کننده', event.actor.subject));
      list.append(li);
    }
    history.append(list);
    body.append(history);
    if (!passiveRefresh) summary.focus();
    update();
  }
  function field(parent: HTMLElement, text: string, id: string, value = '') {
    const label = node('label', text),
      el = node('input');
    el.id = id;
    el.name = id;
    el.value = value;
    el.dir = 'ltr';
    el.inputMode = 'numeric';
    label.append(el);
    parent.append(label);
    return el;
  }
  function invalid(el: HTMLElement, text: string) {
    el.setAttribute('aria-invalid', 'true');
    const message = node('p', text);
    message.className = 'mes-field-error';
    message.id = el.id + '-error';
    el.setAttribute('aria-describedby', message.id);
    el.after(message);
    note(text, true);
    el.focus();
    el.scrollIntoView?.({ block: 'center' });
  }
  function classificationForm(op: Operation) {
    const event = op.latestEvent;
    const actual = event?.data.actuals;
    if (!op.instruction || !event?.eventId || !actual?.output) return;
    const reportId = event.eventId;
    const form = node('form');
    form.className = 'mes-result-form';
    form.noValidate = true;
    form.append(node('h3', 'تعیین تکلیف مواد گزارش‌شده'));
    const sum = (values: { kg: string }[]) =>
      values.reduce((total, row) => total + (planningKg(row.kg) ?? 0n), 0n);
    const inputTotal = sum(actual.inputs ?? []);
    const accounted = (planningKg(actual.output.kg) ?? 0n) + sum(actual.remainder ?? []);
    form.append(
      node(
        'p',
        inputTotal > 0n && inputTotal === accounted
          ? 'تراز گزارش مصرف، خروجی و ماده جداشده برقرار است.'
          : 'تراز گزارش نیازمند بررسی است.',
      ),
    );

    form.append(
      node(
        'p',
        'برای هر ماده جداشده، وزن قابل استفاده و ضایعات را تعیین کنید. مجموع باید برابر وزن گزارش‌شده باشد.',
      ),
    );
    const rows: {
      sourceUnitId: string;
      kg: string;
      residual: HTMLInputElement;
      scrap: HTMLInputElement;
    }[] = [];
    for (const [index, item] of (actual.remainder ?? []).entries()) {
      const section = node('fieldset');
      const source = materials.find((row) => row.unitId === item.sourceUnitId);
      section.append(
        node('legend', source?.internalCode ?? source?.productCode ?? `ماده ${index + 1}`),
      );
      section.append(technical('شناسه ماده مبدأ', item.sourceUnitId));
      line(section, 'وزن ماده تفکیک‌نشده (کیلوگرم)', item.kg);
      const residual = field(
        section,
        'باقیمانده قابل استفاده (کیلوگرم)',
        'p5b-classify-residual-' + index,
      );
      const scrap = field(section, 'ضایعات (کیلوگرم)', 'p5b-classify-scrap-' + index);
      residual.inputMode = scrap.inputMode = 'numeric';
      rows.push({ ...item, residual, scrap });
      form.append(section);
    }
    if (!rows.length) form.append(node('p', 'ماده جداشده‌ای گزارش نشده است.'));
    const reconciliation = node('p', 'پیش از ثبت، مقادیر و تراز را بررسی کنید.');
    reconciliation.id = 'p5b-classification-balance';
    reconciliation.setAttribute('aria-live', 'polite');
    form.append(reconciliation);
    const submit = node('button', 'ثبت تعیین تکلیف');
    submit.id = 'p5b-classify-submit';
    submit.type = 'submit';
    form.append(submit);
    form.addEventListener('input', (event) => {
      dirty = true;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      target.removeAttribute('aria-invalid');
      document.getElementById(target.id + '-error')?.remove();
      target.removeAttribute('aria-describedby');
      reconciliation.textContent = 'پیش از ثبت، مقادیر و تراز را بررسی کنید.';
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const residuals: { sourceUnitId: string; kg: string }[] = [];
      const scraps: { sourceUnitId: string; kg: string }[] = [];
      for (const row of rows) {
        let total = 0n;
        for (const [el, destination] of [
          [row.residual, residuals],
          [row.scrap, scraps],
        ] as const) {
          const value = el.value.trim();
          if (!value || value === '0') continue;
          if (!/^[1-9][0-9]{0,19}$/u.test(value)) {
            invalid(el, 'وزن را به صورت عدد صحیح مثبت یا صفر وارد کنید.');
            return;
          }
          total += BigInt(value);
          destination.push({ sourceUnitId: row.sourceUnitId, kg: value });
        }
        if (total !== BigInt(row.kg)) {
          reconciliation.textContent =
            'تراز برقرار نیست؛ مجموع باقیمانده و ضایعات باید با وزن گزارش‌شده همین ماده برابر باشد.';
          invalid(row.residual, reconciliation.textContent);
          return;
        }
      }
      reconciliation.textContent = 'تراز وزن برقرار است.';
      void send(
        'ClassifyStationMaterial',
        {
          revision: op.instruction!.revision,
          expectedResultEventId: reportId,
          residuals,
          scraps,
        },
        op.id,
      ).catch(failed);
    });
    body.append(form);
  }
  function resultForm() {
    if (!operation?.instruction || !detail) return;
    if (draftOperationId !== operation.id) {
      resetDraft();
      draftOperationId = operation.id;
    }
    const instruction = operation.instruction;
    frame('ثبت نتیجه دستور');
    body.append(
      workflowProgress('مراحل انجام دستور ایستگاه', [
        { label: 'دستور', state: 'completed' },
        { label: 'اجرا', state: 'completed' },
        { label: 'ثبت نتیجه', state: 'current' },
        { label: 'تکمیل', state: 'upcoming' },
      ]),
    );
    dirty = true;
    body.append(node('p', instruction.description));
    if (instruction.mode === 'PROCESS') {
      body.append(
        node('p', 'انجام دستور بدون تبدیل موجودی ثبت می‌شود. وزن یا خروجی جدید ایجاد نخواهد شد.'),
      );
      body.append(
        button(
          'بازبینی نتیجه',
          'p5b-review-result',
          () =>
            review('ConfirmStationInstruction', operation!.id, { revision: instruction.revision }),
          true,
        ),
      );
      return;
    }
    const form = node('form');
    form.className = 'mes-result-form';
    form.noValidate = true;
    const controls = new Map<string, { input: HTMLInputElement; remainder: HTMLInputElement }>();
    for (const material of materials) {
      const section = node('fieldset');
      section.append(node('legend', material.internalCode ?? material.productCode ?? 'ماده مجاز'));
      line(section, 'حد مجاز مصرف (کیلوگرم)', material.remainingAuthorizedKg);
      const draft = drafts.get(material.unitId) ?? { input: '', remainder: '' };
      const input = field(
        section,
        'مصرف واقعی از این واحد (کیلوگرم)',
        'p5b-actual-input-' + material.unitId,
        draft.input,
      );
      const extras = {} as { remainder: HTMLInputElement };
      for (const name of ['remainder'] as const) {
        const label = node('label'),
          toggle = node('input');
        toggle.type = 'checkbox';
        toggle.id = 'p5b-has-' + name + '-' + material.unitId;
        toggle.checked = !!draft[name];
        label.append(toggle, node('span', 'ماده جداشده و تعیین‌تکلیف‌نشده دارد'));
        section.append(label);
        const wrapper = node('div');
        wrapper.hidden = !toggle.checked;
        const el = field(
          wrapper,
          'وزن واقعی ماده جداشده (کیلوگرم)',
          'p5b-actual-' + name + '-' + material.unitId,
          draft[name],
        );
        el.disabled = !toggle.checked;
        extras[name] = el;
        section.append(wrapper);
        toggle.addEventListener('change', () => {
          wrapper.hidden = !toggle.checked;
          el.disabled = !toggle.checked;
          dirty = true;
        });
      }
      controls.set(material.unitId, { input, ...extras });
      form.append(section);
    }
    const output = field(
      form,
      'وزن واقعی خروجی تعریف‌شده (کیلوگرم)',
      'p5b-actual-output',
      outputKg,
    );
    const pieces = field(
      form,
      'تعداد قطعات واقعی (در صورت کاربرد)',
      'p5b-actual-pieces',
      outputPieces,
    );
    pieces.required = instruction.output?.pieces !== undefined;
    form.append(
      node(
        'p',
        'مصرف باید دقیقاً با خروجی و ماده جداشده برابر باشد. بخش مصرف‌نشدهٔ ماده ورودی، ماده جداشده نیست. تعیین قابل استفاده بودن یا ضایعات با مدیر تولید است.',
      ),
    );
    const submit = node('button', 'بازبینی نتیجه');
    submit.id = 'p5b-review-result';
    submit.type = 'submit';
    form.append(submit);
    form.addEventListener('input', (event) => {
      dirty = true;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      target.removeAttribute('aria-invalid');
      document.getElementById(target.id + '-error')?.remove();
      target.removeAttribute('aria-describedby');
      if (!form.querySelector('[aria-invalid]')) note('');
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const inputs: { unitId: string; kg: string }[] = [],
        remainder: { sourceUnitId: string; kg: string }[] = [];
      let total = 0n,
        secondary = 0n;
      for (const [unitId, row] of controls) {
        drafts.set(unitId, {
          input: row.input.value,
          remainder: row.remainder.value,
        });
        if (!row.input.value.trim()) {
          if (!row.remainder.disabled) {
            invalid(row.input, 'برای ثبت ماده جداشده، وزن مصرف از همین ماده لازم است.');
            return;
          }
          continue;
        }
        const kg = planningKg(row.input.value.trim());
        if (!kg || !/^[1-9][0-9]{0,19}$/u.test(row.input.value.trim())) {
          invalid(row.input, 'وزن مصرف باید عدد صحیح مثبت به کیلوگرم باشد.');
          return;
        }
        const allowed = planningKg(
          materials.find((m) => m.unitId === unitId)!.remainingAuthorizedKg,
        );
        if (allowed && kg > allowed) {
          invalid(row.input, 'مصرف از مقدار مجاز این ماده بیشتر است.');
          return;
        }
        inputs.push({ unitId, kg: row.input.value.trim() });
        total += kg;
        for (const name of ['remainder'] as const) {
          const el = row[name];
          if (el.disabled) continue;
          const amount = planningKg(el.value.trim());
          if (!amount || !/^[1-9][0-9]{0,19}$/u.test(el.value.trim())) {
            invalid(el, 'وزن واقعی صحیح و مثبت را وارد کنید.');
            return;
          }
          remainder.push({
            sourceUnitId: unitId,
            kg: el.value.trim(),
          });
          secondary += amount;
        }
      }
      if (!inputs.length) {
        invalid(controls.values().next().value!.input, 'مصرف واقعی حداقل یک ماده را وارد کنید.');
        return;
      }
      outputKg = output.value.trim();
      const maximum = instruction.maxInputKg ? planningKg(instruction.maxInputKg) : undefined;
      if (maximum && total > maximum) {
        invalid(
          controls.values().next().value!.input,
          'مجموع مصرف از سقف مصوب دستور بیشتر است؛ مقدار واقعی را اصلاح کنید یا گزارش عدم امکان تکمیل ثبت کنید.',
        );
        return;
      }
      outputPieces = pieces.value.trim();
      const amount = planningKg(outputKg);
      if (!amount || !/^[1-9][0-9]{0,19}$/u.test(outputKg)) {
        invalid(output, 'وزن واقعی خروجی را به صورت عدد صحیح مثبت وارد کنید.');
        return;
      }
      if (outputPieces && !/^[1-9][0-9]{0,19}$/u.test(outputPieces)) {
        invalid(pieces, 'تعداد قطعات باید عدد صحیح مثبت باشد.');
        return;
      }
      if (instruction.output?.pieces !== undefined && outputPieces !== instruction.output.pieces) {
        invalid(
          pieces,
          'تعداد واقعی باید با دستور مصوب یکسان باشد؛ در صورت مغایرت، گزارش عدم امکان تکمیل ثبت کنید.',
        );
        return;
      }
      if (total !== amount + secondary) {
        invalid(
          output,
          'تراز وزن برقرار نیست؛ مصرف باید برابر خروجی و ماده جداشده باشد. در صورت مغایرت، عدم امکان تکمیل را گزارش کنید.',
        );
        return;
      }
      note('');
      review('ConfirmStationInstruction', operation!.id, {
        revision: instruction.revision,
        inputs,
        output: { kg: outputKg, ...(outputPieces ? { pieces: outputPieces } : {}) },
        ...(remainder.length ? { remainder } : {}),
      });
    });
    body.append(form);
  }
  function blockForm() {
    if (!operation?.instruction) return;
    frame('گزارش عدم امکان انجام دستور');
    dirty = true;
    const form = node('form'),
      label = node('label', 'نوع مشکل'),
      select = node('select');
    select.id = 'p5b-block-category';
    for (const [value, text] of Object.entries(stationReasonNames)) {
      const option = node('option', text);
      option.value = value;
      select.append(option);
    }
    label.append(select);
    const reasonLabel = node('label', 'شرح مشکل (الزامی)'),
      reason = node('textarea');
    reason.id = 'p5b-block-reason';
    reason.maxLength = 1000;
    reason.required = true;
    reasonLabel.append(reason);
    const submit = node('button', 'ثبت گزارش مشکل');
    submit.id = 'p5b-block-submit';
    submit.type = 'submit';
    form.append(label, reasonLabel, submit);
    let observations: HTMLTextAreaElement | undefined;
    if (operation.state === 'IN_PROGRESS') {
      const observationLabel = node(
        'label',
        'شرح کار انجام‌شده و مشاهدات واقعی (بدون ثبت مصرف موجودی)',
      );
      observations = node('textarea');
      observations.id = 'p5b-block-observations';
      observations.maxLength = 1000;
      observationLabel.append(observations);
      form.prepend(observationLabel);
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!reason.value.trim()) {
        invalid(reason, 'شرح مشکل را وارد کنید.');
        return;
      }
      void send('BlockStationInstruction', {
        revision: operation!.instruction!.revision,
        reasonCode: select.value,
        reason: reason.value.trim(),
        ...(observations?.value.trim() ? { observations: observations.value.trim() } : {}),
      }).catch(failed);
    });
    body.append(form);
  }
  function resolutionForm() {
    const blockedEventId =
      operation?.latestEvent?.kind === 'BLOCKED' ? operation.latestEvent.eventId : undefined;
    const form = node('form'),
      label = node('label', 'شرح اقدام مدیر برای رفع مانع'),
      reason = node('textarea');
    reason.id = 'p5b-resolve-reason';
    reason.required = true;
    reason.maxLength = 1000;
    label.append(reason);
    const submit = node('button', 'رفع مانع و بازگرداندن دستور');
    submit.id = 'p5b-resolve';
    submit.type = 'submit';
    form.append(label, submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!reason.value.trim()) {
        invalid(reason, 'اقدام انجام‌شده برای رفع مانع را شرح دهید.');
        return;
      }
      if (!blockedEventId) {
        note('گزارش مشکل را تازه‌سازی کنید و پیش از رفع مانع دوباره بررسی کنید.', true);
        return;
      }
      void send('ResolveStationInstruction', {
        revision: operation!.instruction!.revision,
        expectedBlockedEventId: blockedEventId,
        reason: reason.value.trim(),
      }).catch(failed);
    });
    body.append(form);
  }
  function review(command: ExecutionCommand, targetId: string, payload: Record<string, unknown>) {
    frame('بازبینی پیش از ثبت');
    if (command === 'ConfirmStationInstruction')
      body.append(
        workflowProgress('مراحل انجام دستور ایستگاه', [
          { label: 'دستور', state: 'completed' },
          { label: 'اجرا', state: 'completed' },
          { label: 'ثبت نتیجه', state: 'current' },
          { label: 'تکمیل', state: 'upcoming' },
        ]),
      );
    body.append(node('h3', actionNames[command] ?? command));
    if (command === 'ConfirmStationInstruction') {
      body.append(node('p', operation?.instruction?.description ?? ''));
      const out = payload.output as { kg: string; pieces?: string } | undefined;
      if (out) line(body, 'وزن خروجی واقعی (کیلوگرم)', out.kg);
      if (out?.pieces) line(body, 'تعداد قطعات واقعی', out.pieces);
      for (const name of ['inputs', 'remainder'])
        for (const row of (payload[name] as { kg: string }[] | undefined) ?? [])
          line(body, name === 'inputs' ? 'مصرف واقعی' : 'ماده جداشده', row.kg);
    }
    body.append(
      node(
        'p',
        command === 'ConfirmStationInstruction'
          ? Array.isArray(payload.remainder) && payload.remainder.length
            ? 'نتیجه به مدیر تولید گزارش می‌شود. تعیین تکلیف ماده و ثبت موجودی پس از بررسی مدیر انجام می‌شود.'
            : 'نتیجه و مصرف واقعی ثبت می‌شود. اعزام به کار بعدی با مدیر تولید است.'
          : command === 'CloseProductionOrder'
            ? 'دستور تولید بسته می‌شود و امکان ثبت عملیات جدید برای آن وجود نخواهد داشت. این اقدام ارسال کالا نیست.'
            : 'پایان اجرای همهٔ ایستگاه‌ها برای بازبینی نهایی مدیر ثبت می‌شود.',
      ),
    );
    body.append(button('تأیید و ثبت', 'p5b-confirm', () => send(command, payload, targetId), true));
    if (command === 'ConfirmStationInstruction' && operation?.instruction?.mode === 'TRANSFORM')
      body.append(button('ویرایش مقادیر واقعی', 'p5b-edit-result', () => resultForm(), true));
  }
  async function send(
    command: ExecutionCommand,
    payload: Record<string, unknown>,
    targetId = operation?.id,
  ) {
    if (!targetId || !customerId || !permitted() || sending || deps.writeBlocked()) return;
    const orderId = detail?.order.id,
      operationId = operation?.id;
    const stamp = generation,
      scope = customerId,
      role = deps.role();
    sending = true;
    update();
    try {
      const outcome = await deps.command(
        executionCommandBody(command, targetId, payload),
        customerId,
      );
      if (!permitted() || generation !== stamp || customerId !== scope || deps.role() !== role)
        return;
      if (outcome === 'accepted') {
        dirty = false;
        drafts.clear();
        outputKg = '';
        outputPieces = '';
        if (orderId && operationId) await loadDetail(orderId, operationId);
        else await queue();
        note(
          command === 'ConfirmStationInstruction'
            ? operation?.instruction?.mode === 'TRANSFORM' &&
              Array.isArray(payload.remainder) &&
              payload.remainder.length
              ? 'نتیجه ثبت شد و در انتظار تعیین تکلیف مدیر تولید است.'
              : 'تکمیل کار ثبت و به مدیر تولید گزارش شد.'
            : 'عملیات با تأیید سرور ثبت شد.',
        );
      } else
        note(
          outcome === 'uncertain'
            ? 'نتیجه هنوز قطعی نیست؛ از بازیابی همان درخواست استفاده کنید.'
            : command === 'ResolveStationInstruction'
              ? 'رفع مانع ثبت نشد. گزارش مشکل ممکن است تغییر کرده باشد؛ جزئیات را تازه‌سازی و دوباره بررسی کنید.'
              : command === 'ClassifyStationMaterial'
                ? 'تعیین تکلیف ثبت نشد. گزارش ممکن است تغییر کرده باشد؛ وضعیت را تازه‌سازی و دوباره بررسی کنید.'
                : 'درخواست پذیرفته نشد؛ اطلاعات شما حفظ شد.',
          true,
        );
    } finally {
      sending = false;
      update();
    }
  }
  function update() {
    for (const el of writes) el.disabled = sending || loadingDetail || deps.writeBlocked();
  }
  async function refreshAfterCommand(body: string) {
    if (!validExecutionBody(body) || !permitted()) return;
    dirty = false;
    resetDraft();
    fence();
    const command = JSON.parse(body) as { target: { id: string; kind: string } };
    const page = await read<Page<Work>>('work/query', {
      limit: 1,
      filters:
        command.target.kind === 'production-operation'
          ? { operationId: command.target.id }
          : { productionOrderId: command.target.id },
    });
    const target = page.items[0];
    if (!target) {
      await queue();
      return;
    }
    if (deps.customerChanged(target.customerId) === false) return;
    customerId = target.customerId;
    selected = target;
    await loadDetail(target.productionOrderId, target.operationId);
  }
  return {
    show() {
      active = true;
      if (!mounted) mount();
      startMonitor();
      void queue().catch(failed);
    },
    hide() {
      active = false;
      stopMonitor();
      fence();
    },
    clear() {
      active = false;
      stopMonitor();
      fence();
      dirty = false;
      category = 'ready';
      station = '';
      search = '';
      customerId = undefined;
      selected = undefined;
      detail = undefined;
      operation = undefined;
      materials = [];
      activity = [];
      drafts.clear();
      mounted = false;
      root.replaceChildren();
    },
    getCustomer() {
      return customerId;
    },
    async activate() {
      active = true;
      if (!mounted) mount();
      startMonitor();
      await queue().catch(failed);
    },
    deactivate() {
      active = false;
      stopMonitor();
      fence();
    },
    dispose() {
      active = false;
      stopMonitor();
      fence();
      root.replaceChildren();
    },
    refreshAfterCommand,
    update,
    canLeave: leave,
    hasUnsavedWork: () => active && dirty && !deps.writeBlocked(),
  };
}
