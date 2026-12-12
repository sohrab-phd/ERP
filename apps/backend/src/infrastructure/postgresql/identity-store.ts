import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { TransactionContext } from '@navard/shared-kernel';
import type {
  Account,
  Grant,
  IdentityStore,
  SecurityEvent,
  SessionRecord,
} from '../../modules/identity/index.js';
import type { AdminAccountSummary, AdminHistory } from '../../modules/identity/index.js';
import { transactionClient } from './transaction.js';

const accountColumns =
  'account_id AS id,installation_id AS "installationId",person_id AS "personId",username,password_hash AS "passwordHash",enabled,display_name AS "displayName",locked,password_change_required AS "passwordChangeRequired",enrollment_pending AS "enrollmentPending",administrator_restricted AS "administratorRestricted"';
const sessionColumns =
  's.token_digest AS digest,s.account_id AS "accountId",a.person_id AS "personId",a.username,s.installation_id AS "installationId",s.expires_at AS "expiresAt",a.password_change_required AS "passwordChangeRequired",a.administrator_restricted AS "administratorRestricted"';
const activeSession =
  "s.revoked_at IS NULL AND a.enabled AND NOT a.locked AND s.expires_at>clock_timestamp() AND s.last_seen_at>clock_timestamp()-interval '30 minutes'";
export class PostgresIdentityStore implements IdentityStore {
  async portalSettings(tx: TransactionContext, installation: string) {
    const result = await transactionClient(tx).query<{ supervisionPageSize: number }>(
      'SELECT supervision_page_size AS "supervisionPageSize" FROM identity.portal_setting WHERE installation_id=$1',
      [installation],
    );
    return result.rows[0] ?? { supervisionPageSize: 30 };
  }
  async savePortalSettings(
    tx: TransactionContext,
    installation: string,
    person: string,
    pageSize: number,
  ) {
    await transactionClient(tx).query(
      'INSERT INTO identity.portal_setting(installation_id,supervision_page_size,updated_by_person) VALUES($1,$2,$3) ON CONFLICT(installation_id) DO UPDATE SET supervision_page_size=EXCLUDED.supervision_page_size,updated_by_person=EXCLUDED.updated_by_person,updated_at=clock_timestamp()',
      [installation, pageSize, person],
    );
  }
  async restrictAdministrator(tx: TransactionContext, installation: string, id: string) {
    await transactionClient(tx).query(
      'UPDATE identity.account SET administrator_restricted=true WHERE installation_id=$1 AND account_id=$2',
      [installation, id],
    );
  }
  async lastLogin(tx: TransactionContext, installation: string, person: string) {
    return (
      await transactionClient(tx).query<{ at: Date | null }>(
        "SELECT max(occurred_at) AS at FROM identity.security_event WHERE installation_id=$1 AND target_person_id=$2 AND kind='LOGIN_ACCEPTED'",
        [installation, person],
      )
    ).rows[0]!.at;
  }

