ALTER TABLE sales.sales_order
  DROP CONSTRAINT sales_order_items_check,
  ADD CONSTRAINT sales_order_items_check CHECK (
    jsonb_typeof(items) = 'array'
    AND jsonb_array_length(items) BETWEEN 1 AND 8
    AND octet_length(items::text) <= 131072
  );
