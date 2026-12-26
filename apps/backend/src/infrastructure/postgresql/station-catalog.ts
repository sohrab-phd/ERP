import {
  BusinessRejection,
  validUnicode,
  validUuid,
  type TransactionContext,
} from '@navard/shared-kernel';
import { transactionClient } from './transaction.js';

export interface PhysicalStation {
  stationId: string;
  displayName: string;
  description: string | null;
  active: boolean;
  revision: number;
}

/** Production-owned station catalog; callers authorize actions in the same transaction. */
export class PostgresStationCatalog {
  private async lock(tx: TransactionContext, installation: string, authority: string) {
    await transactionClient(tx).query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      JSON.stringify(['station-catalog', installation, authority]),
    ]);
  }

  async list(
    tx: TransactionContext,
    installation: string,
    authority: string,
  ): Promise<PhysicalStation[]> {
    const result = await transactionClient(tx).query<PhysicalStation>(
      `SELECT station_id AS "stationId",display_name AS "displayName",description,active,revision
       FROM production.station_catalog WHERE installation_id=$1 AND authority_scope=$2 ORDER BY display_name,station_id`,
      [installation, authority],
    );
    return result.rows;
  }

  async requireActive(
    tx: TransactionContext,
    installation: string,
    authority: string,
    stationId: string,
  ): Promise<boolean> {
    await this.lock(tx, installation, authority);
    const result = await transactionClient(tx).query(
      'SELECT 1 FROM production.station_catalog WHERE installation_id=$1 AND authority_scope=$2 AND station_id=$3 AND active',
      [installation, authority, stationId],
    );
    return result.rowCount === 1;
  }

  async save(
    tx: TransactionContext,
    installation: string,
    authority: string,
    input: Omit<PhysicalStation, 'revision'> & { expectedRevision: number | null },
  ): Promise<PhysicalStation> {
    const reject = (
      family: 'GUARD_INVARIANT' | 'GUARD_STATE' | 'GUARD_CONFLICT',
      message: string,
    ): never => {
      throw new BusinessRejection({ family, message });
    };
    if (
      !input ||
      typeof input.stationId !== 'string' ||
      input.stationId.length > 80 ||
      typeof input.displayName !== 'string' ||
      !validUnicode(input.displayName) ||
      input.displayName.trim() !== input.displayName ||
      input.displayName.length < 1 ||
      input.displayName.length > 120 ||
      Buffer.byteLength(input.displayName, 'utf8') > 480 ||
      /[\u0000-\u001f\u007f]/u.test(input.displayName) ||
      (input.description !== null &&
        (typeof input.description !== 'string' ||
          !validUnicode(input.description) ||
          input.description.trim() !== input.description ||
          input.description.length < 1 ||
          input.description.length > 480 ||
          Buffer.byteLength(input.description, 'utf8') > 1920 ||
          /[\u0000-\u001f\u007f]/u.test(input.description))) ||
      typeof input.active !== 'boolean' ||
      (input.expectedRevision !== null &&
        (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1))
    )
      reject('GUARD_INVARIANT', 'Invalid station configuration');
    await this.lock(tx, installation, authority);
    const client = transactionClient(tx);
    const current = await client.query<PhysicalStation>(
      `SELECT station_id AS "stationId",display_name AS "displayName",description,active,revision
       FROM production.station_catalog WHERE installation_id=$1 AND authority_scope=$2 AND station_id=$3 FOR UPDATE`,
      [installation, authority, input.stationId],
    );
    const existing = current.rows[0];
    if ((existing?.revision ?? null) !== input.expectedRevision)
      reject('GUARD_CONFLICT', 'Station configuration changed');
    if (!existing) {
      if (!validUuid(input.stationId)) reject('GUARD_INVARIANT', 'New station requires a UUID');
      await client.query(
        `INSERT INTO production.station_catalog(installation_id,authority_scope,station_id,display_name,description,active)
         VALUES($1,$2,$3,$4,$5,$6)`,
        [
          installation,
          authority,
          input.stationId,
          input.displayName,
          input.description,
          input.active,
        ],
      );
    } else {
      if (existing.active && !input.active) {
        const responsibility = await client.query(
          `SELECT 1 FROM production.station_responsibility
           WHERE installation_id=$1 AND authority_scope=$2 AND station=$3 AND ended_at IS NULL`,
          [installation, authority, input.stationId],
        );
        if (responsibility.rowCount)
          reject('GUARD_STATE', 'Manager must end station responsibility before deactivation');
        const dependent = await client.query(
          `SELECT 1 FROM production.production_order p
           CROSS JOIN LATERAL jsonb_array_elements(p.record->'route') step
           LEFT JOIN production.operation o ON o.installation_id=p.installation_id AND o.authority_scope=p.authority_scope
             AND o.order_id=p.order_id AND o.operation_id::text=step->>'id'
           WHERE p.installation_id=$1 AND p.authority_scope=$2 AND p.state NOT IN ('COMPLETED','CLOSED')
             AND step->>'station'=$3 AND (o.operation_id IS NULL OR o.state<>'COMPLETED') LIMIT 1`,
          [installation, authority, input.stationId],
        );
        if (dependent.rowCount) reject('GUARD_STATE', 'Unfinished work depends on station');
      }
      await client.query(
        'UPDATE production.station_catalog SET display_name=$4,description=$5,active=$6,revision=revision+1 WHERE installation_id=$1 AND authority_scope=$2 AND station_id=$3',
        [
          installation,
          authority,
          input.stationId,
          input.displayName,
          input.description,
          input.active,
        ],
      );
    }
    return {
      stationId: input.stationId,
      displayName: input.displayName,
      description: input.description,
      active: input.active,
      revision: existing ? existing.revision + 1 : 1,
    };
  }
}
