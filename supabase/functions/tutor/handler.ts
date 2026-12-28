// A tutor for competition math, which guides a student with questions. It is for members, once a parent
// has said yes: see permission.ts. The database function `tutor_access_of` decides who gets in.
//
//   GET  /tutor?chat=…                   what this account may do (`access`). With access also a
//                                        conversation, or the latest, and whether the model can be reached
//   GET  /tutor/chats                    the names of all conversations, the newest first
//   GET  /tutor/photo?id=…               a photo in a conversation
//   POST /tutor/say { chat, text, photo }  the next message. Without `chat` it starts a
//                                        conversation, whose id the app may choose as `id`
//
// A message is saved before the tutor thinks, so whoever leaves finds it again. Until the answer is there,
// the last message has `waiting`, and `failed` if none came. Sending it again then takes its place.
//
// One model has the whole conversation: see talk.ts. A conversation is about one request. What else a student
// brings isn't answered there, and the answer has `new_chat` with what to ask in a new conversation.
//
// With a code from an email to the parent, all of it can be cleared at once, never one conversation (the owner's wish, December 2026). Deleting
// the account does the same, and so does a parent who takes the permission back.
//
// Three more are for looking after it. They need a pass in the header `x-tutor-pass`: a row in
// private.tutor_passes, which only someone who can write to the database can make, good for a day.
//
//   POST /tutor/try { chat, text, photo, teacher, instructions, note }  like `say`, but saves nothing and shows `talk`
//   POST /tutor/ask { model, … }         one `Order` to a model, to try new words before a deploy
//
// The makers and sellers of the models have rules about children, and so does the law: see anthropic.ts.

import { HEADERS, readBody, Refusal, reply } from "../contest/http.ts";
import type { Mailer } from "../contest/mail.ts";
import type { Engine, Page } from "./library.ts";
import { createPermission, type PermissionStore } from "./permission.ts";
import { type Claude, askOnce } from "./anthropic.ts";
import { ModelError, type Order, type Photo } from "./model.ts";
import { see as drawn, type See } from "./see.ts";
import { converse, keep, type Kept, type Message, recall, shorten, transcript } from "./talk.ts";

const MOST_LETTERS = 4000;
const MOST_MESSAGES = 200;
/** In base64. The app makes photos smaller first. */
const MOST_PHOTO = 4_000_000;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Supabase ends a request after 150 seconds. */
const MOST_MS = 140_000;
/** After that no answer comes any more, also if the function was stopped in the middle. */
const MOST_WAIT_MS = 160_000;

export interface Setup {
  /** The model that has the whole conversation. */
  teacher: string;
  instructions: string;
}

/** For a student whose parent asked us to turn the tutor off. */
const TURNED_OFF = "A parent asked us to turn the tutor off. To turn it on again, they can email support@numblitz.app";

/**
 * `member` is for someone without the membership, also when nobody is signed in, and `permission` for a
 * member whose parent hasn't said yes. `off` is for a member whose parent emailed us to turn the tutor off:
 * the migration `turn_off_tutor_for_parents` in numblitz-app says how.
 */
export interface Access {
  access: "member" | "off" | "permission" | "open";
  /** The parent's address, if one signed up a student. */
  parent_email: string | null;
  /** The student's first name, if we know it. */
  name: string | null;
  /** Only with access. */
  setup: Setup | null;
}

export interface Chat {
  id: string;
  title: string;
  /** What the model knows of it. Missing for a conversation from before, and where nobody needs it. */
  talk?: Kept | null;
  messages: Message[];
}

