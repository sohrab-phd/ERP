import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  validUuid,
  validUnicode,
  type ExecutionContext,
  type TransactionContext,
  type TransactionPort,
  type TransactionSession,
} from '@navard/shared-kernel';
import {
  humanRoles,
  IdentityError,
  type Account,
  type Grant,
  type HumanRole,
  type IdentityStore,
  type SessionRecord,
} from './contracts.js';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from './password.js';

const roleLabels: Record<HumanRole, string> = {
  'ACT-SEC': 'مدیر سامانه',
  'ACT-SALES': 'فروش',
  'ACT-PROC': 'تدارکات',
  'ACT-WH': 'انبار',
  'ACT-PLAN': 'برنامه‌ریزی تولید',
  'ACT-OP': 'اجرای تولید',
  'ACT-SHIP': 'ارسال',
  'ACT-FIN': 'مالی',
  'ACT-CUST': 'مشتری',
};
/** Production-owned station catalog; the transaction must be shared with identity. */
export interface IdentityStationCatalog {
  list(
    tx: TransactionContext,
    installation: string,
    authority: string,
  ): Promise<
    readonly {
      stationId: string;
      displayName: string;
      description: string | null;
      active: boolean;
      revision: number;
    }[]
  >;
  requireActive(
    tx: TransactionContext,
    installation: string,
    authority: string,
    stationId: string,
  ): Promise<boolean>;
}

interface Issuance {
  digest: string;
  accountId: string;
}
interface SalesQueryTransactions {
  begin(mode?: 'write' | 'read-snapshot', signal?: AbortSignal): Promise<TransactionSession>;
}
export interface SelfSession {
  passwordChangeRequired?: boolean;
  accountId: string;
  personId: string;
  username: string;
  expiresAt: Date;
  grants: Grant[];
  hasCustomerSales?: boolean;
  hasCustomerShipping?: boolean;
  hasCustomerPlanning?: boolean;
  hasCustomerExecution?: boolean;
  executionStations?: readonly string[];
  traceScopes?: readonly { actorRole: 'ACT-WH' | 'ACT-SALES' | 'ACT-SEC'; customerId: string }[];
  traceScopesHasMore?: boolean;
  installationId?: string;
  authorityScopeId?: string;
}
/** Private authenticated query capability. Never serialized into browser DTOs. */
export interface SalesBrowserPrincipal {
  readonly installationId: string;
  readonly authorityScopeId: string;
  readonly accountId: string;
  readonly personId: string;
  readonly sessionDigest: string;
}
export type ShippingBrowserPrincipal = SalesBrowserPrincipal;
export type PlanningBrowserPrincipal = SalesBrowserPrincipal;
export interface ExecutionBrowserPrincipal extends SalesBrowserPrincipal {
  readonly actorRole: 'ACT-OP' | 'ACT-PLAN';
}
const authenticatedContexts = new WeakSet<ExecutionContext>();

/** A distinct person is evidence only; business approval authority remains owner policy. */
export function distinctAuthenticatedPersons(
  first: ExecutionContext,
  second: ExecutionContext,
): boolean {
  return (
    authenticatedContexts.has(first) &&
    authenticatedContexts.has(second) &&
    first.temporary !== true &&
    second.temporary !== true &&
    first.principal.issuer === second.principal.issuer &&
    first.principal.subject !== second.principal.subject
  );
}

export function normalizeUsername(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 256) return undefined;
  const username = value.trim();
  return /^[A-Za-z0-9._()*-]{1,64}$/u.test(username) ? username : undefined;
}
function digest(token: string): string {
  if (
    typeof token !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/u.test(token) ||
    Buffer.from(token, 'base64url').toString('base64url') !== token
  )
    throw new IdentityError('unauthenticated');
  return createHash('sha256').update(token).digest('hex');
}
function validCustomer(scope: unknown): scope is string {
  return (
    typeof scope === 'string' &&
    scope.length > 0 &&
    scope.length <= 256 &&
    validUnicode(scope) &&
    Buffer.byteLength(scope, 'utf8') <= 256 &&
    !/[\u0000-\u001f\u007f]/u.test(scope)
  );
}
function sameGrant(grant: Grant, role: HumanRole, authority: string, customer: string): boolean {
  return (
    grant.actorRole === role &&
    grant.authorityScopeId === authority &&
    (grant.customerScope === customer || (role !== 'ACT-CUST' && grant.customerScope === ''))
  );
}

export class IdentityService {
  private readonly issued = new WeakMap<ExecutionContext, Issuance>();
  private readonly salesReaders = new WeakSet<SalesBrowserPrincipal>();
  private readonly shippingReaders = new WeakSet<ShippingBrowserPrincipal>();
  private readonly executionReaders = new WeakSet<ExecutionBrowserPrincipal>();
  private readonly planningReaders = new WeakSet<PlanningBrowserPrincipal>();
  constructor(
    private readonly store: IdentityStore,
    private readonly transactions: TransactionPort,
    private readonly installationId: string,
    private readonly authorityScopeId: string,
    private readonly salesQueryTransactions?: SalesQueryTransactions,
    private readonly stationCatalog?: IdentityStationCatalog,
  ) {
    if (!validUuid(installationId) || !validUuid(authorityScopeId))
      throw new IdentityError('invalid');
  }

  private async transaction<T>(
    work: (tx: TransactionContext) => Promise<T>,
    sales?: {
      readOnly?: boolean;
      signal?: AbortSignal | undefined;
    },
  ): Promise<T> {
    let session: TransactionSession | undefined;
    try {
      session =
        sales && this.salesQueryTransactions
          ? await this.salesQueryTransactions.begin(
              sales.readOnly ? 'read-snapshot' : 'write',
              sales.signal,
            )
          : await this.transactions.begin();
      const active = session;
      const pending = (async () => {
        const result = await work(active.context);
        await active.commit();
        await active.release();
        return result;
      })();
      return await (active.aborted === undefined
        ? pending
        : Promise.race([pending, active.aborted]));
    } catch (error) {
      if (session) {
        let discard = false;
        try {
          await session.rollback();
        } catch {
          discard = true;
        }
        try {
          await session.release(discard);
        } catch {
          /* Adapter cleanup is fail-closed. */
        }
      }
      if (error instanceof IdentityError) throw error;
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505')
        throw new IdentityError('conflict');
      throw new IdentityError('busy');
    }
  }

