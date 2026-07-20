// app/lib/supabase.ts
// ─────────────────────────────────────────────────────────────────────────────
// Supabase Client Config & Initialization.
// We use simple client setup using publishable + secret key for backend actions.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const supabaseServiceKey = process.env.NEXT_SECRET_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Supabase config variables are missing from environment.");
}

// Client for Browser/Client-side calls (safe, uses RLS)
export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Client for Server-side database actions (bypasses RLS utilizing service/secret key)
export const supabaseAdmin = createClient(
  supabaseUrl,
  supabaseServiceKey || supabaseAnonKey // fallbags to anon if secret not defined
);

/**
 * Returns a globally unique and persistent client ID for this browser session.
 * Used to group subscriptions and reminders in Supabase without requiring user authentication.
 */
export function getOrCreateClientId(): string {
  if (typeof window === "undefined") return "server";
  let id = localStorage.getItem("life_core_client_id");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("life_core_client_id", id);
  }
  return id;
}
