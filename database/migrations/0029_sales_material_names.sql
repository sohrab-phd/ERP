-- Extend the existing Procurement-owned physical material projection for Sales.
-- Names are immutable receiving evidence; no supplier or commercial data is exposed.
CREATE OR REPLACE VIEW procurement.sales_source_specs WITH (security_invoker = true) AS
SELECT installation_id, authority_scope, arrival_id, received_unit_id,
 actual->>'widthM' AS width_m,
 actual->>'thicknessMm' AS thickness_mm,
 actual->>'lengthM' AS length_m,
 actual->'qualityGrade'->>'label' AS grade,
 actual->'color'->>'label' AS color,
 actual->'materialType'->>'label' AS material_name
FROM procurement.inbound_received_unit;
