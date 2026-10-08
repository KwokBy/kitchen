\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA kitchen_migration_test;
SET LOCAL search_path TO kitchen_migration_test;
CREATE TABLE kitchens (id UUID PRIMARY KEY);
CREATE TABLE users (id UUID PRIMARY KEY);
\ir ../../backend/migrations/0005_kitchen_notifications.sql
\ir ../../backend/migrations/0006_plan_reminders.sql
INSERT INTO kitchens VALUES ('00000000-0000-0000-0000-000000000001');
INSERT INTO users VALUES ('00000000-0000-0000-0000-000000000002');
INSERT INTO kitchen_notifications (id, kitchen_id, sender_user_id, recipient_user_id, kind)
SELECT gen_random_uuid(), '00000000-0000-0000-0000-000000000001',
       '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', kind
FROM unnest(ARRAY['menu_ready', 'pick_reminder', 'plan_reminder']) AS kind;
DO $$
BEGIN
  IF (SELECT count(*) FROM kitchen_notifications) <> 3 THEN
    RAISE EXCEPTION 'Expected all supported notification kinds to be accepted';
  END IF;
  BEGIN
    INSERT INTO kitchen_notifications (id, kitchen_id, sender_user_id, recipient_user_id, kind)
    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000000000001',
            '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', 'invalid');
    RAISE EXCEPTION 'Invalid notification kind was accepted';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END $$;
ROLLBACK;
