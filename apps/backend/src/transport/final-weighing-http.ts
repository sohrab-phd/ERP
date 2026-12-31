import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  canonicalJson,
  validUuid,
  type ExecutionContext,
  type ExecutionResult,
  type JsonObject,
} from '@navard/shared-kernel';
import { IdentityError, type IdentityService } from '../modules/identity/index.js';
import { browserRequest } from './browser-session.js';
import { requestJson, sessionToken } from './identity-http.js';
import { respond } from './http-errors.js';

const validOrderNumber = (value: unknown): value is string =>
  typeof value === 'string' && /^SO-[0-9]{8,19}$/u.test(value);

/** Encrypted session-bound cursor hides pagination anchors for ineligible orders. */
export class FinalWeighingCursors {
  constructor(
    private readonly secret: string,
    private readonly origin: string,
  ) {}
  binding(value: unknown): string {
    return createHash('sha256')
      .update(canonicalJson(value as JsonObject))
      .digest('base64url');
  }
  private key(): Buffer {
    return createHash('sha256')
      .update(JSON.stringify(['final-weighing-cursor-v1', this.origin, this.secret]))
      .digest();
  }
  read(cursor: string | undefined, binding: string): { afterNumber?: string; issuedAt: number } {
    if (!cursor) return { issuedAt: Date.now() };
    try {
      if (cursor.length > 2048 || !/^[A-Za-z0-9_-]+$/u.test(cursor)) throw new Error();
      const raw = Buffer.from(cursor, 'base64url');
      if (raw.toString('base64url') !== cursor || raw.length < 29) throw new Error();
      const decipher = createDecipheriv('aes-256-gcm', this.key(), raw.subarray(0, 12));
      decipher.setAuthTag(raw.subarray(12, 28));
      const plain = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
      const value = JSON.parse(plain.toString('utf8')) as {
        v: number;
        b: string;
        after: unknown;
        iat: number;
      };
      if (
        value.v !== 1 ||
        value.b !== binding ||
        !validOrderNumber(value.after) ||
        !Number.isSafeInteger(value.iat) ||
        value.iat > Date.now() ||
        Date.now() - value.iat >= 300000
      )
        throw new Error();
      return { afterNumber: value.after, issuedAt: value.iat };
    } catch {
      throw new IdentityError('invalid');
    }
  }
  next(afterNumber: string, issuedAt: number, binding: string): string {
    if (!validOrderNumber(afterNumber)) throw new Error('Invalid order number');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const plain = JSON.stringify({ v: 1, b: binding, after: afterNumber, iat: issuedAt });
    const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
  }
}

/** Dedicated narrow browser boundary; never accepts a caller-supplied principal. */
export function createFinalWeighingHandler(ports: {
  identity: IdentityService;
  command(input: string, actor: ExecutionContext): Promise<ExecutionResult>;
  resolveOrder(actor: ExecutionContext, orderNumber: string): Promise<string | undefined>;
  orders(
    actor: ExecutionContext,
    cursor: string | undefined,
    sessionBinding: string,
  ): Promise<unknown>;
  salesRead(actor: ExecutionContext, orderId: string): Promise<unknown>;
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
      if (!browserRequest(request)) throw new IdentityError('forbidden');
      if (request.method !== 'POST') {
        respond(response, 405, { error: 'method-not-allowed' });
        return;
      }
      const readSales = request.url === '/weighing/v1/sales/read';
      const isCommand = request.url === '/weighing/v1/commands';
      if (!readSales && !isCommand && request.url !== '/weighing/v1/orders/query') {
        respond(response, 404, { error: 'not-found' });
        return;
      }
      const role = readSales ? 'ACT-SALES' : 'ACT-WH';
      const roleHeaders = request.rawHeaders.filter(
        (_, i) => i % 2 === 0 && request.rawHeaders[i]?.toLowerCase() === 'x-erp-role',
      ).length;
      const customerHeaders = request.rawHeaders.filter(
        (_, i) => i % 2 === 0 && request.rawHeaders[i]?.toLowerCase() === 'x-customer-id',
      ).length;
      const customer = request.headers['x-customer-id'];
      if (
        roleHeaders !== 1 ||
        request.headers['x-erp-role'] !== role ||
        (readSales ? customerHeaders !== 1 || !validUuid(customer) : customerHeaders !== 0)
      )
        throw new IdentityError('forbidden');
      const token = sessionToken(request);
      const actor = await ports.identity.context(
        token,
        role,
        readSales ? (customer as string) : undefined,
      );
      const input = await requestJson(request);
      if (isCommand) {
        if (input.command !== 'RecordFinalWeight') throw new IdentityError('invalid');
        const rawTarget = input.target;
        if (!rawTarget || typeof rawTarget !== 'object' || Array.isArray(rawTarget))
          throw new IdentityError('invalid');
        const target = rawTarget as Record<string, unknown>;
        if (
          Object.keys(target).length !== 2 ||
          target.kind !== 'sales-order-number' ||
          !validOrderNumber(target.id)
        )
          throw new IdentityError('invalid');
        const id = await ports.resolveOrder(actor, target.id);
        if (!id) {
          respond(response, 422, { error: 'not-accepted' });
          return;
        }
        const result = await ports.command(
          JSON.stringify({ ...input, target: { kind: 'sales-order', id } }),
          actor,
        );
        const status =
          result.status === 'completed' && result.result.outcome === 'accepted'
            ? 200
            : result.status === 'technical'
              ? 503
              : result.status === 'admission-denied' && result.family === 'GUARD_ACTOR'
                ? 403
                : 422;
        // The command envelope's UUID identities remain internal to the trusted boundary.
        const safe =
          status === 200 && result.status === 'completed'
            ? { status: 'completed', replayed: result.replayed, result: { outcome: 'accepted' } }
            : status === 422
              ? { error: 'not-accepted' }
              : { error: status === 403 ? 'forbidden' : 'unavailable' };
        respond(response, status, safe);
      } else if (readSales) {
        if (Object.keys(input).length !== 1 || !validUuid(input.orderId))
          throw new IdentityError('invalid');
        const result = await ports.salesRead(actor, input.orderId);
        respond(
          response,
          result === undefined ? 404 : 200,
          result === undefined ? { error: 'not-found' } : { data: result },
        );
      } else {
        if (
          Object.keys(input).some((key) => key !== 'cursor') ||
          (input.cursor !== undefined &&
            (typeof input.cursor !== 'string' || input.cursor.length > 2048))
        )
          throw new IdentityError('invalid');
        const sessionBinding = createHash('sha256').update(token).digest('base64url');
        const body = {
          data: await ports.orders(actor, input.cursor, sessionBinding),
        };
        if (Buffer.byteLength(JSON.stringify(body), 'utf8') > 262144)
          respond(response, 503, { error: 'unavailable' });
        else respond(response, 200, body);
      }
    } catch (error) {
      const status =
        error instanceof IdentityError
          ? error.kind === 'unauthenticated'
            ? 401
            : error.kind === 'forbidden'
              ? 403
              : 400
          : 503;
      respond(response, status, {
        error:
          status === 401
            ? 'unauthenticated'
            : status === 403
              ? 'forbidden'
              : status === 400
                ? 'invalid'
                : 'unavailable',
      });
    } finally {
      active--;
      request.resume();
    }
  };
}
