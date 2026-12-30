-- Events come from the site's own calendar and drive the campaigns.
alter table public.calendar_events
  add column source_id text unique,              -- row on the site; keeps the link when a date moves
  add column price numeric,                      -- cheapest way in; decides how long the campaign is
  add column currency text not null default 'PLN',
  add column match text not null default '',     -- regex that recognises the product in a text; empty: by date
  add column prepared text[] not null default '{}'; -- touches already handled, so a deleted item does not come back
alter table public.calendar_events drop constraint calendar_events_date_title_key;
alter table public.items add column event_id uuid references public.calendar_events on delete set null;
create index items_event_idx on public.items (event_id) where event_id is not null;
select cron.unschedule('smmhub-offer');
select cron.schedule('smmhub-offer', '10 */3 * * *', $$select public.call_worker('offer_sync')$$);
