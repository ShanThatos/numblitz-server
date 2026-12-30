// A parent says yes once, right after the account is made, to everything in NumBlitz: learning, tests,
// competitions and the tutor (the owner's wish, December 29, 2026). US law (COPPA) wants it before we save
// anything about a child. Parents have no account: a link in an email opens their page.
//
//   GET  /contest/parent                      whether the account has the yes, or whom we asked
//   POST /contest/parent/ask { email }        emails the parent a code, and a link that does the same. Once we know
//                                             the parent's address, it goes there, whatever is sent
//        or { is_adult }                    the same to the account's own address, for an adult who uses it alone
//   POST /contest/parent/enter { id, code }   takes the code. None is needed where the email went to the address
//                                             that a new account just signed in with
//   GET  /contest/parent/allow?token=         which account asks. Says no yes, because mail programs open links
//   POST /contest/parent/allow { token }      the yes, from that link
//   POST /contest/parent/link { email } or { link }  emails a new link to the parent's page
//   GET  /contest/parent/page?link=           the page: progress, the tutor and the emails of each student
//   POST /contest/parent/change { link, student, … }  one of: tutor, mails, clear_tutor, delete_account
//
// The last five need no sign-in: only the parent's emails have the token and the link.

import { secureRandomInt } from "../problems/random.ts";
import { hashOf, readBody, readEmail, Refusal } from "./http.ts";
import { type Mail, type Mailer, OutOfMail, RefusedMail } from "./mail.ts";
import { askParentMail, confirmParentMail, HOURS_OF_LINK, parentLinkMail } from "./parent_mail.ts";

const MOST_MAILS_A_DAY = 5;
const SEND_AGAIN_MS = 60_000;
/** Above this, codes come first: the free plan of our mail service sends 100 emails a day. */
const BUSY_MAIL_DAY = 60;
/** So that whoever opens the competitions doesn't wait long. */
const CONFIRMS_AT_ONCE = 10;
const HOUR_MS = 3_600_000;

/** Where an account stands. */
export interface ParentsYes {
  agreed: boolean;
  /** From the yes, or from an older one to only competitions or only the tutor. */
  parent_email: string | null;
  /** What the account signs in with. */
  account_email: string | null;
  /** Whether it was made less than a day ago. */
  is_new: boolean;
  /** Whether nothing may be saved, and the account goes, until a parent agrees. */
  waits: boolean;
  /** The latest email that nobody answered yet, and whom it went to. */
  request: string | null;
  asked: string | null;
  /** Whether that email or the yes is from an adult who uses the account alone. */
  is_adult: boolean;
}

/** The two older yeses, each to only one thing, come from iPhone apps up to 1.3.0. */
export type AgreedTo = "everything" | "competitions" | "tutor";

export interface Unconfirmed {
  account_id: string;
  email: string;
  name: string | null;
  is_adult: boolean;
  agreed_to: AgreedTo;
}

export interface ParentsStudent {
  /** Of the account. */
  id: string;
  name: string;
  grade: number | null;
  topics: { done: number; all: number };
  tests: { title: string; taken_at: string; score: number }[];
  /** `needs_yes` where a parent agreed only to competitions, so that the switch can't open it. */
  tutor: { is_on: boolean; needs_yes: boolean; has_data: boolean };
  /** Null before there is a student who could compete. */
  mails: boolean | null;
  /** Whether they are an adult who uses the account alone. */
  is_adult: boolean;
  /** Only the buyer can end that, at Apple. */
  pays_apple: boolean;
}

