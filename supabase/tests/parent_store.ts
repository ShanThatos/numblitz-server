// What parent.ts saves, in memory.

import type { ParentsStudent, ParentStore, Unconfirmed } from "../functions/contest/parent.ts";

const DAY = 24 * 3_600_000;

export const createParentStore = (now: () => number) => {
  /** When each account was made, and what it signs in with. */
  const accounts = new Map<string, { email: string; made: number }>();
  const waiting = new Set<string>();
  const requests: (Parameters<ParentStore["addRequest"]>[0] & { tries: number })[] = [];
  const yeses = new Map<string, { email: string; at: number; mail: string | null; is_adult: boolean }>();
  /** The older yeses, to only competitions or only the tutor, without their second email. */
  const older: Unconfirmed[] = [];
  const links: Parameters<ParentStore["addLink"]>[0][] = [];
  const students = new Map<string, ParentsStudent>();
  const isYoung = ({ sent_at }: { sent_at: string }) => now() < Date.parse(sent_at) + 7 * DAY;
  const remove = <T>(list: T[], is: (item: T) => boolean) => void list.splice(list.findIndex(is), 1);

  const store: ParentStore = {
    parentsYes: async (account, marks) => {
      const { email, made } = accounts.get(account) ?? { email: null, made: 0 };
      const yes = yeses.get(account);
      const is_new = now() < made + DAY;
      if (marks && is_new && !yes) waiting.add(account);
      const latest = requests.findLast((x) => x.account_id === account && isYoung(x));
      return {
        agreed: !!yes,
        parent_email: yes?.email ?? null,
        account_email: email,
        is_new,
        waits: waiting.has(account),
        request: latest?.id ?? null,
        asked: latest?.email ?? null,
        is_adult: yes?.is_adult ?? latest?.is_adult ?? false,
      };
    },
    addRequest: async (request) => void requests.push({ ...request, tries: 0 }),
    forgetRequest: async (id) => remove(requests, (x) => x.id === id),
    requestsSent: async (account, email, since) =>
      requests.filter((x) => (x.account_id === account || x.email === email) && x.sent_at > since)
        .map(({ sent_at }) => sent_at).reverse(),
    tryRequest: async (account, id) => {
      const found = requests.find((x) => x.id === id && x.account_id === account && x.tries < 5 && isYoung(x));
      if (found) found.tries++;
      return found ?? null;
    },
    requestWith: async (token) => requests.find((x) => x.token === token && isYoung(x)) ?? null,
    agree: async (id) => {
      const found = requests.find((x) => x.id === id);
      if (!found) return false;
      yeses.set(found.account_id, { email: found.email, at: now(), mail: null, is_adult: found.is_adult });
      waiting.delete(found.account_id);
      requests.splice(0, requests.length, ...requests.filter((x) => x.account_id !== found.account_id));
      students.set(found.account_id, {
        id: found.account_id,
        name: "Maya Patel",
        grade: 5,
        topics: { done: 0, all: 90 },
        tests: [],
        tutor: { is_on: true, needs_yes: false, has_data: true },
        mails: true,
        is_adult: found.is_adult,
        pays_apple: false,
      });
      return true;
    },
    parentsToConfirm: async (count) => [
      ...older,
      ...[...yeses].filter(([, { at, mail }]) => !mail && at < now() - DAY)
        .map(([account_id, { email, is_adult }]) =>
          ({ account_id, email, is_adult, name: "Maya Patel", agreed_to: "everything" }) as const
        ),
    ].slice(0, count),
    parentConfirmed: async (yes, mail) => {
      if (yes.agreed_to === "everything") yeses.get(yes.account_id)!.mail = mail;
      else older.splice(older.indexOf(yes), 1);
    },
    addLink: async (link) => void links.push(link),
    forgetLink: async (token) => remove(links, (x) => x.token === token),
    linkWith: async (token) => links.find((x) => x.token === token) ?? null,
    linksSent: async (email, since) =>
      links.filter((x) => x.email === email && x.made_at > since).map(({ made_at }) => made_at).reverse(),
    parentsPage: async (email) =>
      structuredClone([...students.values()].filter(({ id }) => yeses.get(id)?.email === email)),
    setTutor: async (account, isOn) => void (students.get(account)!.tutor.is_on = isOn),
    setMails: async (account, isOn) => void (students.get(account)!.mails = isOn),
    clearTutor: async (account) => void (students.get(account)!.tutor.has_data = false),
    forget: async ({ account_id }) => void (students.delete(account_id), yeses.delete(account_id)),
  };
  return { store, accounts, waiting, requests, yeses, older, links };
};
