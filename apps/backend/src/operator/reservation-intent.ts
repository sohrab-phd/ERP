/** Separate namespace/AAD: accepted PROC/WH and Sales ciphertext is never migrated or overwritten. */
export const reservationPendingSlot = 'navard-p4c-reservation-pending-v1';
const aad = new TextEncoder().encode(reservationPendingSlot);
export interface ReservationIntent {
  installationId: string;
  authorityScopeId: string;
  accountId: string;
  personId: string;
  role: 'ACT-SALES';
  customerId: string;
  path: '/reservations/v1/commands';
  body: string;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const keyUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const commands = new Map([
  ['RequestReservation', 'reservation'],
  ['ActivateReservation', 'reservation'],
]);
const fields = [
  'installationId',
  'authorityScopeId',
  'accountId',
  'personId',
  'role',
  'customerId',
  'path',
  'body',
];
function validReservationBody(serialized: string): boolean {
  const body = JSON.parse(serialized) as Record<string, unknown>;
  // Only our exact JSON serializer creates a pending body; duplicate keys fail this round trip.
  if (JSON.stringify(body) !== serialized) return false;
  if (
    Object.keys(body).sort().join(',') !==
    'command,contract_version,idempotency_key,payload,preconditions,target'
  )
    return false;
  const target = body.target as Record<string, unknown>;
  const payload = body.payload as Record<string, unknown>;
  if (Object.keys(target).sort().join(',') !== 'id,kind') return false;
  if (body.command === 'ActivateReservation') return Object.keys(payload).length === 0;
  return (
    Object.keys(payload).sort().join(',') === 'itemId,kg,orderId,unitId' &&
    ['itemId', 'orderId', 'unitId'].every(
      (name) => typeof payload[name] === 'string' && uuid.test(payload[name]),
    ) &&
    typeof payload.kg === 'string' &&
    payload.kg.length >= 1 &&
    payload.kg.length <= 20 &&
    payload.kg[0] !== '0' &&
    !/[^0-9]/u.test(payload.kg)
  );
}
function valid(value: unknown): asserts value is ReservationIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid recovery');
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).length !== fields.length ||
    fields.some((name) => !Object.hasOwn(record, name))
  )
    throw new Error('Invalid recovery');
  for (const name of ['installationId', 'authorityScopeId', 'accountId', 'personId', 'customerId'])
    if (typeof record[name] !== 'string' || !uuid.test(record[name]))
      throw new Error('Invalid recovery');
  if (
    record.role !== 'ACT-SALES' ||
    record.path !== '/reservations/v1/commands' ||
    typeof record.body !== 'string' ||
    new TextEncoder().encode(record.body).length > 4096
  )
    throw new Error('Invalid recovery');
  const body = JSON.parse(record.body) as {
    command?: string;
    contract_version?: number;
    idempotency_key?: string;
    target?: { kind?: string; id?: string };
    payload?: { customerId?: string };
    preconditions?: unknown;
  };
  const target = body?.target;
  if (
    !body ||
    typeof body.command !== 'string' ||
    !commands.has(body.command) ||
    body.contract_version !== 1 ||
    typeof body.idempotency_key !== 'string' ||
    !keyUuid.test(body.idempotency_key) ||
    !target ||
    target.kind !== commands.get(body.command) ||
    typeof target.id !== 'string' ||
    !uuid.test(target.id) ||
    !body.payload ||
    typeof body.payload !== 'object' ||
    Array.isArray(body.payload) ||
    !body.preconditions ||
    typeof body.preconditions !== 'object' ||
    Array.isArray(body.preconditions) ||
    Object.keys(body.preconditions).length !== 0 ||
    !validReservationBody(record.body)
  )
    throw new Error('Invalid recovery');
}
function bytes(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(value)) throw new Error('Invalid recovery');
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
function base64(value: Uint8Array): string {
  let result = '';
  for (const byte of value) result += String.fromCharCode(byte);
  return btoa(result);
}
async function encryptionKey(secret: string) {
  const key = secret.replace(/-/gu, '+').replace(/_/gu, '/');
  return crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sealReservationIntent(
  intent: ReservationIntent,
  secret: string,
): Promise<string> {
  valid(intent);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    await encryptionKey(secret),
    new TextEncoder().encode(JSON.stringify(intent)),
  );
  return JSON.stringify({
    version: 1,
    iv: base64(iv),
    ciphertext: base64(new Uint8Array(ciphertext)),
  });
}
export async function openReservationIntent(
  value: string,
  secret: string,
): Promise<ReservationIntent> {
  if (value.length > 12000) throw new Error('Invalid recovery');
  const record = JSON.parse(value) as { version?: number; iv?: string; ciphertext?: string };
  if (
    !record ||
    record.version !== 1 ||
    typeof record.iv !== 'string' ||
    typeof record.ciphertext !== 'string'
  )
    throw new Error('Invalid recovery');
  const iv = bytes(record.iv);
  if (iv.length !== 12) throw new Error('Invalid recovery');
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    await encryptionKey(secret),
    bytes(record.ciphertext),
  );
  const intent: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decrypted));
  valid(intent);
  return Object.freeze(intent);
}
