alter table sos_evidence alter column shared_with_responders set default true;
alter table sos_evidence add column public_allowed boolean not null default false;
alter table sos_evidence add column voice_trigger boolean not null default false;
create unique index sos_evidence_one_trigger on sos_evidence(alert_id) where voice_trigger;
create index sos_evidence_by_media on sos_evidence(media_id);
alter table report_evidence add column public_allowed boolean not null default false;
