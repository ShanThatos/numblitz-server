// How the functions `contest`, `membership` and `tutor` read requests and answer them.

/** Its message is shown to the person. */
export class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-numblitz-app",
  "Cache-Control": "no-store",
};
export const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });

export const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) throw new Refusal(422, "The request can't be read");
  return body as Record<string, unknown>;
};
