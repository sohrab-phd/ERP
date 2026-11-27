CREATE TABLE identity.operator_station_grant (
 installation_id uuid NOT NULL,
 authority_scope_id uuid NOT NULL,
 account_id uuid NOT NULL,
 station_key text NOT NULL CHECK (station_key IN ('HEAVY_ROLL_OPENER','LIGHT_ROLL_HOT','LIGHT_ROLL_COLD_GALVANIZED','GUILLOTINE_6M','GUILLOTINE_3M','GUILLOTINE_2M','GUILLOTINE_1M','ANGLE_SHEAR','PUNCH','PLASMA')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (installation_id,authority_scope_id,account_id,station_key),
 FOREIGN KEY (installation_id,account_id) REFERENCES identity.account(installation_id,account_id)
);
