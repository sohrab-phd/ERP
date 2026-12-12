import type { TransactionContext } from '@navard/shared-kernel';

export const humanRoles = [
  'ACT-SEC',
  'ACT-SALES',
  'ACT-PROC',
  'ACT-WH',
  'ACT-PLAN',
  'ACT-OP',
  'ACT-SHIP',
  'ACT-FIN',
  'ACT-CUST',
] as const;
export type HumanRole = (typeof humanRoles)[number];
export interface Account {
  id: string;
  installationId: string;
  personId: string;
  username: string;
  passwordHash: string;
  enabled: boolean;
  enrollmentPending?: boolean;
  displayName?: string;
  locked?: boolean;
  passwordChangeRequired?: boolean;
  administratorRestricted?: boolean;
}
export interface Grant {
  actorRole: HumanRole;
  authorityScopeId: string;
  customerScope: string;
  /** Explicit managerial disposition authority; never inferred from a role name. */
  productionDisposition?: boolean;
}
export interface SessionRecord {
  digest: string;
  accountId: string;
  personId: string;
  username: string;
  installationId: string;
  expiresAt: Date;
  passwordChangeRequired?: boolean;
  administratorRestricted?: boolean;
}
export type SecurityEvent =
  | 'LOGIN_ACCEPTED'
  | 'LOGIN_DENIED'
  | 'LOGOUT'
  | 'SESSION_REVOKED'
  | 'ACCOUNT_CREATED'
  | 'ACCOUNT_DISABLED'
  | 'GRANT_CHANGED'
  | 'PASSWORD_CHANGED'
  | 'ACCOUNT_UPDATED'
  | 'ACCOUNT_STATE_CHANGED'
  | 'PASSWORD_RESET'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'ACCOUNT_ACTIVATION_REQUESTED'
  | 'PASSWORD_RECOVERY_REQUESTED'
  | 'APPLICATION_SETTINGS_CHANGED';
export interface AdminAccountSummary {
  accountId: string;
  personId: string;
  username: string;
  displayName: string;
  enabled: boolean;
  locked: boolean;
  passwordChangeRequired: boolean;
  enrollmentPending: boolean;
  lastLoginAt: Date | null;
  activeSessions: number;
}
export interface AdminHistory {
  sessions: { sessionId: string; createdAt: Date; lastSeenAt: Date; expiresAt: Date }[];
  events: {
    event: string;
    occurredAt: Date;
    actorPersonId: string | null;
    targetPersonId: string | null;
  }[];
  activity: { event: string; command: string | null; occurredAt: Date }[];
}
export interface IdentityStore {
  staffCustomers?(
    installation: string,
    authority: string,
    take: number,
    tx: TransactionContext,
    afterId?: string,
  ): Promise<{ customerId: string }[]>;
  portalSettings?(
    tx: TransactionContext,
    installation: string,
  ): Promise<{ supervisionPageSize: number }>;
  savePortalSettings?(
    tx: TransactionContext,
    installation: string,
    person: string,
    pageSize: number,
  ): Promise<void>;
  restrictAdministrator?(tx: TransactionContext, installation: string, id: string): Promise<void>;
  lastLogin?(tx: TransactionContext, installation: string, person: string): Promise<Date | null>;
  listAccounts?(
    tx: TransactionContext,
    installation: string,
    search: string,
    status: string,
    afterId?: string,
  ): Promise<{
    accounts: AdminAccountSummary[];
    counts: {
      total: number;
      active: number;
      inactive: number;
      locked: number;
      activeSessions: number;
    };
  }>;
  updateProfile?(
    tx: TransactionContext,
    installation: string,
    id: string,
    username: string,
    displayName: string,
  ): Promise<void>;
  updateState?(
    tx: TransactionContext,
    installation: string,
    id: string,
    enabled: boolean,
    locked: boolean,
  ): Promise<void>;
  forcePassword?(tx: TransactionContext, installation: string, id: string): Promise<void>;
  accountHistory?(
    tx: TransactionContext,
    installation: string,
    id: string,
    person: string,
  ): Promise<AdminHistory>;
  revokeSessionId?(
    tx: TransactionContext,
    installation: string,
    id: string,
    sessionId: string,
  ): Promise<void>;

