-- PIN sign-in lockout: five wrong PINs lock the temple door for 15 minutes.
alter table public.priests add column if not exists failed_pin_attempts integer not null default 0;
alter table public.priests add column if not exists pin_locked_until timestamptz;
