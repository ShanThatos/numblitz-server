// The emails that ask a parent for permission. US law (COPPA) wants a parent's yes before a child
// takes part: a tap in the first email, and a second email later that says how to take it back.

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
/** Children whose parent never answers are forgotten. The database does it, every hour. */
export const DAYS_TO_ANSWER = 7;

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const write = (to: string, subject: string, paragraphs: string[], button: string, link: string) => ({
  to,
  subject,
  text: [...paragraphs, `${button}: ${link}`, `Privacy policy: ${PRIVACY}`].join("\n\n"),
  html:
    `<div style="max-width:480px;margin:0 auto;font:16px/1.5 sans-serif;color:#121014">` +
    paragraphs.map((text) => `<p>${escape(text)}</p>`).join("") +
    `<p><a href="${link}" style="display:inline-block;padding:14px 22px;border-radius:14px;` +
    `background:#121014;color:#fff;font-weight:bold;text-decoration:none">${escape(button)}</a></p>` +
    `<p><a href="${PRIVACY}" style="color:#5e4b47">Privacy policy</a></p></div>`,
});

type Asked = Pick<Student, "name" | "grade" | "parent_email" | "token">;

const linkFor = ({ token }: Asked) => `${SITE}/tournament/permission?token=${token}`;

const kept = ({ name }: Asked) =>
  "We save this name, the grade, the sign-in email, your email and the test results, only to run " +
  `the tournaments. Others see "${publicName(name)}", the grade and the score.`;

export const askMail = (student: Asked): Mail =>
  write(
    student.parent_email,
    `Can ${student.name} join NumBlitz tournaments?`,
    [
      `Someone signed up ${student.name}, grade ${student.grade}, for NumBlitz math tournaments ` +
      "and gave us your email as the parent's.",
      `${kept(student)} You can take this back and delete it at any time.`,
      `Without a yes, we delete the name and your email after ${DAYS_TO_ANSWER} days.`,
    ],
    "Answer",
    linkFor(student),
  );

export const confirmMail = (student: Asked, at: Date): Mail => ({
  ...write(
    student.parent_email,
    `You said yes for ${student.name}`,
    [
      `You gave permission for ${student.name} to play in NumBlitz tournaments.`,
      kept(student),
      "Wasn't you, or changed your mind? You can take it back and delete it at any time.",
    ],
    "Change my answer",
    linkFor(student),
  ),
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
