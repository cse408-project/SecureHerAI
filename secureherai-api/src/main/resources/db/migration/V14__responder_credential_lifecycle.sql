alter table users add column access_version integer not null default 0;
alter table users add column entity_version bigint not null default 0;

alter table responder_applications drop constraint responder_applications_status_check;
alter table responder_applications alter column status type varchar(16);
alter table responder_applications add constraint responder_applications_status_check
    check (status in ('PENDING', 'APPROVED', 'DECLINED', 'CHANGES_NEEDED', 'REVOKED'));
