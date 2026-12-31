// Applies the restricted application grants after the frozen migrations.
export async function grantRuntime(client, runtimeRole) {
  const role = '"' + runtimeRole.replaceAll('"', '""') + '"';
  await client.query('GRANT USAGE ON SCHEMA finance TO ' + role);
  await client.query('GRANT SELECT,INSERT ON finance.invoice_evidence TO ' + role);
  await client.query('GRANT USAGE ON SCHEMA kernel TO ' + role);
  await client.query('GRANT SELECT,INSERT ON kernel.audit_event,kernel.command_outcome TO ' + role);
  await client.query('GRANT USAGE ON SCHEMA procurement TO ' + role);
  await client.query(
    'GRANT SELECT,INSERT ON procurement.inbound_arrival,procurement.inbound_waybill,procurement.inbound_warehouse_receipt,procurement.inbound_received_unit,inventory.inbound_unit_origin TO ' +
      role,
  );
  await client.query('GRANT SELECT ON procurement.inbound_physical_code_claim TO ' + role);
  await client.query('GRANT SELECT ON procurement.sales_source_specs TO ' + role);
  await client.query(
    'GRANT EXECUTE ON FUNCTION procurement.i2_immutable(),procurement.i2_legacy_identity_guard(),procurement.i2_arrival_complete(),procurement.i2_claim_complete(),inventory.i2_legacy_code_exact(),inventory.i2_origin_complete(),inventory.i2_receiving_stock_matches(uuid,uuid,uuid) TO ' +
      role,
  );
  await client.query(
    'GRANT SELECT,INSERT ON procurement.inbound_catalogue_option,procurement.operational_purchase_order,procurement.operational_purchase_order_line TO ' +
      role,
  );
  await client.query(
    'GRANT EXECUTE ON FUNCTION procurement.po_reference_key_r1_v1(text),procurement.i1_order_complete() TO ' +
      role,
  );

  await client.query(
    'GRANT SELECT,INSERT ON procurement.completed_purchase,procurement.purchase_proforma_sent TO ' +
      role,
  );
  await client.query('GRANT USAGE ON SCHEMA identity TO ' + role);
  await client.query('GRANT SELECT,INSERT,UPDATE ON identity.account,identity.session TO ' + role);
  await client.query('GRANT SELECT,INSERT,UPDATE ON identity.portal_setting TO ' + role);
  await client.query('GRANT SELECT,INSERT,DELETE ON identity.role_grant TO ' + role);
  await client.query('GRANT SELECT,INSERT,DELETE ON identity.operator_station_grant TO ' + role);
  await client.query('GRANT SELECT,INSERT ON identity.security_event TO ' + role);
  await client.query('GRANT USAGE ON SCHEMA shipping TO ' + role);
  await client.query(
    'GRANT SELECT,INSERT,UPDATE ON shipping.package,shipping.shipment,shipping.package_content TO ' +
      role,
  );
  await client.query('GRANT SELECT,INSERT ON shipping.dispatch TO ' + role);
  await client.query('GRANT USAGE ON SCHEMA production TO ' + role);
  await client.query('GRANT SELECT,INSERT ON production.fulfillment_declaration TO ' + role);
  await client.query('GRANT SELECT,INSERT ON production.task_dispatch TO ' + role);
  await client.query('GRANT SELECT,INSERT,UPDATE ON production.station_responsibility TO ' + role);
  await client.query('GRANT SELECT,INSERT,UPDATE ON production.station_catalog TO ' + role);
  await client.query(
    'GRANT SELECT,INSERT ON production.station_instruction,production.station_event TO ' + role,
  );
  await client.query(
    'GRANT SELECT,INSERT,UPDATE ON production.production_order,production.operation,production.allocation TO ' +
      role,
  );
  await client.query(
    'GRANT SELECT,INSERT ON production.source_fact,production.route_snapshot,production.product_batch,inventory.production_origin,sales.make_reference TO ' +
      role,
  );
  await client.query('GRANT SELECT,INSERT,UPDATE ON inventory.production_issue TO ' + role);
  await client.query('GRANT USAGE ON SCHEMA inventory TO ' + role);
  await client.query(
    'GRANT SELECT,INSERT,UPDATE ON inventory.opened_coil,inventory.conversion_instruction TO ' +
      role,
  );
  await client.query(
    'GRANT SELECT,INSERT ON inventory.conversion_fact,inventory.conversion_sheet TO ' + role,
  );
  await client.query(
    'GRANT SELECT,INSERT,UPDATE ON inventory.unit,inventory.balance,inventory.reservation TO ' +
      role,
  );
  await client.query('GRANT SELECT,INSERT ON inventory.ledger TO ' + role);
  await client.query('GRANT SELECT,INSERT,UPDATE ON inventory.reservation_request TO ' + role);
  await client.query('GRANT USAGE ON SCHEMA sales TO ' + role);
  await client.query('GRANT SELECT ON sales.customer TO ' + role);
  await client.query(
    'GRANT INSERT (installation_id, authority_scope, customer_id, display_name, customer_code) ON sales.customer TO ' +
      role,
  );
  await client.query(
    'GRANT SELECT,INSERT,UPDATE ON sales.sales_order,sales.fulfillment_assessment TO ' + role,
  );
  await client.query('GRANT SELECT,INSERT ON sales.order_review TO ' + role);
  await client.query('GRANT SELECT,INSERT ON sales.final_weighing TO ' + role);
  await client.query(
    'GRANT UPDATE(decision,decision_reason,decided_at) ON sales.order_review TO ' + role,
  );
  await client.query('GRANT USAGE ON SCHEMA procurement TO ' + role);
  await client.query('GRANT SELECT,INSERT,UPDATE ON procurement.goods_receipt TO ' + role);
  await client.query('GRANT SELECT,INSERT ON inventory.material_lot TO ' + role);
}
