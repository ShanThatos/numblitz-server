/** These functions make signing in and paying easy, so they must never run on the live project. */
const LIVE = "uhfwvrttwkpkezltxzpv";

export const copyUrl = () => {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  if (!url || url.includes(LIVE)) throw new Error("this is only for the test copy");
  return url;
};
