// The two emails about a parent's one yes to everything in NumBlitz (the owner's wish, December 29, 2026).
// US law (COPPA, 16 CFR 312.4(c)(1) and 312.5(b)(2)(viii)) says what the first must have, and that a second
// one confirms the yes and says how to take it back.

import { type Mail, write } from "./mail.ts";
import type { AgreedTo, Unconfirmed } from "./parent.ts";

const SITE = "https://numblitz.app";
const PRIVACY: [string, string] = ["Privacy policy", `${SITE}/privacy`];

/** How long the parent has to answer. A new account waits as long, and the database then deletes it. */
export const DAYS_TO_ANSWER = 7;
export const HOURS_OF_LINK = 48;

/**
 * What we save, who sees it and who gets it. In both emails: an iPhone that fills in the code can delete the
 * first one (the owner saw it, December 30, 2026), and the FTC wants the second to have all of it again (COPPA
 * FAQ, I.4). So nothing that a parent needs later may stand only in an email with a code.
 */
const factsOf = (isAdult: boolean, about: AgreedTo = "everything") => {
  const work = {
    everything: `answers, scores, and what ${isAdult ? "you" : "they"} send the AI math tutor`,
    competitions: "answers and scores",
    tutor: "what they send the AI math tutor",
  }[about];
  return [
    isAdult
      ? `We save your name, grade, email and work: ${work}. We use it only to run and improve NumBlitz.`
      : `We save the student’s name, grade, sign-in email and work: ${work}. We use it, with your email, only to ` +
        "run and improve NumBlitz.",
    ...(about === "tutor" ? [] : ["In competitions, others see a first name and initial, the grade and the score."]),
    ...(about === "competitions" ? [] : [
      "The tutor is Claude, an AI by Anthropic. Anthropic gets the chats, photos and the tutor’s notes on how " +
      `${isAdult ? "you learn" : "the student learns"}, but no name or email, and doesn’t train its AI with them.`,
    ]),
  ];
};

/** Everything the law wants a parent to know before the yes, so check it before making it shorter. */
export const askParentMail = (
  { account, email, isWaiting, isAdult }: {
    /** The address that the student signs in with. */
    account: string;
    email: string;
    /** Whether the account is new. It is then deleted without a yes. */
    isWaiting: boolean;
    /** Someone who said to be 18 or older. They get the same facts, in case that isn't true. */
    isAdult: boolean;
  },
  { id, code, token }: { id: string; code: string; token: string },
): Mail =>
  write({
    key: `parent-${id}`,
    to: email,
    subject: `${isAdult ? "Confirm your NumBlitz account." : "Can your student use NumBlitz?"} Your code is ${code}`,
    code,
    paragraphs: [
      isAdult
        ? `${account} signed up for NumBlitz, a competition math website for grades 3 to 8, as an adult who uses it ` +
          "alone. If that’s you, enter the code in NumBlitz. If a child did this, don’t share the code."
        : (account === email
          ? "You signed up a student for NumBlitz, a competition math website for grades 3 to 8. "
          : `${account} signed up for NumBlitz, a competition math website for grades 3 to 8, and gave us your ` +
            "email as their parent’s. ") +
          "We need a parent’s permission first. To give it, enter the code in NumBlitz, or use the link below.",
      ...factsOf(isAdult),
      `You can turn the tutor off and keep everything else. Tomorrow we’ll email you all this again, with a link to ` +
      `${isAdult ? "a page where you can see your" : "your parent page. There you can see their"} progress, ` +
      "change these choices, or delete everything, at any time.",
      isWaiting
        ? `If you don’t agree, do nothing. We’ll save nothing more, and delete both email addresses within ${DAYS_TO_ANSWER} days.`
        : `If you don’t agree, do nothing. We’ll delete this request within ${DAYS_TO_ANSWER} days. To have the account ` +
          "deleted too, reply to this email.",
    ],
    links: isAdult ? [PRIVACY] : [["Give permission", `${SITE}/parent/allow?token=${token}`], PRIVACY],
  });

/** What each yes was for. This email may not claim more. */
const AGREED_TO = {
  everything: "use NumBlitz and its AI math tutor",
  competitions: "take part in NumBlitz virtual competitions in number sense and general math",
  tutor: "use the AI math tutor on NumBlitz",
};

/** The confirming email, a day after the yes, with everything worth keeping. */
export const confirmParentMail = (
  { name, email, is_adult: isAdult, agreed_to }: Omit<Unconfirmed, "account_id">,
  link: string,
): Mail => {
  const [who] = (name ?? "Your student").split(" ");
  return write({
    key: `parent-yes-${link}`,
    to: email,
    subject: isAdult ? "Your NumBlitz account" : "Your NumBlitz parent page",
    paragraphs: isAdult
      ? [
        "You confirmed that you’re an adult who uses NumBlitz and its AI math tutor. You don’t need to do anything.",
        "With the link below, you can see your progress, turn the tutor or our emails off, and delete the tutor " +
        "chats or the whole account.",
        `It works for ${HOURS_OF_LINK} hours. After that, open it again and we’ll email you a new one.`,
        ...factsOf(true),
        "If this wasn’t you, delete the account there, or reply to this email.",
      ]
      : [
      `You gave permission for ${name ? who : "your student"} to ${AGREED_TO[agreed_to]}. You don’t need to do anything.`,
      "On your parent page, you can see their progress, turn the tutor or our emails off, and delete the tutor " +
      "chats or the whole account.",
      `The link works for ${HOURS_OF_LINK} hours. After that, open it again and we’ll email you a new one.`,
      ...factsOf(false, agreed_to),
      "If this wasn’t you, delete the account there, or reply to this email.",
    ],
    links: [[isAdult ? "Open your page" : "Open your parent page", `${SITE}/parent?link=${link}`], PRIVACY],
  });
};

export const parentLinkMail = (email: string, link: string): Mail =>
  write({
    key: `parent-link-${link}`,
    to: email,
    subject: "Your NumBlitz parent page",
    paragraphs: [
      `Here is your new link. It works for ${HOURS_OF_LINK} hours. Please don’t forward it.`,
      "If you didn’t ask for it, you can ignore this email.",
    ],
    links: [["Open your parent page", `${SITE}/parent?link=${link}`], PRIVACY],
  });
