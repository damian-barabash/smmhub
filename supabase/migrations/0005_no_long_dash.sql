-- House rule: no long dashes in anything that goes out, whoever wrote it (AI, template, or a person).
-- Keep in step with shared/text.js.
create or replace function public.no_dash(t text) returns text language sql immutable set search_path = '' as $$
  select case when t is null or t !~ '[–—―]|&(mdash|ndash|horbar|#8211|#8212|#8213|#x201[345]);' then t else
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      regexp_replace(t, '&(mdash|ndash|horbar|#8211|#8212|#8213|#x201[345]);', '–', 'gi'),
      '(stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia)[ \u00a0]*[–—―][ \u00a0]*(\d)', '\1 do \2', 'gi'),
      '(\d)[ \u00a0]*[–—―][ \u00a0]*(\d)', '\1-\2', 'g'),      -- 11:00–16:00 is a range
      '(^[ \t]*|\n[ \t]*|>)[–—―][ \u00a0]*', '\1- ', 'g'),        -- list item
      '([^\s,;:])[ \u00a0]+[–—―][ \u00a0]+', '\1, ', 'g'),      -- pause inside a sentence
      '[–—―]', '-', 'g') end $$;

create or replace function public.items_no_dash() returns trigger language plpgsql set search_path = '' as $$
begin
  new.title := public.no_dash(new.title); new.copy := public.no_dash(new.copy); new.cta := public.no_dash(new.cta);
  new.hashtags := public.no_dash(new.hashtags); new.subject := public.no_dash(new.subject); new.preheader := public.no_dash(new.preheader);
  new.html := public.no_dash(new.html); new.brief := public.no_dash(new.brief); new.visual_brief := public.no_dash(new.visual_brief);
  return new;
end $$;
create or replace function public.templates_no_dash() returns trigger language plpgsql set search_path = '' as $$
begin new.html := public.no_dash(new.html); return new; end $$;

-- "a_" runs before the triggers that compare content and stamp the approval
drop trigger if exists a_no_dash on public.items; -- existing rows are cleaned at the end of the file
create trigger a_no_dash before insert or update on public.items for each row execute function public.items_no_dash();
drop trigger if exists a_no_dash on public.templates;
create trigger a_no_dash before insert or update on public.templates for each row execute function public.templates_no_dash();
revoke execute on function public.items_no_dash(), public.templates_no_dash() from public, anon, authenticated;

update public.items set title = title where concat(title, copy, cta, subject, preheader, html, brief, visual_brief) ~ '[–—―]|&(mdash|ndash|#821[123]);';
update public.templates set html = html where html ~ '[–—―]|&(mdash|ndash|#821[123]);';
