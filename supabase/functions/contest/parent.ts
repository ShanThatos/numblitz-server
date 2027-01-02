import { secureRandomInt } from "../problems/random.ts";
import { BUSY_CONNECTION } from "./connection.ts";
import { hashOf, readBody, readEmail, Refusal } from "./http.ts";
import { type Mail, type Mailer, OutOfMail } from "./mail.ts";
import { askParentMail, confirmParentMail, HOURS_OF_LINK, parentLinkMail } from "./parent_mail.ts";

const MOST_MAILS_A_DAY = 5;
const SEND_AGAIN_MS = 60_000;
const BUSY_MAIL_DAY = 60;
const CONFIRMS_AT_ONCE = 10;
const HOUR_MS = 3_600_000;

export interface ParentsYes {
  agreed: boolean;
  parent_email: string | null;
  account_email: string | null;
  is_new: boolean;
  waits: boolean;
  request: string | null;
  asked: string | null;
  is_adult: boolean;
}

export type AgreedTo = "everything" | "competitions" | "tutor";

export interface Unconfirmed {
  account_id: string;
  email: string;
  name: string | null;
  is_adult: boolean;
  agreed_to: AgreedTo;
}

export interface ParentsStudent {
  id: string;
  name: string;
  grade: number | null;
  topics: { done: number; all: number };
  tests: { title: string; taken_at: string; score: number }[];
  tutor: { is_on: boolean; needs_yes: boolean; has_data: boolean };
  mails: boolean | null;
  is_adult: boolean;
  pays_apple: boolean;
}

export interface ParentStore {
  mayEmail(request: Request): Promise<boolean>;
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
  requestsSent(account: string, email: string, since: string): Promise<string[]>;
  tryRequest(account: string, id: string): Promise<{ hash: string; email: string } | null>;
  requestWith(token: string): Promise<{ id: string; account_id: string } | null>;
  agree(request: string): Promise<boolean>;
  parentsToConfirm(count: number): Promise<Unconfirmed[]>;
  parentConfirmed(yes: Unconfirmed, mail: string): Promise<void>;
  addLink(link: { token: string; email: string; made_at: string }): Promise<void>;
  forgetLink(token: string): Promise<void>;
  linkWith(token: string): Promise<{ email: string; made_at: string } | null>;
  linksSent(email: string, since: string): Promise<string[]>;
  parentsPage(email: string): Promise<ParentsStudent[]>;
  setTutor(account: string, isOn: boolean): Promise<void>;
  setMails(account: string, isOn: boolean): Promise<void>;
  clearTutor(account: string): Promise<void>;
  forget(student: { account_id: string; parent_email: string }): Promise<void>;
}

export const createParents = (
  store: ParentStore,
  mailer: Mailer | null,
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
    if (sent[0] && now() < Date.parse(sent[0]) + SEND_AGAIN_MS) {
      throw new Refusal(429, "Wait a minute before asking for another email");
    }
    if (sent.length >= MOST_MAILS_A_DAY) {
      throw new Refusal(429, `We already sent ${MOST_MAILS_A_DAY} emails today. Try again tomorrow`);
    }
  };

  const send = async (mail: Mail) => {
    if (!mailer) throw new Refusal(403, "We can't send emails right now");
    await sendMail(mailer, mail);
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
      if (request && asked) {
        return {
          state: "asked",
          email: asked,
          waits,
          is_adult,
          id: request,
          needs_code: !needsNoCode(yes, asked, is_adult),
        };
      }
      return { state: "none", email: parent_email, waits };
    },

    async ask(request: Request, account: string) {
      const yes = await store.parentsYes(account, true);
      if (yes.agreed) throw new Refusal(409, "A parent already gave permission");
      const body = await readBody(request);
      const is_adult = body.is_adult === true && !yes.parent_email;
      const typed = is_adult ? yes.account_email?.toLowerCase() : readEmail(body.email);
      const email = yes.parent_email?.toLowerCase() ?? typed;
      if (!email) throw new Refusal(422, "Check the email address");
      refuseTooMany(await store.requestsSent(account, email, ago(24 * HOUR_MS)));
      if (!(await store.mayEmail(request))) throw new Refusal(429, BUSY_CONNECTION);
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
        if (typeof body.code !== "string" || (await hashOf(id, body.code)) !== found.hash) {
          throw new Refusal(422, "That's not the right code. Check our latest email");
        }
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
      if (!(await store.mayEmail(request))) throw new Refusal(429, BUSY_CONNECTION);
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
