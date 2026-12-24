CREATE TABLE production.station_responsibility (
 installation_id uuid NOT NULL,
 authority_scope uuid NOT NULL,
 assignment_id uuid NOT NULL,
 station text NOT NULL CHECK (station IN ('HEAVY_ROLL_OPENER','LIGHT_ROLL_HOT','LIGHT_ROLL_COLD_GALVANIZED','GUILLOTINE_6M','GUILLOTINE_3M','GUILLOTINE_2M','GUILLOTINE_1M','ANGLE_SHEAR','PUNCH','PLASMA')),
 account_id uuid NOT NULL,
 assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 ended_at timestamptz,
 issuer text NOT NULL,
 subject text NOT NULL,
 end_issuer text,
 end_subject text,
 PRIMARY KEY(installation_id,authority_scope,assignment_id),
 FOREIGN KEY(installation_id,account_id) REFERENCES identity.account(installation_id,account_id),
 CHECK ((ended_at IS NULL AND end_issuer IS NULL AND end_subject IS NULL) OR
        (ended_at IS NOT NULL AND ended_at>=assigned_at AND end_issuer IS NOT NULL AND end_subject IS NOT NULL))
);
CREATE UNIQUE INDEX station_responsibility_one_station ON production.station_responsibility(installation_id,authority_scope,station) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX station_responsibility_one_operator ON production.station_responsibility(installation_id,authority_scope,account_id) WHERE ended_at IS NULL;
CREATE FUNCTION production.station_responsibility_validate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Station responsibility history is immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.ended_at IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM identity.account a JOIN identity.role_grant g USING(installation_id,account_id)
    JOIN identity.operator_station_grant s USING(installation_id,account_id)
    WHERE a.installation_id=NEW.installation_id AND a.account_id=NEW.account_id
      AND a.enabled AND NOT a.locked AND NOT a.password_change_required
      AND g.authority_scope_id=NEW.authority_scope AND g.actor_role='ACT-OP' AND g.customer_scope=''
      AND s.authority_scope_id=NEW.authority_scope AND s.station_key=NEW.station
  ) THEN RAISE EXCEPTION 'Operator is not eligible for station responsibility' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM production.operation op JOIN production.production_order p
    USING(installation_id,authority_scope,customer_id,order_id)
    WHERE op.installation_id=NEW.installation_id AND op.authority_scope=NEW.authority_scope
      AND op.record->>'station'=NEW.station AND op.state='IN_PROGRESS'
      AND p.state IN ('RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED')
      AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',op.operation_id::text)))
  THEN RAISE EXCEPTION 'In-progress station task requires separate handover procedure' USING ERRCODE='23514'; END IF;
  NEW.assigned_at:=clock_timestamp();
 ELSE
  IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL OR
     (to_jsonb(NEW)-ARRAY['ended_at','end_issuer','end_subject']) IS DISTINCT FROM
     (to_jsonb(OLD)-ARRAY['ended_at','end_issuer','end_subject'])
  THEN RAISE EXCEPTION 'Station responsibility history is immutable' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM production.operation op JOIN production.production_order p
    USING(installation_id,authority_scope,customer_id,order_id)
    WHERE op.installation_id=OLD.installation_id AND op.authority_scope=OLD.authority_scope
      AND op.record->>'station'=OLD.station AND op.state='IN_PROGRESS'
      AND p.state IN ('RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED')
      AND p.record->'route' @> jsonb_build_array(jsonb_build_object('id',op.operation_id::text)))
  THEN RAISE EXCEPTION 'In-progress station task requires separate handover procedure' USING ERRCODE='23514'; END IF;
  NEW.ended_at:=clock_timestamp();
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER station_responsibility_validate BEFORE INSERT OR UPDATE OR DELETE ON production.station_responsibility
 FOR EACH ROW EXECUTE FUNCTION production.station_responsibility_validate();
