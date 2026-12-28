// Reads and writes conversations in Supabase, with the service key. handler.ts checks who may do what.

import { createRest } from "../contest/rest.ts";
import { retry } from "../problems/retry.ts";
import type { Access, Chat, Setup, Store } from "./handler.ts";
import { type Engine, type Lesson, lessonText, type Page } from "./library.ts";
import type { Kept } from "./talk.ts";
import type { Photo } from "./model.ts";

const CHATS = "tutor_chats?select=id,title,messages";
const PAGES_MS = 10 * 60_000;

export const createStore = (supabaseUrl: string, serviceKey: string): Store => {
  const { send, read, readOne, change, remove, userId } = createRest(supabaseUrl, serviceKey);
  let pages: { rows: Page[]; at: number } | null = null;
  return {
    userId,
    access: async (account, counts_payment) => {
      const response = await retry(() =>
        send("rpc/tutor_access_of", { method: "POST", body: { account, counts_payment } })
      );
      const [{ access, parent_email, name, ...setup }] = (await response.json()) as (Omit<Access, "setup"> & Setup)[];
      return { access, parent_email, name, setup: access === "open" ? setup : null };
    },
    addCode: async (body) => void (await send("tutor_codes", { method: "POST", body })),
    forgetCode: (id) => remove(`tutor_codes?id=eq.${id}`),
    codesSent: async (account, email) => {
      const since = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
      const either = `(account_id.eq.${account},email.eq."${encodeURIComponent(email)}")`;
      const sent = await read<{ sent_at: string }>(
        `tutor_codes?select=sent_at&or=${either}&sent_at=gt.${since}&order=sent_at.desc`,
      );
      return sent.map(({ sent_at }) => sent_at);
    },
    tryCode: async (account, code) =>
      (await (await send("rpc/try_tutor_code", { method: "POST", body: { account, code } })).json())[0] ?? null,
    addPermission: async (body) =>
      void (await retry(() =>
        send("tutor_permissions?on_conflict=account_id", {
          method: "POST",
          body: { ...body, confirm_mail: null },
          prefer: "resolution=merge-duplicates",
        })
      )),
    parentOf: async (account) =>
      (await readOne<{ parent_email: string }>(`tutor_permissions?select=parent_email&account_id=eq.${account}`))
        ?.parent_email ?? null,
    changeParent: async (account, email) =>
      void (await retry(() => send("rpc/change_parent_email", { method: "POST", body: { account, email } }))),
    allowDeletion: async (account) =>
      void (await retry(() => send("rpc/allow_account_deletion", { method: "POST", body: { account } }))),
    permissionWith: async (token) =>
      (await (await retry(() => send("rpc/tutor_permission_with", { method: "POST", body: { token } }))).json())[0] ??
        null,
    async stop({ account_id }) {
      // The permission last, so that the link still works if something goes wrong before.
      await remove(`tutor_chats?account_id=eq.${account_id}`);
      await remove(`tutor_notes?account_id=eq.${account_id}`);
      await remove(`tutor_permissions?account_id=eq.${account_id}`);
    },
    unconfirmed: async (most) =>
      (await send("rpc/unconfirmed_tutor_permissions", { method: "POST", body: { most } })).json(),
    confirmed: (account, confirm_mail) =>
      change(`tutor_permissions?account_id=eq.${account}`, { confirm_mail }),
    count: async (account) =>
      (await (await send("rpc/count_tutor_message", { method: "POST", body: { account } })).json())[0],
    mayTest: async () => await (await send("rpc/may_test_tutor", { method: "POST", body: {} })).json(),
    spend: async (account, cost) =>
      void (await send("rpc/add_tutor_cost", { method: "POST", body: { account, cost } })),
    latest: (user) => readOne<Chat>(`${CHATS}&account_id=eq.${user}&order=updated_at.desc&limit=1`),
    chat: (user, id) => readOne<Chat>(`${CHATS}&account_id=eq.${user}&id=eq.${id}`),
    async begin(account_id, { id, title, messages }) {
      // Trying again makes no second one, and never changes one that is there.
      const made = await retry(async () =>
        (await send("tutor_chats?on_conflict=id&select=id", {
          method: "POST",
          body: { id, account_id, title, messages },
          prefer: "resolution=ignore-duplicates,return=representation",
        })).json()
      );
      if (!made.length && !(await readOne(`${CHATS}&account_id=eq.${account_id}&id=eq.${id}`)))
        throw new Error("another account has a conversation with this id");
    },
    talk: async (user, id) =>
      (await readOne<{ talk: Kept | null }>(`tutor_chats?select=talk&account_id=eq.${user}&id=eq.${id}`))?.talk ?? null,
    save: (user, { id, title, messages, talk }) =>
      change(`tutor_chats?id=eq.${id}&account_id=eq.${user}`, {
        title,
        messages,
        ...(talk && { talk }),
        updated_at: new Date().toISOString(),
      }),
    chats: (user) =>
      read(`tutor_chats?select=id,title,updated_at&account_id=eq.${user}&order=updated_at.desc`),
    photo: async (user, id) => {
      const found = await readOne<Photo>(
        `tutor_photos?select=type,data,tutor_chats!inner(account_id)&id=eq.${id}&tutor_chats.account_id=eq.${user}`,
      );
      return found && { type: found.type, data: found.data };
    },
    savePhoto: async (chat, id, { type, data }) =>
      void (await retry(() =>
        send("tutor_photos?on_conflict=id", {
          method: "POST",
          body: { id, chat_id: chat, type, data },
          prefer: "resolution=merge-duplicates",
        })
      )),
    note: async (user) => (await readOne<{ note: string }>(`tutor_notes?select=note&account_id=eq.${user}`))?.note ?? "",
    saveNote: async (account_id, note) =>
      void (await retry(() =>
        send("tutor_notes?on_conflict=account_id", {
          method: "POST",
          body: { account_id, note, updated_at: new Date().toISOString() },
          prefer: "resolution=merge-duplicates",
        })
      )),
    async clear(user) {
      // The note last, because an answer on its way saves one only while its conversation is there.
      await remove(`tutor_chats?account_id=eq.${user}`);
      await remove(`tutor_notes?account_id=eq.${user}`);
    },
    setupFor: async (pass) =>
      (await (await send("rpc/tutor_setup_for", { method: "POST", body: { pass } })).json())[0] ?? null,
    async pages() {
      if (!pages || Date.now() - pages.at > PAGES_MS)
        pages = {
          rows: await read<Page>("tricks_view?select=name,title,category_name,inside&order=name"),
          at: Date.now(),
        };
      return pages.rows;
    },
    async lesson(name) {
      // Hidden pages aren't in this view.
      const found = await readOne<{ lesson: Lesson | null }>(
        `tricks_view?select=lesson&name=eq.${encodeURIComponent(name)}`,
      );
      return found?.lesson ? lessonText(found.lesson) : null;
    },
  };
};

