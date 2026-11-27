ALTER TABLE sales.sales_order DROP CONSTRAINT sales_order_state_check;
ALTER TABLE sales.sales_order ADD CONSTRAINT sales_order_state_check
 CHECK (state IN ('DRAFT','SUBMITTED','CONFIRMED','IN_PRODUCTION','DECLINED'));
ALTER TABLE sales.sales_order ADD COLUMN decline_reason text, ADD COLUMN declined_at timestamptz;
ALTER TABLE sales.sales_order ADD CONSTRAINT order_decline CHECK (
 (state='DECLINED' AND decline_reason IS NOT NULL AND declined_at IS NOT NULL AND octet_length(decline_reason) BETWEEN 1 AND 960)
 OR (state<>'DECLINED' AND decline_reason IS NULL AND declined_at IS NULL)
);

CREATE TABLE sales.order_review (
 installation_id uuid NOT NULL,
 authority_scope uuid NOT NULL,
 customer_id uuid NOT NULL,
 order_id uuid NOT NULL,
 review_id uuid NOT NULL,
 category text NOT NULL CHECK (category IN ('TECHNICAL','MATERIAL','CAPACITY')),
 reason text NOT NULL CHECK (octet_length(reason) BETWEEN 1 AND 960),
 referred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 decision text CHECK (decision IN ('FEASIBLE','NOT_FEASIBLE')),
 decision_reason text,
 decided_at timestamptz,
 PRIMARY KEY (installation_id,authority_scope,customer_id,review_id),
 FOREIGN KEY (installation_id,authority_scope,order_id,customer_id) REFERENCES sales.sales_order (installation_id,authority_scope,order_id,customer_id),
 CHECK ((decision IS NULL AND decision_reason IS NULL AND decided_at IS NULL) OR
  (decision IS NOT NULL AND decision_reason IS NOT NULL AND decided_at IS NOT NULL AND octet_length(decision_reason) BETWEEN 1 AND 960))
);
CREATE UNIQUE INDEX order_review_pending ON sales.order_review(installation_id,authority_scope,customer_id,order_id) WHERE decision IS NULL;
CREATE INDEX order_review_history ON sales.order_review(installation_id,authority_scope,customer_id,order_id,referred_at DESC,review_id DESC);

CREATE FUNCTION sales.order_review_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Immutable Sales review' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM sales.sales_order o WHERE (o.installation_id,o.authority_scope,o.customer_id,o.order_id)=(NEW.installation_id,NEW.authority_scope,NEW.customer_id,NEW.order_id) AND o.state IN ('DRAFT','SUBMITTED') FOR UPDATE) THEN
  RAISE EXCEPTION 'An unconfirmed Sales order is required' USING ERRCODE='23514';
 END IF;
 IF TG_OP='INSERT' AND NEW.decision IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.decision IS NULL AND NEW.decision IS NOT NULL AND
  (to_jsonb(NEW)-ARRAY['decision','decision_reason','decided_at']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['decision','decision_reason','decided_at']) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Immutable Sales review or invalid transition' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER order_review_transition BEFORE INSERT OR UPDATE OR DELETE ON sales.order_review FOR EACH ROW EXECUTE FUNCTION sales.order_review_transition();

CREATE OR REPLACE FUNCTION sales.order_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'DRAFT' THEN RAISE EXCEPTION 'Invalid initial Sales order state' USING ERRCODE='23514'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['state','confirmed_at','confirmed_assessment_id','decline_reason','declined_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','confirmed_at','confirmed_assessment_id','decline_reason','declined_at']) OR NOT ((OLD.state='DRAFT' AND NEW.state='SUBMITTED') OR (OLD.state='SUBMITTED' AND NEW.state='CONFIRMED') OR (OLD.state='CONFIRMED' AND NEW.state='IN_PRODUCTION') OR (OLD.state IN ('DRAFT','SUBMITTED') AND NEW.state='DECLINED')) THEN
   RAISE EXCEPTION 'Immutable Sales order or invalid transition' USING ERRCODE='23514';
  END IF;
  IF NEW.state IN ('CONFIRMED','IN_PRODUCTION') AND NOT EXISTS(SELECT 1 FROM sales.fulfillment_assessment a WHERE a.installation_id=NEW.installation_id AND a.authority_scope=NEW.authority_scope AND a.assessment_id=NEW.confirmed_assessment_id AND a.order_id=NEW.order_id AND a.customer_id=NEW.customer_id AND a.state='RECORDED' AND a.order_binding=NEW.binding) THEN RAISE EXCEPTION 'Recorded matching assessment required' USING ERRCODE='23514'; END IF;
  IF NEW.state='CONFIRMED' AND EXISTS(SELECT 1 FROM sales.order_review r WHERE (r.installation_id,r.authority_scope,r.customer_id,r.order_id)=(NEW.installation_id,NEW.authority_scope,NEW.customer_id,NEW.order_id) AND r.decision IS NULL) THEN RAISE EXCEPTION 'Pending Sales review' USING ERRCODE='23514'; END IF;
  IF NEW.state='IN_PRODUCTION' AND (NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at OR NEW.confirmed_assessment_id IS DISTINCT FROM OLD.confirmed_assessment_id OR NOT EXISTS(SELECT 1 FROM sales.make_reference r WHERE r.installation_id=NEW.installation_id AND r.authority_scope=NEW.authority_scope AND r.order_id=NEW.order_id AND r.customer_id=NEW.customer_id)) THEN RAISE EXCEPTION 'Released MAKE reference required' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END;
$$;
