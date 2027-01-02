import { createMailer } from "../contest/mail.ts";
import { readSecretKey } from "../problems/secret_key.ts";
import { createClaude } from "./anthropic.ts";
import { createHandler } from "./handler.ts";
import { see } from "./see.ts";
import { createEngine, createStore } from "./store.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const claudeKey = Deno.env.get("ANTHROPIC_API_KEY");
const mailKey = Deno.env.get("RESEND_API_KEY");

const handle = createHandler(
  createStore(url, readSecretKey()),
  createEngine(url),
  claudeKey ? (model, spend) => createClaude(claudeKey, model, spend) : null,
  mailKey ? createMailer(mailKey) : null,
  Date.now,
  see,
);

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined;

Deno.serve((request) => {
  const response = handle(request);
  // The tutor finishes its answer also when the student has closed the page.
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(response);
  return response;
});