export interface Store extends PermissionStore {
  userId(request: Request): Promise<string | null>;
  /** Null for someone who isn't signed in. `countsPayment` is false in an app where a payment counts for nothing. */
  access(user: string | null, countsPayment: boolean): Promise<Access>;
  /** Counts one message of an account. `reached` says which limit of today doesn't allow it. */
  count(user: string): Promise<{ reached: "messages" | "dollars" | null; most: number }>;
  /** Tests, which use a pass, have a limit of their own. */
  mayTest(): Promise<boolean>;
  /** What an answer of the model cost. Null for a test. */
  spend(user: string | null, dollars: number): Promise<void>;
  latest(user: string): Promise<Chat | null>;
  chat(user: string, id: string): Promise<Chat | null>;
  /** What the model knows of one, which is long. */
  talk(user: string, id: string): Promise<Kept | null>;
  /** Makes a new conversation. Fails if another account has one with this id. */
  begin(user: string, chat: Chat): Promise<void>;
  /** Changes one of this account. Without `talk` that stays as it was. If it was deleted, it stays away. */
  save(user: string, chat: Chat): Promise<void>;
  chats(user: string): Promise<{ id: string; title: string; updated_at: string }[]>;
  /** Only from a conversation of this account. */
  photo(user: string, id: string): Promise<Photo | null>;
  savePhoto(chat: string, id: string, photo: Photo): Promise<void>;
  /** The tutor's note about a student. Empty when there is none yet. */
  note(user: string): Promise<string>;
  /** Changes nothing for an account without one. */
  saveNote(user: string, note: string): Promise<void>;
  pages(): Promise<Page[]>;
  /** What a page teaches, as plain text. */
  lesson(name: string): Promise<string | null>;
  /** What a try with this pass runs with, or null if the pass isn't good. */
  setupFor(pass: string): Promise<Setup | null>;
}

const MODEL_WORDS = {
  busy: "The AI model is busy or its free limit is used up. Try again in a minute, or tomorrow",
  refused: "The AI model refused the request. Check the key, its credits and the model’s name",
  failed: "The AI model didn’t answer. Send it again",
};

const readPhoto = (value: unknown): Photo | undefined => {
  if (value === undefined || value === null) return undefined;
  const { type, data } = value as Record<string, unknown>;
  if (typeof type !== "string" || !PHOTO_TYPES.includes(type) || typeof data !== "string")
    throw new Refusal(422, "The photo can’t be read");
  if (data.length > MOST_PHOTO) throw new Refusal(422, "The photo is too large");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Refusal(422, "The photo can’t be read");
  return { type, data };
};

/**
 * A JPEG without the parts that can say where, when or with what it was taken. Safari writes such a part
 * into every picture that it draws, even if only its size is in there. The colors (APP2, APP14) stay.
 */
const withoutData = (jpeg: string) => {
  let kept = jpeg.slice(0, 2), at = 2;
  if (kept !== "\xff\xd8") return jpeg;
  while (jpeg.charCodeAt(at) === 0xff && at + 4 <= jpeg.length) {
    const marker = jpeg.charCodeAt(at + 1);
    // From here on it is the picture itself.
    if (marker === 0xda) break;
    const end = at + 2 + jpeg.charCodeAt(at + 2) * 256 + jpeg.charCodeAt(at + 3);
    const isData = marker === 0xfe || (marker > 0xe0 && marker <= 0xef && marker !== 0xe2 && marker !== 0xee);
    if (!isData) kept += jpeg.slice(at, end);
    at = end;
  }
  return kept + jpeg.slice(at);
};

/**
 * What is kept of a photo: all of it, because small print can't be read in a smaller copy. The app draws
 * it anew, so nothing says where or with what it was taken. One that still has such data isn't kept.
 */
const toKeep = (value: unknown): Photo | null => {
  try {
    const photo = readPhoto(value);
    if (photo?.type !== "image/jpeg") return null;
    const data = withoutData(atob(photo.data));
    return /Exif\0|ns\.adobe\.com|Photoshop/.test(data) ? null : { ...photo, data: btoa(data) };
  } catch {
    return null;
  }
};

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);

