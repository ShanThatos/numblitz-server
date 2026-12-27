// A tutor for competition math, which guides a student with questions. It is being tried out, so only
// the accounts in private.tutor_setup have it. For everyone else it doesn't exist: every request gets
// the same 404.
//
//   GET  /tutor                          the latest conversation, and whether the model can be reached
//   POST /tutor/say { chat, text, photo }  the next message. Without `chat` it starts a conversation
//   POST /tutor/note { chat, index, note }  what the owner would have said instead of a message
//
// Three more are for looking after it. They need a pass in the header `x-tutor-pass`: a row in
// private.tutor_passes, which only someone who can write to the database can make, good for a day.
//
//   GET  /tutor/credit                   what is left to spend on the model
//   POST /tutor/try { chat, text, photo }  like `say`, but saves nothing and shows its notes
//   POST /tutor/ask { model, … }         one `Order` to a model, to try new words before a deploy
//
// No student may use it yet: the makers of the models have rules about children, and so does the law.

import { type Model, ModelError, type Photo } from "./model.ts";
import { drawProblem } from "./picture.ts";
import { type Engine, type Notes, solve } from "./solve.ts";
import { type Message, type Page, teach, transcript } from "./teach.ts";

const MOST_LETTERS = 4000;
const MOST_MESSAGES = 200;
/** In base64. The app makes photos smaller first. */
const MOST_PHOTO = 4_000_000;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Supabase ends a request after 150 seconds. */
const MOST_MS = 140_000;

export interface Setup {
  model: string;
  instructions: string;
}

export interface Chat {
  id: string;
  notes: Notes | null;
  messages: Message[];
}

export interface Store {
  userId(request: Request): Promise<string | null>;
  /** Null for accounts that don't have the tutor. */
  setup(user: string): Promise<Setup | null>;
  /** Counts one question to the model. False when none is left today. */
  count(user: string): Promise<boolean>;
  latest(user: string): Promise<Chat | null>;
  chat(user: string, id: string): Promise<Chat | null>;
  /** Makes the chat if it has no id yet, and gives its id. */
  save(user: string, chat: Omit<Chat, "id"> & { id: string | null }): Promise<string>;
  pages(): Promise<Page[]>;
  /** The account that a pass stands for, or null if it isn't good. */
  holder(pass: string): Promise<string | null>;
}

class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });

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

