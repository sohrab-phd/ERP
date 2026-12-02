-- Incomplete registration is mutable only under its explicit, versioned marker.
-- Existing Sales orders have NULL registration and retain all immutable contracts.
ALTER TABLE sales.sales_order ADD COLUMN registration jsonb;
ALTER TABLE sales.sales_order DROP CONSTRAINT sales_order_items_check;
ALTER TABLE sales.sales_order ADD CONSTRAINT sales_order_items_check CHECK (
 jsonb_typeof(items)='array' AND jsonb_array_length(items) BETWEEN 0 AND 8 AND
 octet_length(items::text)<=131072 AND (jsonb_array_length(items)>0 OR registration IS NOT NULL));
ALTER TABLE sales.sales_order ADD CONSTRAINT sales_order_registration_check CHECK (
 registration IS NULL OR (registration ?& ARRAY['revision','stage','lines','recommendations','supplyMethod'] AND jsonb_typeof(registration)='object' AND octet_length(registration::text)<=131072 AND
 registration->>'stage' IN ('SPECIFICATIONS','SUPPLY','REVIEW','FINALIZED','DISCARDED') AND
 (registration->>'revision') ~ '^[1-9][0-9]{0,8}$' AND
 jsonb_typeof(registration->'lines')='array' AND jsonb_array_length(registration->'lines')<=8 AND
 jsonb_typeof(registration->'recommendations')='array' AND
 registration->>'supplyMethod' IN ('MAKE','DELEGATE','STOCK')) IS TRUE);

CREATE OR REPLACE FUNCTION sales.order_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.planning_rejected_at IS NOT NULL THEN RAISE EXCEPTION 'Invalid initial Planning rejection' USING ERRCODE='23514'; END IF;
  IF NEW.registration IS NOT NULL AND (NEW.registration->>'stage'<>'SPECIFICATIONS' OR NEW.registration->>'revision'<>'1' OR jsonb_array_length(NEW.items)<>0 OR jsonb_array_length(NEW.registration->'lines')<>0) THEN RAISE EXCEPTION 'Invalid initial Sales registration' USING ERRCODE='23514'; END IF;
  IF NEW.state<>'DRAFT' THEN RAISE EXCEPTION 'Invalid initial Sales order state' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.registration->>'stage'='DISCARDED' THEN RAISE EXCEPTION 'Discarded Sales registration is immutable' USING ERRCODE='23514'; END IF;
  IF OLD.registration IS NOT NULL AND OLD.registration->>'stage' NOT IN ('FINALIZED','DISCARDED') THEN
   IF OLD.state<>'DRAFT' OR NEW.state<>'DRAFT' OR NEW.registration IS NULL OR
      (NEW.registration->>'revision')::bigint<>(OLD.registration->>'revision')::bigint+1 OR
      (to_jsonb(NEW)-ARRAY['order_number','registration','items','binding']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['order_number','registration','items','binding']) OR
      EXISTS(SELECT 1 FROM sales.fulfillment_assessment a WHERE (a.installation_id,a.authority_scope,a.customer_id,a.order_id)=(OLD.installation_id,OLD.authority_scope,OLD.customer_id,OLD.order_id)) THEN
     RAISE EXCEPTION 'Immutable Sales registration identity or invalid update' USING ERRCODE='23514';
   END IF;
   IF NEW.registration->>'stage'='FINALIZED' THEN
    IF OLD.registration->>'stage'<>'REVIEW' OR jsonb_array_length(NEW.items)<1 OR
      (NEW.registration-ARRAY['stage','revision']) IS DISTINCT FROM (OLD.registration-ARRAY['stage','revision']) THEN RAISE EXCEPTION 'Review required before finalizing registration' USING ERRCODE='23514'; END IF;
   ELSIF NEW.items IS DISTINCT FROM OLD.items OR NEW.binding IS DISTINCT FROM OLD.binding OR
     (NEW.registration->>'stage'='DISCARDED' AND jsonb_array_length(OLD.registration->'lines')<>0) THEN
    RAISE EXCEPTION 'Invalid incomplete Sales registration update' USING ERRCODE='23514';
   END IF;
   RETURN NEW;
  END IF;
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
