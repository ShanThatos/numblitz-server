import { createMailer } from "../contest/mail.ts";
import { createClaude } from "./anthropic.ts";
import { createHandler } from "./handler.ts";
import { see } from "./see.ts";
import { createEngine, createStore } from "./store.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const claudeKey = Deno.env.get("ANTHROPIC_API_KEY");
const mailKey = Deno.env.get("RESEND_API_KEY");

Deno.serve(
  createHandler(
    createStore(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""),
    createEngine(url),
    claudeKey ? (model, spend) => createClaude(claudeKey, model, spend) : null,
    mailKey ? createMailer(mailKey) : null,
    Date.now,
    see,
  ),
);
