// What a parent decides with a code by email, typed on the website or in the iPhone app: deleting the tutor's
// data or the account, and changing the parent's address. The yes itself is in parent.ts of `contest`.
//
//   POST /tutor/clear/code                    emails that parent a code to delete all that the tutor has, so that
//                                             no student can hide a chat alone (the owner's wish, December 2026)
//   POST /tutor/clear/enter { id, code }      deletes it: all conversations, photos and the tutor's note
//   POST /tutor/parent/code { email }         to change the parent's address, for competitions too. Emails a code
//                                             to the current one, so that no student can do it alone
//   POST /tutor/parent/enter { id, code, email }  takes it, and emails another to the new address, because we
//                                             write to it about a child and it can sign in
//   POST /tutor/parent/finish { id, code }    takes that one, and changes the address
//   POST /tutor/delete/code                   emails the parent a code to delete the account, so that no student does
//                                             it alone (the owner's wish, December 2026)
//   POST /tutor/delete/enter { id, code }     takes it. The app can then delete the account for some minutes

import { hashOf, readEmail } from "../contest/http.ts";
import { type Mail, type Mailer, MINUTES_TO_ENTER, OutOfMail, RefusedMail, write } from "../contest/mail.ts";
import { secureRandomInt } from "../problems/random.ts";

/** The database deletes older ones: see the migration `open_tutor_to_members` in numblitz-app. */
export const PHOTO_DAYS = 30;

const SITE = "https://numblitz.app";
const SUPPORT = "support@numblitz.app";
const PRIVACY: [string, string] = ["Privacy policy", `${SITE}/privacy`];
const MOST_CODES_A_DAY = 5;
const SEND_AGAIN_MS = 60_000;

interface Parent {
  parent_email: string | null;
  /** The student's first name. */
  name: string | null;
}

export interface PermissionStore {
  addCode(code: { id: string; account_id: string; email: string; hash: string; sent_at: string }): Promise<void>;
  forgetCode(id: string): Promise<void>;
  /** When codes were sent for this account or to this address in the last day, newest first. */
  codesSent(account: string, email: string): Promise<string[]>;
  /** Counts one more try. Null if the code is of another account, too old or tried too often. */
  tryCode(account: string, id: string): Promise<{ hash: string; email: string } | null>;
  /** The address that gave the permission of this account. */
  parentOf(account: string): Promise<string | null>;
  /** For the tutor and competitions, whichever this account has. */
  changeParent(account: string, email: string): Promise<void>;
  /** For some minutes, the database function `delete_user` then deletes this account. */
  allowDeletion(account: string): Promise<void>;
  /** Deletes all conversations with their photos, and the note. What was used today still counts. */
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
    // Whoever only reads this line should know what the code does.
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

/** Says nothing about the child, because the address may be a stranger's. */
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
  /** Null without a key for the mail service. */
  mailer: Mailer | null,
  refuse: (status: number, message: string) => Error,
  now: () => number,
) => {
  /** A code works only for what its email said. */
  const secretOf = (what: string, code: string) => `${what} ${code}`;
  const changeTo = (email: string) => `change to ${email}`;

  const emailCode = async (
    what: string,
    account: string,
    email: string,
    mailWith: (sent: { id: string; code: string }) => Mail,
    /** Right after another code, nobody should have to wait. */
    { waits = true } = {},
  ) => {
    if (!mailer) throw refuse(403, "We can’t send emails yet");
    const sent = await store.codesSent(account, email);
    if (waits && sent[0] && now() < Date.parse(sent[0]) + SEND_AGAIN_MS)
      throw refuse(429, "Wait a minute before asking for another code");
    if (sent.length >= MOST_CODES_A_DAY)
      throw refuse(429, `We already sent ${MOST_CODES_A_DAY} codes today. Try again tomorrow`);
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
    // Ordinary sign-in asks for no parent (the owner's choice).
    if (!email) throw refuse(403, "This account has no parent’s email");
    return email;
  };

  /** Gives the address that the code went to. */
  const checkCode = async (what: string, account: string, id: string, code: unknown) => {
    const found = await store.tryCode(account, id);
    if (!found) throw refuse(410, "This code no longer works. Ask for a new one");
    if (typeof code !== "string" || (await hashOf(id, secretOf(what, code))) !== found.hash)
      throw refuse(422, "That’s not the right code. Check our latest email");
    return found.email;
  };

  return {
    async sendClearCode(account: string, name: string | null) {
      const email = await store.parentOf(account);
      if (!email) throw refuse(403, "First a parent has to give permission");
      return { ...await emailCode("clear", account, email, (sent) => clearMail({ name, email }, sent)), email };
    },

    async clear(account: string, id: string, code: unknown) {
      await checkCode("clear", account, id, code);
      await store.clear(account);
      // It works once. If this fails, it still ends after some minutes.
      await store.forgetCode(id).catch(console.error);
      return { cleared: true };
    },

    async sendDeleteCode(account: string, { parent_email, name }: Parent) {
      const email = await addressOf(account, parent_email);
      return { ...await emailCode("delete", account, email, (sent) => deleteMail({ name, email }, sent)), email };
    },

    async allowDeletion(account: string, id: string, code: unknown) {
      await checkCode("delete", account, id, code);
      await store.allowDeletion(account);
      await store.forgetCode(id).catch(console.error);
      return { allowed: true };
    },

    async sendChangeCode(
      account: string,
      { parent_email, name }: Parent,
      given: unknown,
    ) {
      const email = await addressOf(account, parent_email);
      const next = readEmail(given);
      if (!next) throw refuse(422, "Check the email address");
      if (next === email.toLowerCase()) throw refuse(422, "This is already the parent’s email");
      return { ...await emailCode(changeTo(next), account, email, (sent) => changeMail({ name, email, next }, sent)), email };
    },

    /** The first code stays good for a few minutes, so that the second can be sent again with it. */
    async enterChange(account: string, id: string, code: unknown, given: unknown) {
      const next = readEmail(given);
      if (!next) throw refuse(422, "Check the email address");
      await checkCode(changeTo(next), account, id, code);
      return await emailCode("new address", account, next, (sent) => newAddressMail(next, sent), { waits: false });
    },

    async finishChange(account: string, id: string, code: unknown) {
      const email = await checkCode("new address", account, id, code);
      await store.changeParent(account, email);
      await store.forgetCode(id).catch(console.error);
      return { email };
    },
  };
};