export const createHandler = (
  store: Store,
  engine: Engine,
  /** Null without a key. */
  createModel: ((name: string, spend: (dollars: number) => Promise<void>) => Claude) | null,
  mailer: Mailer | null = null,
  now = Date.now,
  see: See = drawn,
) => {
  const permission = createPermission(store, mailer, (status, message) => new Refusal(status, message), now);

  const stateOf = ({ sent, failed }: Message) => {
    if (sent && now() - Date.parse(sent) < MOST_WAIT_MS) return "waiting";
    return sent || failed ? "failed" : null;
  };

  /** What the app may see: neither the answer nor what the tutor thinks of the student. */
  const show = ({ id, title, messages }: Chat, pages: Page[]) => ({
    id,
    title,
    messages: messages.map(({ who, text, has_photo, photo, figure, page, new_chat, sent, failed }) => {
      const found = pages.find(({ name }) => name === page);
      const state = stateOf({ who, text, sent, failed });
      return {
        who,
        text,
        ...(has_photo && { has_photo }),
        ...(photo && { photo }),
        ...(figure && { figure }),
        ...(new_chat && { new_chat }),
        ...(found && { page: found }),
        ...(state && { [state]: true }),
      };
    }),
  });

  const read = async (user: string, id: unknown) => {
    const chat = isId(id) ? await store.chat(user, id) : null;
    if (!chat) throw new Refusal(404, "This conversation is gone. Start a new one");
    return chat;
  };

  const spendFor = (user: string | null) => (dollars: number) =>
    // The student gets the answer all the same.
    store.spend(user, dollars).catch((error) => console.error("a cost wasn't counted", error));

  /** The conversation after the student's next message, not saved yet. */
  const goOn = async (
    /** Null for a test. */
    user: string | null,
    setup: Setup,
    chat: Pick<Chat, "messages" | "talk"> & { title?: string },
    body: Record<string, unknown>,
    /** Its photo as it will be kept, and where. */
    kept?: { id: string; photo: Photo },
    /** Saves the student's message, before anything that takes long. */
    begin?: (asked: Message) => Promise<void>,
  ) => {
    if (!createModel) throw new Refusal(409, "The tutor has no key for its AI model yet");
    const text = typeof body.text === "string" ? body.text.trim() : "";
    // The model sees it as it is kept, so that the next time it finds the conversation as it was.
    const photo = kept?.photo ?? readPhoto(body.photo);
    if (!text && !photo) throw new Refusal(422, "Type something first");
    if (text.length > MOST_LETTERS) throw new Refusal(422, "This message is too long");
    if (chat.messages.length >= MOST_MESSAGES)
      throw new Refusal(422, "This conversation is too long. Start a new one");

    const end = now() + MOST_MS;
    const timeLeft = () => Math.max(1000, end - now());
    if (user) {
      const { reached, most } = await store.count(user);
      if (reached === "messages")
        throw new Refusal(429, `You’ve reached today’s limit of ${most} messages. You can go on after midnight, Central Time`);
      if (reached)
        throw new Refusal(429, "The tutor has reached its limit for today, for everyone. It’s back after midnight, Central Time");
    }

    const asked: Message = { who: "student", text, ...(photo && { has_photo: true, ...(kept && { photo: kept.id }) }) };
    await begin?.(asked);

    // A photo that can't be saved isn't kept in the conversation either.
    const photos = new Map(user && photo ? [[photo.data, kept?.id ?? ""]] : []);
    const past = chat.talk ?? { knows: 0, talk: [] };
    const [note, pages, before] = await Promise.all([
      // The tutor can do without it.
      user
        ? store.note(user).catch((error) => {
          console.error("the note wasn't read", error);
          return null;
        })
        : typeof body.note === "string" ? body.note : null,
      store.pages(),
      recall(past, async (id) => {
        const found = user && id ? await store.photo(user, id) : null;
        if (found) photos.set(found.data, id);
        return found;
      }),
    ]);
    const missed = chat.messages.slice(past.knows);
    const { talk, said } = await converse(
      {
        claude: createModel(setup.teacher, spendFor(user)),
        instructions: setup.instructions,
        library: { pages, engine, lesson: store.lesson },
        see,
        timeLeft,
      },
      before,
      missed.length ? `[EARLIER IN THIS CHAT]\n${transcript(missed)}\n\n[NOW]\n${text}` : text,
      photo,
      note === null ? undefined : { text: note, isKnown: past.note === note },
    );

    const messages = [...chat.messages, asked];
    if (said.text || said.elsewhere) {
      const shown = messages.findLast((x) => x.has_photo)?.photo;
      messages.push({
        who: "tutor",
        text: said.text,
        ...(said.figure && { figure: said.figure }),
        ...(said.page && { page: said.page }),
        ...(said.elsewhere && {
          new_chat: {
            text: said.elsewhere.text,
            ...(said.elsewhere.has_photo && { has_photo: true, ...(shown && { photo: shown }) }),
          },
        }),
      });
    }
    return {
      title: shorten(said.title || chat.title || text || "Photo"),
      messages,
      talk: keep(talk, messages.length, photos, said.note ?? note ?? undefined),
      note: said.note,
    };
  };

  const say = async (user: string, setup: Setup, body: Record<string, unknown>) => {
    const isNamed = !isId(body.chat) && isId(body.id);
    // A conversation that the app has named can be there already, if the answer to its first message got lost.
    const found = body.chat === undefined || body.chat === null
      ? isNamed ? await store.chat(user, body.id as string) : null
      : await read(user, body.chat);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const last = found?.messages.at(-1);
    const state = last && stateOf(last);
    if (state === "waiting") throw new Refusal(409, "The tutor is still working on your last message");
    if (found && isNamed && !state && found.messages[0]?.text === text) return show(found, await store.pages());

    if (found) found.talk = await store.talk(user, found.id);
    const chat: Chat = found ?? { id: isNamed ? body.id as string : crypto.randomUUID(), title: "", messages: [] };
    if (last && state === "failed") {
      const { sent: _, failed: __, ...unanswered } = last;
      const isAgain = last.text === text && !!last.has_photo === !!body.photo;
      chat.messages = [...chat.messages.slice(0, -1), ...(isAgain ? [] : [unanswered])];
    }
    const photo = toKeep(body.photo);
    const kept = photo ? { id: crypto.randomUUID(), photo } : undefined;
    const saveWith = (asked: Message) => ({ id: chat.id, title: chat.title, messages: [...chat.messages, asked] });
    let saved: Message | null = null;
    try {
      const { note, ...next } = await goOn(user, setup, chat, body, kept, async (asked) => {
        const waiting = saveWith({ ...asked, sent: new Date(now()).toISOString() });
        await (found ? store.save(user, waiting) : store.begin(user, waiting));
        saved = { ...asked };
        if (kept)
          await store.savePhoto(chat.id, kept.id, kept.photo).catch((error) => {
            // The conversation goes on without it.
            console.error("the photo wasn't kept", error);
          });
      });
      await store.save(user, { id: chat.id, ...next });
      // Not if all was cleared while the tutor was thinking.
      if (note && await store.chat(user, chat.id))
        await store.saveNote(user, note).catch((error) => console.error("the note wasn't saved", error));
      return show({ id: chat.id, ...next }, await store.pages());
    } catch (error) {
      if (saved)
        await store.save(user, saveWith({ ...saved as Message, failed: true })).catch((error) => {
          // After a while it counts as failed anyway.
          console.error("a failure wasn't saved", error);
        });
      throw error;
    }
  };

  const lookAfter = async (route: string, pass: string, request: Request) => {
    const setup = isId(pass) ? await store.setupFor(pass) : null;
    if (!setup) return null;
    if (!["POST /try", "POST /ask"].includes(route) || !createModel) return null;
    const { chat, model, teacher = model ?? setup.teacher, instructions = setup.instructions, ...body } = await request.json();
    if (!(await store.mayTest())) throw new Refusal(429, "Today’s limit for tests is reached");
    if (route === "POST /ask") return { answer: await askOnce(createModel(teacher, spendFor(null)), { ...body, instructions } as Order) };
    return goOn(null, { ...setup, teacher, instructions }, chat ?? { messages: [] }, body);
  };

  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { headers: HEADERS });
    const nothing = () => reply({ detail: "Not Found" }, 404);
    const url = new URL(request.url);
    const path = url.pathname
      .replace(/^\/(functions\/v1\/)?tutor/, "")
      .replace(/\/$/, "");
    try {
      const pass = request.headers.get("x-tutor-pass");
      if (pass) {
        const answer = await lookAfter(`${request.method} ${path}`, pass, request);
        return answer ? reply(answer) : nothing();
      }
      const route = `${request.method} ${path}`;
      if (route === "POST /chores") {
        await permission.sendConfirms();
        return reply({ done: true });
      }
      if (route === "GET /permission" || route === "POST /permission/stop") {
        const token = request.method === "GET" ? url.searchParams.get("token") : (await readBody(request)).token;
        if (!isId(token)) throw new Refusal(404, "This link no longer works");
        return reply(await (request.method === "GET" ? permission.show(token) : permission.stop(token)));
      }
      const user = await store.userId(request);
      // iPhone apps that sell the membership say "ios-store". In others, what was paid elsewhere may not
      // open anything (App Review Guideline 3.1.3(b)). `isMember` in contest/handler.ts has the same rule.
      const { access, setup, ...parent } = await store.access(user, request.headers.get("x-numblitz-app") !== "ios");
      // For everyone with a parent's address, also without the tutor.
      if (user && request.method === "POST" && /^\/(parent|delete)\//.test(path)) {
        const { id, code, email } = await readBody(request);
        if (path === "/delete/code") return reply(await permission.sendDeleteCode(user, parent));
        if (path === "/parent/code") return reply(await permission.sendChangeCode(user, parent, email));
        if (!isId(id)) throw new Refusal(422, "An id is missing");
        if (path === "/delete/enter") return reply(await permission.allowDeletion(user, id, code));
        if (path === "/parent/enter") return reply(await permission.enterChange(user, id, code, email));
        if (path === "/parent/finish") return reply(await permission.finishChange(user, id, code));
        return nothing();
      }
      if (access === "off") {
        if (route !== "GET ") throw new Refusal(403, TURNED_OFF);
        // Version 1.4.0 of the iPhone app doesn't know `is_off`. It offers to email a code, and hears why not.
        return reply({ access: "permission", parent_email: null, name: null, is_off: true });
      }
      if (!user || !setup) {
        if (route === "GET ") return reply({ access, ...(access === "permission" && parent) });
        if (!user) throw new Refusal(401, "Sign in first");
        if (access !== "permission") throw new Refusal(402, "The tutor is for members");
        if (route === "POST /permission/code")
          return reply(await permission.sendCode(user, parent, (await readBody(request)).email));
        if (route === "POST /permission/enter") {
          const { id, code } = await readBody(request);
          if (!isId(id)) throw new Refusal(422, "An id is missing");
          return reply(await permission.enter(user, id, code));
        }
        throw new Refusal(403, "First a parent has to give permission");
      }

      // The first answer got lost, and the app sent the code again.
      if (route === "POST /permission/enter") return reply({ agreed: true });
      if (request.method === "GET" && !path) {
        const id = url.searchParams.get("chat");
        const [chat, pages] = await Promise.all([id ? read(user, id) : store.latest(user), store.pages()]);
        return reply({ access, is_ready: !!createModel, chat: chat && show(chat, pages) });
      }
      if (request.method === "GET" && path === "/chats") return reply(await store.chats(user));
      if (route === "POST /clear/code") return reply(await permission.sendClearCode(user, parent.name));
      if (route === "POST /clear/enter") {
        const { id, code } = await readBody(request);
        if (!isId(id)) throw new Refusal(422, "An id is missing");
        return reply(await permission.clear(user, id, code));
      }
      if (request.method === "GET" && path === "/photo") {
        const id = url.searchParams.get("id");
        const photo = isId(id) ? await store.photo(user, id) : null;
        return photo ? reply(photo) : nothing();
      }
      if (request.method !== "POST" || path !== "/say") return nothing();
      return reply(await say(user, setup, await readBody(request)));
    } catch (error) {
      if (error instanceof Refusal) return reply({ detail: error.message }, error.status);
      console.error(path, error);
      // Not a 5xx, because the app would think that it was us and hide the words.
      if (error instanceof ModelError) return reply({ detail: MODEL_WORDS[error.reason] }, 424);
      return reply({ detail: "Internal Server Error" }, 500);
    }
  };
};
