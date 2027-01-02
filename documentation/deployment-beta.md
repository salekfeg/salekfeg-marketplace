# Beta (test) deployment on Railway

Test keys only. No real customers or money.
Addresses: `beta.salekfeg.com` (website) and `api-beta.salekfeg.com` (API). They must share
`salekfeg.com`, or sign-in cookies will not work.

## 1. Database
New Railway project, then add **PostgreSQL**.

## 2. API service (from the GitHub repository, root directory `/`)
- Build: `pnpm install --frozen-lockfile --prod=false && pnpm --filter api exec prisma generate && pnpm --filter api build`
- Pre-deploy: `pnpm --filter api exec prisma migrate deploy`
- Start: `pnpm --filter api start:prod`
- Health check path: `/health`
- Keep exactly one instance, and do not let it sleep (it sends the emails).

Variables (type secrets into Railway only):

| Name | Value |
|---|---|
| NODE_ENV | production |
| DATABASE_URL | reference to the Postgres service |
| WEB_ORIGIN | https://beta.salekfeg.com (no slash at the end) |
| PAYMENT_PROVIDER | stripe |
| STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY | TEST keys |
| STRIPE_WEBHOOK_SECRET, STRIPE_CONNECT_WEBHOOK_SECRET | from step 4 |
| TWO_FACTOR_KEY | a new random key, not your local one |
| RESEND_API_KEY | your key |
| EMAIL_FROM | Salekfeg <noreply@salekfeg.com> (after step 5) |
| CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET | as on your machine |

Add the custom domain `api-beta.salekfeg.com` and create the DNS records Railway shows.

## 3. Website service (same repository, root directory `/`)
- Build: `pnpm install --frozen-lockfile --prod=false && pnpm --filter web build`
- Start: `pnpm --filter web start`
- Variable: `NEXT_PUBLIC_API_URL=https://api-beta.salekfeg.com` (set before building)
- Custom domain `beta.salekfeg.com`

## 4. Stripe webhooks (test mode)
Endpoint on your account, `https://api-beta.salekfeg.com/webhooks/stripe`:
payment_intent.succeeded, payment_intent.payment_failed, payment_intent.canceled,
checkout.session.expired, charge.refunded, charge.dispute.created, charge.dispute.closed,
transfer.created, transfer.reversed

Endpoint for connected accounts, `https://api-beta.salekfeg.com/webhooks/stripe/connect`:
account.updated, payout.failed

Each endpoint has its own signing secret.

## 5. Email
In Resend, verify `salekfeg.com` with the DNS records it shows. Until then only your own
address receives email, so testers cannot confirm their accounts.

## 6. First admin
Sign up on the beta site, confirm your email, then run this on the Railway database:

    INSERT INTO user_roles (id, "userId", role)
    SELECT gen_random_uuid()::text, id, 'ADMIN' FROM users WHERE email = 'you@example.com';

Sign in again and set up two-step sign-in.
