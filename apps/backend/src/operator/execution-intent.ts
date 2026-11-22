import { validExecutionBody } from './execution.js';

/** Separate encryption namespace; no accepted workspace ciphertext is migrated. */
export const executionPendingSlot = 'navard-p5b-execution-pending-v1';
const aad = new TextEncoder().encode(executionPendingSlot);
export interface ExecutionIntent {
  installationId: string;
  authorityScopeId: string;
  accountId: string;
  personId: string;
  role: 'ACT-PLAN' | 'ACT-OP';
  customerId: string;
  path: '/production-execution/v1/commands';
  body: string;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function valid(value: unknown): asserts value is ExecutionIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid recovery');
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).sort().join(',') !==
    'accountId,authorityScopeId,body,customerId,installationId,path,personId,role'
  )
    throw new Error('Invalid recovery');
  for (const name of ['installationId', 'authorityScopeId', 'accountId', 'personId', 'customerId'])
    if (typeof v[name] !== 'string' || !uuid.test(v[name])) throw new Error('Invalid recovery');
  if (
    !['ACT-PLAN', 'ACT-OP'].includes(v.role as string) ||
    v.path !== '/production-execution/v1/commands' ||
    typeof v.body !== 'string' ||
    !validExecutionBody(v.body, v.role as ExecutionIntent['role'])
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
async function key(secret: string) {
  return crypto.subtle.importKey(
    'raw',
    bytes(secret.replace(/-/gu, '+').replace(/_/gu, '/')),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  );
}
export async function sealExecutionIntent(
  intent: ExecutionIntent,
  secret: string,
): Promise<string> {
  valid(intent);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    await key(secret),
    new TextEncoder().encode(JSON.stringify(intent)),
  );
  return JSON.stringify({
    version: 1,
    iv: base64(iv),
    ciphertext: base64(new Uint8Array(ciphertext)),
  });
}
export async function openExecutionIntent(value: string, secret: string): Promise<ExecutionIntent> {
  if (value.length > 12000) throw new Error('Invalid recovery');
  const r = JSON.parse(value) as { version?: number; iv?: string; ciphertext?: string };
  if (
    !r ||
    Object.keys(r).sort().join(',') !== 'ciphertext,iv,version' ||
    r.version !== 1 ||
    typeof r.iv !== 'string' ||
    typeof r.ciphertext !== 'string'
  )
    throw new Error('Invalid recovery');
  const iv = bytes(r.iv);
  if (iv.length !== 12) throw new Error('Invalid recovery');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    await key(secret),
    bytes(r.ciphertext),
  );
  const intent: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
  valid(intent);
  return Object.freeze(intent);
}
