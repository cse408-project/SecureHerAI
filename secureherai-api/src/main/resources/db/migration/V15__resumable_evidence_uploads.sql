create table evidence_uploads (
    owner uuid not null references users on delete cascade,
    id uuid not null,
    size_bytes integer not null check (size_bytes between 1 and 26214400),
    received_bytes integer not null default 0 check (received_bytes between 0 and size_bytes),
    media_id uuid references stored_media on delete cascade,
    expires_at timestamptz not null,
    primary key (owner, id),
    check (media_id is null or received_bytes = size_bytes)
);

create index evidence_uploads_expiry on evidence_uploads (expires_at);
create index evidence_uploads_media on evidence_uploads (media_id) where media_id is not null;

create table evidence_upload_chunks (
    owner uuid not null,
    upload_id uuid not null,
    byte_offset integer not null check (byte_offset >= 0),
    contents bytea not null check (octet_length(contents) between 1 and 1048576),
    primary key (owner, upload_id, byte_offset),
    foreign key (owner, upload_id) references evidence_uploads on delete cascade
);
