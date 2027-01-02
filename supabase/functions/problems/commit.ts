/** What is deployed imports this repo at a fixed commit, so the address of this file names it. */
export const commitIn = (address: string) => /\/([\da-f]{40})\//.exec(address)?.[1] ?? "unknown";

export const LIVE_COMMIT = commitIn(import.meta.url);