export const createHandler = (
  store: Store,
  engine: Engine,
  /** Null without a key. */
  createModel: ((name: string) => Model) | null,
  readCredit: (() => Promise<unknown>) | null = null,
  now = Date.now,
) => {
  /** What the app may see: neither the answer nor what the tutor thinks of the student. */
  const show = ({ id, messages }: Chat, pages: Page[]) => ({
    id,
    messages: messages.map(({ insight: _, sketch: __, page, ...message }) => {
      const found = pages.find(({ name }) => name === page);
      return { ...message, ...(found && { page: found }) };
    }),
  });

  const read = async (user: string, id: unknown) => {
    const isId = typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
    const chat = isId ? await store.chat(user, id) : null;
    if (!chat) throw new Refusal(404, "This conversation is gone. Start a new one");
    return chat;
  };

  /** The conversation after the student's next message, not saved yet. */
  const goOn = async (
    user: string,
    setup: Setup,
    chat: Pick<Chat, "notes" | "messages">,
    body: Record<string, unknown>,
  ) => {
    if (!createModel) throw new Refusal(409, "The tutor has no key for its AI model yet");
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const photo = readPhoto(body.photo);
    if (!text && !photo) throw new Refusal(422, "Type something first");
    if (text.length > MOST_LETTERS) throw new Refusal(422, "This message is too long");
    if (chat.messages.length >= MOST_MESSAGES)
      throw new Refusal(422, "This conversation is too long. Start a new one");

    const end = now() + MOST_MS;
    const timeLeft = () => Math.max(1000, end - now());
    const ask = createModel(setup.model);
    const model: Model = async (order) => {
      if (!(await store.count(user)))
        throw new Refusal(429, "That’s all for today. The tutor is back tomorrow");
      return ask(order);
    };

    const messages: Message[] = [
      ...chat.messages,
      { who: "student", text, ...(photo && { has_photo: true }) },
    ];
    const pages = await store.pages();
    // Only the newest messages are about a new problem.
    const solveIt = async () => {
      const newest = transcript(messages.slice(-6));
      const [solved, picture] = await Promise.all([
        solve(model, engine, newest, photo, timeLeft),
        drawProblem(model, newest, photo, timeLeft).catch((error) => {
          // It only helps, so the tutor goes on without it.
          console.error("the problem wasn't drawn", error);
          return null;
        }),
      ]);
      return solved && { ...solved, ...(picture && { picture }) };
    };
    let notes = chat.notes ?? await solveIt();
    const next = (stopsAtNew: boolean) =>
      teach(model, setup.instructions, notes, messages, pages, photo, timeLeft, stopsAtNew);
    let answer = await next(!!chat.notes);
    if (answer.isNewProblem) {
      notes = await solveIt() ?? notes;
      answer = await next(false);
    }

    return { notes, messages: answer.message ? [...messages, answer.message] : messages };
  };

  const say = async (user: string, setup: Setup, body: Record<string, unknown>) => {
    const isNew = body.chat === undefined || body.chat === null;
    const chat = isNew ? { id: null, notes: null, messages: [] } : await read(user, body.chat);
    const next = await goOn(user, setup, chat, body);
    const id = await store.save(user, { id: chat.id, ...next });
    return show({ id, ...next }, await store.pages());
  };

  const lookAfter = async (route: string, pass: string, request: Request) => {
    const user = /^[0-9a-f-]{36}$/.test(pass) ? await store.holder(pass) : null;
    const setup = user && await store.setup(user);
    if (!user || !setup) return null;
    if (route === "GET /credit" && readCredit) return readCredit();
    if (!["POST /try", "POST /ask"].includes(route) || !createModel) return null;
    const { chat, model = setup.model, ...body } = await request.json();
    if (route === "POST /ask")
      return await store.count(user) ? { answer: await createModel(model)(body) } : null;
    return goOn(user, setup, chat ?? { notes: null, messages: [] }, body);
  };

  const note = async (user: string, body: Record<string, unknown>) => {
    const chat = await read(user, body.chat);
    const message = chat.messages[body.index as number];
    if (message?.who !== "tutor" || typeof body.note !== "string" || body.note.length > MOST_LETTERS)
      throw new Refusal(422, "The note can’t be saved");
    message.note = body.note.trim() || undefined;
    await store.save(user, chat);
    return show(chat, await store.pages());
  };

  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { headers: HEADERS });
    const nothing = () => reply({ detail: "Not Found" }, 404);
    const path = new URL(request.url).pathname
      .replace(/^\/(functions\/v1\/)?tutor/, "")
      .replace(/\/$/, "");
    try {
      const pass = request.headers.get("x-tutor-pass");
      if (pass) {
        const answer = await lookAfter(`${request.method} ${path}`, pass, request);
        return answer ? reply(answer) : nothing();
      }
      const user = await store.userId(request);
      const setup = user && await store.setup(user);
      if (!user || !setup) return nothing();

      if (request.method === "GET" && !path) {
        const [chat, pages] = await Promise.all([store.latest(user), store.pages()]);
        return reply({ is_ready: !!createModel, chat: chat && show(chat, pages) });
      }
      if (request.method !== "POST" || !["/say", "/note"].includes(path)) return nothing();
      const body = await request.json().catch(() => null) as Record<string, unknown> | null;
      if (typeof body !== "object" || body === null) throw new Refusal(422, "The message can’t be read");
      return reply(path === "/say" ? await say(user, setup, body) : await note(user, body));
    } catch (error) {
      if (error instanceof Refusal) return reply({ detail: error.message }, error.status);
      console.error(path, error);
      // Not a 5xx, because the app would think that it was us and hide the words.
      if (error instanceof ModelError) return reply({ detail: MODEL_WORDS[error.reason] }, 424);
      return reply({ detail: "Internal Server Error" }, 500);
    }
  };
};
