alter table identity_review add column cloud_consent boolean not null default false;
alter table responder_documents add column cloud_consent boolean not null default false;
alter table identity_review add column matched_fields smallint check (matched_fields between 0 and 7);
