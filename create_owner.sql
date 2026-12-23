-- Creates (or resets) the owner account for the portfolio admin panel.
-- Run in SQL Developer / SQL*Plus connected as MY_PORTFOLIO, after schema_admin.sql.
-- The password is stored as a salted scrypt hash, not as plain text.

-- 1) Create the owner
INSERT INTO admin_users (username, display_name, email, password_hash, user_role, is_active)
VALUES ('sanogervais', 'Sano Gervais', 'sanogervais@gmail.com',
        '05cf8b40d0ed3df7abff43106d097e02:a59423e537e13e0ba38e143f9039b5b150691260f5a0bb337a4479571083b9930f7e4cd7be174ecb0d5b44d6db5c3cdcee17557853d2474ab1ae706d5994a41e',
        'owner', 1);
COMMIT;

-- 2) Only if the username already exists (ORA-00001), run this instead to reset its
--    password and make sure it is an active owner:
-- UPDATE admin_users
--    SET password_hash = '05cf8b40d0ed3df7abff43106d097e02:a59423e537e13e0ba38e143f9039b5b150691260f5a0bb337a4479571083b9930f7e4cd7be174ecb0d5b44d6db5c3cdcee17557853d2474ab1ae706d5994a41e',
--        user_role = 'owner', is_active = 1
--  WHERE username = 'sanogervais';
-- COMMIT;

-- 3) Check
SELECT id, username, user_role, is_active FROM admin_users;
