// The emails to parents. US law (COPPA) wants a parent's yes before a child takes part: the code in
// the first email, typed on the website, and a second email later that says how to take it back.

import type { Student } from "./handler.ts";
import { publicName } from "./names.ts";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** When to send it. Without it, now. */
  at?: Date;
}

export interface Mailer {
  /** Gives the id of the email. */
  send(mail: Mail): Promise<string>;
  /** Stops an email that was to be sent later. Does nothing if it is already sent. */
  cancel(id: string): Promise<void>;
}

const SITE = "https://numblitz.shanthatos.dev";
const PRIVACY = "https://shanthatos.dev/numblitz-privacy-policy";
/** How long a code works. */
export const MINUTES_TO_ENTER = 15;

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** Plain on purpose: Gmail filed an email with a button under Promotions. */
const write = (
  { to, subject, code, paragraphs, links }: {
    to: string;
    subject: string;
    code?: string;
    paragraphs: string[];
    links: [name: string, url: string][];
  },
): Mail => ({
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

interface SignUp {
  name: string;
  grade: number;
  email: string;
}

/** Everything the law wants a parent to know before the yes, so check it before making it shorter. */
export const codeMail = ({ name, grade, email }: SignUp, code: string): Mail =>
  write({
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

export const signInMail = (email: string, code: string): Mail =>
  write({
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
  at: Date,
): Mail => ({
  ...write({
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
  }),
  at,
});

/** Sends through Resend, from an address on the website's own domain. */
export const createMailer = (apiKey: string): Mailer => {
  const post = (path: string, body?: unknown) =>
    fetch(`https://api.resend.com/emails${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  return {
    async send({ at, ...mail }) {
      const response = await post("", {
        from: "NumBlitz <tournament@numblitz.shanthatos.dev>",
        ...mail,
        ...(at && { scheduled_at: at.toISOString() }),
      });
      // Only the status: the answer could repeat the address.
      if (!response.ok) throw new Error(`the mail service answered ${response.status}`);
      return ((await response.json()) as { id: string }).id;
    },
    async cancel(id) {
      await (await post(`/${id}/cancel`)).body?.cancel();
    },
  };
};
