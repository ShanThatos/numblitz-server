// The emails with codes and about competitions. Those about a parent's yes to everything are in
// parent_mail.ts, with the second email that follows every yes.

import { retry } from "../problems/retry.ts";
import type { News, Subject } from "./handler.ts";
import { logQuota } from "./quota.ts";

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

const SITE = "https://numblitz.app";
const PRIVACY = "https://numblitz.app/privacy";
const API = "https://uhfwvrttwkpkezltxzpv.supabase.co/functions/v1/contest";
/** How long a code works. */
export const MINUTES_TO_ENTER = 15;

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** Plain on purpose: Gmail filed an email with a button under Promotions. */
export const write = (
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

interface SentCode {
  /** Of the row in the database. */
  id: string;
  code: string;
}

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

const inCentral = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", ...options });
/** "9 AM" or "7:50 PM" */
const hourOf = (iso: string) =>
  inCentral(iso, { hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s/g, " ");
/** "Friday, January 1" */
const dayOf = (iso: string) => inCentral(iso, { weekday: "long", month: "long", day: "numeric" });

const SUBJECTS: Record<Subject, string> = { number_sense: "number sense", math: "general math" };
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** When each test can start, and how long it takes, in paragraphs. */
const planOf = (name: string, { opens_at, tests }: Pick<News, "opens_at" | "tests">) => {
  const [day, from] = [dayOf(opens_at), hourOf(opens_at)];
  const until = ({ closes_at }: { closes_at: string }) =>
    (dayOf(closes_at) === day ? "" : `${dayOf(closes_at)}, `) + hourOf(closes_at);
  const [first] = tests;
  if (tests.length === 1) {
    return [
      `${name} can start the test any time from ${day}, ${from} to ${until(first)} Central Time. ` +
      `It takes ${first.minutes} minutes.`,
    ];
  }
  return [
    `${name} can take one test or both. They open on ${day}, at ${from} Central Time.`,
    ...tests.map((test) =>
      `${capital(SUBJECTS[test.subject])}: ${test.minutes} minutes, start by ${until(test)}.`
    ),
  ];
};

/** The two emails that a parent can stop. No score, place or full name: those stay on the website. */
export const newsMail = (
  { kind, student_id, contest_id, name, parent_email, mail_token, opens_at, tests }: News,
): Mail => {
  const [firstName] = name.split(" ");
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
        subject: `${capital(tests.map(({ subject }) => SUBJECTS[subject]).join(" and "))} competition opens ${dayOf(opens_at)}`,
        paragraphs: planOf(firstName, { opens_at, tests }),
      }
      : {
        subject: "The competition results are out",
        paragraphs: [
          `Sign in to see how ${firstName} did in the competition that opened on ${dayOf(opens_at)}, and go over the solutions.`,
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
        body: JSON.stringify({ from: "NumBlitz <tournament@numblitz.app>", ...mail }),
        signal: AbortSignal.timeout(10_000),
      });
      const answer = (await response.json().catch(() => ({}))) as { id: string; name?: string };
      if (response.ok) {
        logQuota(response);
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
