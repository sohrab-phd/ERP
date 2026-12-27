-- Existing rows are preserved; no historical scrap stock is created.
ALTER TABLE inventory.production_origin DROP CONSTRAINT production_origin_disposition_check;
ALTER TABLE inventory.production_origin ADD CONSTRAINT production_origin_disposition_check
 CHECK(disposition IN ('FINAL','WIP','RESIDUAL','SCRAP'));
CREATE OR REPLACE FUNCTION inventory.production_origin_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Production origin is immutable' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM inventory.ledger l JOIN inventory.unit u USING(installation_id,authority_scope,unit_id)
  WHERE l.installation_id=NEW.installation_id AND l.authority_scope=NEW.authority_scope
   AND l.unit_id=NEW.unit_id AND l.effect_id=NEW.stock_effect_id AND l.source_fact_id=NEW.source_fact_id
   AND l.command_id='CompleteProductionOperation' AND l.actor_role IN ('ACT-OP','ACT-PLAN')
   AND (NEW.disposition<>'SCRAP' OR l.actor_role='ACT-PLAN')
   AND l.on_hand_delta=NEW.kg AND l.reserved_delta=0 AND l.issuer=NEW.issuer AND l.subject=NEW.subject
   AND u.lot_id=NEW.product_batch_id AND u.customer_scope=NEW.customer_id::text
   AND u.state=CASE WHEN NEW.disposition='WIP' THEN 'ISSUED_TO_PRODUCTION' WHEN NEW.disposition='SCRAP' THEN 'SCRAPPED' ELSE 'AVAILABLE' END)
 THEN RAISE EXCEPTION 'Matching immutable production output posting required' USING ERRCODE='23514'; END IF;
 NEW.created_at:=clock_timestamp();
 RETURN NEW;
END;
$$;
