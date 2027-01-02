import { BUSY_CONNECTION } from "../contest/connection.ts";
import { hashOf, readEmail } from "../contest/http.ts";
import { type Mail, type Mailer, MINUTES_TO_ENTER, OutOfMail, RefusedMail, write } from "../contest/mail.ts";
import { secureRandomInt } from "../problems/random.ts";

/** Must match the migration `open_tutor_to_members` in numblitz-app. */
export const PHOTO_DAYS = 30;

const SITE = "https://numblitz.app";
const PRIVACY: [string, string] = ["Privacy policy", `${SITE}/privacy`];
const MOST_CODES_A_DAY = 5;
const SEND_AGAIN_MS = 60_000;

interface Parent {
  parent_email: string | null;
  name: string | null;
}

export interface PermissionStore {
  mayEmail(request: Request): Promise<boolean>;
  addCode(code: { id: string; account_id: string; email: string; hash: string; sent_at: string }): Promise<void>;
  forgetCode(id: string): Promise<void>;
  codesSent(account: string, email: string): Promise<string[]>;
  tryCode(account: string, id: string): Promise<{ hash: string; email: string } | null>;
  parentOf(account: string): Promise<string | null>;
  changeParent(account: string, email: string): Promise<void>;
  allowDeletion(account: string): Promise<void>;
  clear(account: string): Promise<void>;
}

export const clearMail = (
  { name, email }: { name: string | null; email: string },
  { id, code }: { id: string; code: string },
): Mail => {
  const who = name ?? "your student";
  return write({
    key: `code-${id}`,
    to: email,
    subject: `${code} deletes all of ${name ? `${name}'s` : "your student's"} tutor chats`,
    code,
    paragraphs: [
      `Someone using ${who}'s NumBlitz account asked to delete everything the math tutor has: all chats, all ` +
      `photos, and what the tutor learned about ${who} from them. This can't be undone.`,
      `If you want that, enter the code in NumBlitz within ${MINUTES_TO_ENTER} minutes. To look at the chats ` +
      "first, open Tutor on NumBlitz in that account.",
      "If you don't want it, do nothing and don't share the code. Without it, nothing is deleted.",
    ],
    links: [PRIVACY],
  });
};

export const deleteMail = (
  { name, email }: { name: string | null; email: string },
  { id, code }: { id: string; code: string },
): Mail => {
  const who = name ?? "your student";
  return write({
    key: `code-${id}`,
    to: email,
    subject: `${code} deletes ${name ? `${name}'s` : "your student's"} NumBlitz account`,
    code,
    paragraphs: [
      `Someone using ${who}'s NumBlitz account asked to delete it, with everything in it: all scores, tests and ` +
      "results, and all chats with the tutor. This can't be undone.",
      `If you want that, enter the code in NumBlitz within ${MINUTES_TO_ENTER} minutes.`,
      "If you don't want it, do nothing and don't share the code. Without it, nothing is deleted.",
    ],
    links: [PRIVACY],
  });
};

export const changeMail = (
  { name, email, next }: { name: string | null; email: string; next: string },
  { id, code }: { id: string; code: string },
): Mail => {
  const who = name ?? "your student";
  return write({
    key: `code-${id}`,
    to: email,
    subject: `${code} changes the parent's email on NumBlitz`,
    code,
    paragraphs: [
      `Someone using ${who}'s NumBlitz account asked to change the parent's email from this address to ${next}.`,
      `If you want that, enter the code in NumBlitz within ${MINUTES_TO_ENTER} minutes. We then email a second ` +
      `code to the new address. After that, our emails to ${who}'s parent go there and not here.`,
      "If you don't want it, do nothing and don't share the code. Without it, nothing changes.",
    ],
    links: [PRIVACY],
  });
};

export const newAddressMail = (email: string, { id, code }: { id: string; code: string }): Mail =>
  write({
    key: `code-${id}`,
    to: email,
    subject: `Your NumBlitz code is ${code}`,
    code,
    paragraphs: [
      "Someone asked to use this address as the parent's email of a student on NumBlitz. If you are the parent " +
      `or guardian and want that, enter the code in NumBlitz within ${MINUTES_TO_ENTER} minutes.`,
      "If this wasn't you, do nothing. Without the code, we don't use this address, and we delete it within 2 days.",
    ],
    links: [PRIVACY],
  });

