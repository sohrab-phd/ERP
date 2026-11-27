-- Procurement publishes only the immutable physical specs needed for material matching.
-- The Inventory reader must constrain these rows to its scoped unit/origin candidates.
CREATE VIEW procurement.sales_source_specs WITH (security_invoker = true) AS
SELECT installation_id, authority_scope, arrival_id, received_unit_id,
 actual->>'widthM' AS width_m,
 actual->>'thicknessMm' AS thickness_mm,
 actual->>'lengthM' AS length_m,
 actual->'qualityGrade'->>'label' AS grade,
 actual->'color'->>'label' AS color
FROM procurement.inbound_received_unit;
