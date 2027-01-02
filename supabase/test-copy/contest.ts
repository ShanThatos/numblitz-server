import { createHandler } from "../functions/contest/handler.ts";
import type { Mailer } from "../functions/contest/mail.ts";
import { createRest } from "../functions/contest/rest.ts";
import { createStore } from "../functions/contest/store.ts";
import { readSecretKey } from "../functions/problems/secret_key.ts";
import { copyUrl } from "./guard.ts";

const CODE = "000000";
const url = copyUrl();
const secretKey = readSecretKey();
const { change } = createRest(url, secretKey);

const mailer: Mailer = {
  async send({ key }) {
    const id = /^code-(.+)$/.exec(key)?.[1];
    if (id) {
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${id} ${CODE}`));
      const hash = btoa(String.fromCharCode(...new Uint8Array(bytes)));
      await change(`tournament_codes?id=eq.${id}`, { hash });
    }
    return { id: crypto.randomUUID(), today: 0 };
  },
};

Deno.serve(createHandler(createStore(url, secretKey), mailer));