  private async requireSession(
    tx: TransactionContext | undefined,
    tokenDigest: string,
    touch = false,
  ): Promise<SessionRecord> {
    const session = await this.store.session(tx, this.installationId, tokenDigest, touch);
    if (!session) throw new IdentityError('unauthenticated');
    return session;
  }
  private async requireAdmin(tx: TransactionContext, tokenDigest: string): Promise<SessionRecord> {
    await this.store.adminLock(tx, this.installationId);
    const actor = await this.requireSession(tx, tokenDigest, true);
    if (actor.passwordChangeRequired) throw new IdentityError('forbidden');
    const grants = await this.store.grants(tx, this.installationId, actor.accountId);
    if (!grants.some((grant) => sameGrant(grant, 'ACT-SEC', this.authorityScopeId, '')))
      throw new IdentityError('forbidden');
    return actor;
  }
  private async requireAccount(tx: TransactionContext, accountId: string): Promise<Account> {
    if (!validUuid(accountId)) throw new IdentityError('invalid');
    const account = await this.store.account(tx, this.installationId, accountId);
    if (!account) throw new IdentityError('forbidden');
    return account;
  }
  private async preserveAdmin(tx: TransactionContext): Promise<void> {
    if ((await this.store.countAdmins(tx, this.installationId, this.authorityScopeId)) < 1)
      throw new IdentityError('conflict');
  }

