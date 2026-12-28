import { browserRequest } from './browser-session.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  BusinessRejection,
  type ExecutionContext,
  type ExecutionResult,
  validUuid,
} from '@navard/shared-kernel';
import { IdentityError, type IdentityService } from '../modules/identity/index.js';
import { requestJson, sessionToken } from './identity-http.js';
import { respond } from './http-errors.js';
export function createInternalConversionHandler(ports: {
  identity: IdentityService;
  command: (input: string, actor: ExecutionContext) => Promise<ExecutionResult>;
  query: (actor: ExecutionContext) => Promise<unknown>;
}) {
  let active = 0;
  return async (request: IncomingMessage, response: ServerResponse) => {
    if (active >= 8) {
      respond(response, 503, { error: 'unavailable' });
      request.resume();
      return;
    }
    active++;
    try {
      if (request.headers.origin && !browserRequest(request)) throw new IdentityError('forbidden');
      const post = request.url === '/production/conversions/commands',
        read = request.url === '/production/conversions';
      if (!post && !read) {
        respond(response, 404, { error: 'not-found' });
        return;
      }
      if (request.method !== (post ? 'POST' : 'GET')) {
        respond(response, 405, { error: 'method-not-allowed' });
        return;
      }
      const body = post ? await requestJson(request) : undefined;
      const role =
        body?.command === 'ReportCoilConversion'
          ? 'ACT-OP'
          : post
            ? 'ACT-PLAN'
            : request.headers['x-erp-role'];
      if (role !== 'ACT-PLAN' && role !== 'ACT-OP') throw new IdentityError('forbidden');
      const customer = request.headers['x-customer-id'];
      if (body?.command === 'ConfirmCoilOpening' ? !validUuid(customer) : customer !== undefined)
        throw new IdentityError('forbidden');
      if (
        post &&
        ![
          'ConfirmCoilOpening',
          'IssueCoilConversion',
          'ReportCoilConversion',
          'ClassifyCoilConversion',
        ].includes(String(body?.command))
      )
        throw new IdentityError('invalid');
      const actor = await ports.identity.context(
        sessionToken(request),
        role,
        customer as string | undefined,
      );
      if (post) {
        const result = await ports.command(JSON.stringify(body), actor);
        respond(
          response,
          result.status === 'completed'
            ? result.result.outcome === 'accepted'
              ? 200
              : 422
            : result.status === 'admission-denied'
              ? 403
              : result.status === 'conflict'
                ? 409
                : 503,
          result,
        );
      } else respond(response, 200, await ports.query(actor));
    } catch (e) {
      if (e instanceof IdentityError)
        respond(response, e.kind === 'invalid' ? 400 : 403, { error: e.kind });
      else if (e instanceof BusinessRejection) respond(response, 403, { error: 'forbidden' });
      else respond(response, 503, { error: 'unavailable' });
    } finally {
      active--;
    }
  };
}
