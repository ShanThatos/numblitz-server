// Claude, straight from Anthropic, whose rules allow a service for children that keeps to the law, says
// that it is an AI, and has safeguards of its own: https://support.claude.com/en/articles/9307344
// Many who sell the same models don't: read their rules before changing this.

import Anthropic, { type ClientOptions } from "npm:@anthropic-ai/sdk@1.25.0";
import { type Model, ModelError, type Photo, readJson } from "./model.ts";

/** So that one answer can't cost much. It counts what the model thinks too. */
const MOST_TOKENS = 16_000;

/** Dollars for a million tokens in and out. Others count like the last, the dearest, so that no limit is missed. */
const PRICES: [name: string, input: number, output: number][] = [
  ["claude-haiku-5-5", 0.1, 0.5],
  ["", 2, 10],
];
/** Reading what it has read before costs a tenth or less. The first time costs a quarter more. */
const CACHED = 0.1;
const FIRST_READ = 1.25;

export const costOf = (
  model: string,
  usage: Pick<
    Anthropic.Usage,
    "input_tokens" | "output_tokens" | "cache_read_input_tokens" | "cache_creation_input_tokens"
  >,
) => {
  const [, input, output] = PRICES.find(([name]) => model.includes(name))!;
  const read = usage.input_tokens +
    (usage.cache_read_input_tokens ?? 0) * CACHED +
    (usage.cache_creation_input_tokens ?? 0) * FIRST_READ;
  return (read * input + usage.output_tokens * output) / 1_000_000;
};

/** One request, as Anthropic wants it. */
export type Claude = (body: Anthropic.MessageCreateParamsNonStreaming, timeoutMs: number) => Promise<Anthropic.Message>;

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

const imageOf = ({ type, data }: Photo) => ({
  type: "image" as const,
  source: { type: "base64" as const, media_type: type as Anthropic.Base64ImageSource["media_type"], data },
});

export const createClaude = (
  key: string,
  name: string,
  spend: (dollars: number) => Promise<void> = () => Promise.resolve(),
  send?: ClientOptions["fetch"],
): Model => {
  // Trying again would take longer than the student waits.
  const client = new Anthropic({ apiKey: key, maxRetries: 0, ...(send && { fetch: send }) });
  // private.tutor_setup has the names that Vercel used, such as "anthropic/claude-sonnet-5.6".
  const model = name.replace(/^anthropic\//, "").replaceAll(".", "-");
  return async ({ instructions, text, photo, drawing, schema, effort, timeoutMs }) => {
    let answer: Anthropic.Message;
    try {
      answer = await client.messages.create({
        model,
        max_tokens: MOST_TOKENS,
        // The same for each message, and long. It is kept only in memory, for 5 minutes.
        system: [{ type: "text", text: instructions, cache_control: { type: "ephemeral" } }],
        messages: [{
          role: "user",
          content: [
            { type: "text", text },
            ...(photo ? [...(drawing ? [{ type: "text" as const, text: "THE STUDENT'S PHOTO" }] : []), imageOf(photo)] : []),
            ...(drawing ? [{ type: "text" as const, text: "THE DRAWING" }, imageOf(drawing)] : []),
          ],
        }],
        output_config: {
          effort,
          format: { type: "json_schema", schema: closed(schema) as Record<string, unknown> },
        },
      }, { timeout: timeoutMs });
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
    const said = answer.content.findLast((block) => block.type === "text");
    if (answer.stop_reason !== "end_turn" || !said)
      throw new ModelError("failed", `the model stopped early: ${answer.stop_reason}`);
    return readJson(said.text);
  };
};
