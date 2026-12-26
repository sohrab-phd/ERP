CREATE TABLE production.station_catalog (
 installation_id uuid NOT NULL,
 authority_scope uuid NOT NULL,
 station_id text NOT NULL CHECK (length(station_id) BETWEEN 1 AND 80),
 display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 120),
 operation_type text NOT NULL CHECK (operation_type IN ('HEAVY_ROLL_OPENER','LIGHT_ROLL_HOT','LIGHT_ROLL_COLD_GALVANIZED','GUILLOTINE_6M','GUILLOTINE_3M','GUILLOTINE_2M','GUILLOTINE_1M','ANGLE_SHEAR','PUNCH','PLASMA')),
 active boolean NOT NULL DEFAULT true,
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 PRIMARY KEY(installation_id,authority_scope,station_id)
);

-- Preserve the identity of referenced historic stations without seeding a fresh
-- installation or mutating immutable production/audit records.
INSERT INTO production.station_catalog(installation_id,authority_scope,station_id,display_name,operation_type)
SELECT DISTINCT installation_id,authority_scope,station,station,station FROM (
 SELECT installation_id,authority_scope_id AS authority_scope,station_key AS station FROM identity.operator_station_grant
 UNION SELECT installation_id,authority_scope,station FROM production.station_responsibility
 UNION SELECT installation_id,authority_scope,record->>'station' FROM production.operation
 UNION SELECT p.installation_id,p.authority_scope,step->>'station' FROM production.production_order p CROSS JOIN LATERAL jsonb_array_elements(p.record->'route') step
 UNION SELECT s.installation_id,s.authority_scope,step->>'station' FROM production.route_snapshot s CROSS JOIN LATERAL jsonb_array_elements(s.route) step
) referenced_stations WHERE station IS NOT NULL;

ALTER TABLE identity.operator_station_grant DROP CONSTRAINT operator_station_grant_station_key_check;
ALTER TABLE identity.operator_station_grant ADD FOREIGN KEY (installation_id,authority_scope_id,station_key)
 REFERENCES production.station_catalog(installation_id,authority_scope,station_id);
ALTER TABLE production.station_responsibility DROP CONSTRAINT station_responsibility_station_check;
ALTER TABLE production.station_responsibility ADD FOREIGN KEY (installation_id,authority_scope,station)
 REFERENCES production.station_catalog(installation_id,authority_scope,station_id);

CREATE FUNCTION production.station_catalog_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  RAISE EXCEPTION 'Station history cannot be deleted' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(concat('["station-catalog","',NEW.installation_id::text,'","',NEW.authority_scope::text,'"]'),0));
  IF (NEW.installation_id,NEW.authority_scope,NEW.station_id,NEW.operation_type)
     IS DISTINCT FROM (OLD.installation_id,OLD.authority_scope,OLD.station_id,OLD.operation_type)
  THEN RAISE EXCEPTION 'Station identity and operation type are immutable' USING ERRCODE='23514'; END IF;
  IF NEW.revision <> OLD.revision + 1 THEN
   RAISE EXCEPTION 'Station revision must advance' USING ERRCODE='23514'; END IF;
  IF OLD.active AND NOT NEW.active AND EXISTS (
    SELECT 1 FROM production.station_responsibility r WHERE r.installation_id=NEW.installation_id
      AND r.authority_scope=NEW.authority_scope AND r.station=NEW.station_id AND r.ended_at IS NULL
  ) THEN RAISE EXCEPTION 'Manager must end station responsibility before deactivation' USING ERRCODE='23514'; END IF;
  IF OLD.active AND NOT NEW.active AND EXISTS (
    SELECT 1 FROM production.production_order p
    CROSS JOIN LATERAL jsonb_array_elements(p.record->'route') step
    LEFT JOIN production.operation o ON o.installation_id=p.installation_id AND o.authority_scope=p.authority_scope
      AND o.order_id=p.order_id AND o.operation_id::text=step->>'id'
    WHERE p.installation_id=NEW.installation_id AND p.authority_scope=NEW.authority_scope
      AND p.state NOT IN ('COMPLETED','CLOSED') AND step->>'station'=NEW.station_id
      AND (o.operation_id IS NULL OR o.state<>'COMPLETED')
  ) THEN RAISE EXCEPTION 'Unfinished work depends on station' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER station_catalog_guard BEFORE UPDATE OR DELETE ON production.station_catalog
 FOR EACH ROW EXECUTE FUNCTION production.station_catalog_guard();

CREATE FUNCTION production.station_route_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.record->'route' IS NOT DISTINCT FROM OLD.record->'route' THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat('["station-catalog","',NEW.installation_id::text,'","',NEW.authority_scope::text,'"]'),0));
 IF EXISTS (
   SELECT 1 FROM jsonb_array_elements(NEW.record->'route') step
   WHERE NOT EXISTS (SELECT 1 FROM production.station_catalog s
     WHERE s.installation_id=NEW.installation_id AND s.authority_scope=NEW.authority_scope
       AND s.station_id=step->>'station' AND s.active)
 ) THEN RAISE EXCEPTION 'Active station required for route' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER station_route_guard BEFORE INSERT OR UPDATE ON production.production_order
 FOR EACH ROW EXECUTE FUNCTION production.station_route_guard();
