DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM identity.account GROUP BY installation_id, translate(normalize(btrim(username),NFKC),'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz') COLLATE "C" HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Username normalization collisions detected; resolve before migration';
  END IF;
END $$;
ALTER TABLE identity.account DROP CONSTRAINT account_username_check;
ALTER TABLE identity.account ADD CONSTRAINT account_username_check CHECK (char_length(username) BETWEEN 1 AND 64 AND username=btrim(username) AND username=normalize(username,NFKC));
CREATE UNIQUE INDEX identity_username_normalized_unique ON identity.account (installation_id, (translate(normalize(btrim(username),NFKC),'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz') COLLATE "C"));
