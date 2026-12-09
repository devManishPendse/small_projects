-- Clean up users (contains deliberate mistakes to show the bug hints)
SELECT * FROM users, orders WHERE users.deleted_at = NULL;

UPDATE users SET active = 0;

DELETE FROM sessions;
