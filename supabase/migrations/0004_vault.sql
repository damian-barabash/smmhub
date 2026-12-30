-- Keys move to Supabase Vault (encrypted at rest). Only the server role can read them, through these functions.
create extension if not exists supabase_vault;
create function public.secret_get(p_key text) returns text language sql stable security definer set search_path = '' as
$$ select decrypted_secret from vault.decrypted_secrets where name = 'smm_' || p_key $$;
create function public.secret_set(p_key text, p_value text) returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'smm_' || p_key;
  if coalesce(p_value, '') = '' then delete from vault.secrets where id = v_id;
  elsif v_id is null then perform vault.create_secret(p_value, 'smm_' || p_key);
  else perform vault.update_secret(v_id, p_value);
  end if;
end $$;
create function public.secret_dates() returns table (key text, updated_at timestamptz) language sql stable security definer set search_path = '' as
$$ select substr(name, 5), updated_at from vault.secrets where name like 'smm\_%' $$;
revoke execute on function public.secret_get(text), public.secret_set(text, text), public.secret_dates() from public, anon, authenticated;
grant execute on function public.secret_get(text), public.secret_set(text, text), public.secret_dates() to service_role;
select public.secret_set(key, value) from public.app_secrets;

create or replace function public.call_worker(p_job text default null) returns void language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://cpkepzkguxgoggmurwrx.supabase.co/functions/v1/worker',
    headers := jsonb_build_object('content-type', 'application/json', 'x-worker-key', public.secret_get('WORKER_KEY')),
    body := case when p_job is null then '{}'::jsonb else jsonb_build_object('job', p_job) end,
    timeout_milliseconds := 10000);
$$;
select cron.schedule('smmhub-drive', '30 2 * * *', $$select public.call_worker('drive_sync') where public.secret_get('GOOGLE_DRIVE') is not null$$);
select cron.schedule('smmhub-photos', '0 * * * *', $$select public.call_worker('describe_media') where exists (select 1 from public.media_assets where quality is null and not hidden) and public.secret_get('GOOGLE_DRIVE') is not null$$);
drop table public.app_secrets;
