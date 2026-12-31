import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { IdentityError } from '../modules/identity/index.js';
import { admitBrowser, type BrowserConfig } from './browser-session.js';
import { respond } from './http-errors.js';

type Handler = (request: IncomingMessage, response: ServerResponse) => Promise<void>;
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/operator/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/operator/desktop-workspace.js', ['desktop-workspace.js', 'text/javascript; charset=utf-8']],
  ['/operator/administration.js', ['administration.js', 'text/javascript; charset=utf-8']],
  [
    '/operator/administrator-portal.js',
    ['administrator-portal.js', 'text/javascript; charset=utf-8'],
  ],
  ['/operator/purchase-evidence.js', ['purchase-evidence.js', 'text/javascript; charset=utf-8']],
  ['/operator/invoice-evidence.js', ['invoice-evidence.js', 'text/javascript; charset=utf-8']],
  ['/operator/intent.js', ['intent.js', 'text/javascript; charset=utf-8']],
  ['/operator/display.js', ['display.js', 'text/javascript; charset=utf-8']],
  ['/operator/business-time.js', ['business-time.js', 'text/javascript; charset=utf-8']],
  ['/operator/receiving.js', ['receiving.js', 'text/javascript; charset=utf-8']],
  ['/operator/jalali-picker.js', ['jalali-picker.js', 'text/javascript; charset=utf-8']],
  ['/operator/jalali-profile.js', ['jalali-profile.js', 'text/javascript; charset=utf-8']],
  ['/operator/jalali-picker.css', ['jalali-picker.css', 'text/css; charset=utf-8']],
  ['/operator/inventory.js', ['inventory.js', 'text/javascript; charset=utf-8']],
  ['/operator/final-weighing.js', ['final-weighing.js', 'text/javascript; charset=utf-8']],
  ['/operator/genealogy.js', ['genealogy.js', 'text/javascript; charset=utf-8']],
  ['/operator/sales.js', ['sales.js', 'text/javascript; charset=utf-8']],
  ['/operator/sales-intent.js', ['sales-intent.js', 'text/javascript; charset=utf-8']],
  ['/operator/reservation.js', ['reservation.js', 'text/javascript; charset=utf-8']],
  ['/operator/reservation-intent.js', ['reservation-intent.js', 'text/javascript; charset=utf-8']],
  ['/operator/shipping.js', ['shipping.js', 'text/javascript; charset=utf-8']],
  ['/operator/shipping-intent.js', ['shipping-intent.js', 'text/javascript; charset=utf-8']],
  ['/operator/production.js', ['production.js', 'text/javascript; charset=utf-8']],
  ['/operator/production-intent.js', ['production-intent.js', 'text/javascript; charset=utf-8']],
  ['/operator/execution.js', ['execution.js', 'text/javascript; charset=utf-8']],
  ['/operator/coil-conversion.js', ['coil-conversion.js', 'text/javascript; charset=utf-8']],
  ['/operator/execution-command.js', ['execution-command.js', 'text/javascript; charset=utf-8']],
  ['/operator/station-execution.js', ['station-execution.js', 'text/javascript; charset=utf-8']],
  ['/operator/work-instruction.js', ['work-instruction.js', 'text/javascript; charset=utf-8']],
  ['/operator/workflow-progress.js', ['workflow-progress.js', 'text/javascript; charset=utf-8']],
  ['/operator/execution-intent.js', ['execution-intent.js', 'text/javascript; charset=utf-8']],
  ['/operator/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/operator/vazirmatn.woff2', ['vazirmatn.woff2', 'font/woff2']],
]);
export function browserHeaders(response: ServerResponse, secure: boolean) {
  response.setHeader('cache-control', 'no-store');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader(
    'content-security-policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  );
  response.setHeader('x-frame-options', 'DENY');
  response.setHeader('referrer-policy', 'no-referrer');
  response.setHeader('cross-origin-opener-policy', 'same-origin');
  response.setHeader('cross-origin-resource-policy', 'same-origin');
  response.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  if (secure) response.setHeader('strict-transport-security', 'max-age=31536000');
}
/** No CORS or arbitrary proxy. Legacy routes still reject Origin and cannot use these cookies. */
export function createBrowserHandler(
  config: BrowserConfig,
  handlers: {
    identity: Handler;
    administration?: Handler;
    purchaseEvidence?: Handler;
    invoiceEvidence?: Handler;
    inbound: Handler;
    receiving: Handler;
    inventory?: Handler;
    finalWeighing?: Handler;
    sales?: Handler;
    reservations?: Handler;
    shipping?: Handler;
    production?: Handler;
    execution?: Handler;
    conversions?: Handler;
    genealogy?: Handler;
  },
) {
  return async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
    const path = request.url ?? '';
    if (!path.startsWith('/ui-api/') && !assets.has(path) && !path.startsWith('/operator/'))
      return false;
    browserHeaders(response, config.origin.startsWith('https:'));
    try {
      if (request.headers.host !== new URL(config.origin).host)
        throw new IdentityError('forbidden');
      const asset = assets.get(path);
      if (asset) {
        if (
          request.method !== 'GET' ||
          request.headers['transfer-encoding'] ||
          Number(request.headers['content-length'] ?? 0) !== 0
        )
          throw new IdentityError('invalid');
        const bytes = await readFile(new URL('../operator/' + asset[0]!, import.meta.url));
        response.writeHead(200, { 'content-type': asset[1]!, 'content-length': bytes.length });
        response.end(bytes);
        return true;
      }
      const route = path.slice('/ui-api'.length);
      const identity = [
        '/identity/login',
        '/identity/logout',
        '/identity/session',
        '/identity/accounts',
        '/identity/account-list',
        '/identity/assignment-catalog',
        '/identity/station-catalog',
        '/identity/trace-customers',
        '/identity/portal-settings',
        '/identity/account-update',
        '/identity/account-state',
        '/identity/password-reset',
        '/identity/password-force',
        '/identity/account-history',
        '/identity/session-revoke',
        '/identity/activation-request',
        '/identity/password-recovery-request',
        '/identity/account-query',
        '/identity/grants',
        '/identity/operator-stations',
        '/identity/disable',
        '/identity/revoke',
        '/identity/password',
      ].includes(route);
      const administration =
        handlers.administration !== undefined &&
        [
          '/administration/supervision',
          '/administration/status',
          '/administration/trace',
          '/administration/station-commands',
        ].includes(route);
      const genealogy =
        handlers.genealogy !== undefined &&
        /^\/genealogy\/(forward|backward)\/(unit|lot|receipt|package|shipment|fact|operation|order|batch|sales_order|receiving_unit)\/[0-9a-f-]{36}$/u.test(
          route,
        );
      const inbound =
        [
          '/purchasing/operational-orders',
          '/purchasing/operational-orders/lookup',
          '/purchasing/inbound-catalogues',
          '/purchasing/inbound-catalogues/query',
        ].includes(route) || /^\/purchasing\/operational-orders\/[0-9a-f-]{36}$/u.test(route);
      const purchaseEvidence =
        handlers.purchaseEvidence !== undefined &&
        (['/purchasing/purchases', '/purchasing/proformas'].includes(route) ||
          /^\/purchasing\/(purchases|proformas)\/[0-9a-f-]{36}$/u.test(route));
      const invoiceEvidence =
        handlers.invoiceEvidence !== undefined &&
        (route === '/finance/invoice-evidence' ||
          /^\/finance\/invoice-evidence\/[0-9a-f-]{36}$/u.test(route));
      const receiving = [
        '/purchasing/receiving/orders/query',
        '/purchasing/receiving/orders/list',
        '/purchasing/receiving/arrivals/query',
        '/purchasing/receiving/confirm',
      ].includes(route);
      const inventory =
        handlers.inventory !== undefined &&
        [
          '/inventory/v1/units/query',
          '/inventory/v1/units/detail',
          '/inventory/v1/lots/units/query',
        ].includes(route);
      const finalWeighing =
        handlers.finalWeighing !== undefined &&
        ['/weighing/v1/orders/query', '/weighing/v1/commands', '/weighing/v1/sales/read'].includes(
          route,
        );
      const sales =
        handlers.sales !== undefined &&
        [
          '/sales/v1/customers/query',
          '/sales/v1/orders/query',
          '/sales/v1/orders/detail',
          '/sales/v1/assessments/query',
          '/sales/v1/assessments/detail',
          '/sales/v1/stock/query',
          '/sales/v1/materials/query',
          '/sales/v1/commands',
        ].includes(route);
      const reservations =
        handlers.reservations !== undefined &&
        [
          '/reservations/v1/query',
          '/reservations/v1/detail',
          '/reservations/v1/order-context',
          '/reservations/v1/stock/query',
          '/reservations/v1/commands',
        ].includes(route);
      const shipping =
        handlers.shipping !== undefined &&
        [
          '/shipping/v1/customers/query',
          '/shipping/v1/orders/query',
          '/shipping/v1/order-context',
          '/shipping/v1/packages/query',
          '/shipping/v1/packages/detail',
          '/shipping/v1/shipments/query',
          '/shipping/v1/shipments/detail',
          '/shipping/v1/commands',
        ].includes(route);
      const execution =
        handlers.execution !== undefined &&
        [
          '/production-execution/v1/customers/query',
          '/production-execution/v1/current-station',
          '/production-execution/v1/work/query',
          '/production-execution/v1/work/detail',
          '/production-execution/v1/materials/query',
          '/production-execution/v1/activity/query',
          '/production-execution/v1/commands',
        ].includes(route);
      const conversions =
        handlers.conversions !== undefined &&
        ['/production/conversions', '/production/conversions/commands'].includes(route);
      const production =
        handlers.production !== undefined &&
        [
          '/production/v1/customers/query',
          '/production/v1/demand/query',
          '/production/v1/dispatches/query',
          '/production/v1/stations/query',
          '/production/v1/demand/detail',
          '/production/v1/sales-reviews/query',
          '/production/v1/sales-reviews/detail',
          '/production/v1/orders/query',
          '/production/v1/orders/detail',
          '/production/v1/materials/query',
          '/production/v1/fulfillment/preview',
          '/production/v1/commands',
        ].includes(route);
      if (
        !identity &&
        !administration &&
        !purchaseEvidence &&
        !invoiceEvidence &&
        !inbound &&
        !receiving &&
        !inventory &&
        !finalWeighing &&
        !sales &&
        !reservations &&
        !shipping &&
        !production &&
        !execution &&
        !conversions &&
        !genealogy
      ) {
        respond(response, 404, { error: 'not-found' });
        request.resume();
        return true;
      }
      admitBrowser(
        request,
        config,
        route === '/identity/login',
        route === '/identity/session' && request.method === 'GET',
      );
      request.url = route;
      await (
        administration
          ? handlers.administration!
          : genealogy
            ? handlers.genealogy!
            : identity
              ? handlers.identity
              : purchaseEvidence
                ? handlers.purchaseEvidence!
                : invoiceEvidence
                  ? handlers.invoiceEvidence!
                  : inbound
                    ? handlers.inbound
                    : inventory
                      ? handlers.inventory!
                      : finalWeighing
                        ? handlers.finalWeighing!
                        : sales
                          ? handlers.sales!
                          : reservations
                            ? handlers.reservations!
                            : shipping
                              ? handlers.shipping!
                              : execution
                                ? handlers.execution!
                                : conversions
                                  ? handlers.conversions!
                                  : production
                                    ? handlers.production!
                                    : handlers.receiving
      )(request, response);
    } catch (error) {
      if (!response.headersSent) response.setHeader('connection', 'close');
      const status =
        error instanceof IdentityError
          ? error.kind === 'unauthenticated'
            ? 401
            : error.kind === 'forbidden'
              ? 403
              : 400
          : 503;
      if (!response.headersSent)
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
      else response.destroy();
      request.resume();
    }
    return true;
  };
}