export interface ParentStore {
  /** With `marks`, a new account waits for the yes from now on. */
  parentsYes(account: string, marks: boolean): Promise<ParentsYes>;
  addRequest(request: {
    id: string;
    account_id: string;
    email: string;
    hash: string;
    token: string;
    is_adult: boolean;
    sent_at: string;
  }): Promise<void>;
  forgetRequest(id: string): Promise<void>;
  /** When this account or for this address someone asked since then, newest first. */
  requestsSent(account: string, email: string, since: string): Promise<string[]>;
  /** Counts one more try. Null if the code is another account's, too old or tried too often. */
  tryRequest(account: string, id: string): Promise<{ hash: string; email: string } | null>;
  /** The request in a parent's email. */
  requestWith(token: string): Promise<{ id: string; account_id: string } | null>;
  /** Saves the yes. False if the request is gone. */
  agree(request: string): Promise<boolean>;
  /** Yeses from a day ago or more without a second email, oldest first. */
  parentsToConfirm(count: number): Promise<Unconfirmed[]>;
  parentConfirmed(yes: Unconfirmed, mail: string): Promise<void>;
  addLink(link: { token: string; email: string; made_at: string }): Promise<void>;
  forgetLink(token: string): Promise<void>;
  linkWith(token: string): Promise<{ email: string; made_at: string } | null>;
  linksSent(email: string, since: string): Promise<string[]>;
  /** All students with this parent. */
  parentsPage(email: string): Promise<ParentsStudent[]>;
  setTutor(account: string, isOn: boolean): Promise<void>;
  /** The reminders and results of competitions. */
  setMails(account: string, isOn: boolean): Promise<void>;
  /** Deletes all conversations with their photos, and the tutor's note. */
  clearTutor(account: string): Promise<void>;
  forget(student: { account_id: string; parent_email: string }): Promise<void>;
}

