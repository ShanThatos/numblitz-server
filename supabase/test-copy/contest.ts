// The function `contest` of the test copy. It sends no emails: every code is 000000.

import { createHandler } from "../functions/contest/handler.ts";
import type { Mailer } from "../functions/contest/mail.ts";
import { createRest } from "../functions/contest/rest.ts";
import { createStore } from "../functions/contest/store.ts";
import { copyUrl } from "./guard.ts";

const CODE = "000000";
const url = copyUrl();
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const { change } = createRest(url, serviceKey);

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

Deno.serve(createHandler(createStore(url, serviceKey), mailer));
