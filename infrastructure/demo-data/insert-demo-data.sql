-- DEMO DATA FOR LOCAL DEVELOPMENT ONLY.
-- Never run this against a real or production database.
-- Every record it creates has an email ending in @example.invalid and a name ending in "(demo)".
-- It is safe to run more than once: it removes the old demo records first.

BEGIN;

DELETE FROM restaurants WHERE "ownerId" IN (SELECT id FROM users WHERE email LIKE 'demo-%@example.invalid');
DELETE FROM chef_profiles WHERE "userId" IN (SELECT id FROM users WHERE email LIKE 'demo-%@example.invalid');
DELETE FROM users WHERE email LIKE 'demo-%@example.invalid';

-- The people who own the demo records. The password hash is fake, so nobody can log in as them.
INSERT INTO users (id, email, "passwordHash", "firstName", "lastName", "updatedAt")
SELECT gen_random_uuid()::text, v.email, 'not-a-real-hash', 'Demo', 'Account', now()
FROM (VALUES
  ('demo-owner-sample@example.invalid'),
  ('demo-owner-jerk@example.invalid'),
  ('demo-owner-draft@example.invalid'),
  ('demo-owner-rejected@example.invalid'),
  ('demo-chef-sample@example.invalid'),
  ('demo-chef-ghana@example.invalid'),
  ('demo-chef-pending@example.invalid')
) AS v(email);

INSERT INTO users (id, email, "passwordHash", "firstName", "lastName", "updatedAt")
SELECT gen_random_uuid()::text, 'demo-owner-filler-' || lpad(n::text, 2, '0') || '@example.invalid', 'not-a-real-hash', 'Demo', 'Account', now()
FROM generate_series(1, 12) AS n;

-- Restaurants: two approved, one draft, one rejected.
INSERT INTO restaurants (id, "ownerId", name, slug, description, cuisines, city, "addressLine", postcode, status, "rejectionReason", "updatedAt")
SELECT gen_random_uuid()::text, u.id, v.name, v.slug, v.description, v.cuisines, v.city, v.address, v.postcode, v.status::"ListingStatus", v.reason, now()
FROM (VALUES
  ('demo-owner-sample@example.invalid', 'Sample Kitchen (demo)', 'sample-kitchen-demo', 'DEMO DATA. Not a real restaurant. Smoky jollof, soups and more.', ARRAY['Nigerian'], 'Manchester', '1 Demo Street', 'M1 1AA', 'APPROVED', NULL),
  ('demo-owner-jerk@example.invalid', 'Sample Jerk House (demo)', 'sample-jerk-house-demo', 'DEMO DATA. Not a real restaurant. Jerk chicken and rice and peas.', ARRAY['Jamaican'], 'London', '2 Demo Road', 'E1 1AA', 'APPROVED', NULL),
  ('demo-owner-draft@example.invalid', 'Draft Kitchen (demo)', 'draft-kitchen-demo', 'DEMO DATA. Must stay hidden.', ARRAY['Nigerian'], 'Manchester', NULL, NULL, 'DRAFT', NULL),
  ('demo-owner-rejected@example.invalid', 'Rejected Kitchen (demo)', 'rejected-kitchen-demo', 'DEMO DATA. Must stay hidden.', ARRAY['Ghanaian'], 'London', NULL, NULL, 'REJECTED', 'Demo rejection reason that must never be shown')
) AS v(email, name, slug, description, cuisines, city, address, postcode, status, reason)
JOIN users u ON u.email = v.email;

-- Twelve filler restaurants, so there are enough for two pages of results.
INSERT INTO restaurants (id, "ownerId", name, slug, description, cuisines, city, status, "updatedAt")
SELECT gen_random_uuid()::text, u.id,
  'Demo Filler ' || lpad(n::text, 2, '0') || ' (demo)',
  'demo-filler-' || lpad(n::text, 2, '0'),
  'DEMO DATA. Filler restaurant for testing paging.',
  ARRAY[(ARRAY['Nigerian', 'Ghanaian', 'Jamaican'])[1 + n % 3]],
  (ARRAY['Manchester', 'London', 'Birmingham'])[1 + n % 3],
  'APPROVED'::"ListingStatus",
  now()
