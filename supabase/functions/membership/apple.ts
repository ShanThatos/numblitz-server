// Memberships that were bought in the iPhone app. Apple takes the payment, and people change and cancel
// it in their iPhone's settings. We only ask Apple how a purchase stands.

import { retry } from "../problems/retry.ts";

/** The one thing the app sells, as it is named in App Store Connect. */
export const PRODUCT = "com.shanthatos.numblitz.membership.month";

export interface AppleKey {
  /** The app's bundle identifier. */
  app: string;
  issuer: string;
  id: string;
  /** The contents of the .p8 file from App Store Connect. */
  secret: string;
}

/** How a purchase stands: https://developer.apple.com/documentation/appstoreserverapi/status */
export interface Purchase {
  /** Stays the same each month, and when the same person comes back later. */
  id: string;
  /** The account that bought it, as our app told Apple. */
  account: string | null;
  /** Bought by a tester or by Apple's reviewers, without real money. */
  is_test: boolean;
  status: "active" | "past_due" | "ended";
  /** When the month that was paid ends. */
  end: number;
  /** While a payment fails, how long Apple gives access for free. */
  grace_end: number | null;
  renews: boolean;
}

export interface Apple {
  /** Null for a purchase that Apple doesn't know, or of something else. */
  purchase(transaction: string): Promise<Purchase | null>;
}

const HOSTS = [
  "https://api.storekit.apple.com",
  // Apple's reviewers and our testers buy here, with the same app.
  "https://api.storekit-sandbox.apple.com",
];

const STATUS = { 1: "active", 3: "past_due", 4: "past_due" } as const;

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const encodeJson = (value: object) => base64Url(new TextEncoder().encode(JSON.stringify(value)));

/**
 * The content of something Apple signed. This doesn't check the signature, so believe it only when it
 * comes from Apple's own address.
 */
export const readSigned = <T>(signed: string): T => {
  const text = atob(signed.split(".")[1].replaceAll("-", "+").replaceAll("_", "/"));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (x) => x.charCodeAt(0))));
};

interface Transaction {
  bundleId: string;
  productId: string;
  originalTransactionId: string;
  appAccountToken?: string;
  expiresDate: number;
}
interface Renewal {
  autoRenewStatus: 0 | 1;
  gracePeriodExpiresDate?: number;
}
interface Statuses {
  data: {
    lastTransactions: {
      originalTransactionId: string;
      status: number;
      signedTransactionInfo: string;
      signedRenewalInfo: string;
    }[];
  }[];
}

/** Whose purchase a message from Apple is about. A stranger could write one too, so it is only a hint. */
export const readNotice = (body: unknown): string | null => {
  try {
    const { signedPayload } = body as { signedPayload: string };
    const { data } = readSigned<{ data?: { signedTransactionInfo?: string } }>(signedPayload);
    const id = data?.signedTransactionInfo &&
      readSigned<Transaction>(data.signedTransactionInfo).originalTransactionId;
    return isTransaction(id) ? id : null;
  } catch {
    return null;
  }
};

export const isTransaction = (id: unknown): id is string =>
  typeof id === "string" && /^\d{1,30}$/.test(id);

export const createApple = (
  key: AppleKey,
  send: typeof fetch = fetch,
  now: () => number = Date.now,
): Apple => {
  /** https://developer.apple.com/documentation/appstoreserverapi/generating-json-web-tokens-for-api-requests */
  const pass = async () => {
    const pem = key.secret.replace(/-----[A-Z ]+-----|\\n|\s/g, "");
    const secret = await crypto.subtle.importKey(
      "pkcs8",
      Uint8Array.from(atob(pem), (x) => x.charCodeAt(0)),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    const time = Math.floor(now() / 1000);
    const content = [
      encodeJson({ alg: "ES256", kid: key.id, typ: "JWT" }),
      encodeJson({ iss: key.issuer, iat: time, exp: time + 300, aud: "appstoreconnect-v1", bid: key.app }),
    ].join(".");
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      secret,
      new TextEncoder().encode(content),
    );
    return `${content}.${base64Url(new Uint8Array(signature))}`;
  };

  /** Null when this host doesn't know the purchase. */
  const ask = async (host: string, transaction: string) => {
    const answer = await retry(async () => {
      const response = await send(`${host}/inApps/v1/subscriptions/${transaction}`, {
        headers: { Authorization: `Bearer ${await pass()}` },
        signal: AbortSignal.timeout(10_000),
      });
      const body = await response.json().catch(() => null) as (Statuses & { errorCode?: number }) | null;
      if (response.ok && body) return body;
      // No such purchase, or an id that can't be one.
      if ([4000006, 4040005, 4040010].includes(body?.errorCode ?? 0)) return null;
      const error = new Error(`asking Apple: ${response.status} ${body?.errorCode ?? ""}`);
      if (response.status >= 500 || response.status === 429 || body?.errorCode === 4040006) throw error;
      return error;
    });
    if (answer instanceof Error) throw answer;
    return answer;
  };

  return {
    async purchase(transaction) {
      for (const [i, host] of HOSTS.entries()) {
        const answer = await ask(host, transaction);
        if (!answer) continue;
        const ours = answer.data.flatMap((group) => group.lastTransactions).map((last) => ({
          status: last.status,
          bought: readSigned<Transaction>(last.signedTransactionInfo),
          renewal: readSigned<Renewal>(last.signedRenewalInfo),
        })).find(({ bought }) => bought.bundleId === key.app && bought.productId === PRODUCT);
        if (!ours) return null;
        const { bought, renewal } = ours;
        return {
          id: bought.originalTransactionId,
          account: bought.appAccountToken?.toLowerCase() ?? null,
          is_test: i > 0,
          status: STATUS[ours.status as keyof typeof STATUS] ?? "ended",
          end: bought.expiresDate,
          grace_end: ours.status === 4 ? renewal.gracePeriodExpiresDate ?? null : null,
          renews: renewal.autoRenewStatus === 1,
        };
      }
      return null;
    },
  };
};
