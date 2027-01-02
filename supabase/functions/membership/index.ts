import { readSecretKey } from "../problems/secret_key.ts";
import { createApple } from "./apple.ts";
import { createHandler } from "./handler.ts";
import { createStore } from "./store.ts";
import { createStripe } from "./stripe.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
const [issuer, id, secret] = ["ISSUER", "KEY_ID", "PRIVATE_KEY"]
  .map((name) => Deno.env.get(`APPLE_PURCHASES_${name}`));

Deno.serve(
  createHandler(
    createStore(url, readSecretKey()),
    stripeKey ? createStripe(stripeKey) : null,
    issuer && id && secret
      ? createApple({ app: "com.shanthatos.numblitz", issuer, id, secret })
      : null,
    `${url}/functions/v1/membership/stripe`,
  ),
);
