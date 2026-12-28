// A tutor for competition math, which guides a student with questions. It is for members, once a parent
// has said yes: see permission.ts. The database function `tutor_access_of` decides who gets in.
//
//   GET  /tutor?chat=…                   what this account may do (`access`). With access also a
//                                        conversation, or the latest, and whether the model can be reached
//   GET  /tutor/chats                    the names of all conversations, the newest first
//   GET  /tutor/photo?id=…               the small copy of a photo in a conversation
//   POST /tutor/say { chat, text, photo, small, again }  the next message. Without `chat` it starts a
<<<<<<< HEAD
//                                        conversation. `again` is the large photo of an earlier message
=======
//                                        conversation, whose id the app may choose as `id`. `again` is the
//                                        large photo of an earlier message
//
// A message is saved before the tutor thinks, so whoever leaves finds it again. Until the answer is there,
// the last message has `waiting`, and `failed` if none came. Sending it again then takes its place.
>>>>>>> origin/main
//
// A conversation is about one request. A message that brings something new isn't answered there:
// sort.ts finds out, before the tutor's words are used, and the answer has `new_chat` with what to ask in
// a new conversation. Of several questions that come at once, the student first chooses one: see pick.ts.
//
// A student can't delete a conversation (the owner's wish, December 2026). Deleting the account does it,
// and so does a parent who takes the permission back. To remove one when a parent asks, delete its row in
// tutor_chats.
//
// Three more are for looking after it. They need a pass in the header `x-tutor-pass`: a row in
// private.tutor_passes, which only someone who can write to the database can make, good for a day.
//
//   POST /tutor/try { chat, text, photo, teacher }  like `say`, but saves nothing and shows its notes
//   POST /tutor/ask { model, … }         one `Order` to a model, to try new words before a deploy
//
// The makers and sellers of the models have rules about children, and so does the law: see anthropic.ts.

import { HEADERS, readBody, Refusal, reply } from "../contest/http.ts";
import type { Mailer } from "../contest/mail.ts";
import type { Engine, Page } from "./library.ts";
import { createPermission, type PermissionStore } from "./permission.ts";
import { type Model, ModelError, type Photo } from "./model.ts";
import { pick, PICK_TITLE, PICK_WORDS } from "./pick.ts";
import { drawProblem } from "./picture.ts";
import type { See } from "./see.ts";
import { type Notes, solve } from "./solve.ts";
import { nameChat, shorten, sort } from "./sort.ts";
import { type Message, teach, transcript } from "./teach.ts";

const MOST_LETTERS = 4000;
const MOST_MESSAGES = 200;
/** In base64. The app makes photos smaller first. */
const MOST_PHOTO = 4_000_000;
/** Of the copy that is kept, in base64: about 1000 pixels wide. */
const MOST_SMALL = 400_000;
/** The tutor's first replies can still make the request clearer. After that its name stays. */
const NAMED_FOR = 3;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Supabase ends a request after 150 seconds. */
const MOST_MS = 140_000;
/** After that no answer comes any more, also if the function was stopped in the middle. */
const MOST_WAIT_MS = 160_000;

export interface Setup {
  /** Solves, sorts, checks, draws the problem and names the chat. */
  model: string;
  /** Writes the tutor's words. */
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
  notes: Notes | null;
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
  /** Makes a new conversation. Fails if another account has one with this id. */
  begin(user: string, chat: Chat): Promise<void>;
  /** Changes one of this account. If it was deleted, it stays away. */
  save(user: string, chat: Chat): Promise<void>;
  chats(user: string): Promise<{ id: string; title: string; updated_at: string }[]>;
  /** Only from a conversation of this account. */
  photo(user: string, id: string): Promise<Photo | null>;
  savePhoto(chat: string, id: string, photo: Photo): Promise<void>;
  pages(): Promise<Page[]>;
  /** What a page teaches, as plain text. */
  lesson(name: string): Promise<string | null>;
  /** What a try with this pass runs with, or null if the pass isn't good. */
  setupFor(pass: string): Promise<Setup | null>;
}

const NEW_WORDS = {
  first: "That’s something new, so it needs its own chat.",
  again: "Each chat is for one problem or idea. Start a new one, and we’ll do it there.",
  rest: "The other question needs its own chat.",
};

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
 * The copy of a photo that is kept. The app draws it anew, so nothing says where or with what it was
 * taken. One that still has such data isn't kept.
 */
