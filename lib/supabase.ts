// Browser-side Supabase client (public anon key).
//
// Kept from the original repo for compatibility. Note the Babalawo app
// itself does not read or write data from the browser: Row Level Security
// is on for every app table with no public policies, so this client cannot
// reach app data. All app data flows through the server actions in
// server/src/actions.ts, which use the service role key on the server and
// enforce the temple PIN and client passcode rules. See
// supabase/migrations for the full access pattern.

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const createClient = () =>
  createSupabaseClient(supabaseUrl, supabaseAnonKey);
