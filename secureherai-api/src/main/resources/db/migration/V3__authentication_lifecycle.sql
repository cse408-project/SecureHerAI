create table revoked_sessions (
    token_hash varchar(64) primary key,
    expires_at timestamptz not null
);
create index revoked_sessions_expires on revoked_sessions(expires_at);

create table firebase_account_deletions (
    firebase_uid varchar(128) primary key,
    next_attempt_at timestamptz not null default current_timestamp,
    completed_at timestamptz
);