export const createParents = (
  store: ParentStore,
  /** Null without a key for the mail service. */
  mailer: Mailer | null,
  /** Sends one, and says so if there can be no more today. */
  sendMail: (to: Mailer, mail: Mail) => Promise<void>,
  readId: (value: unknown) => string,
  now: () => number,
) => {
  const ago = (ms: number) => new Date(now() - ms).toISOString();

  /**
   * Whoever just signed in to a new account with this address has shown that it is theirs. Who says to be an
   * adult always needs a code, or two taps would be all it takes for a child.
   */
  const needsNoCode = ({ is_new, account_email }: ParentsYes, email: string, isAdult: boolean) =>
    is_new && account_email === email && !isAdult;

  const refuseTooMany = (sent: string[]) => {
    if (sent[0] && now() < Date.parse(sent[0]) + SEND_AGAIN_MS)
      throw new Refusal(429, "Wait a minute before asking for another email");
    if (sent.length >= MOST_MAILS_A_DAY)
      throw new Refusal(429, `We already sent ${MOST_MAILS_A_DAY} emails today. Try again tomorrow`);
  };

  const send = async (mail: Mail) => {
    if (!mailer) throw new Refusal(403, "We can't send emails right now");
    try {
      await sendMail(mailer, mail);
    } catch (error) {
      if (error instanceof RefusedMail) throw new Refusal(422, "We can't email this address. Check it");
      throw error;
    }
  };

  const newLink = async (email: string) => {
    const link = crypto.randomUUID();
    await store.addLink({ token: link, email, made_at: new Date(now()).toISOString() });
    return link;
  };

  const linkOf = async (value: unknown) => {
    const link = readId(value);
    const found = await store.linkWith(link);
    if (!found) throw new Refusal(404, "This link doesn't work");
    return { ...found, link, until: Date.parse(found.made_at) + HOURS_OF_LINK * HOUR_MS };
  };
  const openLink = async (value: unknown) => {
    const { email, until } = await linkOf(value);
    if (now() >= until) throw new Refusal(410, "This link is too old");
    return { email, until: new Date(until).toISOString() };
  };

  const show = async ({ email, until }: { email: string; until: string }) => ({
    until,
    students: await store.parentsPage(email),
  });

  return {
    async state(account: string) {
      const yes = await store.parentsYes(account, true);
      const { agreed, parent_email, waits, request, asked, is_adult } = yes;
      if (agreed) return { state: "agreed", email: parent_email, waits, is_adult };
      if (request && asked)
        return { state: "asked", email: asked, waits, is_adult, id: request, needs_code: !needsNoCode(yes, asked, is_adult) };
      return { state: "none", email: parent_email, waits };
    },

    async ask(request: Request, account: string) {
      const yes = await store.parentsYes(account, true);
      if (yes.agreed) throw new Refusal(409, "A parent already gave permission");
      // Or else a student could make someone else the parent. A parent changes it with a code: /profile/parent.
      const body = await readBody(request);
      const is_adult = body.is_adult === true && !yes.parent_email;
      // An adult confirms the account's own address, whatever is sent (the owner's wish, December 30, 2026).
      const typed = is_adult ? yes.account_email?.toLowerCase() : readEmail(body.email);
      const email = yes.parent_email?.toLowerCase() ?? typed;
      if (!email) throw new Refusal(422, "Check the email address");
      refuseTooMany(await store.requestsSent(account, email, ago(24 * HOUR_MS)));
      const [id, token] = [crypto.randomUUID(), crypto.randomUUID()];
      const code = secureRandomInt(1_000_000).toString().padStart(6, "0");
      await store.addRequest({
        id,
        account_id: account,
        email,
        hash: await hashOf(id, code),
        token,
        is_adult,
        sent_at: new Date(now()).toISOString(),
      });
      try {
        const about = { account: yes.account_email ?? "A student", email, isWaiting: yes.waits, isAdult: is_adult };
        await send(askParentMail(about, { id, code, token }));
      } catch (error) {
        // Or else asking again would have to wait for a code that never comes.
        await store.forgetRequest(id).catch(console.error);
        throw error;
      }
      return { id, needs_code: !needsNoCode(yes, email, is_adult) };
    },

    async enter(request: Request, account: string) {
      const body = await readBody(request);
      const id = readId(body.id);
      const yes = await store.parentsYes(account, false);
      // The same code can come twice, when the first answer got lost.
      if (yes.agreed) return { agreed: true };
      if (yes.request !== id || !yes.asked) throw new Refusal(410, "This code no longer works. Ask for a new one");
      if (!needsNoCode(yes, yes.asked, yes.is_adult)) {
        const found = await store.tryRequest(account, id);
        if (!found) throw new Refusal(429, "Too many tries. Ask for a new code");
        if (typeof body.code !== "string" || (await hashOf(id, body.code)) !== found.hash)
          throw new Refusal(422, "That's not the right code. Check our latest email");
      }
      if (!(await store.agree(id))) throw new Refusal(410, "This code no longer works. Ask for a new one");
      return { agreed: true };
    },

    async asking(url: URL) {
      const found = await store.requestWith(readId(url.searchParams.get("token")));
      if (!found) throw new Refusal(404, "This link no longer works");
      return { account: (await store.parentsYes(found.account_id, false)).account_email ?? "Your student" };
    },

    async allow(request: Request) {
      const found = await store.requestWith(readId((await readBody(request)).token));
      if (!found || !(await store.agree(found.id))) throw new Refusal(404, "This link no longer works");
      return { agreed: true };
    },

    /** The answer is the same for any address, or it would tell strangers whose parent someone is. */
    async sendLink(request: Request) {
      const body = await readBody(request);
      const email = body.link === undefined ? readEmail(body.email) : (await linkOf(body.link)).email;
      if (!email) throw new Refusal(422, "Check the email address");
      if (!(await store.parentsPage(email)).length) return { sent: true };
      const sent = await store.linksSent(email, ago(24 * HOUR_MS));
      const isTooSoon = sent[0] && now() < Date.parse(sent[0]) + SEND_AGAIN_MS;
      if (isTooSoon || sent.length >= MOST_MAILS_A_DAY) return { sent: true };
      const link = await newLink(email);
      try {
        await send(parentLinkMail(email, link));
      } catch (error) {
        await store.forgetLink(link).catch(console.error);
        throw error;
      }
      return { sent: true };
    },

    page: async (url: URL) => await show(await openLink(url.searchParams.get("link"))),

    async change(request: Request) {
      const body = await readBody(request);
      const opened = await openLink(body.link);
      const id = readId(body.student);
      const student = (await store.parentsPage(opened.email)).find((student) => student.id === id);
      if (!student) throw new Refusal(404, "We can't find this student");
      if (typeof body.tutor === "boolean") await store.setTutor(id, body.tutor);
      else if (typeof body.mails === "boolean") await store.setMails(id, body.mails);
      else if (body.clear_tutor === true) await store.clearTutor(id);
      else if (body.delete_account === true) await store.forget({ account_id: id, parent_email: opened.email });
      else throw new Refusal(422, "The request can't be read");
      return await show(opened);
    },

    /**
     * The law wants a second email some time after the yes, also after an older one. This one has the link to
     * the parent's page.
     */
    async sendConfirms() {
      if (!mailer) return;
      for (const yes of await store.parentsToConfirm(CONFIRMS_AT_ONCE)) {
        const link = await newLink(yes.email);
        try {
          const { id, today } = await mailer.send(confirmParentMail(yes, link));
          await store.parentConfirmed(yes, id);
          if (today >= BUSY_MAIL_DAY) return;
        } catch (error) {
          // One address that doesn't work must not hold up the others.
          console.error(error);
          await store.forgetLink(link).catch(console.error);
          if (error instanceof OutOfMail) return;
        }
      }
    },
  };
};
