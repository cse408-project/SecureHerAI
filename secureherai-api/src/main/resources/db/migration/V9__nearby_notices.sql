create table nearby_preferences (
    user_id uuid primary key references users on delete cascade,
    share_area boolean not null default false,
    receive_notices boolean not null default false
);

create table nearby_presence (
    user_id uuid primary key references users on delete cascade,
    session_id uuid not null,
    latitude_cell integer,
    longitude_cell integer,
    observed_at timestamptz,
    expires_at timestamptz not null,
    session_ends_at timestamptz not null
);
create index nearby_presence_cell_idx on nearby_presence(latitude_cell, longitude_cell, expires_at);

create table nearby_broadcast (
    alert_id uuid primary key references alerts on delete cascade,
    user_id uuid not null references users on delete cascade,
    recorded_at timestamptz not null default now()
);
create index nearby_broadcast_sender_idx on nearby_broadcast(user_id, recorded_at);

create table nearby_notice (
    id uuid not null unique,
    alert_id uuid not null references nearby_broadcast on delete cascade,
    recipient_id uuid not null references users on delete cascade,
    latitude_cell integer not null,
    longitude_cell integer not null,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null default now() + interval '15 minutes',
    primary key (alert_id, recipient_id)
);
create index nearby_notice_recipient_idx on nearby_notice(recipient_id, expires_at);
create index incident_reports_nearby_idx on incident_reports
    ((floor(latitude * 100)), (floor(longitude * 100)), incident_time)
    where lower(visibility) = 'public' and latitude is not null and longitude is not null;
