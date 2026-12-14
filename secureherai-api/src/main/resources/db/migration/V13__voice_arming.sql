create table voice_arming (
    user_id uuid not null references users on delete cascade,
    request_id uuid not null,
    expires_at timestamptz not null,
    closed boolean not null default false,
    primary key (user_id, request_id)
);
create index voice_arming_expiry_idx on voice_arming(expires_at);
