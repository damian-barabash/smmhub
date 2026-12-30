-- smmhub: core schema. Roles: admin (writes), guest (reads only).
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null unique check (username ~ '^[A-Za-z0-9._-]{2,40}$'),
  display_name text not null default '',
  role text not null default 'guest' check (role in ('admin','guest')),
  active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

-- coalesce: a user without a profile must get false, never null
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce((select role = 'admin' and active from public.profiles where id = (select auth.uid())), false) $$;
create function public.is_member() returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce((select active from public.profiles where id = (select auth.uid())), false) $$;
revoke execute on function public.is_admin(), public.is_member() from anon, public;
grant execute on function public.is_admin(), public.is_member() to authenticated, service_role;

create table public.brands (
  id text primary key,
  name text not null,
  tagline text not null default '',
  site_url text not null default '',
  offer_url text not null default '',
  color text not null default '#7E49B3',
  position int not null default 0,
  active boolean not null default true
);

create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- server only: no policies on purpose
create table public.app_secrets (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table public.knowledge_docs (
  id uuid primary key default gen_random_uuid(),
  brand_id text references public.brands on delete set null,
  title text not null,
  kind text not null default 'strategy' check (kind in ('rules','strategy','offer','plan','reference','archive')),
  priority int not null default 50,            -- lower wins when documents disagree
  use_in_ai boolean not null default true,
  always_include boolean not null default false, -- full text goes into every prompt
  content text not null,
  summary text not null default '',
  source text not null default '',
  chars int generated always as (length(content)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index knowledge_source_uq on public.knowledge_docs (source) where source <> '';

create table public.content_lines (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands on delete cascade,
  name text not null,
  kind text not null check (kind in ('post','mailing')),
  description text not null default '',
  channels text[] not null default '{}',
  weekday int check (weekday between 1 and 7),
  time_of_day time not null default '18:00',
  every_weeks int not null default 1 check (every_weeks between 1 and 8),
  weight int not null default 5,              -- higher = kept first when the weekly limit is small
  color text not null default '#7E49B3',
  active boolean not null default true,
  position int not null default 0
);

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  brand_id text references public.brands on delete cascade,
  date date not null,
  date_to date,
  title text not null,
  note text not null default '',
  kind text not null default 'own' check (kind in ('holiday','occasion','own','offer')),
  use_in_ai boolean not null default true,
  unique (date, title)
);

create table public.templates (
  id uuid primary key default gen_random_uuid(),
  brand_id text references public.brands on delete set null,
  name text not null,
  description text not null default '',
  html text not null,
  is_default boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands on delete cascade,
  month date not null check (extract(day from month) = 1),
  wishes text not null default '',
  posts_per_week int not null check (posts_per_week between 0 and 14),
  mailings_per_week int not null check (mailings_per_week between 0 and 7),
  status text not null default 'queued' check (status in ('queued','planning','writing','ready','failed')),
  theme text not null default '',
  error text,
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  brand_id text references public.brands on delete set null,
  source text not null check (source in ('drive','upload','ai')),
  kind text not null default 'image' check (kind in ('image','video')),
  drive_id text unique,
  folder text not null default '',
  name text not null,
  mime text not null default '',
  width int, height int, bytes bigint,
  thumb_url text,
  public_url text,           -- set once the file is copied to Storage: Meta needs a public address
  description text not null default '',
  tags text[] not null default '{}',
  quality int check (quality between 0 and 100),
  taste numeric not null default 0,  -- learned from choices: -1..1
  likes int not null default 0,
  dislikes int not null default 0,
  uses int not null default 0,
  parent_id uuid references public.media_assets on delete set null,
  prompt text,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index media_brand_idx on public.media_assets (hidden, taste desc, created_at desc);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands on delete cascade,
  plan_id uuid references public.plans on delete set null,
  line_id uuid references public.content_lines on delete set null,
  kind text not null check (kind in ('post','mailing')),
  status text not null default 'draft' check (status in ('draft','writing','review','approved','publishing','published','failed')),
  scheduled_at timestamptz not null,
  channels text[] not null default '{}',
  format text not null default 'post',      -- post | carousel | reel | story | newsletter
  title text not null,
  brief text not null default '',
  copy text not null default '',
  hashtags text not null default '',
  cta text not null default '',
  visual_brief text not null default '',
  confirm_notes text[] not null default '{}', -- facts a human has to check before approval
  subject text not null default '',
  preheader text not null default '',
  segment text not null default '',
  html text not null default '',
  template_id uuid references public.templates on delete set null,
  media_ids uuid[] not null default '{}',
  media_options uuid[] not null default '{}', -- photos proposed by AI, waiting for a choice
  approved_by uuid references public.profiles on delete set null,
  approved_at timestamptz,
  published_at timestamptz,
  publish_result jsonb not null default '{}',
  error text,
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index items_when_idx on public.items (brand_id, scheduled_at);
create index items_due_idx on public.items (scheduled_at) where status = 'approved';
create index items_plan_idx on public.items (plan_id);

create table public.item_versions (
  id bigint generated always as identity primary key,
  item_id uuid not null references public.items on delete cascade,
  snapshot jsonb not null,
  reason text not null default '',
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index item_versions_idx on public.item_versions (item_id, id desc);

create table public.item_comments (
  id bigint generated always as identity primary key,
  item_id uuid not null references public.items on delete cascade,
  author uuid references public.profiles on delete set null default auth.uid(),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index item_comments_idx on public.item_comments (item_id, id);

create table public.media_feedback (
  id bigint generated always as identity primary key,
  media_id uuid not null references public.media_assets on delete cascade,
  item_id uuid references public.items on delete set null,
  verdict int not null check (verdict in (-1, 1)),
  reason text not null default '',
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.lessons (  -- short rules learned from corrections, added to prompts
  id bigint generated always as identity primary key,
  brand_id text references public.brands on delete cascade,
  scope text not null check (scope in ('copy','photo','mailing','plan')),
  rule text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.channel_accounts ( -- tokens live in the Vault
  id uuid primary key default gen_random_uuid(),
  brand_id text references public.brands on delete set null,
  platform text not null check (platform in ('facebook','instagram')),
  external_id text not null,
  name text not null,
  page_id text not null,
  avatar_url text,
  enabled boolean not null default false,
  status text not null default 'ok',
  created_at timestamptz not null default now(),
  unique (platform, external_id)
);

create table public.jobs (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts int not null default 0,
  run_after timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  error text,
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index jobs_queue_idx on public.jobs (run_after, id) where status = 'queued';

create table public.activity (
  id bigint generated always as identity primary key,
  actor uuid references public.profiles on delete set null,
  kind text not null,
  text text not null,
  item_id uuid references public.items on delete cascade,
  created_at timestamptz not null default now()
);
create index activity_idx on public.activity (id desc);

create table public.ai_usage (
  id bigint generated always as identity primary key,
  provider text not null, model text not null, task text not null,
  tokens_in int not null default 0, tokens_out int not null default 0, ms int not null default 0,
  created_at timestamptz not null default now()
);

create function public.touch() returns trigger language plpgsql set search_path = '' as
$$ begin new.updated_at = now(); return new; end $$;
create trigger t1 before update on public.items for each row execute function public.touch();
create trigger t2 before update on public.plans for each row execute function public.touch();
create trigger t3 before update on public.templates for each row execute function public.touch();
create trigger t4 before update on public.knowledge_docs for each row execute function public.touch();
create trigger t5 before update on public.settings for each row execute function public.touch();

-- Approval is stamped by the database, and any change of content after approval cancels it.
create function public.items_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and old.status <> 'publishing' then
    new.approved_by = coalesce(auth.uid(), new.approved_by);
    new.approved_at = now();
    new.error = null;
  elsif old.status = 'approved' and new.status = 'approved' and
    (new.copy, new.hashtags, new.html, new.subject, new.preheader, new.media_ids, new.channels, new.format, new.scheduled_at)
      is distinct from
    (old.copy, old.hashtags, old.html, old.subject, old.preheader, old.media_ids, old.channels, old.format, old.scheduled_at) then
    new.status = 'review'; new.approved_by = null; new.approved_at = null;
  end if;
  return new;
end $$;
create trigger t0_guard before update on public.items for each row execute function public.items_guard();

create function public.items_log() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('approved','published','failed') then
    insert into public.activity (actor, kind, text, item_id) values (auth.uid(), new.status, new.title, new.id);
  end if;
  return null;
end $$;
create trigger t9_log after update on public.items for each row execute function public.items_log();

create function public.media_learn() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.media_assets set
    likes = likes + (new.verdict = 1)::int,
    dislikes = dislikes + (new.verdict = -1)::int,
    taste = round((likes + (new.verdict = 1)::int - dislikes - (new.verdict = -1)::int)::numeric / (likes + dislikes + 2), 3)
  where id = new.media_id;
  return null;
end $$;
create trigger t_learn after insert on public.media_feedback for each row execute function public.media_learn();

-- How well each tag was received: used to rank photos nobody has judged yet.
create view public.tag_taste with (security_invoker = on) as
  select tag, sum(f.verdict)::numeric / (count(*) + 2) as score, count(*) as votes
  from public.media_feedback f join public.media_assets m on m.id = f.media_id, unnest(m.tags) tag group by tag;

create function public.claim_jobs(p_limit int) returns setof public.jobs language sql security definer set search_path = '' as $$
  update public.jobs set status = 'running', started_at = now(), attempts = attempts + 1
  where id in (
    select id from public.jobs
    where (status = 'queued' and run_after <= now())
       or (status = 'running' and started_at < now() - interval '5 minutes' and attempts < 3)
    order by run_after, id limit p_limit for update skip locked)
  returning *;
$$;
create function public.claim_due_items() returns setof public.items language sql security definer set search_path = '' as $$
  update public.items set status = 'publishing'
  where id in (select id from public.items
    where status = 'approved' and kind = 'post' and scheduled_at <= now() and scheduled_at > now() - interval '12 hours'
      and channels && array['facebook','instagram']
    order by scheduled_at limit 5 for update skip locked)
  returning *;
$$;
revoke execute on function public.claim_jobs(int), public.claim_due_items() from anon, authenticated, public;
grant execute on function public.claim_jobs(int), public.claim_due_items() to service_role;

-- RLS
do $$ declare t text; begin
  foreach t in array array['profiles','brands','settings','app_secrets','knowledge_docs','content_lines','calendar_events','templates','plans',
    'media_assets','items','item_versions','item_comments','media_feedback','lessons','channel_accounts','jobs','activity','ai_usage'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  foreach t in array array['profiles','brands','settings','knowledge_docs','content_lines','calendar_events','templates','plans',
    'media_assets','items','item_versions','item_comments','media_feedback','lessons','channel_accounts','jobs','activity','ai_usage'] loop
    execute format('create policy read_members on public.%I for select to authenticated using ((select public.is_member()))', t);
  end loop;
  -- profiles, plans, jobs, channel_accounts and ai_usage are written by the edge functions only
  foreach t in array array['brands','settings','knowledge_docs','content_lines','calendar_events','templates','media_assets','items',
    'item_versions','item_comments','media_feedback','lessons'] loop
    execute format('create policy ins_admin on public.%I for insert to authenticated with check ((select public.is_admin()))', t);
    execute format('create policy upd_admin on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
    execute format('create policy del_admin on public.%I for delete to authenticated using ((select public.is_admin()))', t);
  end loop;
end $$;
revoke all on public.app_secrets from anon, authenticated;
revoke all on all tables in schema public from anon;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 52428800, array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime'])
on conflict (id) do nothing;
create policy media_ins on storage.objects for insert to authenticated with check (bucket_id = 'media' and (select public.is_admin()));
create policy media_del on storage.objects for delete to authenticated using (bucket_id = 'media' and (select public.is_admin()));
create policy media_sel on storage.objects for select to authenticated using (bucket_id = 'media' and (select public.is_member()));

alter publication supabase_realtime add table public.items, public.plans, public.jobs, public.media_assets, public.activity, public.item_comments;
