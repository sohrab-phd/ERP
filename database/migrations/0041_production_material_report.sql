ALTER TABLE production.station_event DROP CONSTRAINT station_event_kind_check;
ALTER TABLE production.station_event DROP CONSTRAINT station_event_check;
ALTER TABLE production.station_event ADD CONSTRAINT station_event_kind_check CHECK (kind IN ('BLOCKED','RESOLVED','RESULT_REPORTED','RESULT'));
ALTER TABLE production.station_event ADD CONSTRAINT station_event_actor_role_check CHECK ((kind='RESOLVED' AND actor_role='ACT-PLAN') OR (kind='RESULT_REPORTED' AND actor_role='ACT-OP') OR (kind='BLOCKED' AND actor_role='ACT-OP') OR (kind='RESULT' AND actor_role IN ('ACT-OP','ACT-PLAN')));
