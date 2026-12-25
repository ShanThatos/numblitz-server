// Talks to Supabase with the service key, which passes all access rules.

import { retry } from "../problems/retry.ts";

export class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface Options {
  method?: string;
  body?: unknown;
  prefer?: string;
}

export const createRest = (supabaseUrl: string, serviceKey: string) => {
  const send = async (path: string, { method = "GET", body, prefer }: Options = {}) => {
    const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        ...(prefer && { Prefer: prefer }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok)
      throw new RequestError(
        response.status,
        `${method} ${path.split("?")[0]}: ${response.status} ${await response.text()}`,
      );
    return response;
  };
  const read = <Row>(path: string) =>
    retry(async () => (await (await send(path)).json()) as Row[]);
  const readOne = async <Row>(path: string) => (await read<Row>(path)).at(0) ?? null;
  /** Safe to repeat, because it sets the same values again. */
  const change = (path: string, body: unknown) =>
    retry(async () => void (await send(path, { method: "PATCH", body })));

  const remove = (path: string) =>
    retry(async () => void (await send(path, { method: "DELETE" })));
  const auth = (path: string, body?: unknown, method = body ? "POST" : "GET") =>
    fetch(`${supabaseUrl}/auth/v1/${path}`, {
      method,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    });

  /** The account that sent the request, or null when it isn't signed in. */
  const userId = async (request: Request): Promise<string | null> => {
    const authorization = request.headers.get("Authorization");
    if (!authorization) return null;
    const response = await retry(async () => {
      const answer = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: { apikey: serviceKey, Authorization: authorization },
        signal: AbortSignal.timeout(5000),
      });
      if (answer.status >= 500) throw new Error(`sign-in answered ${answer.status}`);
      return answer;
    });
    if (!response.ok) return null;
    const { id } = (await response.json()) as { id?: string };
    return id ?? null;
  };

  return { send, read, readOne, change, remove, auth, userId };
};
