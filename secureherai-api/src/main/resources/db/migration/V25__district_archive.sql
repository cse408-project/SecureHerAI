create table district_archive (
    id uuid primary key,
    district varchar(60) not null,
    period varchar(9) not null check (period in ('2020-2022','2023-2024')),
    source_count integer not null check (source_count >= 5),
    records integer not null check (records between 5 and 883),
    state text not null default 'STAGED' check (state in ('STAGED','PUBLISHED','WITHDRAWN','REMOVED')),
    revision int not null default 0,
    reviewed_by uuid references users on delete set null,
    reviewed_at timestamptz,
    unique(district, period)
);

create table district_feedback (
    entry_id uuid references district_archive on delete cascade,
    author uuid references users on delete cascade,
    note varchar(500) not null,
    created_at timestamptz not null default now(),
    primary key(entry_id,author)
);

create table district_links (
    report_id uuid primary key references incident_reports on delete cascade,
    owner_id uuid not null references users on delete cascade,
    entry_id uuid not null references district_archive on delete cascade
);

create function clear_transferred_district_link() returns trigger language plpgsql set search_path from current as $$
begin
    delete from district_links where report_id=new.id;
    return new;
end;
$$;
create trigger clear_district_link after update of user_id on incident_reports
    for each row when (old.user_id is distinct from new.user_id)
    execute function clear_transferred_district_link();
