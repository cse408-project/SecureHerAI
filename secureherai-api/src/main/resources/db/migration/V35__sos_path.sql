create table sos_path_point (
    alert_id uuid not null references alerts(id) on delete cascade,
    observed_at timestamptz not null,
    latitude numeric(9,6) not null,
    longitude numeric(9,6) not null,
    primary key (alert_id, observed_at)
);
alter table sos_path_point enable row level security;