interface FoundSteps {
  solutions: ({ name?: string; steps: { do?: string; math: string[] }[] }[] | null)[];
}

/** The function `problems`, as the app uses it. */
export const createEngine = (supabaseUrl: string): Engine => {
  const ask = async (path: string, body?: unknown) => {
    const response = await fetch(`${supabaseUrl}/functions/v1/problems${path}`, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`problems${path.split("?")[0]} answered ${response.status}`);
    return response.json();
  };
  return {
    async find(text) {
      const { problem, tricks } = await ask(`/search?text=${encodeURIComponent(text)}`) as {
        problem: string | null;
        tricks: { name: string }[];
      };
      return { problem, tricks: tricks.map(({ name }) => name) };
    },
    async steps(trick, question, answer) {
      const value = `$${answer.replaceAll("$", "")}$`;
      const { solutions } = await ask("/steps", {
        trick,
        problems: [{ question, units: "", answer: value }],
      }) as FoundSteps;
      // The trick comes first. A second way is there where it is as easy.
      return solutions[0]?.map(({ name, steps }, i) =>
        [i && `Or: ${name ?? "another way"}`, ...steps.map((step) => [step.do ?? "", ...step.math].join(" ").trim())]
          .filter(Boolean).join("\n")
      ).join("\n") || null;
    },
  };
};