const readSmall = (value: unknown): Photo | null => {
  try {
    const small = readPhoto(value);
    if (small?.type !== "image/jpeg" || small.data.length > MOST_SMALL) return null;
    const data = withoutData(atob(small.data));
    return /Exif\0|ns\.adobe\.com|Photoshop/.test(data) ? null : { ...small, data: btoa(data) };
  } catch {
    return null;
  }
};

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);

export const createHandler = (
  store: Store,
  engine: Engine,
  /** Null without a key. */
  createModel: ((name: string, spend: (dollars: number) => Promise<void>) => Model) | null,
  mailer: Mailer | null = null,
  now = Date.now,
  /** Without it, nobody looks at the drawings. */
  see: See | null = null,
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
<<<<<<< HEAD
    messages: messages.map(({ insight: _, sketch: __, elsewhere: ___, here: ____, choices, page, ...message }) => {
      const found = pages.find(({ name }) => name === page);
=======
    messages: messages.map(({ insight: _, sketch: __, elsewhere: ___, here: ____, choices, sent, failed, page, ...message }) => {
      const found = pages.find(({ name }) => name === page);
      const state = stateOf({ ...message, sent, failed });
>>>>>>> origin/main
      return {
        ...message,
        ...(found && { page: found }),
        // Then the app sends the large photo once more, as `again`, because only a small copy is kept.
        ...(message.who === "tutor" && choices && { asks_which: true }),
<<<<<<< HEAD
=======
        ...(state && { [state]: true }),
>>>>>>> origin/main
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
    chat: Pick<Chat, "notes" | "messages"> & { title?: string },
    body: Record<string, unknown>,
    /** Where its photo will be kept. */
    photoId?: string,
    /** Saves the student's message, before anything that takes long. */
    begin?: (asked: Message) => Promise<void>,
  ) => {
    if (!createModel) throw new Refusal(409, "The tutor has no key for its AI model yet");
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const photo = readPhoto(body.photo);
    /** The photo of an earlier message in its full size. */
    const again = readPhoto(body.again);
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
    const model = createModel(setup.model, spendFor(user));
    const teacher = createModel(setup.teacher, spendFor(user));

    const asked: Message = { who: "student", text, ...(photo && { has_photo: true, ...(photoId && { photo: photoId }) }) };
    await begin?.(asked);
    const pages = await store.pages();
    const known = chat.messages.filter((x) => !x.elsewhere).map(({ here, ...x }) => ({ ...x, text: here ?? x.text }));
    const told = known.filter(({ who }) => who === "tutor").length;
    /** Questions that the tutor has just asked to choose from. */
    const waiting = chat.messages.findLast(({ who }) => who === "tutor")?.choices;
    const title = waiting ? "" : chat.title ?? "";
    // With notes, the question of this conversation is known, and sort.ts sends others away. The cheap model
    // once took a worksheet with 13 questions for one, so the strong one looks at photos.
    const picking = chat.notes ? null : pick(photo ? teacher : model, waiting ?? [], [...known, asked], photo, photoId, timeLeft);
    picking?.catch(() => {});

    /** The tutor's words, which know nothing of what was sent elsewhere. */
    const answer = async (here: string, photo?: Photo, isCounted = true, from = photoId) => {
      const messages = [...known, { ...asked, text: here }];
      // Solving from a photo costs more, so that waits until it is clear that there is one question.
      if (!isCounted && photo && (await picking)?.choices.length) return { notes: null, message: null, title: null };
      const solveIt = async () => {
        const newest = transcript(messages.slice(-6));
        const [solved, picture] = await Promise.all([
          // The cheap model often misreads a figure, and then needs longer because its tries disagree.
          solve(photo ? teacher : model, { pages, engine, lesson: store.lesson }, newest, photo, timeLeft),
          drawProblem(teacher, newest, photo, timeLeft, see).catch((error) => {
            // It only helps, so the tutor goes on without it.
            console.error("the problem wasn't drawn", error);
            return null;
          }),
        ]);
        return solved && { ...solved, ...(picture && { picture }), ...(photo && from && { photo: from }) };
      };
      const naming = told < NAMED_FOR
        ? nameChat(model, title, chat.notes?.problem, messages, photo, timeLeft)
        : null;
      const notes = chat.notes ?? await solveIt();
      // Its figure is needed again, such as when the student says that a drawing is wrong.
      const earlier = user && !photo && notes?.picture && notes.photo
        ? await store.photo(user, notes.photo).catch(() => null)
        : null;
      // For several questions at once these words would be thrown away.
      if (!isCounted && (await picking)?.choices.length) return { notes, message: null, title: null };
      const { message } = await teach(model, teacher, setup.instructions, notes, messages, pages, photo ?? earlier ?? undefined, timeLeft, see);
      return { notes, message, title: await naming };
    };

    // While questions wait, only the chosen one is worth solving.
    const answering = waiting ? null : answer(text, photo, false);
    answering?.catch(() => {});
    // Nothing was asked for until the tutor has said something.
    if (told && !waiting) {
      // Both start at once, so that nobody waits longer. If it is something new, the words are thrown away.
      const { here, elsewhere, isInsisting, photo: from } = await sort(
        model,
        chat.title ?? "",
        chat.notes,
        [...chat.messages, asked],
        photo,
        timeLeft,
      );
      const before = isInsisting ? chat.messages.findLast((x) => x.new_chat)?.new_chat : undefined;
      if (elsewhere !== null) {
        const kept = photo ? photoId : from;
        const new_chat = before ?? { text: elsewhere, ...((photo || from) && { has_photo: true, ...(kept && { photo: kept }) }) };
        const sent = { title: chat.title ?? "", notes: chat.notes };
        const rest = here ? await answer(here, photo) : null;
        if (rest?.message)
          return {
            title: rest.title ?? sent.title,
            notes: rest.notes,
            messages: [
              ...chat.messages,
              { ...asked, here: here! },
              { ...rest.message, text: `${rest.message.text}\n${NEW_WORDS.rest}`, new_chat },
            ],
          };
        return {
          ...sent,
          messages: [
            ...chat.messages,
            { ...asked, elsewhere: true },
            { who: "tutor", text: before ? NEW_WORDS.again : NEW_WORDS.first, elsewhere: true, new_chat } as Message,
          ],
        };
      }
    }

    const picked = await picking;
    if (picked?.kind === "several") {
      const words = waiting ? PICK_WORDS.again : PICK_WORDS.first;
      return {
        title: PICK_TITLE,
        notes: null,
        messages: [
          ...chat.messages,
          { ...asked, elsewhere: true },
          { who: "tutor", text: words, elsewhere: true, choices: picked.choices } as Message,
        ],
      };
    }
    // To what isn't math it says nothing, and the questions wait on.
    if (waiting && picked?.kind === "none")
      return { title: chat.title ?? PICK_TITLE, notes: null, messages: [...chat.messages, { ...asked, elsewhere: true }] };

    const chosen = picked?.chosen;
    if (chosen) {
      asked.here = [chosen.text, picked.work].filter(Boolean).join("\n\n");
      asked.choices = picked.choices;
    }
    // The photo came with an earlier message. Without its copy, the words say what it shows.
    const earlier = photo || !chosen
      ? null
      : again ?? (user && chosen.photo ? await store.photo(user, chosen.photo).catch(() => null) : null);
    const isAnswered = answering && !chosen;
    const { notes, message, title: name } = await (isAnswered ? answering : answer(asked.here ?? text, photo ?? earlier ?? undefined, true, chosen?.photo ?? photoId));
    return {
      title: shorten(name ?? (told && title || asked.here || text || title || "Photo")),
      notes,
      messages: [...chat.messages, asked, ...(message ? [message] : [])],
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

    const chat: Chat = found ?? { id: isNamed ? body.id as string : crypto.randomUUID(), title: "", notes: null, messages: [] };
    if (last && state === "failed") {
      const { sent: _, failed: __, ...unanswered } = last;
      const isAgain = last.text === text && !!last.has_photo === !!body.photo;
      chat.messages = [...chat.messages.slice(0, -1), ...(isAgain ? [] : [unanswered])];
    }
    const small = body.photo ? readSmall(body.small) : null;
    const photoId = small ? crypto.randomUUID() : undefined;
    const saveWith = (asked: Message) => ({ ...chat, messages: [...chat.messages, asked] });
    let saved: Message | null = null;
    try {
      const next = await goOn(user, setup, chat, body, photoId, async (asked) => {
        const waiting = saveWith({ ...asked, sent: new Date(now()).toISOString() });
        await (found ? store.save(user, waiting) : store.begin(user, waiting));
        saved = { ...asked };
        if (small && photoId)
          await store.savePhoto(chat.id, photoId, small).catch((error) => {
            // The conversation goes on without it.
            console.error("the photo wasn't kept", error);
          });
      });
      await store.save(user, { id: chat.id, ...next });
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
    const { chat, model = setup.model, teacher = setup.teacher, ...body } = await request.json();
    if (!(await store.mayTest())) throw new Refusal(429, "Today’s limit for tests is reached");
    if (route === "POST /ask") return { answer: await createModel(model, spendFor(null))(body) };
    return goOn(null, { ...setup, teacher }, chat ?? { notes: null, messages: [] }, body);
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
