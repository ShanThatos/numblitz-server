// Emails the owner, and only the owner: the address is a secret in the database, and no request can
// name another. A request gives the id of an email that is already in the private table `owner_mail`.
// Nobody without access to the database can write one or guess its random id, so this needs no login.

import { logQuota } from "../contest/quota.ts";

interface Keys {
  supabaseUrl: string;
  serviceKey: string;
  mailKey: string;
}

interface OwnerMail {
  address: string;
  subject: string;
  body: string;
}

const FOOTER = "To answer, write in the NumBlitz project chat. Replies to this email aren't read.\n" +
  "https://claude.ai/code/project/chan_015t57SvtFZZ1KuXbqQmYzHV";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const answer = (status: number, result: string) => Response.json({ result }, { status });

export const createHandler = ({ supabaseUrl, serviceKey, mailKey }: Keys, send = fetch) => {
  const database = async (method: string, path: string, body: unknown) => {
    const response = await send(`${supabaseUrl}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`${method} ${path.split("?")[0]}: ${response.status}`);
    return response;
  };

  return async (request: Request): Promise<Response> => {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (request.method !== "POST" || !UUID.test(id)) return answer(404, "nothing to send");
    try {
      const found = await database("POST", "rpc/owner_mail_to_send", { mail_id: id });
      const mail = ((await found.json()) as OwnerMail[]).at(0);
      if (!mail) return answer(404, "nothing to send");

      const sent = await send("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${mailKey}`,
          "Content-Type": "application/json",
          // Asking again never sends it twice. Resend remembers this for a day, and
          // `owner_mail_to_send` gives no email older than that.
          "Idempotency-Key": `owner-mail-${id}`,
        },
        body: JSON.stringify({
          from: "NumBlitz <updates@numblitz.app>",
          to: mail.address,
          subject: mail.subject,
          text: `${mail.body}\n\n${FOOTER}`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      // Only the status: the answer could repeat the address.
      if (!sent.ok) throw new Error(`the mail service answered ${sent.status}`);
      logQuota(sent);
      await sent.body?.cancel();
      await database("PATCH", `owner_mail?id=eq.${id}`, { sent_at: new Date().toISOString() });
      return answer(200, "sent");
    } catch (error) {
      console.error(error);
      return answer(502, "not sent, try again");
    }
  };
};
