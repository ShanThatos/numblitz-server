import { createHandler } from "./handler.ts";
import { createStore } from "./store.ts";

Deno.serve(
  createHandler(
    createStore(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    ),
  ),
);
