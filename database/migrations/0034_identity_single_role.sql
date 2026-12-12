DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM identity.role_grant GROUP BY installation_id, account_id HAVING count(DISTINCT actor_role)>1) THEN
    RAISE EXCEPTION 'Existing accounts have multiple roles';
  END IF;
END $$;
ALTER TABLE identity.account ADD COLUMN assigned_role text;
UPDATE identity.account a SET assigned_role = g.actor_role FROM
  (SELECT DISTINCT installation_id, account_id, actor_role FROM identity.role_grant) g
  WHERE a.installation_id=g.installation_id AND a.account_id=g.account_id;
ALTER TABLE identity.account ADD CONSTRAINT account_assigned_role_unique UNIQUE (installation_id, account_id, assigned_role);
ALTER TABLE identity.role_grant ADD CONSTRAINT role_grant_single_role_fk FOREIGN KEY
  (installation_id, account_id, actor_role) REFERENCES identity.account (installation_id, account_id, assigned_role);
CREATE FUNCTION identity.set_assigned_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE identity.account SET assigned_role=NEW.actor_role WHERE installation_id=NEW.installation_id AND account_id=NEW.account_id AND (assigned_role IS NULL OR assigned_role=NEW.actor_role);
  IF NOT FOUND THEN RAISE EXCEPTION 'Account already has a different role' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER role_grant_set_assigned BEFORE INSERT ON identity.role_grant FOR EACH ROW EXECUTE FUNCTION identity.set_assigned_role();
CREATE FUNCTION identity.lock_assigned_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM identity.account WHERE installation_id=OLD.installation_id AND account_id=OLD.account_id FOR UPDATE;
  RETURN OLD;
END $$;
CREATE TRIGGER role_grant_lock_assigned BEFORE DELETE ON identity.role_grant FOR EACH ROW EXECUTE FUNCTION identity.lock_assigned_role();
CREATE FUNCTION identity.clear_assigned_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE identity.account SET assigned_role=NULL WHERE installation_id=OLD.installation_id AND account_id=OLD.account_id AND assigned_role=OLD.actor_role AND NOT EXISTS (SELECT 1 FROM identity.role_grant WHERE installation_id=OLD.installation_id AND account_id=OLD.account_id);
  RETURN OLD;
END $$;
CREATE TRIGGER role_grant_clear_assigned AFTER DELETE ON identity.role_grant FOR EACH ROW EXECUTE FUNCTION identity.clear_assigned_role();
