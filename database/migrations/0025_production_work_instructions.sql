CREATE TABLE production.station_instruction (
 installation_id uuid NOT NULL, authority_scope uuid NOT NULL, customer_id uuid NOT NULL,
 order_id uuid NOT NULL, operation_id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
 instruction jsonb NOT NULL CHECK(jsonb_typeof(instruction)='object' AND octet_length(instruction::text)<=4096),
 issuer text NOT NULL, subject text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(installation_id,authority_scope,customer_id,order_id,operation_id,revision),
 FOREIGN KEY(installation_id,authority_scope,operation_id,order_id,customer_id)
   REFERENCES production.operation(installation_id,authority_scope,operation_id,order_id,customer_id)
);
CREATE TABLE production.station_event (
 installation_id uuid NOT NULL, authority_scope uuid NOT NULL, customer_id uuid NOT NULL,
 order_id uuid NOT NULL, operation_id uuid NOT NULL, revision integer NOT NULL,
 event_no bigint GENERATED ALWAYS AS IDENTITY,
 kind text NOT NULL CHECK(kind IN ('BLOCKED','RESOLVED','RESULT')),
 data jsonb NOT NULL CHECK(jsonb_typeof(data)='object' AND octet_length(data::text)<=8192),
 issuer text NOT NULL, subject text NOT NULL,
 actor_role text NOT NULL CHECK((kind='RESOLVED' AND actor_role='ACT-PLAN') OR (kind IN ('BLOCKED','RESULT') AND actor_role='ACT-OP')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(installation_id,authority_scope,customer_id,order_id,operation_id,event_no),
 FOREIGN KEY(installation_id,authority_scope,customer_id,order_id,operation_id,revision)
   REFERENCES production.station_instruction
);
CREATE UNIQUE INDEX station_result_once ON production.station_event(installation_id,authority_scope,customer_id,order_id,operation_id) WHERE kind='RESULT';
CREATE TRIGGER station_instruction_immutable BEFORE UPDATE OR DELETE ON production.station_instruction FOR EACH ROW EXECUTE FUNCTION production.route_immutable();
CREATE TRIGGER station_event_immutable BEFORE UPDATE OR DELETE ON production.station_event FOR EACH ROW EXECUTE FUNCTION production.route_immutable();
