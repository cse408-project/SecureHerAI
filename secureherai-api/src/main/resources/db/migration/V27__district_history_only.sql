update public_incidents set state='DISMISSED' where state <> 'DISMISSED';
alter table district_archive drop constraint district_archive_period_check,
    drop constraint district_archive_records_check,
    add constraint archive_period check (period in ('2020-2022','2023-2024') or period ~ '^20[0-9]{2}$'),
    add constraint archive_count check (records between 5 and 99999);
create table district_refresh (
    period varchar(4) primary key,
    refreshed_at timestamptz not null default now()
);
