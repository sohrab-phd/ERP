DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM identity.role_grant WHERE actor_role='ACT-CUST') THEN
    RAISE EXCEPTION 'Existing customer-role accounts require Owner decision before staff migration';
  END IF;
END $$;
CREATE TEMP TABLE staff_grants_migration AS
SELECT installation_id,account_id,authority_scope_id,actor_role,bool_or(production_disposition) production_disposition
FROM identity.role_grant GROUP BY installation_id,account_id,authority_scope_id,actor_role;
UPDATE identity.session s SET revoked_at=clock_timestamp()
WHERE revoked_at IS NULL AND EXISTS (SELECT 1 FROM identity.role_grant g WHERE g.installation_id=s.installation_id AND g.account_id=s.account_id AND g.customer_scope<>'');
DELETE FROM identity.role_grant;
INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope,production_disposition)
SELECT installation_id,account_id,authority_scope_id,actor_role,'',production_disposition FROM staff_grants_migration;
ALTER TABLE identity.role_grant ADD CONSTRAINT role_grant_staff_organization_check CHECK(actor_role<>'ACT-CUST' AND customer_scope='');
DROP TABLE staff_grants_migration;
