# The membership

`supabase/functions/membership` takes $10 a month for one student through Stripe, and gives free access. **Nobody can pay until the owner says yes.** The switches are in `private.membership_switch`, which no Edge Function can change. The migration `add_memberships` in `numblitz-app` explains them.

- Deploy it with `verify_jwt` off, because Stripe and the hourly job `membership-chores` send no key. It imports files of `contest` and `problems`, so deploy it after changing `contest/rest.ts`, `contest/http.ts` or `problems/retry.ts`.
- `STRIPE_SECRET_KEY` is a function secret. Only the owner enters it. With a test key no money moves, and only the `testers` can pay. With a real key only the switch lets people pay. The function makes the price, the page to cancel and the webhook at Stripe by itself, once for each key.
- What Stripe sends must have its signature, and is still only a hint: we ask Stripe itself before we change anything. The function makes the webhook by itself and keeps its secret in the private table `stripe_setup`. `membership-chores` makes a new one when Stripe has turned it off, or when `EVENTS` or `VERSION` in `stripe.ts` changed.
- `apple.ts` is for memberships that are bought in the iPhone app, which must sell what the website sells before it may open it (Apple's rule 3.1.3(b), and the owner's choice of December 27, 2026). No released app sells anything yet. The first version that does must say `ios-store` in the header `x-numblitz-app`, because `contest` counts no payment for apps that say `ios`.
- As with Stripe, what the app or a message from Apple says is only a hint: we ask Apple itself, and keep the purchase with the account that bought it, in the table `apple_purchases`. Its migration `take_purchases_from_the_app` in `numblitz-app` must be live before this function is.
- It needs the function secrets `APPLE_PURCHASES_ISSUER`, `APPLE_PURCHASES_KEY_ID` and `APPLE_PURCHASES_PRIVATE_KEY`, from an in-app purchase key in App Store Connect. Without them the app can't sell. Apple's messages go to `/membership/apple/notice` (version 2), which is entered there too. We can't end a payment at Apple: only the buyer can, in the iPhone's settings.
- A refund at Stripe doesn't end a membership, because we also refund months without competitions. To end it, cancel it there too.
- Families pay, change the card and cancel on Stripe's pages. We save no card number.
- A paid month counts 3 more days while a renewal is pending, and 7 days after a payment that failed. Canceling keeps the paid month. A deleted account and a dispute at the bank end the payments at once.
- Whoever pays has agreed to the terms first. We save when, and which version.
- Free access is a row in `membership_gifts` (by email, also before there is an account) or a code in `access_codes`. The owner gives both on `/membership/give`. Codes must be random, and never in git.
- Another plan, such as a yearly one, is one more line in `PLANS`. Changing the price keeps the old one for those who pay already, and the terms promise an email 30 days before.
