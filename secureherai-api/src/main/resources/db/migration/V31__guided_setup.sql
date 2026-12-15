alter table settings
    add column setup_step smallint not null default 1 check (setup_step between 0 and 3),
    add column voice_phrase_set boolean not null default false;

update settings s set
    voice_phrase_set = coalesce(trim(lower(s.sos_keyword)), '') not in ('', 'help'),
    setup_step = case when exists (
        select 1 from emergency_profile p where p.user_id=s.user_id and p.reviewed_at is not null
    ) then 0 else 1 end;
