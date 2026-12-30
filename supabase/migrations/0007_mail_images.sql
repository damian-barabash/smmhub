-- Pictures in mails: cut to the size of their place and served from our own storage.
create table public.mail_images (
  url text primary key,           -- our copy, media/mail/…
  source text not null,           -- the original, kept so that it can be cropped again
  params text not null unique,    -- what was asked for; the same request returns the same file
  crop jsonb,                     -- {x,y,w,h} as fractions of the original; null: whole picture
  width int not null, height int not null,
  created_at timestamptz not null default now()
);
create index mail_images_source_idx on public.mail_images (source);
alter table public.mail_images enable row level security;
create policy read_members on public.mail_images for select to authenticated using ((select public.is_member()));
alter table public.media_assets add column focus real[]; -- centre of the main subject, 0..1, found by the vision model
