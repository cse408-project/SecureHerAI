-- Synthetic exercises have no foreign keys to emergency, identity or reporting tables.
create table practice_district (
    district varchar(60) primary key,
    sample jsonb not null check (jsonb_typeof(sample->'reports') = 'array'
        and jsonb_array_length(sample->'reports') > 0 and sample->>'district' = district),
    published_at timestamptz not null default now()
);
revoke all on practice_district from public;
alter table practice_district enable row level security;
