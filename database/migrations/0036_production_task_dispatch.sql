CREATE TABLE production.task_dispatch (
 installation_id uuid NOT NULL,
 authority_scope uuid NOT NULL,
 customer_id uuid NOT NULL,
 order_id uuid NOT NULL,
 route_version integer NOT NULL CHECK (route_version > 0),
 predecessor_id uuid NOT NULL,
 target_id uuid NOT NULL,
 branch_id uuid,
 authorization_kind text NOT NULL CHECK (authorization_kind IN ('DISPATCH','RESUMPTION')),
 issuer text NOT NULL,
 subject text NOT NULL,
 dispatched_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (installation_id,authority_scope,order_id,route_version,target_id),
 FOREIGN KEY (installation_id,authority_scope,predecessor_id,order_id,customer_id)
   REFERENCES production.operation(installation_id,authority_scope,operation_id,order_id,customer_id),
 FOREIGN KEY (installation_id,authority_scope,target_id,order_id,customer_id)
   REFERENCES production.operation(installation_id,authority_scope,operation_id,order_id,customer_id),
 CHECK (predecessor_id <> target_id)
);
CREATE TRIGGER task_dispatch_immutable BEFORE UPDATE OR DELETE ON production.task_dispatch
 FOR EACH ROW EXECUTE FUNCTION production.route_immutable();
CREATE FUNCTION production.task_dispatch_validate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM production.production_order p
   JOIN production.operation prev ON (prev.installation_id,prev.authority_scope,prev.order_id,prev.customer_id)=(p.installation_id,p.authority_scope,p.order_id,p.customer_id)
   JOIN production.operation dest ON (dest.installation_id,dest.authority_scope,dest.order_id,dest.customer_id)=(p.installation_id,p.authority_scope,p.order_id,p.customer_id)
   WHERE p.installation_id=NEW.installation_id AND p.authority_scope=NEW.authority_scope
    AND p.customer_id=NEW.customer_id AND p.order_id=NEW.order_id
    AND p.state IN ('RELEASED','IN_PROGRESS','PARTIALLY_COMPLETED')
    AND (p.record->>'routeVersion')::integer=NEW.route_version
    AND prev.operation_id=NEW.predecessor_id AND prev.state='COMPLETED'
    AND dest.operation_id=NEW.target_id
    AND ((NEW.authorization_kind='DISPATCH' AND dest.state='PLANNED') OR
         (NEW.authorization_kind='RESUMPTION' AND dest.state='IN_PROGRESS'))
    AND (NOT (p.record ? 'branches') OR (SELECT e.kind FROM production.station_event e
         WHERE (e.installation_id,e.authority_scope,e.customer_id,e.order_id,e.operation_id)=
               (p.installation_id,p.authority_scope,p.customer_id,p.order_id,prev.operation_id)
         ORDER BY e.event_no DESC LIMIT 1)='RESULT')
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(p.record->'route') WITH ORDINALITY AS d(value,pos)
      WHERE d.value->>'id'=NEW.target_id::text
        AND (d.value->>'branchId') IS NOT DISTINCT FROM NEW.branch_id::text
        AND (SELECT x.value->>'id' FROM jsonb_array_elements(p.record->'route') WITH ORDINALITY AS x(value,pos)
             WHERE x.pos<d.pos AND (x.value->>'branchId') IS NOT DISTINCT FROM (d.value->>'branchId')
             ORDER BY x.pos DESC LIMIT 1)=NEW.predecessor_id::text
    )
 ) THEN RAISE EXCEPTION 'Invalid task dispatch' USING ERRCODE='23514'; END IF;
 NEW.dispatched_at:=clock_timestamp();
 RETURN NEW;
END $$;
CREATE TRIGGER task_dispatch_validate BEFORE INSERT ON production.task_dispatch
 FOR EACH ROW EXECUTE FUNCTION production.task_dispatch_validate();
