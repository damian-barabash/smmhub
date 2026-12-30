-- PostgREST upsert cannot target a partial index: use null for "no source" and a full unique index.
drop index public.knowledge_source_uq;
alter table public.knowledge_docs alter column source drop not null, alter column source drop default;
update public.knowledge_docs set source = null where source = '';
create unique index knowledge_source_uq on public.knowledge_docs (source);