  async listAccounts(
    tx: TransactionContext,
    installation: string,
    search: string,
    status: string,
    afterId?: string,
  ) {
    const client = transactionClient(tx);
    const accounts = (
      await client.query<AdminAccountSummary>(
        `
      SELECT a.account_id AS "accountId",a.person_id AS "personId",a.username,a.display_name AS "displayName",a.enabled,a.locked,a.password_change_required AS "passwordChangeRequired",a.enrollment_pending AS "enrollmentPending",
      (SELECT max(occurred_at) FROM identity.security_event e WHERE e.installation_id=a.installation_id AND e.target_person_id=a.person_id AND e.kind='LOGIN_ACCEPTED') AS "lastLoginAt",
      (SELECT count(*)::integer FROM identity.session s WHERE s.installation_id=a.installation_id AND s.account_id=a.account_id AND ${activeSession}) AS "activeSessions"
      FROM identity.account a WHERE a.installation_id=$1 AND ($2='' OR ($2 COLLATE "C" ~ '^[A-Za-z0-9._()*-]+$' AND strpos(translate(a.username,'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz'),translate($2,'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz'))>0) OR strpos(lower(a.display_name),lower($2))>0)
      AND ($3='all' OR ($3='active' AND a.enabled AND NOT a.locked) OR ($3='inactive' AND NOT a.enabled) OR ($3='locked' AND a.locked))
      AND ($4::uuid IS NULL OR a.account_id>$4) ORDER BY a.account_id LIMIT 51`,
        [installation, search, status, afterId ?? null],
      )
    ).rows;
    const counts = (
      await client.query<{
        total: number;
        active: number;
        inactive: number;
        locked: number;
        activeSessions: number;
      }>(
        `SELECT count(*)::integer AS total,count(*) FILTER(WHERE enabled AND NOT locked)::integer AS active,count(*) FILTER(WHERE NOT enabled)::integer AS inactive,count(*) FILTER(WHERE locked)::integer AS locked,(SELECT count(*)::integer FROM identity.session s JOIN identity.account a USING(installation_id,account_id) WHERE s.installation_id=$1 AND ${activeSession}) AS "activeSessions" FROM identity.account WHERE installation_id=$1`,
        [installation],
      )
    ).rows[0]!;
    return { accounts, counts };
  }
  async updateProfile(
    tx: TransactionContext,
    installation: string,
    id: string,
    username: string,
    displayName: string,
  ) {
    await transactionClient(tx).query(
      'UPDATE identity.account SET username=$3,display_name=$4 WHERE installation_id=$1 AND account_id=$2',
      [installation, id, username, displayName],
    );
  }
  async updateState(
    tx: TransactionContext,
    installation: string,
    id: string,
    enabled: boolean,
    locked: boolean,
  ) {
    await transactionClient(tx).query(
      'UPDATE identity.account SET enabled=$3,locked=$4 WHERE installation_id=$1 AND account_id=$2',
      [installation, id, enabled, locked],
    );
  }
  async forcePassword(tx: TransactionContext, installation: string, id: string) {
    await transactionClient(tx).query(
      'UPDATE identity.account SET password_change_required=true WHERE installation_id=$1 AND account_id=$2',
      [installation, id],
    );
  }
  async accountHistory(tx: TransactionContext, installation: string, id: string, person: string) {
    const client = transactionClient(tx);
    const sessions = (
      await client.query<AdminHistory['sessions'][number]>(
        `SELECT session_id AS "sessionId",s.created_at AS "createdAt",last_seen_at AS "lastSeenAt",expires_at AS "expiresAt" FROM identity.session s JOIN identity.account a USING(installation_id,account_id) WHERE s.installation_id=$1 AND s.account_id=$2 AND ${activeSession} ORDER BY s.created_at DESC LIMIT 50`,
        [installation, id],
      )
    ).rows;
    const events = (
      await client.query<AdminHistory['events'][number]>(
        'SELECT kind AS event,occurred_at AS "occurredAt",actor_person_id AS "actorPersonId",target_person_id AS "targetPersonId" FROM identity.security_event WHERE installation_id=$1 AND (actor_person_id=$2 OR target_person_id=$2) ORDER BY occurred_at DESC,event_id DESC LIMIT 50',
        [installation, person],
      )
    ).rows;
    const activity = (
      await client.query<AdminHistory['activity'][number]>(
        'SELECT event_kind AS event,command,occurred_at AS "occurredAt" FROM kernel.audit_event WHERE installation_id=$1 AND principal_subject=$2 ORDER BY occurred_at DESC,event_id DESC LIMIT 50',
        [installation, person],
      )
    ).rows;
    return { sessions, events, activity };
  }
  async revokeSessionId(
    tx: TransactionContext,
    installation: string,
    id: string,
    sessionId: string,
  ) {
    await transactionClient(tx).query(
      'UPDATE identity.session SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE installation_id=$1 AND account_id=$2 AND session_id=$3',
      [installation, id, sessionId],
    );
  }
  async operatorStations(
    installationId: string,
    authorityScopeId: string,
    accountId: string,
    tx?: TransactionContext,
  ) {
    return (
      await (tx ? transactionClient(tx) : this.pool).query<{ station: string }>(
        'SELECT station_key AS station FROM identity.operator_station_grant WHERE installation_id=$1 AND authority_scope_id=$2 AND account_id=$3 ORDER BY station_key',
        [installationId, authorityScopeId, accountId],
      )
    ).rows.map(({ station }) => station);
  }
  async setOperatorStation(
    tx: TransactionContext,
    installation: string,
    authority: string,
    accountId: string,
    station: string,
    enabled: boolean,
  ) {
    await transactionClient(tx).query(
      enabled
        ? 'INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING'
        : 'DELETE FROM identity.operator_station_grant WHERE installation_id=$1 AND authority_scope_id=$2 AND account_id=$3 AND station_key=$4',
      [installation, authority, accountId, station],
    );
  }
  async hasCustomerGrants(
    installation: string,
    authority: string,
    customerId: string,
    tx: TransactionContext,
  ): Promise<boolean> {
    const result = await transactionClient(tx).query(
      'SELECT 1 FROM identity.role_grant WHERE installation_id=$1 AND authority_scope_id=$2 AND customer_scope=$3 LIMIT 1',
      [installation, authority, customerId],
    );
    return result.rowCount === 1;
  }
  constructor(
    private readonly pool: Pool,
    private readonly customerReader?: (
      installation: string,
      authority: string,
      afterId: string | undefined,
      take: number,
      customerId: string | undefined,
      tx: TransactionContext,
    ) => Promise<{ customerId: string }[]>,
  ) {}
  private async staffAccess(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    role: string,
    tx?: TransactionContext,
  ) {
    const result = await (tx ? transactionClient(tx) : this.pool).query<{ allowed: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM identity.session s JOIN identity.account a USING(installation_id,account_id) JOIN identity.role_grant g USING(installation_id,account_id) WHERE s.installation_id=$1 AND g.authority_scope_id=$2 AND s.token_digest=$3 AND s.account_id=$4 AND a.person_id=$5 AND g.actor_role=$6 AND g.customer_scope='' AND ${activeSession}) allowed`,
      [installation, authority, digest, accountId, personId, role],
    );
    return result.rows[0]?.allowed === true;
  }
  async staffCustomers(
    installation: string,
    authority: string,
    take: number,
    tx: TransactionContext,
    afterId?: string,
  ) {
    if (!this.customerReader) throw new Error('Authoritative customer reader unavailable');
    return this.customerReader(installation, authority, afterId, take, undefined, tx);
  }
  async planningCustomers(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    afterId: string | undefined,
    take: number,
    customerId: string | undefined,
    tx: TransactionContext,
  ) {
    const allowed = await this.staffAccess(
      installation,
      authority,
      digest,
      accountId,
      personId,
      'ACT-PLAN',
      tx,
    );
    if (!allowed) return [];
    if (!this.customerReader) throw new Error('Authoritative customer reader unavailable');
    return this.customerReader(installation, authority, afterId, take, customerId, tx);
  }
  async planningAccess(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    customers: readonly string[],
    tx?: TransactionContext,
  ) {
    return this.staffAccess(installation, authority, digest, accountId, personId, 'ACT-PLAN', tx);
  }
  async executionCustomers(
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
  ) {
    const allowed = await this.staffAccess(
      installation,
      authority,
      digest,
      accountId,
      personId,
      role,
      tx,
    );
    if (!allowed) return [];
    if (!this.customerReader) throw new Error('Authoritative customer reader unavailable');
    return this.customerReader(installation, authority, afterId, take, customerId, tx);
  }
  async executionAccess(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    role: 'ACT-OP' | 'ACT-PLAN',
    customers: readonly string[],
    tx?: TransactionContext,
  ) {
    return this.staffAccess(installation, authority, digest, accountId, personId, role, tx);
  }
  async shippingCustomers(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    afterId: string | undefined,
    take: number,
    customerId: string | undefined,
    tx: TransactionContext,
  ) {
    const allowed = await this.staffAccess(
      installation,
      authority,
      digest,
      accountId,
      personId,
      'ACT-SHIP',
      tx,
    );
    if (!allowed) return [];
    if (!this.customerReader) throw new Error('Authoritative customer reader unavailable');
    return this.customerReader(installation, authority, afterId, take, customerId, tx);
  }
  async browserGrants(
    installation: string,
    authority: string,
    accountId: string,
    tx?: TransactionContext,
  ) {
    const client = tx ? transactionClient(tx) : this.pool;
    const grants = (
      await client.query<Grant>(
        "SELECT actor_role AS \"actorRole\",authority_scope_id AS \"authorityScopeId\",customer_scope AS \"customerScope\" FROM identity.role_grant WHERE installation_id=$1 AND authority_scope_id=$2 AND account_id=$3 AND customer_scope='' AND actor_role IN ('ACT-PROC','ACT-WH','ACT-SEC','ACT-SALES','ACT-FIN') ORDER BY actor_role LIMIT 5",
        [installation, authority, accountId],
      )
    ).rows;
    const marker = await client.query<{ allowed: boolean }>(
      "SELECT EXISTS(SELECT 1 FROM identity.role_grant WHERE installation_id=$1 AND authority_scope_id=$2 AND account_id=$3 AND actor_role='ACT-SALES' AND customer_scope='') AS allowed",
      [installation, authority, accountId],
    );
    const shipping = await client.query<{ allowed: boolean }>(
      "SELECT EXISTS(SELECT 1 FROM identity.role_grant WHERE installation_id=$1 AND authority_scope_id=$2 AND account_id=$3 AND actor_role='ACT-SHIP' AND customer_scope='') AS allowed",
      [installation, authority, accountId],
    );
    const planning = await client.query<{ allowed: boolean }>(
      "SELECT EXISTS(SELECT 1 FROM identity.role_grant WHERE installation_id=$1 AND authority_scope_id=$2 AND account_id=$3 AND actor_role='ACT-PLAN' AND customer_scope='') AS allowed",
      [installation, authority, accountId],
    );
    const execution = await client.query<{ allowed: boolean }>(
      "SELECT EXISTS(SELECT 1 FROM identity.role_grant WHERE installation_id=$1 AND authority_scope_id=$2 AND account_id=$3 AND actor_role='ACT-OP' AND customer_scope='') AS allowed",
      [installation, authority, accountId],
    );
    return {
      grants,
      hasCustomerSales: marker.rows[0]?.allowed === true,
      hasCustomerShipping: shipping.rows[0]?.allowed === true,
      hasCustomerPlanning: planning.rows[0]?.allowed === true,
      hasCustomerExecution: execution.rows[0]?.allowed === true,
    };
  }
  async readSession(installation: string, digest: string, tx?: TransactionContext) {
    return (
      await (tx ? transactionClient(tx) : this.pool).query<SessionRecord>(
        'SELECT ' +
          sessionColumns +
          ' FROM identity.session s JOIN identity.account a USING(installation_id,account_id) WHERE s.installation_id=$1 AND s.token_digest=$2 AND ' +
          activeSession,
        [installation, digest],
      )
    ).rows[0];
  }
  async salesAccess(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    customers: readonly string[],
    tx?: TransactionContext,
  ) {
    return this.staffAccess(installation, authority, digest, accountId, personId, 'ACT-SALES', tx);
  }
  async shippingAccess(
    installation: string,
    authority: string,
    digest: string,
    accountId: string,
    personId: string,
    customers: readonly string[],
    tx?: TransactionContext,
  ) {
    return this.staffAccess(installation, authority, digest, accountId, personId, 'ACT-SHIP', tx);
  }
  async currentGrant(
    installation: string,
    digest: string,
    accountId: string,
    personId: string,
    g: Grant,
    tx?: TransactionContext,
  ) {
    if (tx !== undefined && !(await this.session(tx, installation, digest))) return false;
    const client = tx === undefined ? this.pool : transactionClient(tx);
    const r = await client.query<{ allowed: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM identity.session s JOIN identity.account a USING(installation_id,account_id) JOIN identity.role_grant g USING(installation_id,account_id) WHERE s.installation_id=$1 AND s.token_digest=$2 AND s.account_id=$3 AND a.person_id=$4 AND g.authority_scope_id=$5 AND g.actor_role=$6 AND (g.customer_scope=$7 OR (g.actor_role<>'ACT-CUST' AND g.customer_scope='')) AND ` +
        activeSession +
        ' AND ($8::boolean=false OR g.production_disposition)) AS allowed',
      [
        installation,
        digest,
        accountId,
        personId,
        g.authorityScopeId,
        g.actorRole,
        g.customerScope,
        g.productionDisposition === true,
      ],
    );
    return r.rows[0]?.allowed === true;
  }
  async findAccount(installation: string, username: string, tx?: TransactionContext) {
    const client = tx === undefined ? this.pool : transactionClient(tx);
    return (
      await client.query<Account>(
        'SELECT ' +
          accountColumns +
          " FROM identity.account WHERE installation_id=$1 AND translate(normalize(btrim(username),NFKC),'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz') COLLATE \"C\" = translate(normalize(btrim($2),NFKC),'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz') COLLATE \"C\"",
        [installation, username],
      )
    ).rows[0];
  }
  async account(tx: TransactionContext, installation: string, id: string) {
    return (
      await transactionClient(tx).query<Account>(
        'SELECT ' +
          accountColumns +
          ' FROM identity.account WHERE installation_id=$1 AND account_id=$2 FOR UPDATE',
        [installation, id],
      )
    ).rows[0];
  }
  async insertAccount(tx: TransactionContext, a: Account) {
    await transactionClient(tx).query(
      'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash,enabled,enrollment_pending,password_change_required) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        a.installationId,
        a.id,
        a.personId,
        a.username,
        a.passwordHash,
        a.enabled,
        a.enrollmentPending === true,
        a.passwordChangeRequired === true,
      ],
    );
  }
  async updatePassword(tx: TransactionContext, installation: string, id: string, hash: string) {
    await transactionClient(tx).query(
      'UPDATE identity.account SET password_hash=$3,password_change_required=false WHERE installation_id=$1 AND account_id=$2',
      [installation, id, hash],
    );
  }
  async disableAccount(tx: TransactionContext, installation: string, id: string) {
    await transactionClient(tx).query(
      'UPDATE identity.account SET enabled=false WHERE installation_id=$1 AND account_id=$2',
      [installation, id],
    );
  }
  async adminLock(tx: TransactionContext, installation: string) {
    await transactionClient(tx).query(
      "SELECT pg_advisory_xact_lock(hashtextextended('identity-admin:'||$1,0))",
      [installation],
    );
  }
  async setGrant(
    tx: TransactionContext,
    installation: string,
    id: string,
    g: Grant,
    enabled: boolean,
  ) {
    const values = [installation, id, g.authorityScopeId, g.actorRole, g.customerScope];
    const client = transactionClient(tx);
    if (enabled) {
      // The existing account/admin locks serialize grant replacement and permission revocation.
      // No UPDATE privilege or separate permission subsystem is introduced.
      if (g.productionDisposition !== undefined)
        await client.query(
          'DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND authority_scope_id=$3 AND actor_role=$4 AND customer_scope=$5',
          values,
        );
      await client.query(
        'INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope,production_disposition) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
        [...values, g.productionDisposition === true],
      );
    } else
      await transactionClient(tx).query(
        'DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND authority_scope_id=$3 AND actor_role=$4 AND customer_scope=$5',
        values,
      );
  }
  async clearOtherRoles(tx: TransactionContext, installation: string, id: string, role: string) {
    await transactionClient(tx).query(
      'DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role<>$3',
      [installation, id, role],
    );
  }
  async clearOperatorStations(tx: TransactionContext, installation: string, id: string) {
    await transactionClient(tx).query(
      'DELETE FROM identity.operator_station_grant WHERE installation_id=$1 AND account_id=$2',
      [installation, id],
    );
  }
  async grants(tx: TransactionContext | undefined, installation: string, id: string) {
    const client = tx === undefined ? this.pool : transactionClient(tx);
    return (
      await client.query<Grant>(
        'SELECT actor_role AS "actorRole",authority_scope_id AS "authorityScopeId",customer_scope AS "customerScope", production_disposition AS "productionDisposition" FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 ORDER BY actor_role,customer_scope',
        [installation, id],
      )
    ).rows.map(({ productionDisposition, ...grant }) =>
      productionDisposition === true ? { ...grant, productionDisposition: true } : grant,
    );
  }
  async countAdmins(tx: TransactionContext, installation: string, scope: string) {
    const r = await transactionClient(tx).query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM identity.role_grant g JOIN identity.account a USING(installation_id,account_id) WHERE g.installation_id=$1 AND g.authority_scope_id=$2 AND g.actor_role='ACT-SEC' AND g.customer_scope='' AND a.enabled AND NOT a.locked AND NOT a.password_change_required",
      [installation, scope],
    );
    return r.rows[0]?.count ?? 0;
  }
  async createSession(
    tx: TransactionContext,
    installation: string,
    accountId: string,
    digest: string,
  ) {
    const r = await transactionClient(tx).query<{ expiresAt: Date }>(
      'INSERT INTO identity.session(installation_id,account_id,token_digest) VALUES($1,$2,$3) RETURNING expires_at AS "expiresAt"',
      [installation, accountId, digest],
    );
    return r.rows[0]!.expiresAt;
  }
  async session(
    tx: TransactionContext | undefined,
    installation: string,
    digest: string,
    touch = false,
  ) {
    const client = tx === undefined ? this.pool : transactionClient(tx);
    if (tx !== undefined) {
      // Account before session everywhere, including password change/revocation.
      await client.query(
        'SELECT a.account_id FROM identity.account a JOIN identity.session s USING(installation_id,account_id) WHERE s.installation_id=$1 AND s.token_digest=$2 FOR UPDATE OF a',
        [installation, digest],
      );
    }
    const r = await client.query<SessionRecord>(
      'SELECT ' +
        sessionColumns +
        ' FROM identity.session s JOIN identity.account a USING(installation_id,account_id) WHERE s.installation_id=$1 AND s.token_digest=$2 AND ' +
        activeSession +
        (tx === undefined ? '' : ' FOR UPDATE OF s'),
      [installation, digest],
    );
    const row = r.rows[0];
    if (row && touch) {
      if (tx === undefined) throw new Error('Session touch requires transaction');
      await client.query(
        'UPDATE identity.session SET last_seen_at=clock_timestamp() WHERE installation_id=$1 AND token_digest=$2',
        [installation, digest],
      );
    }
    return row;
  }
  async revokeSession(tx: TransactionContext, installation: string, digest: string) {
    await transactionClient(tx).query(
      'UPDATE identity.session SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE installation_id=$1 AND token_digest=$2',
      [installation, digest],
    );
  }
  async revokeAccountSessions(tx: TransactionContext, installation: string, accountId: string) {
    await transactionClient(tx).query(
      'UPDATE identity.session SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE installation_id=$1 AND account_id=$2',
      [installation, accountId],
    );
  }
  async audit(
    tx: TransactionContext,
    installation: string,
    event: SecurityEvent,
    actor?: string,
    target?: string,
    details: Partial<Grant> & {
      enabled?: boolean;
      locked?: boolean;
      station?: string;
      supervisionPageSize?: number;
    } = {},
  ) {
    await transactionClient(tx).query(
      'INSERT INTO identity.security_event(event_id,installation_id,kind,actor_person_id,target_person_id,safe_details) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
      [randomUUID(), installation, event, actor ?? null, target ?? null, JSON.stringify(details)],
    );
  }
}
