// Reads and writes conversations in Supabase, with the service key. handler.ts checks who may do what.

import { createRest } from "../contest/rest.ts";
import { retry } from "../problems/retry.ts";
import type { Chat, Setup, Store } from "./handler.ts";
import type { Photo } from "./model.ts";
import type { Engine } from "./solve.ts";
import type { Page } from "./teach.ts";

const CHATS = "tutor_chats?select=id,title,notes,messages";
const PAGES_MS = 10 * 60_000;

export const createStore = (supabaseUrl: string, serviceKey: string): Store => {
  const { send, read, readOne, change, userId } = createRest(supabaseUrl, serviceKey);
  let pages: { rows: Page[]; at: number } | null = null;
  return {
    userId,
    setup: async (account) => {
      const response = await retry(() =>
        send("rpc/tutor_setup_of", { method: "POST", body: { account } })
      );
      return ((await response.json()) as Setup[]).at(0) ?? null;
    },
    count: async (account) =>
      (await (await send("rpc/count_tutor_message", { method: "POST", body: { account } })).json())[0],
    mayTest: async () => await (await send("rpc/may_test_tutor", { method: "POST", body: {} })).json(),
    spend: async (account, cost) =>
      void (await send("rpc/add_tutor_cost", { method: "POST", body: { account, cost } })),
    latest: (user) => readOne<Chat>(`${CHATS}&account_id=eq.${user}&order=updated_at.desc&limit=1`),
    chat: (user, id) => readOne<Chat>(`${CHATS}&account_id=eq.${user}&id=eq.${id}`),
    async save(user, { id, title, notes, messages }) {
      const values = { title, notes, messages, updated_at: new Date().toISOString() };
      if (id) {
        await change(`tutor_chats?id=eq.${id}&account_id=eq.${user}`, values);
        return id;
      }
      // With its id, so that trying again makes no second one.
      const made = crypto.randomUUID();
      await retry(() =>
        send("tutor_chats?on_conflict=id", {
          method: "POST",
          body: { id: made, account_id: user, ...values },
          prefer: "resolution=merge-duplicates",
        })
      );
      return made;
    },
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
    holder: async (pass) =>
      await (await send("rpc/tutor_pass_holder", { method: "POST", body: { pass } })).json(),
    async pages() {
      if (!pages || Date.now() - pages.at > PAGES_MS)
        pages = {
          rows: await read<Page>("tricks_view?select=name,title,category_name&order=name"),
          at: Date.now(),
        };
      return pages.rows;
    },
  };
};

interface FoundSteps {
  solutions: ({ steps: { do?: string; math: string[] }[] }[] | null)[];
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
      const steps = solutions[0]?.[0]?.steps;
      return steps?.length
        ? steps.map((step) => [step.do ?? "", ...step.math].join(" ").trim()).join("\n")
        : null;
    },
  };
};