  setOperatorStation?(
    tx: TransactionContext,
    installation: string,
    authority: string,
    accountId: string,
    station: string,
    enabled: boolean,
  ): Promise<void>;
  operatorStations?(
    installationId: string,
    authorityScopeId: string,
    accountId: string,
    tx?: TransactionContext,
  ): Promise<readonly string[]>;
  hasCustomerGrants?(
    installation: string,
    authority: string,
    customerId: string,
    tx: TransactionContext,
  ): Promise<boolean>;
  planningCustomers?(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    afterId: string | undefined,
    take: number,
    customerId: string | undefined,
    tx: TransactionContext,
  ): Promise<readonly { customerId: string }[]>;
  planningAccess?(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    customers: readonly string[],
    tx?: TransactionContext,
  ): Promise<boolean>;
  executionCustomers?(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    role: 'ACT-OP' | 'ACT-PLAN',
    afterId: string | undefined,
    take: number,
    customerId: string | undefined,
    tx: TransactionContext,
  ): Promise<readonly { customerId: string }[]>;
  executionAccess?(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    role: 'ACT-OP' | 'ACT-PLAN',
    customers: readonly string[],
    tx?: TransactionContext,
  ): Promise<boolean>;
  shippingCustomers?(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    afterId: string | undefined,
    take: number,
    customerId: string | undefined,
    tx: TransactionContext,
  ): Promise<readonly { customerId: string }[]>;
  /** Nonlocking, bounded browser projection; never the full Sales grant roster. */
  browserGrants?(
    installation: string,
    authority: string,
    accountId: string,
    tx?: TransactionContext,
  ): Promise<{
    grants: Grant[];
    hasCustomerSales: boolean;
    hasCustomerShipping?: boolean;
    hasCustomerPlanning?: boolean;
    hasCustomerExecution?: boolean;
  }>;
  readSession?(
    installation: string,
    digest: string,
    tx?: TransactionContext,
  ): Promise<SessionRecord | undefined>;
  salesAccess?(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    customers: readonly string[],
    tx?: TransactionContext,
  ): Promise<boolean>;
  shippingAccess?(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    customers: readonly string[],
    tx?: TransactionContext,
  ): Promise<boolean>;
  currentGrant(
    installation: string,
    digest: string,
    accountId: string,
    personId: string,
    grant: Grant,
    tx?: TransactionContext,
  ): Promise<boolean>;
  findAccount(
    installation: string,
    username: string,
    tx?: TransactionContext,
  ): Promise<Account | undefined>;
  account(tx: TransactionContext, installation: string, id: string): Promise<Account | undefined>;
  insertAccount(tx: TransactionContext, account: Account): Promise<void>;
  updatePassword(
    tx: TransactionContext,
    installation: string,
    id: string,
    hash: string,
  ): Promise<void>;
  disableAccount(tx: TransactionContext, installation: string, id: string): Promise<void>;
  adminLock(tx: TransactionContext, installation: string): Promise<void>;
  setGrant(
    tx: TransactionContext,
    installation: string,
    id: string,
    grant: Grant,
    enabled: boolean,
  ): Promise<void>;
  clearOtherRoles(
    tx: TransactionContext,
    installation: string,
    id: string,
    role: HumanRole,
  ): Promise<void>;
  clearOperatorStations(tx: TransactionContext, installation: string, id: string): Promise<void>;
  grants(tx: TransactionContext | undefined, installation: string, id: string): Promise<Grant[]>;
  countAdmins(tx: TransactionContext, installation: string, scope: string): Promise<number>;
  createSession(
    tx: TransactionContext,
    installation: string,
    accountId: string,
    digest: string,
  ): Promise<Date>;
  session(
    tx: TransactionContext | undefined,
    installation: string,
    digest: string,
    touch?: boolean,
  ): Promise<SessionRecord | undefined>;
  revokeSession(tx: TransactionContext, installation: string, digest: string): Promise<void>;
  revokeAccountSessions(
    tx: TransactionContext,
    installation: string,
    accountId: string,
  ): Promise<void>;
  audit(
    tx: TransactionContext,
    installation: string,
    event: SecurityEvent,
    actorPerson?: string,
    targetPerson?: string,
    details?: Partial<Grant> & {
      enabled?: boolean;
      locked?: boolean;
      station?: string;
      supervisionPageSize?: number;
    },
  ): Promise<void>;
}
export class IdentityError extends Error {
  constructor(readonly kind: 'unauthenticated' | 'forbidden' | 'invalid' | 'conflict' | 'busy') {
    super('Identity request denied.');
    this.name = 'IdentityError';
  }
}
