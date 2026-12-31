-- Final commercial measurement is independent of Inventory and Production facts.
CREATE TABLE sales.final_weighing (
 installation_id uuid NOT NULL,
 authority_scope uuid NOT NULL,
 order_id uuid NOT NULL,
 customer_id uuid NOT NULL,
 measured_kg numeric NOT NULL CHECK(measured_kg>0 AND scale(measured_kg)=0 AND measured_kg<100000000000000000000),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object' AND octet_length(snapshot::text)<=32768),
 evidence_reference text CHECK(evidence_reference IS NULL OR (char_length(evidence_reference) BETWEEN 1 AND 128 AND octet_length(evidence_reference)<=512 AND evidence_reference !~ U&'[\0001-\001F\007F-\009F]' AND translate(evidence_reference,U&'\0009\000A\000B\000C\000D \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF','')<>'')),
 issuer text NOT NULL CHECK(length(issuer)>0),
 subject text NOT NULL CHECK(length(subject)>0),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(installation_id,authority_scope,order_id),
 FOREIGN KEY(installation_id,authority_scope,order_id,customer_id)
  REFERENCES sales.sales_order(installation_id,authority_scope,order_id,customer_id)
);
CREATE FUNCTION sales.final_weighing_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Final weighing facts are immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER final_weighing_immutable BEFORE UPDATE OR DELETE ON sales.final_weighing
 FOR EACH ROW EXECUTE FUNCTION sales.final_weighing_immutable();
