// Google's Gemini, through its Interactions API: https://aistudio.google.com/docs/interactions
//
// The way without costs, on Google's free tier, in case we choose that. Its terms don't allow a service that people under 18 are likely to use, and on the free tier Google
// keeps and reads what it is sent. So this is not for students.

import { type Model, ModelError, readJson } from "./model.ts";

const ADDRESS = "https://generativelanguage.googleapis.com/v1beta/interactions";

interface Interaction {
  status?: string;
  steps?: { type: string; content?: { type: string; text?: string }[] }[];
}

export const createGemini = (key: string, model: string, send = fetch): Model =>
  async ({ instructions, text, photo, schema, effort, timeoutMs }) => {
    let response: Response;
    let body: string;
    try {
      response = await send(ADDRESS, {
        method: "POST",
        headers: {
          "x-goog-api-key": key,
          "Api-Revision": "2026-05-20",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          store: false,
          system_instruction: instructions,
          input: [
            { type: "text", text },
            ...(photo ? [{ type: "image", mime_type: photo.type, data: photo.data }] : []),
          ],
          generation_config: { thinking_level: effort },
          response_format: { type: "text", mime_type: "application/json", schema },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      body = await response.text();
    } catch (error) {
      throw new ModelError("failed", `no answer from the model: ${error}`);
    }
    if (!response.ok) throw ModelError.of(response.status, body);
    const { status, steps = [] } = readJson(body) as Interaction;
    const answer = steps
      .filter((step) => step.type === "model_output")
      .flatMap((step) => step.content ?? [])
      .map((part) => part.text ?? "")
      .join("");
    if (status !== "completed" || !answer)
      throw new ModelError("failed", `the model stopped early: ${status}`);
    return readJson(answer);
  };
