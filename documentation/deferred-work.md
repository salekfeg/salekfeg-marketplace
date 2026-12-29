# Deferred work

Things we deliberately left out. Each one is tied to the phase where it must be dealt with.
Tick an item only after it is built AND tested. Add new items as they come up.

## Business decisions still open

- [ ] How delivery works: does each restaurant deliver, or does the platform arrange it? (Phase 7, the biggest open question)
- [ ] Fees, delivery times, cancellation and refund rules (must be decided before the Help, Terms and How it works pages can be finished)
- [ ] Platform commission rates (Phase 9)
- [ ] Final brand name, and a real logo if wanted (currently the working name "Salekfeg Marketplace" in apps/web/src/config/site.ts)
- [ ] Payment provider: research Stripe Connect or alternatives, confirm eligibility and costs, get the owner's approval BEFORE any real payments (Phases 7, 8 and 11)

## Marketplace data (decided in the slice 1 design, left out on purpose)

- [ ] Restaurant opening hours and delivery details (Phase 7)
- [ ] More than one restaurant per owner, or several managers per restaurant
- [ ] A separate cuisines table, if a plain list of labels stops being enough
- [ ] Search by distance (needs a maps service, Google Maps or Mapbox, and its cost explained first)
- [ ] Real image uploads (Cloudinary or similar, Phase 5). Until then pages show a placeholder.
- [ ] Orders, carts, chef bookings, payments, refunds, payouts, reviews, disputes, availability calendars (Phases 7 to 10)
- [ ] The API must check that a menu item's category belongs to the same restaurant (tested)
- [ ] Demo seed data: local only, clearly labelled, never in production
- [x] Chef service-area filter matches an area label exactly (case-sensitive). Improve it when we have a proper list of areas.
- [ ] Require a verified email before a restaurant application can be created or submitted (needs email verification, Phase 10)
- [ ] Edits to an approved restaurant go live immediately (decided). Consider re-approval when the name or address changes, and review whether a rename should ever change the web address.
- [x] Applications record who reviewed them: the reviewer is the actorId on the audit entries restaurant.approved, restaurant.rejected, restaurant.suspended and restaurant.reinstated. There is no separate column.
- [ ] The reason shown to an owner for a suspension is stored in the field called rejectionReason. Rename it to statusReason when convenient.
- [ ] Email the owner when their application is approved or rejected (Phase 10)
- [ ] Decide what approval should do if the owner's account is suspended
- [ ] Orders (Phase 7) must keep their own copy of each dish's name and price, so deleting or editing a dish never changes or breaks an old order. Dishes are hard-deleted today because no orders exist yet.
- [ ] Menu limits (20 categories, 200 dishes) are checked just before the write, so two simultaneous requests could slip one extra through. Harmless, but tighten if it ever matters.
- [ ] Menu writes check that the restaurant is approved just before the write, not inside it, so a suspension at the same instant could let one last edit through.
- [ ] Menu extras left out for now: drag-and-drop ordering (dishes sort by name), dish photos (with image uploads), bulk import.
- [x] The public restaurant API returns empty categories. The website hides them, but the API should leave them out too.
- [ ] Cover images can only be added after a restaurant is approved. Consider letting owners add one while drafting.
- [ ] Uploaded images are not scanned for harmful content. Consider Cloudinary's moderation add-on before launch.
- [ ] Dish photos and chef photos reuse the same image machinery (a new file-name shape, a new endpoint each).
- [ ] Chef availability is a guide (weekdays, minimum notice, days off), not a lock. The booking flow in Phase 8 must still check the date against it, and chefs still accept each request.
- [ ] Booking request management is built in Phase 8, not Phase 6 (decided).
- [x] Require at least one active package before a chef application can be submitted, once chef packages exist (Phase 6, later task).
- [ ] The availableWeekdays column can be empty (NULL) in the database, a Prisma default for lists. The code treats it as "no days". Consider a NOT NULL change later.
- [ ] Place names are only cleaned when saved or searched. Existing rows saved before this change (there are none yet) would not be cleaned.
- [ ] Email the chef when their application is approved, rejected, suspended or reinstated (Phase 10)
- [ ] Chef review shares its query and reason rules with restaurant review. If the two ever need different rules, split them.
- [x] Require at least one active package before a chef application can be submitted (Task 142).
- [ ] The forms send every field on each save, so audit entries for updates list all the fields. Send only the changed fields so the audit is more precise (restaurants and chefs).
- [ ] Chef packages sort by name. Add drag-and-drop ordering later if chefs ask for it.
- [ ] The "at least one visible package" rule is checked only when submitting. An approved chef can later hide or delete all their packages. Decide whether to block that.
- [ ] The package count and the submit write are separate steps, so a package deleted at the same instant could slip through. Harmless, but tighten if it ever matters.
- [ ] Days off are worked out in UK time (Europe/London). The Phase 8 booking flow must use the same rule, and must also check the weekdays, the minimum notice and the blocked days against the requested date.
- [ ] Past days off are hidden from the list but stay in the database. Add a clean-up if the table ever grows.
- [ ] Days off can be changed in the same states as packages (draft, rejected, approved). Revisit if chefs need to change them while a review is pending.
- [ ] Chef photos are not scanned for harmful content. Consider Cloudinary's moderation add-on before launch (same item as restaurant covers).
- [ ] The portfolio gallery (up to 8 photos, chef_portfolio_images) reuses the same machinery with its own file-name shape. Build after the profile photo is on the website.
- [ ] The confirm request body class is still called ConfirmCoverImageDto, though chef photos use it too. Rename it to ConfirmImageDto when convenient.
- [ ] Gallery cost control: the limit is MAX_PORTFOLIO_IMAGES (8) in image-rules.ts. After a real test month, check Cloudinary credit usage and lower it (for example to 6) if costs bite. Existing photos are never removed by lowering it.
- [ ] The gallery limit is checked just before the write, so two simultaneous confirmations could slip one extra photo through. Harmless, same as the menu limits.
- [ ] Gallery photos have no captions and no reordering yet (they show in the order they were added).
- [ ] When a chef profile is deleted its gallery files stay in Cloudinary. Add a clean-up when profile deletion exists.
- [ ] API messages for chefs still say "home chef" in places. Include them in the "Home visit chef" wording pass.
- [ ] Orders (Phase 7): commission and the service fee start at zero in platform_settings. Decide the real values, and build an admin screen to change them (audited), before real payments.
- [ ] Opening periods cannot run past midnight. A restaurant open until 2am needs two periods (until 24:00, and from 00:00 the next day). Revisit if that is clumsy.
- [ ] The dish allergen column exists but nothing edits it yet. Build editing, show allergens on the menu and at checkout, and confirm the legal requirements with the Food Standards Agency or an adviser.
- [ ] A customer or restaurant with orders cannot be deleted (RESTRICT). When account deletion exists (UK GDPR), orders must be anonymised, not deleted. Clean-up SQL for test data must delete orders first.
- [ ] Order references are random (SF-XXXXXXXX), generated with a retry on the rare clash when orders are created.
- [ ] The service fee is a fixed amount per order. Consider a percentage option later.
- [ ] Opening hours do not know about bank holidays or one-off closures. Add special days later (the "Pause orders" switch covers emergencies).
- [ ] When an admin cancels an order after the restaurant has accepted it, the rules refund it automatically. A "refund or not" decision step, and partial refunds, are for when real payments are added.
- [ ] Customers cannot cancel after the restaurant accepts. They have to contact support, and an admin cancels. Revisit once real orders show what customers need.
- [ ] A restaurant can close while a customer is still filling a cart, so opening hours and the Pause switch must be checked again when the order is placed, not only when the cart is shown.
- [x] Order status moves are not yet applied by any endpoint. They are used by the order APIs in the next tasks.
- [ ] Delivery areas are matched by outward postcode code only (first part, like M1). "M1" covers postcodes starting M1 and not M14. The order task must take the customer's postcode, remove spaces, make it capitals and drop the last three characters to get its first part, then compare it exactly with the list. Real distance search is still on this list.
- [ ] Replacing the opening hours does not check for two browser tabs saving at once. The last save wins. Harmless for now.
- [ ] The rate limit on ordering and opening-hours changes (120 an hour) has no automated test, like the menu limits.
- [ ] Opening hours and ordering settings are for approved restaurants only. A restaurant therefore cannot prepare hours before approval. Revisit if owners ask.
- [ ] A dish cannot be ordered until its allergen information is confirmed (the order API enforces it). Decide whether the public menu should also dim or hide unconfirmed dishes.
- [ ] The allergen list and labels are written twice: in the API (common/allergens.ts) and, soon, in the website. Move them into one shared package when the mobile app starts.
- [ ] Existing dishes all start as "not confirmed". Restaurants must tick through their menu once.
- [ ] Editing a dish's name or description does not clear its allergen confirmation. A change to the ingredients should prompt the restaurant to re-confirm. Consider clearing the confirmation when the description changes, or a periodic "please re-confirm your allergens" reminder.
- [ ] Allergen audit entries log the codes on purpose (legal weight). This is the one exception to the "field names only" audit rule, and it should be noted in the privacy and audit policy.
- [ ] Setting allergens one dish at a time is slow for a big menu. Consider a "confirm several dishes" screen on the website (not a blanket "none for everything" button, which would be unsafe).
- [ ] The application form accepts any postcode and address (a test restaurant was saved with a Nigerian address and the postcode 23234). Validate UK postcodes on the restaurant application, using the same parser as delivery (orders/uk-postcode.ts).
- [ ] UK postcodes are checked for format only (uk-postcode.ts), not for existence. The special postcode GIR 0AA is not accepted. Check whether Channel Islands and Isle of Man postcodes (JE, GY, IM) should be accepted for delivery.
- [ ] Order estimates: the estimated ready time is counted from when the order is placed, not from when the restaurant accepts it, and delivery travel time is not included. Revisit after real orders.
- [ ] Customer messages for refused orders are written in order-builder.ts. They may need review for tone, and translation later.
- [ ] Allergen labels are long for some allergens (for example tree nuts, with examples). Consider short labels on dish lines and keep the long ones in the editor and the checkout detail.
- [x] There is no maximum for a whole order. A dish can cost up to 10,000 pounds and a cart holds up to 600 items, so a single order could be absurdly large. Add a maximum order total (suggested: 500 pounds) in the order rules, and tell the customer clearly when they go over it.
- [ ] The payment simulator keeps payments in memory, so a restart forgets them (and a refund of a payment made before the restart reports "not found"). Fine for development. A real provider keeps its own records.
- [ ] Real payments (before launch): research and choose a provider with the owner, build its adapter behind the same PaymentProvider interface, collect card details in the provider's own fields (never on our server), handle webhooks (payment confirmed or failed after a delay), partial refunds, disputes, and payouts to restaurants. The simulator must stay impossible to run in production (chooseProvider).
- [ ] An order's payment can succeed at the provider while our database save fails (or the other way round). The order service must handle this, and a clean-up job should find payments with no order. This is designed in Task 161.
- [ ] The customer's phone comes from their account. Customers without one cannot order. The website must show them where to add it, and the account page needs a way to edit the phone number (it may not exist yet).
- [ ] The maximum order total (500 pounds, fees included) lives in order-builder.ts as MAX_ORDER_TOTAL_IN_PENCE. The website must show the same limit in the cart so customers are not surprised at checkout.
- [ ] The simulator warns in the log every time the API starts. Before launch, set PAYMENT_PROVIDER to a real provider and confirm the log no longer mentions the simulator.

