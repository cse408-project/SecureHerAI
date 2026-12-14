create table trusted_contact_alert_access (
    id uuid primary key,
    alert_id uuid not null references alerts on delete cascade,
    email varchar(254) not null,
    expires_at timestamptz not null default now() + interval '30 minutes',
    code_hash bytea,
    code_expires_at timestamptz,
    code_requests integer not null default 0,
    failed_attempts integer not null default 0,
    view_hash bytea,
    view_expires_at timestamptz,
    unique (alert_id, email)
);
