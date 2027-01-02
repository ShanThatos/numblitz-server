import { deepStrictEqual as same, notDeepStrictEqual as differs } from "node:assert/strict";
import { connectionOf } from "../functions/contest/connection.ts";

const NOON = Date.parse("2027-02-01T12:00:00Z");
const from = (address: string, { secret = "secret", now = NOON, headers = {} } = {}) =>
  connectionOf(new Request("https://x.test", { headers: { "cf-connecting-ip": address, ...headers } }), secret, now);

Deno.test("knows a connection for a day, and only with the secret", async () => {
  const home = await from("203.0.113.7");
  same(await from("203.0.113.7", { now: NOON + 11 * 3_600_000 }), home);
  differs(await from("203.0.113.8"), home);
  differs(await from("203.0.113.7", { now: NOON + 12 * 3_600_000 }), home);
  differs(await from("203.0.113.7", { secret: "another" }), home);
  same(home.includes("203"), false);
});

Deno.test("a made-up forwarded address changes nothing", async () => {
  same(await from("203.0.113.7", { headers: { "x-forwarded-for": "198.51.100.1" } }), await from("203.0.113.7"));
});

Deno.test("all IPv6 addresses of one network are one connection", async () => {
  const home = await from("2001:db8:5::1");
  for (const address of ["2001:db8:5:ffff:1:2:3:4", "2001:DB8:5:1::", "2001:0db8:0005::9"]) {
    same(await from(address), home);
  }
  differs(await from("2001:db8:6::1"), home);
  same(await from("2001:db8::1"), await from("2001:db8:0:7::1"));
});
