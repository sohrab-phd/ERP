DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM identity.account WHERE username COLLATE "C" !~ '^[A-Za-z0-9._()*-]{1,64}$') THEN
    RAISE EXCEPTION 'Existing usernames conflict with approved ASCII policy';
  END IF;
END $$;
ALTER TABLE identity.account ADD CONSTRAINT account_username_ascii_check
  CHECK (username COLLATE "C" ~ '^[A-Za-z0-9._()*-]{1,64}$');
