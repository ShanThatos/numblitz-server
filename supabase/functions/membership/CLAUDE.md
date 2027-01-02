# The membership

`supabase/functions/membership` takes the monthly payment through Stripe or Apple, and gives free access. **Nobody can pay until the owner says yes.** The switches are in `private.membership_switch`, which no Edge Function can change: the migration `add_memberships` in `numblitz-app` explains them. Prices, who gets free access, grace days and refunds are in the project's notes (the subjects "membership" and "apple-purchases"): read them first.

- Deploy it with `verify_jwt` off, because Stripe and the hourly job `membership-chores` send no key. It imports files of `contest` and `problems`, so deploy it after changing `contest/rest.ts`, `contest/http.ts` or `problems/retry.ts`.
- **What Stripe, Apple or the app says is only a hint**: we ask Stripe or Apple itself before we change anything.
- `STRIPE_SECRET_KEY` is a function secret that only the owner enters. With a test key no money moves, and only the `testers` can pay. With a real key only the switch lets people pay.
- The function makes the price, the page to cancel and the webhook at Stripe by itself, once for each key. The webhook's secret is in the private table `stripe_setup`. `membership-chores` makes a new one when Stripe has turned it off, or when `EVENTS` or `VERSION` in `stripe.ts` changed.
- `apple.ts` needs the function secrets `APPLE_PURCHASES_ISSUER`, `APPLE_PURCHASES_KEY_ID` and `APPLE_PURCHASES_PRIVATE_KEY`, from an in-app purchase key in App Store Connect. Apple's messages go to `/membership/apple/notice` (version 2), which is entered there too. Purchases are in the table `apple_purchases`. Only the buyer can end a payment at Apple.
- Free access is a row in `membership_gifts` (by email, also before there is an account) or a code in `access_codes`. Codes must be random, and never in git.
- Another plan is one more line in `PLANS`. Changing the price keeps the old one for those who pay already.
