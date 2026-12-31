-- Explicit, immutable manager declaration of Sales-line production fulfillment.
CREATE TABLE production.fulfillment_declaration (
 installation_id uuid NOT NULL,
 authority_scope uuid NOT NULL,
 customer_id uuid NOT NULL,
 sales_order_id uuid NOT NULL,
 item_id uuid NOT NULL,
 order_binding text NOT NULL CHECK(octet_length(order_binding) BETWEEN 1 AND 8192),
 evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object' AND octet_length(evidence::text)<=65536),
 issuer text NOT NULL CHECK(length(issuer)>0),
 subject text NOT NULL CHECK(length(subject)>0),
 declared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(installation_id,authority_scope,sales_order_id,item_id),
 FOREIGN KEY(installation_id,authority_scope,sales_order_id,customer_id)
  REFERENCES sales.sales_order(installation_id,authority_scope,order_id,customer_id)
);
CREATE FUNCTION production.fulfillment_declaration_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Production fulfillment declarations are immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER fulfillment_declaration_immutable BEFORE UPDATE OR DELETE ON production.fulfillment_declaration
 FOR EACH ROW EXECUTE FUNCTION production.fulfillment_declaration_immutable();
