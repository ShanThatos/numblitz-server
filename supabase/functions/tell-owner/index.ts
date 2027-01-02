import { readSecretKey } from "../problems/secret_key.ts";
import { createHandler } from "./handler.ts";

Deno.serve(
  createHandler({
    supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
    secretKey: readSecretKey(),
    mailKey: Deno.env.get("RESEND_API_KEY") ?? "",
  }),
);
