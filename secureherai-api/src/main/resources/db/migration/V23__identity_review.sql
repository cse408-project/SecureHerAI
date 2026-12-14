create table identity_review (
    user_id uuid primary key references users on delete cascade,
    version uuid unique not null,
    status text not null check (status in ('PENDING','APPROVED','DECLINED','REVOKED')),
    photo bytea,
    submitted_at timestamptz not null default now(),
    reviewed_by uuid references users on delete set null,
    reviewed_at timestamptz,
    check ((status='PENDING') = (photo is not null))
);

alter table responder_applications add column verified_name text;

create function invalidate_identity_review() returns trigger language plpgsql set search_path from current as $$
begin
    delete from identity_review where user_id = new.id;
    if old.full_name is distinct from new.full_name then
        update responder_applications set verified_name=null where user_id=new.id;
    end if;
    return new;
end;
$$;
create trigger invalidate_personal_details after update of full_name,date_of_birth on users
    for each row when (old.full_name is distinct from new.full_name or old.date_of_birth is distinct from new.date_of_birth)
    execute function invalidate_identity_review();

create function invalidate_nid_review() returns trigger language plpgsql set search_path from current as $$
begin
    delete from identity_review where user_id = new.user_id;
    return new;
end;
$$;
create trigger invalidate_nid after update of nid_ciphertext on emergency_profile
    for each row when (old.nid_ciphertext is distinct from new.nid_ciphertext)
    execute function invalidate_nid_review();

create view verification_status as
select u.id, coalesce(i.status='APPROVED',false) as identity_verified,
    coalesce(u.role='RESPONDER' and r.is_active and a.status='APPROVED' and a.verified_name=u.full_name
        and r.badge_number=a.badge_number and r.branch_name=a.branch_name and r.responder_type=a.responder_type,false) as responder_verified
from users u left join identity_review i on i.user_id=u.id
left join responders r on r.user_id=u.id left join responder_applications a on a.user_id=u.id;
