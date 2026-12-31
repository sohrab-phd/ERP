import {
  salesReviewCategories,
  salesReviewDecisions,
  validSalesReviewReason,
  type SalesReview,
} from './sales.js';
import { stationReasonNames, type StationInstruction } from './work-instruction.js';
import { workflowStage } from './workflow-progress.js';

export const productionStations = [
  'HEAVY_ROLL_OPENER',
  'LIGHT_ROLL_HOT',
  'LIGHT_ROLL_COLD_GALVANIZED',
  'GUILLOTINE_6M',
  'GUILLOTINE_3M',
  'GUILLOTINE_2M',
  'GUILLOTINE_1M',
  'ANGLE_SHEAR',
  'PUNCH',
  'PLASMA',
] as const;
// Station identifiers are physical instances; older installations may retain
// their original operation-key identifiers for historical references.
export type PlanningStation = string;
export type PlanningCommand =
  | 'SetStationInstruction'
  | 'DraftProductionOrder'
  | 'PlanProductionOrder'
  | 'ReleaseProductionOrder'
  | 'PlanMaterialAllocation'
  | 'AllocateProductionMaterial'
  | 'AssignMaterialAllocation'
  | 'IssueAllocatedMaterial'
  | 'ReleaseMaterialAllocation'
  | 'RecordStationReferral'
  | 'DispatchStationTask'
  | 'AuthorizeStationTaskResumption'
  | 'SetStationResponsibility'
  | 'EndStationResponsibility'
  | 'DeclareProductionFulfillment'
  | 'RejectPlanningOrder'
  | 'ResolveSalesOrderReview';
