// Typed RPC client for the Babalawo actions API.
//
// The UI calls `api.<action>(args)` exactly as it did in the original
// build. Here each call POSTs `{ action, args }` to `/api/actions`, which
// runs the matching server action in `server/src/actions.ts` against
// Supabase. Types come straight from that module, so the client and the
// server can never drift apart.

import type { Actions } from "../../server/src/actions";

async function call(action: string, args: unknown): Promise<unknown> {
  // Every call carries the signed-in Babalawo's session token; the server
  // checks it on every temple door. An explicit token in args (sign-out,
  // session check, push settings) always wins over the stored one.
  const stored =
    typeof window !== "undefined"
      ? window.localStorage.getItem("ogbesa-priest-token") ?? ""
      : "";
  const withToken = { token: stored, ...((args as object | null) ?? {}) };
  const res = await fetch("/api/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args: withToken }),
  });
  const data = (await res.json().catch(() => null)) as
    | { result?: unknown; error?: string }
    | null;
  if (!res.ok) {
    throw new Error(data?.error || "Something went wrong. Try again.");
  }
  return data?.result;
}

export const api = new Proxy(
  {},
  {
    get: (_target, prop) => {
      if (typeof prop !== "string") return undefined;
      return (args: unknown) => call(prop, args);
    },
  },
) as unknown as Actions;

// Response type helper used across the UI:
//   type Client = ApiResponse<typeof api, "listClients">["clients"][number]
export type ApiResponse<
  _T,
  K extends keyof Actions,
> = Awaited<ReturnType<Actions[K]>>;
export type ApiRequest<K extends keyof Actions> = Parameters<Actions[K]>[0];
