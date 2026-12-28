CREATE TABLE inventory.opened_coil (
 installation_id uuid NOT NULL,authority_scope uuid NOT NULL,coil_id uuid NOT NULL,
 production_order_id uuid NOT NULL,customer_id uuid NOT NULL,
 opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),issuer text NOT NULL,subject text NOT NULL,
 next_sequence integer NOT NULL DEFAULT 1 CHECK(next_sequence>0),
 PRIMARY KEY(installation_id,authority_scope,coil_id),
 FOREIGN KEY(installation_id,authority_scope,coil_id) REFERENCES inventory.unit,
 FOREIGN KEY(installation_id,authority_scope,production_order_id,customer_id) REFERENCES production.production_order(installation_id,authority_scope,order_id,customer_id)
);
CREATE TABLE inventory.conversion_instruction (
 installation_id uuid NOT NULL,authority_scope uuid NOT NULL,instruction_id uuid NOT NULL,coil_id uuid NOT NULL,
 station_id text NOT NULL,input_kg numeric NOT NULL CHECK(input_kg>0 AND scale(input_kg)=0),location_id uuid NOT NULL,
 state text NOT NULL CHECK(state IN('ISSUED','REPORTED','COMPLETED')),revision integer NOT NULL CHECK(revision BETWEEN 1 AND 3),
 report jsonb,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),issuer text NOT NULL,subject text NOT NULL,
 PRIMARY KEY(installation_id,authority_scope,instruction_id),
 FOREIGN KEY(installation_id,authority_scope,coil_id) REFERENCES inventory.opened_coil,
 FOREIGN KEY(installation_id,authority_scope,station_id) REFERENCES production.station_catalog(installation_id,authority_scope,station_id),
 CHECK((state='ISSUED' AND revision=1 AND report IS NULL) OR (state='REPORTED' AND revision=2 AND report IS NOT NULL) OR (state='COMPLETED' AND revision=3 AND report IS NOT NULL))
);
CREATE UNIQUE INDEX conversion_one_active_coil ON inventory.conversion_instruction(installation_id,authority_scope,coil_id) WHERE state<>'COMPLETED';
CREATE UNIQUE INDEX conversion_one_active_station ON inventory.conversion_instruction(installation_id,authority_scope,station_id) WHERE state<>'COMPLETED';
CREATE TABLE inventory.conversion_fact (
 installation_id uuid NOT NULL,authority_scope uuid NOT NULL,fact_id uuid NOT NULL,instruction_id uuid NOT NULL,
 coil_id uuid NOT NULL,unit_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN('CONSUMPTION','SHEET','RESIDUAL','SCRAP')),
 kg numeric NOT NULL CHECK(kg>0 AND scale(kg)=0),occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(installation_id,authority_scope,fact_id),
 FOREIGN KEY(installation_id,authority_scope,instruction_id) REFERENCES inventory.conversion_instruction,
 FOREIGN KEY(installation_id,authority_scope,coil_id) REFERENCES inventory.opened_coil,
 FOREIGN KEY(installation_id,authority_scope,unit_id) REFERENCES inventory.unit DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE inventory.conversion_sheet (
 installation_id uuid NOT NULL,authority_scope uuid NOT NULL,unit_id uuid NOT NULL,coil_id uuid NOT NULL,
 instruction_id uuid NOT NULL,sequence integer NOT NULL CHECK(sequence>0),kg numeric NOT NULL CHECK(kg>0 AND scale(kg)=0),
 dimensions_mm jsonb NOT NULL,cutting_date date NOT NULL,
 PRIMARY KEY(installation_id,authority_scope,unit_id),UNIQUE(installation_id,authority_scope,coil_id,sequence),
 FOREIGN KEY(installation_id,authority_scope,unit_id) REFERENCES inventory.unit DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(installation_id,authority_scope,instruction_id) REFERENCES inventory.conversion_instruction,
 FOREIGN KEY(installation_id,authority_scope,coil_id) REFERENCES inventory.opened_coil
);
CREATE FUNCTION inventory.conversion_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Conversion facts are immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER conversion_fact_immutable BEFORE UPDATE OR DELETE ON inventory.conversion_fact FOR EACH ROW EXECUTE FUNCTION inventory.conversion_immutable();
CREATE TRIGGER conversion_sheet_immutable BEFORE UPDATE OR DELETE ON inventory.conversion_sheet FOR EACH ROW EXECUTE FUNCTION inventory.conversion_immutable();
CREATE FUNCTION inventory.opened_coil_custody() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='COIL' AND NEW.state IN('AVAILABLE','RESERVED','RETURNED') AND EXISTS(SELECT 1 FROM inventory.opened_coil c WHERE c.installation_id=NEW.installation_id AND c.authority_scope=NEW.authority_scope AND c.coil_id=NEW.unit_id) THEN RAISE EXCEPTION 'Opened coil must remain in production custody' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER opened_coil_custody BEFORE UPDATE ON inventory.unit FOR EACH ROW EXECUTE FUNCTION inventory.opened_coil_custody();
CREATE FUNCTION inventory.conversion_input_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.on_hand_delta<0 AND NEW.command_id<>'ClassifyCoilConversion' AND EXISTS(SELECT 1 FROM inventory.conversion_instruction c WHERE c.installation_id=NEW.installation_id AND c.authority_scope=NEW.authority_scope AND c.coil_id=NEW.unit_id AND c.state<>'COMPLETED') THEN RAISE EXCEPTION 'Material committed to conversion' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER conversion_input_lock BEFORE INSERT ON inventory.ledger FOR EACH ROW EXECUTE FUNCTION inventory.conversion_input_lock();
ALTER TABLE inventory.conversion_instruction ADD COLUMN reported_at timestamptz,ADD COLUMN reported_issuer text,ADD COLUMN reported_subject text;
CREATE FUNCTION inventory.opening_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-'next_sequence') IS DISTINCT FROM (to_jsonb(OLD)-'next_sequence') OR NEW.next_sequence<OLD.next_sequence THEN RAISE EXCEPTION 'Opening provenance is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER opening_immutable BEFORE UPDATE OR DELETE ON inventory.opened_coil FOR EACH ROW EXECUTE FUNCTION inventory.opening_immutable();
CREATE FUNCTION inventory.conversion_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Conversion instructions are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'ISSUED' OR NEW.revision<>1 OR NEW.report IS NOT NULL THEN RAISE EXCEPTION 'Initial conversion state required' USING ERRCODE='23514'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['state','revision','report','reported_at','reported_issuer','reported_subject']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','revision','report','reported_at','reported_issuer','reported_subject']) OR NOT((OLD.state='ISSUED' AND NEW.state='REPORTED' AND NEW.revision=2 AND NEW.report IS NOT NULL AND NEW.reported_at IS NOT NULL AND NEW.reported_issuer IS NOT NULL AND NEW.reported_subject IS NOT NULL) OR (OLD.state='REPORTED' AND NEW.state='COMPLETED' AND NEW.revision=3 AND (NEW.report,NEW.reported_at,NEW.reported_issuer,NEW.reported_subject) IS NOT DISTINCT FROM (OLD.report,OLD.reported_at,OLD.reported_issuer,OLD.reported_subject))) THEN RAISE EXCEPTION 'Invalid conversion transition' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER conversion_lifecycle BEFORE INSERT OR UPDATE OR DELETE ON inventory.conversion_instruction FOR EACH ROW EXECUTE FUNCTION inventory.conversion_lifecycle();
CREATE FUNCTION production.conversion_station_exclusion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE station_key text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(concat('["station-catalog","',NEW.installation_id::text,'","',NEW.authority_scope::text,'"]'),0));
 IF TG_TABLE_NAME='operation' THEN
  IF NEW.state<>'IN_PROGRESS' THEN RETURN NEW; END IF;
  station_key:=NEW.record->>'station';
 ELSE station_key:=NEW.station;
 END IF;
 IF true THEN
  IF EXISTS(SELECT 1 FROM inventory.conversion_instruction c WHERE c.installation_id=NEW.installation_id AND c.authority_scope=NEW.authority_scope AND c.station_id=station_key AND c.state<>'COMPLETED') THEN RAISE EXCEPTION 'Station has unfinished internal conversion' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER conversion_station_exclusion BEFORE INSERT OR UPDATE ON production.operation FOR EACH ROW EXECUTE FUNCTION production.conversion_station_exclusion();
