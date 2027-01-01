-- Allow signed-in listeners, artists, creators, labels, and influencers (including Google OAuth accounts)
-- to insert and update ONLY their own public_profiles and artist_profiles records,
-- while blocking self-assignment of the admin role.

alter table public.public_profiles enable row level security;
alter table public.artist_profiles enable row level security;

drop policy if exists "zedvevo_public_profiles_owner_insert" on public.public_profiles;
create policy "zedvevo_public_profiles_owner_insert"
  on public.public_profiles
  for insert
  to authenticated
  with check (
    auth.uid()::text = id
    and lower(coalesce(role, 'listener')) in ('listener', 'artist', 'creator', 'label', 'influencer')
    and lower(coalesce(payload ->> 'role', 'listener')) in ('listener', 'artist', 'creator', 'label', 'influencer')
  );

drop policy if exists "zedvevo_public_profiles_owner_update" on public.public_profiles;
create policy "zedvevo_public_profiles_owner_update"
  on public.public_profiles
  for update
  to authenticated
  using (auth.uid()::text = id)
  with check (
    auth.uid()::text = id
    and lower(coalesce(role, 'listener')) in ('listener', 'artist', 'creator', 'label', 'influencer')
    and lower(coalesce(payload ->> 'role', 'listener')) in ('listener', 'artist', 'creator', 'label', 'influencer')
  );

drop policy if exists "zedvevo_artist_profiles_owner_insert" on public.artist_profiles;
create policy "zedvevo_artist_profiles_owner_insert"
  on public.artist_profiles
  for insert
  to authenticated
  with check (auth.uid()::text = id);

drop policy if exists "zedvevo_artist_profiles_owner_update" on public.artist_profiles;
create policy "zedvevo_artist_profiles_owner_update"
  on public.artist_profiles
  for update
  to authenticated
  using (auth.uid()::text = id)
  with check (auth.uid()::text = id);
