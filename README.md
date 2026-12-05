# Babalawo

A native-style phone app for Babalawos to run their practice like a
record house: many Babalawos in one app, each with his own temple
workspace that no other temple can see.

This repository holds the full Next.js port of the Babalawo app. The app
itself is named **Babalawo** (the repo keeps its original name,
OgbesaTemple).

## What it does

- **Temples**: a Babalawo sets up his temple and signs in with a PIN.
  The landing page is for Babalawos only. There is no client door and
  no platform-owner door anywhere in the app.
- **Client files, hospital style**: full name, mother's name, date of
  birth, occupation, location, WhatsApp, plus labels. An initiate is
  labelled **Ọmọ Awo** and carries their Odu name; clients can be
  filtered by label and searched by Odu name.
- **Idafa sessions**: date, Odu, private notes, guidance, next step and
  follow-up date. A session can hold a **private voice note** (custom
  recorder and player) and a **private gallery** of up to 8 photos and
  videos from the phone.
- **Money**: charges and payments with the balance always computed,
  never typed. **Invoices** are generated per temple (INV-0001, ...)
  from uninvoiced charges, move draft, sent, part-paid and paid from
  their payments, and can be shared to the client on WhatsApp.
- **Client tracking**: each client gets a passcode. The Babalawo shares
  the client's own full tracking link (ending `#track=CODE`) and code;
  the client sees only their own shared sessions' guidance, payments,
  invoices and next step. Private notes, voice notes, gallery items
  and workspace pages never reach that view.
- **Workspace**: the Babalawo's documentation page, on the Ile Ose
  idea. Photos of pages are read automatically (OCR, Yoruba Professor
  standard: tone marks and subdot letters preserved, unsure lines
  flagged openly for correction), filed under **Ẹ̀bẹ̀ Àgbà** as **Òṣé**
  or **Ẹ̀tù**, searchable by any word inside the photo (Apple Photos
  style) with copyable text (Live Text style), and linkable to client
  files and sessions.
- **Design**: Dawn Compound Ledger. Aeonik Pro Bold display, Figtree
  body and a Noto Serif Yoruba text face, all self-hosted; real IconSax
  icons through one wrapper; bottom tab bar (Home, Clients, Idafa,
  Payments, More) and bottom sheets throughout.

The app records only what the Babalawo enters. It never casts or
interprets divination.

## Stack

- Next.js 15 (App Router) + React 19 + Tailwind CSS 4
- Supabase (Postgres + Storage) as the only backend
- One server door: `POST /api/actions` runs the action layer in
  `server/src/actions.ts`; the UI in `client/src` calls it through the
  typed client in `client/src/api.ts`.

## Run it

1. Create or open the Supabase project for this app and run the SQL in
   `supabase/migrations`, in order:
   - `0001_babalawo_schema.sql` — tables, indexes, Row Level Security
   - `0002_storage.sql` — the private `babalawo-media` storage bucket
2. Copy `.env.example` to `.env.local` and fill in the project's values
   (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`). For the Workspace photo reader, also
   set `OCR_API_KEY` (any OpenAI-compatible vision endpoint;
   `OCR_API_URL` and `OCR_MODEL` have defaults).
3. `npm install`, then `npm run dev` or `npm run build && npm start`.

## Access pattern, in one paragraph

There is no Supabase Auth and no public data access. RLS is enabled on
every table with no anon/authenticated policies, and the storage
bucket is private. The server action layer holds the service role key
(server environment only) and enforces every rule: temple PIN sign-in,
temple isolation, and the private-record rules for client tracking.
Keep `SUPABASE_SERVICE_ROLE_KEY` out of the browser and out of git.
