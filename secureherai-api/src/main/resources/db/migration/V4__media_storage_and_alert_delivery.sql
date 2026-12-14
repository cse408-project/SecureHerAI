alter table stored_media add column storage_backend varchar(5)
    check (storage_backend in ('local', 's3'));

create table stored_media_deletions (
    id uuid primary key,
    object_key varchar(100) not null,
    storage_backend varchar(5) check (storage_backend in ('local', 's3')),
    next_attempt_at timestamptz not null default now()
);
create index stored_media_deletions_due on stored_media_deletions (next_attempt_at);

create function queue_stored_media_deletion() returns trigger
language plpgsql set search_path from current as $$
begin
    insert into stored_media_deletions (id, object_key, storage_backend)
    values (old.id, old.owner || '/' || old.id || '.' || old.extension, old.storage_backend);
    return old;
end;
$$;

create trigger stored_media_deleted after delete on stored_media
    for each row execute function queue_stored_media_deletion();

alter table alert_delivery add column provider_accepted_at timestamptz;
