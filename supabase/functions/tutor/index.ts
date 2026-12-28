import { createGateway, readGatewayCredit } from "./gateway.ts";
import { createGemini } from "./gemini.ts";
import { createHandler } from "./handler.ts";
import { createEngine, createStore } from "./store.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
// The model's name is in private.tutor_setup, and has to suit the key that is there.
const gatewayKey = Deno.env.get("AI_GATEWAY_API_KEY");
const geminiKey = Deno.env.get("GEMINI_API_KEY");

Deno.serve(
  createHandler(
    createStore(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""),
    createEngine(url),
    gatewayKey
      ? (model, spend) => createGateway(gatewayKey, model, spend)
      : geminiKey
      ? (model) => createGemini(geminiKey, model)
      : null,
    gatewayKey ? () => readGatewayCredit(gatewayKey) : null,
  ),
);