CREATE TRIGGER conversion_responsibility_exclusion BEFORE UPDATE ON production.station_responsibility FOR EACH ROW EXECUTE FUNCTION production.conversion_station_exclusion();
ALTER TABLE inventory.conversion_fact ADD COLUMN issuer text NOT NULL,ADD COLUMN subject text NOT NULL,ADD COLUMN command_key uuid NOT NULL;
CREATE FUNCTION inventory.conversion_fact_posted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM inventory.ledger l JOIN inventory.unit u USING(installation_id,authority_scope,unit_id)
  WHERE l.installation_id=NEW.installation_id AND l.authority_scope=NEW.authority_scope AND l.unit_id=NEW.unit_id
   AND l.source_fact_id=NEW.fact_id AND l.command_id='ClassifyCoilConversion' AND l.actor_role='ACT-PLAN'
   AND l.on_hand_delta=CASE WHEN NEW.kind='CONSUMPTION' THEN -NEW.kg ELSE NEW.kg END AND l.reserved_delta=0
   AND l.issuer=NEW.issuer AND l.subject=NEW.subject AND l.idempotency_key=NEW.command_key
   AND (NEW.kind='CONSUMPTION' AND NEW.unit_id=NEW.coil_id OR NEW.kind<>'CONSUMPTION' AND u.customer_scope='' AND u.lot_id=NEW.instruction_id
     AND u.state=CASE WHEN NEW.kind='SCRAP' THEN 'SCRAPPED' ELSE 'AVAILABLE' END)
 ) THEN RAISE EXCEPTION 'Conversion fact requires its matching IPS posting' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER conversion_fact_posted AFTER INSERT ON inventory.conversion_fact DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory.conversion_fact_posted();
