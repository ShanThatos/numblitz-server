// Models of many companies with one key, through Vercel's AI Gateway:
// https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-chat-completions
//
// Another model is only another name in private.tutor_setup, such as "openai/gpt-6-luna". The rules of
// the model's maker about children still hold: read them before any student uses the tutor.

import { type Model, ModelError, readJson } from "./model.ts";

const ADDRESS = "https://ai-gateway.vercel.sh/v1";
/** So that one answer can't cost much. It counts what the model thinks too. */
const MOST_TOKENS = 16_000;

interface Completion {
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
}

export const createGateway = (key: string, model: string, send = fetch): Model =>
  async ({ instructions, text, photo, schema, effort, timeoutMs }) => {
    let response: Response;
    let body: string;
    try {
      response = await send(`${ADDRESS}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          max_tokens: MOST_TOKENS,
          messages: [
            { role: "system", content: instructions },
            {
              role: "user",
              content: [
                { type: "text", text },
                ...(photo
                  ? [{ type: "image_url", image_url: { url: `data:${photo.type};base64,${photo.data}` } }]
                  : []),
              ],
            },
          ],
          reasoning: { effort },
          response_format: { type: "json_schema", json_schema: { name: "answer", schema } },
          // Only companies that promised to keep nothing. It needs bought credits.
          providerOptions: { gateway: { zeroDataRetention: true } },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      body = await response.text();
    } catch (error) {
      throw new ModelError("failed", `no answer from the model: ${error}`);
    }
    if (!response.ok) throw ModelError.of(response.status, body);
    const [choice] = (readJson(body) as Completion).choices ?? [];
    if (choice?.finish_reason !== "stop" || !choice.message?.content)
      throw new ModelError("failed", `the model stopped early: ${choice?.finish_reason}`);
    return readJson(choice.message.content);
  };

/** In dollars: what is left, and what was spent since the beginning. */
export const readGatewayCredit = async (key: string, send = fetch) => {
  const response = await send(`${ADDRESS}/credits`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw ModelError.of(response.status, await response.text());
  const { balance, total_used } = await response.json();
  return { left: Number(balance), spent: Number(total_used) };
};
