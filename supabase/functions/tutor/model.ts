export interface Photo {
  type: string;
  data: string;
}

export interface Order {
  instructions: string;
  text: string;
  photo?: Photo;
  schema: object;
  effort: "low" | "medium" | "high";
  timeoutMs: number;
}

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

export const readJson = (text: string): unknown => {
  try {
    return JSON.parse(
      text,
      (_, value) => typeof value === "string" ? value.replace(/[\f\t\b\r]/g, (sign) => LOST[sign]) : value,
    );
  } catch {
    throw new ModelError("failed", "the model's answer isn't JSON");
  }
};
