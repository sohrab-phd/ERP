import {
  BusinessRejection,
  type CommandContract,
  type TransactionContext,
} from '@navard/shared-kernel';

export interface StationCatalogWriter {
  save(
    tx: TransactionContext,
    installation: string,
    authority: string,
    station: {
      stationId: string;
      displayName: string;
      description: string | null;
      active: boolean;
      expectedRevision: number | null;
    },
  ): Promise<{
    stationId: string;
    displayName: string;
    description: string | null;
    active: boolean;
    revision: number;
  }>;
}

/** Durable administrative configuration of production-owned physical stations. */
export function stationCatalogCommand(catalog: StationCatalogWriter): CommandContract {
  const scalar = { type: 'scalar' as const };
  return {
    command: 'SavePhysicalStation',
    version: 1,
    active: true,
    payloadShape: {
      displayName: scalar,
      description: scalar,
      // Admission must still recognize previously submitted v1 payloads so
      // durable outcomes can be replayed after upgrade. New executions use
      // the exact station-agnostic shape checked below.
      operationType: scalar,
      active: scalar,
      expectedRevision: scalar,
    },
    preconditionsShape: {},
    execute: async (request, actor, tx) => {
      const payload = request.payload;
      if (
        actor.actorRole !== 'ACT-SEC' ||
        actor.customerScope !== undefined ||
        actor.temporary ||
        request.target.kind !== 'physical-station' ||
        ![
          'active,description,displayName,expectedRevision',
          'active,displayName,expectedRevision',
        ].includes(Object.keys(payload).sort().join()) ||
        typeof payload.displayName !== 'string' ||
        (payload.description !== undefined &&
          payload.description !== null &&
          typeof payload.description !== 'string') ||
        typeof payload.active !== 'boolean' ||
        (payload.expectedRevision !== null && typeof payload.expectedRevision !== 'number')
      )
        throw new BusinessRejection({
          family: 'GUARD_ACTOR',
          message: 'Station configuration unavailable',
        });
      const value = await catalog.save(tx, actor.installationId, actor.authorityScopeId, {
        stationId: request.target.id,
        displayName: payload.displayName,
        description: payload.description ?? null,
        active: payload.active,
        expectedRevision: payload.expectedRevision,
      });
      return {
        outcome: 'accepted',
        event: 'PhysicalStationConfigured',
        factIdentity: value.stationId,
        data: { ...value },
      };
    },
  };
}