- [x] LAUNCH BLOCKER for checkout: POST /orders has no protection against a repeated submit (double click, retry after a timeout). Each request makes a new order reference, so it charges again. Needs a key sent by the browser and stored unique on the order.
- [ ] An order whose payment outcome is unknown stays PENDING_PAYMENT. The timer task must check these.

- [ ] The checkout page must make a new checkoutKey (crypto.randomUUID) when the cart changes or a payment is declined, and reuse it only when resending the same attempt.

- [ ] The order timer runs inside the API process (every 30 seconds) and stops when the API stops. Move it to a job queue if the host sleeps idle services or runs several copies.

- [ ] Chef bookings stop at AWAITING_PAYMENT. Payment, hold-and-release, disputes and paid-booking cancellation rules need a provider decision and legal advice first. Website booking pages are still to build.

- [ ] Stripe webhooks: restaurant account changes arrive from Stripe as "thin" Accounts v2 events on a separate event destination. We handle the older `account.updated` event and the status refresh button, but not the v2 events yet.
- [ ] Orders still "Waiting for payment" have no Resume payment button in My orders. The customer can start again from the restaurant page, which reuses the same checkout.
- [x] Transfers, payout approval and customer delivery confirmation (Stripe phase 4).
- [x] Payments admin dashboard with totals, and a "Continue to payment" button for unpaid orders (Stripe phase 5).
- [ ] The payments overview has no export (CSV) and no per-restaurant breakdown yet.
- [ ] Payout approval is allowed for any administrator. A separate "payout approver" role could be added so that not every administrator can send money.
- [ ] Refunding an order AFTER the restaurant has been paid needs a transfer reversal (Stripe phase 6). Today the admin cancel only works before an order is completed.
- [ ] Partial refunds from our own screens, transfer reversals and dispute handling beyond recording them (Stripe phase 6).

