create table android_sms_relay (
    user_id uuid primary key references users on delete cascade,
    device_token_id bigint not null references device_tokens on delete cascade,
    device_key uuid not null,
    paired_at timestamptz not null default now()
);

alter table alert_delivery add column relay_device_key uuid;
alter table alert_delivery add column relay_expires_at timestamptz;

create index sms_gateway_relay_candidates on alert_delivery (next_at)
    where channel = 'SMS_GATEWAY' and state in ('FAILED', 'UNAVAILABLE');
create index sms_relay_due on alert_delivery (next_at)
    where channel = 'SMS_DEVICE' and state = 'RELAY_QUEUED';