const commandTargets: Record<PlanningCommand, string> = {
  SetStationInstruction: 'production-operation',
  DraftProductionOrder: 'production-order',
  PlanProductionOrder: 'production-order',
  ReleaseProductionOrder: 'production-order',
  PlanMaterialAllocation: 'material-allocation',
  AllocateProductionMaterial: 'material-allocation',
  AssignMaterialAllocation: 'material-allocation',
  IssueAllocatedMaterial: 'material-allocation',
  ReleaseMaterialAllocation: 'material-allocation',
  RecordStationReferral: 'production-operation',
  DispatchStationTask: 'production-operation',
  AuthorizeStationTaskResumption: 'production-operation',
  SetStationResponsibility: 'station-assignment',
  EndStationResponsibility: 'station-assignment',
  RejectPlanningOrder: 'sales-order',
  ResolveSalesOrderReview: 'sales-order',
  DeclareProductionFulfillment: 'sales-order',
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const keyUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function validStationId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (uuid.test(value) || (productionStations as readonly string[]).includes(value))
  );
}
export function planningKg(value: string): bigint | undefined {
  if (
    typeof value !== 'string' ||
    !/^(0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/u.test(value) ||
    value.endsWith('\n')
  )
    return undefined;
  const [a, b = ''] = value.split('.');
  const amount = BigInt(a!) * 10n ** 18n + BigInt(b.padEnd(18, '0'));
  return amount > 0n ? amount : undefined;
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function fields(value: Record<string, unknown>, expected: string): boolean {
  return Object.keys(value).sort().join(',') === expected;
}
export function validProductionBody(serialized: string): boolean {
  try {
    if (new TextEncoder().encode(serialized).length > 4096) return false;
    const b: unknown = JSON.parse(serialized);
    if (
      !object(b) ||
      JSON.stringify(b) !== serialized ||
      !fields(b, 'command,contract_version,idempotency_key,payload,preconditions,target') ||
      typeof b.command !== 'string' ||
      !Object.hasOwn(commandTargets, b.command) ||
      b.contract_version !== 1 ||
      typeof b.idempotency_key !== 'string' ||
      !keyUuid.test(b.idempotency_key) ||
      !object(b.target) ||
      !fields(b.target, 'id,kind') ||
      typeof b.target.id !== 'string' ||
      !uuid.test(b.target.id) ||
      b.target.kind !== commandTargets[b.command as PlanningCommand] ||
      !object(b.payload) ||
      !object(b.preconditions) ||
      Object.keys(b.preconditions).length
    )
      return false;
    const p = b.payload;
    if (b.command === 'EndStationResponsibility') return fields(p, '');
    if (b.command === 'SetStationResponsibility')
      return (
        fields(p, 'expectedAssignmentId,operatorAccountId,station') &&
        validStationId(p.station) &&
        typeof p.operatorAccountId === 'string' &&
        uuid.test(p.operatorAccountId) &&
        (p.expectedAssignmentId === null ||
          (typeof p.expectedAssignmentId === 'string' && uuid.test(p.expectedAssignmentId)))
      );
    if (b.command === 'SetStationInstruction')
      return (
        (fields(p, 'expectedRevision,instruction') ||
          (fields(p, 'expectedBlockedEventId,expectedRevision,instruction') &&
            typeof p.expectedBlockedEventId === 'string' &&
            /^[1-9][0-9]{0,18}$/u.test(p.expectedBlockedEventId))) &&
        Number.isSafeInteger(p.expectedRevision) &&
        (p.expectedRevision as number) >= 0 &&
        object(p.instruction) &&
        typeof p.instruction.description === 'string' &&
        !!p.instruction.description.trim() &&
        ['PROCESS', 'TRANSFORM'].includes(String(p.instruction.mode)) &&
        object(p.instruction.input) &&
        ['ISSUED', 'PREDECESSOR'].includes(String(p.instruction.input.kind))
      );
    const ids = (...names: string[]) =>
      names.every((n) => typeof p[n] === 'string' && uuid.test(p[n]));
    if (b.command === 'DeclareProductionFulfillment')
      return (
        fields(p, 'lines') &&
        Array.isArray(p.lines) &&
        p.lines.length >= 1 &&
        p.lines.length <= 8 &&
        p.lines.every(
          (line: unknown) =>
            object(line) &&
            fields(line, 'evidenceBinding,itemId') &&
            typeof line.itemId === 'string' &&
            uuid.test(line.itemId) &&
            typeof line.evidenceBinding === 'string' &&
            /^[a-f0-9]{64}$/u.test(line.evidenceBinding),
        ) &&
        new Set(p.lines.map((line: { itemId: string }) => line.itemId)).size === p.lines.length
      );
    if (b.command === 'DraftProductionOrder') {
      const { initialOnly, initialMaterial, initialMaterials, ...draft } = p;
      if (Object.hasOwn(p, 'initialOnly') && initialOnly !== true) return false;
      if (
        initialMaterial !== undefined &&
        (!object(initialMaterial) ||
          !fields(initialMaterial, 'allocationId,kg,unitId') ||
          typeof initialMaterial.allocationId !== 'string' ||
          !uuid.test(initialMaterial.allocationId) ||
          typeof initialMaterial.unitId !== 'string' ||
          !uuid.test(initialMaterial.unitId) ||
          typeof initialMaterial.kg !== 'string' ||
          !planningKg(initialMaterial.kg))
      )
        return false;
      if (
        initialMaterials !== undefined &&
        (initialMaterial !== undefined ||
          !Array.isArray(initialMaterials) ||
          initialMaterials.length < 1 ||
          initialMaterials.length > 16 ||
          initialMaterials.some(
            (material) =>
              !object(material) ||
              !fields(material, 'allocationId,kg,unitId') ||
              typeof material.allocationId !== 'string' ||
              !uuid.test(material.allocationId) ||
              typeof material.unitId !== 'string' ||
              !uuid.test(material.unitId) ||
              typeof material.kg !== 'string' ||
              !planningKg(material.kg),
          ) ||
          new Set(initialMaterials.map((material: Record<string, unknown>) => material.unitId))
            .size !== initialMaterials.length)
      )
        return false;
      const material = draft.materialBasis;
      return (
        ids('salesOrderId', 'itemId') &&
        (fields(draft, 'itemId,salesOrderId') ||
          (fields(draft, 'itemId,materialBasis,salesOrderId') &&
            object(material) &&
            fields(material, 'basis,plannedInputKg') &&
            typeof material.plannedInputKg === 'string' &&
            planningKg(material.plannedInputKg) !== undefined &&
            typeof material.basis === 'string' &&
            !!material.basis.trim() &&
            [...material.basis].length <= 1000))
      );
    }
    if (b.command === 'AllocateProductionMaterial')
      return (
        fields(p, 'kg,productionOrderId,unitId') &&
        ids('productionOrderId', 'unitId') &&
        typeof p.kg === 'string' &&
        planningKg(p.kg) !== undefined
      );
    if (b.command === 'PlanMaterialAllocation')
      return (
        fields(p, 'kg,productionOrderId') &&
        ids('productionOrderId') &&
        typeof p.kg === 'string' &&
        planningKg(p.kg) !== undefined
      );
    if (b.command === 'AssignMaterialAllocation') return fields(p, 'unitId') && ids('unitId');
    if (b.command === 'IssueAllocatedMaterial')
      return (
        fields(p, '') ||
        (fields(p, 'expectedPhysicalKg,expectedUnitId') &&
          ids('expectedUnitId') &&
          typeof p.expectedPhysicalKg === 'string' &&
          planningKg(p.expectedPhysicalKg) !== undefined)
      );
    if (b.command === 'RecordStationReferral')
      return fields(p, 'nextOperationId') && ids('nextOperationId');
    if (b.command === 'DispatchStationTask' || b.command === 'AuthorizeStationTaskResumption')
      return (
        fields(p, 'expectedRouteVersion,nextOperationId') &&
        ids('nextOperationId') &&
        Number.isSafeInteger(p.expectedRouteVersion) &&
        (p.expectedRouteVersion as number) >= 0
      );
    if (b.command === 'RejectPlanningOrder')
      return (
        fields(p, 'reason') && typeof p.reason === 'string' && validSalesReviewReason(p.reason)
      );
    if (b.command === 'ResolveSalesOrderReview')
      return (
        fields(p, 'decision,reason,reviewId') &&
        ids('reviewId') &&
        typeof p.decision === 'string' &&
        Object.hasOwn(salesReviewDecisions, p.decision) &&
        typeof p.reason === 'string' &&
        validSalesReviewReason(p.reason)
      );
    const version = p.expectedRouteVersion;
    const validVersion =
      typeof version === 'number' &&
      Number.isInteger(version) &&
      version >= 0 &&
      version <= 2147483647;
    if (b.command === 'ReleaseProductionOrder')
      return fields(p, '') || (fields(p, 'expectedRouteVersion') && validVersion);
    if (b.command === 'PlanProductionOrder') {
      if (
        (!fields(p, 'route') &&
          !(fields(p, 'expectedRouteVersion,route') && validVersion) &&
          !(fields(p, 'branches,expectedRouteVersion,route') && validVersion)) ||
        !Array.isArray(p.route) ||
        p.route.length < 1 ||
        p.route.length > 16
      )
        return false;
      return (
        p.route.every(
          (r: unknown) =>
            object(r) &&
            (fields(r, 'id,station') ||
              (fields(r, 'branchId,id,station') &&
                typeof r.branchId === 'string' &&
                uuid.test(r.branchId))) &&
            typeof r.id === 'string' &&
            uuid.test(r.id) &&
            validStationId(r.station),
        ) &&
        new Set(p.route.map((r: { id: string }) => r.id)).size === p.route.length &&
        (p.branches === undefined
          ? p.route.every((r: { branchId?: string }) => r.branchId === undefined)
          : Array.isArray(p.branches) &&
            p.branches.length >= 2 &&
            p.branches.length <= 4 &&
            p.branches.every(
              (branch: unknown) =>
                object(branch) &&
                fields(branch, 'id,name,requestedPieces') &&
                typeof branch.id === 'string' &&
                uuid.test(branch.id) &&
                typeof branch.name === 'string' &&
                !!branch.name.trim() &&
                [...branch.name].length <= 80 &&
                typeof branch.requestedPieces === 'string' &&
                /^[1-9][0-9]{0,19}$/u.test(branch.requestedPieces),
            ) &&
            new Set(p.branches.map((branch: { id: string }) => branch.id)).size ===
              p.branches.length &&
            p.route.every((r: { branchId?: string }) =>
              (p.branches as { id: string }[]).some((branch) => branch.id === r.branchId),
            ))
      );
    }
    return !Object.keys(p).length;
  } catch {
    return false;
  }
}
export function planningRoute(stations: readonly PlanningStation[]) {
  if (!stations.length || stations.length > 16 || stations.some((s) => !validStationId(s)))
    throw new Error('Invalid route');
  return stations.map((station) => ({ id: crypto.randomUUID(), station }));
}
export function productionCommandBody(
  command: PlanningCommand,
  targetId: string,
  payload: Record<string, unknown> = {},
): string {
  const result = JSON.stringify({
    command,
    contract_version: 1,
    idempotency_key: crypto.randomUUID(),
    target: { kind: commandTargets[command], id: targetId },
    payload,
    preconditions: {},
  });
  if (new TextEncoder().encode(result).length > 4096)
    throw new RangeError('Planning command exceeds byte limit');
  if (!validProductionBody(result)) throw new Error('Invalid Production command');
  return result;
}
interface Customer {
  customerId: string;
  displayName?: string;
  customerCode?: string;
}
interface Demand {
  orderId: string;
  incomingAt?: string;
  orderNumber?: string;
  productionAuthorized?: boolean;
  review?: SalesReview;
  planningRejection?: { reason: string; rejectedAt: string };
  customerId?: string;
  state?: string;
  confirmedAt: string;
  customerName?: string;
  customerCode?: string;
  proposalCount?: number;
  itemCount?: number;
  hasMoreProductionOrders?: boolean;
  productionOrders?: Pick<Order, 'id' | 'itemId' | 'state'>[];
  assessmentId?: string;
  assessmentObservedAt?: string;
  massStatus?: 'REQUIRES_TECHNICAL_ASSESSMENT';
  supplyMethod?: 'MAKE';
  makeCandidates?: {
    itemId: string;
    unitId: string;
    kind: string;
    availableKg: string;
    eligible: boolean;
    currentAvailableKg?: string;
    internalCode?: string | null;
    productCode?: string;
    widthM?: string;
    thicknessMm?: string;
    lengthM?: string;
    grade?: string;
    locationLabel?: string;
  }[];
  items: {
    id: string;
    type: string;
    description?: string;
    demandedKg?: string;
    requestedPieces?: string;
    remainingRequestedPieces?: string;
    dimensionsMm?: { thickness?: string; width?: string; length?: string };
    grade?: string;
    deliveryInstructions?: string;
    allowPartialShipment: boolean;
  }[];
}
interface Order {
  id: string;
  orderNumber?: string;
  customerName?: string;
  item?: Demand['items'][number];
  proposalCount?: number;
  blocked?: boolean;
  salesOrderId: string;
  itemId: string;
  customerId: string;
  state: string;
  routeVersion: number;
  route: { id: string; station: PlanningStation; branchId?: string }[];
  branches?: { id: string; name: string; requestedPieces: string }[];
  materialBasis?: { plannedInputKg: string; basis: string };
}
interface Allocation {
  id: string;
  productionOrderId: string;
  kg: string;
  unitId?: string;
  state: string;
  source?: Partial<Material> & {
    physicalKg?: string;
    physicalIssuedKg?: string;
    custody?: 'ACTIVE' | 'COMPLETED';
    issuedAt?: string;
  };
}
interface Material {
  unitId: string;
  kind: string;
  locationId: string;
  state: string;
  kg: string;
  internalCode?: string;
  productCode?: string;
  widthM?: string;
  thicknessMm?: string;
  lengthM?: string;
  grade?: string;
  locationLabel?: string;
}
interface OrderDetail {
  order: Order;
  operations: {
    id: string;
    index: number;
    station: PlanningStation;
    state: string;
    instruction?: StationInstruction;
    blockedEventId?: string;
    blockedReport?: {
      data: { reasonCode: string; reason: string; observations?: string; started?: boolean };
      occurredAt: string;
    };
  }[];
  allocations: { items: Allocation[]; nextCursor?: string };
  referrals: {
    id: string;
    operationId: string;
    nextOperationId: string;
    actor: { issuer: string; subject: string; role: string };
    occurredAt: string;
  }[];
}
interface Reply<T> {
  data: T;
  observation: { snapshotAt: string; respondedAt: string; consistency: string };
}
interface Page<T> {
  items: T[];
  nextCursor?: string;
}
export interface ProductionDependencies {
  root: HTMLElement;
  api<T>(
    path: string,
    body: object,
    customerId: string | undefined,
    signal: AbortSignal,
  ): Promise<T>;
  canUse(): boolean;
  writeBlocked(): boolean;
  customerChanged(customerId?: string): boolean | void;
  command(body: string, customerId: string): Promise<'accepted' | 'rejected' | 'uncertain'>;
  error(error: unknown): string;
  resume(): { customerId: string; orderId?: string } | undefined;
  remember(selection: { customerId: string; orderId?: string }): void;
  hasPending?(): boolean;
  viewExecution?(): void;
  forgetSelection?(): void;
}
const legacyStationNames: Record<string, string> = {
  HEAVY_ROLL_OPENER: 'رول‌بازکن سنگین',
  LIGHT_ROLL_HOT: 'رول‌بازکن سبک — ورق گرم',
  LIGHT_ROLL_COLD_GALVANIZED: 'رول‌بازکن سبک — سرد و گالوانیزه',
  GUILLOTINE_6M: 'گیوتین ۶ متر',
  GUILLOTINE_3M: 'گیوتین ۳ متر',
  GUILLOTINE_2M: 'گیوتین ۲ متر',
  GUILLOTINE_1M: 'گیوتین ۱ متر',
  ANGLE_SHEAR: 'قیچی نبشی‌بر',
  PUNCH: 'پانچ',
  PLASMA: 'برش پلاسما',
};
const stateNames: Record<string, string> = {
  DRAFT: 'پیش‌نویس',
  PLANNED: 'برنامه‌ریزی‌شده',
  RELEASED: 'آزادشده',
  IN_PROGRESS: 'در حال اجرا',
  PARTIALLY_COMPLETED: 'بخشی تکمیل‌شده',
  COMPLETED: 'اجرای تولید تکمیل‌شده؛ در انتظار بسته‌شدن',
  CLOSED: 'بسته‌شدهٔ نهایی',
  ASSIGNED: 'متصل به واحد',
  ISSUED: 'تحویل تولید',
  AVAILABLE: 'موجود',
};
const actionNames: Record<PlanningCommand, string> = {
  SetStationInstruction: 'ثبت دستور ایستگاه',
  DraftProductionOrder: 'ساخت پیش‌نویس تولید',
  PlanProductionOrder: 'ثبت مسیر تولید',
  ReleaseProductionOrder: 'آزادسازی سفارش تولید',
  PlanMaterialAllocation: 'ثبت برنامه تخصیص',
  AllocateProductionMaterial: 'ثبت تخصیص ماده',
  AssignMaterialAllocation: 'اتصال واحد به تخصیص',
  IssueAllocatedMaterial: 'تحویل کل واحد به تولید',
  ReleaseMaterialAllocation: 'آزادکردن تخصیص تحویل‌نشده',
  RecordStationReferral: 'ثبت ارجاع مدیریتی',
  DispatchStationTask: 'اعزام کار به ایستگاه بعدی',
  AuthorizeStationTaskResumption: 'اجازه ادامه کار در حال اجرا',
  SetStationResponsibility: 'تعیین مسئول ایستگاه',
  EndStationResponsibility: 'پایان مسئولیت ایستگاه',
  RejectPlanningOrder: 'رد سفارش',
  ResolveSalesOrderReview: 'ثبت نتیجه امکان‌سنجی فروش',
  DeclareProductionFulfillment: 'اعلام تکمیل تولید',
};
export function planningActionLabel(body: string) {
  const { command } = JSON.parse(body) as { command: PlanningCommand };
  return actionNames[command];
}
class Superseded extends Error {}
type PlanningPage =
  | 'customers'
  | 'demands'
  | 'planning'
  | 'released'
  | 'execution'
  | 'dispatches'
  | 'stations'
  | 'history'
  | 'demand'
  | 'route'
  | 'material'
  | 'release'
  | 'issue';
const planningStages = [
  ['demand', 'بررسی سفارش'],
  ['route', 'مسیر تولید'],
  ['material', 'تخصیص مواد'],
  ['release', 'آزادسازی'],
  ['issue', 'تحویل مواد'],
] as const;
export function createProduction(deps: ProductionDependencies) {
  const root = deps.root;
  const stationNames: Record<string, string> = { ...legacyStationNames };
  let configuredStations: string[] = [];
  let customer: Customer | undefined,
    demand: Demand | undefined,
    detail: OrderDetail | undefined,
    selectedMaterial: Material | undefined,
    issuePreview: Material | undefined;
  let generation = 0,
    controller = new AbortController(),
    initialized = false,
    sending = false,
    refreshing = false,
    needsRefresh = false;
  let confirmation: { body: string; trigger: HTMLElement } | undefined;
  let editor: PlanningStation[] = [];
  let branchEditor: {
    id: string;
    name: string;
    requestedPieces: string;
    stations: PlanningStation[];
  }[] = [];
  let page: PlanningPage = 'customers';
  let routeDirty = false;
  let basisDirty = false;
  const instructionDrafts = new Map<
    string,
    {
      orderId: string;
      revision: number;
      blockedEventId?: string;
      values: Map<string, string>;
      unitIds: string[];
    }
  >();
  let materialWeight = '';
  let independentMaterials = false;
  let visibleOrderId: string | undefined;
  let allocationsWhole = false;
  let nextScopePage: PlanningPage = 'demands';
  let filterIncoming = false;
  let dispatchReview = '';
  const tickets = new Map<string, number>(),
    writes = new Set<HTMLButtonElement>();
  let navigation: HTMLElement,
    stepper: HTMLElement,
    heading: HTMLElement,
    stateHeader: HTMLElement,
    status: HTMLElement,
    observed: HTMLElement,
    customers: HTMLElement,
    demands: HTMLElement,
    demandRegion: HTMLElement,
    documents: HTMLElement,
    detailRegion: HTMLElement,
    materialRegion: HTMLElement,
    confirmRegion: HTMLElement;
  function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function exact(value: string) {
    const n = node('bdi', value);
    n.dir = 'ltr';
    n.className = 'exact-value';
    return n;
  }
  function technical(label: string, value: string) {
    const info = node('details');
    info.className = 'planning-technical';
    const identifier = exact(value);
    const copy = button('کپی شناسه', 'p5a-copy', async () => {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        note('شناسه کپی شد.');
      }
    });
    info.append(node('summary', label), identifier, copy);
    return info;
  }
  function localTime(value: string) {
    return new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  }
  function note(text: string, error = false) {
    status.textContent = text;
    status.dataset.kind = error ? 'error' : 'success';
    if (error) status.focus();
  }
  function invalidField(
    input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
    inline: HTMLElement,
    text: string,
  ) {
    inline.textContent = text;
    input.setAttribute('aria-invalid', 'true');
    note('اطلاعات فرم نیاز به اصلاح دارد. ', true);
    const link = node('a', text);
    link.href = '#' + input.id;
    link.addEventListener('click', () => input.focus());
    status.append(link);
    status.focus();
  }
  function button(
    text: string,
    action: string,
    work: (b: HTMLButtonElement) => void | Promise<void>,
    write = false,
    enabled = true,
    id?: string,
  ) {
    const b = node('button', text);
    b.type = 'button';
    b.dataset.action = action;
    if (id) b.dataset.id = id;
    b.dataset.enabled = String(enabled);
    if (write) writes.add(b);
    b.disabled = !enabled || (write && deps.writeBlocked());
    b.addEventListener('click', () => {
      if (
        b.disabled ||
        !deps.canUse() ||
        sending ||
        refreshing ||
        (confirmation && !['p5a-confirm', 'p5a-cancel'].includes(action))
      )
        return;
      void Promise.resolve()
        .then(() => work(b))
        .catch((e) => {
          if (!(e instanceof Superseded) && deps.canUse()) note(deps.error(e), true);
        });
    });
    return b;
  }
  function section(title: string) {
    const s = node('section');
    s.append(node('h3', title));
    root.append(s);
    return s;
  }
  function field(label: string, id: string) {
    const l = node('label', label);
    const i = node('input');
    i.id = id;
    i.dir = 'ltr';
    i.maxLength = 36;
    l.append(i);
    return { label: l, input: i };
  }
  function line(parent: HTMLElement, label: string, value: string) {
    const p = node('p', label + ': ');
    p.append(exact(value));
    parent.append(p);
  }
  async function read<T>(suffix: string, body: object, channel = suffix): Promise<Reply<T>> {
    const g = generation,
      c = customer?.customerId,
      ticket = (tickets.get(channel) ?? 0) + 1;
    tickets.set(channel, ticket);
    note('در حال دریافت اطلاعات مجاز…');
    let reply: Reply<T>;
    try {
      reply = await deps.api<Reply<T>>(
        '/production/v1/' + suffix,
        body,
        suffix === 'customers/query' ||
          suffix === 'dispatches/query' ||
          suffix === 'stations/query' ||
          (suffix === 'demand/query' && !filterIncoming)
          ? undefined
          : c,
        controller.signal,
      );
    } catch (error) {
      if (g !== generation || c !== customer?.customerId || !deps.canUse()) throw new Superseded();
      throw error;
    }
    if (
      g !== generation ||
      c !== customer?.customerId ||
      ticket !== tickets.get(channel) ||
      !deps.canUse()
    )
      throw new Superseded();
    observed.replaceChildren(
      node('summary', 'آخرین مشاهده · ' + localTime(reply.observation.snapshotAt)),
      exact(reply.observation.snapshotAt),
    );
    if (status.textContent === 'در حال دریافت اطلاعات مجاز…') note('');
    return reply;
  }
  function queryControls(
    parent: HTMLElement,
    label: string,
    id: string,
    query: (value: string) => Promise<void>,
  ) {
    const f = field(label, id),
      inline = node('p');
    inline.id = id + '-error';
    f.input.setAttribute('aria-describedby', inline.id);
    const controls = node('div');
    controls.className = 'planning-search planning-exact-search';
    controls.append(
      f.label,
      button('جست‌وجو / تازه‌سازی', id + '-search', () => {
        if (f.input.value && !uuid.test(f.input.value)) {
          invalidField(f.input, inline, 'شناسه باید UUID معتبر با رقم لاتین باشد.');
          return;
        }
        return query(f.input.value);
      }),
    );
    parent.append(controls, inline);
  }
  function optionalId(value: string): string | undefined {
    if (!value) return undefined;
    if (!uuid.test(value)) throw new Error('شناسه باید UUID معتبر با رقم لاتین باشد.');
    return value;
  }
  function mount() {
    root.replaceChildren();
    root.className = 'production-workspace';
    writes.clear();
    heading = node('h2', 'کارتابل برنامه‌ریزی تولید');
    heading.tabIndex = -1;
    stateHeader = node('div');
    stateHeader.className = 'planning-status';
    navigation = node('nav');
    navigation.className = 'actions planning-navigation';
    navigation.setAttribute('aria-label', 'بخش‌های برنامه‌ریزی تولید');
    stepper = node('ol');
    stepper.className = 'planning-steps';
    stepper.setAttribute('aria-label', 'مراحل آماده‌سازی دستور تولید');
    root.append(heading, stateHeader, navigation, stepper);
    status = node('p');
    status.id = 'p5a-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.tabIndex = -1;
    root.append(status);
    observed = node('details');
    observed.className = 'planning-observed';
    observed.dir = 'auto';
    root.append(observed);
    customers = section('۱. مشتری مجاز');
    demands = section('۲. تقاضای ساخت');
    demandRegion = section('قلم سفارش فروش');
    documents = section('۳. سفارش‌های تولید و ادامه کار');
    detailRegion = section('۴. سفارش، مسیر و تخصیص‌ها');
    detailRegion.tabIndex = -1;
    detailRegion.setAttribute('aria-label', 'وضعیت قطعی سفارش تولید و تخصیص‌ها');
    materialRegion = section('۵. انتخاب ماده');
    confirmRegion = section('بررسی پیامد اقدام');
    confirmRegion.hidden = true;
    initialized = true;
    showPage('customers');
  }
  function showPage(next: PlanningPage) {
    page = next;
    const stage = planningStages.findIndex(([id]) => id === next);
    const order = detail?.order;
    const ready = next === 'issue' && preparationReady();
    const workbench = stage < 0 && next !== 'customers';
    heading.textContent =
      stage < 0
        ? 'کارتابل برنامه‌ریزی تولید'
        : stage < 2
          ? 'بررسی سفارش و مسیر تولید'
          : stage === 2
            ? 'بررسی و تخصیص مواد اولیه'
            : 'آماده‌سازی و ارجاع به تولید';
    customers.hidden = next !== 'customers';
    demands.hidden = next !== 'demands' && next !== 'history';
    documents.hidden = ![
      'planning',
      'released',
      'execution',
      'history',
      'dispatches',
      'stations',
    ].includes(next);
    demandRegion.hidden = next !== 'demand';
    detailRegion.hidden = stage < 1;
    materialRegion.hidden = next !== 'material';
    navigation.replaceChildren();
    stateHeader.replaceChildren();
    if (customer && (next !== 'demands' || filterIncoming)) {
      const scope = node('strong', customer.displayName ?? 'مشتری');
      if (customer.customerCode) scope.append(' · ', exact(customer.customerCode));
      stateHeader.append(scope);
    } else if (next === 'demands') stateHeader.append(node('span', 'همهٔ مشتریان مجاز'));
    if (order && stage >= 1) {
      line(
        stateHeader,
        'شماره سفارش',
        order.orderNumber ?? demand?.orderNumber ?? 'در انتظار شماره سفارش',
      );
      const badge = node(
        'span',
        ready ? 'آماده ارجاع به اپراتور' : (stateNames[order.state] ?? order.state),
      );
      if (ready) badge.dataset.ready = 'true';
      stateHeader.append(badge);
      if (ready) stateHeader.append(node('small', 'آزادشده · تحویل مواد ثبت‌شده کامل است'));
      const matching =
        demand?.orderId === order.salesOrderId &&
        demand.items.find(({ id }) => id === order.itemId);
      if (matching) stateHeader.append(node('span', itemSummary(matching)));
      stateHeader.append(technical('ارجاع فنی دستور', order.id));
    }
    if (next !== 'customers') {
      const back = button(workbench ? 'فیلتر مشتری' : 'بازگشت به کارتابل', 'p5a-workbench', () => {
        if (!leaveEdits()) return;
        fenceReads();
        if (workbench) {
          nextScopePage = next;
          showPage('customers');
          return loadCustomers();
        }
        visibleOrderId = undefined;
        if (customer) deps.remember({ customerId: customer.customerId });
        showPage('demands');
        return loadDemand();
      });
      back.className = 'secondary';
      navigation.append(back);
    }
    if (workbench) {
      for (const [id, label] of [
        ['demands', 'سفارش‌های جدید'],
        ['planning', 'در حال برنامه‌ریزی'],
        ['execution', 'در حال تولید'],
        ['dispatches', 'در انتظار اعزام'],
        ['stations', 'مدیریت ایستگاه‌ها'],
        ['history', 'سوابق سفارش‌ها'],
      ] as const) {
        const tab = button(label, 'p5a-tab-' + id, () => openWorkbench(id));
        tab.className = id === next ? '' : 'secondary';
        if (id === next) tab.setAttribute('aria-current', 'page');
        navigation.append(tab);
      }
    }
    stepper.hidden = stage < 0;
    stepper.replaceChildren();
    if (stage >= 0)
      for (const [id, label] of planningStages) {
        const entry = node('li');
        if (id === next && !ready) entry.setAttribute('aria-current', 'step');
        if (
          order &&
          (ready ||
            id === 'demand' ||
            (id === 'route' &&
              order.route.length &&
              detail!.operations.length === order.route.length &&
              detail!.operations.every((op) => !!op.instruction)) ||
            (id === 'material' &&
              detail!.allocations.items.some((a) => ['ASSIGNED', 'ISSUED'].includes(a.state))) ||
            (id === 'release' && !['DRAFT', 'PLANNED'].includes(order.state)) ||
            (id === 'issue' &&
              allocationsWhole &&
              detail!.allocations.items.some((a) => a.state === 'ISSUED') &&
              !detail!.allocations.items.some((a) => ['PLANNED', 'ASSIGNED'].includes(a.state))))
        )
          entry.dataset.complete = 'true';
        workflowStage(
          entry,
          id === next && !ready ? 'current' : entry.dataset.complete ? 'completed' : 'upcoming',
        );
        if (order && id !== next && !(ready && id === 'material') && canOpenStage(id, order)) {
          const link = button(label, 'p5a-stage-' + id, () => goStage(id));
          link.className = 'secondary';
          entry.append(link);
        } else entry.append(node('span', label));
        stepper.append(entry);
      }
    if (workbench && next !== 'stations') void stationSummary(next);
  }
  async function stationSummary(view: PlanningPage) {
    const summary = node('p', 'در حال دریافت وضعیت ایستگاه‌ها…');
    stateHeader.append(summary);
    try {
      const items = await readAllStations<{ assignmentId?: string; pendingTaskCount: number }>();
      if (page !== view) return;
      summary.textContent = `مسئول فعال: ${items.filter((r) => r.assignmentId).length.toLocaleString('fa-IR')} ایستگاه · کارهای در انتظار: ${items.reduce((n, r) => n + r.pendingTaskCount, 0).toLocaleString('fa-IR')}`;
    } catch {
      if (page === view)
        summary.textContent =
          'وضعیت ایستگاه‌ها در دسترس نیست؛ مدیریت ایستگاه‌ها را تازه‌سازی کنید.';
    }
  }
  async function readAllStations<T>(): Promise<T[]> {
    const items: T[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const reply = await read<Page<T>>('stations/query', {
        limit: 25,
        ...(cursor ? { cursor } : {}),
      });
      items.push(...reply.data.items);
      cursor = reply.data.nextCursor;
      if (cursor && seen.has(cursor)) throw new Error('Station pagination did not advance');
      if (cursor) seen.add(cursor);
    } while (cursor);
    return items;
  }
  function preparationReady() {
    if (
      !detail ||
      !allocationsWhole ||
      detail.order.state !== 'RELEASED' ||
      !detail.order.route.length
    )
      return false;
    if (
      detail.operations.length !== detail.order.route.length ||
      detail.operations.some((op) => op.state !== 'PLANNED')
    )
      return false;
    const live = detail.allocations.items.filter((row) => row.state !== 'RELEASED');
    if (
      !live.length ||
      live.some((row) => row.state !== 'ISSUED' || row.source?.custody !== 'ACTIVE')
    )
      return false;
    const basis = detail.order.materialBasis;
    return (
      !basis ||
      live.reduce((sum, row) => sum + (planningKg(row.kg) ?? 0n), 0n) >=
        (planningKg(basis.plannedInputKg) ?? 0n)
    );
  }
  function leaveEdits(preserveInstructions = false) {
    if (
      deps.hasPending?.() ||
      (!routeDirty &&
        !materialWeight &&
        !basisDirty &&
        (preserveInstructions || !instructionDrafts.size))
    )
      return true;
    if (!window.confirm('تغییرات ثبت‌نشده کنار گذاشته شوند؟')) return false;
    routeDirty = false;
    basisDirty = false;
    if (!preserveInstructions) instructionDrafts.clear();
    materialWeight = '';
    if (detail) restoreRouteEditor();
    return true;
  }
  function canOpenStage(id: (typeof planningStages)[number][0], order: Order) {
    if (id === 'demand') return true;
    if (id === 'route') return true;
    if (id === 'material')
      return ['PLANNED', 'RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state);
    if (id === 'release') return order.state === 'PLANNED';
    return !['DRAFT', 'PLANNED'].includes(order.state);
  }
  async function goStage(id: (typeof planningStages)[number][0]) {
    if (!detail || !leaveEdits(true)) return;
    fenceReads();
    if (id === 'demand') return selectDemand(detail.order.salesOrderId);
    showPage(id);
    renderDetail();
    detailRegion.focus();
    if (id === 'material') await loadMaterials();
  }
  async function openWorkbench(
    id: 'demands' | 'planning' | 'released' | 'execution' | 'history' | 'dispatches' | 'stations',
  ) {
    if (!leaveEdits()) return;
    fenceReads();
    if (id === 'history') filterIncoming = true;
    if (id !== 'demands' && id !== 'dispatches' && id !== 'stations' && !customer) {
      nextScopePage = id;
      showPage('customers');
      await loadCustomers();
      return;
    }
    showPage(id);
    if (id === 'demands') await loadDemand();
    else if (id === 'dispatches') await loadDispatches();
    else if (id === 'stations') await loadStations();
    else if (id === 'history') {
      await loadDemand(undefined, undefined, true);
      await loadOrders(undefined, undefined, undefined, 'history');
    } else await loadOrders(undefined, undefined, undefined, id);
  }
  function fenceReads() {
    generation++;
    controller.abort();
    controller = new AbortController();
  }
  async function loadCustomers(cursor?: string, value?: string) {
    if (confirmation || sending) return;
    const r = await read<Page<Customer>>('customers/query', {
      limit: 25,
      ...(cursor ? { cursor } : {}),
      ...(value
        ? { filters: uuid.test(value) ? { customerId: value } : { customerSearch: value } }
        : {}),
    });
    customers.replaceChildren(node('h3', 'انتخاب مشتری'));
    customers.append(
      button('همهٔ مشتریان مجاز', 'p5a-all-customers', () => {
        if (deps.customerChanged(undefined) === false) return;
        fenceReads();
        customer = undefined;
        filterIncoming = false;
        demand = detail = undefined;
        visibleOrderId = undefined;
        deps.forgetSelection?.();
        showPage('demands');
        return loadDemand();
      }),
    );
    searchControl(
      customers,
      'نام یا کد مشتری',
      'production-customer-query',
      (v) => loadCustomers(undefined, v),
      value,
    );
    if (!r.data.items.length)
      customers.append(node('p', 'مشتری مجاز پیدا نشد. مجوز دقیق مشتری لازم است.'));
    for (const row of r.data.items) {
      const p = node('div');
      p.className = 'planning-row';
      p.append(node('strong', row.displayName ?? 'مشتری'));
      p.append(
        ...(row.customerCode ? [exact(row.customerCode)] : []),
        button(
          'انتخاب مشتری',
          'p5a-select-customer',
          () => chooseCustomer(row),
          false,
          true,
          row.customerId,
        ),
      );
      customers.append(p);
    }
    if (r.data.nextCursor)
      customers.append(
        button('صفحه بعد مشتریان', 'p5a-more-customers', () =>
          loadCustomers(r.data.nextCursor, value),
        ),
      );
  }
  function scopeCustomer(value: Customer) {
    if (confirmation || sending || deps.customerChanged(value.customerId) === false) return false;
    generation++;
    controller.abort();
    controller = new AbortController();
    customer = value;
    instructionDrafts.clear();
    demand = undefined;
    detail = undefined;
    visibleOrderId = undefined;
    selectedMaterial = undefined;
    independentMaterials = false;
    editor = [];
    branchEditor = [];
    routeDirty = false;
    basisDirty = false;
    materialWeight = '';
    demandRegion.replaceChildren();
    detailRegion.replaceChildren();
    materialRegion.replaceChildren();
    deps.remember({ customerId: value.customerId });
    return true;
  }
  async function chooseCustomer(value: Customer) {
    if (!scopeCustomer(value)) return;
    const tab = nextScopePage;
    filterIncoming = tab === 'demands' || tab === 'history';
    nextScopePage = 'demands';
    if (tab === 'planning' || tab === 'released' || tab === 'execution' || tab === 'history')
      await openWorkbench(tab);
    else await openWorkbench('demands');
  }
  function referralNotes(target: HTMLElement) {
    if (!demand?.review) return;
    const review = demand.review;
    const group = node('fieldset');
    group.append(
      node('legend', 'یادداشت فنی و دلیل ارجاع فروش'),
      node('strong', salesReviewCategories[review.category]),
      node('p', review.reason),
    );
    if (review.resolution)
      group.append(
        node('p', salesReviewDecisions[review.resolution.decision]),
        node('p', review.resolution.reason),
      );
    else if (!demand.planningRejection) {
      const reason = field('دلیل نتیجه امکان‌سنجی (الزامی)', 'production-review-reason');
      reason.input.maxLength = 240;
      const error = node('p');
      error.id = 'production-review-error';
      reason.input.setAttribute('aria-describedby', error.id);
      const accept = button(
        'قابل انجام؛ بازگشت برای تأیید فروش',
        'p5a-review-answer',
        (trigger) => {
          const value = reason.input.value.trim();
          if (!validSalesReviewReason(value))
            return invalidField(
              reason.input,
              error,
              'دلیل را در یک خط و حداکثر ۲۴۰ نویسه وارد کنید.',
            );
          return prepare(
            'ResolveSalesOrderReview',
            demand!.orderId,
            { reviewId: review.reviewId, decision: 'FEASIBLE', reason: value },
            trigger,
          );
        },
        true,
      );
      accept.className = 'secondary';
      group.append(reason.label, error, accept);
    }
    target.append(group);
  }
  function rejectionAction() {
    if (
      !demand ||
      demand.planningRejection ||
      demand.productionOrders?.length ||
      demand.hasMoreProductionOrders
    )
      return;
    const group = node('details');
    group.append(node('summary', 'رد سفارش'));
    const reason = field('دلیل رد سفارش (الزامی)', 'production-rejection-reason');
    reason.input.maxLength = 240;
    const error = node('p');
    error.id = 'production-rejection-error';
    reason.input.setAttribute('aria-describedby', error.id);
    const reject = button(
      'رد سفارش',
      'p5a-reject-order',
      (trigger) => {
        const value = reason.input.value.trim();
        if (!validSalesReviewReason(value))
          return invalidField(
            reason.input,
            error,
            'دلیل رد را در یک خط و حداکثر ۲۴۰ نویسه وارد کنید.',
          );
        return prepare('RejectPlanningOrder', demand!.orderId, { reason: value }, trigger);
      },
      true,
    );
    reject.className = 'secondary';
    group.append(reason.label, error, reject);
    demandRegion.append(group);
  }
  async function loadDemand(cursor?: string, value?: string, history = false) {
    if (confirmation || sending) return;
    const r = await read<Page<Demand>>('demand/query', {
      limit: 25,
      ...(cursor ? { cursor } : {}),
      filters: {
        ...(history ? { history: true } : {}),
        ...(value ? (uuid.test(value) ? { orderId: value } : { search: value }) : {}),
      },
    });
    demands.replaceChildren(node('h3', history ? 'سفارش‌های ردشده' : 'سفارش‌های جدید'));
    searchControl(
      demands,
      'جست‌وجوی مشتری، محصول یا شرح',
      'production-demand-order-id',
      (v) => loadDemand(undefined, v, history),
      value,
    );
    if (!r.data.items.length)
      demands.append(
        node('p', history ? 'سفارش ردشده‌ای یافت نشد.' : 'سفارش جدیدی نیازمند بررسی نیست.'),
      );
    for (const row of r.data.items) {
      const p = node('div');
      p.className = 'planning-row';
      const summary = node('div');
      summary.append(node('strong', row.customerName ?? customer?.displayName ?? 'مشتری'));
      line(summary, 'شماره سفارش', row.orderNumber ?? 'در انتظار شماره سفارش');
      summary.append(
        node(
          'p',
          row.planningRejection
            ? 'ردشده توسط برنامه‌ریزی'
            : row.productionAuthorized === false
              ? 'در انتظار بررسی فنی و تأیید فروش'
              : 'تأیید فروش؛ در انتظار برنامه‌ریزی',
        ),
      );
      if (row.customerCode) summary.append(exact(row.customerCode));
      for (const item of row.items ?? []) {
        summary.append(node('p', itemSummary(item)));
        if (item.deliveryInstructions) summary.append(node('p', item.deliveryInstructions));
      }
      summary.append(
        node(
          'small',
          'ساخت · ' +
            localTime(row.incomingAt ?? row.confirmedAt) +
            ' · ' +
            (row.hasMoreProductionOrders ? 'بیش از ' : '') +
            (row.productionOrders?.length ?? 0) +
            ' دستور مرتبط · ' +
            (row.proposalCount ?? 0) +
            ' پیشنهاد',
        ),
      );
      p.append(
        summary,
        button(
          'بررسی سفارش',
          'p5a-select-demand',
          () => {
            const scope = row.customerId ?? customer?.customerId;
            if (!scope) return;
            if (
              scope !== customer?.customerId &&
              !scopeCustomer({
                customerId: scope,
                ...(row.customerName ? { displayName: row.customerName } : {}),
                ...(row.customerCode ? { customerCode: row.customerCode } : {}),
              })
            )
              return;
            return selectDemand(row.orderId);
          },
          false,
          true,
          row.orderId,
        ),
      );
      demands.append(p);
    }
    if (r.data.nextCursor)
      demands.append(
        button('صفحه بعد سفارش‌ها', 'p5a-more-demand', () =>
          loadDemand(r.data.nextCursor, value, history),
        ),
      );
  }
  function searchControl(
    target: HTMLElement,
    label: string,
    id: string,
    action: (value: string) => Promise<void>,
    value = '',
  ) {
    const search = field(label, id);
    search.input.type = 'search';
    search.input.dir = 'auto';
    search.input.maxLength = 128;
    search.input.value = value;
    const form = node('form');
    form.className = 'planning-search';
    const submit = button('جست‌وجو', id + '-search', () => {});
    submit.type = 'submit';
    submit.className = 'secondary';
    form.append(search.label, submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (sending || confirmation) return;
      void action(search.input.value.trim()).catch((error) => {
        if (!(error instanceof Superseded) && deps.canUse()) note(deps.error(error), true);
      });
    });
    target.append(form);
  }
  function itemSummary(item: Demand['items'][number]) {
    const label =
      { SHEET: 'ورق', COIL: 'کلاف', ANGLE: 'نبشی', BEAM: 'تیرآهن', OTHER: 'سایر' }[item.type] ??
      item.type;
    const quantity = item.requestedPieces
      ? item.requestedPieces + ' عدد'
      : (item.demandedKg ?? '—') + ' کیلوگرم';
    const dims =
      item.dimensionsMm &&
      [
        item.dimensionsMm.thickness && 'ضخامت ' + item.dimensionsMm.thickness,
        item.dimensionsMm.width && 'عرض ' + item.dimensionsMm.width,
        item.dimensionsMm.length && 'طول ' + item.dimensionsMm.length,
      ]
        .filter(Boolean)
        .join(' · ');
    return (
      label +
      ' · ' +
      quantity +
      (item.remainingRequestedPieces
        ? ' · باقیماندهٔ تقاضا ' + item.remainingRequestedPieces + ' عدد'
        : '') +
      (dims ? ' · ' + dims + ' میلی‌متر' : '')
    );
  }
  async function selectDemand(orderId: string) {
    if (confirmation || sending) return;
    const r = await read<Demand>('demand/detail', { orderId });
    demand = r.data;
    showPage('demand');
    heading.focus();
    demandRegion.replaceChildren(node('h3', 'بررسی سفارش دریافتی'));
    const customerInfo = node('fieldset');
    customerInfo.append(node('legend', 'مشتری و سفارش'));
    customerInfo.append(node('p', demand.customerName ?? customer?.displayName ?? 'مشتری'));
    if (demand.customerCode ?? customer?.customerCode)
      line(customerInfo, 'کد مشتری', (demand.customerCode ?? customer?.customerCode)!);
    customerInfo.append(
      node(
        'small',
        (demand.productionAuthorized === false ? 'زمان دریافت درخواست · ' : 'تأیید فروش · ') +
          localTime(
            demand.productionAuthorized === false
              ? (demand.incomingAt ?? demand.confirmedAt)
              : demand.confirmedAt,
          ),
      ),
    );
    line(customerInfo, 'شماره سفارش', demand.orderNumber ?? 'در انتظار شماره سفارش');
    customerInfo.append(
      node(
        'p',
        demand.planningRejection
          ? 'ردشده توسط برنامه‌ریزی'
          : demand.productionAuthorized === false
            ? 'در انتظار تأیید فروش برای ساخت'
            : 'تأییدشده برای ساخت',
      ),
    );
    demandRegion.append(customerInfo);
    if (demand.planningRejection) {
      const rejection = node('fieldset');
      rejection.append(node('legend', 'دلیل رد سفارش'), node('p', demand.planningRejection.reason));
      demandRegion.append(rejection);
    }
    referralNotes(demandRegion);
    if (demand.assessmentId) {
      const evidence = node('details');
      evidence.append(node('summary', 'ارزیابی فروش: ساخت'));
      line(evidence, 'شناسه ارزیابی', demand.assessmentId);
      if (demand.assessmentObservedAt)
        line(evidence, 'زمان ثبت ارزیابی', demand.assessmentObservedAt);
      demandRegion.append(evidence);
    }
    demandRegion.append(
      node(
        'p',
        demand.massStatus === 'REQUIRES_TECHNICAL_ASSESSMENT'
          ? 'تقاضا تأیید شده است. برای شروع تولید، ابتدا سازگاری ماده و وزن مورد نیاز باید به‌صورت فنی تعیین شود.'
          : 'پیش از ساخت سفارش تولید، سفارش‌های مرتبط و مواد مورد نیاز را بررسی کنید.',
      ),
    );
    for (const item of demand.items) {
      const p = node('fieldset');
      p.append(
        node('legend', 'مشخصات محصول'),
        node('p', itemSummary(item)),
        node('span', item.allowPartialShipment ? ' · ارسال جزئی مجاز' : ' · ارسال جزئی مجاز نیست'),
      );
      const id = node('details');
      id.append(node('summary', 'شناسهٔ فنی قلم'), exact(item.id));
      p.append(id);
      if (item.requestedPieces) {
        p.className = 'sales-piece-demand';
        line(p, 'تعداد درخواستی (عدد)', item.requestedPieces);
        for (const [label, value] of [
          ['ضخامت (mm)', item.dimensionsMm?.thickness],
          ['عرض (mm)', item.dimensionsMm?.width],
          ['طول (mm)', item.dimensionsMm?.length],
          ['گرید', item.grade],
        ])
          if (value) line(p, label!, value);
        if (item.deliveryInstructions) p.append(node('p', item.deliveryInstructions));
      } else if (item.demandedKg) line(p, 'تقاضا (kg)', item.demandedKg);
      demandRegion.append(p);
      if (item.description) {
        const description = node('div');
        description.className = 'exact-multiline';
        // A pre element preserves newline evidence while inline style remains prohibited.
        description.append(node('p', 'شرح و مشخصات درخواست مشتری'), node('pre', item.description));
        p.append(description);
      }
      const candidates = demand.makeCandidates?.filter((candidate) => candidate.itemId === item.id);
      if (candidates?.length) {
        const proposal = node('fieldset');
        proposal.append(
          node('legend', `مواد پیشنهادی فروش (${candidates.length})`),
          node(
            'p',
            'برای استفاده از مواد، سازگاری فنی و موجودی روز را در برنامه‌ریزی بررسی کنید. پیشنهاد فروش تعهد موجودی ایجاد نمی‌کند.',
          ),
        );
        for (const candidate of candidates) {
          const row = node('div');
          if (candidate.internalCode) {
            line(row, 'کد واحد پیشنهادی', candidate.internalCode);
            const identity = node('details');
            identity.append(node('summary', 'شناسهٔ فنی واحد'), exact(candidate.unitId));
            row.append(identity);
          } else row.append(technical('ارجاع فنی واحد پیشنهادی', candidate.unitId));
          line(row, 'نوع ماده', candidate.kind);
          if (candidate.locationLabel) row.append(node('p', candidate.locationLabel));
          for (const [label, value] of [
            ['کد محصول', candidate.productCode],
            ['عرض (m)', candidate.widthM],
            ['ضخامت (mm)', candidate.thicknessMm],
            ['طول (m)', candidate.lengthM],
            ['گرید', candidate.grade],
          ])
            if (value) line(row, label!, value);
          line(row, 'وزن قابل استفاده هنگام ارزیابی (kg)', candidate.availableKg);
          if (candidate.eligible && candidate.currentAvailableKg !== undefined)
            line(row, 'وزن قابل استفاده در مشاهده کنونی (kg)', candidate.currentAvailableKg);
          else row.append(node('p', 'این واحد اکنون واجد شرایط نیست. ماده جایگزین را بررسی کنید.'));
          proposal.append(row);
        }
        demandRegion.append(proposal);
      } else {
        const proposal = node('fieldset');
        proposal.append(
          node('legend', 'مواد پیشنهادی فروش و موجودی'),
          node('p', 'مواد اولیه پیشنهادی از فروش ثبت نشده است. انتخاب ماده با برنامه‌ریزی است.'),
        );
        demandRegion.append(proposal);
      }
      productionForItem(
        orderId,
        item,
        demand.productionOrders?.filter((o) => o.itemId === item.id) ?? [],
      );
    }
    if (demand.productionAuthorized !== false && !demand.planningRejection)
      await fulfillmentActions(orderId);
    rejectionAction();
  }
  async function fulfillmentActions(orderId: string) {
    const region = node('fieldset');
    region.id = 'production-fulfillment';
    region.append(node('legend', 'اعلام تکمیل تولید سفارش'));
    demandRegion.append(region);
    try {
      const preview = await read<{
        salesOrderId: string;
        lines: {
          itemId: string;
          eligible: boolean;
          declared: boolean;
          reason?: 'DECLARED' | 'NO_ORDERS' | 'INCOMPLETE_WORK' | 'MATERIAL_UNRESOLVED';
          evidenceBinding?: string;
          orders: {
            orderId: string;
            state: string;
            operationCount: number;
            completedOperations: number;
            finalProductFacts: number;
            materialResolved: boolean;
            finalOutputKg?: string;
          }[];
        }[];
      }>('fulfillment/preview', { salesOrderId: orderId });
      if (preview.data.salesOrderId !== orderId || !demand || demand.orderId !== orderId)
        throw new Superseded();
      const choices: { input: HTMLInputElement; itemId: string; evidenceBinding: string }[] = [];
      for (const [index, item] of demand.items.entries()) {
        const status = preview.data.lines.find((candidate) => candidate.itemId === item.id);
        const card = node('div');
        card.className = 'production-fulfillment-line';
        card.append(node('strong', `قلم ${index + 1}: ${item.description || itemSummary(item)}`));
        if (!status) card.append(node('p', 'وضعیت تکمیل این قلم در دسترس نیست.'));
        else {
          card.append(
            node(
              'p',
              status.declared
                ? 'تکمیل تولید این قلم قبلاً اعلام شده است.'
                : status.eligible
                  ? 'همهٔ کارهای مرتبط برای بررسی آماده است.'
                  : status.reason === 'NO_ORDERS'
                    ? 'برای این قلم دستور تولید ثبت نشده است.'
                    : status.reason === 'MATERIAL_UNRESOLVED'
                      ? 'تحویل یا گزارش مواد این قلم هنوز تعیین تکلیف نشده است.'
                      : 'کار یا گزارش مرتبط هنوز تکمیل نشده است.',
            ),
          );
          if (status.orders.length) {
            const list = node('ul');
            for (const order of status.orders)
              list.append(
                node(
                  'li',
                  `${stateNames[order.state] ?? 'وضعیت نامشخص'}؛ عملیات تکمیل‌شده: ${order.completedOperations} از ${order.operationCount}؛ رویداد محصول نهایی: ${order.finalProductFacts}؛ وزن ثبت‌شده محصول نهایی: ${order.finalOutputKg ?? 'ناموجود'} کیلوگرم؛ ${order.materialResolved ? 'در موارد بررسی‌شده، تخصیص باز یا امانت فعال یافت نشد' : 'وضعیت مواد نیازمند بررسی'}`,
                ),
              );
            card.append(list);
          } else card.append(node('p', 'دستور تولید مرتبط برای این قلم ثبت نشده است.'));
          if (status.eligible && !status.declared && status.evidenceBinding) {
            const label = node('label', 'انتخاب این قلم برای اعلام تکمیل'),
              input = node('input');
            input.type = 'checkbox';
            label.prepend(input);
            card.append(label);
            choices.push({ input, itemId: item.id, evidenceBinding: status.evidenceBinding });
          }
        }
        region.append(card);
      }
      if (!choices.length) return;
      const batch = button('انتخاب همهٔ قلم‌های آماده', 'p5a-fulfillment-select-all', () => {
        for (const choice of choices) choice.input.checked = true;
      });
      const submit = button(
        'بررسی و اعلام تکمیل تولید',
        'p5a-fulfillment-declare',
        (trigger) => {
          const lines = choices
            .filter((choice) => choice.input.checked)
            .map(({ itemId, evidenceBinding }) => ({ itemId, evidenceBinding }));
          if (!lines.length) {
            note('ابتدا دست‌کم یک قلم آماده را انتخاب کنید.', true);
            return;
          }
          return prepare('DeclareProductionFulfillment', orderId, { lines }, trigger);
        },
        true,
      );
      region.append(batch, submit);
    } catch (error) {
      if (error instanceof Superseded) throw error;
      region.append(node('p', 'وضعیت تکمیل تولید دریافت نشد؛ سفارش را تازه‌سازی کنید.'));
    }
  }
  function productionForItem(
    orderId: string,
    item: Demand['items'][number],
    related: NonNullable<Demand['productionOrders']>,
  ) {
    const area = node('fieldset');
    area.className = 'planning-item-actions';
    area.append(node('legend', 'اقدام برنامه‌ریزی'));
    for (const row of related)
      area.append(
        button(
          ['DRAFT', 'PLANNED'].includes(row.state) ? 'ادامه برنامه‌ریزی' : 'مشاهده دستور مرتبط',
          'p5a-select-order',
          () => loadDetail(row.id),
          false,
          true,
          row.id,
        ),
        node('span', stateNames[row.state] ?? row.state),
        technical('ارجاع فنی دستور مرتبط', row.id),
      );
    const incomplete = !!demand?.hasMoreProductionOrders;
    if (demand?.planningRejection) {
      area.append(node('p', 'سفارش ردشده مجاز به ورود به تولید نیست.'));
      demandRegion.append(area);
      return;
    }
    const separate = related.length > 0 || incomplete;
    if (incomplete)
      area.append(
        button('مشاهدهٔ همهٔ دستورهای مرتبط', 'p5a-all-related', () => {
          if (!leaveEdits()) return;
          fenceReads();
          showPage('planning');
          return loadOrders(undefined, orderId);
        }),
      );
    const create = separate && !item.remainingRequestedPieces ? node('details') : node('div');
    if (separate && !item.remainingRequestedPieces)
      create.append(
        node('summary', 'ثبت دستور جداگانه برای این قلم'),
        node(
          'p',
          'دستورهای مرتبط را بررسی کنید. مقدار باقیماندهٔ قابل تقسیم در این نما محاسبه نمی‌شود.',
        ),
      );
    const kg = field(
      'وزن برنامه‌ریزی‌شدهٔ ورودی (کیلوگرم)',
      'p5a-material-basis-kg' + (demand!.items.length === 1 ? '' : '-' + item.id),
    );
    kg.input.inputMode = 'decimal';
    kg.input.maxLength = 39;
    const basis = node('textarea');
    basis.id = 'p5a-material-basis-note' + (demand!.items.length === 1 ? '' : '-' + item.id);
    basis.rows = 3;
    basis.dir = 'auto';
    if (item.requestedPieces) {
      const trackBasis = () => {
        basisDirty = !!kg.input.value || !!basis.value;
      };
      kg.input.addEventListener('input', trackBasis);
      basis.addEventListener('input', trackBasis);
    }
    const basisLabel = node('label', 'مبنای فنی وزن ورودی');
    basisLabel.append(basis);
    const error = node('p');
    error.id = basis.id + '-error';
    const reviewedMaterials = new Map<string, { material: Material; weight: HTMLInputElement }>();
    const materialSelection = node('fieldset');
    materialSelection.append(node('legend', 'انتخاب ماده در بررسی سفارش'));
    const selected = node('div', 'ماده‌ای انتخاب نشده است.');
    selected.setAttribute('aria-live', 'polite');
    const candidates = node('div');
    const choose = (material: Material) => {
      if (reviewedMaterials.has(material.unitId)) return;
      if (reviewedMaterials.size >= 16) {
        error.textContent = 'حداکثر ۱۶ ماده را در این بررسی انتخاب کنید.';
        return;
      }
      basisDirty = true;
      if (!reviewedMaterials.size) selected.replaceChildren();
      const entry = node('fieldset');
      entry.append(node('legend', 'ماده انتخاب‌شده: ' + (material.internalCode ?? 'واحد موجودی')));
      line(entry, 'موجودی قابل انتخاب (kg)', material.kg);
      const weight = field(
        'وزن تخصیص برنامه‌ای این ماده (kg)',
        'p5a-review-allocation-kg-' + item.id + '-' + material.unitId,
      );
      weight.input.maxLength = 39;
      weight.input.inputMode = 'decimal';
      const planned = [...reviewedMaterials.values()].reduce(
        (sum, row) => sum + (planningKg(row.weight.value) ?? 0n),
        0n,
      );
      const required =
        planningKg(item.requestedPieces ? kg.input.value : (item.demandedKg ?? '')) ?? 0n;
      const available = planningKg(material.kg)!;
      weight.input.value = displayPlanningKg(
        required > planned && required - planned < available ? required - planned : available,
      );
      weight.input.setAttribute('aria-describedby', error.id);
      weight.input.addEventListener('input', () => {
        basisDirty = true;
      });
      reviewedMaterials.set(material.unitId, { material, weight: weight.input });
      const remove = button(
        'حذف از انتخاب و جایگزینی',
        'p5a-review-remove-material',
        () => {
          reviewedMaterials.delete(material.unitId);
          entry.remove();
          basisDirty = true;
          if (!reviewedMaterials.size) selected.textContent = 'ماده‌ای انتخاب نشده است.';
        },
        false,
        true,
        material.unitId,
      );
      remove.className = 'secondary';
      entry.append(weight.label, remove);
      selected.append(entry);
      error.replaceChildren();
    };
    const discover = async (nominated: boolean, cursor?: string, value?: string) => {
      const reply = await read<Page<Material>>(
        'materials/query',
        {
          orderId,
          limit: 25,
          ...(cursor ? { cursor } : {}),
          filters: nominated
            ? {
                unitIds: demand!
                  .makeCandidates!.filter((row) => row.itemId === item.id)
                  .map((row) => row.unitId),
              }
            : value
              ? { internalCode: value }
              : {},
        },
        'review-materials-' + item.id,
      );
      if (page !== 'demand' || demand?.orderId !== orderId) throw new Superseded();
      candidates.replaceChildren();
      if (!reply.data.items.length)
        candidates.append(node('p', 'ماده واجد شرایطی یافت نشد؛ ماده جایگزین را جست‌وجو کنید.'));
      for (const material of reply.data.items) {
        const row = node('article');
        row.className = 'planning-row planning-material';
        row.append(
          node('strong', material.internalCode ?? 'واحد موجودی'),
          node(
            'p',
            [
              material.kind,
              material.widthM && 'عرض ' + material.widthM + ' m',
              material.thicknessMm && 'ضخامت ' + material.thicknessMm + ' mm',
              material.lengthM && 'طول ' + material.lengthM + ' m',
              material.grade,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        );
        line(row, 'موجودی کنونی (kg)', material.kg);
        if (material.locationLabel) row.append(node('p', material.locationLabel));
        row.append(
          button(
            'انتخاب ماده',
            'p5a-review-select-material',
            () => choose(material),
            false,
            true,
            material.unitId,
          ),
        );
        candidates.append(row);
      }
      if (reply.data.nextCursor)
        candidates.append(
          button('صفحه بعد مواد', 'p5a-review-more-materials', () =>
            discover(nominated, reply.data.nextCursor, value),
          ),
        );
    };
    if (demand!.makeCandidates?.some((row) => row.itemId === item.id))
      materialSelection.append(
        button('بررسی و پذیرش مواد پیشنهادی فروش', 'p5a-review-proposals', () => discover(true)),
      );
    const replace = button('انتخاب یا جایگزینی ماده از موجودی', 'p5a-review-inventory', () =>
      discover(false),
    );
    replace.className = 'secondary';
    materialSelection.append(replace);
    searchControl(
      materialSelection,
      'جست‌وجوی کد داخلی ماده',
      'p5a-review-material-search-' + item.id,
      (value) => discover(false, undefined, value),
    );
    materialSelection.append(candidates, selected, error);
    create.append(materialSelection);
    if (demand?.productionAuthorized === false) {
      create.append(
        node(
          'p',
          'انتخاب موقت برای بررسی؛ پس از تأیید فروش دوباره بررسی و ثبت می‌شود. ثبت نتیجه بررسی، مجوز ساخت یا تخصیص ایجاد نمی‌کند.',
        ),
      );
      area.append(create);
      demandRegion.append(area);
      return;
    }
    kg.input.setAttribute('aria-describedby', error.id);
    basis.setAttribute('aria-describedby', error.id);
    if (item.requestedPieces)
      create.append(
        node(
          'p',
          'تعداد سفارش ثابت می‌ماند. وزن ورودی و مبنای فنی شامل مواد، روش ساخت و برآورد پرت را ثبت کنید.',
        ),
        kg.label,
        basisLabel,
        error,
      );
    create.append(
      button(
        separate ? 'ایجاد دستور جداگانه و تعریف مسیر' : 'ادامه به تعریف مسیر و دستور ایستگاه‌ها',
        'p5a-draft',
        (b) => {
          const amount = kg.input.value.trim();
          const justification = basis.value.trim();
          if (!reviewedMaterials.size) {
            error.textContent = 'ماده مناسب را از پیشنهاد فروش یا موجودی انتخاب کنید.';
            materialSelection.append(error);
            return;
          }
          for (const { material, weight } of reviewedMaterials.values()) {
            const value = planningKg(weight.value.trim());
            if (!value || value > planningKg(material.kg)!)
              return invalidField(
                weight,
                error,
                'وزن تخصیص باید مثبت و حداکثر موجودی این ماده باشد.',
              );
          }
          if (item.requestedPieces && !planningKg(amount))
            return invalidField(kg.input, error, 'وزن ورودی مثبت و دقیق را وارد کنید.');
          if (
            item.requestedPieces &&
            (!justification ||
              [...justification].length > 1000 ||
              new TextEncoder().encode(justification).length > 3000)
          )
            return invalidField(basis, error, 'مبنای فنی کوتاه و مشخص وارد کنید.');
          return prepare(
            'DraftProductionOrder',
            crypto.randomUUID(),
            {
              salesOrderId: orderId,
              itemId: item.id,
              initialMaterials: [...reviewedMaterials.values()].map(({ material, weight }) => ({
                allocationId: crypto.randomUUID(),
                unitId: material.unitId,
                kg: weight.value.trim(),
              })),
              ...(!separate || item.remainingRequestedPieces ? { initialOnly: true } : {}),
              ...(item.requestedPieces
                ? { materialBasis: { plannedInputKg: amount, basis: justification } }
                : {}),
            },
            b,
          );
        },
        true,
        true,
        item.id,
      ),
    );
    area.append(create);
    demandRegion.append(area);
  }
  async function loadStations() {
    type StationRow = {
      station: PlanningStation;
      displayName: string;
      active: boolean;
      assignmentId?: string;
      operatorUsername?: string;
      operatorDisplayName?: string;
      assignedAt?: string;
      observedSessionActive: boolean;
      stationEntryAt?: string;
      pendingTaskCount: number;
      eligibleOperators: { accountId: string; username: string; displayName?: string }[];
    };
    documents.replaceChildren(node('h3', 'مدیریت مسئولیت ایستگاه‌ها'));
    const stationRows = await readAllStations<StationRow>();
    const summary = node(
      'p',
      `${stationRows.length.toLocaleString('fa-IR')} ایستگاه · ${stationRows.filter((r) => r.assignmentId).length.toLocaleString('fa-IR')} ایستگاه دارای مسئول`,
    );
    documents.append(
      summary,
      node('p', 'نشست فعال فقط وضعیت ورود به سامانه است و حضور فیزیکی را تأیید نمی‌کند.'),
    );
    for (const row of stationRows) {
      const stationName = row.displayName || stationNames[row.station] || row.station;
      stationNames[row.station] = stationName;
      const card = node('article');
      card.className = 'planning-row';
      card.append(
        node('h4', stationName),
        node('p', row.active ? 'ایستگاه فعال' : 'ایستگاه غیرفعال'),
        node(
          'p',
          row.assignmentId
            ? `مسئول: ${row.operatorDisplayName || row.operatorUsername}`
            : 'بدون مسئول',
        ),
      );
      card.append(
        node(
          'p',
          !row.assignmentId
            ? 'تعیین مسئول لازم است'
            : row.observedSessionActive
              ? 'نشست فعال در سامانه'
              : 'مسئول تعیین‌شده؛ بدون نشست فعال',
        ),
      );
      if (row.assignedAt) card.append(node('p', 'زمان تعیین مسئول: ' + localTime(row.assignedAt)));
      card.append(
        node(
          'p',
          'آخرین ورود ثبت‌شده به ایستگاه: ' +
            (row.stationEntryAt ? localTime(row.stationEntryAt) : 'ثبت نشده'),
        ),
      );
      card.append(node('p', 'کارهای در انتظار: ' + row.pendingTaskCount.toLocaleString('fa-IR')));
      if (!row.active) {
        card.append(node('p', 'برای تعیین مسئول، ابتدا مدیر سامانه باید ایستگاه را فعال کند.'));
        if (row.assignmentId)
          card.append(
            button(
              'پایان مسئولیت',
              'p5a-station-end',
              async () => {
                if (
                  window.confirm(
                    'مسئولیت این ایستگاه پایان یابد؟ کارها و سوابق ایستگاه حفظ می‌شوند.',
                  )
                )
                  await stationWrite('EndStationResponsibility', row.assignmentId!, {});
              },
              true,
              true,
              row.station,
            ),
          );
        documents.append(card);
        continue;
      }
      const label = node('label', 'اپراتور واجد شرایط'),
        select = node('select');
      select.id = 'p5a-station-operator-' + row.station;
      const empty = node('option', 'انتخاب اپراتور');
      empty.value = '';
      select.append(empty);
      for (const person of row.eligibleOperators) {
        const option = node('option', person.displayName || person.username);
        option.value = person.accountId;
        select.append(option);
      }
      label.append(select);
      card.append(label);
      const change = button(
        row.assignmentId ? 'تغییر مسئول' : 'تعیین مسئول',
        'p5a-station-assign',
        async () => {
          if (
            !select.value ||
            !window.confirm(
              `مسئول ایستگاه «${stationName}» تغییر کند؟ تغییر هنگام کار در حال اجرا مجاز نیست.`,
            )
          )
            return;
          await stationWrite('SetStationResponsibility', crypto.randomUUID(), {
            station: row.station,
            operatorAccountId: select.value,
            expectedAssignmentId: row.assignmentId ?? null,
          });
        },
        true,
        false,
        row.station,
      );
      select.addEventListener('change', () => {
        change.dataset.enabled = String(!!select.value);
        update();
      });
      card.append(change);
      if (row.assignmentId)
        card.append(
          button(
            'پایان مسئولیت',
            'p5a-station-end',
            async () => {
              if (
                window.confirm('مسئولیت این ایستگاه پایان یابد؟ کارها و سوابق ایستگاه حفظ می‌شوند.')
              )
                await stationWrite('EndStationResponsibility', row.assignmentId!, {});
            },
            true,
            true,
            row.station,
          ),
        );
      if (!row.eligibleOperators.length)
        card.append(node('p', 'اپراتور واجد شرایط برای انتخاب موجود نیست.'));
      documents.append(card);
    }
  }
  async function stationWrite(
    command: 'SetStationResponsibility' | 'EndStationResponsibility',
    id: string,
    payload: Record<string, unknown>,
  ) {
    if (sending || deps.writeBlocked()) return;
    sending = true;
    update();
    let accepted = false,
      uncertain = false;
    try {
      const result = await deps.api<{ status: string; result?: { outcome: string } }>(
        '/production/v1/commands',
        JSON.parse(productionCommandBody(command, id, payload)) as object,
        undefined,
        controller.signal,
      );
      accepted = result.status === 'completed' && result.result?.outcome === 'accepted';
    } catch (error) {
      uncertain = true;
      note(deps.error(error), true);
    } finally {
      sending = false;
      update();
    }
    await loadStations();
    note(
      accepted
        ? 'مسئولیت ایستگاه ثبت شد.'
        : uncertain
          ? 'نتیجه درخواست قطعی نیست؛ وضعیت فعلی مسئولیت را بررسی کنید.'
          : 'ثبت تأیید نشد؛ وضعیت جاری ایستگاه را بررسی کنید.',
      !accepted,
    );
  }
  async function loadDispatches(cursor?: string) {
    type DispatchItem = {
      id: string;
      productionOrderId: string;
      customerId: string;
      routeVersion: number;
      branchName?: string;
      predecessorId: string;
      predecessorStation: PlanningStation;
      completedAt: string;
      destinationStation: PlanningStation;
      authorizationKind?: 'DISPATCH' | 'RESUMPTION';
      orderNumber?: string | null;
      predecessorDescription?: string | null;
      destinationDescription?: string | null;
    };
    documents.replaceChildren(node('h3', 'کارهای تکمیل‌شده در انتظار اعزام'));
    const result = await read<Page<DispatchItem>>('dispatches/query', {
      limit: 25,
      ...(cursor ? { cursor } : {}),
    });
    if (!result.data.items.length) documents.append(node('p', 'کاری در انتظار اعزام نیست.'));
    for (const item of result.data.items) {
      const card = node('article');
      card.className = 'planning-row';
      card.append(node('strong', item.branchName || 'مسیر تولید'));
      card.append(node('p', 'شماره سفارش: ' + (item.orderNumber || 'در دسترس نیست')));
      card.append(technical('شناسه فنی سفارش تولید', item.productionOrderId));
      card.append(
        node(
          'p',
          'کار تکمیل‌شده: ' + (stationNames[item.predecessorStation] ?? item.predecessorStation),
        ),
      );
      if (item.predecessorDescription) card.append(node('p', item.predecessorDescription));
      card.append(node('p', 'زمان تکمیل: ' + localTime(item.completedAt)));
      card.append(node('p', 'کار مقصد: ' + (item.destinationDescription || 'شرح در دسترس نیست')));
      card.append(
        node(
          'p',
          'ایستگاه مقصد: ' + (stationNames[item.destinationStation] ?? item.destinationStation),
        ),
      );
      card.append(
        button(
          item.authorizationKind === 'RESUMPTION' ? 'بررسی و اجازه ادامه' : 'بررسی و اعزام',
          'p5a-dispatch-task',
          (trigger) => {
            if (deps.customerChanged(item.customerId) === false) return;
            customer = { customerId: item.customerId };
            visibleOrderId = item.productionOrderId;
            dispatchReview = `${item.branchName || 'مسیر تولید'}: ${stationNames[item.predecessorStation] ?? item.predecessorStation} ← ${stationNames[item.destinationStation] ?? item.destinationStation}`;
            return prepare(
              item.authorizationKind === 'RESUMPTION'
                ? 'AuthorizeStationTaskResumption'
                : 'DispatchStationTask',
              item.predecessorId,
              {
                nextOperationId: item.id,
                expectedRouteVersion: item.routeVersion,
              },
              trigger,
            );
          },
          true,
          true,
          item.id,
        ),
      );
      documents.append(card);
    }
    if (result.data.nextCursor)
      documents.append(
        button('صفحه بعد کارهای در انتظار', 'p5a-more-dispatches', () =>
          loadDispatches(result.data.nextCursor),
        ),
      );
  }
  async function loadOrders(
    cursor?: string,
    salesOrderId?: string,
    exactOrderId?: string,
    view: 'planning' | 'released' | 'execution' | 'history' = 'planning',
  ) {
    if (!customer || confirmation || sending) return;
    const filters = {
      ...(salesOrderId ? { orderId: salesOrderId } : {}),
      ...(exactOrderId ? { productionOrderId: optionalId(exactOrderId) } : {}),
      ...(salesOrderId
        ? {}
        : view === 'released'
          ? { state: 'RELEASED' }
          : view === 'execution'
            ? { states: ['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'] }
            : view === 'history'
              ? { states: ['COMPLETED', 'CLOSED'] }
              : { states: ['DRAFT', 'PLANNED'] }),
    };
    documents.replaceChildren(
      node(
        'h3',
        salesOrderId
          ? 'دستورهای مرتبط با سفارش فروش'
          : view === 'released'
            ? 'دستورهای آزادشده'
            : view === 'execution'
              ? 'سفارش‌های در حال تولید'
              : view === 'history'
                ? 'سوابق تولید؛ تکمیل اجرا و بسته‌شدن نهایی'
                : 'دستورهای در حال برنامه‌ریزی',
      ),
    );
    queryControls(
      documents,
      'شناسه دقیق سفارش تولید (اختیاری)',
      'production-production-order-id',
      (v) => loadOrders(undefined, salesOrderId, v, view),
    );
    const exactField = documents.querySelector<HTMLInputElement>('#production-production-order-id');
    if (exactField) exactField.value = exactOrderId ?? '';
    const r = await read<Page<Order>>('orders/query', {
      limit: 25,
      ...(cursor ? { cursor } : {}),
      ...(Object.keys(filters).length ? { filters } : {}),
    });
    const rows = r.data.items.filter(
      (row) => salesOrderId || view !== 'planning' || ['DRAFT', 'PLANNED'].includes(row.state),
    );
    if (!rows.length) documents.append(node('p', 'دستور تولیدی در این صفحه پیدا نشد.'));
    for (const row of rows) {
      const p = node('div');
      p.className = 'planning-row';
      p.append(
        node('strong', row.customerName ?? customer.displayName ?? 'مشتری'),
        node('p', 'شماره سفارش: ' + (row.orderNumber ?? 'در انتظار شماره سفارش')),
        node('p', row.item ? itemSummary(row.item) : 'مشخصات محصول در جزئیات سفارش'),
        node('strong', stateNames[row.state] ?? row.state),
        node(
          'p',
          (row.blocked ? 'توقف اعلام‌شده در ایستگاه · ' : '') +
            (row.proposalCount ?? 0) +
            ' پیشنهاد ماده از فروش',
        ),
        node(
          'span',
          row.route?.map((s) => stationNames[s.station]).join(' ← ') ??
            'برای مسیر، جزئیات دستور را باز کنید.',
        ),
        button(
          'بازکردن سفارش تولید',
          'p5a-select-order',
          () => loadDetail(row.id),
          false,
          true,
          row.id,
        ),
      );
      documents.append(p);
    }
    if (r.data.nextCursor)
      documents.append(
        button('صفحه بعد سفارش تولید', 'p5a-more-orders', () =>
          loadOrders(r.data.nextCursor, salesOrderId, exactOrderId, view),
        ),
      );
  }
  async function loadDetail(productionOrderId: string, cursor?: string, preferred?: PlanningPage) {
    if (confirmation || sending) return;
    const r = await read<OrderDetail>('orders/detail', {
      productionOrderId,
      limit: 25,
      ...(cursor ? { cursor } : {}),
    });
    const changed = detail?.order.id !== productionOrderId;
    detail = r.data;
    for (const [operationId, draft] of instructionDrafts) {
      if (draft.orderId !== detail.order.id) continue;
      const current = detail.operations.find((row) => row.id === operationId);
      if (
        !current ||
        current.state === 'COMPLETED' ||
        (current.instruction?.revision ?? 0) !== draft.revision ||
        current.blockedEventId !== draft.blockedEventId
      )
        instructionDrafts.delete(operationId);
    }
    allocationsWhole = !cursor && !detail.allocations.nextCursor;
    visibleOrderId = productionOrderId;
    if (customer) deps.remember({ customerId: customer.customerId, orderId: productionOrderId });
    restoreRouteEditor();
    if (changed) {
      selectedMaterial = undefined;
      independentMaterials = false;
      materialWeight = '';
      materialRegion.replaceChildren();
    }
    if (changed || demand?.orderId !== detail.order.salesOrderId) {
      const source = await read<Demand>(
        'demand/detail',
        { orderId: detail.order.salesOrderId },
        'order-demand',
      );
      if (detail?.order.id !== productionOrderId) throw new Superseded();
      demand = source.data;
    }
    const next =
      preferred ??
      (cursor
        ? page
        : detail.order.state === 'DRAFT'
          ? 'route'
          : detail.order.state === 'PLANNED'
            ? detail.operations.some((op) => !op.instruction)
              ? 'route'
              : detail.allocations.items.some((a) => a.state === 'ASSIGNED')
                ? 'release'
                : 'material'
            : 'issue');
    showPage(next);
    renderDetail();
    if (next === 'material' && !cursor) await loadMaterials();
  }
  function renderDetail() {
    if (!detail || !customer) return;
    const { order, allocations, referrals } = detail;
    detailRegion.replaceChildren();
    const matching =
      demand?.orderId === order.salesOrderId
        ? demand.items.find((item) => item.id === order.itemId)
        : undefined;
    const summary = node('fieldset');
    summary.append(node('legend', 'مشتری و مشخصات سفارش'));
    line(
      summary,
      'شماره سفارش',
      order.orderNumber ?? demand?.orderNumber ?? 'در انتظار شماره سفارش',
    );
    summary.append(node('p', customer.displayName ?? demand?.customerName ?? 'مشتری'));
    if (matching) {
      summary.append(node('p', itemSummary(matching)));
      if (matching.grade) summary.append(node('p', 'گرید: ' + matching.grade));
      if (matching.description) {
        const description = node('details');
        description.append(
          node('summary', 'شرح و الزامات مشتری'),
          node('pre', matching.description),
        );
        description.className = 'exact-multiline';
        summary.append(description);
      }
      if (matching.deliveryInstructions)
        summary.append(node('p', 'دستور تحویل: ' + matching.deliveryInstructions));
    }
    detailRegion.append(summary);
    if (order.materialBasis) {
      line(summary, 'وزن برنامه‌ریزی‌شدهٔ ورودی (kg)', order.materialBasis.plannedInputKg);
      const evidence = node('details');
      evidence.append(node('summary', 'مبنای فنی وزن ورودی'), node('p', order.materialBasis.basis));
      summary.append(evidence);
    }
    if (page === 'route') {
      savedRoute(detailRegion);
      if (['DRAFT', 'PLANNED'].includes(order.state)) renderEditor();
      stationInstructions();
    }
    if (page === 'release') {
      savedRoute(detailRegion);
      detailRegion.append(
        node(
          'p',
          'مسیر ثبت‌شده پیش‌نیاز آزادسازی است. تخصیص مواد می‌تواند پیش یا پس از آزادسازی انجام شود.',
        ),
      );
      allocationGrid(detailRegion, false);
      detailRegion.append(
        button(
          'بازبینی آزادسازی',
          'p5a-release-order',
          (b) =>
            prepare(
              'ReleaseProductionOrder',
              order.id,
              { expectedRouteVersion: order.routeVersion },
              b,
            ),
          true,
          order.state === 'PLANNED' && !!order.route.length,
        ),
      );
    }
    if (page === 'material') {
      detailRegion.append(
        node(
          'p',
          'مسیر نسخهٔ ' +
            order.routeVersion +
            ' · ' +
            order.route.map((row) => stationNames[row.station]).join(' ← '),
        ),
      );
      allocationGrid(detailRegion, true);
      const reload = button('تازه‌سازی مواد', 'p5a-materials', () => loadMaterials());
      reload.className = 'secondary';
      detailRegion.append(reload);
      if (order.state === 'PLANNED')
        detailRegion.append(
          button('بازبینی آزادسازی', 'p5a-stage-release', () => goStage('release')),
        );
    }
    if (page === 'issue') {
      detailRegion.append(
        node(
          'p',
          'مسیر نسخهٔ ' +
            order.routeVersion +
            ' · ' +
            order.route.map((row) => stationNames[row.station]).join(' ← '),
        ),
      );
      allocationGrid(detailRegion, true);
      const assigned = allocations.items.filter((row) => row.state === 'ASSIGNED');
      const issued = allocations.items.filter((row) => row.state === 'ISSUED');
      const incomplete = allocations.items.some(
        (row) => row.state === 'PLANNED' || row.state === 'ASSIGNED',
      );
      const activity = node(
        'p',
        ['COMPLETED', 'CLOSED'].includes(order.state)
          ? 'سوابق تحویل و نگهداری واحدها برای این دستور در دسترس است.'
          : assigned.length
            ? 'مواد متصل‌شده آماده بررسی تحویل هستند.'
            : issued.length && !incomplete && allocationsWhole
              ? 'تحویل تخصیص‌های ثبت‌شده تکمیل شده است. وضعیت اجرا از کارتابل عملیات مشاهده می‌شود.'
              : 'تخصیص‌های ثبت‌شده و تحویل مواد را بررسی کنید.',
      );
      detailRegion.prepend(activity);
      if (preparationReady()) {
        detailRegion.prepend(node('h3', 'آماده ارجاع به اپراتور'));
        detailRegion.append(
          node(
            'p',
            'دستور آزادشده در کارتابل ایستگاه‌ها در دسترس است. عملیات از مسیر ثبت‌شده پیروی می‌کند.',
          ),
        );
        if (deps.viewExecution)
          detailRegion.append(
            button('مشاهده کارتابل اجرا', 'p5a-view-execution', () => deps.viewExecution?.()),
          );
        if (canOpenStage('material', order)) {
          const exception = node('details');
          exception.append(
            node('summary', 'مواد تکمیلی'),
            node(
              'p',
              'در صورت نیاز واقعی به مادهٔ دیگر، تخصیص برنامه‌ای جدید ثبت کنید. تحویل فیزیکی جداگانه تأیید می‌شود.',
            ),
            button('افزودن مواد تکمیلی', 'p5a-supplement', () => {
              independentMaterials = true;
              return goStage('material');
            }),
          );
          detailRegion.append(exception);
        }
      } else if (canOpenStage('material', order))
        detailRegion.append(
          button('انتخاب یا تکمیل مواد', 'p5a-materials', () => goStage('material')),
        );
      if (['IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state) || referrals.length) {
        const exceptions = node('details');
        exceptions.append(
          node('summary', 'ارجاع مدیریتی بین عملیات'),
          node(
            'p',
            'ارجاع مدیریتی سابقهٔ هماهنگی است. جابه‌جایی فیزیکی، پیشرفت عملیات و مصرف در این بخش ثبت نمی‌شوند.',
          ),
        );
        for (const r of referrals)
          exceptions.append(
            node('p', localTime(r.occurredAt)),
            technical('ارجاع فنی عملیات مقصد', r.nextOperationId),
          );
        if (['IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state)) {
          for (let i = 0; i < order.route.length - 1; i++) {
            const from = order.route[i]!,
              next = order.route[i + 1]!;
            exceptions.append(
              button(
                'ارجاع ' + stationNames[from.station] + ' به ' + stationNames[next.station],
                'p5a-referral',
                (b) => prepare('RecordStationReferral', from.id, { nextOperationId: next.id }, b),
                true,
                true,
                from.id,
              ),
            );
          }
        }
        detailRegion.append(exceptions);
      }
    }
    const refresh = button('تازه‌سازی وضعیت', 'p5a-refresh-order', () => {
      if (leaveEdits()) return loadDetail(order.id);
    });
    refresh.className = 'secondary';
    detailRegion.append(refresh);
    update();
  }
  function stationInstructions() {
    if (!detail) return;
    detailRegion.append(
      node('h3', 'دستور کار هر ایستگاه'),
      node(
        'p',
        'مدیر شرح کار، منبع ماده و مشخصات خروجی را تعیین می‌کند. اپراتور فقط نتیجه واقعی را گزارش می‌کند.',
      ),
    );
    const firstMissing = detail.operations.find(
      (op) => !op.instruction && op.state !== 'COMPLETED',
    );
    for (const op of detail.operations) {
      const previous = op.instruction;
      const draft = instructionDrafts.get(op.id);
      const editingOrderId = detail.order.id;
      const branchId = detail.order.route[op.index]?.branchId;
      const branch = detail.order.branches?.find((row) => row.id === branchId);
      const firstInBranch = branchId
        ? !detail.order.route.slice(0, op.index).some((row) => row.branchId === branchId)
        : op.index === 0;
      const terminal = !detail.order.route
        .slice(op.index + 1)
        .some((row) => row.branchId === branchId);
      const section = node('details');
      section.className = 'mes-instruction-editor';
      section.setAttribute('name', 'station-instruction-' + detail.order.id);
      section.open = op.id === firstMissing?.id;
      section.append(
        node(
          'summary',
          (branch ? branch.name + ' · ' : '') +
            stationNames[op.station] +
            ' · ' +
            (previous ? 'دستور نسخه ' + previous.revision : 'دستور ثبت نشده'),
        ),
      );
      if (op.state === 'COMPLETED' || ['COMPLETED', 'CLOSED'].includes(detail.order.state)) {
        section.append(node('p', previous?.description ?? 'سابقه تاریخی بدون دستور جدید'));
        detailRegion.append(section);
        continue;
      }
      if (op.blockedEventId && op.blockedReport) {
        const report = op.blockedReport;
        const reportSection = node('section');
        reportSection.append(
          node('h4', 'گزارش مشکل فعلی'),
          node(
            'p',
            'دلیل: ' +
              (stationReasonNames[report.data.reasonCode as keyof typeof stationReasonNames] ??
                report.data.reasonCode),
          ),
          node('p', report.data.reason),
          node('p', 'زمان گزارش: ' + localTime(report.occurredAt)),
        );
        if (report.data.observations)
          reportSection.append(node('h4', 'مشاهدات اپراتور'), node('p', report.data.observations));
        section.append(reportSection);
      }
      const form = node('form');
      form.className = 'form-grid';
      const labels = new Map<HTMLElement, HTMLElement>();
      function input(title: string, name: string, value = '') {
        const label = node('label', title),
          el = node('input');
        el.id = 'p5a-instruction-' + name + '-' + op.id;
        el.value = draft?.values.get(el.id) ?? value;
        label.append(el);
        form.append(label);
        labels.set(el, label);
        el.addEventListener('input', captureDraft);
        el.addEventListener('change', captureDraft);
        return el;
      }
      function select(title: string, name: string, choices: [string, string][], value: string) {
        const label = node('label', title),
          el = node('select');
        el.id = 'p5a-instruction-' + name + '-' + op.id;
        for (const [id, text] of choices) {
          const option = node('option', text);
          option.value = id;
          el.append(option);
        }
        el.value = draft?.values.get(el.id) ?? value;
        label.append(el);
        form.append(label);
        labels.set(el, label);
        el.addEventListener('change', captureDraft);
        return el;
      }
      const description = input('شرح دستور (الزامی)', 'description', previous?.description);
      description.required = true;
      description.maxLength = 1000;
      const mode = select(
        'نوع انجام',
        'mode',
        [
          ['PROCESS', 'انجام کار بدون تبدیل موجودی'],
          ['TRANSFORM', 'تبدیل ماده با ثبت وزن واقعی'],
        ],
        previous?.mode ?? 'PROCESS',
      );
      const source = select(
        'منبع مجاز ماده',
        'source',
        firstInBranch
          ? [['ISSUED', 'مواد تحویل‌شده به تولید']]
          : [
              ['PREDECESSOR', 'خروجی معتبر ایستگاه پیشین'],
              ['ISSUED', 'مواد تحویل‌شده به تولید'],
            ],
        previous?.input.kind ?? (firstInBranch ? 'ISSUED' : 'PREDECESSOR'),
      );
      const max = input('حداکثر مصرف مجاز (کیلوگرم)', 'max', previous?.maxInputKg);
      const inputChoice = select(
        'دامنهٔ مواد تعیین‌شده',
        'input-choice',
        branch
          ? [['SELECTED', 'فقط واحدهای انتخاب‌شدهٔ این شاخه']]
          : [
              ['ALL', 'مواد تحویل‌شدهٔ همین سفارش'],
              ['SELECTED', 'فقط واحدهای انتخاب‌شده'],
            ],
        branch || previous?.input.unitIds ? 'SELECTED' : 'ALL',
      );
      const pickedInputs = new Set(draft?.unitIds ?? previous?.input.unitIds ?? []),
        materialChoices = node('fieldset');
      materialChoices.append(node('legend', 'واحدهای مجاز این ایستگاه'));
      for (const allocation of detail.allocations.items)
        if (allocation.unitId && ['ASSIGNED', 'ISSUED'].includes(allocation.state)) {
          const label = node('label'),
            check = node('input');
          check.type = 'checkbox';
          check.checked = pickedInputs.has(allocation.unitId);
          check.id = 'p5a-instruction-unit-' + op.id + '-' + allocation.unitId;
          label.append(
            check,
            node(
              'span',
              (allocation.source?.internalCode ?? 'واحد تخصیص‌یافته') +
                ' · ' +
                allocation.kg +
                ' کیلوگرم',
            ),
          );
          materialChoices.append(label);
          check.addEventListener('change', () => {
            if (check.checked) pickedInputs.add(allocation.unitId!);
            else pickedInputs.delete(allocation.unitId!);
            captureDraft();
          });
        }
      if (materialChoices.children.length === 1)
        materialChoices.append(
          node('p', 'برای انتخاب واحد معین، ابتدا ماده را تخصیص دهید و به این مرحله بازگردید.'),
        );
      form.append(materialChoices);
      const sourceError = node('p');
      sourceError.id = 'p5a-instruction-source-error-' + op.id;
      sourceError.className = 'mes-field-error';
      sourceError.hidden = true;
      form.append(sourceError);
      const sourcesVisible = () => {
        labels.get(inputChoice)!.hidden = source.value !== 'ISSUED';
        materialChoices.hidden = source.value !== 'ISSUED' || inputChoice.value !== 'SELECTED';
      };
      source.addEventListener('change', sourcesVisible);
      inputChoice.addEventListener('change', sourcesVisible);
      sourcesVisible();
      max.dir = 'ltr';
      max.inputMode = 'decimal';
      const kind = select(
        'نوع خروجی مصوب',
        'kind',
        [
          ['COIL', 'کویل'],
          ['SHEET', 'ورق'],
          ['ANGLE', 'نبشی'],
          ['BEAM', 'تیرآهن'],
          ['OTHER', 'سایر'],
        ],
        previous?.output?.kind ?? 'SHEET',
      );
      const output = input('شرح خروجی مصوب', 'output', previous?.output?.description);
      const width = input(
        'عرض خروجی (میلی‌متر، اختیاری)',
        'width',
        previous?.output?.dimensionsMm?.width,
      );
      const length = input(
        'طول خروجی (میلی‌متر، اختیاری)',
        'length',
        previous?.output?.dimensionsMm?.length,
      );
      const thickness = input(
        'ضخامت خروجی (میلی‌متر، اختیاری)',
        'thickness',
        previous?.output?.dimensionsMm?.thickness,
      );
      const pieces = input(
        branch ? 'تعداد قطعات مصوب این شاخه' : 'تعداد قطعات مصوب (اختیاری)',
        'pieces',
        previous?.output?.pieces ?? branch?.requestedPieces,
      );
      const notes = input('توضیحات اجرایی (اختیاری)', 'notes', previous?.notes);
      function captureDraft() {
        if (detail?.order.id !== editingOrderId || !root.contains(form)) return;
        instructionDrafts.set(op.id, {
          orderId: editingOrderId,
          revision: previous?.revision ?? 0,
          ...(op.blockedEventId ? { blockedEventId: op.blockedEventId } : {}),
          values: new Map(
            [...labels.keys()].map((el) => [
              el.id,
              (el as HTMLInputElement | HTMLSelectElement).value,
            ]),
          ),
          unitIds: [...pickedInputs],
        });
      }
      function conditional() {
        const transform = mode.value === 'TRANSFORM';
        const approvedOutput = transform || terminal || !!previous?.output;
        labels.get(max)!.hidden = !transform;
        max.disabled = !transform;
        for (const el of [kind, output, width, length, thickness, pieces]) {
          labels.get(el)!.hidden = !approvedOutput;
          el.disabled = !approvedOutput;
        }
        max.required = transform;
        output.required = approvedOutput;
        pieces.required = !!branch && terminal;
      }
      mode.addEventListener('change', conditional);
      conditional();
      const submit = node('button', 'ثبت دستور ایستگاه');
      submit.type = 'submit';
      submit.id = 'p5a-instruction-save-' + op.id;
      submit.dataset.enabled = 'true';
      writes.add(submit);
      form.append(submit);
      form.addEventListener('input', captureDraft);
      form.addEventListener('change', captureDraft);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        if (
          source.value === 'ISSUED' &&
          inputChoice.value === 'SELECTED' &&
          (!pickedInputs.size || pickedInputs.size > 16)
        ) {
          sourceError.textContent = 'برای این دستور از ۱ تا ۱۶ واحد مجاز را انتخاب کنید.';
          sourceError.hidden = false;
          inputChoice.setAttribute('aria-invalid', 'true');
          inputChoice.setAttribute('aria-describedby', sourceError.id);
          inputChoice.focus();
          return;
        }
        sourceError.hidden = true;
        inputChoice.removeAttribute('aria-invalid');
        const dimensionsMm = {
          ...(width.value.trim() ? { width: width.value.trim() } : {}),
          ...(length.value.trim() ? { length: length.value.trim() } : {}),
          ...(thickness.value.trim() ? { thickness: thickness.value.trim() } : {}),
        };
        if (
          (mode.value === 'TRANSFORM' && !planningKg(max.value.trim())) ||
          ((mode.value === 'TRANSFORM' || terminal || !!previous?.output) &&
            (Object.values(dimensionsMm).some((v) => !planningKg(v)) ||
              (pieces.value.trim() && !/^[1-9][0-9]{0,19}$/u.test(pieces.value.trim()))))
        ) {
          note('وزن، ابعاد و تعداد قطعات باید مقادیر مثبت معتبر باشند.', true);
          return;
        }
        const instruction = {
          description: description.value.trim(),
          mode: mode.value,
          input: {
            kind: source.value,
            ...(source.value === 'ISSUED' && inputChoice.value === 'SELECTED'
              ? { unitIds: [...pickedInputs] }
              : {}),
          },
          ...(mode.value === 'TRANSFORM' ? { maxInputKg: max.value.trim() } : {}),
          ...(mode.value === 'TRANSFORM' || terminal || !!previous?.output
            ? {
                output: {
                  kind: kind.value,
                  description: output.value.trim(),
                  ...(Object.keys(dimensionsMm).length ? { dimensionsMm } : {}),
                  ...(pieces.value.trim() ? { pieces: pieces.value.trim() } : {}),
                },
              }
            : {}),
          ...(notes.value.trim() ? { notes: notes.value.trim() } : {}),
        };
        const revisingReleased = !!previous && !['DRAFT', 'PLANNED'].includes(detail!.order.state);
        if (revisingReleased && (!op.blockedEventId || !op.blockedReport)) {
          note('برای اصلاح دستور، گزارش مشکل را تازه‌سازی و دوباره بررسی کنید.', true);
          return;
        }
        void Promise.resolve()
          .then(() =>
            prepare(
              'SetStationInstruction',
              op.id,
              {
                expectedRevision: previous?.revision ?? 0,
                ...(revisingReleased ? { expectedBlockedEventId: op.blockedEventId } : {}),
                instruction,
              },
              submit,
            ),
          )
          .catch((error) => note(deps.error(error), true));
      });
      section.append(form);
      detailRegion.append(section);
    }
  }
  function savedRoute(parent: HTMLElement) {
    const { order, operations } = detail!;
    parent.append(node('h3', 'مسیر ثبت‌شده · نسخه ' + order.routeVersion));
    const route = node('ol');
    route.id = parent === confirmRegion ? 'p5a-confirm-route' : 'p5a-current-route';
    route.className = 'planning-route';
    const branchLists = new Map<string, HTMLElement>();
    for (const row of order.route) {
      const branch = order.branches?.find((branch) => branch.id === row.branchId);
      if (branch && !branchLists.has(branch.id)) {
        const group = node('li');
        group.className = 'production-branch';
        group.append(node('h4', branch.name + ' · ' + branch.requestedPieces + ' قطعه'));
        const list = node('ol');
        group.append(list);
        branchLists.set(branch.id, list);
        route.append(group);
      }
      const state = operations.find((operation) => operation.id === row.id)?.state;
      const li = node(
        'li',
        stationNames[row.station] + (state ? ' · ' + (stateNames[state] ?? state) : ''),
      );
      li.append(technical('ارجاع فنی عملیات', row.id));
      (branch ? branchLists.get(branch.id)! : route).append(li);
    }
    parent.append(order.route.length ? route : node('p', 'مسیر هنوز ثبت نشده است.'));
  }
  function allocationGrid(parent: HTMLElement, controls: boolean) {
    const { order, allocations } = detail!;
    parent.append(node('h3', allocationsWhole ? 'تخصیص‌های ثبت‌شده' : 'تخصیص‌های این صفحه'));
    if (!allocations.items.length) parent.append(node('p', 'تخصیصی ثبت نشده است.'));
    const total = allocations.items
      .filter((a) => a.state !== 'RELEASED')
      .reduce((sum, a) => sum + (planningKg(a.kg) ?? 0n), 0n);
    if (allocationsWhole && allocations.items.length) {
      line(parent, 'جمع وزن برنامه تخصیص (kg)', displayPlanningKg(total));
      const target = order.materialBasis && planningKg(order.materialBasis.plannedInputKg);
      if (target !== undefined)
        line(
          parent,
          'مانده تا وزن برنامهٔ ورودی (kg)',
          displayPlanningKg(target > total ? target - total : 0n),
        );
    }
    for (const a of allocations.items) {
      const row = node('div');
      row.className = 'production-allocation';
      row.dataset.allocationId = a.id;
      row.append(node('strong', stateNames[a.state] ?? a.state));
      line(row, 'وزن برنامه (kg)', a.kg);
      if (a.source?.internalCode) line(row, 'کد واحد', a.source.internalCode);
      if (a.unitId) row.append(technical('ارجاع فنی واحد', a.unitId));
      row.append(technical('ارجاع فنی تخصیص', a.id));
      if (a.state === 'ISSUED') {
        if (a.source?.physicalIssuedKg)
          line(row, 'وزن کل تحویل‌شده (kg)', a.source.physicalIssuedKg);
        if (a.source?.issuedAt)
          row.append(node('small', 'زمان تحویل · ' + localTime(a.source.issuedAt)));
        row.append(
          node(
            'p',
            a.source?.custody === 'ACTIVE'
              ? 'کل واحد در اختیار تولید است.'
              : a.source?.custody === 'COMPLETED'
                ? 'نگهداری واحد در این دستور پایان یافته است.'
                : 'تحویل واحد ثبت شده است.',
          ),
        );
      }
      if (controls && page === 'material' && a.state === 'PLANNED') {
        row.append(
          button(
            'اتصال مادهٔ انتخاب‌شده',
            'p5a-assign',
            (b) => {
              if (selectedMaterial)
                return prepare(
                  'AssignMaterialAllocation',
                  a.id,
                  { unitId: selectedMaterial.unitId },
                  b,
                );
            },
            true,
            !!selectedMaterial &&
              (planningKg(a.kg) ?? 0n) <= (planningKg(selectedMaterial.kg) ?? 0n),
            a.id,
          ),
        );
      }
      if (
        controls &&
        page === 'issue' &&
        a.state === 'ASSIGNED' &&
        ['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state)
      ) {
        row.append(
          button(
            'بازبینی تحویل کل واحد',
            'p5a-issue',
            async (b) => {
              const r = await read<Page<Material>>(
                'materials/query',
                { productionOrderId: order.id, limit: 10, filters: { unitId: a.unitId } },
                'issue-preview',
              );
              issuePreview = r.data.items.find((m) => m.unitId === a.unitId);
              if (!issuePreview) {
                note('واحد اکنون واجد شرایط تحویل نیست. وضعیت تخصیص را بازخوانی کنید.', true);
                return;
              }
              return prepare(
                'IssueAllocatedMaterial',
                a.id,
                {
                  expectedUnitId: issuePreview.unitId,
                  expectedPhysicalKg: issuePreview.kg,
                },
                b,
              );
            },
            true,
            true,
            a.id,
          ),
        );
      }
      if (controls && ['PLANNED', 'ASSIGNED'].includes(a.state)) {
        const release = button(
          'آزادکردن تخصیص تحویل‌نشده',
          'p5a-release-allocation',
          (b) => prepare('ReleaseMaterialAllocation', a.id, {}, b),
          true,
          true,
          a.id,
        );
        release.className = 'secondary';
        row.append(release);
      }
      parent.append(row);
    }
    if (allocations.nextCursor)
      parent.append(
        button('صفحهٔ بعد تخصیص‌ها', 'p5a-more-allocations', () =>
          loadDetail(order.id, allocations.nextCursor),
        ),
      );
  }
  function displayPlanningKg(amount: bigint) {
    const scale = 10n ** 18n;
    const whole = amount / scale;
    const fraction = (amount % scale).toString().padStart(18, '0').replace(/0+$/u, '');
    return whole.toString() + (fraction ? '.' + fraction : '');
  }
  function restoreRouteEditor() {
    if (!detail) return;
    editor = detail.order.route.map((row) => row.station);
    branchEditor = (detail.order.branches ?? []).map((branch) => ({
      ...branch,
      stations: detail!.order.route
        .filter((row) => row.branchId === branch.id)
        .map((row) => row.station),
    }));
  }
  function renderParallelEditor(region: HTMLElement, render: () => void) {
    const changed = () => {
      routeDirty = true;
      const save = region.querySelector<HTMLButtonElement>('#p5a-save-route');
      if (save) save.dataset.enabled = 'true';
      update();
    };
    region.append(
      node(
        'p',
        'هر شاخه سهم جداگانه‌ای از تعداد سفارش و مواد مستقل دارد. ایستگاه‌های هر شاخه به ترتیب اجرا می‌شوند.',
      ),
    );
    for (const [index, branch] of branchEditor.entries()) {
      const group = node('fieldset');
      group.className = 'production-branch';
      group.append(node('legend', branch.name || 'شاخه ' + (index + 1)));
      const nameLabel = node('label', 'نام شاخه');
      const name = node('input');
      name.id = 'p5a-branch-name-' + index;
      name.maxLength = 80;
      name.value = branch.name;
      name.addEventListener('input', () => {
        branch.name = name.value;
        changed();
      });
      nameLabel.append(name);
      const piecesLabel = node('label', 'سهم تعداد قطعه');
      const pieces = node('input');
      pieces.id = 'p5a-branch-pieces-' + index;
      pieces.inputMode = 'numeric';
      pieces.dir = 'ltr';
      pieces.value = branch.requestedPieces;
      pieces.addEventListener('input', () => {
        branch.requestedPieces = pieces.value;
        changed();
      });
      piecesLabel.append(pieces);
      group.append(nameLabel, piecesLabel);
      const list = node('ol');
      list.className = 'planning-route-editor';
      branch.stations.forEach((station, position) => {
        const row = node('li');
        row.append(node('span', stationNames[station]));
        for (const [label, delta] of [
          ['بالا', -1],
          ['پایین', 1],
        ] as const) {
          const move = button(
            label,
            'p5a-branch-move-' + index + '-' + position + '-' + delta,
            () => {
              [branch.stations[position], branch.stations[position + delta]] = [
                branch.stations[position + delta]!,
                branch.stations[position]!,
              ];
              routeDirty = true;
              render();
            },
            true,
            position + delta >= 0 && position + delta < branch.stations.length,
          );
          move.className = 'secondary';
          row.append(move);
        }
        const remove = button(
          'حذف ایستگاه',
          'p5a-branch-remove-' + index + '-' + position,
          () => {
            branch.stations.splice(position, 1);
            routeDirty = true;
            render();
          },
          true,
        );
        remove.className = 'secondary';
        row.append(remove);
        list.append(row);
      });
      group.append(list);
      const label = node('label', 'ایستگاه جدید در این شاخه');
      const select = node('select');
      select.id = 'p5a-branch-station-' + index;
      for (const station of configuredStations) {
        const option = node('option', stationNames[station]);
        option.value = station;
        select.append(option);
      }
      if (configuredStations[0]) select.value = configuredStations[0];
      label.append(select);
      group.append(
        label,
        button(
          'افزودن ایستگاه',
          'p5a-branch-add-station-' + index,
          () => {
            branch.stations.push(select.value);
            routeDirty = true;
            render();
          },
          true,
          configuredStations.length > 0 &&
            branchEditor.reduce((sum, row) => sum + row.stations.length, 0) < 16,
        ),
      );
      if (branchEditor.length > 2) {
        const remove = button(
          'حذف شاخه',
          'p5a-branch-remove-' + index,
          () => {
            branchEditor.splice(index, 1);
            routeDirty = true;
            render();
          },
          true,
        );
        remove.className = 'secondary';
        group.append(remove);
      }
      region.append(group);
    }
    const add = button(
      'افزودن شاخهٔ دیگر',
      'p5a-add-branch',
      () => {
        branchEditor.push({
          id: crypto.randomUUID(),
          name: 'شاخه ' + (branchEditor.length + 1),
          requestedPieces: '',
          stations: [],
        });
        routeDirty = true;
        render();
      },
      true,
      branchEditor.length < 4,
    );
    add.className = 'secondary';
    region.append(
      add,
      button(
        'ثبت مسیرهای موازی',
        'p5a-save-route',
        (b) => {
          if (!detail) return;
          const demandItem = demand?.items.find((row) => row.id === detail!.order.itemId);
          if (
            branchEditor.some(
              (branch) =>
                !branch.name.trim() ||
                !/^[1-9][0-9]{0,19}$/u.test(branch.requestedPieces) ||
                !branch.stations.length,
            ) ||
            !demandItem?.requestedPieces ||
            branchEditor.reduce((sum, branch) => sum + BigInt(branch.requestedPieces), 0n) !==
              BigInt(demandItem.requestedPieces)
          ) {
            note(
              'برای هر شاخه نام، ایستگاه و تعداد مثبت وارد کنید؛ جمع سهم شاخه‌ها باید برابر تعداد قطعات سفارش باشد.',
              true,
            );
            return;
          }
          return prepare(
            'PlanProductionOrder',
            detail.order.id,
            {
              expectedRouteVersion: detail.order.routeVersion,
              branches: branchEditor.map(({ id, name, requestedPieces }) => ({
                id,
                name,
                requestedPieces,
              })),
              route: branchEditor.flatMap((branch) =>
                planningRoute(branch.stations).map((row) => ({ ...row, branchId: branch.id })),
              ),
            },
            b,
          );
        },
        true,
        routeDirty,
      ),
    );
  }
  function renderEditor() {
    const region = node('div');
    region.id = 'p5a-route-editor';
    const render = () => {
      region.replaceChildren(node('h4', 'ویرایش مسیر پیش از آزادسازی'));
      if (routeDirty) region.append(node('p', 'تغییرات مسیر هنوز ثبت نشده‌اند.'));
      if (branchEditor.length) {
        renderParallelEditor(region, render);
        update();
        return;
      }
      const list = node('ol');
      list.className = 'planning-route-editor';
      editor.forEach((s, i) => {
        const li = node('li');
        const label = node('span', stationNames[s]);
        const controls = node('div');
        controls.className = 'planning-route-controls';
        controls.append(
          button(
            'بالا',
            'p5a-route-up',
            () => {
              [editor[i - 1], editor[i]] = [editor[i]!, editor[i - 1]!];
              routeDirty = true;
              render();
            },
            true,
            i > 0,
          ),
          button(
            'پایین',
            'p5a-route-down',
            () => {
              [editor[i + 1], editor[i]] = [editor[i]!, editor[i + 1]!];
              routeDirty = true;
              render();
            },
            true,
            i < editor.length - 1,
          ),
          button(
            'حذف',
            'p5a-route-remove',
            () => {
              editor.splice(i, 1);
              routeDirty = true;
              render();
            },
            true,
          ),
        );
        li.append(label, controls);
        list.append(li);
      });
      region.append(list);
      const label = node('label', 'ایستگاه جدید');
      const select = node('select');
      select.id = 'p5a-route-station';
      for (const s of configuredStations) {
        const o = node('option', stationNames[s]);
        o.value = s;
        select.append(o);
      }
      if (configuredStations[0]) select.value = configuredStations[0];
      if (!configuredStations.length)
        region.append(
          node('p', 'ایستگاه فعالی برای مسیر تولید ثبت نشده است. با مدیر سامانه تماس بگیرید.'),
        );
      label.append(select);
      region.append(
        label,
        button(
          'افزودن ایستگاه',
          'p5a-add-route',
          () => {
            editor.push(select.value);
            routeDirty = true;
            render();
          },
          true,
          configuredStations.length > 0 && editor.length < 16,
        ),
        button(
          'ثبت مسیر',
          'p5a-save-route',
          (b) => {
            if (detail)
              return prepare(
                'PlanProductionOrder',
                detail.order.id,
                { route: planningRoute(editor), expectedRouteVersion: detail.order.routeVersion },
                b,
              );
          },
          true,
          editor.length > 0 && routeDirty,
        ),
      );
      const demandItem = demand?.items.find((row) => row.id === detail?.order.itemId);
      if (demandItem?.requestedPieces) {
        const parallel = button(
          'تقسیم به مسیرهای موازی',
          'p5a-enable-parallel',
          () => {
            branchEditor = [
              {
                id: crypto.randomUUID(),
                name: 'شاخه ۱',
                requestedPieces: '',
                stations: [...editor],
              },
              { id: crypto.randomUUID(), name: 'شاخه ۲', requestedPieces: '', stations: [] },
            ];
            routeDirty = true;
            render();
          },
          true,
        );
        parallel.className = 'secondary';
        region.append(parallel);
      }
      update();
    };
    render();
    detailRegion.append(region);
  }
  async function loadMaterials(
    cursor?: string,
    value?: string,
    filters: Record<string, string> = {},
  ) {
    if (!detail || confirmation || sending || page !== 'material') return;
    const orderId = detail.order.id;
    const nominated =
      demand?.orderId === detail.order.salesOrderId
        ? (demand.makeCandidates?.filter(
            (candidate) => candidate.itemId === detail!.order.itemId,
          ) ?? [])
        : [];
    if (
      !independentMaterials &&
      !cursor &&
      !value &&
      !Object.keys(filters).length &&
      nominated.length
    ) {
      await loadNominatedMaterials(orderId, nominated);
      return;
    }
    const lookup = value ? (uuid.test(value) ? { unitId: value } : { internalCode: value }) : {};
    const r = await read<Page<Material>>('materials/query', {
      productionOrderId: orderId,
      limit: 25,
      ...(cursor ? { cursor } : {}),
      filters: { ...filters, ...lookup },
    });
    if (detail?.order.id !== orderId || page !== 'material') throw new Superseded();
    materialRegion.replaceChildren(node('h3', 'مواد قابل انتخاب'));
    if (!nominated.length)
      materialRegion.append(node('p', 'مواد اولیه پیشنهادی از فروش ثبت نشده است.'));
    else
      materialRegion.append(
        button('بازگشت به مواد پیشنهادی فروش', 'p5a-show-proposals', () => {
          independentMaterials = false;
          return loadMaterials();
        }),
      );
    searchControl(
      materialRegion,
      'کد داخلی واحد',
      'production-material-unit-id',
      (v) => loadMaterials(undefined, v, filters),
      value,
    );
    const advanced = node('details');
    advanced.append(node('summary', 'فیلتر نوع و مشخصات ماده'));
    const controls = [
      ['kind', 'نوع ماده (مانند COIL)'],
      ['widthM', 'عرض (متر)'],
      ['thicknessMm', 'ضخامت (میلی‌متر)'],
      ['lengthM', 'طول (متر)'],
      ['grade', 'گرید'],
    ] as const;
    const fields = controls.map(([key, label]) => {
      const control = field(label, 'p5a-material-' + key);
      control.input.value = filters[key] ?? '';
      return { key, ...control };
    });
    advanced.append(
      ...fields.map((entry) => entry.label),
      button('اعمال فیلتر مشخصات', 'p5a-material-filters', () =>
        loadMaterials(
          undefined,
          value,
          Object.fromEntries(
            fields
              .filter((entry) => entry.input.value.trim())
              .map((entry) => [entry.key, entry.input.value.trim()]),
          ),
        ),
      ),
    );
    materialRegion.append(advanced);
    if (!r.data.items.length)
      materialRegion.append(node('p', 'مادهٔ واجد شرایطی با این فیلتر یافت نشد.'));
    for (const m of r.data.items) {
      const row = node('article');
      row.className = 'planning-row planning-material';
      const summary = node('div');
      summary.append(node('strong', m.internalCode ?? 'کد داخلی ثبت نشده'));
      if (m.productCode) line(summary, 'محصول', m.productCode);
      const nominated = demand?.makeCandidates?.some(
        (proposal) => proposal.itemId === detail!.order.itemId && proposal.unitId === m.unitId,
      );
      summary.append(node('p', m.kind + (nominated ? ' · پیشنهاد فروش' : '')));
      const specs = [
        m.widthM && 'عرض ' + m.widthM + ' m',
        m.thicknessMm && 'ضخامت ' + m.thicknessMm + ' mm',
        m.lengthM && 'طول ' + m.lengthM + ' m',
        m.grade,
      ]
        .filter(Boolean)
        .join(' · ');
      if (specs) summary.append(node('p', specs));
      line(summary, 'وزن فیزیکی و قابل انتخاب (kg)', m.kg);
      if (m.locationLabel) summary.append(node('p', m.locationLabel));
      const select = button(
        'انتخاب ماده',
        'p5a-select-material',
        () => {
          selectedMaterial = m;
          renderDetail();
          renderAllocationEditor();
          materialRegion.querySelector<HTMLInputElement>('#p5a-allocation-kg')?.focus();
        },
        false,
        true,
        m.unitId,
      );
      row.append(summary, technical('ارجاع فنی واحد', m.unitId), select);
      materialRegion.append(row);
    }
    if (r.data.nextCursor)
      materialRegion.append(
        button('صفحهٔ بعد مواد', 'p5a-more-materials', () =>
          loadMaterials(r.data.nextCursor, value, filters),
        ),
      );
    renderAllocationEditor();
  }
  async function loadNominatedMaterials(
    orderId: string,
    nominations: NonNullable<Demand['makeCandidates']>,
  ) {
    const reply = await read<Page<Material>>('materials/query', {
      productionOrderId: orderId,
      limit: 25,
      filters: { unitIds: nominations.map((row) => row.unitId) },
    });
    if (detail?.order.id !== orderId || page !== 'material' || independentMaterials)
      throw new Superseded();
    const alreadyPlanned = new Set(
      detail.allocations.items.filter((row) => row.state !== 'RELEASED').map((row) => row.unitId),
    );
    const eligible = new Map(
      reply.data.items
        .filter((row) => !alreadyPlanned.has(row.unitId))
        .map((row) => [row.unitId, row]),
    );
    const list = node('div');
    list.id = 'p5a-proposed-materials';
    list.append(node('h3', 'مواد پیشنهادی فروش'));
    const choose = (unit: Material, focus = true) => {
      selectedMaterial = unit;
      materialWeight = '';
      renderDetail();
      renderAllocationEditor();
      if (focus) materialRegion.querySelector<HTMLInputElement>('#p5a-allocation-kg')?.focus();
    };
    for (const proposal of nominations) {
      const unit = eligible.get(proposal.unitId);
      const row = node('article');
      row.className = 'planning-row planning-material';
      const summary = node('div');
      summary.append(
        node('strong', unit?.internalCode ?? proposal.internalCode ?? 'کد داخلی در دسترس نیست'),
      );
      if (unit?.productCode ?? proposal.productCode)
        line(summary, 'محصول', (unit?.productCode ?? proposal.productCode)!);
      const specs = [
        unit?.widthM ?? proposal.widthM,
        unit?.thicknessMm ?? proposal.thicknessMm,
        unit?.lengthM ?? proposal.lengthM,
      ];
      summary.append(
        node(
          'p',
          proposal.kind +
            ' · ' +
            [
              specs[0] && 'عرض ' + specs[0] + ' m',
              specs[1] && 'ضخامت ' + specs[1] + ' mm',
              specs[2] && 'طول ' + specs[2] + ' m',
              unit?.grade ?? proposal.grade,
            ]
              .filter(Boolean)
              .join(' · '),
        ),
      );
      line(summary, 'وزن مشاهده‌شده در پیشنهاد فروش (kg)', proposal.availableKg);
      if (unit) {
        line(summary, 'وزن قابل انتخاب اکنون (kg)', unit.kg);
        if (unit.locationLabel) summary.append(node('p', unit.locationLabel));
      } else
        summary.append(
          node(
            'p',
            alreadyPlanned.has(proposal.unitId)
              ? 'این واحد در تخصیص‌های همین دستور ثبت شده است.'
              : 'این پیشنهاد در مشاهدهٔ فعلی برای تخصیص واجد شرایط نیست. می‌توانید مادهٔ دیگری انتخاب کنید.',
          ),
        );
      row.append(summary, technical('ارجاع فنی واحد', proposal.unitId));
      if (unit && eligible.size > 1)
        row.append(
          button(
            'انتخاب این پیشنهاد',
            'p5a-use-proposal',
            () => choose(unit),
            false,
            true,
            unit.unitId,
          ),
        );
      list.append(row);
    }
    const change = button(
      eligible.size ? 'اصلاح انتخاب مواد' : 'جایگزینی ماده',
      'p5a-open-inventory',
      () => {
        independentMaterials = true;
        selectedMaterial = undefined;
        materialWeight = '';
        renderDetail();
        return loadMaterials();
      },
    );
    change.className = 'secondary';
    materialRegion.replaceChildren(list, change);
    const stillSelected = selectedMaterial && eligible.get(selectedMaterial.unitId);
    if (stillSelected) {
      selectedMaterial = stillSelected;
      renderAllocationEditor();
    } else if (eligible.size === 1) choose(eligible.values().next().value!, false);
    else selectedMaterial = undefined;
  }
  function renderAllocationEditor() {
    let region = materialRegion.querySelector<HTMLElement>('#p5a-allocation-editor');
    if (!region) {
      region = node('div');
      region.id = 'p5a-allocation-editor';
      materialRegion.append(region);
    }
    region.replaceChildren();
    if (!selectedMaterial || !detail) return;
    const selected = selectedMaterial;
    region.append(node('h4', 'ماده انتخاب‌شده توسط برنامه‌ریزی'));
    if (selected.internalCode) line(region, 'کد واحد', selected.internalCode);
    else region.append(technical('ارجاع فنی واحد', selected.unitId));
    line(region, 'وزن فیزیکی واحد (kg)', selected.kg);
    region.append(
      node(
        'p',
        'تخصیص برنامه‌ای است. در زمان تحویل، کل واحد به‌صورت انحصاری در اختیار تولید قرار می‌گیرد.',
      ),
    );
    const kg = field('وزن تخصیص برنامه‌ای (کیلوگرم)', 'p5a-allocation-kg');
    kg.input.maxLength = 39;
    kg.input.inputMode = 'decimal';
    const basis =
      detail.order.materialBasis && planningKg(detail.order.materialBasis.plannedInputKg);
    const planned = detail.allocations.items
      .filter((row) => row.state !== 'RELEASED')
      .reduce((total, row) => total + (planningKg(row.kg) ?? 0n), 0n);
    const remainder =
      basis !== undefined && allocationsWhole && basis > planned ? basis - planned : 0n;
    kg.input.value =
      materialWeight ||
      (!independentMaterials && remainder > 0n && remainder <= (planningKg(selected.kg) ?? 0n)
        ? displayPlanningKg(remainder)
        : '');
    const error = node('p');
    error.id = 'p5a-kg-error';
    kg.input.setAttribute('aria-describedby', error.id);
    kg.input.addEventListener('input', () => {
      materialWeight = kg.input.value;
      kg.input.removeAttribute('aria-invalid');
      error.textContent = '';
    });
    region.append(
      kg.label,
      error,
      button(
        'ثبت تخصیص ماده',
        'p5a-plan-allocation',
        (b) => {
          const amount = planningKg(kg.input.value);
          if (amount === undefined || amount > (planningKg(selected.kg) ?? 0n)) {
            invalidField(
              kg.input,
              error,
              'وزنی مثبت و حداکثر برابر وزن مشاهده‌شدهٔ واحد وارد کنید.',
            );
            return;
          }
          return prepare(
            'AllocateProductionMaterial',
            crypto.randomUUID(),
            {
              productionOrderId: detail!.order.id,
              unitId: selected.unitId,
              kg: kg.input.value,
            },
            b,
          );
        },
        true,
      ),
    );
  }
  function prepare(
    command: PlanningCommand,
    targetId: string,
    payload: Record<string, unknown>,
    trigger: HTMLElement,
  ) {
    if (sending || refreshing || confirmation || deps.writeBlocked() || !customer) return;
    let body: string;
    try {
      body = productionCommandBody(command, targetId, payload);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      note(
        'حجم اطلاعات این اقدام بیش از حد مجاز است. شرح مبنای فنی را کوتاه کنید یا مواد تکمیلی را پس از ثبت مسیر اضافه کنید.',
        true,
      );
      return;
    }
    const revisingReleasedInstruction =
      command === 'SetStationInstruction' &&
      detail &&
      !['DRAFT', 'PLANNED'].includes(detail.order.state);
    if (
      !revisingReleasedInstruction &&
      ![
        'ReleaseProductionOrder',
        'IssueAllocatedMaterial',
        'ReleaseMaterialAllocation',
        'RecordStationReferral',
        'DispatchStationTask',
        'AuthorizeStationTaskResumption',
        'ResolveSalesOrderReview',
        'RejectPlanningOrder',
        'DeclareProductionFulfillment',
      ].includes(command)
    )
      return sendCommand(body);
    generation++;
    controller.abort();
    controller = new AbortController();
    confirmation = { body, trigger };
    detailRegion.hidden = materialRegion.hidden = demandRegion.hidden = true;
    confirmRegion.replaceChildren(node('h3', actionNames[command]));
    if (command === 'ReleaseProductionOrder' && detail) {
      savedRoute(confirmRegion);
      confirmRegion.append(
        node(
          'p',
          'آزادسازی، مسیر همین نسخه را برای اجرا قطعی می‌کند. پس از آن مسیر قابل ویرایش نیست.',
        ),
      );
    }
    if (command === 'IssueAllocatedMaterial' && detail) {
      const allocation = detail.allocations.items.find((row) => row.id === targetId);
      if (allocation) line(confirmRegion, 'وزن برنامه (kg)', allocation.kg);
      if (issuePreview) {
        if (issuePreview.internalCode) line(confirmRegion, 'کد واحد', issuePreview.internalCode);
        else confirmRegion.append(technical('ارجاع فنی واحد', issuePreview.unitId));
        line(confirmRegion, 'نوع ماده', issuePreview.kind);
        line(confirmRegion, 'وزن کل واحد برای تحویل (kg)', issuePreview.kg);
        if (issuePreview.locationLabel) line(confirmRegion, 'مبدأ', issuePreview.locationLabel);
      }
      confirmRegion.append(
        node(
          'p',
          'کل واحد از انبار در اختیار همین دستور تولید قرار می‌گیرد. مصرف و باقیمانده پس از عملیات ثبت می‌شوند.',
        ),
      );
    }
    if (command === 'ReleaseMaterialAllocation')
      confirmRegion.append(node('p', 'تخصیص تحویل‌نشده آزاد می‌شود. سوابق تخصیص حفظ می‌شوند.'));
    if (command === 'RecordStationReferral')
      confirmRegion.append(
        node(
          'p',
          'سابقهٔ ارجاع به عملیات مجاور ثبت می‌شود. این ثبت جابه‌جایی فیزیکی ایجاد نمی‌کند.',
        ),
      );
    if (command === 'DispatchStationTask')
      confirmRegion.append(
        node('p', dispatchReview),
        node('p', 'این کار پس از ثبت اعزام و بررسی شرایط لازم در ایستگاه مقصد قابل اجرا می‌شود.'),
      );
    if (command === 'AuthorizeStationTaskResumption')
      confirmRegion.append(
        node('p', dispatchReview),
        node('p', 'اجازه ادامه این کار اکنون ثبت می‌شود و زمان اعزام گذشته ایجاد نمی‌شود.'),
      );
    if (command === 'RejectPlanningOrder')
      confirmRegion.append(
        node('p', 'با رد سفارش، شروع تولید مجاز نخواهد بود. دلیل برای فروش ثبت می‌شود.'),
        node('p', String(payload.reason)),
      );
    if (command === 'ResolveSalesOrderReview')
      confirmRegion.append(
        node('p', salesReviewDecisions[payload.decision as keyof typeof salesReviewDecisions]),
        node('p', String(payload.reason)),
      );
    if (command === 'DeclareProductionFulfillment') {
      confirmRegion.append(
        node(
          'p',
          'تکمیل تولید قلم‌های انتخاب‌شده ثبت می‌شود. تا تعیین روش بازگشایی، تولید جدید برای این قلم‌ها مجاز نیست.',
        ),
      );
      const selectedLines = payload.lines as { itemId: string }[];
      const list = node('ul');
      for (const selected of selectedLines) {
        const index = demand?.items.findIndex((item) => item.id === selected.itemId) ?? -1;
        const item = index >= 0 ? demand?.items[index] : undefined;
        if (item)
          list.append(node('li', `قلم ${index + 1}: ${item.description || itemSummary(item)}`));
      }
      confirmRegion.append(list);
    }
    if (command === 'SetStationInstruction') {
      const instruction = payload.instruction as StationInstruction;
      confirmRegion.append(
        node('p', 'این دستور پس از آزادسازی اصلاح می‌شود؛ اپراتور نسخهٔ جدید را دریافت می‌کند.'),
        node('p', instruction.description),
        node(
          'p',
          instruction.mode === 'PROCESS'
            ? 'انجام کار بدون تبدیل موجودی'
            : 'تبدیل ماده با ثبت وزن واقعی',
        ),
        node(
          'p',
          instruction.input.kind === 'ISSUED'
            ? 'منبع: مواد تحویل‌شده به تولید'
            : 'منبع: خروجی معتبر ایستگاه پیشین',
        ),
      );
      if (instruction.maxInputKg)
        line(confirmRegion, 'سقف مصرف مجاز (کیلوگرم)', instruction.maxInputKg);
      if (instruction.output)
        confirmRegion.append(
          node('p', instruction.output.description),
          node('p', instruction.output.kind),
        );
    }
    const cancel = button('بازگشت', 'p5a-cancel', () => {
      confirmation = undefined;
      confirmRegion.hidden = true;
      showPage(page);
      trigger.focus();
    });
    cancel.className = 'secondary';
    confirmRegion.append(
      button(actionNames[command], 'p5a-confirm', () => sendCommand(body), true),
      cancel,
    );
    confirmRegion.hidden = false;
    confirmRegion.tabIndex = -1;
    confirmRegion.focus();
    update();
  }
  async function sendCommand(body: string) {
    if (!customer || sending || refreshing || deps.writeBlocked()) return;
    const scope = customer.customerId;
    const focusGeneration = generation;
    const focusOrigin = document.activeElement;
    const focusAbort = new AbortController();
    let ownsFocus = !!focusOrigin && root.contains(focusOrigin);
    const abandonFocus = () => {
      ownsFocus = false;
    };
    const watchFocus = (event: Event) => {
      if (event.target !== focusOrigin && event.target !== document.body) abandonFocus();
    };
    if (ownsFocus) {
      document.addEventListener('pointerdown', abandonFocus, {
        capture: true,
        signal: focusAbort.signal,
      });
      document.addEventListener('keydown', abandonFocus, {
        capture: true,
        signal: focusAbort.signal,
      });
      document.addEventListener('focusin', watchFocus, {
        capture: true,
        signal: focusAbort.signal,
      });
    }
    const input = JSON.parse(body) as { command: PlanningCommand };
    sending = true;
    update();
    note(actionNames[input.command] + ' در حال ثبت است…');
    try {
      const outcome = await deps.command(body, scope);
      if (customer?.customerId !== scope || !deps.canUse()) return;
      confirmation = undefined;
      confirmRegion.hidden = true;
      showPage(page);
      if (outcome === 'accepted') {
        sending = false;
        refreshing = true;
        routeDirty = false;
        basisDirty = false;
        materialWeight = '';
        try {
          await refreshAfterCommand(body);
          if (
            ownsFocus &&
            generation === focusGeneration &&
            document.hasFocus() &&
            root.contains(detailRegion) &&
            detailRegion.getClientRects().length &&
            document.defaultView?.getComputedStyle(detailRegion).visibility === 'visible' &&
            (document.activeElement === focusOrigin || document.activeElement === document.body)
          )
            detailRegion.focus();
        } catch (error) {
          if (!(error instanceof Superseded))
            note('ثبت قطعی شد. بازخوانی کامل نشد؛ وضعیت را تازه‌سازی کنید.', true);
        }
      } else if (outcome === 'uncertain') {
        note(
          'نتیجهٔ «' +
            actionNames[input.command] +
            '» هنوز مشخص نیست. در پیگیری عملیات، همین درخواست را بازیابی کنید.',
          true,
        );
      } else if (input.command === 'SetStationInstruction')
        note(
          'اصلاح دستور ثبت نشد. گزارش مشکل ممکن است تغییر کرده باشد؛ جزئیات را تازه‌سازی و دوباره بررسی کنید.',
          true,
        );
      else
        note(
          '«' + actionNames[input.command] + '» ثبت نشد. جزئیات خطا و وضعیت جاری را بررسی کنید.',
          true,
        );
    } finally {
      focusAbort.abort();
      sending = refreshing = false;
      update();
    }
  }
  async function refreshAfterCommand(body: string) {
    if (!deps.canUse() || !customer) return;
    const b = JSON.parse(body) as {
      command: PlanningCommand;
      target: { id: string; kind: string };
      payload: { productionOrderId?: string; reviewId?: string };
    };
    if (b.command === 'SetStationInstruction') instructionDrafts.delete(b.target.id);
    confirmation = undefined;
    confirmRegion.hidden = true;
    if (b.command === 'DispatchStationTask' || b.command === 'AuthorizeStationTaskResumption') {
      showPage('dispatches');
      await loadDispatches();
      note(
        b.command === 'AuthorizeStationTaskResumption'
          ? 'اجازه ادامه کار ثبت شد.'
          : 'اعزام به ایستگاه بعدی ثبت شد.',
      );
      return;
    }
    if (
      b.command === 'ResolveSalesOrderReview' ||
      b.command === 'RejectPlanningOrder' ||
      b.command === 'DeclareProductionFulfillment'
    ) {
      await selectDemand(b.target.id);
      note(
        b.command === 'DeclareProductionFulfillment'
          ? 'تکمیل تولید قلم‌های انتخاب‌شده ثبت شد.'
          : b.command === 'RejectPlanningOrder'
            ? 'سفارش رد شد؛ دلیل برای فروش قابل مشاهده است.'
            : 'نتیجهٔ بررسی فروش ثبت شد.',
      );
      return;
    }
    const orderId =
      b.target.kind === 'production-order'
        ? b.target.id
        : (b.payload.productionOrderId ?? visibleOrderId);
    const next =
      b.command === 'DraftProductionOrder'
        ? 'route'
        : b.command === 'PlanProductionOrder'
          ? 'route'
          : b.command === 'AllocateProductionMaterial' || b.command === 'AssignMaterialAllocation'
            ? detail?.order.state === 'PLANNED'
              ? 'release'
              : undefined
            : b.command === 'ReleaseMaterialAllocation'
              ? 'material'
              : b.command === 'ReleaseProductionOrder' || b.command === 'IssueAllocatedMaterial'
                ? 'issue'
                : undefined;
    if (orderId) await loadDetail(orderId, undefined, next);
    const feedback: Partial<Record<PlanningCommand, string>> = {
      DraftProductionOrder: 'دستور تولید ایجاد شد. مسیر تولید را تعیین کنید.',
      PlanProductionOrder:
        'مسیر تولید با ' + (detail?.order.route.length ?? 0) + ' ایستگاه ثبت شد.',
      AllocateProductionMaterial: 'تخصیص ماده و اتصال واحد ثبت شد.',
      AssignMaterialAllocation: 'اتصال واحد به تخصیص ثبت شد.',
      ReleaseProductionOrder: 'دستور تولید آزاد شد. تحویل مواد را بررسی کنید.',
      IssueAllocatedMaterial: 'تحویل کل واحد به تولید ثبت شد.',
      ReleaseMaterialAllocation: 'تخصیص تحویل‌نشده آزاد شد.',
      RecordStationReferral: 'ارجاع مدیریتی ثبت شد.',
    };
    note(feedback[b.command] ?? actionNames[b.command] + ' ثبت شد.');
  }
  function update() {
    for (const b of writes) {
      if (!root.contains(b)) writes.delete(b);
      else
        b.disabled = b.dataset.enabled === 'false' || sending || refreshing || deps.writeBlocked();
    }
  }
  function hide() {
    generation++;
    controller.abort();
    controller = new AbortController();
    needsRefresh = true;
  }
  function clear() {
    hide();
    customer = undefined;
    filterIncoming = false;
    demand = undefined;
    detail = undefined;
    visibleOrderId = undefined;
    routeDirty = false;
    basisDirty = false;
    instructionDrafts.clear();
    materialWeight = '';
    selectedMaterial = undefined;
    issuePreview = undefined;
    confirmation = undefined;
    sending = refreshing = false;
    initialized = false;
    writes.clear();
    root.replaceChildren();
  }
  function show() {
    if (!deps.canUse()) return;
    if (!initialized) mount();
    root.hidden = false;
    if (needsRefresh) {
      confirmation = undefined;
      confirmRegion.hidden = true;
      needsRefresh = false;
    }
    void restoreWorkspace().catch((e) => {
      if (e instanceof Superseded || !deps.canUse()) return;
      if (customer) showPage('demands');
      else showPage('customers');
      note(deps.error(e), true);
    });
  }
  async function restoreWorkspace() {
    const catalog = await deps.api<{
      stations: { stationId: string; displayName: string; active: boolean }[];
    }>('/identity/station-catalog', {}, undefined, controller.signal);
    if (!deps.canUse()) throw new Superseded();
    for (const row of catalog.stations) stationNames[row.stationId] = row.displayName;
    configuredStations = catalog.stations.filter((row) => row.active).map((row) => row.stationId);
    const resume = deps.resume();
    if (!customer && resume) {
      const reply = await read<Page<Customer>>('customers/query', {
        limit: 10,
        filters: { customerId: resume.customerId },
      });
      const allowed = reply.data.items.find((row) => row.customerId === resume.customerId);
      if (allowed && deps.customerChanged(allowed.customerId) !== false) customer = allowed;
    }
    if (!customer) {
      showPage('demands');
      await loadDemand();
      return;
    }
    const orderId =
      visibleOrderId ?? (resume?.customerId === customer.customerId ? resume.orderId : undefined);
    if (orderId) {
      try {
        await loadDetail(orderId);
        return;
      } catch (error) {
        if (error instanceof Superseded) throw error;
        visibleOrderId = undefined;
        deps.remember({ customerId: customer.customerId });
      }
    }
    showPage('demands');
    await loadDemand();
  }
  return {
    show,
    hide,
    clear,
    update,
    canLeave: () => !sending && !refreshing && !confirmation && leaveEdits(),
    hasUnsavedWork: () =>
      !sending &&
      !refreshing &&
      !deps.hasPending?.() &&
      (routeDirty || !!materialWeight || basisDirty || !!instructionDrafts.size),
    refreshAfterCommand,
    getCustomer: () => customer?.customerId,
  };
}
