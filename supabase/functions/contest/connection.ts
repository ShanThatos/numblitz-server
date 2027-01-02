export const BUSY_CONNECTION =
  "This internet connection asked for too many emails today. Try again tomorrow, or use another connection, such as mobile data";

/** One person can have a whole /48 of IPv6 addresses. */
const networkOf = (address: string) => {
  if (!address.includes(":") || address.includes(".")) return address;
  const [start, end] = address.toLowerCase().split("::").map((part) => part ? part.split(":") : []);
  const zeros = end ? Array(Math.max(0, 8 - start.length - end.length)).fill("0") : [];
  return [...start, ...zeros, ...(end ?? [])].slice(0, 3).map((group) => parseInt(group, 16).toString(16)).join(":");
};

export const connectionOf = async (request: Request, secret: string, now: number) => {
  // Not `x-forwarded-for`: anyone can write a made-up address into it.
  const address = request.headers.get("cf-connecting-ip");
  if (!address) console.error("a request came without its internet address");
  const day = new Date(now).toISOString().slice(0, 10);
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const hash = await crypto.subtle.sign("HMAC", key, encoder.encode(`${day} ${networkOf(address ?? "unknown")}`));
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
};
