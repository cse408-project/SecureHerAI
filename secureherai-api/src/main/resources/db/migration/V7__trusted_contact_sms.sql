-- Legacy preferences defaulted to true before the app had an SMS route.
update settings set sms_alerts = false where sms_alerts;
update users set sms_alerts = false where sms_alerts;

alter table trusted_contacts add column sms_enabled boolean not null default true;
alter table alert_delivery add column provider_message_id varchar(128);
