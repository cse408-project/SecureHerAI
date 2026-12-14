create table emergency_profile (
    user_id uuid primary key references users(id) on delete cascade,
    home_id uuid references favorite_places(id) on delete set null,
    blood_group varchar(3),
    allergies varchar(500),
    medical_notes varchar(1000),
    nid_ciphertext bytea,
    nid_suffix varchar(4),
    reviewed_at timestamptz
);

create index emergency_home_idx on emergency_profile(home_id);

create table emergency_profile_access (
    alert_id uuid references alerts(id) on delete cascade,
    responder_id uuid references users(id) on delete cascade,
    revealed_nid boolean not null,
    accessed_at timestamptz not null default clock_timestamp()
);
create index emergency_profile_access_alert_idx on emergency_profile_access(alert_id);
