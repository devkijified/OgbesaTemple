-- Babalawo: Storage.
--
-- Turns on the media storage the app needs: one PRIVATE bucket,
-- "babalawo-media", holding
--   session-voice/<sessionId>-<ts>          voice note recordings
--   session-media/<sessionId>-<ts>-<rand>   session gallery photos/videos
--   workspace/<priestId>-<ts>-<rand>        workspace page photos
--
-- The bucket is not public. The server (service role) uploads, deletes
-- and mints short-lived signed URLs for the Babalawo's own screens.
-- Private notes' media, gallery items and workspace pages are never
-- exposed to the client tracking view, and no storage policy below
-- grants anon or authenticated roles any access: with RLS on storage
-- objects and no permissive policy, only the service role door works.
--
-- Run after 0001_babalawo_schema.sql (SQL editor or `supabase db push`).

insert into storage.buckets (id, name, public)
values ('babalawo-media', 'babalawo-media', false)
on conflict (id) do update set public = false;

-- Belt and braces: make sure no older permissive policy on this bucket
-- survives. (Fresh projects have none; these drops are no-ops there.)
drop policy if exists "babalawo media public read" on storage.objects;
drop policy if exists "babalawo media anon read" on storage.objects;
drop policy if exists "babalawo media anon write" on storage.objects;

-- The only policy: the service role may do everything with objects in
-- this bucket. (The service role bypasses RLS in any case; this policy
-- documents the intent and covers setups where it is routed through
-- the normal storage API roles.)
drop policy if exists "babalawo media service role all" on storage.objects;
create policy "babalawo media service role all"
  on storage.objects
  for all
  to service_role
  using (bucket_id = 'babalawo-media')
  with check (bucket_id = 'babalawo-media');
