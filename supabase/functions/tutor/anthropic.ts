// Claude, straight from Anthropic, whose rules allow a service for children that keeps to the law, says
// that it is an AI, and has safeguards of its own: https://support.claude.com/en/articles/9307344
// Many who sell the same models don't: read their rules before changing this.

import Anthropic, { type ClientOptions } from "npm:@anthropic-ai/sdk@1.25.0";
import { ModelError, type Order, type Photo, readJson } from "./model.ts";

/** So that one answer can't cost much. It counts what the model thinks too. */
const MOST_TOKENS = 16_000;

/** Dollars for a million tokens in and out, and to read what it has read before. Others count like the last, the dearest. */
const PRICES: [name: string, input: number, output: number, again: number][] = [
  ["claude-haiku-5-5", 0.1, 0.5, 0.01],
  ["", 2, 10, 0.1],
];
/** The first time costs a quarter more. */
const FIRST_READ = 1.25;

export const costOf = (
  model: string,
  usage: Pick<
    Anthropic.Usage,
    "input_tokens" | "output_tokens" | "cache_read_input_tokens" | "cache_creation_input_tokens"
  >,
) => {
  const [, input, output, again] = PRICES.find(([name]) => model.includes(name))!;
  const read = (usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) * FIRST_READ) * input +
    (usage.cache_read_input_tokens ?? 0) * again;
  return (read + usage.output_tokens * output) / 1_000_000;
};

/** One request, as Anthropic wants it. */
export type Claude = (
  body: Omit<Anthropic.MessageCreateParamsNonStreaming, "model" | "max_tokens">,
  timeoutMs: number,
) => Promise<Anthropic.Message>;

export const createClaude = (
  key: string,
  /** As in private.tutor_setup, which has the names that Vercel used, such as "anthropic/claude-sonnet-5.6". */
  name: string,
  spend: (dollars: number) => Promise<void> = () => Promise.resolve(),
  send?: ClientOptions["fetch"],
): Claude => {
  // Trying again would take longer than the student waits.
  const client = new Anthropic({ apiKey: key, maxRetries: 0, ...(send && { fetch: send }) });
  const model = name.replace(/^anthropic\//, "").replaceAll(".", "-");
  // A thought belongs to exactly the words before it. When our instructions, the list of pages or a deleted
  // photo changed those, the model goes on without that thought, and doesn't refuse the whole conversation.
  const thinking = { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } } as Anthropic.ThinkingConfigAdaptive;
  return async (body, timeout) => {
    let answer: Anthropic.Message;
    try {
      answer = await client.messages.create(
        { ...body, model, max_tokens: MOST_TOKENS, thinking },
        { timeout, headers: { "anthropic-beta": "thinking-binding-controls-2026-08-01" } },
      );
    } catch (error) {
      if (error instanceof Anthropic.APIError && error.status) {
        // Without credits it answers 400, and with its own spending limit 429.
        throw ModelError.of(error.status, error.message);
      }
      throw new ModelError("failed", `no answer from the model: ${error}`);
    }
    const { usage } = answer;
    const dollars = costOf(model, usage);
    // Only counts, never words.
    console.log(
      `${model}: ${usage.input_tokens} tokens in, ${usage.cache_read_input_tokens ?? 0} read before, ` +
        `${usage.cache_creation_input_tokens ?? 0} to read again, ${usage.output_tokens} out, $${dollars.toFixed(5)}`,
    );
    await spend(dollars);
    if (answer.stop_reason !== "end_turn" && answer.stop_reason !== "tool_use")
      throw new ModelError("failed", `the model stopped early: ${answer.stop_reason}`);
    return answer;
  };
};

/** Anthropic takes only objects that say that they have nothing else. */
const closed = (schema: unknown): unknown =>
  Array.isArray(schema)
    ? schema.map(closed)
    : typeof schema === "object" && schema !== null
    ? {
      ...Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, closed(value)])),
      ...("properties" in schema && { additionalProperties: false }),
    }
    : schema;

export const imageOf = ({ type, data }: Photo): Anthropic.ImageBlockParam => ({
  type: "image",
  source: { type: "base64", media_type: type as Anthropic.Base64ImageSource["media_type"], data },
});

/** What a model wrote at last, in the form that was asked for. */
export const jsonIn = ({ content }: Anthropic.Message) =>
  readJson(content.findLast((x) => x.type === "text")?.text ?? "") as Record<string, unknown>;

/** One question without a conversation, for the students and judges in our tests. */
export const askOnce = async (claude: Claude, { instructions, text, photo, schema, effort, timeoutMs }: Order) =>
  jsonIn(
    await claude({
      system: [{ type: "text", text: instructions, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: [{ type: "text", text }, ...(photo ? [imageOf(photo)] : [])] }],
      output_config: { effort, format: { type: "json_schema", schema: closed(schema) as Record<string, unknown> } },
    }, timeoutMs),
  );