export const createPermission = (
  store: PermissionStore,
  mailer: Mailer | null,
  refuse: (status: number, message: string) => Error,
  now: () => number,
) => {
  const secretOf = (what: string, code: string) => `${what} ${code}`;
  const changeTo = (email: string) => `change to ${email}`;

  const emailCode = async (
    request: Request,
    what: string,
    account: string,
    email: string,
    mailWith: (sent: { id: string; code: string }) => Mail,
    { waits = true } = {},
  ) => {
    if (!mailer) throw refuse(403, "We can’t send emails yet");
    const sent = await store.codesSent(account, email);
    if (waits && sent[0] && now() < Date.parse(sent[0]) + SEND_AGAIN_MS) {
      throw refuse(429, "Wait a minute before asking for another code");
    }
    if (sent.length >= MOST_CODES_A_DAY) {
      throw refuse(429, `We already sent ${MOST_CODES_A_DAY} codes today. Try again tomorrow`);
    }
    if (!(await store.mayEmail(request))) throw refuse(429, BUSY_CONNECTION);
    const id = crypto.randomUUID();
    const code = secureRandomInt(1_000_000).toString().padStart(6, "0");
    await store.addCode({
      id,
      account_id: account,
      email,
      hash: await hashOf(id, secretOf(what, code)),
      sent_at: new Date(now()).toISOString(),
    });
    try {
      await mailer.send(mailWith({ id, code }));
    } catch (error) {
      // Or else asking again would have to wait for a code that never comes.
      await store.forgetCode(id).catch(console.error);
      if (error instanceof OutOfMail) throw refuse(429, "We can’t send more emails today. Try again tomorrow");
      if (error instanceof RefusedMail) throw refuse(422, "We can’t email this address. Check it");
      throw error;
    }
    return { id };
  };

  const addressOf = async (account: string, parent_email: string | null) => {
    const email = (await store.parentOf(account)) ?? parent_email;
    if (!email) throw refuse(403, "This account has no parent’s email");
    return email;
  };

  const checkCode = async (what: string, account: string, id: string, code: unknown) => {
    const found = await store.tryCode(account, id);
    if (!found) throw refuse(410, "This code no longer works. Ask for a new one");
    if (typeof code !== "string" || (await hashOf(id, secretOf(what, code))) !== found.hash) {
      throw refuse(422, "That’s not the right code. Check our latest email");
    }
    return found.email;
  };

  return {
    async sendClearCode(request: Request, account: string, name: string | null) {
      const email = await store.parentOf(account);
      if (!email) throw refuse(403, "First a parent has to give permission");
      return {
        ...await emailCode(request, "clear", account, email, (sent) => clearMail({ name, email }, sent)),
        email,
      };
    },

    async clear(account: string, id: string, code: unknown) {
      await checkCode("clear", account, id, code);
      await store.clear(account);
      await store.forgetCode(id).catch(console.error);
      return { cleared: true };
    },

    async sendDeleteCode(request: Request, account: string, { parent_email, name }: Parent) {
      const email = await addressOf(account, parent_email);
      return {
        ...await emailCode(request, "delete", account, email, (sent) => deleteMail({ name, email }, sent)),
        email,
      };
    },

    async allowDeletion(account: string, id: string, code: unknown) {
      await checkCode("delete", account, id, code);
      await store.allowDeletion(account);
      await store.forgetCode(id).catch(console.error);
      return { allowed: true };
    },

    async sendChangeCode(
      request: Request,
      account: string,
      { parent_email, name }: Parent,
      given: unknown,
    ) {
      const email = await addressOf(account, parent_email);
      const next = readEmail(given);
      if (!next) throw refuse(422, "Check the email address");
      if (next === email.toLowerCase()) throw refuse(422, "This is already the parent’s email");
      return {
        ...await emailCode(request, changeTo(next), account, email, (sent) => changeMail({ name, email, next }, sent)),
        email,
      };
    },

    /** The first code stays good for a few minutes, so that the second can be sent again with it. */
    async enterChange(request: Request, account: string, id: string, code: unknown, given: unknown) {
      const next = readEmail(given);
      if (!next) throw refuse(422, "Check the email address");
      await checkCode(changeTo(next), account, id, code);
      return await emailCode(request, "new address", account, next, (sent) => newAddressMail(next, sent), {
        waits: false,
      });
    },

    async finishChange(account: string, id: string, code: unknown) {
      const email = await checkCode("new address", account, id, code);
      await store.changeParent(account, email);
      await store.forgetCode(id).catch(console.error);
      return { email };
    },
  };
};
