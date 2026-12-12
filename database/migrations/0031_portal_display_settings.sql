CREATE TABLE identity.portal_setting (
  installation_id uuid PRIMARY KEY,
  supervision_page_size smallint NOT NULL CHECK (supervision_page_size IN (10,20,30,50)),
  updated_by_person uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE identity.security_event DROP CONSTRAINT security_event_kind_check;
ALTER TABLE identity.security_event ADD CONSTRAINT security_event_kind_check CHECK(kind IN ('LOGIN_ACCEPTED','LOGIN_DENIED','LOGOUT','SESSION_REVOKED','ACCOUNT_CREATED','ACCOUNT_DISABLED','GRANT_CHANGED','PASSWORD_CHANGED','ACCOUNT_UPDATED','ACCOUNT_STATE_CHANGED','PASSWORD_RESET','PASSWORD_CHANGE_REQUIRED','ACCOUNT_ACTIVATION_REQUESTED','PASSWORD_RECOVERY_REQUESTED','APPLICATION_SETTINGS_CHANGED'));
