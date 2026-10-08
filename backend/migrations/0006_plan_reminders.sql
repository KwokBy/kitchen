ALTER TABLE kitchen_notifications
    DROP CONSTRAINT kitchen_notifications_kind_check;

ALTER TABLE kitchen_notifications
    ADD CONSTRAINT kitchen_notifications_kind_check
    CHECK (kind IN ('menu_ready', 'pick_reminder', 'plan_reminder'));
