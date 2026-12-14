create table responder_applications (
    user_id uuid primary key references users(id) on delete cascade,
    responder_type varchar(20) not null check (responder_type in ('POLICE','MEDICAL','FIRE','SECURITY','OTHER')),
    badge_number varchar(80) not null,
    branch_name varchar(120) not null,
    address varchar(255) not null,
    status varchar(12) not null check (status in ('PENDING','APPROVED','DECLINED')),
    submitted_at timestamptz not null default current_timestamp,
    reviewed_at timestamptz,
    reviewed_by uuid references users(id) on delete set null,
    review_note varchar(300)
);

create index responder_applications_pending_idx on responder_applications(submitted_at, user_id) where status = 'PENDING';
