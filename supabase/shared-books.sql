-- Shared recipe books for Recipe Book. Run once in a Supabase project's SQL editor (or as a migration).
-- No sign-in: every device holds a secret member key per book, and every read or write goes through the
-- functions below with that key. The tables have row level security on and no policies, so the public
-- API key alone can't read or change them. Keys and invite codes are stored only as SHA-256 hashes.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.rb_books (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  created_at timestamptz not null default now()
);
create table if not exists public.rb_members (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.rb_books on delete cascade,
  key_hash bytea not null unique,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  name text not null default '' check (length(name) <= 60),
  joined_at timestamptz not null default now()
);
create table if not exists public.rb_invites (
  code_hash bytea primary key,
  book_id uuid not null references public.rb_books on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  created_at timestamptz not null default now()
);
create table if not exists public.rb_items (
  book_id uuid not null references public.rb_books on delete cascade,
  id text not null check (length(id) <= 80),
  kind text not null check (kind in ('recipe', 'kitchen')),
  data jsonb not null check (pg_column_size(data) < 2000000),
  deleted boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (book_id, id)
);
create index if not exists rb_items_since on public.rb_items (book_id, updated_at);
alter table public.rb_books enable row level security;
alter table public.rb_members enable row level security;
alter table public.rb_invites enable row level security;
alter table public.rb_items enable row level security;

create or replace function public.rb_hash(secret text) returns bytea
language sql immutable set search_path = '' as $$ select extensions.digest(secret, 'sha256') $$;

create or replace function public.rb_secret() returns text
language sql volatile set search_path = '' as $$ select encode(extensions.gen_random_bytes(24), 'hex') $$;

-- The caller's membership for a key, or an error.
create or replace function public.rb_me(member_key text) returns public.rb_members
language plpgsql stable security definer set search_path = '' as $$
declare m public.rb_members;
begin
  select * into m from public.rb_members where key_hash = public.rb_hash(member_key);
  if not found then raise exception 'not a member' using errcode = '42501'; end if;
  return m;
end $$;

-- Makes a book; the caller becomes its owner. Returns the owner's member key (keep it secret).
create or replace function public.rb_create_book(book_name text, member_name text default '')
returns json language plpgsql volatile security definer set search_path = '' as $$
declare b uuid; k text := public.rb_secret();
begin
  insert into public.rb_books (name) values (left(trim(book_name), 80)) returning id into b;
  insert into public.rb_members (book_id, key_hash, role, name) values (b, public.rb_hash(k), 'owner', left(trim(member_name), 60));
  return json_build_object('book_id', b, 'key', k, 'role', 'owner', 'name', left(trim(book_name), 80));
end $$;

-- Owner only: a new invite code for "editor" (can change things) or "viewer" (can only look).
create or replace function public.rb_invite(member_key text, invite_role text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare m public.rb_members := public.rb_me(member_key); c text := public.rb_secret();
begin
  if m.role <> 'owner' then raise exception 'only the owner can invite' using errcode = '42501'; end if;
  insert into public.rb_invites (code_hash, book_id, role) values (public.rb_hash(c), m.book_id, invite_role);
  return c;
end $$;

-- Owner only: cancels every invite link that hasn't been used yet.
create or replace function public.rb_cancel_invites(member_key text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare m public.rb_members := public.rb_me(member_key);
begin
  if m.role <> 'owner' then raise exception 'only the owner can cancel invites' using errcode = '42501'; end if;
  delete from public.rb_invites where book_id = m.book_id;
end $$;

-- Uses an invite code once. Returns this device's new member key.
create or replace function public.rb_join(invite_code text, member_name text default '')
returns json language plpgsql volatile security definer set search_path = '' as $$
declare i public.rb_invites; k text := public.rb_secret(); n text;
begin
  delete from public.rb_invites where code_hash = public.rb_hash(invite_code) returning * into i;
  if not found then raise exception 'this invite link was already used or cancelled' using errcode = '42501'; end if;
  insert into public.rb_members (book_id, key_hash, role, name) values (i.book_id, public.rb_hash(k), i.role, left(trim(member_name), 60));
  select name into n from public.rb_books where id = i.book_id;
  return json_build_object('book_id', i.book_id, 'key', k, 'role', i.role, 'name', n);
end $$;

-- The book's name, your role and who's in it.
create or replace function public.rb_info(member_key text)
returns json language plpgsql stable security definer set search_path = '' as $$
declare m public.rb_members := public.rb_me(member_key);
begin
  return json_build_object(
    'name', (select name from public.rb_books where id = m.book_id),
    'role', m.role,
    'me', m.id,
    'members', (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'role', role) order by joined_at), '[]') from public.rb_members where book_id = m.book_id));
end $$;

-- Owner removes someone, or anyone removes themselves (leaving). The owner can't leave; they delete the book.
create or replace function public.rb_remove_member(member_key text, member_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare m public.rb_members := public.rb_me(member_key);
begin
  if m.id <> member_id and m.role <> 'owner' then raise exception 'only the owner can remove people' using errcode = '42501'; end if;
  if m.id = member_id and m.role = 'owner' then raise exception 'the owner can''t leave; delete the book instead' using errcode = '42501'; end if;
  delete from public.rb_members where id = member_id and book_id = m.book_id;
end $$;

create or replace function public.rb_delete_book(member_key text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare m public.rb_members := public.rb_me(member_key);
begin
  if m.role <> 'owner' then raise exception 'only the owner can delete the book' using errcode = '42501'; end if;
  delete from public.rb_books where id = m.book_id;
end $$;

-- Everything changed after `since` (all of it when null), plus the server time to ask from next.
create or replace function public.rb_pull(member_key text, since timestamptz default null)
returns json language plpgsql stable security definer set search_path = '' as $$
declare m public.rb_members := public.rb_me(member_key);
begin
  return json_build_object(
    'now', clock_timestamp(),
    'items', (select coalesce(json_agg(json_build_object('id', id, 'kind', kind, 'data', data, 'deleted', deleted)), '[]')
              from public.rb_items where book_id = m.book_id and (since is null or updated_at > since)));
end $$;

-- Owner or editor: saves changed items. Each item is {id, kind, data, deleted}; the last save wins.
create or replace function public.rb_push(member_key text, items json)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare m public.rb_members := public.rb_me(member_key);
begin
  if m.role = 'viewer' then raise exception 'this book is view only for you' using errcode = '42501'; end if;
  if json_array_length(items) > 500 then raise exception 'too many items at once'; end if;
  insert into public.rb_items (book_id, id, kind, data, deleted)
  select m.book_id, i->>'id', i->>'kind', coalesce((i->'data')::jsonb, '{}'), coalesce((i->>'deleted')::boolean, false)
  from json_array_elements(items) i
  on conflict (book_id, id) do update set kind = excluded.kind, data = excluded.data, deleted = excluded.deleted, updated_at = clock_timestamp();
end $$;

revoke all on function public.rb_me(text) from public, anon, authenticated;
revoke all on function public.rb_hash(text), public.rb_secret() from public, anon, authenticated;
grant execute on function public.rb_create_book(text, text), public.rb_invite(text, text), public.rb_cancel_invites(text), public.rb_join(text, text),
  public.rb_info(text), public.rb_remove_member(text, uuid), public.rb_delete_book(text), public.rb_pull(text, timestamptz), public.rb_push(text, json) to anon, authenticated;
