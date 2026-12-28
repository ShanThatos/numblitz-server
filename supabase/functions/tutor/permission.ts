// A parent's yes to the tutor, which US law (COPPA) wants before a child uses it. It works like the
// sign-up for competitions: a code by email, typed on the website or in the iPhone app, and a second email a day later that
// says how to take the yes back. The yes to competitions doesn't cover the tutor, because it saves more
// about a child and sends it to another company.
//
//   POST /tutor/permission/code { email }     emails the code. A parent who signed up a student needs no
//                                             address: the code goes to the one they gave us
//   POST /tutor/permission/enter { id, code }
//   GET  /tutor/permission?token=…            whose permission it is, for the link in the second email
//   POST /tutor/permission/stop { token }     takes it back, and deletes the conversations, photos and note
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
//   POST /tutor/chores                        sends the second emails that are due

import { type Mail, type Mailer, MINUTES_TO_ENTER, OutOfMail, RefusedMail, write } from "../contest/mail.ts";
import { secureRandomInt } from "../problems/random.ts";

/**
 * What a parent agreed to. When the tutor saves or shares more, or keeps it longer, raise this number here
 * and in `tutor_access_of`, which then asks every parent again.
 */
export const TERMS = 2;
/** The database deletes older ones: see the migration `open_tutor_to_members` in numblitz-app. */
export const PHOTO_DAYS = 30;

const SITE = "https://numblitz.app";
const SUPPORT = "support@numblitz.app";
const PRIVACY: [string, string] = ["Privacy policy", `${SITE}/privacy`];
const MOST_CODES_A_DAY = 5;
const SEND_AGAIN_MS = 60_000;
/** More than 60 emails in a day leave too little room for codes. */
const BUSY_MAIL_DAY = 60;
const CONFIRMS_AT_ONCE = 10;

export interface Permission {
  account_id: string;
  parent_email: string;
  /** Sent to the parent only: whoever has it may take the permission back. */
  token: string;
  /** The student's first name, or null when nobody told us. */
  name: string | null;
}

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
  /** Takes the place of an earlier one. */
  addPermission(permission: Omit<Permission, "name"> & { terms: number; agreed_at: string }): Promise<void>;
  /** The address that gave the permission of this account. */
  parentOf(account: string): Promise<string | null>;
  /** For the tutor and competitions, whichever this account has. */
  changeParent(account: string, email: string): Promise<void>;
  /** For some minutes, the database function `delete_user` then deletes this account. */
  allowDeletion(account: string): Promise<void>;
  /** Deletes all conversations with their photos, and the note. What was used today still counts. */
  clear(account: string): Promise<void>;
  permissionWith(token: string): Promise<Permission | null>;
  /** With all conversations and photos of the account, and the note. */
  stop(permission: Permission): Promise<void>;
  /** Permissions from a day ago or more without a second email, oldest first. */
  unconfirmed(count: number): Promise<Permission[]>;
  confirmed(account: string, mail: string): Promise<void>;
}

const kept = (who: string) => [
  `We save what ${who} writes to the tutor and its answers, to go on with a problem later, and a copy ` +
  `of each photo for ${PHOTO_DAYS} days. We may read them to make the tutor better. Nobody else can see them.`,
  `The tutor also keeps a short note about how ${who} does in math: what they know, what is hard for them and ` +
  "what helps them learn. It writes the note itself from the chats and reads it in later ones. NumBlitz " +
  `doesn't show the note, but you can ask us for a copy at ${SUPPORT}.`,
  "The tutor is Claude, an AI made by Anthropic. Anthropic receives the messages, photos and note to write " +
  "the answers, but no name or email from us. It doesn't train its AI with them, and deletes them within 30 " +
  "days. What its safety checks flag it may keep for up to 2 years.",
];