## Security and accounts

- [ ] Email verification and password reset (Phase 10, needs the email service)
- [x] A safe way to create the first administrator: a script run on the owner's own machine (moved earlier to the start of Phase 5, because restaurant approval needs an admin)
- [ ] Audit logging of sensitive actions (moved earlier to the start of Phase 5, because approvals are sensitive actions)
- [ ] Two-factor login for administrators (before launch)
- [ ] "Log out of all devices", and ending all sessions when a user is suspended (the service method exists, nothing calls it yet)
- [ ] Rate-limit counters currently live in the API's memory. They reset on restart and are not shared between servers (move to Redis, Phase 10 or 11)
- [ ] Behind a hosting proxy every visitor can look like one IP address, so the proxy setting must be configured (Phase 11)
- [ ] Re-tune the Argon2id password settings on the real server (Phase 11)
- [ ] How the future mobile app receives its session token (decide when we reach the mobile app)
- [ ] Make the audit log append-only at the database level too (block UPDATE and DELETE on audit_logs for the API's database user). Today it is append-only only because the API has no code that edits it.
- [ ] The admin script only creates NEW accounts. It does not promote existing ones (decided: admins use a separate account). Before launch, run it against the real database with a different password, and add two-factor login for admins.
- [ ] Email-based "forgot password" for everyone (Phase 10). Until then admins use the reset script, and customers have no reset.
- [ ] Point create-admin.ts at the shared prompt.ts helper (it still has its own copy of the keyboard code)
- [ ] Rotate the Cloudinary API secret before launch, and at once if it was ever pasted into a chat, a file or a screenshot. Use separate Cloudinary accounts (or at least separate credentials) for development and production.
- [ ] Image rules: who owns the copyright in uploaded photos (a line in the real Terms), a way to report or remove an inappropriate image, and a cleanup for uploads that were never confirmed.
- [ ] LAUNCH BLOCKER, before any real home visit chef is approved: identity verification through a specialist provider (document check, live selfie, duplicate-face detection). We store only the result (verified, when, provider reference), never ID images or numbers. Admin approval requires it, and the public page shows only an "ID verified" badge. Compare providers first (UK coverage, duplicate detection, retention, data location, price).

## Website

- [ ] Logged-in users visiting /login or /signup should be redirected away from them
- [x] Login returns people to the page they were on, using a safe "next" path (Task 125)
- [ ] Automated tests for the website (it only has lint and build checks so far)
- [ ] Colour contrast check with a real tool, and an accessibility review
- [ ] Optional dark mode (removed for now, so everything uses the brand palette)
- [ ] Real food photography, only with images we have the rights to use
- [ ] Homepage still has its own copy of the numbered steps. Point it at the shared Steps component.
- [ ] Contact form (needs the email service, Phase 10)
- [ ] Review the homepage, About and Help wording (all placeholder copy)
- [ ] Server-side listing requests all reach the API from the website server's single IP address, so all visitors share the API's 100-requests-per-minute limit. Fix before launch (caching with "use cache", or forwarding the visitor's IP and setting the proxy trust).
- [ ] Per-restaurant and per-chef page titles and search-engine metadata (the detail pages use a fixed title for now)
- [ ] Show real photos: needs the image service and the allowed image addresses in the website's Next.js config
- [x] Missing restaurant page: checked. Streamed pages answer 200 but Next.js adds a noindex tag, as its docs describe. Not a problem. A crawler may get a true 404 (not verified locally).
- [x] Sign up entry point for home chefs ("Join as a home chef"). The customer and restaurant entry points exist (Task 125). Add the chef one when chef applications exist.
- [x] Add "Other African" and "Other Caribbean" to the cuisine list (apps/web/src/config/listings.ts) so it matches the homepage
- [ ] The admin review page is minimal: four status tabs, no search, no drafts. It grows into the full dashboard in Phase 9, with an Admin link in the header for administrators.
- [ ] Approval grants the restaurant owner role and suspension does not remove it (intended for now). Review this when the owner dashboard depends on the role.
- [ ] Automated tests for the website, including the price conversion in lib/price.ts (checked by hand with a Node script for now)
- [x] After approval the owner's role only appears after logging in again (the session holds the roles it was created with). Consider refreshing roles on each request.
- [ ] Cover images show on restaurants only. Chef photos and dish photos reuse the same components (ListingImage, the upload section) with their own endpoints.
- [ ] The Cloudinary cloud name is written into next.config.ts and the image address check (lib/image.ts). Move it into a setting before launch, with separate development and production clouds.
- [ ] Image upload has no progress bar and no drag and drop. Add if owners ask for it.
- [ ] Images are shown with "unoptimized" because Cloudinary already resizes them. Revisit if we ever serve images from somewhere else.
- [ ] The admin restaurant and chef review components (admin-restaurants.tsx and admin-chefs.tsx) are near copies. Merge them into one generic list component.
- [ ] The food safety declaration wording on the chef form is placeholder text. It needs review by a qualified adviser (see the Legal section).
- [ ] The chef dashboard only has the application so far. Packages, days off, profile photo and portfolio come next.
- [ ] Add an Administration link to the header for administrators.
- [ ] The menu editor and the chef packages section share the same price-form pattern and notices. Consider one shared component.
- [ ] The days off date picker is the browser's own, so its look varies between browsers and phones. Replace it with a calendar component if it feels clumsy.
- [ ] The chef dashboard is getting long (application, packages, days off, soon a photo). Consider tabs or separate pages.
- [ ] RestaurantImage still has its own copy of the upload code. Switch it to the shared ImageUploadSection (about 15 lines) when we next have an approved restaurant to test it with, then delete the duplicate.
- [ ] Chef photos are shown in a wide (16:9) frame, which can crop faces. Consider a square or portrait frame for chef photos.
- [ ] Photos can only be added once a chef profile is saved as a draft. Consider showing the photo section earlier.
- [ ] Wording: the product is now called "Home visit chefs". The public pages use it. A pass is still needed over the dashboard, the admin pages, the Account page, error messages and the Terms and Privacy drafts.
- [ ] Cloudinary shows uploads under "Assets", not in per-chef folders, because the account uses dynamic folders. Set asset_folder in the signed upload if a tidy Media Library matters.
- [ ] The public chef page does not show specific days off. The Phase 8 booking request checks them.
- [ ] The crop window has no pinch-to-zoom (the slider and buttons cover phones), no rotation, and cannot re-crop a saved photo (choose the file again). Add if chefs ask.
- [ ] The crop window and the position maths have no automated tests (the maths is checked with a Node script). Add browser tests when the website gets a test runner.
- [ ] Restaurant covers still upload without cropping. A 16:9 crop could reuse the crop window.
- [ ] iPhone HEIC photos usually reach the browser already converted to JPEG, but if one does not, the message asks the chef to convert it.
- [ ] The gallery adds one photo at a time. Let chefs choose several at once and upload them one after another.
- [ ] The web gallery limit (MAX_PHOTOS = 8 in chef-portfolio.tsx) is a copy of the API's MAX_PORTFOLIO_IMAGES. If the API limit changes, change both, or have the API send the limit.
- [ ] Gallery photos are always re-saved as JPEG at 1600 px, so transparent PNGs get a white background. Fine for food photos.
- [ ] The chef dashboard is now long (application, photo, packages, days off, gallery). Split it into tabs or pages.
- [ ] The gallery viewer has no swipe gestures, no pinch zoom and does not preload the next photo. Add if visitors ask.
- [ ] Gallery thumbnails are square crops chosen by Cloudinary ("g_auto"). Consider showing photos uncropped, for dishes with unusual shapes.
- [ ] Gallery photos have no captions or alt text of their own. Add a short caption field if chefs want it.
- [ ] Public menu allergen display, the checkout allergen panel, the order confirmation and the restaurant order slip are still to build (Task 158 onwards). Food sold online must show allergen information before the purchase is completed and again at delivery.
- [ ] The menu editor confirms allergens one dish at a time, with no "copy these allergens to another dish" shortcut. Add one if owners find it slow (never a blanket "none for everything" button).
- [ ] The public menu has no allergen filter ("hide dishes containing peanuts"). A filter must only ever hide dishes whose allergens are confirmed, and must never imply a dish is safe. Consider it carefully, because a wrong "safe" is dangerous.
- [ ] Allergen information on the public page must never be stale. The page fetches fresh data on every visit (checked in the Task 158 production test). If caching is ever added to restaurant pages, allergens must be excluded or refreshed immediately.
- [ ] The "Online ordering is not available yet" line on the restaurant page is removed when ordering goes live.

## Legal

- [ ] Terms and conditions and Privacy policy: the pages are outlines only. A qualified UK legal professional must write or review them (UK GDPR, consumer rights, marketplace terms) before launch.
- [ ] Home chef food safety: UK rules for cooking at someone's home (registering with the local council, food hygiene training, insurance) need confirming with a qualified adviser. The application starts with a declaration checkbox only. Decide whether chefs should upload evidence, and what the Terms say.
- [ ] Identity checks involve biometric data: complete a data protection impact assessment, settle the lawful basis and explicit consent, agree the provider contract (controller or processor, retention, no model training on our users' data), update Terms and Privacy, and ask whether ICO registration applies. Take UK professional advice.
- [ ] Allergens (UK food law): the allergen list in common/allergens.ts must be checked against the Food Standards Agency's own list and kept up to date. Food sold online must show allergen information before the purchase is completed and again when the food is delivered, so checkout, the order confirmation, the customer's order page and the restaurant's order slip must all show it. A blanket "may contain any allergen" notice is not allowed. A Trading Standards or environmental health officer at the local council can confirm the exact obligations.
- [ ] Restaurants must register as a food business with their local council. Ask applicants to confirm this at application (and decide what home visit chefs need), with professional advice.
- [x] The allergen list in common/allergens.ts (and lib/allergens.ts on the website) was checked against the Food Standards Agency's list by the owner on 2026-12-12. Re-check whenever the law or the FSA's list changes.

## Code tidy-up

- [ ] Move the older API test files onto the shared configureApp setup
- [ ] apps/web/AGENTS.md is regenerated by "next dev". Decide whether to commit it or ignore it.
- [ ] "shadcn" is listed as a runtime dependency of the website. Check whether it should be a dev dependency.
- [ ] Prisma 8 is in release-candidate stage and pnpm has a newer version. We stay on the pinned versions until a stable upgrade is planned.
- [ ] The two Cloudinary check scripts each contain their own copy of the test PNG builder. Move it into one shared file.
- [ ] A script that finds and deletes Cloudinary files under chefs/ and restaurants/ that no database row points to. Test clean-ups keep leaving orphan files when a profile is deleted with photos still attached.
- [ ] Any unit test that imports a class using @Type (class-transformer) needs `import 'reflect-metadata';` as its FIRST line, or it fails with "Reflect.getMetadata is not a function". The real app and the end-to-end tests load it automatically. Consider a vitest setup file that loads it for every test.

## Phase 11 deployment checklist

- [ ] Website and API on sibling subdomains of one domain (for example www and api), or login cookies will be blocked
- [ ] Compare Vercel, Render and Supabase: current prices, free-tier limits, regions. Check before quoting any number.
- [ ] Set production environment variables. Never commit real secrets.
- [ ] If the Render API key was ever pasted into a chat, file or screenshot, revoke it and create a new one
- [ ] Real end-to-end test of every workflow, role restriction, payment and booking status rule
  