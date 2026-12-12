import type { ExecutionContext, TransactionContext } from '@navard/shared-kernel';
import { transactionClient } from './transaction.js';

interface Projection {
  title: string;
  columns: readonly (readonly [string, string])[];
}
/** Closed, read-only supervision projections. No binding, credentials or command payloads. */
const projections = {
  'purchase-evidence': {
    title: 'اسناد خرید انجام‌شده',
    columns: [
      ['reference', 'مرجع سند خرید'],
      ['supplier', 'مرجع تأمین‌کننده'],
      ['date', 'تاریخ خرید'],
      ['description', 'شرح کالا'],
    ],
  },
  proformas: {
    title: 'پیش‌فاکتورهای ارسال‌شده',
    columns: [
      ['reference', 'مرجع پیش‌فاکتور'],
      ['purchaseId', 'شناسه خرید'],
      ['date', 'تاریخ ارسال'],
    ],
  },
  packages: {
    title: 'بسته‌های ارسال',
    columns: [
      ['state', 'وضعیت'],
      ['orderId', 'شناسه سفارش'],
      ['customerId', 'شناسه مشتری'],
      ['shipmentId', 'شناسه محموله'],
    ],
  },
  purchasing: {
    title: 'خرید و تدارکات',
    columns: [
      ['reference', 'شماره سفارش خرید'],
      ['date', 'تاریخ ثبت'],
      ['lines', 'تعداد ردیف'],
    ],
  },
  customers: {
    title: 'مشتریان',
    columns: [
      ['name', 'نام مشتری'],
      ['code', 'کد مشتری'],
    ],
  },
  catalogues: {
    title: 'اطلاعات پایه مواد',
    columns: [
      ['name', 'عنوان'],
      ['kind', 'گروه'],
    ],
  },
  inventory: {
    title: 'انبار و موجودی',
    columns: [
      ['kind', 'نوع'],
      ['state', 'وضعیت'],
      ['onHandKg', 'موجودی دفتر (کیلوگرم)'],
      ['reservedKg', 'رزرو دفتر (کیلوگرم)'],
      ['lotId', 'شناسه محموله'],
    ],
  },
  sales: {
    title: 'فروش و سفارش‌ها',
    columns: [
      ['customer', 'مشتری'],
      ['state', 'وضعیت'],
      ['items', 'تعداد اقلام'],
      ['customerId', 'شناسه مشتری'],
    ],
  },
  production: {
    title: 'برنامه‌ریزی تولید',
    columns: [
      ['state', 'وضعیت'],
      ['salesOrderId', 'شناسه سفارش فروش'],
      ['customerId', 'شناسه مشتری'],
    ],
  },
  stations: {
    title: 'ایستگاه‌ها و عملیات',
    columns: [
      ['station', 'ایستگاه'],
      ['state', 'وضعیت'],
      ['orderId', 'شناسه دستور تولید'],
    ],
  },
  execution: {
    title: 'اجرای تولید و تبدیل مواد',
    columns: [
      ['kind', 'رویداد'],
      ['orderId', 'شناسه دستور تولید'],
      ['operationId', 'شناسه عملیات'],
      ['kg', 'وزن ثبت‌شده (کیلوگرم)'],
      ['date', 'زمان ثبت'],
    ],
  },
  residuals: {
    title: 'باقیمانده و ضایعات',
    columns: [
      ['kind', 'نوع'],
      ['orderId', 'شناسه دستور تولید'],
      ['kg', 'وزن ثبت‌شده (کیلوگرم)'],
      ['date', 'زمان ثبت'],
    ],
  },
  weighing: {
    title: 'توزین و ورود بار',
    columns: [
      ['originKg', 'خالص مبدأ (کیلوگرم)'],
      ['destinationKg', 'خالص مقصد (کیلوگرم)'],
      ['units', 'تعداد واحد'],
      ['date', 'تاریخ ورود'],
    ],
  },
  shipping: {
    title: 'ارسال و تحویل',
    columns: [
      ['state', 'وضعیت'],
      ['orderId', 'شناسه سفارش'],
      ['customerId', 'شناسه مشتری'],
      ['dispatchedAt', 'زمان خروج'],
    ],
  },
  invoices: {
    title: 'شواهد فاکتور',
    columns: [
      ['reference', 'مرجع سند فاکتور'],
      ['date', 'تاریخ صدور سند'],
      ['orderId', 'شناسه سفارش فروش'],
      ['customerId', 'شناسه مشتری'],
    ],
  },
  traceability: {
    title: 'ردیابی مواد',
    columns: [
      ['unitId', 'شناسه واحد'],
      ['sourceFactId', 'شناسه رویداد منبع'],
      ['command', 'عملیات ثبت‌شده'],
      ['kg', 'تغییر موجودی (کیلوگرم)'],
      ['date', 'زمان ثبت'],
    ],
  },
} as const satisfies Record<string, Projection>;

export type SupervisionModule = keyof typeof projections | 'demand';
export const supervisionModules = [...Object.keys(projections), 'demand'] as SupervisionModule[];
export interface AdministrationPageInput {
  limit: number;
  afterId?: string;
  search?: string;
}
export type AdministrationProjectionReader = (
  actor: ExecutionContext,
  tx: TransactionContext,
  input: AdministrationPageInput,
) => Promise<Record<string, string | null>[]>;
/** Static owner SQL is composed only on the server; request data stays parameterized. */
export const readAdministrationPage = async (
  actor: ExecutionContext,
  tx: TransactionContext,
  input: AdministrationPageInput,
  sql: string,
) =>
  (
    await transactionClient(tx).query<Record<string, string | null>>(
      `WITH projection AS (${sql}) SELECT * FROM projection p WHERE ($3::uuid IS NULL OR id>$3) AND ($4::text IS NULL OR strpos(lower(to_jsonb(p)::text),lower($4))>0) ORDER BY id LIMIT $5`,
      [
        actor.installationId,
        actor.authorityScopeId,
        input.afterId ?? null,
        input.search ?? null,
        input.limit + 1,
      ],
    )
  ).rows;
export class PostgresAdministrationReads {
  constructor(
    private readonly readers: Readonly<
      Record<keyof typeof projections, AdministrationProjectionReader>
    >,
  ) {}
  async query(
    actor: ExecutionContext,
    tx: TransactionContext,
    input: {
      module: SupervisionModule;
      limit: number;
      afterId?: string;
      search?: string;
    },
  ) {
    if (input.module === 'demand')
      throw new Error('Demand is composed through the Sales owner read port');
    const projection: Projection = projections[input.module];
    const rows = await this.readers[input.module](actor, tx, input);
    const items = rows.slice(0, input.limit);
    return {
      module: input.module,
      title: projection.title,
      columns: [
        { key: 'id', label: 'شناسه' },
        ...projection.columns.map(([key, label]) => ({ key, label })),
      ],
      items,
      ...(rows.length > input.limit ? { nextAfterId: items.at(-1)!.id } : {}),
    };
  }
}
