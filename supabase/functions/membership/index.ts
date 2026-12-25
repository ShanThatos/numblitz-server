import { createHandler } from "./handler.ts";
import { createStore } from "./store.ts";
import { createStripe } from "./stripe.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");

Deno.serve(
  createHandler(
    createStore(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""),
    stripeKey ? createStripe(stripeKey) : null,
    `${url}/functions/v1/membership/stripe`,
  ),
);
