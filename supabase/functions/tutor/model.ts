// What the tutor needs from an AI model. Another company's model is one more file like anthropic.ts.

export interface Photo {
  type: string;
  /** In base64. */
  data: string;
}

export interface Order {
  instructions: string;
  text: string;
  photo?: Photo;
  /** One of our own drawings, as the student will see it. */
  drawing?: Photo;
  /** The JSON schema of the answer. */
  schema: object;
  effort: "low" | "medium" | "high";
  timeoutMs: number;
}

/** Answers with what the schema describes, as far as the model keeps to it: check it. */
export type Model = (order: Order) => Promise<unknown>;

/** `busy` is over in a while, `refused` needs someone to look at the key or the model's name. */
export class ModelError extends Error {
  constructor(readonly reason: "busy" | "refused" | "failed", message: string) {
    super(message);
  }

  /** For an answer with an error status. 402 means that the credits are used up. */
  static of(status: number, body: string) {
    const isBusy = status === 429 || status >= 500;
    const isRefused = [400, 401, 402, 403, 404].includes(status);
    return new ModelError(
      isBusy ? "busy" : isRefused ? "refused" : "failed",
      `the model answered ${status}: ${body.slice(0, 500)}`,
    );
  }
}

// In JSON, "\frac" is a form feed and "rac". Models forget that at times.
const LOST: Record<string, string> = { "\f": "\\f", "\t": "\\t", "\b": "\\b", "\r": "\\r" };

/** Reads a model's JSON, and puts back the backslashes that it lost. */
export const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text, (_, value) =>
      typeof value === "string" ? value.replace(/[\f\t\b\r]/g, (sign) => LOST[sign]) : value);
  } catch {
    throw new ModelError("failed", "the model's answer isn't JSON");
  }
};
