set lock_timeout='5s';
create schema if not exists legacy_migration;
revoke all on schema legacy_migration from public,anon,authenticated;
create or replace function legacy_migration.reject_source_write() returns trigger language plpgsql as $$
begin raise exception using errcode='55000',message='服务已迁移，请刷新页面后重试。'; end $$;
do $$ declare r record; begin
for r in select schemaname,tablename from pg_tables where schemaname='auth' or (schemaname='public' and tablename in ('feedback_attachments','feedback_replies','feedback_submissions','ip_geo_cache','study_snapshots','visit_logs')) order by schemaname,tablename loop
execute format('create trigger legacy_no_write before insert or update or delete or truncate on %I.%I for each statement execute function legacy_migration.reject_source_write()',r.schemaname,r.tablename);
execute format('alter table %I.%I enable always trigger legacy_no_write',r.schemaname,r.tablename);
end loop; end $$;
create or replace function legacy_migration.reject_feedback_object_write() returns trigger language plpgsql as $$
begin
if TG_OP='UPDATE' and old.bucket_id='feedback-screenshots' then
 if new.bucket_id=old.bucket_id and (to_jsonb(new)-'last_accessed_at')=(to_jsonb(old)-'last_accessed_at') then return new; end if;
 raise exception using errcode='55000',message='服务已迁移，请刷新页面后重试。';
elsif TG_OP='DELETE' and old.bucket_id='feedback-screenshots' then
 raise exception using errcode='55000',message='服务已迁移，请刷新页面后重试。';
elsif TG_OP in ('INSERT','UPDATE') and new.bucket_id='feedback-screenshots' then
 raise exception using errcode='55000',message='服务已迁移，请刷新页面后重试。';
end if;
if TG_OP='DELETE' then return old;else return new;end if;
end $$;
create trigger legacy_feedback_object_no_write before insert or update or delete on storage.objects for each row execute function legacy_migration.reject_feedback_object_write();
alter table storage.objects enable always trigger legacy_feedback_object_no_write;
drop policy if exists score_tracker_vision_samples_server_only on storage.objects;