  private async mutableTarget(
    tx: TransactionContext,
    actor: SessionRecord,
    accountId: string,
    credentials = false,
  ) {
    const target = await this.requireAccount(tx, accountId);
    const grants = await this.store.grants(tx, this.installationId, target.id);
    if (
      credentials &&
      (actor.accountId === target.id || grants.some((g) => g.actorRole === 'ACT-SEC'))
    )
      throw new IdentityError('forbidden');
    return target;
  }
  async listAccounts(token: string, input: { search?: string; status?: string; afterId?: string }) {
    const rawSearch = input.search ?? '',
      status = input.status ?? 'all';
    if (
      typeof rawSearch !== 'string' ||
      rawSearch.length > 120 ||
      !validUnicode(rawSearch) ||
      /[\p{C}\p{Zl}\p{Zp}]/u.test(rawSearch) ||
      /\p{M}/u.test(rawSearch.normalize('NFKC')) ||
      !['all', 'active', 'inactive', 'locked'].includes(status) ||
      (input.afterId !== undefined && !validUuid(input.afterId))
    )
      throw new IdentityError('invalid');
    // Keep Persian display-name searches, without normalizing non-ASCII input
    // into an otherwise valid username search.
    const search = rawSearch.trim();
    return this.transaction(async (tx) => {
      await this.requireAdmin(tx, digest(token));
      if (!this.store.listAccounts) throw new IdentityError('busy');
      const value = await this.store.listAccounts(
        tx,
        this.installationId,
        search,
        status,
        input.afterId,
      );
      return {
        accounts: value.accounts.slice(0, 50),
        counts: value.counts,
        nextAfterId: value.accounts.length > 50 ? value.accounts[49]!.accountId : null,
      };
    });
  }
  async portalSettings(token: string, pageSize?: number) {
    if (pageSize !== undefined && ![10, 20, 30, 50].includes(pageSize))
      throw new IdentityError('invalid');
    return this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, digest(token));
      if (!this.store.portalSettings) throw new IdentityError('busy');
      if (pageSize !== undefined) {
        if (!this.store.savePortalSettings) throw new IdentityError('busy');
        await this.store.savePortalSettings(tx, this.installationId, actor.personId, pageSize);
        await this.store.audit(
          tx,
          this.installationId,
          'APPLICATION_SETTINGS_CHANGED',
          actor.personId,
          actor.personId,
          { supervisionPageSize: pageSize },
        );
      }
      return this.store.portalSettings(tx, this.installationId);
    });
  }
  async updateProfile(
    token: string,
    input: { accountId: string; username: string; displayName: string },
  ) {
    if (
      !normalizeUsername(input.username) ||
      typeof input.displayName !== 'string' ||
      input.displayName.length > 120 ||
      !validUnicode(input.displayName) ||
      /[\u0000-\u001f\u007f]/u.test(input.displayName)
    )
      throw new IdentityError('invalid');
    await this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, digest(token));
      const target = await this.requireAccount(tx, input.accountId);
      if (
        target.id !== actor.accountId &&
        (await this.store.grants(tx, this.installationId, target.id)).some(
          (g) => g.actorRole === 'ACT-SEC',
        )
      )
        throw new IdentityError('forbidden');
      if (!this.store.updateProfile) throw new IdentityError('busy');
      await this.store.updateProfile(
        tx,
        this.installationId,
        target.id,
        normalizeUsername(input.username)!,
        input.displayName,
      );
      await this.store.audit(
        tx,
        this.installationId,
        'ACCOUNT_UPDATED',
        actor.personId,
        target.personId,
      );
    });
  }
  async setAccountState(
    token: string,
    input: { accountId: string; enabled: boolean; locked: boolean },
  ) {
    if (typeof input.enabled !== 'boolean' || typeof input.locked !== 'boolean')
      throw new IdentityError('invalid');
    await this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, digest(token)),
        target = await this.requireAccount(tx, input.accountId);
      if (input.enabled && target.enrollmentPending) throw new IdentityError('conflict');
      if (!this.store.updateState) throw new IdentityError('busy');
      await this.store.updateState(tx, this.installationId, target.id, input.enabled, input.locked);
      if (!input.enabled || input.locked)
        await this.store.revokeAccountSessions(tx, this.installationId, target.id);
      await this.preserveAdmin(tx);
      await this.store.audit(
        tx,
        this.installationId,
        'ACCOUNT_STATE_CHANGED',
        actor.personId,
        target.personId,
        { enabled: input.enabled, locked: input.locked },
      );
    });
  }
  async requestCredentialProcedure(token: string, accountId: string, activation: boolean) {
    await this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, digest(token)),
        target = await this.requireAccount(tx, accountId);
      if (target.id === actor.accountId) throw new IdentityError('forbidden');
      if (activation && !target.enrollmentPending && target.enabled)
        throw new IdentityError('conflict');
      await this.store.audit(
        tx,
        this.installationId,
        activation ? 'ACCOUNT_ACTIVATION_REQUESTED' : 'PASSWORD_RECOVERY_REQUESTED',
        actor.personId,
        target.personId,
      );
    });
    return { status: 'blocked-custodian-not-provisioned' as const };
  }
  async resetPassword(token: string, accountId: string, newPassword?: string) {
    const tokenDigest = digest(token);
    if (newPassword !== undefined) {
      await this.transaction(async (tx) => {
        await this.requireAdmin(tx, tokenDigest);
      });
      // Independent credential delivery/enrollment is an unresolved Owner policy.
      // Installing an administrator-known secret would enable indirect impersonation.
      throw new IdentityError('conflict');
    }
    await this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, tokenDigest),
        target = await this.mutableTarget(tx, actor, accountId, true);
      if (!this.store.forcePassword) throw new IdentityError('busy');
      await this.store.forcePassword(tx, this.installationId, target.id);
      await this.store.revokeAccountSessions(tx, this.installationId, target.id);
      await this.preserveAdmin(tx);
      await this.store.audit(
        tx,
        this.installationId,
        'PASSWORD_CHANGE_REQUIRED',
        actor.personId,
        target.personId,
      );
    });
  }
  async accountHistory(token: string, accountId: string) {
    return this.transaction(async (tx) => {
      await this.requireAdmin(tx, digest(token));
      const target = await this.requireAccount(tx, accountId);
      if (!this.store.accountHistory) throw new IdentityError('busy');
      return this.store.accountHistory(tx, this.installationId, target.id, target.personId);
    });
  }
  async revokeSessionId(token: string, accountId: string, sessionId: string) {
    if (!validUuid(sessionId)) throw new IdentityError('invalid');
    await this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, digest(token)),
        target = await this.requireAccount(tx, accountId);
      if (!this.store.revokeSessionId) throw new IdentityError('busy');
      await this.store.revokeSessionId(tx, this.installationId, target.id, sessionId);
      await this.store.audit(
        tx,
        this.installationId,
        'SESSION_REVOKED',
        actor.personId,
        target.personId,
      );
    });
  }
  async canExecuteBusiness(context: ExecutionContext, tx?: TransactionContext): Promise<boolean> {
    const issued = this.issued.get(context);
    if (!issued || !(await this.isCurrent(context, tx))) return false;
    const session = await this.store.session(tx, this.installationId, issued.digest);
    if (!session || session.administratorRestricted) return false;
    const grants = await this.store.grants(tx, this.installationId, issued.accountId);
    return !grants.some(
      (g) =>
        g.actorRole === 'ACT-SEC' &&
        g.authorityScopeId === this.authorityScopeId &&
        g.customerScope === '',
    );
  }
  async login(username: string, password: string): Promise<{ token: string; expiresAt: Date }> {
    const normalized = normalizeUsername(username);
    const account = normalized
      ? await this.store.findAccount(this.installationId, normalized)
      : undefined;
    const verified = await verifyPassword(password, account?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!verified || !account || !account.enabled || account.locked) {
      await this.transaction((tx) => this.store.audit(tx, this.installationId, 'LOGIN_DENIED'));
      throw new IdentityError('unauthenticated');
    }
    const token = randomBytes(32).toString('base64url');
    const result = await this.transaction(async (tx) => {
      const locked = await this.store.account(tx, this.installationId, account.id);
      const currentName = await this.store.findAccount(this.installationId, normalized!, tx);
      if (
        !locked ||
        currentName?.id !== account.id ||
        !locked.enabled ||
        locked.locked ||
        locked.passwordHash !== account.passwordHash
      ) {
        await this.store.audit(tx, this.installationId, 'LOGIN_DENIED');
        return undefined;
      }
      const expiresAt = await this.store.createSession(
        tx,
        this.installationId,
        account.id,
        digest(token),
      );
      await this.store.audit(
        tx,
        this.installationId,
        'LOGIN_ACCEPTED',
        account.personId,
        account.personId,
      );
      return { token, expiresAt };
    });
    if (!result) throw new IdentityError('unauthenticated');
    return result;
  }

  async session(token: string): Promise<SelfSession> {
    const tokenDigest = digest(token);
    return this.transaction(async (tx) => {
      const record = await this.requireSession(tx, tokenDigest, true);
      const grants = await this.store.grants(tx, this.installationId, record.accountId);
      return {
        accountId: record.accountId,
        personId: record.personId,
        username: record.username,
        expiresAt: record.expiresAt,
        passwordChangeRequired: record.passwordChangeRequired === true,
        grants,
      };
    });
  }

  async logout(token: string): Promise<void> {
    const tokenDigest = digest(token);
    await this.transaction(async (tx) => {
      const actor = await this.requireSession(tx, tokenDigest);
      await this.store.revokeSession(tx, this.installationId, tokenDigest);
      await this.store.audit(tx, this.installationId, 'LOGOUT', actor.personId, actor.personId);
    });
  }

  async createAccount(
    token: string,
    input: {
      username: string;
      personId?: string;
      password?: string;
      displayName?: string;
      forcePasswordChange?: boolean;
    },
  ): Promise<{ accountId: string }> {
    const personId = randomUUID();
    const username = normalizeUsername(input.username);
    const tokenDigest = digest(token);
    // Deny unauthenticated requests before expensive password work; recheck inside the write transaction.
    const actor = await this.requireSession(undefined, tokenDigest);
    const grants = await this.store.grants(undefined, this.installationId, actor.accountId);
    if (!grants.some((grant) => sameGrant(grant, 'ACT-SEC', this.authorityScopeId, '')))
      throw new IdentityError('forbidden');
    if (
      !username ||
      input.personId !== undefined ||
      typeof input.displayName !== 'string' ||
      !input.displayName.trim() ||
      input.displayName.length > 120 ||
      !validUnicode(input.displayName) ||
      /[\u0000-\u001f\u007f]/u.test(input.displayName) ||
      (input.forcePasswordChange !== undefined && typeof input.forcePasswordChange !== 'boolean')
    )
      throw new IdentityError('invalid');
    if (typeof input.password !== 'string') throw new IdentityError('invalid');
    const passwordHash = await hashPassword(input.password),
      accountId = randomUUID();
    await this.transaction(async (tx) => {
      const current = await this.requireAdmin(tx, tokenDigest);
      await this.store.insertAccount(tx, {
        id: accountId,
        installationId: this.installationId,
        personId,
        username,
        passwordHash,
        enabled: true,
        enrollmentPending: false,
        passwordChangeRequired: true,
      });
      if (input.displayName !== undefined) {
        if (!this.store.updateProfile) throw new IdentityError('busy');
        await this.store.updateProfile(
          tx,
          this.installationId,
          accountId,
          username,
          input.displayName,
        );
      }
      {
        if (!this.store.forcePassword) throw new IdentityError('busy');
        await this.store.forcePassword(tx, this.installationId, accountId);
      }
      await this.store.audit(
        tx,
        this.installationId,
        'ACCOUNT_CREATED',
        current.personId,
        personId,
      );
    });
    return { accountId };
  }

  /** Targeted administrator lookup reconciles a lost account-create response. */
  async lookupAccount(
    token: string,
    username: string,
  ): Promise<
    | {
        accountId: string;
        personId: string;
        username: string;
        enabled: boolean;
        displayName: string;
        locked: boolean;
        passwordChangeRequired: boolean;
        enrollmentPending: boolean;
        lastLoginAt: Date | null;
        effectivePermissions: {
          businessCommandsDenied: boolean;
          administrationEndpoints: readonly string[];
          supervisionModules: readonly string[];
        };
        grants: readonly Grant[];
        operatorStations: readonly string[];
      }
    | undefined
  > {
    const normalized = normalizeUsername(username);
    if (!normalized) throw new IdentityError('invalid');
    const tokenDigest = digest(token);
    return this.transaction(async (tx) => {
      await this.requireAdmin(tx, tokenDigest);
      const account = await this.store.findAccount(this.installationId, normalized, tx);
      const targetGrants = account
        ? (await this.store.grants(tx, this.installationId, account.id)).filter(
            (g) => g.authorityScopeId === this.authorityScopeId,
          )
        : [];
      const securityAdministrator = targetGrants.some((g) =>
        sameGrant(g, 'ACT-SEC', this.authorityScopeId, ''),
      );
      const canUse =
        account?.enabled &&
        !account.locked &&
        !account.passwordChangeRequired &&
        !account.enrollmentPending;
      return account === undefined
        ? undefined
        : {
            accountId: account.id,
            personId: account.personId,
            username: account.username,
            enabled: account.enabled,
            displayName: account.displayName ?? '',
            locked: account.locked === true,
            passwordChangeRequired: account.passwordChangeRequired === true,
            enrollmentPending: account.enrollmentPending === true,
            lastLoginAt: this.store.lastLogin
              ? await this.store.lastLogin(tx, this.installationId, account.personId)
              : null,
            effectivePermissions: {
              businessCommandsDenied:
                account.administratorRestricted === true || securityAdministrator,
              administrationEndpoints:
                canUse && securityAdministrator
                  ? [
                      'account-list',
                      'account-query',
                      'accounts',
                      'account-update',
                      'account-state',
                      'grants',
                      'operator-stations',
                      'disable',
                      'revoke',
                      'account-history',
                      'session-revoke',
                      'password-force',
                      'activation-request',
                      'password-recovery-request',
                      'portal-settings',
                    ]
                  : [],
              supervisionModules:
                canUse && securityAdministrator
                  ? [
                      'purchasing',
                      'purchase-evidence',
                      'proformas',
                      'customers',
                      'catalogues',
                      'inventory',
                      'sales',
                      'demand',
                      'production',
                      'stations',
                      'execution',
                      'residuals',
                      'weighing',
                      'shipping',
                      'packages',
                      'invoices',
                      'traceability',
                    ]
                  : [],
            },
            grants: targetGrants,
            operatorStations: this.store.operatorStations
              ? await this.store.operatorStations(
                  this.installationId,
                  this.authorityScopeId,
                  account.id,
                  tx,
                )
              : [],
          };
    });
  }
  async assignmentCatalog(token: string) {
    return this.transaction(async (tx) => {
      await this.requireAdmin(tx, digest(token));
      if (!this.stationCatalog) throw new IdentityError('busy');
      return {
        roles: humanRoles
          .filter((role) => role !== 'ACT-CUST')
          .map((role) => ({
            role,
            label: roleLabels[role],
            customerScope: 'optional',
            // Historical disposition flags no longer authorize factual output recording.
            productionDisposition: false,
          })),
        stations: (await this.stationCatalog.list(tx, this.installationId, this.authorityScopeId))
          .filter((station) => station.active)
          .map((station) => ({ station: station.stationId, label: station.displayName })),
      };
    });
  }
  async configuredStations(token: string) {
    return this.transaction(async (tx) => {
      const session = await this.requireSession(tx, digest(token));
      if (session.passwordChangeRequired) throw new IdentityError('forbidden');
      const grants = await this.store.grants(tx, this.installationId, session.accountId);
      if (
        !grants.some((g) =>
          ['ACT-SEC', 'ACT-PLAN', 'ACT-OP'].some((role) =>
            sameGrant(g, role as HumanRole, this.authorityScopeId, ''),
          ),
        )
      )
        throw new IdentityError('forbidden');
      if (!this.stationCatalog) throw new IdentityError('busy');
      return {
        stations: await this.stationCatalog.list(tx, this.installationId, this.authorityScopeId),
      };
    });
  }
  async traceCustomers(token: string, afterId?: string) {
    if (afterId !== undefined && !validUuid(afterId)) throw new IdentityError('invalid');
    return this.transaction(async (tx) => {
      const session = await this.requireSession(tx, digest(token));
      if (session.passwordChangeRequired) throw new IdentityError('forbidden');
      const grants = await this.store.grants(tx, this.installationId, session.accountId);
      if (
        !grants.some(
          (g) =>
            g.authorityScopeId === this.authorityScopeId &&
            g.customerScope === '' &&
            ['ACT-WH', 'ACT-SALES', 'ACT-SEC'].includes(g.actorRole),
        )
      )
        throw new IdentityError('forbidden');
      if (!this.store.staffCustomers) throw new IdentityError('busy');
      const rows = await this.store.staffCustomers(
        this.installationId,
        this.authorityScopeId,
        51,
        tx,
        afterId,
      );
      return {
        customers: rows.slice(0, 50),
        nextAfterId: rows.length > 50 ? rows[49]!.customerId : null,
      };
    });
  }
  async setGrant(
    token: string,
    input: {
      accountId: string;
      actorRole: HumanRole;
      customerScope?: string;
      enabled: boolean;
      productionDisposition?: boolean;
      replaceRole?: boolean;
      expectedRole?: HumanRole;
    },
  ): Promise<void> {
    const { accountId, actorRole, customerScope, enabled, productionDisposition } = input;
    const tokenDigest = digest(token),
      customer = customerScope ?? '';
    if (
      !humanRoles.includes(actorRole) ||
      typeof enabled !== 'boolean' ||
      (customerScope !== undefined && customerScope !== '') ||
      (actorRole === 'ACT-CUST' && enabled) ||
      (productionDisposition !== undefined &&
        (typeof productionDisposition !== 'boolean' || actorRole !== 'ACT-PLAN')) ||
      (input.replaceRole !== undefined && typeof input.replaceRole !== 'boolean') ||
      (input.expectedRole !== undefined && !humanRoles.includes(input.expectedRole)) ||
      (input.replaceRole === true && (!enabled || input.expectedRole === undefined))
    )
      throw new IdentityError('invalid');
    await this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, tokenDigest);
      const target = await this.requireAccount(tx, accountId);
      const targetGrants = await this.store.grants(tx, this.installationId, target.id);
      const currentRoles = [...new Set(targetGrants.map((grant) => grant.actorRole))];
      if (currentRoles.length > 1) throw new IdentityError('conflict');
      const currentRole = currentRoles[0];
      if (input.replaceRole && (currentRole !== input.expectedRole || currentRole === actorRole))
        throw new IdentityError('conflict');
      if (enabled && currentRole && currentRole !== actorRole && !input.replaceRole)
        throw new IdentityError('conflict');
      if (
        enabled &&
        (target.id === actor.accountId ||
          (actorRole !== 'ACT-SEC' &&
            (target.administratorRestricted ||
              targetGrants.some((g) => g.actorRole === 'ACT-SEC'))) ||
          (actorRole === 'ACT-SEC' && targetGrants.some((g) => g.actorRole !== 'ACT-SEC')))
      )
        throw new IdentityError('forbidden');
      if (!target.enabled && enabled) throw new IdentityError('conflict');
      if (input.replaceRole) {
        await this.store.clearOtherRoles(tx, this.installationId, target.id, actorRole);
        if (currentRole === 'ACT-OP')
          await this.store.clearOperatorStations(tx, this.installationId, target.id);
      }
      if (
        actorRole === 'ACT-SEC' &&
        customer === '' &&
        (enabled ||
          targetGrants.some((grant) => sameGrant(grant, 'ACT-SEC', this.authorityScopeId, '')))
      ) {
        if (!this.store.restrictAdministrator) throw new IdentityError('busy');
        await this.store.restrictAdministrator(tx, this.installationId, target.id);
      }
      await this.store.setGrant(
        tx,
        this.installationId,
        target.id,
        {
          actorRole,
          authorityScopeId: this.authorityScopeId,
          customerScope: customer,
          ...(productionDisposition === undefined ? {} : { productionDisposition }),
        },
        enabled,
      );
      if (
        !enabled &&
        actorRole === 'ACT-OP' &&
        !(await this.store.grants(tx, this.installationId, target.id)).some(
          (g) => g.actorRole === 'ACT-OP' && g.customerScope === '',
        )
      )
        await this.store.clearOperatorStations(tx, this.installationId, target.id);
      await this.store.revokeAccountSessions(tx, this.installationId, target.id);
      await this.preserveAdmin(tx);
      await this.store.audit(
        tx,
        this.installationId,
        'GRANT_CHANGED',
        actor.personId,
        target.personId,
        {
          actorRole,
          authorityScopeId: this.authorityScopeId,
          customerScope: customer,
          enabled,
          ...(input.replaceRole ? { previousRole: currentRole, replaced: true } : {}),
          ...(productionDisposition === undefined ? {} : { productionDisposition }),
        },
      );
    });
  }

  async setOperatorStation(
    token: string,
    input: { accountId: string; station: string; enabled: boolean },
  ): Promise<void> {
    if (
      typeof input.station !== 'string' ||
      input.station.length < 1 ||
      input.station.length > 64 ||
      typeof input.enabled !== 'boolean' ||
      !this.store.setOperatorStation
    )
      throw new IdentityError('invalid');
    const tokenDigest = digest(token);
    await this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, tokenDigest),
        target = await this.requireAccount(tx, input.accountId);
      if (input.enabled) {
        if (!this.stationCatalog) throw new IdentityError('busy');
        if (
          !(await this.stationCatalog.requireActive(
            tx,
            this.installationId,
            this.authorityScopeId,
            input.station,
          ))
        )
          throw new IdentityError('invalid');
      }
      if (
        input.enabled &&
        (!target.enabled ||
          !(await this.store.grants(tx, this.installationId, target.id)).some(
            (g) =>
              g.actorRole === 'ACT-OP' &&
              g.authorityScopeId === this.authorityScopeId &&
              g.customerScope === '',
          ))
      )
        throw new IdentityError('conflict');
      await this.store.setOperatorStation!(
        tx,
        this.installationId,
        this.authorityScopeId,
        target.id,
        input.station,
        input.enabled,
      );
      await this.store.audit(
        tx,
        this.installationId,
        'GRANT_CHANGED',
        actor.personId,
        target.personId,
        {
          actorRole: 'ACT-OP',
          authorityScopeId: this.authorityScopeId,
          station: input.station,
          enabled: input.enabled,
        },
      );
    });
  }
  async disableAccount(token: string, accountId: string): Promise<void> {
    const tokenDigest = digest(token);
    await this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, tokenDigest);
      const target = await this.requireAccount(tx, accountId);
      await this.store.disableAccount(tx, this.installationId, target.id);
      await this.store.revokeAccountSessions(tx, this.installationId, target.id);
      await this.preserveAdmin(tx);
      await this.store.audit(
        tx,
        this.installationId,
        'ACCOUNT_DISABLED',
        actor.personId,
        target.personId,
      );
    });
  }

  async revokeSessions(token: string, accountId: string): Promise<void> {
    const tokenDigest = digest(token);
    await this.transaction(async (tx) => {
      const actor = await this.requireAdmin(tx, tokenDigest);
      const target = await this.requireAccount(tx, accountId);
      await this.store.revokeAccountSessions(tx, this.installationId, target.id);
      await this.store.audit(
        tx,
        this.installationId,
        'SESSION_REVOKED',
        actor.personId,
        target.personId,
      );
    });
  }

  async changePassword(
    token: string,
    input: { currentPassword: string; newPassword: string },
  ): Promise<void> {
    const { currentPassword, newPassword } = input;
    const tokenDigest = digest(token);
    const actor = await this.requireSession(undefined, tokenDigest);
    const old = await this.store.findAccount(this.installationId, actor.username);
    if (!old || !(await verifyPassword(currentPassword, old.passwordHash)))
      throw new IdentityError('unauthenticated');
    if (actor.passwordChangeRequired && currentPassword === newPassword)
      throw new IdentityError('invalid');
    const passwordHash = await hashPassword(newPassword);
    await this.transaction(async (tx) => {
      const current = await this.requireSession(tx, tokenDigest);
      const locked = await this.requireAccount(tx, current.accountId);
      if (!locked.enabled || locked.locked || locked.passwordHash !== old.passwordHash)
        throw new IdentityError('unauthenticated');
      await this.store.updatePassword(tx, this.installationId, current.accountId, passwordHash);
      await this.store.revokeAccountSessions(tx, this.installationId, current.accountId);
      await this.store.audit(
        tx,
        this.installationId,
        'PASSWORD_CHANGED',
        current.personId,
        current.personId,
      );
    });
  }

  async context(
    token: string,
    actorRole: HumanRole,
    customerScope?: string,
  ): Promise<ExecutionContext> {
    return (await this.contextAndSession(token, actorRole, customerScope)).actor;
  }

  async browserSelf(token: string): Promise<SelfSession> {
    const tokenDigest = digest(token);
    if (!this.store.browserGrants) throw new IdentityError('busy');
    // Preserve existing session idle refresh and account-before-session locking.
    return this.transaction(async (tx) => {
      const session = await this.requireSession(tx, tokenDigest, true);
      const projection = await this.store.browserGrants!(
        this.installationId,
        this.authorityScopeId,
        session.accountId,
        tx,
      );
      const traceGrants = (
        await this.store.grants(tx, this.installationId, session.accountId)
      ).filter(
        (g) =>
          g.authorityScopeId === this.authorityScopeId &&
          g.customerScope === '' &&
          ['ACT-WH', 'ACT-SALES', 'ACT-SEC'].includes(g.actorRole),
      );
      const traceCustomers =
        traceGrants.length && this.store.staffCustomers
          ? await this.store.staffCustomers(this.installationId, this.authorityScopeId, 257, tx)
          : [];
      const traceScopes = traceGrants.flatMap((g) =>
        traceCustomers.slice(0, 256).map((c) => ({
          actorRole: g.actorRole as 'ACT-WH' | 'ACT-SALES' | 'ACT-SEC',
          customerId: c.customerId,
        })),
      );
      if (traceScopes.length > 256) throw new IdentityError('busy');
      return {
        accountId: session.accountId,
        personId: session.personId,
        username: session.username,
        expiresAt: session.expiresAt,
        passwordChangeRequired: session.passwordChangeRequired === true,
        grants: projection.grants,
        traceScopes,
        traceScopesHasMore: traceCustomers.length > 256,
        hasCustomerSales: projection.hasCustomerSales,
        hasCustomerShipping: projection.hasCustomerShipping === true,
        hasCustomerPlanning: projection.hasCustomerPlanning === true,
        hasCustomerExecution: projection.hasCustomerExecution === true,
        executionStations:
          projection.hasCustomerExecution && this.store.operatorStations
            ? await this.store.operatorStations(
                this.installationId,
                this.authorityScopeId,
                session.accountId,
                tx,
              )
            : [],
        installationId: this.installationId,
        authorityScopeId: this.authorityScopeId,
      };
    });
  }

  async salesReader(token: string, signal?: AbortSignal): Promise<SalesBrowserPrincipal> {
    const sessionDigest = digest(token);
    if (!this.store.readSession) throw new IdentityError('busy');
    // Renew accepted idle lifetime before the read-only data snapshot. Browser
    // activity bounds use request-start time; a read must renew the server too.
    const session = await this.transaction((tx) => this.requireSession(tx, sessionDigest, true), {
      signal,
    });
    if (session.passwordChangeRequired) throw new IdentityError('forbidden');
    const principal = Object.freeze({
      installationId: this.installationId,
      authorityScopeId: this.authorityScopeId,
      accountId: session.accountId,
      personId: session.personId,
      sessionDigest,
    });
    this.salesReaders.add(principal);
    return principal;
  }

  async authorizeSalesReader(
    principal: SalesBrowserPrincipal,
    customers: readonly string[] = [],
    tx?: TransactionContext,
    signal?: AbortSignal,
  ): Promise<void> {
    if (tx === undefined && this.salesQueryTransactions)
      return this.transaction(
        (inner) => this.authorizeSalesReader(principal, customers, inner, signal),
        { readOnly: true, signal },
      );
    if (
      !this.salesReaders.has(principal) ||
      !this.store.salesAccess ||
      customers.length > 51 ||
      customers.some((id) => !validUuid(id))
    )
      throw new IdentityError('forbidden');
    if (!this.store.readSession) throw new IdentityError('busy');
    const session = await this.store.readSession(this.installationId, principal.sessionDigest, tx);
    if (
      !session ||
      session.passwordChangeRequired ||
      session.accountId !== principal.accountId ||
      session.personId !== principal.personId
    )
      throw new IdentityError('unauthenticated');
    if (
      !(await this.store.salesAccess(
        this.installationId,
        this.authorityScopeId,
        principal.sessionDigest,
        principal.accountId,
        principal.personId,
        customers,
        tx,
      ))
    )
      throw new IdentityError('forbidden');
  }

  async salesContext(
    principal: SalesBrowserPrincipal,
    customerId: string,
    signal?: AbortSignal,
  ): Promise<ExecutionContext> {
    await this.authorizeSalesReader(principal, [customerId], undefined, signal);
    const context: ExecutionContext = Object.freeze({
      installationId: this.installationId,
      authorityScopeId: this.authorityScopeId,
      principal: Object.freeze({
        issuer: `local:${this.installationId}`,
        subject: principal.personId,
      }),
      actorRole: 'ACT-SALES',
      requestId: randomUUID(),
      customerScope: customerId,
    });
    this.issued.set(context, { digest: principal.sessionDigest, accountId: principal.accountId });
    authenticatedContexts.add(context);
    return context;
  }

  async shippingReader(token: string, signal?: AbortSignal): Promise<ShippingBrowserPrincipal> {
    const sessionDigest = digest(token);
    if (!this.store.readSession) throw new IdentityError('busy');
    // Renew accepted idle lifetime before the read-only data snapshot. Browser
    // activity bounds use request-start time; a read must renew the server too.
    const session = await this.transaction((tx) => this.requireSession(tx, sessionDigest, true), {
      signal,
    });
    if (session.passwordChangeRequired) throw new IdentityError('forbidden');
    const principal = Object.freeze({
      installationId: this.installationId,
      authorityScopeId: this.authorityScopeId,
      accountId: session.accountId,
      personId: session.personId,
      sessionDigest,
    });
    this.shippingReaders.add(principal);
    return principal;
  }

  async authorizeShippingReader(
    principal: ShippingBrowserPrincipal,
    customers: readonly string[] = [],
    tx?: TransactionContext,
    signal?: AbortSignal,
  ): Promise<void> {
    if (tx === undefined && this.salesQueryTransactions)
      return this.transaction(
        (inner) => this.authorizeShippingReader(principal, customers, inner, signal),
        { readOnly: true, signal },
      );
    if (
      !this.shippingReaders.has(principal) ||
      !this.store.shippingAccess ||
      customers.length > 51 ||
      customers.some((id) => !validUuid(id))
    )
      throw new IdentityError('forbidden');
    if (!this.store.readSession) throw new IdentityError('busy');
    const session = await this.store.readSession(this.installationId, principal.sessionDigest, tx);
    if (
      !session ||
      session.passwordChangeRequired ||
      session.accountId !== principal.accountId ||
      session.personId !== principal.personId
    )
      throw new IdentityError('unauthenticated');
    if (
      !(await this.store.shippingAccess(
        this.installationId,
        this.authorityScopeId,
        principal.sessionDigest,
        principal.accountId,
        principal.personId,
        customers,
        tx,
      ))
    )
      throw new IdentityError('forbidden');
  }

  async shippingContext(
    principal: ShippingBrowserPrincipal,
    customerId: string,
    signal?: AbortSignal,
    tx?: TransactionContext,
  ): Promise<ExecutionContext> {
    await this.authorizeShippingReader(principal, [customerId], tx, signal);
    const context: ExecutionContext = Object.freeze({
      installationId: this.installationId,
      authorityScopeId: this.authorityScopeId,
      principal: Object.freeze({
        issuer: `local:${this.installationId}`,
        subject: principal.personId,
      }),
      actorRole: 'ACT-SHIP',
      requestId: randomUUID(),
      customerScope: customerId,
    });
    this.issued.set(context, { digest: principal.sessionDigest, accountId: principal.accountId });
    authenticatedContexts.add(context);
    return context;
  }

  async shippingCustomers(
    principal: ShippingBrowserPrincipal,
    afterId: string | undefined,
    take: number,
    customerId: string | undefined,
    tx: TransactionContext,
  ): Promise<readonly { customerId: string }[]> {
    await this.authorizeShippingReader(principal, [], tx);
    if (
      !this.store.shippingCustomers ||
      ![11, 26, 51].includes(take) ||
      (afterId !== undefined && !validUuid(afterId)) ||
      (customerId !== undefined && !validUuid(customerId))
    )
      throw new IdentityError('invalid');
    const rows = await this.store.shippingCustomers(
      this.installationId,
      this.authorityScopeId,
      principal.sessionDigest,
      principal.accountId,
      principal.personId,
      afterId,
      take,
      customerId,
      tx,
    );
    if (
      rows.length > take ||
      rows.some((r) => !validUuid(r.customerId)) ||
      new Set(rows.map((r) => r.customerId)).size !== rows.length
    )
      throw new IdentityError('busy');
    return rows;
  }

  async planningReader(token: string, signal?: AbortSignal): Promise<PlanningBrowserPrincipal> {
    const sessionDigest = digest(token);
    if (!this.store.readSession) throw new IdentityError('busy');
    const session = await this.transaction((tx) => this.requireSession(tx, sessionDigest, true), {
      signal,
    });
    if (session.passwordChangeRequired) throw new IdentityError('forbidden');
    const principal = Object.freeze({
      installationId: this.installationId,
      authorityScopeId: this.authorityScopeId,
      accountId: session.accountId,
      personId: session.personId,
      sessionDigest,
    });
    this.planningReaders.add(principal);
    return principal;
  }

  async authorizePlanningReader(
    principal: PlanningBrowserPrincipal,
    customers: readonly string[] = [],
    tx?: TransactionContext,
    signal?: AbortSignal,
  ): Promise<void> {
    if (tx === undefined && this.salesQueryTransactions)
      return this.transaction(
        (inner) => this.authorizePlanningReader(principal, customers, inner, signal),
        { readOnly: true, signal },
      );
    if (
      !this.planningReaders.has(principal) ||
      !this.store.planningAccess ||
      customers.length > 51 ||
      customers.some((id) => !validUuid(id))
    )
      throw new IdentityError('forbidden');
    if (!this.store.readSession) throw new IdentityError('busy');
    const session = await this.store.readSession(this.installationId, principal.sessionDigest, tx);
    if (
      !session ||
      session.passwordChangeRequired ||
      session.accountId !== principal.accountId ||
      session.personId !== principal.personId
    )
      throw new IdentityError('unauthenticated');
    if (
      !(await this.store.planningAccess(
        this.installationId,
        this.authorityScopeId,
        principal.sessionDigest,
        principal.accountId,
        principal.personId,
        customers,
        tx,
      ))
    )
      throw new IdentityError('forbidden');
  }

  async planningContext(
    principal: PlanningBrowserPrincipal,
    customerId: string,
    signal?: AbortSignal,
    tx?: TransactionContext,
  ): Promise<ExecutionContext> {
    await this.authorizePlanningReader(principal, [customerId], tx, signal);
    const context: ExecutionContext = Object.freeze({
      installationId: this.installationId,
      authorityScopeId: this.authorityScopeId,
      principal: Object.freeze({
        issuer: `local:${this.installationId}`,
        subject: principal.personId,
      }),
      actorRole: 'ACT-PLAN',
      requestId: randomUUID(),
      customerScope: customerId,
    });
    this.issued.set(context, { digest: principal.sessionDigest, accountId: principal.accountId });
    authenticatedContexts.add(context);
    return context;
  }

  async planningCustomers(
    principal: PlanningBrowserPrincipal,
    afterId: string | undefined,
    take: number,
    customerId: string | undefined,
    tx: TransactionContext,
  ): Promise<readonly { customerId: string }[]> {
    await this.authorizePlanningReader(principal, [], tx);
    if (
      !this.store.planningCustomers ||
      ![11, 26, 51].includes(take) ||
      (afterId !== undefined && !validUuid(afterId)) ||
      (customerId !== undefined && !validUuid(customerId))
    )
      throw new IdentityError('invalid');
    const rows = await this.store.planningCustomers(
      this.installationId,
      this.authorityScopeId,
      principal.sessionDigest,
      principal.accountId,
      principal.personId,
      afterId,
      take,
      customerId,
      tx,
    );
    if (
      rows.length > take ||
      rows.some((r) => !validUuid(r.customerId)) ||
      new Set(rows.map((r) => r.customerId)).size !== rows.length
    )
      throw new IdentityError('busy');
    return rows;
  }

  async executionReader(
    token: string,
    role: 'ACT-OP' | 'ACT-PLAN',
    signal?: AbortSignal,
  ): Promise<ExecutionBrowserPrincipal> {
    if (!['ACT-OP', 'ACT-PLAN'].includes(role)) throw new IdentityError('forbidden');
    const sessionDigest = digest(token);
    if (!this.store.readSession) throw new IdentityError('busy');
    const session = await this.transaction((tx) => this.requireSession(tx, sessionDigest, true), {
      signal,
    });
    if (session.passwordChangeRequired) throw new IdentityError('forbidden');
    const principal = Object.freeze({
      installationId: this.installationId,
      authorityScopeId: this.authorityScopeId,
      accountId: session.accountId,
      personId: session.personId,
      sessionDigest,
      actorRole: role,
    });
    this.executionReaders.add(principal);
    return principal;
  }

  async authorizeExecutionReader(
    principal: ExecutionBrowserPrincipal,
    customers: readonly string[] = [],
    tx?: TransactionContext,
    signal?: AbortSignal,
  ): Promise<void> {
    if (tx === undefined && this.salesQueryTransactions)
      return this.transaction(
        (inner) => this.authorizeExecutionReader(principal, customers, inner, signal),
        { readOnly: true, signal },
      );
    if (
      !this.executionReaders.has(principal) ||
      !this.store.executionAccess ||
      customers.length > 51 ||
      customers.some((id) => !validUuid(id))
    )
      throw new IdentityError('forbidden');
    if (!this.store.readSession) throw new IdentityError('busy');
    const session = await this.store.readSession(this.installationId, principal.sessionDigest, tx);
    if (
      !session ||
      session.passwordChangeRequired ||
      session.accountId !== principal.accountId ||
      session.personId !== principal.personId
    )
      throw new IdentityError('unauthenticated');
    if (
      !(await this.store.executionAccess(
        this.installationId,
        this.authorityScopeId,
        principal.sessionDigest,
        principal.accountId,
        principal.personId,
        principal.actorRole,
        customers,
        tx,
      ))
    )
      throw new IdentityError('forbidden');
  }

  async executionContext(
    principal: ExecutionBrowserPrincipal,
    customerId: string,
    signal?: AbortSignal,
    tx?: TransactionContext,
  ): Promise<ExecutionContext> {
    await this.authorizeExecutionReader(principal, [customerId], tx, signal);
    const context: ExecutionContext = Object.freeze({
      installationId: this.installationId,
      authorityScopeId: this.authorityScopeId,
      principal: Object.freeze({
        issuer: `local:${this.installationId}`,
        subject: principal.personId,
      }),
      actorRole: principal.actorRole,
      requestId: randomUUID(),
      customerScope: customerId,
    });
    this.issued.set(context, { digest: principal.sessionDigest, accountId: principal.accountId });
    authenticatedContexts.add(context);
    return context;
  }
  async operatorStations(
    actor: ExecutionContext,
    tx?: TransactionContext,
  ): Promise<readonly string[]> {
    const binding = this.issued.get(actor);
    if (
      !binding ||
      actor.actorRole !== 'ACT-OP' ||
      actor.temporary === true ||
      !validUuid(actor.customerScope) ||
      !this.store.executionAccess ||
      !this.store.operatorStations ||
      !(await this.store.executionAccess(
        this.installationId,
        this.authorityScopeId,
        binding.digest,
        binding.accountId,
        actor.principal.subject,
        'ACT-OP',
        [actor.customerScope],
        tx,
      ))
    )
      return [];
    return this.store.operatorStations(
      this.installationId,
      this.authorityScopeId,
      binding.accountId,
      tx,
    );
  }
  async operatorStationAllowed(
    actor: ExecutionContext,
    station: string,
    tx?: TransactionContext,
  ): Promise<boolean> {
    return (await this.operatorStations(actor, tx)).includes(station);
  }
  async authorizeExecutionStations(
    principal: ExecutionBrowserPrincipal,
    stations: readonly string[],
    signal?: AbortSignal,
  ) {
    if (principal.actorRole !== 'ACT-OP' || stations.length === 0) return;
    await this.authorizeExecutionReader(principal, [], undefined, signal);
    const granted = await this.store.operatorStations?.(
      this.installationId,
      this.authorityScopeId,
      principal.accountId,
    );
    if (!granted || stations.some((station) => !granted.includes(station)))
      throw new IdentityError('forbidden');
  }

  async executionCustomers(
    principal: ExecutionBrowserPrincipal,
    afterId: string | undefined,
    take: number,
    customerId: string | undefined,
    tx: TransactionContext,
  ): Promise<readonly { customerId: string }[]> {
    await this.authorizeExecutionReader(principal, [], tx);
    if (
      !this.store.executionCustomers ||
      ![11, 26, 51].includes(take) ||
      (afterId !== undefined && !validUuid(afterId)) ||
      (customerId !== undefined && !validUuid(customerId))
    )
      throw new IdentityError('invalid');
    const rows = await this.store.executionCustomers(
      this.installationId,
      this.authorityScopeId,
      principal.sessionDigest,
      principal.accountId,
      principal.personId,
      principal.actorRole,
      afterId,
      take,
      customerId,
      tx,
    );
    if (
      rows.length > take ||
      rows.some((r) => !validUuid(r.customerId)) ||
      new Set(rows.map((r) => r.customerId)).size !== rows.length
    )
      throw new IdentityError('busy');
    return rows;
  }

  async contextAndSession(
    token: string,
    actorRole: HumanRole,
    customerScope?: string,
  ): Promise<{ actor: ExecutionContext; self: SelfSession }> {
    if (
      !humanRoles.includes(actorRole) ||
      (customerScope !== undefined && !validCustomer(customerScope))
    )
      throw new IdentityError('invalid');
    const tokenDigest = digest(token);
    const self = await this.session(token);
    if (self.passwordChangeRequired) throw new IdentityError('forbidden');
    if (
      !self.grants.some((grant) =>
        sameGrant(grant, actorRole, this.authorityScopeId, customerScope ?? ''),
      )
    )
      throw new IdentityError('forbidden');
    const context: ExecutionContext = Object.freeze({
      installationId: this.installationId,
      authorityScopeId: this.authorityScopeId,
      principal: Object.freeze({ issuer: `local:${this.installationId}`, subject: self.personId }),
      actorRole,
      requestId: randomUUID(),
      ...(customerScope === undefined ? {} : { customerScope }),
    });
    this.issued.set(context, { digest: tokenDigest, accountId: self.accountId });
    authenticatedContexts.add(context);
    return { actor: context, self };
  }

  async isCurrent(context: ExecutionContext, tx?: TransactionContext): Promise<boolean> {
    const issued = this.issued.get(context);
    if (!issued || context.temporary === true) return false;
    const currentSession = await this.store.session(tx, this.installationId, issued.digest);
    if (!currentSession || currentSession.passwordChangeRequired) return false;
    return this.store.currentGrant(
      this.installationId,
      issued.digest,
      issued.accountId,
      context.principal.subject,
      {
        actorRole: context.actorRole as HumanRole,
        authorityScopeId: this.authorityScopeId,
        customerScope: context.customerScope ?? '',
      },
      tx,
    );
  }

  /** Owner port for an atomic Sales creation; account and authority come from the live session. */
  async grantCreatedSalesCustomer(
    context: ExecutionContext,
    customerId: string,
    tx: TransactionContext,
  ): Promise<boolean> {
    const issued = this.issued.get(context);
    if (
      !issued ||
      context.actorRole !== 'ACT-SALES' ||
      context.temporary === true ||
      !validUuid(context.customerScope) ||
      !validUuid(customerId) ||
      context.customerScope === customerId ||
      !(await this.isCurrent(context, tx))
    )
      return false;

    return true;
  }

  async canSeeCreatedSalesCustomer(
    context: ExecutionContext,
    customerId: string,
    tx?: TransactionContext,
  ): Promise<boolean> {
    const issued = this.issued.get(context);
    return (
      !!issued &&
      context.actorRole === 'ACT-SALES' &&
      context.temporary !== true &&
      validUuid(customerId) &&
      (await this.store.currentGrant(
        this.installationId,
        issued.digest,
        issued.accountId,
        context.principal.subject,
        {
          actorRole: 'ACT-SALES',
          authorityScopeId: this.authorityScopeId,
          customerScope: customerId,
        },
        tx,
      ))
    );
  }

  /** Current explicit authority on the SAME individually authenticated account; no manager claim. */
  async canDispose(context: ExecutionContext, tx?: TransactionContext): Promise<boolean> {
    if (!['ACT-OP', 'ACT-PLAN'].includes(context.actorRole) || !(await this.isCurrent(context, tx)))
      return false;
    const issued = this.issued.get(context)!;
    return this.store.currentGrant(
      this.installationId,
      issued.digest,
      issued.accountId,
      context.principal.subject,
      {
        actorRole: 'ACT-PLAN',
        authorityScopeId: this.authorityScopeId,
        customerScope: context.customerScope ?? '',
        productionDisposition: true,
      },
      tx,
    );
  }

  async distinctPersons(first: ExecutionContext, second: ExecutionContext): Promise<boolean> {
    return (
      distinctAuthenticatedPersons(first, second) &&
      (await this.isCurrent(first)) &&
      (await this.isCurrent(second))
    );
  }
}
