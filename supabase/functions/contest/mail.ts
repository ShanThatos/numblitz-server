// The emails to parents. US law (COPPA) wants a parent's yes before a child takes part: the code in
// the first email, typed on the website, and a second email later that says how to take it back.

import { retry } from "../problems/retry.ts";
import type { News, Student } from "./handler.ts";
import { publicName } from "./names.ts";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Two emails with the same key on the same day are sent once. */
  key: string;
  headers?: Record<string, string>;
}

export interface Mailer {
  /** Gives the id of the email, and how many we sent since midnight UTC, if there is a limit. */
  send(mail: Mail): Promise<{ id: string; today: number }>;
}

/** The mail service takes no more emails from us today, or this month. */
export class OutOfMail extends Error {}
/** The mail service will never take this email, such as when the address can't be right. */
export class RefusedMail extends Error {}

const SITE = "https://numblitz.shanthatos.dev";
const PRIVACY = "https://numblitz.shanthatos.dev/privacy";
const API = "https://uhfwvrttwkpkezltxzpv.supabase.co/functions/v1/contest";
/** How long a code works. */
export const MINUTES_TO_ENTER = 15;

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** Plain on purpose: Gmail filed an email with a button under Promotions. */
const write = (
  { code, paragraphs, links, ...mail }: Pick<Mail, "key" | "to" | "subject" | "headers"> & {
    code?: string;
    paragraphs: string[];
    links: [name: string, url: string][];
  },
): Mail => ({
  ...mail,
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

const NEWS = "We may email you before a competition and when its results are out. Those emails have a " +
  "link that stops them.";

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
      NEWS,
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
      `It signs you in to NumBlitz and works for ${MINUTES_TO_ENTER} minutes. If you are new, it also ` +
      "makes your account. Not you? Do nothing.",
    ],
    links: [["Privacy policy", PRIVACY]],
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

const inTexas = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", ...options });
/** "9 AM" or "4:50 PM" */
const hourOf = (iso: string) =>
  inTexas(iso, { hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s/g, " ");

/** The two emails that a parent can stop. No score, place or full name: those stay on the website. */
export const newsMail = (
  { kind, student_id, contest_id, name, parent_email, mail_token, opens_at, closes_at, minutes }: News,
): Mail => {
  const [firstName] = name.split(" ");
  const day = inTexas(opens_at, { weekday: "long", month: "long", day: "numeric" });
  const stop = `mail-stop?token=${mail_token}`;
  return write({
    key: `${kind}-${contest_id}-${student_id}`,
    to: parent_email,
    // Mail apps show their own unsubscribe button for these, which sends a POST to this address.
    headers: {
      "List-Unsubscribe": `<${API}/${stop}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    ...(kind === "reminder"
      ? {
        subject: `Number sense competition on ${day}`,
        paragraphs: [
          `${firstName} can compete on ${day}. Start any time from ${hourOf(opens_at)} to ` +
          `${hourOf(closes_at)} Texas time. The test takes ${minutes} minutes.`,
        ],
      }
      : {
        subject: "The competition results are out",
        paragraphs: [
          `Sign in to see how ${firstName} did on ${day}, with the solutions.`,
        ],
      }),
    links: [
      [kind === "reminder" ? "Go to the competition" : "See the results", `${SITE}/tournament`],
      ["Stop these emails", `${SITE}/tournament/${stop}`],
      ["Privacy policy", PRIVACY],
    ],
  });
};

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
      const problem = `the mail service answered ${response.status} ${answer.name}`;
      if (response.status === 429 || response.status >= 500) throw new Error(problem);
      // The same email would be refused again.
      return response.status === 422 ? new RefusedMail(problem) : new Error(problem);
    };
    // Up to half as long again, so that a class doesn't ask again all at once.
    const sent = await retry(attempt, waits.map((wait) => wait * (1 + Math.random() / 2)));
    if (sent instanceof Error) throw sent;
    return sent;
  },
});
