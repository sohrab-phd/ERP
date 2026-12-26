import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  BusinessRejection,
  validUuid,
  validUnicode,
  type ExecutionContext,
  type ExecutionResult,
} from '@navard/shared-kernel';
import {
  genealogyRootKinds,
  type GenealogyReference,
  type GenealogyQuery,
} from '../modules/genealogy/index.js';
import { IdentityError, type IdentityService } from '../modules/identity/index.js';
import {
  supervisionModules,
  type SupervisionModule,
} from '../infrastructure/postgresql/administration-read-store.js';
import { browserRequest } from './browser-session.js';
import { requestJson, sessionToken } from './identity-http.js';
import { respond } from './http-errors.js';

export interface SupervisionInput {
  module: SupervisionModule;
  limit: number;
  afterId?: string;
  search?: string;
}
export interface AdministratorTraceInput {
  customerId: string;
  direction: GenealogyQuery;
  root: GenealogyReference;
}
/** Explicit application-administrator queries; there is deliberately no command/restore route. */
export function createAdministrationHandler(ports: {
  identity: IdentityService;
  command(input: string, actor: ExecutionContext): Promise<ExecutionResult>;
  query(actor: ExecutionContext, input: SupervisionInput, signal: AbortSignal): Promise<unknown>;
  trace(
    actor: ExecutionContext,
    input: AdministratorTraceInput,
    signal: AbortSignal,
  ): Promise<unknown>;
  status(): Promise<unknown>;
}) {
  let active = 0;
  return async (request: IncomingMessage, response: ServerResponse) => {
    if (active >= 8) {
      respond(response, 503, { error: 'unavailable' });
      request.resume();
      return;
    }
    active++;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      request.url === '/administration/station-commands' ? 30000 : 8000,
    );
    timer.unref();
    try {
      if (
        !browserRequest(request) ||
        request.headers['x-erp-role'] !== undefined ||
        request.headers['x-customer-id'] !== undefined
      )
        throw new IdentityError('forbidden');
      const status = request.url === '/administration/status';
      const trace = request.url === '/administration/trace';
      const stationCommand = request.url === '/administration/station-commands';
      if (!status && !trace && !stationCommand && request.url !== '/administration/supervision') {
        respond(response, 404, { error: 'not-found' });
        request.resume();
        return;
      }
      const method = status ? 'GET' : 'POST';
      if (request.method !== method) {
        response.setHeader('allow', method);
        respond(response, 405, { error: 'method-not-allowed' });
        request.resume();
        return;
      }
      const actor = await ports.identity.context(sessionToken(request), 'ACT-SEC');
      const authorize = async () => {
        controller.signal.throwIfAborted();
        if (
          actor.customerScope !== undefined ||
          actor.temporary ||
          !(await ports.identity.isCurrent(actor))
        )
          throw new IdentityError('forbidden');
      };
      await authorize();
      if (stationCommand) {
        const input = await requestJson(request);
        if (input.command !== 'SavePhysicalStation') throw new IdentityError('invalid');
        const result = await ports.command(JSON.stringify(input), actor);
        await authorize();
        const code =
          result.status === 'completed'
            ? result.result.outcome === 'accepted'
              ? 200
              : 422
            : result.status === 'conflict'
              ? 409
              : result.status === 'admission-denied'
                ? 403
                : 503;
        respond(response, code, result);
        return;
      }
      let result: unknown;
      if (status) {
        if (
          request.headers['transfer-encoding'] ||
          Number(request.headers['content-length'] ?? 0) !== 0
        )
          throw new IdentityError('invalid');
        result = await ports.status();
      } else if (trace) {
        const value = await requestJson(request);
        if (
          Object.keys(value).length !== 4 ||
          Object.keys(value).some(
            (key) => !['customerId', 'direction', 'kind', 'id'].includes(key),
          ) ||
          !validUuid(value.customerId) ||
          !validUuid(value.id) ||
          (value.direction !== 'TraceForward' && value.direction !== 'TraceBackward') ||
          !genealogyRootKinds.includes(value.kind as GenealogyReference['kind'])
        )
          throw new IdentityError('invalid');
        try {
          result = await ports.trace(
            actor,
            {
              customerId: value.customerId,
              direction: value.direction,
              root: { kind: value.kind as GenealogyReference['kind'], id: value.id },
            },
            controller.signal,
          );
        } finally {
          // Failed source/limit reads are private too; recheck after releasing the snapshot.
          await authorize();
        }
        if (result === undefined) {
          respond(response, 404, { error: 'not-found' });
          return;
        }
      } else {
        const value = await requestJson(request);
        if (
          Object.keys(value).some(
            (key) => !['module', 'limit', 'afterId', 'search'].includes(key),
          ) ||
          typeof value.module !== 'string' ||
          !supervisionModules.includes(value.module as SupervisionModule) ||
          (value.limit !== undefined &&
            (!Number.isInteger(value.limit) ||
              Number(value.limit) < 1 ||
              Number(value.limit) > 50)) ||
          (value.afterId !== undefined && !validUuid(value.afterId)) ||
          (value.search !== undefined &&
            (typeof value.search !== 'string' ||
              value.search.length > 100 ||
              /[\u0000-\u001f\u007f]/u.test(value.search) ||
              !validUnicode(value.search)))
        )
          throw new IdentityError('invalid');
        result = await ports.query(
          actor,
          {
            module: value.module as SupervisionModule,
            limit: value.limit === undefined ? 25 : Number(value.limit),
            ...(typeof value.afterId === 'string' ? { afterId: value.afterId } : {}),
            ...(typeof value.search === 'string' ? { search: value.search } : {}),
          },
          controller.signal,
        );
      }
      await authorize();
      if (Buffer.byteLength(JSON.stringify(result)) > (trace ? 270336 : 131072))
        throw new IdentityError('busy');
      respond(response, 200, result);
    } catch (error) {
      const kind = error instanceof IdentityError ? error.kind : 'busy';
      const status =
        error instanceof BusinessRejection
          ? 422
          : kind === 'unauthenticated'
            ? 401
            : kind === 'forbidden'
              ? 403
              : kind === 'invalid'
                ? 400
                : 503;
      if (!response.headersSent)
        respond(response, status, {
          error: status === 503 ? 'unavailable' : status === 422 ? 'invalid' : kind,
        });
      else response.destroy();
      request.resume();
    } finally {
      clearTimeout(timer);
      controller.abort();
      active--;
    }
  };
}
