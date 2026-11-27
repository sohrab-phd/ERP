ALTER TABLE sales.fulfillment_assessment ADD COLUMN make_candidates jsonb;
ALTER TABLE sales.fulfillment_assessment ADD CONSTRAINT assessment_make_candidates_shape CHECK (
  make_candidates IS NULL OR (
    state='RECORDED' AND fulfillment_mode='MAKE' AND
    CASE WHEN jsonb_typeof(make_candidates)='array' THEN
      jsonb_array_length(make_candidates) BETWEEN 1 AND 16 AND octet_length(make_candidates::text)<=8192
    ELSE false END
  )
);

CREATE OR REPLACE FUNCTION sales.assessment_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'DRAFT' THEN RAISE EXCEPTION 'Invalid initial assessment state' USING ERRCODE='23514'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['state','fulfillment_mode','selections','stock','observed_at','make_candidates']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','fulfillment_mode','selections','stock','observed_at','make_candidates']) OR NOT (OLD.state='DRAFT' AND NEW.state='RECORDED') THEN
   RAISE EXCEPTION 'Immutable assessment or invalid transition' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END;
$$;
