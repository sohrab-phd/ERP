-- New assessments may bind exactly one explicit supply method to each line.
-- Existing assessments and confirmed orders are not rewritten.
ALTER TABLE sales.fulfillment_assessment ADD COLUMN line_methods jsonb;
ALTER TABLE sales.fulfillment_assessment DROP CONSTRAINT fulfillment_assessment_fulfillment_mode_check;
ALTER TABLE sales.fulfillment_assessment ADD CONSTRAINT fulfillment_assessment_fulfillment_mode_check CHECK(fulfillment_mode IN ('STOCK','MAKE','MIXED'));
ALTER TABLE sales.fulfillment_assessment DROP CONSTRAINT assessment_result;
ALTER TABLE sales.fulfillment_assessment ADD CONSTRAINT assessment_result CHECK((
 (state='DRAFT' AND fulfillment_mode='STOCK' AND selections IS NULL AND stock IS NULL AND observed_at IS NULL AND line_methods IS NULL) OR
 (state='RECORDED' AND observed_at IS NOT NULL AND (
  (fulfillment_mode='MAKE' AND selections IS NULL AND stock IS NULL AND line_methods IS NULL) OR
  (fulfillment_mode='STOCK' AND line_methods IS NULL AND jsonb_typeof(selections)='array' AND jsonb_array_length(selections) BETWEEN 1 AND 8 AND jsonb_typeof(stock)='array' AND jsonb_array_length(stock) BETWEEN 1 AND 16 AND octet_length(selections::text)<=8192 AND octet_length(stock::text)<=8192) OR
  (fulfillment_mode='MIXED' AND jsonb_typeof(line_methods)='array' AND jsonb_array_length(line_methods) BETWEEN 2 AND 8 AND octet_length(line_methods::text)<=8192 AND jsonb_typeof(selections)='array' AND jsonb_array_length(selections) BETWEEN 1 AND 7 AND jsonb_typeof(stock)='array' AND jsonb_array_length(stock) BETWEEN 1 AND 16 AND octet_length(selections::text)<=8192 AND octet_length(stock::text)<=8192)
 ))
) IS TRUE);
CREATE OR REPLACE FUNCTION sales.assessment_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE lines jsonb;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'DRAFT' THEN RAISE EXCEPTION 'Invalid initial assessment state' USING ERRCODE='23514'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['state','fulfillment_mode','selections','stock','observed_at','make_candidates','line_methods']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','fulfillment_mode','selections','stock','observed_at','make_candidates','line_methods']) OR NOT (OLD.state='DRAFT' AND NEW.state='RECORDED') THEN
   RAISE EXCEPTION 'Immutable assessment or invalid transition' USING ERRCODE='23514';
  END IF;
  IF NEW.fulfillment_mode='MIXED' THEN
   SELECT items INTO lines FROM sales.sales_order WHERE (installation_id,authority_scope,customer_id,order_id)=(NEW.installation_id,NEW.authority_scope,NEW.customer_id,NEW.order_id) AND binding=NEW.order_binding;
   IF lines IS NULL OR jsonb_typeof(NEW.line_methods)<>'array' OR jsonb_array_length(NEW.line_methods)<>jsonb_array_length(lines)
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.line_methods) m WHERE jsonb_typeof(m)<>'object' OR NOT (m ?& ARRAY['itemId','method']) OR (SELECT count(*) FROM jsonb_object_keys(m))<>2 OR m->>'method' IS NULL OR m->>'method' NOT IN('MAKE','STOCK') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(lines) l WHERE l->>'id'=m->>'itemId'))
      OR (SELECT count(DISTINCT m->>'itemId') FROM jsonb_array_elements(NEW.line_methods) m)<>jsonb_array_length(lines)
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.line_methods) m WHERE m->>'method'='MAKE')
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.line_methods) m WHERE m->>'method'='STOCK')
      OR (SELECT count(*) FROM jsonb_array_elements(NEW.selections))<>(SELECT count(*) FROM jsonb_array_elements(NEW.line_methods) m WHERE m->>'method'='STOCK')
      OR (SELECT count(DISTINCT s->>'itemId') FROM jsonb_array_elements(NEW.selections) s)<>(SELECT count(*) FROM jsonb_array_elements(NEW.selections))
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.selections) s WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.line_methods) m WHERE m->>'itemId'=s->>'itemId' AND m->>'method'='STOCK')) THEN
     RAISE EXCEPTION 'Mixed supply must bind each line and selected stock' USING ERRCODE='23514';
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION sales.make_reference_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Immutable production demand reference' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM sales.sales_order o JOIN sales.fulfillment_assessment a ON a.installation_id=o.installation_id AND a.authority_scope=o.authority_scope AND a.assessment_id=o.confirmed_assessment_id WHERE o.installation_id=NEW.installation_id AND o.authority_scope=NEW.authority_scope AND o.order_id=NEW.order_id AND o.customer_id=NEW.customer_id AND o.state IN ('CONFIRMED','IN_PRODUCTION') AND a.state='RECORDED' AND (a.fulfillment_mode='MAKE' OR (a.fulfillment_mode='MIXED' AND EXISTS(SELECT 1 FROM jsonb_array_elements(a.line_methods) m WHERE m->>'itemId'=NEW.item_id::text AND m->>'method'='MAKE'))) AND EXISTS(SELECT 1 FROM jsonb_array_elements(o.items) item WHERE item->>'id'=NEW.item_id::text)) THEN
  RAISE EXCEPTION 'Confirmed MAKE demand required' USING ERRCODE='23514';
 END IF;
 NEW.created_at:=clock_timestamp(); RETURN NEW;
END $$;
