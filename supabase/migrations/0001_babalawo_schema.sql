-- Babalawo: core schema.
--
-- Ported one-for-one from the verified app data model. One temple
-- workspace per Babalawo (priests); every client, session, charge,
-- payment, invoice and workspace item belongs to exactly one temple.
--
-- Access pattern (read this before changing policies):
--   The app does not use Supabase Auth. Babalawos sign in with a temple
--   PIN and clients with a personal passcode; the rules are enforced in
--   the server action layer (server/src/actions.ts), which runs with the
--   service role key. Row Level Security is therefore switched ON for
--   every table below with NO policies for anon or authenticated roles:
--   the public keys cannot read or write a single row, and the service
--   role (which bypasses RLS) is the only door. Do not add permissive
--   policies; temple isolation and the private-record rules (private
--   notes, voice notes, gallery, workspace never reach client tracking)
--   live in the server layer on purpose.
--
-- Money is stored as whole naira integers. A client's balance and an
-- invoice's paid/part-paid status are computed from charges and
-- payments in the server layer, never stored as typed totals.

create table if not exists public.priests (
  id bigint generated always as identity primary key,
  name text not null,
  temple_name text not null,
  title text not null default 'Babalawo',
  location text not null default '',
  whatsapp text not null default '',
  status text not null default 'active' check (status in ('active', 'suspended')),
  pin_hash text not null default '',
  default_charges jsonb not null default '[]'::jsonb,
  track_show_money boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.clients (
  id bigint generated always as identity primary key,
  priest_id bigint not null references public.priests (id),
  full_name text not null,
  mother_name text not null default '',
  dob text not null default '',
  occupation text not null default '',
  location text not null default '',
  whatsapp text not null default '',
  -- 'client' is the plain default. 'omo_awo' marks an initiate (Ọmọ Awo);
  -- their initiation Odu name is kept in odu_name, exactly as typed.
  label text not null default 'client' check (label in ('client', 'omo_awo')),
  odu_name text not null default '',
  passcode text not null unique,
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  next_step text not null default '',
  next_step_date text not null default '',
  total_fee integer not null default 0,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists clients_priest_idx on public.clients (priest_id);
create index if not exists clients_passcode_idx on public.clients (passcode);

create table if not exists public.sessions (
  id bigint generated always as identity primary key,
  client_id bigint not null references public.clients (id),
  priest_id bigint not null references public.priests (id),
  date text not null,
  odu_name text not null default '',
  kind text not null default 'Idafa',
  -- notes are the Babalawo's private record. They are never returned to
  -- the client tracking view; only guidance of sessions the Babalawo
  -- marked share_with_client is.
  notes text not null default '',
  guidance text not null default '',
  next_step text not null default '',
  follow_up_date text not null default '',
  share_with_client boolean not null default false,
  -- Private voice note: the audio lives in the babalawo-media storage
  -- bucket under audio_blob_key. Never shared with the client.
  audio_blob_key text,
  audio_mime text not null default '',
  audio_duration_sec integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists sessions_priest_idx on public.sessions (priest_id);
create index if not exists sessions_client_idx on public.sessions (client_id);

create table if not exists public.session_media (
  id bigint generated always as identity primary key,
  session_id bigint not null references public.sessions (id),
  priest_id bigint not null references public.priests (id),
  blob_key text not null,
  kind text not null check (kind in ('photo', 'video')),
  mime_type text not null default '',
  duration_sec integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists session_media_session_idx on public.session_media (session_id);

create table if not exists public.charges (
  id bigint generated always as identity primary key,
  client_id bigint not null references public.clients (id),
  priest_id bigint not null references public.priests (id),
  title text not null,
  amount integer not null,
  date text not null,
  invoice_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists charges_client_idx on public.charges (client_id);
create index if not exists charges_invoice_idx on public.charges (invoice_id);

create table if not exists public.invoices (
  id bigint generated always as identity primary key,
  priest_id bigint not null references public.priests (id),
  client_id bigint not null references public.clients (id),
  -- Unique inside its temple; the server assigns the next number in the
  -- temple's own sequence (INV-0001, INV-0002, ...).
  number text not null,
  issue_date text not null,
  due_date text not null default '',
  -- Stored status is only draft/sent. Paid and part-paid are computed
  -- from payments in the server layer.
  status text not null default 'draft' check (status in ('draft', 'sent')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique (priest_id, number)
);
create index if not exists invoices_priest_idx on public.invoices (priest_id);
create index if not exists invoices_client_idx on public.invoices (client_id);

alter table public.charges
  drop constraint if exists charges_invoice_fk;
alter table public.charges
  add constraint charges_invoice_fk
  foreign key (invoice_id) references public.invoices (id);

create table if not exists public.payments (
  id bigint generated always as identity primary key,
  client_id bigint not null references public.clients (id),
  priest_id bigint not null references public.priests (id),
  amount integer not null,
  date text not null,
  method text not null default 'Transfer',
  purpose text not null default '',
  invoice_id bigint references public.invoices (id),
  created_at timestamptz not null default now()
);
create index if not exists payments_priest_idx on public.payments (priest_id);
create index if not exists payments_client_idx on public.payments (client_id);
create index if not exists payments_invoice_idx on public.payments (invoice_id);

create table if not exists public.workspace_items (
  id bigint generated always as identity primary key,
  priest_id bigint not null references public.priests (id),
  blob_key text not null,
  mime_type text not null default '',
  title text not null default '',
  -- Categorised first under a top category (today only 'ebe_agba',
  -- Ẹ̀bẹ̀ Àgbà; plain key so more can be added), then by work type.
  category text not null default 'ebe_agba',
  work_type text not null default 'ose' check (work_type in ('ose', 'etu')),
  tags text not null default '',
  date text not null default '',
  client_id bigint references public.clients (id),
  session_id bigint references public.sessions (id),
  ocr_text text not null default '',
  unsure_lines jsonb not null default '[]'::jsonb,
  ocr_status text not null default 'pending' check (ocr_status in ('pending', 'done', 'needs_review')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists workspace_items_priest_idx on public.workspace_items (priest_id);
create index if not exists workspace_items_client_idx on public.workspace_items (client_id);
-- The Apple Photos style search runs over ocr_text; this index keeps it
-- fast as a temple's workspace grows.
create index if not exists workspace_items_ocr_idx
  on public.workspace_items using gin (to_tsvector('simple', ocr_text));

-- Single-row platform settings: the platform owner's PIN hash. The owner
-- surface is not linked anywhere in the app UI; it exists at the server
-- layer only, as in the original build.
create table if not exists public.platform_settings (
  id integer primary key,
  owner_pin_hash text not null default ''
);

-- Sign-in tokens for the platform owner and for Babalawos.
create table if not exists public.auth_tokens (
  token text primary key,
  role text not null check (role in ('owner', 'priest')),
  priest_id bigint references public.priests (id),
  created_at timestamptz not null default now()
);

-- Row Level Security: on, with no public policies. Only the service role
-- (server side) can reach these tables. See the header of this file.
alter table public.priests enable row level security;
alter table public.clients enable row level security;
alter table public.sessions enable row level security;
alter table public.session_media enable row level security;
alter table public.charges enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;
alter table public.workspace_items enable row level security;
alter table public.platform_settings enable row level security;
alter table public.auth_tokens enable row level security;
