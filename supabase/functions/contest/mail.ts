// The emails to parents. US law (COPPA) wants a parent's yes before a child takes part: the code in
// the first email, typed on the website, and a second email later that says how to take it back.

import { retry } from "../problems/retry.ts";
import type { Student } from "./handler.ts";
import { publicName } from "./names.ts";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Two emails with the same key on the same day are sent once. */
  key: string;
}

export interface Mailer {
  /** Gives the id of the email, and how many we sent since midnight UTC, if there is a limit. */
  send(mail: Mail): Promise<{ id: string; today: number }>;
}

/** The mail service takes no more emails from us today, or this month. */
export class OutOfMail extends Error {}

const SITE = "https://numblitz.shanthatos.dev";
const PRIVACY = "https://numblitz.shanthatos.dev/privacy";
/** How long a code works. */
export const MINUTES_TO_ENTER = 15;

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** Plain on purpose: Gmail filed an email with a button under Promotions. */
const write = (
  { key, to, subject, code, paragraphs, links }: {
    key: string;
    to: string;
    subject: string;
    code?: string;
    paragraphs: string[];
    links: [name: string, url: string][];
  },
): Mail => ({
  key,
  to,
  subject,
  text: [
    ...(code ? [`Your code is ${code}`] : []),
    ...paragraphs,
    ...links.map(([name, url]) => `${name}: ${url}`),
  ].join("\n\n"),
  html:
    `<div style="max-width:480px;font:16px/1.5 sans-serif">` +
    (code ? `<p>Your code is <b style="font-size:24px">${code}</b></p>` : "") +
    paragraphs.map((text) => `<p>${escape(text)}</p>`).join("") +
    links.map(([name, url]) => `<p><a href="${url}">${escape(name)}</a></p>`).join("") +
    `</div>`,
});

const kept = (name: string) =>
  "We save this name, the grade, your email, the sign-in email and the test and practice results, " +
  `only to run the competitions and practice. Others see "${publicName(name)}", the grade and the score.`;

interface SentCode {
  /** Of the row in the database. */
  id: string;
  code: string;
}

interface SignUp {
  name: string;
  grade: number;
  email: string;
}

/** Everything the law wants a parent to know before the yes, so check it before making it shorter. */
export const codeMail = ({ name, grade, email }: SignUp, { id, code }: SentCode): Mail =>
  write({
    key: `code-${id}`,
    to: email,
    subject: `Your NumBlitz code is ${code}`,
    code,
    paragraphs: [
      `It signs up ${name}, grade ${grade}, for NumBlitz virtual number sense competitions. ` +
      `Entering it on our website says that you are the parent or guardian and that ${name} may compete.`,
      `${kept(name)} You can take this back and delete it at any time.`,
      `We need your permission for this. The code works for ${MINUTES_TO_ENTER} minutes. Not you, or ` +
      "don't agree? Do nothing. Without the code nobody is signed up, we collect nothing more, and " +
      "we delete the name and your email within 2 days. Our email service deletes its copy of this " +
      "email after 30 days.",
    ],
    links: [["Privacy policy", PRIVACY]],
  });

export const signInMail = (email: string, { id, code }: SentCode): Mail =>
  write({
    key: `code-${id}`,
    to: email,
    subject: `Your NumBlitz code is ${code}`,
    code,
    paragraphs: [
      `It signs you in to NumBlitz and works for ${MINUTES_TO_ENTER} minutes. Not you? Do nothing.`,
    ],
    links: [],
  });

export const confirmMail = (
  { name, parent_email, token }: Pick<Student, "name" | "parent_email" | "token">,
): Mail =>
  write({
    key: `confirm-${token}`,
    to: parent_email,
    subject: `${name} can compete on NumBlitz`,
    paragraphs: [
      `You gave permission for ${name} to take part in NumBlitz virtual number sense ` +
      "competitions. You don't need to do anything.",
      kept(name),
      "Wasn't you, or changed your mind? You can take it back at any time. That deletes the " +
      "account and everything in it, quiz scores too.",
    ],
    links: [
      ["Take back and delete", `${SITE}/tournament/permission?token=${token}`],
      ["Privacy policy", PRIVACY],
    ],
  });

/** The mail service takes 10 a second, and a whole class can ask for codes at once. */
const WAITS = [1000, 2000, 3000, 4000];

/** Sends through Resend, from an address on the website's own domain. */
export const createMailer = (apiKey: string, send = fetch, waits = WAITS): Mailer => ({
  async send({ key, ...mail }) {
    const attempt = async () => {
      const response = await send("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({ from: "NumBlitz <tournament@numblitz.shanthatos.dev>", ...mail }),
        signal: AbortSignal.timeout(10_000),
      });
      const answer = (await response.json().catch(() => ({}))) as { id: string; name?: string };
      if (response.ok) {
        // Only the free plan has a limit for each day, and tells how much of it is used.
        return { id: answer.id, today: Number(response.headers.get("x-resend-daily-quota") ?? 0) };
      }
      if (answer.name?.endsWith("quota_exceeded")) return new OutOfMail(answer.name);
      // Without the message: it could repeat the address.
      const error = new Error(`the mail service answered ${response.status} ${answer.name}`);
      if (response.status === 429 || response.status >= 500) throw error;
      // The same email would be refused again.
      return error;
    };
    // Up to half as long again, so that a class doesn't ask again all at once.
    const sent = await retry(attempt, waits.map((wait) => wait * (1 + Math.random() / 2)));
    if (sent instanceof Error) throw sent;
    return sent;
  },
});
