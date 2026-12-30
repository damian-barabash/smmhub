-- The worker key is read from app_secrets at run time, so it never appears in the job definition.
create function public.call_worker(p_job text default null) returns void language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://cpkepzkguxgoggmurwrx.supabase.co/functions/v1/worker',
    headers := jsonb_build_object('content-type', 'application/json', 'x-worker-key', (select value from public.app_secrets where key = 'WORKER_KEY')),
    body := case when p_job is null then '{}'::jsonb else jsonb_build_object('job', p_job) end,
    timeout_milliseconds := 10000);
$$;
revoke execute on function public.call_worker(text) from public, anon, authenticated;
select cron.schedule('smmhub-tick', '* * * * *', $$select public.call_worker()$$);
select cron.schedule('smmhub-offer', '10 3 * * *', $$select public.call_worker('offer_sync')$$);
select cron.schedule('smmhub-drive', '30 2 * * *', $$select public.call_worker('drive_sync') where exists (select 1 from public.app_secrets where key = 'GOOGLE_DRIVE')$$);
select cron.schedule('smmhub-photos', '0 * * * *', $$select public.call_worker('describe_media') where exists (select 1 from public.media_assets where quality is null and not hidden) and exists (select 1 from public.app_secrets where key = 'GOOGLE_DRIVE')$$);
select cron.schedule('smmhub-clean', '45 2 * * *', $$
  delete from public.jobs where status in ('done','failed') and created_at < now() - interval '14 days';
  delete from cron.job_run_details where end_time < now() - interval '3 days';
  delete from public.activity where created_at < now() - interval '180 days'$$);
