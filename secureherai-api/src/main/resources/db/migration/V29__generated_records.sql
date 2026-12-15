alter table users add column generated boolean not null default false;
alter table incident_reports add column generated boolean not null default false;
alter table alerts add column generated boolean not null default false;
alter table users add constraint generated_user_no_admin check (not generated or role <> 'ADMIN');

-- Small generated PNGs travel with the dataset. Normal uploads keep using the configured private store.
alter table stored_media drop constraint stored_media_storage_backend_check;
alter table stored_media add constraint stored_media_storage_backend_check check (storage_backend in ('local','s3','seed'));
alter table stored_media_deletions drop constraint stored_media_deletions_storage_backend_check;
alter table stored_media_deletions add constraint stored_media_deletions_storage_backend_check check (storage_backend in ('local','s3','seed'));
create table generated_image (
    media_id uuid primary key references stored_media(id) on delete cascade,
    content bytea not null check (octet_length(content) between 1 and 262144)
);
revoke all on generated_image from public;
alter table generated_image enable row level security;
