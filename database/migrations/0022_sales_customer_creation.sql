ALTER TABLE sales.customer
  ADD COLUMN customer_code text CHECK (customer_code ~ '^[A-Z0-9][A-Z0-9._-]{0,31}$'),
  ADD CONSTRAINT sales_customer_code_unique UNIQUE (installation_id, authority_scope, customer_code);
