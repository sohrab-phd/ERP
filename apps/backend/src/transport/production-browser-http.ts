import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  parseBoundedJson,
  validUuid,
  type ExecutionContext,
  type ExecutionResult,
} from '@navard/shared-kernel';
import {
  IdentityError,
  type IdentityService,
  type PlanningBrowserPrincipal,
} from '../modules/identity/index.js';
import { ProductionReadError, type ProductionReadKind } from '../modules/production/index.js';
import { browserRequest, uniqueHeader } from './browser-session.js';
import { requestJson, sessionToken } from './identity-http.js';
import { respond } from './http-errors.js';

const kinds: readonly ProductionReadKind[] = [
  'customers/query',
  'demand/query',
  'demand/detail',
  'sales-reviews/query',
  'sales-reviews/detail',
  'orders/query',
  'orders/detail',
  'dispatches/query',
  'stations/query',
  'materials/query',
];
const commands = [
  'SetStationInstruction',
  'DraftProductionOrder',
  'PlanProductionOrder',
  'ReleaseProductionOrder',
  'PlanMaterialAllocation',
  'AllocateProductionMaterial',
  'AssignMaterialAllocation',
  'IssueAllocatedMaterial',
  'ReleaseMaterialAllocation',
  'RecordStationReferral',
  'DispatchStationTask',
  'AuthorizeStationTaskResumption',
  'SetStationResponsibility',
  'EndStationResponsibility',
  'ResolveSalesOrderReview',
  'RejectPlanningOrder',
  'DeclareProductionFulfillment',
];
async function body(request: IncomingMessage, signal: AbortSignal): Promise<unknown> {
  const length = Number(request.headers['content-length']);
  if (
    !uniqueHeader(request, 'content-length') ||
    !uniqueHeader(request, 'content-type') ||
    request.headers['transfer-encoding'] ||
    request.headers['content-encoding'] ||
    !Number.isInteger(length) ||
    length < 2 ||
    length > 8192 ||
    !/^application\/json(?:;\s*charset=utf-8)?$/iu.test(request.headers['content-type'] ?? '')
  )
    throw new ProductionReadError(400, 'invalid');
  const bytes = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const clean = () => {
      request.off('data', data);
      request.off('end', end);
      request.off('error', fail);
      request.off('aborted', fail);
      signal.removeEventListener('abort', fail);
    };
    const fail = () => {
      clean();
      request.pause();
      reject(new ProductionReadError(400, 'invalid'));
    };
    const data = (chunk: Buffer) => {
      size += chunk.length;
      if (size > length || size > 8192) fail();
      else chunks.push(chunk);
    };
    const end = () => {
      clean();
      if (size !== length) reject(new ProductionReadError(400, 'invalid'));
      else resolve(Buffer.concat(chunks));
    };
    request.on('data', data);
    request.once('end', end);
    request.once('error', fail);
    request.once('aborted', fail);
    signal.addEventListener('abort', fail, { once: true });
    if (signal.aborted) fail();
  });
  try {
    const value = parseBoundedJson(bytes);
    const depth = (v: unknown, n: number): void => {
      if (n > 4) throw new Error();
      if (v && typeof v === 'object') for (const child of Object.values(v)) depth(child, n + 1);
    };
    depth(value, 1);
    return value;
  } catch {
    throw new ProductionReadError(400, 'invalid');
  }
}
export function createProductionBrowserHandler(ports: {
  identity: IdentityService;
  query(
    kind: ProductionReadKind,
    input: unknown,
    principal: PlanningBrowserPrincipal,
    customerId: string | undefined,
    signal: AbortSignal,
  ): Promise<unknown>;
  command(input: string, actor: ExecutionContext): Promise<ExecutionResult>;
  fulfillmentPreview(
    salesOrderId: string,
    principal: PlanningBrowserPrincipal,
    customerId: string,
    signal: AbortSignal,
  ): Promise<unknown>;
}) {
  let active = 0;
  return async (request: IncomingMessage, response: ServerResponse) => {
    if (active >= 16) {
      respond(response, 503, { error: 'unavailable' });
      request.resume();
      return;
    }
    active++;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => {
          controller.abort();
          reject(new ProductionReadError(503, 'unavailable'));
        },
        request.url === '/production/v1/commands' ? 30000 : 7800,
      );
      timer.unref();
    });
    let principal: PlanningBrowserPrincipal | undefined, customer: string | undefined;
    const work = async () => {
      if (!browserRequest(request) || request.headers['x-erp-role'] !== undefined)
        throw new IdentityError('forbidden');
      const kind = (request.url ?? '').replace(/^\/production\/v1\//u, '');
      if (
        kind !== 'commands' &&
        kind !== 'fulfillment/preview' &&
        !kinds.includes(kind as ProductionReadKind)
      )
        throw new ProductionReadError(404, 'not-found');
      if (request.method !== 'POST') {
        response.setHeader('allow', 'POST');
        respond(response, 405, { error: 'method-not-allowed' });
        return;
      }
      if (
        kind === 'customers/query' ||
        kind === 'dispatches/query' ||
        kind === 'stations/query' ||
        (kind === 'commands' && request.headers['x-customer-id'] === undefined)
      ) {
        if (request.headers['x-customer-id'] !== undefined) throw new IdentityError('forbidden');
      } else if (
        (kind !== 'demand/query' && kind !== 'dispatches/query') ||
        request.headers['x-customer-id'] !== undefined
      ) {
        if (!uniqueHeader(request, 'x-customer-id') || !validUuid(request.headers['x-customer-id']))
          throw new IdentityError('forbidden');
        customer = request.headers['x-customer-id'];
      }
      principal = await ports.identity.planningReader(sessionToken(request), controller.signal);
      await ports.identity.authorizePlanningReader(
        principal,
        customer ? [customer] : [],
        undefined,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      if (kind === 'commands') {
        // Original 4096-byte duplicate-safe command admission/depth is unchanged.
        const input = await requestJson(request);
        if (typeof input.command !== 'string' || !commands.includes(input.command))
          throw new IdentityError('invalid');
        const stationCommand = ['SetStationResponsibility', 'EndStationResponsibility'].includes(
          input.command,
        );
        if (!customer && !stationCommand) throw new IdentityError('forbidden');
        if (stationCommand && customer) throw new IdentityError('forbidden');
        const actor = stationCommand
          ? await ports.identity.context(sessionToken(request), 'ACT-PLAN')
          : await ports.identity.planningContext(principal, customer!, controller.signal);
        const result = await ports.command(JSON.stringify(input), actor);
        await ports.identity.authorizePlanningReader(
          principal,
          customer ? [customer] : [],
          undefined,
          controller.signal,
        );
        controller.signal.throwIfAborted();
        const status =
          result.status === 'completed'
            ? result.result.outcome === 'accepted'
              ? 200
              : 422
            : result.status === 'conflict'
              ? 409
              : result.status === 'admission-denied'
                ? 403
                : 503;
        respond(response, status, result);
      } else if (kind === 'fulfillment/preview') {
        const input = await body(request, controller.signal);
        if (
          !input ||
          typeof input !== 'object' ||
          Array.isArray(input) ||
          Object.keys(input).length !== 1 ||
          !('salesOrderId' in input) ||
          !validUuid(input.salesOrderId) ||
          !customer
        )
          throw new ProductionReadError(400, 'invalid');
        const result = await ports.fulfillmentPreview(
          input.salesOrderId,
          principal,
          customer,
          controller.signal,
        );
        controller.signal.throwIfAborted();
        if (Buffer.byteLength(JSON.stringify(result)) > 131072)
          throw new ProductionReadError(503, 'unavailable');
        respond(response, 200, result);
      } else {
        const input = await body(request, controller.signal);
        const result = await ports.query(
          kind as ProductionReadKind,
          input,
          principal,
          customer,
          controller.signal,
        );
        controller.signal.throwIfAborted();
        if (Buffer.byteLength(JSON.stringify(result)) > 131072)
          throw new ProductionReadError(503, 'unavailable');
        respond(response, 200, result);
      }
    };
    try {
      await Promise.race([work(), deadline]);
    } catch (error) {
      if (principal && !controller.signal.aborted) {
        try {
          await Promise.race([
            ports.identity.authorizePlanningReader(
              principal,
              customer ? [customer] : [],
              undefined,
              controller.signal,
            ),
            deadline,
          ]);
        } catch (authority) {
          error = authority;
        }
      }
      const status =
        error instanceof IdentityError
          ? error.kind === 'unauthenticated'
            ? 401
            : error.kind === 'forbidden'
              ? 403
              : error.kind === 'busy'
                ? 503
                : 400
          : error instanceof ProductionReadError
            ? error.status
            : 503;
      const name =
        error instanceof ProductionReadError
          ? error.error
          : status === 401
            ? 'unauthenticated'
            : status === 403
              ? 'forbidden'
              : status === 400
                ? 'invalid'
                : 'unavailable';
      if (!response.headersSent) {
        response.setHeader('connection', 'close');
        respond(response, status, { error: name });
      } else response.destroy();
    } finally {
      if (timer) clearTimeout(timer);
      controller.abort();
      active--;
      request.resume();
    }
  };
}
