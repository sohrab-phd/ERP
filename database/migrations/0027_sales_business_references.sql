-- Identity allocation is PostgreSQL-owned and safe for concurrent inserts; existing
-- rows receive unique values without changing UUIDs, bindings or historical facts.
ALTER TABLE sales.sales_order ADD COLUMN business_number bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE sales.sales_order ADD COLUMN order_number text GENERATED ALWAYS AS
 ('SO-' || lpad(business_number::text,greatest(8,length(business_number::text)),'0')) STORED;
ALTER TABLE sales.sales_order ADD CONSTRAINT sales_order_business_number_unique UNIQUE(business_number);
ALTER TABLE sales.sales_order ADD CONSTRAINT sales_order_number_unique UNIQUE(order_number);
ALTER TABLE sales.sales_order ADD COLUMN planning_rejection_reason text,
 ADD COLUMN planning_rejected_at timestamptz;
ALTER TABLE sales.sales_order ADD CONSTRAINT sales_order_planning_rejection CHECK (
 (planning_rejection_reason IS NULL AND planning_rejected_at IS NULL) OR
 (planning_rejection_reason IS NOT NULL AND planning_rejected_at IS NOT NULL AND
 octet_length(planning_rejection_reason) BETWEEN 1 AND 960));

CREATE OR REPLACE FUNCTION sales.order_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.planning_rejected_at IS NOT NULL THEN RAISE EXCEPTION 'Invalid initial Planning rejection' USING ERRCODE='23514'; END IF;
  IF NEW.state<>'DRAFT' THEN RAISE EXCEPTION 'Invalid initial Sales order state' USING ERRCODE='23514'; END IF;
 ELSE
  IF NEW.planning_rejected_at IS NOT NULL OR OLD.planning_rejected_at IS NOT NULL THEN
   IF OLD.planning_rejected_at IS NULL AND NEW.planning_rejected_at IS NOT NULL
      AND OLD.state IN ('DRAFT','SUBMITTED','CONFIRMED')
      AND (to_jsonb(NEW)-ARRAY['order_number','planning_rejection_reason','planning_rejected_at']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['order_number','planning_rejection_reason','planning_rejected_at'])
      AND NOT EXISTS(SELECT 1 FROM sales.make_reference r WHERE (r.installation_id,r.authority_scope,r.customer_id,r.order_id)=(NEW.installation_id,NEW.authority_scope,NEW.customer_id,NEW.order_id)) THEN RETURN NEW; END IF;
   RAISE EXCEPTION 'Immutable Planning rejection' USING ERRCODE='23514';
  END IF;
  IF (to_jsonb(NEW)-ARRAY['order_number','state','confirmed_at','confirmed_assessment_id','decline_reason','declined_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['order_number','state','confirmed_at','confirmed_assessment_id','decline_reason','declined_at']) OR NOT ((OLD.state='DRAFT' AND NEW.state='SUBMITTED') OR (OLD.state='SUBMITTED' AND NEW.state='CONFIRMED') OR (OLD.state='CONFIRMED' AND NEW.state='IN_PRODUCTION') OR (OLD.state IN ('DRAFT','SUBMITTED') AND NEW.state='DECLINED')) THEN
   RAISE EXCEPTION 'Immutable Sales order or invalid transition' USING ERRCODE='23514';
  END IF;
  IF NEW.state IN ('CONFIRMED','IN_PRODUCTION') AND NOT EXISTS(SELECT 1 FROM sales.fulfillment_assessment a WHERE a.installation_id=NEW.installation_id AND a.authority_scope=NEW.authority_scope AND a.assessment_id=NEW.confirmed_assessment_id AND a.order_id=NEW.order_id AND a.customer_id=NEW.customer_id AND a.state='RECORDED' AND a.order_binding=NEW.binding) THEN RAISE EXCEPTION 'Recorded matching assessment required' USING ERRCODE='23514'; END IF;
  IF NEW.state='CONFIRMED' AND EXISTS(SELECT 1 FROM sales.order_review r WHERE (r.installation_id,r.authority_scope,r.customer_id,r.order_id)=(NEW.installation_id,NEW.authority_scope,NEW.customer_id,NEW.order_id) AND r.decision IS NULL) THEN RAISE EXCEPTION 'Pending Sales review' USING ERRCODE='23514'; END IF;
  IF NEW.state='IN_PRODUCTION' AND (NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at OR NEW.confirmed_assessment_id IS DISTINCT FROM OLD.confirmed_assessment_id OR NOT EXISTS(SELECT 1 FROM sales.make_reference r WHERE r.installation_id=NEW.installation_id AND r.authority_scope=NEW.authority_scope AND r.order_id=NEW.order_id AND r.customer_id=NEW.customer_id)) THEN RAISE EXCEPTION 'Released MAKE reference required' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END;
$$;
