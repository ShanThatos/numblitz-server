import { readSecretKey } from "../problems/secret_key.ts";
import { createHandler } from "./handler.ts";
import { createMailer } from "./mail.ts";
import { createStore } from "./store.ts";

const mailKey = Deno.env.get("RESEND_API_KEY");

Deno.serve(
  createHandler(
    createStore(Deno.env.get("SUPABASE_URL") ?? "", readSecretKey()),
    mailKey ? createMailer(mailKey) : null,
  ),
);
