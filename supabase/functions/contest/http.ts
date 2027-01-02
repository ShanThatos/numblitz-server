import { LIVE_COMMIT } from "../problems/commit.ts";

export class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
  "X-Commit": LIVE_COMMIT,
};
export const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });

export const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) throw new Refusal(422, "The request can't be read");
  return body as Record<string, unknown>;
};

export const readEmail = (value: unknown) => {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 200 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email) ? email : null;
};

export const hashOf = async (id: string, code: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${id} ${code}`));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
};