/** Everything the law wants a parent to know before the yes, so check it before making it shorter. */
export const permissionMail = (
  { name, email }: { name: string | null; email: string },
  { id, code }: { id: string; code: string },
): Mail => {
  const who = name ?? "your student";
  return write({
    key: `code-${id}`,
    to: email,
    subject: `Your NumBlitz code is ${code}`,
    code,
    paragraphs: [
      `We need your permission before ${who} can use the math tutor on NumBlitz, which is an AI. To give it, ` +
      `enter the code in NumBlitz within ${MINUTES_TO_ENTER} minutes. By entering it, you confirm that ` +
      `you are the parent or guardian and that ${who} may use the tutor.`,
      ...kept(who),
      `You can take back your permission and have the chats, photos and note deleted at any time: email ${SUPPORT}, ` +
      "or use the link in the email that we send you a day later.",
      `If you don't want ${who} to use the tutor at all, email ${SUPPORT} and we will turn it off, so that ` +
      "a new code can't open it.",
      "If this wasn't you, or you don't agree, do nothing. Without the code, the tutor stays closed, we " +
      "collect nothing more for it, and we delete this request within 2 days. Our email service deletes its " +
      "copy of this email after 30 days.",
    ],
    links: [PRIVACY],
  });
};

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

export const confirmPermissionMail = ({ name, parent_email, token }: Permission): Mail => {
  const who = name ?? "your student";
  return write({
    key: `confirm-tutor-${token}`,
    to: parent_email,
    subject: `${name ?? "Your student"} can use the NumBlitz tutor`,
    paragraphs: [
      `You gave permission for ${who} to use the math tutor on NumBlitz, which is an AI. You don't need to do ` +
      "anything.",
      ...kept(who),
      "If this wasn't you, or you changed your mind, you can take back your permission at any time. That " +
      "closes the tutor and deletes its chats, photos and note.",
    ],
    links: [["Close the tutor", `${SITE}/tutor/permission?token=${token}`], PRIVACY],
  });
};

/** The same as in contest/handler.ts, which is too much to load for this. */
const readEmail = (value: unknown) => {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 200 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email) ? email : null;
};

const hashOf = async (id: string, code: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${id} ${code}`));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
};

export const createPermission = (
  store: PermissionStore,
  /** Null without a key for the mail service. */
  mailer: Mailer | null,
  refuse: (status: number, message: string) => Error,
  now: () => number,
) => {
  /** A code works only for what its email said. */
  const secretOf = (what: string, code: string) => what === "agree" ? code : `${what} ${code}`;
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
    async sendCode(
      account: string,
      { parent_email, name }: Parent,
      given: unknown,
    ) {
      const email = parent_email ?? readEmail(given);
      if (!email) throw refuse(422, "Check the email address");
      return await emailCode("agree", account, email, (sent) => permissionMail({ name, email }, sent));
    },

    async enter(account: string, id: string, code: unknown) {
      const parent_email = await checkCode("agree", account, id, code);
      await store.addPermission({
        account_id: account,
        parent_email,
        token: crypto.randomUUID(),
        terms: TERMS,
        agreed_at: new Date(now()).toISOString(),
      });
      return { agreed: true };
    },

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

    async show(token: string) {
      const permission = await store.permissionWith(token);
      if (!permission) throw refuse(404, "This link no longer works");
      return { name: permission.name };
    },

    async stop(token: string) {
      const permission = await store.permissionWith(token);
      if (!permission) throw refuse(404, "This link no longer works");
      await store.stop(permission);
      return { stopped: true };
    },

    async sendConfirms() {
      if (!mailer) return;
      for (const permission of await store.unconfirmed(CONFIRMS_AT_ONCE)) {
        try {
          const { id, today } = await mailer.send(confirmPermissionMail(permission));
          await store.confirmed(permission.account_id, id);
          if (today >= BUSY_MAIL_DAY) return;
        } catch (error) {
          // One address that doesn't work must not hold up the others.
          console.error(error);
          if (error instanceof OutOfMail) return;
        }
      }
    },
  };
};
