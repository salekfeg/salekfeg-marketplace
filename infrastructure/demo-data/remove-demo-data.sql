-- Removes everything that insert-demo-data.sql created. Nothing else is touched.
-- Menus, categories and packages are removed along with their restaurant or chef.

BEGIN;

DELETE FROM restaurants WHERE "ownerId" IN (SELECT id FROM users WHERE email LIKE 'demo-%@example.invalid');
DELETE FROM chef_profiles WHERE "userId" IN (SELECT id FROM users WHERE email LIKE 'demo-%@example.invalid');
DELETE FROM users WHERE email LIKE 'demo-%@example.invalid';

COMMIT;

SELECT
  (SELECT count(*) FROM users WHERE email LIKE 'demo-%@example.invalid') AS demo_users,
  (SELECT count(*) FROM restaurants) AS restaurants,
  (SELECT count(*) FROM menu_items) AS menu_items,
  (SELECT count(*) FROM chef_profiles) AS chef_profiles,
  (SELECT count(*) FROM users) AS users_total;