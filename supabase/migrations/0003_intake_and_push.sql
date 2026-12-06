-- Babalawo 0003: client intake form switch + web push (VAPID) groundwork.
-- priests.intake_enabled: the Babalawo's own on/off for the client form.
-- clients.intake_filled_at: when the client last filled the form himself.
-- push_subscriptions: one row per phone/browser a Babalawo turned
--   notifications on for; endpoint is the push service address.
-- app_secrets: server-only key/value (VAPID pair lives here). RLS is on
--   with no policies, and only the service role reads it, like every
--   other table in this app.

alter table public.priests
  add column if not exists intake_enabled boolean not null default true;

alter table public.clients
  add column if not exists intake_filled_at timestamptz;

create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  priest_id bigint not null references public.priests (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.app_secrets (
  key text primary key,
  value text not null
);

alter table public.push_subscriptions enable row level security;
alter table public.app_secrets enable row level security;
