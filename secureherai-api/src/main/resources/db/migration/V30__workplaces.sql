alter table users
    add column occupation varchar(80),
    add column work_address varchar(255),
    add column work_latitude double precision,
    add column work_longitude double precision,
    add constraint user_work_point check ((work_latitude is null) = (work_longitude is null)
        and work_latitude between -90 and 90 and work_longitude between -180 and 180);

alter table responder_applications
    add column work_latitude double precision,
    add column work_longitude double precision,
    add constraint application_work_point check ((work_latitude is null) = (work_longitude is null)
        and work_latitude between -90 and 90 and work_longitude between -180 and 180);

alter table responders
    add column work_latitude double precision,
    add column work_longitude double precision,
    add column verified_name text,
    add constraint responder_work_point check ((work_latitude is null) = (work_longitude is null)
        and work_latitude between -90 and 90 and work_longitude between -180 and 180);
create index responder_work_latitude on responders(work_latitude) where work_latitude is not null;

-- Backfill only generated records using their seeded Bangladesh coordinates.
update responder_applications a set work_latitude=u.current_latitude,work_longitude=u.current_longitude,
    address=left('Unit '||a.badge_number||', Training Centre, '||a.address||', Bangladesh',255)
from users u where u.generated and u.id=a.user_id and u.current_latitude is not null and u.current_longitude is not null;
update responders r set work_latitude=a.work_latitude,work_longitude=a.work_longitude,address=a.address
from responder_applications a join users u on u.id=a.user_id where u.generated and r.user_id=a.user_id;
update users u set work_latitude=a.work_latitude,work_longitude=a.work_longitude,
    work_address=a.address,occupation=initcap(a.responder_type)
from responder_applications a where u.generated and u.id=a.user_id;
update users set occupation=(array['Student','Teacher','Shopkeeper','Engineer','Driver'])[1+mod(length(email)+ascii(left(full_name,1)),5)]
where generated and occupation is null;

-- Keep approved credentials independent of a proposed change.
update responders r set verified_name=a.verified_name from responder_applications a
where r.user_id=a.user_id and a.status='APPROVED' and r.badge_number=a.badge_number
and r.branch_name=a.branch_name and r.responder_type=a.responder_type;

create or replace function invalidate_identity_review() returns trigger language plpgsql set search_path from current as $$
begin
    delete from identity_review where user_id = new.id;
    if old.full_name is distinct from new.full_name then
        update responder_applications set verified_name=null where user_id=new.id;
        update responders set verified_name=null where user_id=new.id;
    end if;
    return new;
end;
$$;

create or replace view verification_status as
select u.id, coalesce(i.status='APPROVED',false) as identity_verified,
    coalesce(u.role='RESPONDER' and r.is_active and r.verified_name=u.full_name,false) as responder_verified
from users u left join identity_review i on i.user_id=u.id left join responders r on r.user_id=u.id;