CREATE FUNCTION inventory.conversion_sheet_matches() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM inventory.conversion_fact f WHERE f.installation_id=NEW.installation_id AND f.authority_scope=NEW.authority_scope AND f.instruction_id=NEW.instruction_id AND f.coil_id=NEW.coil_id AND f.unit_id=NEW.unit_id AND f.kind='SHEET' AND f.kg=NEW.kg) THEN RAISE EXCEPTION 'Individual sheet needs matching measured fact' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER conversion_sheet_matches AFTER INSERT ON inventory.conversion_sheet DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory.conversion_sheet_matches();
CREATE FUNCTION inventory.opening_validate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM inventory.production_issue i JOIN inventory.unit u USING(installation_id,authority_scope,unit_id) WHERE i.installation_id=NEW.installation_id AND i.authority_scope=NEW.authority_scope AND i.unit_id=NEW.coil_id AND i.production_order_id=NEW.production_order_id AND i.customer_id=NEW.customer_id AND i.state='ACTIVE' AND u.kind='COIL' AND u.state IN('ISSUED_TO_PRODUCTION','PARTIALLY_CONSUMED')) THEN RAISE EXCEPTION 'Confirmed opening requires customer-issued coil' USING ERRCODE='23514'; END IF;
 NEW.opened_at:=clock_timestamp();RETURN NEW;
END $$;
CREATE TRIGGER opening_validate BEFORE INSERT ON inventory.opened_coil FOR EACH ROW EXECUTE FUNCTION inventory.opening_validate();
ALTER TABLE inventory.conversion_instruction ADD UNIQUE(installation_id,authority_scope,instruction_id,coil_id);
ALTER TABLE inventory.conversion_fact ADD FOREIGN KEY(installation_id,authority_scope,instruction_id,coil_id) REFERENCES inventory.conversion_instruction(installation_id,authority_scope,instruction_id,coil_id);
ALTER TABLE inventory.conversion_sheet ADD FOREIGN KEY(installation_id,authority_scope,instruction_id,coil_id) REFERENCES inventory.conversion_instruction(installation_id,authority_scope,instruction_id,coil_id);
ALTER TABLE inventory.conversion_sheet ADD CHECK(jsonb_typeof(dimensions_mm)='object' AND dimensions_mm ?& ARRAY['length','width','thickness'] AND jsonb_typeof(dimensions_mm->'length')='string' AND jsonb_typeof(dimensions_mm->'width')='string' AND jsonb_typeof(dimensions_mm->'thickness')='string');
CREATE FUNCTION inventory.conversion_mass_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE input_total numeric;output_total numeric;
BEGIN
 IF NEW.state='COMPLETED' THEN
  SELECT coalesce(sum(kg) FILTER(WHERE kind='CONSUMPTION'),0),coalesce(sum(kg) FILTER(WHERE kind<>'CONSUMPTION'),0) INTO input_total,output_total FROM inventory.conversion_fact f WHERE f.installation_id=NEW.installation_id AND f.authority_scope=NEW.authority_scope AND f.instruction_id=NEW.instruction_id;
  IF input_total<>NEW.input_kg OR output_total<>NEW.input_kg THEN RAISE EXCEPTION 'Conversion must reconcile actual material exactly' USING ERRCODE='23514'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER conversion_mass_complete AFTER UPDATE ON inventory.conversion_instruction DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory.conversion_mass_complete();
