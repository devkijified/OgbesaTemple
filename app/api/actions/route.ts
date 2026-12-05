// POST /api/actions — the single door the Babalawo UI talks through.
//
// Body: { action: string, args: object }
// The action name is looked up in the server action table
// (server/src/actions.ts) and run on the server against Supabase. Errors
// thrown by an action carry the plain-words message the UI shows.

import { NextResponse } from "next/server";
import { actionsImpl, type Actions } from "../../../server/src/actions";

export const runtime = "nodejs";
// Media uploads arrive as base64 in the JSON body; give actions room.
export const maxDuration = 60;

export async function POST(req: Request) {
  let body: { action?: unknown; args?: unknown };
  try {
    body = (await req.json()) as { action?: unknown; args?: unknown };
  } catch {
    return NextResponse.json({ error: "That request could not be read." }, { status: 400 });
  }
  const action = typeof body.action === "string" ? body.action : "";
  const fn = (actionsImpl as unknown as Record<string, unknown>)[action];
  if (typeof fn !== "function") {
    return NextResponse.json({ error: "That action is not known." }, { status: 404 });
  }
  try {
    const args = (body.args ?? {}) as Parameters<Actions[keyof Actions]>[0];
    const result = await (fn as (a: unknown) => Promise<unknown>)(args);
    return NextResponse.json({ result });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Something went wrong. Try again.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