FROM generate_series(1, 12) AS n
JOIN users u ON u.email = 'demo-owner-filler-' || lpad(n::text, 2, '0') || '@example.invalid';

-- A menu for Sample Kitchen: three categories, one of them empty.
INSERT INTO menu_categories (id, "restaurantId", name, "sortOrder", "updatedAt")
SELECT gen_random_uuid()::text, r.id, v.name, v.sort, now()
FROM restaurants r
CROSS JOIN (VALUES ('Rice dishes (demo)', 0), ('Soups (demo)', 1), ('Empty category (demo)', 2)) AS v(name, sort)
WHERE r.slug = 'sample-kitchen-demo';

INSERT INTO menu_items (id, "restaurantId", "categoryId", name, description, "priceInPence", availability, "sortOrder", "updatedAt")
SELECT gen_random_uuid()::text, c."restaurantId", c.id, v.name, v.description, v.price, v.availability::"MenuItemAvailability", v.sort, now()
FROM menu_categories c
JOIN restaurants r ON r.id = c."restaurantId" AND r.slug = 'sample-kitchen-demo'
JOIN (VALUES
  ('Rice dishes (demo)', 'Demo jollof rice', 'DEMO. Smoky party-style rice.', 850, 'AVAILABLE', 0),
  ('Rice dishes (demo)', 'Demo fried rice', 'DEMO. Sold out today.', 900, 'SOLD_OUT', 1),
  ('Rice dishes (demo)', 'Demo hidden dish', 'DEMO. Must never be shown.', 100, 'UNAVAILABLE', 2),
  ('Soups (demo)', 'Demo egusi soup', 'DEMO. Served with a swallow of your choice.', 1200, 'AVAILABLE', 0)
) AS v(category, name, description, price, availability, sort) ON v.category = c.name;

-- Chefs (used by the chef pages, which come next): two approved, one pending.
INSERT INTO chef_profiles (id, "userId", "displayName", slug, bio, "yearsOfExperience", specialities, cuisines, "serviceAreas", status, "updatedAt")
SELECT gen_random_uuid()::text, u.id, v.name, v.slug, v.bio, v.years, v.specialities, v.cuisines, v.areas, v.status::"ListingStatus", now()
FROM (VALUES
  ('demo-chef-sample@example.invalid', 'Sample Chef (demo)', 'sample-chef-demo', 'DEMO DATA. Not a real chef.', 8, ARRAY['Suya', 'Jollof'], ARRAY['Nigerian'], ARRAY['Manchester', 'Salford'], 'APPROVED'),
  ('demo-chef-ghana@example.invalid', 'Ghana Chef (demo)', 'ghana-chef-demo', 'DEMO DATA. Not a real chef.', 5, ARRAY['Waakye'], ARRAY['Ghanaian'], ARRAY['London'], 'APPROVED'),
  ('demo-chef-pending@example.invalid', 'Pending Chef (demo)', 'pending-chef-demo', 'DEMO DATA. Must stay hidden.', NULL, ARRAY[]::text[], ARRAY['Nigerian'], ARRAY['Manchester'], 'PENDING_APPROVAL')
) AS v(email, name, slug, bio, years, specialities, cuisines, areas, status)
JOIN users u ON u.email = v.email;

INSERT INTO chef_packages (id, "chefProfileId", name, description, "indicativePriceInPence", "isActive", "sortOrder", "updatedAt")
SELECT gen_random_uuid()::text, p.id, v.name, v.description, v.price, v.active, v.sort, now()
FROM chef_profiles p
CROSS JOIN (VALUES
  ('Demo dinner party', 'DEMO. Up to 10 guests.', 25000, true, 0),
  ('Demo old package', 'DEMO. Must never be shown.', 100, false, 1)
) AS v(name, description, price, active, sort)
WHERE p.slug = 'sample-chef-demo';

COMMIT;

SELECT status, count(*) AS restaurants FROM restaurants GROUP BY status ORDER BY status;
SELECT status, count(*) AS chefs FROM chef_profiles GROUP BY status ORDER BY status;