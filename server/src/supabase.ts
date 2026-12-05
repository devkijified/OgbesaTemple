// Server-side Supabase access for the Babalawo actions API.
//
// The app's access model is the one the product was built with: Babalawos
// sign in with a temple PIN and clients with a personal passcode, and every
// rule (temple isolation, private notes/voice/gallery/workspace never
// reaching the client tracking view) is enforced in `server/src/actions.ts`
// on the server. The browser never talks to the database directly.
//
// For that reason the actions run with the Supabase service role key, which
// exists only in the server environment. Row Level Security is switched ON
// for every app table with no anon/authenticated policies (see
// supabase/migrations), so the public anon key alone cannot read or write a
// single row; all data flows through this server layer.
//
// Required server environment:
//   NEXT_PUBLIC_SUPABASE_URL       the Supabase project URL
//   SUPABASE_SERVICE_ROLE_KEY      the project's service role key (secret)

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cached: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error(
      "The app server is not connected to its database yet. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the server environment.",
    );
  }
  cached = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cached;
}

// Private Storage bucket holding voice notes, session gallery items and
// workspace photos. Created by supabase/migrations/0002_storage.sql.
// Files are never public: the server uploads and deletes them, and hands
// the Babalawo's own screens short-lived signed URLs.
export const MEDIA_BUCKET = "babalawo-media";
const SIGNED_URL_SECONDS = 60 * 60;

export async function storagePut(
  path: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  const { error } = await supabaseAdmin()
    .storage.from(MEDIA_BUCKET)
    .upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(`Could not save that file. ${error.message}`);
}

export async function storageSignedUrl(path: string): Promise<string> {
  const { data, error } = await supabaseAdmin()
    .storage.from(MEDIA_BUCKET)
    .createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error || !data) return "";
  return data.signedUrl;
}

export async function storageDelete(path: string | null | undefined): Promise<void> {
  if (!path) return;
  await supabaseAdmin().storage.from(MEDIA_BUCKET).remove([path]);
}
